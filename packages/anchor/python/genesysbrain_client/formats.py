"""What a proof of a client's key is, in Python: the twin of packages/seal/src/formats.ts and htu.ts, as a client reads them.
The `typ` of each proof, the headers of the effect, the commitment's bytes, the canonical form of an origin, the constants
of the reply the core encrypts for a client, gbcrep/1, and of the masker's rendering beside it, gbreply/1, and the forms of a
project's id and a Space's as the server mints them.

AN ORIGIN IS REFUSED AS THE URL PARSER OF THE OTHER SIDE REFUSES IT. The TypeScript twin parses the origin and refuses it
unless writing it again gives the same text; urllib does not normalize, so this reads the canonical form itself: https, a
host in lowercase with no trailing dot, a host of digits a whole dotted quad, no default port and none with a leading zero,
no userinfo, no query, no fragment, a path with no dot segment and no trailing slash. The vectors hold the two to one answer
on each form (packages/client/vectors.json)."""

import hashlib
import ipaddress
import re
import secrets

from genesysbrain_anchor.gbkey import decode_base64url, encode_base64url

REQUEST_PROOF_TYP = "gbreq-proof+jws"
EXCHANGE_PROOF_TYP = "gbexch-proof+jws"
EXCHANGE_CLOSURE = "compromise"
IDEMPOTENCY_KEY = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
# A project's id and a Space's as the core mints them, read with fullmatch: what a client seals and sends holds to them.
MINTED_PROJECT_ID = re.compile(r"prj_[a-f0-9]{24}")
MINTED_SPACE_ID = re.compile(r"space_[a-f0-9]{24}")
MINTED_CONVERSATION_ID = re.compile(r"conv_[a-f0-9]{24}")
# A client's memory id, its first digit 0 to 7: masker-wire's CLIENT_MEMORY_ID, held to the vectors' memoryIds.
CLIENT_MEMORY_ID = re.compile(r"[0-7][a-f0-9]{31}")
RESERVED_MEMORY_ID = re.compile(r"[89a-f][0-9a-f]{31}")
# A history's page (packages/masker-wire/src/edge.ts): its size, 1 to PAGE_MOST; its cursor, the place of its last message, in decimal with no
# leading zero, to the last place a thread holds.
PAGE_MOST = 100
THREAD_POSITION_MOST = 2147483647
HISTORY_CURSOR = re.compile(r"[1-9][0-9]{0,9}")
# A speaker's zone (packages/masker-wire/src/edge.ts): her offset from UTC in whole minutes east of UTC, UTC-12 to UTC+14.
ZONE_LEAST = -720
ZONE_MOST = 840
# A typed write's selector (packages/masker-wire/src/typed.ts, SELECTOR): its type's id, @ and its version, read with fullmatch.
SELECTOR = re.compile(r"typ_[a-f0-9]{24}@[1-9][0-9]{0,5}")

# A strict tag of the grammar gbtag/1 (packages/gbtag/src/grammar.ts, TAG), anywhere in a text: what a write's payload copies.
STRICT_TAG = re.compile(r"\[(?:(?:PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}|(?:AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}"
                        r"|CARD_\*[0-9]{4}|PERSON_PENDING_[1-9][0-9]{0,5})\]")

# The most tags a write declares it copies (packages/masker-wire/src/copies.ts, COPIES_MOST).
COPIES_MOST = 64


def copied_tags(texts):
    """The strict tags of a write's clear texts, each once, in code unit order: what its header declares (copies.ts, copiedTags)."""
    # A tag is ASCII: its code points are its code units.
    return sorted({match.group(0) for text in texts for match in STRICT_TAG.finditer(text)})


def payload_texts(payload):
    """The clear texts of a write's payload a masking reads: a memory's content, or a typed write's string values and list items."""
    texts = [payload["content"]] if isinstance(payload.get("content"), str) else []
    records = payload.get("records")
    if not isinstance(records, list):
        return texts
    for record in records:
        if not isinstance(record, dict):
            continue
        for value in record.values():
            if isinstance(value, str):
                texts.append(value)
            elif isinstance(value, list):
                texts.extend(item for item in value if isinstance(item, str))
    return texts
