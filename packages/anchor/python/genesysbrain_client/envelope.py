"""gbenv/1 as a client seals it, in Python: the twin of packages/client/src/envelope.ts on `cryptography`. A compact JWE, ECDH-ES
and A256GCM on P-256, for the masker's ingress key, its encrypted key empty; the content key the Concat KDF of RFC 7518,
section 4.6, with apu and apv empty, over a new ephemeral key's agreement; the associated data the ASCII of the protected
header as the compact form writes it; the plaintext the payload padded to its class, its length inside. A client seals only to
a key the anchor's verifier returned (genesysbrain_anchor)."""

import hashlib
import json
import secrets
import uuid
from collections.abc import Mapping
from dataclasses import dataclass

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from genesysbrain_anchor.gbkey import ec_public_key_of, encode_base64url

from .formats import (
    CLIENT_MEMORY_ID, HISTORY_CURSOR, IDEMPOTENCY_KEY, MINTED_CONVERSATION_ID, MINTED_PROJECT_ID, MINTED_SPACE_ID, PAGE_MOST, RESERVED_MEMORY_ID,
    COPIES_MOST, SELECTOR, STRICT_TAG, THREAD_POSITION_MOST, ZONE_LEAST, ZONE_MOST,
)
from .keys import _public_jwk, credential_digest

ENVELOPE_TTL_SECONDS = 60

# A conversation's members, on its operations alone, each of its form (packages/seal/src/conversation.ts): a turn names all four, and may
# name the private fact of hers its asker publishes and its speaker's zone; a history its conversation and its Space, and may name its
# page's size and cursor.
CONVERSATION_HEADERS = {"chat": ("conv", "csp", "msg", "want"), "history": ("conv", "csp")}
CONVERSATION_OPTIONS = {"chat": ("pub", "zone"), "history": ("lim", "cur")}
CONVERSATION_FORMS = {
    "conv": lambda value: isinstance(value, str) and MINTED_CONVERSATION_ID.fullmatch(value) is not None,
    "csp": lambda value: isinstance(value, str) and MINTED_SPACE_ID.fullmatch(value) is not None,
    "msg": lambda value: isinstance(value, str) and CLIENT_MEMORY_ID.fullmatch(value) is not None,
    "want": lambda value: isinstance(value, str) and value in ("rows", "answer", "reason"),
    "pub": lambda value: isinstance(value, str) and RESERVED_MEMORY_ID.fullmatch(value) is not None,
    "zone": lambda value: type(value) is int and ZONE_LEAST <= value <= ZONE_MOST,
    "lim": lambda value: type(value) is int and 1 <= value <= PAGE_MOST,
    "cur": lambda value: isinstance(value, str) and HISTORY_CURSOR.fullmatch(value) is not None and int(value) <= THREAD_POSITION_MOST,
}


@dataclass(frozen=True)
class IngressKey:
    """The ingress key a client seals to, as the anchor's verifier returns it."""

    kid: str
    jwk: dict


def concat_kdf(shared):
    """RFC 7518, section 4.6.2's Concat KDF for ECDH-ES in direct agreement and A256GCM: 256 bits, one round."""
    algorithm = b"A256GCM"
    return hashlib.sha256(
        (1).to_bytes(4, "big") + shared + len(algorithm).to_bytes(4, "big") + algorithm + (0).to_bytes(4, "big") + (0).to_bytes(4, "big") + (256).to_bytes(4, "big"),
    ).digest()


def envelope_class(length):
    """A content's class: the least power of two that holds its bytes, 1 at the least."""
    size = 1
    while size < length:
        size *= 2
    return size


def envelope_plaintext(content):
    """What a client seals: the content's length in 4 bytes, big-endian, the content, zeros to its class (docs/architecture/formats/client.md)."""
    return len(content).to_bytes(4, "big") + content + bytes(envelope_class(len(content)) - len(content))


