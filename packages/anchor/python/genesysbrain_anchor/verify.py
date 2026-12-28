"""The minimal verifier of the anchor, in Python: the twin of packages/anchor/src/verify.ts, what the Python SDK runs before it trusts
a key of the masker. THE CHECKS, IN THE FORMAT'S ORDER, each with its code: the format (anchor_malformed, gbkey.py); the root pinned
and not revoked (anchor_root_unknown, anchor_root_revoked); a certificate signed by the recovery root Rr, refused always
(anchor_use_mismatch); the signature (anchor_signature_invalid); the client's environment (anchor_env_mismatch); the use
(anchor_use_mismatch); the validity (anchor_not_yet_valid, anchor_expired); the kid, the key's thumbprint (anchor_kid_mismatch); the
rollback (anchor_rollback). THE ROOTS are those of the anchor a client is given, its installation's, each in its role: Rp signs the
operational certificates, Rr only Rp's revocation. A revocation the client accepts stops it where its anchor pins no other live main root:
Rp's certificates are refused as revoked and Rr's as the wrong use, until it is given an anchor with the new root. THE ROLLBACK STATE is
per (env, use): hot, the highest min_ver seen, kept if the client can; cold, the anchor's floor; a certificate whose ver is below either is
refused, though still valid. Time is the caller's, in seconds; an argument of the wrong kind raises TypeError or ValueError, never a refusal
code, which is a certificate's verdict, not its caller's. No module logs."""

from dataclasses import dataclass

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from .gbkey import (
    ENVS, MAX_INSTANT, MAX_VERSION, USES, ec_public_key_of, is_kid, parse_certificate, parse_revocation, refuse, thumbprint,
)

SLOTS = tuple(f"{env}/{use}" for env in ENVS for use in USES)


@dataclass(frozen=True)
class CompiledAnchor:
    """An anchor ready to verify against: its roots' keys imported once, by kid."""

    principal: dict
    recovery: dict
    floors: dict
    revoked: frozenset


def version_number(value):
    """A version's integer, from 0 to MAX_VERSION, read by its value as JSON holds a number -- 2 and 2.0 are one, as
    TypeScript's reader reads them, where json.loads makes the second a float --, or None. An anchor's floor and a
    snapshot's min_ver, so that both twins read each alike."""
    if type(value) is float and value.is_integer():
        value = int(value)
    return value if type(value) is int and 0 <= value <= MAX_VERSION else None


def _object_of(value, allowed):
    """A JSON object with no member past `allowed`: an anchor, a root's entry and a snapshot hold what their writer writes
    and nothing else, so that a misspelled member is refused rather than read as absent."""
    return isinstance(value, dict) and all(name in allowed for name in value)


