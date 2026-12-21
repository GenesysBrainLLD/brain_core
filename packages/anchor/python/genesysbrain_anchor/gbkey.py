"""gbkey/1, the format, in Python: the twin of packages/anchor/src/gbkey.ts, held to the same vectors (packages/anchor/vectors.json)
and written from the same text (docs/architecture/formats/anchor.md). No module logs. WHERE PYTHON DIFFERS: its json reads what JSON.parse
refuses or reads otherwise -- NaN and Infinity, a duplicate member (the last kept), an integer past 2^53 exactly, 1.0 as a float,
-0 as 0 -- and bytes.decode keeps a byte-order mark where TextDecoder may drop one. None of that reaches a verdict: the payload is
refused unless the canonical JSON of what was parsed is the very bytes read, and canonical_json writes only what a body holds -- null,
a string of Unicode scalar values, an integer in [0, 2^53 - 1], an object -- and raises on anything else, a float or a bool among
them. Its names are sorted by their UTF-16 code units, as JCS sorts them and JavaScript compares strings, where Python's sort_keys
orders by code points and puts U+E000 before U+1F600. A regex is matched whole (fullmatch): `$` would let a text end in a newline.
A P-256 key's coordinates are held below the field's prime before cryptography is asked: its EllipticCurvePublicNumbers takes one
past it (vectors_test.py holds it), though from_encoded_point, which this uses, does not."""

import base64
import hashlib
import json
import re
from dataclasses import dataclass

from cryptography.hazmat.primitives.asymmetric import ec

CERTIFICATE_TYPE = "gbkey/1"
REVOCATION_TYPE = "gbkey-revocation/1"
ENVS = ("prod", "staging", "dev")
USES = ("ingress-p256", "reply-sign-p256")
MAX_PAYLOAD_BYTES = 2048
MAX_VERSION = 2**31 - 1
MAX_INSTANT = 2**53 - 1
SIGNATURE_BYTES = 64

