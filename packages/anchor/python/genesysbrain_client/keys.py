"""The keys of a client, in Python: the twin of packages/client/src/keys.ts on `cryptography`. The ES256 key a credential is
bound to, and the reply key, a P-256 key of ECDH apart from it, new for each request that wants a reply only its holder
opens. A key is a point of the curve and its coordinates below the field's prime, through the
anchor's one grammar of a P-256 key (genesysbrain_anchor/gbkey.py, ec_public_key_of): no second parser.

A KEY'S PKCS#8, as a CI's GB_CLIENT_KEY and the CLI's store hold it, is read as the TypeScript twin reads it, which is
WebCrypto's pkcs8: the PEM's two lines and JavaScript's white space taken out, base64 in its one spelling, then a
PrivateKeyInfo and nothing after it. cryptography's reader takes more -- SEC 1's ECPrivateKey and PKCS#1 in DER, which
WebCrypto refuses -- so the shape is read here before it is asked; the vectors hold the two to one verdict on each form
(packages/client/vectors.json, pkcs8)."""

import base64
import hashlib
import re
from dataclasses import dataclass

from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from genesysbrain_anchor.gbkey import decode_base64url, ec_public_key_of, encode_base64url, thumbprint

# The two lines of a PEM block of PKCS#8, as the TypeScript twin takes them out, wherever they are.
_PEM_LINES = re.compile("-----(BEGIN|END) PRIVATE KEY-----")
# JavaScript's \s, what the TypeScript twin takes out of the text: Python's own \s takes U+001C to U+001F, and not U+FEFF.
_JS_WHITE_SPACE = re.compile("[\t\n\u000b\u000c\r    -     　﻿]")
_BASE64 = re.compile("[A-Za-z0-9+/]+={0,2}")
_DER_SEQUENCE = 0x30
_DER_INTEGER = 0x02


def sha256_base64url(value):
    """The SHA-256 in base64url of a text's UTF-8 bytes, or of bytes: ath, bh, eu and hh."""
    return encode_base64url(hashlib.sha256(value.encode("utf-8") if isinstance(value, str) else value).digest())


def credential_digest(bearer):
    """The credential's digest as an envelope's sid names it, and the core's token_hash: 64 lowercase hex."""
    return hashlib.sha256(bearer.encode("utf-8")).hexdigest()


def _public_jwk(public_key):
    numbers = public_key.public_numbers()
    return {
        "kty": "EC", "crv": "P-256",
        "x": encode_base64url(numbers.x.to_bytes(32, "big")),
        "y": encode_base64url(numbers.y.to_bytes(32, "big")),
    }


@dataclass(frozen=True)
class ClientKey:
    """The ES256 key a credential is bound to: its private half, its public JWK and its RFC 7638 thumbprint."""

    private_key: ec.EllipticCurvePrivateKey
    public_jwk: dict
    thumbprint: str

    def sign(self, signing_input):
        """An ES256 signature in the JWS form: r and s of 32 bytes each, never DER (RFC 7518, 3.4)."""
        r, s = decode_dss_signature(self.private_key.sign(signing_input, ec.ECDSA(hashes.SHA256())))
        return r.to_bytes(32, "big") + s.to_bytes(32, "big")


@dataclass(frozen=True)
class ReplyKey:
    """A reply key, new for one request and kept in this process's memory: an ECDH pair, never the ES256 key."""

    private_key: ec.EllipticCurvePrivateKey
    public_jwk: dict
    thumbprint: str


def generate_client_key():
    """A new ES256 key."""
    private_key = ec.generate_private_key(ec.SECP256R1())
    jwk = _public_jwk(private_key.public_key())
    return ClientKey(private_key, jwk, thumbprint(jwk))


def generate_reply_key():
    """A new reply key."""
    private_key = ec.generate_private_key(ec.SECP256R1())
    jwk = _public_jwk(private_key.public_key())
    return ReplyKey(private_key, jwk, thumbprint(jwk))