def compile_anchor(spec):
    """The anchor a client is given -- {principal, recovery, floors?, revoked?}, as packages/anchor/vectors.json writes
    one -- checked, its grammar the format's wherever the two meet: no member past those four, a root's kid and jwk and
    nothing else; its roots P-256 keys in the grammar of a certificate's pub, each kid its key's thumbprint, a kid once and
    in one role only, at least one main root; a floor a version's integer of a known slot; a revoked root one of its own
    main roots. Anything else raises ValueError, never a refusal code."""
    if not _object_of(spec, ("principal", "recovery", "floors", "revoked")) or not isinstance(spec.get("principal"), list) or not isinstance(spec.get("recovery"), list):
        raise ValueError("an anchor lists its main roots and its recovery roots, and holds nothing past them but its floors and its revoked roots")
    if "floors" in spec and not isinstance(spec["floors"], dict):
        raise ValueError("an anchor's floors are an object of slots")
    if "revoked" in spec and not isinstance(spec["revoked"], list):
        raise ValueError("an anchor's revoked roots are a list of kids")

    def import_roots(roots, role):
        out = {}
        for root in roots:
            # The grammar first, then the kid over the text it read, as TypeScript reads it.
            if not _object_of(root, ("kid", "jwk")):
                raise ValueError(f"a {role} root is its kid and its jwk, nothing else")
            key = ec_public_key_of(root.get("jwk"))
            if key is None:
                raise ValueError(f"a {role} root is a P-256 key in the format's grammar: its JWK exactly crv, kty, x and y, each coordinate 32 bytes in its one spelling, below the field's prime, a point of the curve")
            kid = root.get("kid")
            if not is_kid(kid) or thumbprint(root["jwk"]) != kid:
                raise ValueError(f"a {role} root's kid is its key's thumbprint")
            if kid in out:
                raise ValueError(f"the {role} root {kid} is pinned twice")
            out[kid] = key
        return out

    principal = import_roots(spec["principal"], "main")
    recovery = import_roots(spec["recovery"], "recovery")
    if set(principal) & set(recovery):
        raise ValueError("a root is pinned in both roles")
    if not principal:
        raise ValueError("an anchor pins at least one main root")
    floors = {}
    for slot, floor in spec.get("floors", {}).items():
        if slot not in SLOTS:
            raise ValueError(f"no slot {slot}")
        if version_number(floor) is None:
            raise ValueError(f"the floor of {slot} is an integer from 0 to {MAX_VERSION}, a version's bound")
        floors[slot] = version_number(floor)
    for kid in spec.get("revoked", ()):
        if not isinstance(kid, str) or kid not in principal:
            raise ValueError(f"an anchor revokes only a main root it pins: {kid}")
    return CompiledAnchor(principal, recovery, floors, frozenset(spec.get("revoked", ())))


class MemoryAnchorState:
    """The hot state a client keeps between verifications, in memory: the highest min_ver per slot and the main roots it
    saw revoked. From a snapshot ({minVer, revoked}, as TypeScript's memoryAnchorState writes it) or empty."""

    def __init__(self, snapshot=None):
        # No snapshot is an empty state; a snapshot is an object of minVer and revoked, each optional -- absent is none --,
        # never null, nothing past them: one of another type, a falsy one ([], 0, "") among them, is refused, never read as
        # the empty state, which would forget every floor and revocation the client saw.
        snapshot = {} if snapshot is None else snapshot
        if not _object_of(snapshot, ("minVer", "revoked")) or not isinstance(snapshot.get("minVer", {}), dict):
            raise ValueError("a snapshot is an object of minVer, an object of slots, and revoked, or none")
        self._min_ver = {}
        for slot, value in snapshot.get("minVer", {}).items():
            if slot not in SLOTS or version_number(value) is None:
                raise ValueError(f"a snapshot's min_ver of {slot}")
            self._min_ver[slot] = version_number(value)
        revoked = snapshot.get("revoked", [])
        # A snapshot read back is held to what a state writes.
        if not isinstance(revoked, list) or not all(is_kid(kid) for kid in revoked):
            raise ValueError("a snapshot's revoked is a list of kids")
        self._revoked = set(revoked)

    def min_ver_seen(self, slot):
        return self._min_ver.get(slot, 0)

    def raise_min_ver(self, slot, min_ver):
        if min_ver > self.min_ver_seen(slot):
            self._min_ver[slot] = min_ver

    def is_revoked(self, root):
        return root in self._revoked

    def mark_revoked(self, root):
        self._revoked.add(root)

    def snapshot(self):
        return {"minVer": dict(self._min_ver), "revoked": sorted(self._revoked)}


class UnraisedState:
    """A state as a verification reads it, raised by none, the twin of TypeScript's unraisedState: what a certificate read before its
    start is checked against, so that no floor rises and no root is marked but where a key is taken."""

    def __init__(self, state):
        self._state = state

    def min_ver_seen(self, slot):
        return self._state.min_ver_seen(slot)

    def raise_min_ver(self, slot, min_ver):
        pass

    def is_revoked(self, root):
        return self._state.is_revoked(root)