ROTATION_PROOF_TYP = "gbrot-proof+jws"
# The proof that a client holds the key a credential is bound to at its issue: an API key's issue, rotation or adoption.
KEY_PROOF_TYP = "gbkey-proof+jws"
ENVELOPE_PROOF_TYP = "gbenv-proof+jws"
EFFECT_HEADERS = ("idempotency-key", "if-match", "gb-end-user")
# The encrypted reply's profile, gbcrep/1: its gbr, its typ, the members of its protected header
# and nothing else, the most bytes that header holds decoded, and why a client refuses a reply, in its order.
REPLY_PROFILE = "gbcrep/1"
REPLY_TYP = "gbcrep+jwe"
REPLY_HEADER_MEMBERS = ("alg", "cty", "enc", "epk", "gbr", "kid", "op", "rqh", "typ")
REPLY_HEADER_MAX_BYTES = 1024
# The most lists and objects a JSON text of the core's nests, its own the first, as a client reads one (packages/seal/src/formats.ts).
ANSWER_MOST_DEPTH = 64
# A search's mark (clear): the names a client marks for the answer's model, each of the organizations' cap in bytes at the most, and the
# width its list's JSON and its pad's zeros take together, every byte of each name escaped (packages/seal/src/formats.ts).
CLEAR_NAMES_MOST = 8
CLEAR_NAME_BYTES = 128
CLEAR_WIDTH = 2 + CLEAR_NAMES_MOST * (2 + 2 * CLEAR_NAME_BYTES) + (CLEAR_NAMES_MOST - 1)
REPLY_REFUSALS = ("reply_malformed", "reply_alg_unsupported", "reply_not_for_request", "reply_unauthentic")
# The masker's rendering beside a reply asked in clear, gbreply/1: its profile, its head's typ, the members of its head's two JSON segments
# and nothing else, the most bytes each holds decoded, and why a client refuses a rendering, in its order.
RENDERED_PROFILE = "gbreply/1"
RENDERED_TYP = "gbreply+jws"
RENDERED_PROTECTED_MEMBERS = ("alg", "kid", "typ")
RENDERED_PAYLOAD_MEMBERS = ("epk", "gbr", "op", "rd", "rk", "rqh")
RENDERED_HEAD_MAX_BYTES = 1024
RENDERED_REFUSALS = (
    "reply_malformed", "reply_alg_unsupported", "reply_not_for_request", "reply_not_for_result", "reply_signing_key_unknown", "reply_signature_invalid",
    "reply_unauthentic",
)
COMMITMENT_PREFIX = "gbk1."
COMMITMENT_DOMAIN = "gb/1/nonce"
NONCE_SALT_BYTES = 16

_ORIGIN = re.compile(r"https://(?P<host>[a-z0-9_]([a-z0-9_.-]*[a-z0-9_-])?|\[[0-9a-f:.]+\])(:(?P<port>[1-9][0-9]{0,4}))?(?P<path>(/[A-Za-z0-9._~%!$&'()*+,;=:@-]+)*)")


def _length_prefixed(data):
    return f"{len(data)}:".encode("ascii") + data


def commitment_bytes(jkt, salt):
    """What a commitment hashes: the domain, the key's thumbprint and the salt's bytes, each length-prefixed."""
    return _length_prefixed(COMMITMENT_DOMAIN.encode("ascii")) + _length_prefixed(jkt.encode("utf-8")) + _length_prefixed(salt)


def new_nonce_salt():
    """A new salt, 16 random bytes in canonical base64url, as the exchange's nonceSalt carries it."""
    return encode_base64url(secrets.token_bytes(NONCE_SALT_BYTES))


def nonce_commitment(jkt, nonce_salt):
    """The nonce that commits to the key of thumbprint `jkt` under `nonce_salt`, the base64url of 16 bytes."""
    salt = decode_base64url(nonce_salt, NONCE_SALT_BYTES)
    if salt is None:
        raise ValueError(f"a nonce's salt is the base64url of {NONCE_SALT_BYTES} bytes")
    return COMMITMENT_PREFIX + encode_base64url(hashlib.sha256(commitment_bytes(jkt, salt)).digest())


def origin_problem(origin):
    """Why `origin` is no canonical origin, or None."""
    if not isinstance(origin, str) or origin == "":
        return "an origin is a text"
    match = _ORIGIN.fullmatch(origin)
    if match is None:
        return "it is not https, a host in lowercase, an optional port and an optional path, with no query, fragment or userinfo"
    host, port, path = match.group("host"), match.group("port"), match.group("path")
    if not host.startswith("["):
        last = host.rsplit(".", 1)[-1]
        if last.isdigit() or last.startswith("0x"):
            try:
                if str(ipaddress.IPv4Address(host)) != host:
                    return "its address is not a whole dotted quad"
            except ValueError:
                return "its address is not a whole dotted quad"
    else:
        try:
            parsed = ipaddress.IPv6Address(host[1:-1])
        except ValueError:
            return "its address does not parse"
        if f"[{parsed.compressed}]" != host:
            return "its address is not written as its canonical form"
    if port is not None and (int(port) == 443 or int(port) > 65535):
        return "its port is the default, or none"
    if any(segment in (".", "..") or segment.lower() in ("%2e", ".%2e", "%2e.", "%2e%2e") for segment in path.split("/")):
        return "its path holds a dot segment"
    return None