# The base64url length of MAX_PAYLOAD_BYTES: a longer segment decodes to more, and is refused before it is decoded.
_MAX_PAYLOAD_CHARS = -(-MAX_PAYLOAD_BYTES * 4 // 3)
# How deep a body nests: a certificate's object, then its key's. A payload nested deeper is no body's, refused before it is
# parsed (within_depth), so that neither the parse nor the canonical writer recurses past it.
MAX_NESTING = 2
_STRINGS = re.compile(r'"[^"\\]*(?:\\.[^"\\]*)*"?', re.S)
_NOT_BRACKETS = re.compile(r"[^\[\]{}]+")


def within_depth(text, most):
    """Whether a JSON text nests no list or object deeper than `most`, its own the first, read before it is parsed: its brackets outside
    its strings counted, a string left open running to the end, in one pass -- so that no parse of it recurses past `most`, whatever the
    caller's recursion limit or its thread's stack, and no text holds the scan longer than its length. The twin of gbkey.ts's withinDepth."""
    depth = 0
    for bracket in _NOT_BRACKETS.sub("", _STRINGS.sub("", text)):
        depth += 1 if bracket in "[{" else -1
        if depth > most:
            return False
    return True


P256_FIELD_PRIME = 2**256 - 2**224 + 2**192 + 2**96 - 1
_BASE64URL = re.compile(r"[A-Za-z0-9_-]*")
_KID = re.compile(r"[A-Za-z0-9_-]{43}")
_UNCOMPRESSED = bytes((4,))
_CERTIFICATE_MEMBERS = ("typ", "iss", "env", "use", "kid", "pub", "ver", "min_ver", "nbf", "exp", "replaces")


class AnchorRefused(Exception):
    """A certificate, a revocation or a key a client will not trust, with its code."""

    def __init__(self, code, detail):
        super().__init__(f"{code}: {detail}")
        self.code = code


def refuse(code, detail):
    raise AnchorRefused(code, detail)


def encode_base64url(data):
    """Base64url without padding, as RFC 7515 writes it."""
    return base64.urlsafe_b64encode(bytes(data)).rstrip(b"=").decode("ascii")


def decode_base64url(text, length=None):
    """The bytes of a base64url text, or None: the alphabet only, no padding, the one spelling of its bytes; with
    `length`, exactly that many."""
    if not isinstance(text, str) or _BASE64URL.fullmatch(text) is None or len(text) % 4 == 1:
        return None
    data = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    if encode_base64url(data) != text:
        return None
    if length is not None and len(data) != length:
        return None
    return data


def is_kid(text):
    """Whether a text is a kid: the base64url of 32 bytes, an RFC 7638 thumbprint's shape."""
    return isinstance(text, str) and _KID.fullmatch(text) is not None and decode_base64url(text, 32) is not None


def _well_formed(text):
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return True


def _utf16(name):
    return name.encode("utf-16-be")


def canonical_json(value):
    """The canonical JSON of a body: members sorted by their names' UTF-16 code units, no whitespace, a string as JSON
    writes it, a non-negative integer up to 2^53 - 1 in decimal, null. Anything else raises TypeError."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        raise TypeError("no body holds a boolean")
    if isinstance(value, int):
        if value < 0 or value > MAX_INSTANT:
            raise TypeError(f"no body holds the number {value}")
        return str(value)
    if isinstance(value, str):
        if not _well_formed(value):
            raise TypeError("no body holds a string with a lone surrogate")
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, dict):
        for name in value:
            if not isinstance(name, str) or not _well_formed(name):
                raise TypeError("a body's member is named by a well-formed string")
        names = sorted(value, key=_utf16)
        return "{" + ",".join(canonical_json(name) + ":" + canonical_json(value[name]) for name in names) + "}"
    raise TypeError(f"no body holds a {'list' if isinstance(value, list) else type(value).__name__}")


def thumbprint(jwk):
    """The RFC 7638 thumbprint of a P-256 public key: the SHA-256 of its required members' canonical JSON, in base64url."""
    members = {"crv": jwk["crv"], "kty": jwk["kty"], "x": jwk["x"], "y": jwk["y"]}
    return encode_base64url(hashlib.sha256(canonical_json(members).encode("utf-8")).digest())


def ec_public_key(x, y):
    """The P-256 public key of two 32-byte coordinates, each below the field's prime and the point on the curve; None
    otherwise."""
    if len(x) != 32 or len(y) != 32:
        return None
    if int.from_bytes(x, "big") >= P256_FIELD_PRIME or int.from_bytes(y, "big") >= P256_FIELD_PRIME:
        return None
    try:
        return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), _UNCOMPRESSED + x + y)
    except ValueError:
        return None


def ec_public_key_of(jwk):
    """The P-256 public key a JWK holds, or None: exactly its RFC 7638 members, kty EC and crv P-256, each coordinate the
    base64url of exactly 32 bytes in its one spelling and below the field's prime, the point on the curve. The twin of
    gbkey.ts's ecPublicKey, the one grammar of a P-256 key wherever one enters here: a certificate's pub and a release's
    root, so that both twins compile the same roots."""
    if not isinstance(jwk, dict) or sorted(jwk) != ["crv", "kty", "x", "y"] or jwk["kty"] != "EC" or jwk["crv"] != "P-256":
        return None
    x, y = decode_base64url(jwk["x"], 32), decode_base64url(jwk["y"], 32)
    return None if x is None or y is None else ec_public_key(x, y)


@dataclass(frozen=True)
class Signed:
    """A signed document read strictly: its body, its payload's bytes and the signature's 64 bytes."""

    body: dict
    payload: bytes
    signature: bytes