@dataclass(frozen=True)
class VerifiedKey:
    """A key a certificate vouched for, as the client may use it."""

    env: str
    use: str
    kid: str
    pub: dict
    ver: int
    min_ver: int
    nbf: int
    exp: int
    replaces: object
    issuer: str

    def as_dict(self):
        """The key as TypeScript's VerifiedKey names its fields, as the vectors write them."""
        return {
            "env": self.env, "use": self.use, "kid": self.kid, "pub": dict(self.pub), "ver": self.ver, "minVer": self.min_ver,
            "nbf": self.nbf, "exp": self.exp, "replaces": self.replaces, "issuer": self.issuer,
        }


def check_now(now):
    """An instant of the caller's, in seconds."""
    if type(now) is not int or now < 0 or now > MAX_INSTANT:
        raise TypeError("now is a non-negative integer of seconds")
    return now


def _verifies(key, payload, signature):
    r, s = int.from_bytes(signature[:32], "big"), int.from_bytes(signature[32:], "big")
    try:
        key.verify(encode_dss_signature(r, s), payload, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature:
        return False
    return True


def verify_certificate(anchor, state, certificate, *, env, use, now):
    """A certificate checked in the format's order for a client of `env` about to use the key as `use` at `now`: its key
    returned and the hot rollback state raised to its min_ver; or AnchorRefused with the first check that fails."""
    if env not in ENVS:
        raise ValueError(f"a client's environment is one of {', '.join(ENVS)}")
    if use not in USES:
        raise ValueError(f"a use is one of {', '.join(USES)}")
    check_now(now)
    signed = parse_certificate(certificate)
    body = signed.body
    main = anchor.principal.get(body["iss"])
    recovery = body["iss"] in anchor.recovery
    if main is None and not recovery:
        refuse("anchor_root_unknown", f"no pinned root is {body['iss']}")
    if body["iss"] in anchor.revoked or state.is_revoked(body["iss"]):
        refuse("anchor_root_revoked", f"the root {body['iss']} is revoked")
    if main is None:
        refuse("anchor_use_mismatch", "a recovery root signs only a main root's revocation, never a certificate")
    if not _verifies(main, signed.payload, signed.signature):
        refuse("anchor_signature_invalid", "the root's signature does not hold")
    if body["env"] != env:
        refuse("anchor_env_mismatch", f"a {body['env']} certificate for a {env} client")
    if body["use"] != use:
        refuse("anchor_use_mismatch", f"a {body['use']} certificate where {use} is wanted")
    if now < body["nbf"]:
        refuse("anchor_not_yet_valid", f"valid from {body['nbf']}, now {now}")
    if now >= body["exp"]:
        refuse("anchor_expired", f"valid until {body['exp']}, now {now}")
    if thumbprint(body["pub"]) != body["kid"]:
        refuse("anchor_kid_mismatch", "the kid is not the key's RFC 7638 thumbprint")
    slot = f"{body['env']}/{body['use']}"
    floor = max(anchor.floors.get(slot, 0), state.min_ver_seen(slot))
    if body["ver"] < floor:
        refuse("anchor_rollback", f"version {body['ver']} below {floor} for {slot}")
    state.raise_min_ver(slot, body["min_ver"])
    return VerifiedKey(
        body["env"], body["use"], body["kid"], body["pub"], body["ver"], body["min_ver"], body["nbf"], body["exp"],
        body["replaces"], body["iss"],
    )


def accept_revocation(anchor, state, revocation):
    """A main root's revocation, signed by a recovery root, checked and kept in the state. The order: the format, the
    signer pinned and a recovery root (a main root revokes nothing), its signature, the revoked root a pinned main one."""
    signed = parse_revocation(revocation)
    body = signed.body
    signer = anchor.recovery.get(body["iss"])
    if signer is None:
        code = "anchor_use_mismatch" if body["iss"] in anchor.principal else "anchor_root_unknown"
        refuse(code, f"{body['iss']} is no pinned recovery root")
    if not _verifies(signer, signed.payload, signed.signature):
        refuse("anchor_signature_invalid", "the recovery root's signature does not hold")
    if body["revokes"] not in anchor.principal:
        refuse("anchor_root_unknown", f"{body['revokes']} is no pinned main root")
    state.mark_revoked(body["revokes"])
    return {"revoked": body["revokes"]}
