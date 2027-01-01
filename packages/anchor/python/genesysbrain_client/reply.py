"""gbcrep/1 as a client opens it, in Python, and the masker's rendering beside it, gbreply/1: the twin of packages/client/src/reply.ts on
`cryptography`. The reply the core encrypted for the reply key this client minted for the request, a compact
JWE, ECDH-ES and A256GCM on P-256; beside it, asked in clear, the masker's head, a JWS ES256 of its reply-signing key binding the request
and the masked result, and its piece, the frame sealed for the same reply key, which the core relays and cannot open.

THE CHECKS, IN THEIR ORDER, each its own code of the client's, the TypeScript twin's in its order. gbcrep/1's: the form, reply_malformed,
which a reply in clear is too; the algorithms, reply_alg_unsupported; this request's, reply_not_for_request; the AEAD, reply_unauthentic.
Then a rendering's: its form; its algorithms; this request's; the masked result's, reply_not_for_result; its key, reply_signing_key_unknown;
its signature, reply_signature_invalid; its piece's AEAD; its frame. The plaintext's schema and places are the caller's (rendering.py)."""

import hashlib
import json
import math

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from genesysbrain_anchor.gbkey import canonical_json, decode_base64url, ec_public_key_of, encode_base64url, thumbprint, within_depth

from .envelope import concat_kdf
from .formats import (
    ANSWER_MOST_DEPTH, RENDERED_HEAD_MAX_BYTES, RENDERED_PAYLOAD_MEMBERS, RENDERED_PROFILE, RENDERED_PROTECTED_MEMBERS, RENDERED_TYP, REPLY_HEADER_MAX_BYTES,
    REPLY_HEADER_MEMBERS, REPLY_PROFILE, REPLY_TYP, whole_number,
)
from .frame import decode_frame
from .keys import sha256_base64url

# The most characters a protected segment holds: the base64url of REPLY_HEADER_MAX_BYTES.
_HEADER_MAX_CHARACTERS = math.ceil(REPLY_HEADER_MAX_BYTES * 4 / 3)
# The most characters each JSON segment of a rendering's head holds: the base64url of RENDERED_HEAD_MAX_BYTES.
_HEAD_SEGMENT_MAX_CHARACTERS = math.ceil(RENDERED_HEAD_MAX_BYTES * 4 / 3)