def _signed_parts(compact):
    if not isinstance(compact, str):
        refuse("anchor_malformed", "a signed document is a string")
    parts = compact.split(".")
    if len(parts) != 2:
        refuse("anchor_malformed", "a signed document is two base64url segments joined by one dot")
    if len(parts[0]) > _MAX_PAYLOAD_CHARS:
        refuse("anchor_malformed", f"the payload is past {MAX_PAYLOAD_BYTES} bytes")
    payload = decode_base64url(parts[0])
    if payload is None or len(payload) == 0:
        refuse("anchor_malformed", "the payload is not base64url as RFC 7515 writes it")
    signature = decode_base64url(parts[1], SIGNATURE_BYTES)
    if signature is None:
        refuse("anchor_malformed", f"the signature is not the base64url of {SIGNATURE_BYTES} bytes")
    try:
        text = payload.decode("utf-8")
    except UnicodeDecodeError:
        refuse("anchor_malformed", "the payload is not JSON in UTF-8")
    if not within_depth(text, MAX_NESTING):
        refuse("anchor_malformed", f"a body nests at most {MAX_NESTING} objects")
    try:
        value = json.loads(text)
    except ValueError:
        refuse("anchor_malformed", "the payload is not JSON in UTF-8")
    try:
        again = canonical_json(value)
    except TypeError as error:
        refuse("anchor_malformed", str(error) or "the payload is not the canonical JSON of its body")
    if again.encode("utf-8") != payload:
        refuse("anchor_malformed", "the payload is not the canonical JSON of its body")
    if not isinstance(value, dict):
        refuse("anchor_malformed", "a body is an object")
    return value, payload, signature


def _exact_members(value, names, what):
    if sorted(value) != sorted(names):
        refuse("anchor_malformed", f"{what} holds exactly {', '.join(sorted(names))}")


def _integer_in(value, low, high, name):
    if type(value) is not int or value < low or value > high:
        refuse("anchor_malformed", f"{name} is an integer in [{low}, {high}]")
    return value


def parse_certificate(compact):
    """A certificate's body, payload and signature, read strictly: anything else is anchor_malformed."""
    value, payload, signature = _signed_parts(compact)
    _exact_members(value, _CERTIFICATE_MEMBERS, "a certificate")
    if value["typ"] != CERTIFICATE_TYPE:
        refuse("anchor_malformed", f"a certificate's typ is {CERTIFICATE_TYPE}")
    if not is_kid(value["iss"]):
        refuse("anchor_malformed", "iss is a kid")
    if value["env"] not in ENVS:
        refuse("anchor_malformed", f"env is one of {', '.join(ENVS)}")
    if value["use"] not in USES:
        refuse("anchor_malformed", f"use is one of {', '.join(USES)}")
    if not is_kid(value["kid"]):
        refuse("anchor_malformed", "kid is a kid")
    pub = value["pub"]
    if ec_public_key_of(pub) is None:
        refuse("anchor_malformed", "pub is an EC P-256 JWK of exactly its members, 32-byte coordinates in their one spelling below the field's prime, a point of the curve")
    ver = _integer_in(value["ver"], 1, MAX_VERSION, "ver")
    min_ver = _integer_in(value["min_ver"], 1, ver, "min_ver")
    nbf = _integer_in(value["nbf"], 0, MAX_INSTANT, "nbf")
    exp = _integer_in(value["exp"], nbf + 1, MAX_INSTANT, "exp")
    replaces = value["replaces"]
    if replaces is not None and (not is_kid(replaces) or replaces == value["kid"]):
        refuse("anchor_malformed", "replaces is null or another kid")
    body = {
        "typ": CERTIFICATE_TYPE, "iss": value["iss"], "env": value["env"], "use": value["use"], "kid": value["kid"],
        "pub": {"kty": "EC", "crv": "P-256", "x": pub["x"], "y": pub["y"]},
        "ver": ver, "min_ver": min_ver, "nbf": nbf, "exp": exp, "replaces": replaces,
    }
    return Signed(body, payload, signature)


def parse_revocation(compact):
    """A revocation's body, payload and signature, read strictly."""
    value, payload, signature = _signed_parts(compact)
    _exact_members(value, ("typ", "iss", "revokes"), "a revocation")
    if value["typ"] != REVOCATION_TYPE:
        refuse("anchor_malformed", f"a revocation's typ is {REVOCATION_TYPE}")
    if not is_kid(value["iss"]) or not is_kid(value["revokes"]) or value["iss"] == value["revokes"]:
        refuse("anchor_malformed", "iss and revokes are two kids")
    return Signed({"typ": REVOCATION_TYPE, "iss": value["iss"], "revokes": value["revokes"]}, payload, signature)