def htu_of(origin, target):
    """The htu of a request to `target` at `origin`, as a client signs it: `target` the path and the query as it sends them."""
    problem = origin_problem(origin)
    if problem is not None:
        raise ValueError(f"the endpoint {origin!r} is refused: {problem}")
    if not target.startswith("/") or target.startswith("//") or "#" in target:
        raise ValueError("a target is an absolute path and its query, never a fragment")
    return origin + target


def at_place(position):
    """A place, from 0, as every refusal names one where it would otherwise send back what the caller wrote: in a list, among a
    mapping's members in the order member_order gives, among a call's inputs; the twin of packages/surface/src/jsonSchema.ts, atPlace."""
    return f"at place {position}, from 0"


# A name an object's member is listed first by, as ECMAScript lists an array index: an integer from 0 to 2^32 - 2, written canonically.
_ARRAY_INDEX = re.compile("0|[1-9][0-9]{0,9}")
_ARRAY_INDEX_MOST = 2**32 - 2


def _index_of(name):
    """The array index a mapping's name is as json writes it, or None: a text its characters, whatever a subclass of str would print, and
    an integer its decimal, whatever a subclass of int would; a truth value, None and a float, which json writes as true, false, null and a
    float's repr, are none, as a name json does not write is none."""
    if isinstance(name, str):
        text = str.__str__(name)
    else:
        text = int.__repr__(name) if isinstance(name, int) and not isinstance(name, bool) else ""
    return int(text) if text[:1].isdigit() and _ARRAY_INDEX.fullmatch(text) is not None and int(text) <= _ARRAY_INDEX_MOST else None


def whole_number(value):
    """A whole number a program hands, as an int: an int, or a float whole by its value, 2.0, which in JSON is the number 2 is and
    TypeScript reads as one; None for any other value, a truth value, and one past 2^53 - 1, which no double holds apart."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not abs(value) <= 2**53 - 1:
        return None
    return int(value) if isinstance(value, int) or value.is_integer() else None


def member_order(names):
    """A mapping's names in the order JSON.parse lists an object's members, which the TypeScript SDK and the core place a member by: the
    names of an array index first, ascending, then the others as given, each read as json writes it -- so that each SDK names a member at
    one place, whatever order a Python mapping holds it in, and an integer's name, which json writes as its decimal, as that text's."""
    names = list(names)
    # A text that begins with no digit is no array index: a mapping of such names, an answer's every object, is read in one look a name.
    first = sorted((name for name in names if (name[:1].isdigit() if type(name) is str else True) and _index_of(name) is not None), key=_index_of)
    if not first:
        return names
    listed = set(first)
    return first + [name for name in names if name not in listed]


__all__ = [
    "CLIENT_MEMORY_ID", "COMMITMENT_DOMAIN", "COMMITMENT_PREFIX", "EFFECT_HEADERS", "ENVELOPE_PROOF_TYP", "EXCHANGE_CLOSURE", "EXCHANGE_PROOF_TYP", "IDEMPOTENCY_KEY", "KEY_PROOF_TYP", "MINTED_CONVERSATION_ID", "MINTED_PROJECT_ID", "MINTED_SPACE_ID", "NONCE_SALT_BYTES",
    "RENDERED_HEAD_MAX_BYTES", "RENDERED_PAYLOAD_MEMBERS", "RENDERED_PROFILE", "RENDERED_PROTECTED_MEMBERS", "RENDERED_REFUSALS", "RENDERED_TYP",
    "REPLY_HEADER_MAX_BYTES", "REPLY_HEADER_MEMBERS", "REPLY_PROFILE", "REPLY_REFUSALS", "REPLY_TYP", "REQUEST_PROOF_TYP", "ROTATION_PROOF_TYP", "commitment_bytes",
    "at_place", "htu_of", "member_order", "new_nonce_salt", "nonce_commitment", "origin_problem", "whole_number",
]