class ReplyRefused(Exception):
    """A reply the client does not open, and why: one of REPLY_REFUSALS or RENDERED_REFUSALS, the client's code."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _no_constant(name):
    # JSON.parse reads no NaN, Infinity or -Infinity: neither does this, so that the twins read one body alike.
    raise ValueError(f"no JSON holds {name}")


def _integer(token):
    # JSON.parse reads digits as the double nearest them: their int is that double's, digits past its range the infinity they read to.
    value = float(token)
    return int(value) if math.isfinite(value) else value


def _names_once(members):
    # An object's members, none sharing a name: a mapping json wrote whose names it writes as one text, 3 and "3", is no JSON object.
    held = dict(members)
    if len(held) != len(members):
        raise ValueError("an object of two members of one name")
    return held


def parse_json(text, *, names_once=False, whole=False):
    """A JSON text as JSON.parse reads it, so that the two readers give one value for each number: the double nearest its digits, one
    written in digits alone as that double's int -- 1000000000000000100 is 1000000000000000128 --, and no NaN or Infinity; with
    names_once, an object of two members of one name a ValueError, where JSON.parse keeps the last; with whole, a number whole by its value
    an int however it is written, 540.0 as 540, which is how JSON.stringify writes it again."""
    return json.loads(text, parse_int=_integer, parse_float=_whole_or_double if whole else None, parse_constant=_no_constant, object_pairs_hook=_names_once if names_once else None)


def _whole_or_double(text):
    """A number written with a point or an exponent: its int where it is whole, else its double."""
    value = float(text)
    number = whole_number(value)
    return value if number is None else number


def _segment_json(segment):
    """The JSON of a base64url segment, its UTF-8 read strictly and held to ANSWER_MOST_DEPTH before it is parsed, or None."""
    data = decode_base64url(segment)
    if data is None:
        return None
    try:
        text = data.decode("utf-8")
        return parse_json(text) if within_depth(text, ANSWER_MOST_DEPTH) else None
    except (UnicodeDecodeError, ValueError):
        return None


def _canonical_as_came(segment, parsed):
    """Whether a signed segment is the canonical JSON of what it parses to, byte for byte: its one spelling, which its signature covers."""
    try:
        return encode_base64url(canonical_json(parsed).encode("utf-8")) == segment
    except (TypeError, ValueError):
        return False


def _answer_of(body, rendering):
    """The body's form, gbcrep/1's first check: the reply, and a rendering beside it where the operation may have one, nothing else."""
    try:
        answer = parse_json(body) if within_depth(body, ANSWER_MOST_DEPTH) else None
    except (ValueError, TypeError):
        raise ReplyRefused("reply_malformed") from None
    if not isinstance(answer, dict) or not isinstance(answer.get("reply"), str):
        raise ReplyRefused("reply_malformed")
    with_rendering = rendering and sorted(answer) == ["rendered", "reply"]
    if not with_rendering and list(answer) != ["reply"]:
        raise ReplyRefused("reply_malformed")
    rendered = answer.get("rendered")
    if with_rendering and (not isinstance(rendered, dict) or sorted(rendered) != ["head", "piece"] or not isinstance(rendered["head"], str)
                           or not isinstance(rendered["piece"], str)):
        raise ReplyRefused("reply_malformed")
    return answer["reply"], rendered if with_rendering else None


def _opened_reply(compact, reply_key, operation_id, proof):
    """gbcrep/1's compact form opened for the request it answers, its checks in their order after the body's: its plaintext's bytes."""
    segments = compact.split(".", 4)
    if len(segments) != 5 or segments[1] != "":
        raise ReplyRefused("reply_malformed")
    protected, _, iv_segment, ciphertext_segment, tag_segment = segments
    if len(protected) > _HEADER_MAX_CHARACTERS:
        raise ReplyRefused("reply_malformed")
    header_bytes = decode_base64url(protected)
    iv, ciphertext, tag = decode_base64url(iv_segment, 12), decode_base64url(ciphertext_segment), decode_base64url(tag_segment, 16)
    if header_bytes is None or iv is None or ciphertext is None or tag is None:
        raise ReplyRefused("reply_malformed")
    try:
        text = header_bytes.decode("utf-8")
        header = parse_json(text) if within_depth(text, ANSWER_MOST_DEPTH) else None
    except (UnicodeDecodeError, ValueError):
        raise ReplyRefused("reply_malformed") from None
    if not isinstance(header, dict) or sorted(header) != list(REPLY_HEADER_MEMBERS):
        raise ReplyRefused("reply_malformed")
    # The algorithms, the profile's names, and the ephemeral key a point of P-256 in its one spelling.
    if header["alg"] != "ECDH-ES" or header["enc"] != "A256GCM" or header["typ"] != REPLY_TYP or header["cty"] != "application/json" or header["gbr"] != REPLY_PROFILE:
        raise ReplyRefused("reply_alg_unsupported")
    ephemeral = ec_public_key_of(header["epk"])
    if ephemeral is None:
        raise ReplyRefused("reply_alg_unsupported")
    # This request's: its reply key, its operation, its proof.
    if header["kid"] != reply_key.thumbprint or header["op"] != operation_id or header["rqh"] != sha256_base64url(proof):
        raise ReplyRefused("reply_not_for_request")
    # The AEAD, the protected segment as it came its associated data.
    try:
        return AESGCM(concat_kdf(reply_key.private_key.exchange(ec.ECDH(), ephemeral))).decrypt(iv, ciphertext + tag, protected.encode("ascii"))
    except InvalidTag:
        raise ReplyRefused("reply_unauthentic") from None


