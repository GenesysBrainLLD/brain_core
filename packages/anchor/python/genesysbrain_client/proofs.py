"""The proofs of a client's key, in Python: the twin of packages/client/src/proofs.ts, each an ES256 JWS, its signature r and s
of 32 bytes each, its payload the canonical JSON of its members (docs/architecture/formats/client.md): the exchange's, a request's, the
rotation's two, a key's at its issue, and the envelope's detached one. The instant is the caller's, `iat` in seconds. The URL
comes from the client's profile's endpoint, which is canonical, and the request's target as it will send it. A client follows
no redirect with a proof: it names the URL it started from."""

from dataclasses import dataclass

from genesysbrain_anchor.gbkey import canonical_json, encode_base64url

from .formats import EFFECT_HEADERS, ENVELOPE_PROOF_TYP, EXCHANGE_CLOSURE, EXCHANGE_PROOF_TYP, KEY_PROOF_TYP, REQUEST_PROOF_TYP, ROTATION_PROOF_TYP, htu_of
from .keys import sha256_base64url


def _segment(text):
    return encode_base64url(text.encode("utf-8"))


def _signed_proof(key, header, payload):
    signing_input = _segment(canonical_json(header)) + "." + _segment(canonical_json(payload))
    return signing_input + "." + encode_base64url(key.sign(signing_input.encode("ascii")))


def exchange_proof(key, origin, iat, provider_token, target="/v1/sessions", close_compromise=False):
    """The exchange's proof: ath the SHA-256 of the provider's token, no key in its header, which the body presents; closure exactly when the body asks for one."""
    payload = {"htm": "POST", "htu": htu_of(origin, target), "iat": iat, "ath": sha256_base64url(provider_token)}
    if close_compromise:
        payload["closure"] = EXCHANGE_CLOSURE
    return _signed_proof(key, {"alg": "ES256", "typ": EXCHANGE_PROOF_TYP}, payload)


def effect_headers_digest(headers=None):
    """hh: the SHA-256 of the canonical JSON of the headers of the effect a request carries, by their lowercase names."""
    present = {name: (headers or {})[name] for name in EFFECT_HEADERS if name in (headers or {})}
    return sha256_base64url(canonical_json(present))


def request_proof(key, method, origin, target, iat, bearer, body=None, headers=None):
    """A request's proof, GB-Request-Proof: the public jwk in its protected header. A body none or empty holds no bh."""
    data = body.encode("utf-8") if isinstance(body, str) else body
    payload = {"htm": method, "htu": htu_of(origin, target), "iat": iat, "ath": sha256_base64url(bearer), "hh": effect_headers_digest(headers)}
    if data:
        payload["bh"] = sha256_base64url(data)
    return _signed_proof(key, {"alg": "ES256", "jwk": key.public_jwk, "typ": REQUEST_PROOF_TYP}, payload)


@dataclass(frozen=True)
class RotationRequest:
    """A rotation's body: the new key, and each key's proof over the one object, the old key's naming the new one."""

    new_client_key: dict
    old_key_proof: str
    new_key_proof: str

    def body(self):
        """The members as the route reads them."""
        return {"newClientKey": self.new_client_key, "oldKeyProof": self.old_key_proof, "newKeyProof": self.new_key_proof}


def rotation_proofs(old_key, new_key, origin, iat, bearer, target="/v1/sessions/current/rotations"):
    """The two proofs of a rotation, ready for its body."""
    common = {"htm": "POST", "htu": htu_of(origin, target), "iat": iat, "ath": sha256_base64url(bearer), "new_jkt": new_key.thumbprint}
    return RotationRequest(
        new_key.public_jwk,
        _signed_proof(old_key, {"alg": "ES256", "jwk": old_key.public_jwk, "typ": ROTATION_PROOF_TYP}, common),
        _signed_proof(new_key, {"alg": "ES256", "jwk": new_key.public_jwk, "typ": ROTATION_PROOF_TYP}, common),
    )


def key_proof(key, origin, target, iat, bearer, method="POST"):
    """A key's proof at its issue, its rotation or its adoption, the body's clientKeyProof: signed by the key the body binds, which
    its header does not carry, over the request that binds it, `target` its path and its query as sent -- a dry run is another
    request -- and `bearer` the session's that asks (docs/architecture/formats/client.md, "The proof of a key at its issue")."""
    payload = {"htm": method, "htu": htu_of(origin, target), "iat": iat, "ath": sha256_base64url(bearer)}
    return _signed_proof(key, {"alg": "ES256", "typ": KEY_PROOF_TYP}, payload)


def envelope_proof(key, envelope, origin, target, end_user=None):
    """The envelope's detached proof, GB-Envelope-Proof, `<protected>..<signature>`, over the exact bytes of the compact
    envelope: its header holds kid, htu and, exactly with GB-End-User, eu; the envelope's own header does not change."""
    header = {"alg": "ES256", "typ": ENVELOPE_PROOF_TYP, "kid": key.thumbprint, "htu": htu_of(origin, target)}
    if end_user is not None:
        header["eu"] = sha256_base64url(end_user)
    protected = _segment(canonical_json(header))
    return protected + ".." + encode_base64url(key.sign((protected + "." + encode_base64url(envelope.encode("utf-8"))).encode("ascii")))