def _header_json(header):
    """The header's JSON, its members sorted at every level, an array's order kept, as the TypeScript twin writes it. Its names
    are ASCII, where sort_keys and UTF-16's order agree."""
    return json.dumps(header, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _conversation_members(conversation, operation):
    """The members of `conversation` the header holds: on a conversation's operation exactly the ones it names and the options
    given, each of its form; on any other none; or a ValueError before anything is sealed."""
    if operation not in CONVERSATION_HEADERS:
        if conversation is None:
            return {}
        raise ValueError("conversation: a conversation's operations alone, chat and history")
    given = {} if conversation is None else conversation
    named = CONVERSATION_HEADERS[operation]
    allowed = named + CONVERSATION_OPTIONS[operation]
    if not isinstance(given, Mapping) or any(member not in allowed for member in given):
        raise ValueError(f"conversation: {operation} names {', '.join(allowed)} alone")
    held = named + tuple(member for member in CONVERSATION_OPTIONS[operation] if member in given)
    for member in held:
        if not CONVERSATION_FORMS[member](given.get(member)):
            raise ValueError(f"conversation.{member}: missing, or not of its form")
    return {member: given[member] for member in held}


def _consent_of(consent):
    """The consent as the header holds it: its mode, masked or clear, and no other member, or a ValueError before anything is sealed."""
    if not isinstance(consent, Mapping) or list(consent) != ["mode"] or consent["mode"] not in ("masked", "clear"):
        raise ValueError("consent: { mode: masked } or { mode: clear }, and no other member")
    return {"mode": consent["mode"]}


def seal_envelope_with(request, ephemeral, iv, mid):
    """The envelope, sealed with a fixed ephemeral private key, IV and mid: the suites' door to the bytes; a client's is
    seal_envelope."""
    ingress = ec_public_key_of(request["ingress_key"].jwk)
    if ingress is None:
        raise ValueError("an ingress key is a P-256 key")
    ttl = request.get("ttl_seconds", ENVELOPE_TTL_SECONDS)
    header = {
        "typ": "gb-sealed+jwe", "cty": "application/json", "alg": "ECDH-ES", "enc": "A256GCM", "v": 1, "epk": _public_jwk(ephemeral.public_key()),
        "kid": request["ingress_key"].kid, "ws": request["workspace"], "sp": list(request["spaces"]), "sid": credential_digest(request["bearer"]),
        "op": request["operation"], "ph": "create", "consent": _consent_of(request["consent"]), "mid": mid, "iat": request["iat"], "exp": request["iat"] + ttl,
    }
    if request.get("idempotency_key") is not None:
        if not IDEMPOTENCY_KEY.fullmatch(request["idempotency_key"]):
            raise ValueError("an idempotency key is a lowercase UUIDv4, unquoted")
        header["idk"] = request["idempotency_key"]
    if request.get("reply_key") is not None:
        header["rpk"] = request["reply_key"]
    header.update(_conversation_members(request.get("conversation"), request["operation"]))
    # A typed write's selector, an ingest's alone, its payload's type restated: what the core reads the type's version by before the masking.
    if request.get("selector") is not None:
        if request["operation"] != "ingest" or not isinstance(request["selector"], str) or SELECTOR.fullmatch(request["selector"]) is None:
            raise ValueError("selector: an ingest's alone, a type's id, @ and its version")
        header["sel"] = request["selector"]
    # The strict tags an ingest's payload holds, each once in code unit order: what the core reads a writing its writer reads in clear for.
    if request.get("copies") is not None:
        copies = request["copies"]
        if request["operation"] != "ingest" or not isinstance(copies, list) or not 1 <= len(copies) <= COPIES_MOST \
                or not all(isinstance(tag, str) and STRICT_TAG.fullmatch(tag) is not None for tag in copies) \
                or any(copies[i - 1] >= copies[i] for i in range(1, len(copies))):
            raise ValueError("copies: an ingest's alone, its payload's strict tags, each once in code unit order")
        header["cpy"] = list(copies)
    # The project and the Spaces as the header holds them, whatever wrote them: each in the form the server mints, one Space at least, or nothing is sealed.
    if not isinstance(header["ws"], str) or MINTED_PROJECT_ID.fullmatch(header["ws"]) is None:
        raise ValueError("workspace: a project's id, prj_ and 24 lowercase hex, as the server mints it")
    if not header["sp"]:
        raise ValueError("spaces: one Space's id at least, space_ and 24 lowercase hex, as the server mints it")
    for at, space in enumerate(header["sp"]):
        if not isinstance(space, str) or MINTED_SPACE_ID.fullmatch(space) is None:
            raise ValueError(f"spaces[{at}]: a Space's id, space_ and 24 lowercase hex, as the server mints it")
    protected = encode_base64url(_header_json(header).encode("utf-8"))
    content_key = concat_kdf(ephemeral.exchange(ec.ECDH(), ingress))
    payload = request["payload"].encode("utf-8") if isinstance(request["payload"], str) else request["payload"]
    sealed = AESGCM(content_key).encrypt(iv, envelope_plaintext(bytes(payload)), protected.encode("ascii"))
    return ".".join((protected, "", encode_base64url(iv), encode_base64url(sealed[:-16]), encode_base64url(sealed[-16:])))


def seal_envelope(request):
    """An envelope sealed for the masker: a new ephemeral key, a new IV and a new mid for each. `request` holds ingress_key,
    workspace, spaces, bearer, operation, consent, iat and payload; and, as the operation wants, idempotency_key, reply_key,
    conversation and ttl_seconds."""
    return seal_envelope_with(request, ec.generate_private_key(ec.SECP256R1()), secrets.token_bytes(12), str(uuid.uuid4()))