def _opened_rendering(rendered, plaintext, reply_key, operation_id, proof, signing_key):
    """The rendering beside a reply opened (gbreply/1), its checks in their order, `plaintext` the masked result `rd` must be the digest
    of: the frame's sections."""
    # 1. The form: a head of three segments, each JSON one within its bound, a signature of 64 bytes; a piece of three, its IV and tag.
    head, piece = rendered["head"].split(".", 2), rendered["piece"].split(".", 2)
    if len(head) != 3 or len(piece) != 3:
        raise ReplyRefused("reply_malformed")
    protected_segment, payload_segment, signature_segment = head
    iv_segment, ciphertext_segment, tag_segment = piece
    if len(protected_segment) > _HEAD_SEGMENT_MAX_CHARACTERS or len(payload_segment) > _HEAD_SEGMENT_MAX_CHARACTERS:
        raise ReplyRefused("reply_malformed")
    signature, iv = decode_base64url(signature_segment, 64), decode_base64url(iv_segment, 12)
    ciphertext, tag = decode_base64url(ciphertext_segment), decode_base64url(tag_segment, 16)
    if signature is None or iv is None or ciphertext is None or tag is None:
        raise ReplyRefused("reply_malformed")
    protected, payload = _segment_json(protected_segment), _segment_json(payload_segment)
    if (not isinstance(protected, dict) or sorted(protected) != list(RENDERED_PROTECTED_MEMBERS) or not isinstance(payload, dict)
            or sorted(payload) != list(RENDERED_PAYLOAD_MEMBERS) or not _canonical_as_came(protected_segment, protected)
            or not _canonical_as_came(payload_segment, payload)):
        raise ReplyRefused("reply_malformed")
    # 2. The algorithms: ES256, the head's typ and the profile, a kid of a key's shape, the piece's ephemeral key a point of P-256.
    if protected["alg"] != "ES256" or protected["typ"] != RENDERED_TYP or payload["gbr"] != RENDERED_PROFILE or decode_base64url(protected["kid"], 32) is None:
        raise ReplyRefused("reply_alg_unsupported")
    ephemeral = ec_public_key_of(payload["epk"])
    if ephemeral is None:
        raise ReplyRefused("reply_alg_unsupported")
    # 3. This request's, and 4. this masked result's: what the core relayed beside the reply it encrypted, unchanged.
    if payload["rk"] != reply_key.thumbprint or payload["op"] != operation_id or payload["rqh"] != sha256_base64url(proof):
        raise ReplyRefused("reply_not_for_request")
    if payload["rd"] != encode_base64url(hashlib.sha256(plaintext).digest()):
        raise ReplyRefused("reply_not_for_result")
    # 5. The reply-signing key its head names, and 6. its signature over the signing input, ES256 in the IEEE P1363 form.
    # Of the one grammar: a member beside its coordinates, or a second spelling, is no key.
    key = signing_key(protected["kid"])
    verifier = None if key is None else ec_public_key_of(key)
    if verifier is None or thumbprint(key) != protected["kid"]:
        raise ReplyRefused("reply_signing_key_unknown")
    signing_input = f"{protected_segment}.{payload_segment}".encode("ascii")
    try:
        verifier.verify(encode_dss_signature(int.from_bytes(signature[:32], "big"), int.from_bytes(signature[32:], "big")), signing_input, ec.ECDSA(hashes.SHA256()))
    except (InvalidSignature, ValueError):
        raise ReplyRefused("reply_signature_invalid") from None
    # 7. The piece, the head's signing input its associated data; then its frame, read strictly.
    try:
        frame = AESGCM(concat_kdf(reply_key.private_key.exchange(ec.ECDH(), ephemeral))).decrypt(iv, ciphertext + tag, signing_input)
    except InvalidTag:
        raise ReplyRefused("reply_unauthentic") from None
    sections = decode_frame(frame)
    if sections is None:
        raise ReplyRefused("reply_malformed")
    return sections


def open_reply(body, reply_key, operation_id, proof):
    """The reply `body` -- the answer's text as it came -- opened for the request it answers: `reply_key` the ReplyKey the client
    minted for it, `operation_id` its operation, `proof` the value of the proof header it sent. Its plaintext's bytes, or
    ReplyRefused with the code that refuses it; a body that carries a rendering is reply_malformed here (open_rendered reads it)."""
    compact, _ = _answer_of(body, False)
    return _opened_reply(compact, reply_key, operation_id, proof)


def open_rendered(body, reply_key, operation_id, proof, signing_key):
    """The reply `body` of an operation a rendering may answer, opened as open_reply opens it, and the rendering beside it where there is
    one: `signing_key` a function of a kid to the reply-signing key's public JWK, verified with the anchor, or None. Its plaintext's
    bytes and its frame's sections, None where the body carries no rendering; or ReplyRefused with the code that refuses it."""
    compact, rendered = _answer_of(body, True)
    plaintext = _opened_reply(compact, reply_key, operation_id, proof)
    if rendered is None:
        return plaintext, None
    return plaintext, _opened_rendering(rendered, plaintext, reply_key, operation_id, proof, signing_key)


__all__ = ["ReplyRefused", "open_rendered", "open_reply", "parse_json"]