def private_key_of(jwk):
    """The private half a JWK holds, its public members the point `d` makes, or ValueError."""
    public = {member: jwk.get(member) for member in ("kty", "crv", "x", "y")}
    if ec_public_key_of(public) is None:
        raise ValueError("a private JWK's public members are a P-256 key's")
    d = decode_base64url(jwk.get("d"), 32)
    if d is None:
        raise ValueError("a private JWK's d is the base64url of 32 bytes")
    private_key = ec.derive_private_key(int.from_bytes(d, "big"), ec.SECP256R1())
    if _public_jwk(private_key.public_key()) != public:
        raise ValueError("a private JWK's d is not of its public point")
    return private_key


def load_client_key(jwk):
    """An ES256 key a client's own store holds, or the suites' fixed one."""
    private_key = private_key_of(jwk)
    public = _public_jwk(private_key.public_key())
    return ClientKey(private_key, public, thumbprint(public))


def export_client_key(key):
    """The private half of a client key as PKCS#8 (RFC 5958) in base64 with its padding, the alphabet of a PEM's body: what the
    CLI keeps beside the credential the key is bound to, and what GB_CLIENT_KEY holds in a CI.
    The text exportClientKey writes, byte for byte."""
    der = key.private_key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    return base64.b64encode(der).decode("ascii")


def _der_value(der, at):
    """The tag of the DER value at `at`, where its content starts and where it ends, or None past the bytes."""
    if at + 2 > len(der):
        return None
    tag, first = der[at], der[at + 1]
    if first < 0x80:
        start, length = at + 2, first
    else:
        octets = first & 0x7F
        if octets < 1 or octets > 3 or at + 2 + octets > len(der):
            return None
        start, length = at + 2 + octets, int.from_bytes(der[at + 2:at + 2 + octets], "big")
    return None if start + length > len(der) else (tag, start, start + length)


def _private_key_info(der):
    """Whether `der` is a PrivateKeyInfo's shape, and nothing after it: one SEQUENCE opening with its version, an INTEGER, and its
    algorithm, a SEQUENCE. SEC 1's ECPrivateKey holds an OCTET STRING there, and PKCS#1's an INTEGER."""
    outer = _der_value(der, 0)
    if outer is None or outer[0] != _DER_SEQUENCE or outer[2] != len(der):
        return False
    version = _der_value(der, outer[1])
    if version is None or version[0] != _DER_INTEGER:
        return False
    algorithm = _der_value(der, version[2])
    return algorithm is not None and algorithm[0] == _DER_SEQUENCE


def load_client_key_pkcs8(text):
    """A client key from its PKCS#8, in base64 or as a PEM block, as importClientKeyPkcs8 reads it: its public half and thumbprint
    derived from its private half, the point the scalar makes. Anything but the PKCS#8 of an ES256 key of P-256 is a ValueError."""
    if not isinstance(text, str):
        raise ValueError("a client key is PKCS#8, in base64 or a PEM block")
    body = _JS_WHITE_SPACE.sub("", _PEM_LINES.sub("", text))
    der = None
    if _BASE64.fullmatch(body) is not None and len(body) % 4 == 0:
        der = decode_base64url(body.rstrip("=").replace("+", "-").replace("/", "_"))
    if der is None:
        raise ValueError("a client key is PKCS#8, in base64 or a PEM block")
    if not _private_key_info(der):
        raise ValueError("a client key is the PKCS#8 of an ES256 key of P-256")
    try:
        private_key = serialization.load_der_private_key(der, password=None)
    except (ValueError, TypeError, UnsupportedAlgorithm) as error:
        raise ValueError("a client key is the PKCS#8 of an ES256 key of P-256") from error
    if not isinstance(private_key, ec.EllipticCurvePrivateKey) or not isinstance(private_key.curve, ec.SECP256R1):
        raise ValueError("a client key is the PKCS#8 of an ES256 key of P-256")
    public = _public_jwk(private_key.public_key())
    return ClientKey(private_key, public, thumbprint(public))
