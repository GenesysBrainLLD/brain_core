"""Every case of packages/client/vectors.json through the Python client (genesysbrain_client/): each format byte for byte, each
signature verified, a key's PKCS#8 loaded to its thumbprint or refused, as the TypeScript package (packages/client/src/vectors.test.ts)
does on the same file; an envelope of the file opens under jose (tools/client/joseInterop.test.ts). The `document` part runs the
document flow (document.py) on a fake transport, as packages/client/src/document.test.ts runs the TypeScript one, to the same readings:
one version on every page, mintedVersionId standing for a minted id; closes, and the answer's openVersion; a declared document's speaker
and source on every page and in a stop; every memory id of a client's form; pageLists and memoryIds holding the twin's readers to the
texts masker-wire's own pass. The client format's table of each function in both clients holds this client's entries to its names, every group
of the file to a row, and each row to the proofs of its groups (PROOFS, binding_faults). CI runs it in the gates' job, on the anchor's
environment (.github/workflows/ci.yml); by hand, from the environment `uv sync --frozen` makes in this directory:
python -I packages/anchor/python/client_vectors_test.py"""

import contextlib
import decimal
import hashlib
import inspect
import json
import locale
import os
import re
import secrets
import struct
import sys
import types
import unittest
import uuid
from unittest import mock

# Imported by its path: under -I the script's directory is not on sys.path. No bytecode is written beside it.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from cryptography.exceptions import InvalidSignature  # noqa: E402
from cryptography.hazmat.primitives import hashes  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature  # noqa: E402
from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # noqa: E402

import genesysbrain_client  # noqa: E402
import genesysbrain_client.rendering as reading  # noqa: E402
import genesysbrain_client.reply as opener  # noqa: E402
from genesysbrain_anchor.gbkey import canonical_json, decode_base64url, ec_public_key_of, encode_base64url, thumbprint, within_depth  # noqa: E402
from genesysbrain_client import (  # noqa: E402
    DEFAULT_MAX_ATTEMPTS, DEFAULT_RETRY_DELAY_MS, KEY_PROOF_TYP, MAX_CONTENT_UNITS, MAX_PAGE_LIST_RUNS, MAX_PAGE_NUMBER, DocumentAnswer, DocumentIngested, DocumentPage,
    DocumentStopped, DocumentVersion, IngressKey, PageAttemptsSpent, PageRefused, PageUnsendable, ReplyKey, ReplyRefused, WHITE_SPACE, concat_kdf, content_units,
    credential_digest, envelope_proof, exchange_proof, export_client_key, generate_client_key, generate_reply_key, htu_of, in_client_form, ingest_document, key_proof,
    load_client_key, load_client_key_pkcs8, new_document_id, new_memory_id, new_nonce_salt, nonce_commitment, open_reply, origin_problem, request_proof, rotation_proofs,
    seal_envelope,
)
from genesysbrain_client.document import (  # noqa: E402
    CLIENT_MEMORY_ID, DOCUMENT_VERSION, PAGE_LIST_MAX_CHARACTERS, PDF_DOCUMENT_ID, in_page_list, page_list_of, parse_page_list,
)
from genesysbrain_client.envelope import envelope_class, envelope_plaintext, seal_envelope_with  # noqa: E402
from genesysbrain_client.formats import ANSWER_MOST_DEPTH, IDEMPOTENCY_KEY, REPLY_REFUSALS, commitment_bytes  # noqa: E402
from genesysbrain_client.frame import FAMILY_CAPS, decode_frame, handle_width, number_text  # noqa: E402
from genesysbrain_client.formats import RENDERED_REFUSALS  # noqa: E402
from genesysbrain_client.keys import private_key_of  # noqa: E402
from genesysbrain_client.rendering import RenderingRefused, holds_rendered, places_of, render, rendered, shown_text  # noqa: E402
from genesysbrain_client.reply import open_rendered, parse_json  # noqa: E402

with open(os.path.join(HERE, "..", "..", "client", "vectors.json"), encoding="utf-8") as file:
    VECTORS = json.load(file)

KEYS = VECTORS["keys"]


def public_of(key):
    return {member: key[member] for member in ("kty", "crv", "x", "y")}


def verifies(jwk, signing_input, signature):
    """Whether an ES256 signature in the JWS form verifies under a key, through the anchor's one grammar of a P-256 key."""
    key = ec_public_key_of(jwk)
    data = decode_base64url(signature, 64)
    if key is None or data is None:
        return False
    try:
        key.verify(encode_dss_signature(int.from_bytes(data[:32], "big"), int.from_bytes(data[32:], "big")), signing_input, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature:
        return False
    return True


def attached_holds(compact, jwk):
    protected, payload, signature = compact.split(".")
    return verifies(jwk, f"{protected}.{payload}".encode("ascii"), signature)


def reply_key_of(name):
    """The vectors' key `name` as the reply key a client minted holds it: its private half, its public JWK, its thumbprint."""
    return ReplyKey(private_key_of(KEYS[name]), public_of(KEYS[name]), KEYS[name]["thumbprint"])


def signing_key(kid):
    """The reply-signing key of a kid, the file's, or None: what the anchor's directory hands the opener."""
    return next((signer["jwk"] for signer in VECTORS["rendered"]["signers"].values() if signer["kid"] == kid), None)


def section_of(section):
    """A frame's section as the file writes it: each slot its value, its result or its reason -- undefined with its result too --, and a
    handle's kind and size; a released answer's part after its slots as it is, a release's part, and a pair's record."""
    slots = []
    for slot in section["slots"]:
        written = {"tag": slot["tag"]}
        if slot["code"] != "value":
            written["reason"] = slot["code"]
        for member in ("value", "result", "handle"):
            if member in slot:
                written[member] = slot[member]
        slots.append(written)
    return {"place": section["place"], "index": section["index"], "slots": slots, **({"released": section["released"]} if "released" in section else {}),
            **({"part": section["part"]} if "part" in section else {}), **({"pair": section["pair"]} if "pair" in section else {})}


def as_js(value):
    """A JSON value of the file as JavaScript holds it, every number a double, to compare a reader's own with: the file's integers read
    as the doubles JSON.parse reads them to, as deep as the vectors nest it. Never a reader's side, whose numbers it would read again."""
    return json.loads(json.dumps(value), parse_int=float)


# Numbers of a double's whole range, each as ECMAScript's Number::toString writes it.
NUMBER_TEXTS = [
    (1550.75, "1550.75"), (1252.75, "1252.75"), (3.0, "3"), (-12.5, "-12.5"), (1e21, "1e+21"), (1.5e21, "1.5e+21"), (123456789012345680000.0, "123456789012345680000"),
    (1e-6, "0.000001"), (1.25e-7, "1.25e-7"), (1e-7, "1e-7"), (5e-324, "5e-324"), (1.7976931348623157e308, "1.7976931348623157e+308"), (0.1 + 0.2, "0.30000000000000004"),
    (100.0, "100"), (2**53, "9007199254740992"), (-1.2345678901234568e-300, "-1.2345678901234568e-300"), (1e18 + 128, "1000000000000000100"), (0.1, "0.1"),
    (0.0001, "0.0001"), (1e16, "10000000000000000"), (123.0, "123"),
]

# Locales whose numbers part their digits with a comma, the first a machine has taken; C where it has none.
COMMA_LOCALES = ("de_DE.UTF-8", "it_IT.UTF-8", "fr_FR.UTF-8", "de_DE.utf8", "it_IT.utf8", "fr_FR.utf8", "C")


# Decimal contexts a caller may set: four digits, and one digit rounding down that traps every signal.
CALLERS_CONTEXTS = (
    decimal.Context(prec=4),
    decimal.Context(prec=1, rounding=decimal.ROUND_DOWN, Emin=-1, Emax=1, clamp=1, traps=[
        decimal.Clamped, decimal.DivisionByZero, decimal.Inexact, decimal.Overflow, decimal.Rounded, decimal.Underflow, decimal.InvalidOperation,
        decimal.Subnormal, decimal.FloatOperation]),
)


@contextlib.contextmanager
def a_callers_process(context):
    """The settings a caller's process may hold, each set away from its default, and given back after: the decimal `context`, a locale of
    the comma, the fewest digits an integer's text may hold."""
    held_context, digits, held = decimal.getcontext(), sys.get_int_max_str_digits(), locale.setlocale(locale.LC_ALL)
    decimal.setcontext(context)
    sys.set_int_max_str_digits(640)
    for name in COMMA_LOCALES:
        try:
            locale.setlocale(locale.LC_ALL, name)
            break
        except locale.Error:
            continue
    try:
        yield
    finally:
        decimal.setcontext(held_context)
        sys.set_int_max_str_digits(digits)
        locale.setlocale(locale.LC_ALL, held)


@contextlib.contextmanager
def drawn(pairs=(), token_bytes=(), token_hex=(), uuids=()):
    """What a function draws of the platform's randomness, fixed for the block: the private keys of `pairs` (the file's keys by name) the
    key generator gives, the bytes and hex `secrets` gives, the UUIDs; each the next of its kind, every one drawn by the block's end."""
    left = {"a key": [private_key_of(KEYS[name]) for name in pairs], "bytes": list(token_bytes), "hex": list(token_hex), "a UUID": [uuid.UUID(u) for u in uuids]}

    def taken(kind, size=None):
        if not left[kind]:
            raise AssertionError(f"{kind} drawn past the file's")
        value = left[kind].pop(0)
        if kind in ("bytes", "hex") and size is not None and len(value) != (size if kind == "bytes" else 2 * size):
            raise AssertionError(f"{kind} drawn of {size} bytes, the file's of another size")
        return value

    with mock.patch.object(ec, "generate_private_key", lambda *_: taken("a key")), mock.patch.object(secrets, "token_bytes", lambda size: taken("bytes", size)), \
            mock.patch.object(secrets, "token_hex", lambda size: taken("hex", size)), mock.patch.object(uuid, "uuid4", lambda: taken("a UUID")):
        yield
    if any(left.values()):
        raise AssertionError("a draw of the file's left undrawn")


# The proof of each group of the file this suite proves (docs/architecture/formats/client.md, its table of each function in both clients): its cases run through
# the functions of the client `c` it is handed, by `t`'s assertions; what a proof signs or opens with apart from them is no function it proves.

def prove_base64url(t, c):
    for case in VECTORS["base64url"]["written"]:
        data = bytes.fromhex(case["hex"])
        t.assertEqual(c.encode_base64url(data), case["text"], case["name"])
        t.assertEqual(c.decode_base64url(case["text"]), data, case["name"])
    for case in VECTORS["base64url"]["refused"]:
        t.assertIsNone(c.decode_base64url(case["text"]), case["name"])


def prove_thumbprints(t, c):
    for case in VECTORS["thumbprints"]:
        t.assertEqual(c.thumbprint(case["jwk"]), case["kid"], case["name"])


def prove_commitments(t, c):
    for case in VECTORS["commitments"]:
        t.assertEqual(c.nonce_commitment(case["jkt"], case["salt"]), case["nonce"], case["name"])
        t.assertEqual(commitment_bytes(case["jkt"], decode_base64url(case["salt"], 16)).hex(), case["bytes"], case["name"])
        with drawn(token_bytes=[decode_base64url(case["salt"], 16)]):
            t.assertEqual(c.new_nonce_salt(), case["salt"], f"{case['name']}: a salt drawn as the file's")
    for salt in ("AAECAwQFBgcICQoLDA0O", "AAECAwQFBgcICQoLDA0ODx"):
        with t.assertRaises(ValueError, msg=salt):
            c.nonce_commitment("x" * 43, salt)
    minted = c.new_nonce_salt()
    t.assertEqual(len(decode_base64url(minted, 16)), 16)
    t.assertNotEqual(minted, c.new_nonce_salt())


def prove_origins(t, c):
    for origin in VECTORS["origins"]["canonical"]:
        t.assertIsNone(c.origin_problem(origin), origin)
        t.assertEqual(c.htu_of(origin, "/v1/sessions?x=1"), origin + "/v1/sessions?x=1")
    for case in VECTORS["origins"]["refused"]:
        t.assertIsNotNone(c.origin_problem(case["origin"]), case["name"])
        with t.assertRaises(ValueError, msg=case["name"]):
            c.htu_of(case["origin"], "/v1/sessions")
    for target in ("v1/sessions", "//evil.example.test/v1", "/v1#fragment"):
        with t.assertRaises(ValueError, msg=target):
            c.htu_of(VECTORS["origins"]["canonical"][0], target)


def prove_ids(t, c):
    ids = VECTORS["ids"]
    project, space = ids["project"]["minted"][0], ids["space"]["minted"][0]
    request = {"ingress_key": IngressKey("A" * 43, public_of(KEYS["ingress"])), "bearer": "gbs_x", "operation": "search", "consent": {"mode": "masked"}, "iat": 1, "payload": b"{}"}
    for case in ids["project"]["other"]:
        with t.assertRaisesRegex(ValueError, "a project's id", msg=case["name"]):
            c.seal_envelope({**request, "workspace": case["id"], "spaces": [space]})
    for case in ids["space"]["other"]:
        with t.assertRaisesRegex(ValueError, "a Space's id", msg=case["name"]):
            c.seal_envelope({**request, "workspace": project, "spaces": [case["id"]]})
    with t.assertRaisesRegex(ValueError, "^spaces: one Space's id at least", msg="no Space"):
        c.seal_envelope({**request, "workspace": project, "spaces": []})
    for workspace in ids["project"]["minted"]:
        for minted in ids["space"]["minted"]:
            t.assertIsInstance(c.seal_envelope({**request, "workspace": workspace, "spaces": [minted]}), str, f"{workspace} {minted}")


def prove_exchange_proofs(t, c):
    for case in VECTORS["exchangeProofs"]:
        key = load_client_key(KEYS[case["key"]])
        made = c.exchange_proof(key, case["origin"], case["iat"], case["providerToken"], case["target"], case.get("closeCompromise", False))
        t.assertEqual(made.split(".")[:2], [case["protected"], case["payload"]], case["name"])
        t.assertTrue(attached_holds(made, key.public_jwk), case["name"])
        t.assertTrue(attached_holds(case["compact"], key.public_jwk), case["name"])


def prove_request_proofs(t, c):
    for case in VECTORS["requestProofs"]:
        key = load_client_key(KEYS[case["key"]])
        made = c.request_proof(key, case["method"], case["origin"], case["target"], case["iat"], case["bearer"], case.get("body"), case["headers"])
        t.assertEqual(made.split(".")[:2], [case["protected"], case["payload"]], case["name"])
        t.assertEqual(c.effect_headers_digest(case["headers"]), json.loads(decode_base64url(case["payload"]))["hh"], f"{case['name']}: hh")
        t.assertTrue(attached_holds(made, key.public_jwk), case["name"])
        t.assertTrue(attached_holds(case["compact"], key.public_jwk), case["name"])
    first = VECTORS["requestProofs"][0]
    key = load_client_key(KEYS[first["key"]])
    empty = c.request_proof(key, first["method"], first["origin"], first["target"], first["iat"], first["bearer"], "", {})
    t.assertEqual(empty.split(".")[:2], [first["protected"], first["payload"]], "an empty body is no body")


def prove_rotation_proofs(t, c):
    for case in VECTORS["rotationProofs"]:
        old, new = load_client_key(KEYS[case["old"]]), load_client_key(KEYS[case["next"]])
        made = c.rotation_proofs(old, new, case["origin"], case["iat"], case["bearer"], case["target"])
        t.assertEqual(made.new_client_key, new.public_jwk)
        t.assertEqual(made.old_key_proof.split(".")[:2], case["oldKeyProof"].split(".")[:2], case["name"])
        t.assertEqual(made.new_key_proof.split(".")[:2], case["newKeyProof"].split(".")[:2], case["name"])
        t.assertEqual(made.old_key_proof.split(".")[1], case["payload"], case["name"])
        t.assertEqual(sorted(made.body()), ["newClientKey", "newKeyProof", "oldKeyProof"])
        for proof, jwk in ((made.old_key_proof, old.public_jwk), (made.new_key_proof, new.public_jwk), (case["oldKeyProof"], old.public_jwk), (case["newKeyProof"], new.public_jwk)):
            t.assertTrue(attached_holds(proof, jwk), case["name"])


def prove_envelopes(t, c):
    ingress = IngressKey(KEYS["ingress"]["thumbprint"], public_of(KEYS["ingress"]))
    for case in VECTORS["envelopes"]:
        t.assertEqual(concat_kdf(bytes.fromhex(case["shared"])).hex(), case["contentKey"], case["name"])
        payload = case["payload"].encode("utf-8")
        t.assertEqual((envelope_class(len(payload)), envelope_plaintext(payload).hex()), (case["class"], case["plaintext"]), case["name"])
        members = case["members"]
        request = {
            "ingress_key": ingress, "workspace": members["ws"], "spaces": members["sp"], "bearer": case["bearer"], "operation": members["op"],
            "consent": members["consent"], "iat": case["iat"], "ttl_seconds": case["ttlSeconds"], "payload": case["payload"], "idempotency_key": members.get("idk"), "reply_key": members.get("rpk"),
        }
        # A conversation's members, a turn's: as the file names them, its speaker's zone among them.
        conversation = {member: members[member] for member in ("conv", "csp", "msg", "want", "pub", "zone", "lim", "cur") if member in members}
        if conversation:
            request["conversation"] = conversation
        # Its ephemeral key, its IV and its mid drawn as the file's: the bytes the file holds, its sid the credential's digest.
        with drawn(pairs=["ephemeral"], token_bytes=[decode_base64url(case["iv"], 12)], uuids=[members["mid"]]):
            sealed = c.seal_envelope(request)
        t.assertEqual(sealed, case["compact"], case["name"])
        t.assertEqual(json.loads(decode_base64url(sealed.split(".")[0]))["sid"], c.credential_digest(case["bearer"]), case["name"])
    # What the core reads of a payload's length is its class: two ingests of one header's shape, of 100 and 128 bytes, one length; 129, the next class.
    ingests = [(len(case["payload"].encode("utf-8")), len(case["compact"])) for case in VECTORS["envelopes"] if case["members"]["op"] == "ingest"]
    t.assertEqual(ingests, [(100, 1018), (128, 1018), (129, 1189)])


def prove_envelope_proofs(t, c):
    for case in VECTORS["envelopeProofs"]:
        key = load_client_key(KEYS[case["key"]])
        made = c.envelope_proof(key, case["envelope"], case["origin"], case["target"], case.get("endUser"))
        t.assertEqual(made.split(".")[0], case["protected"], case["name"])
        t.assertEqual(made.split(".")[1], "", case["name"])
        payload = encode_base64url(case["envelope"].encode("utf-8"))
        for proof in (made, case["compact"]):
            protected, _, signature = proof.split(".")
            t.assertTrue(verifies(key.public_jwk, f"{protected}.{payload}".encode("ascii"), signature), case["name"])
            t.assertFalse(verifies(key.public_jwk, f"{protected}.{payload}A".encode("ascii"), signature), "another envelope")


def prove_key_proofs(t, c):
    t.assertGreaterEqual(len(VECTORS["keyProofs"]), 3, "the group is not empty: an issue, a rotation, a dry run")
    t.assertTrue(any(case["target"].endswith("?dryRun=true") for case in VECTORS["keyProofs"]), "a dry run among them")
    for case in VECTORS["keyProofs"]:
        key = load_client_key(KEYS[case["key"]])
        made = c.key_proof(key, case["origin"], case["target"], case["iat"], case["bearer"], case["method"])
        t.assertEqual(made.split(".")[:2], [case["protected"], case["payload"]], case["name"])
        t.assertEqual(c.key_proof(key, case["origin"], case["target"], case["iat"], case["bearer"]).split(".")[:2], [case["protected"], case["payload"]], "POST unless given")
        t.assertEqual(json.loads(decode_base64url(case["protected"])), {"alg": "ES256", "typ": KEY_PROOF_TYP}, f"{case['name']}: no key in its header")
        other = public_of(KEYS["client" if case["key"] == "next" else "next"])
        for proof in (made, case["compact"]):
            t.assertTrue(attached_holds(proof, key.public_jwk), case["name"])
            t.assertFalse(attached_holds(proof, other), f"{case['name']}: under another key")


def prove_reply_keys(t, c):
    t.assertGreaterEqual(len(VECTORS["replyKeys"]), 2, "the group is not empty")
    for case in VECTORS["replyKeys"]:
        # Its key drawn as the file's: its public JWK of the one grammar and its thumbprint; its use, the reply the core sealed for it opened.
        with drawn(pairs=[case["draw"]]):
            key = c.generate_reply_key()
        t.assertEqual((key.public_jwk, key.thumbprint), (case["jwk"], case["thumbprint"]), case["name"])
        t.assertEqual(open_reply(case["body"], key, case["operationId"], case["proof"]).decode("utf-8"), case["plaintext"], case["name"])


def prove_replies(t, c):
    honest = VECTORS["replies"]["honest"]
    t.assertTrue(len(honest) >= 2 and any(case["operationId"] == "createEdgeToken" for case in honest), "the group is not empty, an edge token among it")
    for case in honest:
        t.assertEqual(concat_kdf(bytes.fromhex(case["shared"])).hex(), case["contentKey"], case["name"])
        t.assertEqual(json.dumps({"reply": case["compact"]}, separators=(",", ":")), case["body"], case["name"])
        opened = c.open_reply(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"])
        t.assertEqual(opened.decode("utf-8"), case["plaintext"], case["name"])
    refused = VECTORS["replies"]["refused"]
    for code in REPLY_REFUSALS:
        t.assertTrue(any(case["code"] == code for case in refused), f"a case of {code}")
    order = [REPLY_REFUSALS.index(case["code"]) for case in refused]
    t.assertEqual(order, sorted(order), "the cases in the order of the checks")
    got = []
    for case in refused:
        try:
            c.open_reply(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"])
            got.append([case["name"], "opened"])
        except ReplyRefused as refusal:
            got.append([case["name"], refusal.code])
    t.assertEqual(got, [[case["name"], case["code"]] for case in refused])


def prove_pkcs8(t, c):
    loaded, refused = VECTORS["pkcs8"]["loaded"], VECTORS["pkcs8"]["refused"]
    t.assertGreaterEqual(len(loaded), 2, "the group is not empty")
    t.assertTrue(any("-----BEGIN PRIVATE KEY-----" in case["text"] for case in loaded), "a PEM block among it")
    t.assertTrue(any(case.get("exported") for case in loaded) and refused, "an export, and refusals")
    for case in loaded:
        key = c.load_client_key_pkcs8(case["text"])
        t.assertEqual(key.thumbprint, case["thumbprint"], case["name"])
        t.assertEqual(key.public_jwk, public_of(KEYS[case["key"]]), case["name"])
        t.assertEqual(c.load_client_key(KEYS[case["key"]]).thumbprint, case["thumbprint"], f"{case['name']}: its JWK, the same key")
        t.assertTrue(attached_holds(key_proof(key, "https://api.example.test", "/v1/projects/p_demo/keys", 1800000000, "gbs_x"), key.public_jwk), case["name"])
        if case.get("exported"):
            t.assertEqual(c.export_client_key(key), case["text"], f"{case['name']}: exported")
        t.assertEqual(c.load_client_key_pkcs8(c.export_client_key(key)).thumbprint, case["thumbprint"], f"{case['name']}: exported and loaded again")
    for case in refused:
        with t.assertRaises(ValueError, msg=case["name"]):
            c.load_client_key_pkcs8(case["text"])
    for value in (None, b"MIGH"):
        with t.assertRaises(ValueError, msg=repr(value)):
            c.load_client_key_pkcs8(value)
    fixed = KEYS["client"]
    for broken in ({**fixed, "d": KEYS["next"]["d"]}, {**fixed, "d": "A"}, {**fixed, "x": fixed["x"] + "A"}):
        with t.assertRaises(ValueError):
            c.load_client_key(broken)
    # A key generated on the file's draw of the client key: it goes out as the file writes it and comes back the same key.
    exported = next(case for case in loaded if case.get("exported") and case["key"] == "client")
    with drawn(pairs=["client"]):
        generated = c.generate_client_key()
    t.assertEqual((generated.thumbprint, c.export_client_key(generated)), (exported["thumbprint"], exported["text"]))


def prove_rendered_signers(t, c):
    # A rendering opens under the key of its signer's kid alone: under every other signer's, whatever kid it is asked for, refused.
    for case in VECTORS["rendered"]["honest"]:
        plaintext, _ = c.open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], signing_key)
        t.assertEqual(plaintext.decode("utf-8"), case["plaintext"], case["name"])
        for name, signer in VECTORS["rendered"]["signers"].items():
            if signer["kid"] == KEYS[case["signer"]]["thumbprint"]:
                continue
            with t.assertRaises(ReplyRefused, msg=f"{case['name']}: under {name}'s key") as refused:
                c.open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], lambda kid, jwk=signer["jwk"]: jwk)
            t.assertEqual(refused.exception.code, "reply_signing_key_unknown", f"{case['name']}: under {name}'s key")


def prove_rendered_frames(t, c):
    # The frame's caps and widths, the reader's; each frame read is the one its honest rendering opens to; each refused one read as none.
    frames = VECTORS["rendered"]["frames"]
    t.assertEqual(frames["caps"], FAMILY_CAPS, "the file's caps are the reader's")
    for case in frames["widths"]:
        t.assertEqual(handle_width(case["kind"], case["of"]), case["width"], f"{case['kind']} of {case['of']}")
    for case in frames["read"]:
        honest = next((h for h in VECTORS["rendered"]["honest"] if h["frame"] == case["hex"]), None)
        t.assertIsNotNone(honest, f"{case['name']}: an honest rendering's frame")
        _, frame = c.open_rendered(honest["body"], reply_key_of(honest["replyKey"]), honest["operationId"], honest["proof"], signing_key)
        t.assertEqual(as_js([section_of(s) for s in frame]), as_js(case["sections"]), case["name"])
        t.assertEqual(as_js([section_of(s) for s in decode_frame(bytes.fromhex(case["hex"]))]), as_js(case["sections"]), f"{case['name']}: alone")
    for case in frames["refused"]:
        t.assertIsNone(decode_frame(bytes.fromhex(case["hex"])), case["name"])


def prove_rendered_honest(t, c):
    rendering = VECTORS["rendered"]
    t.assertTrue(len(rendering["honest"]) >= 3 and any(case["operationId"] == "toolPrivate" for case in rendering["honest"]), "a search's rows, an answer and a plan")
    for case in rendering["honest"]:
        plaintext, frame = c.open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], signing_key)
        t.assertEqual(plaintext.decode("utf-8"), case["plaintext"], case["name"])
        t.assertEqual(as_js([section_of(s) for s in frame]), as_js(case["sections"]), f"{case['name']}: the frame")
        # An honest rendering the reader refuses is the lesson's failure, its code beside what it should have read, as TypeScript's reader gives it.
        try:
            read = c.rendered(case["operationId"], parse_json(case["plaintext"]), frame)
        except RenderingRefused as refusal:
            read = refusal.code
        t.assertEqual(read, as_js(case["rendered"]), f"{case['name']}: the values beside the tags")
        t.assertEqual(c.open_rendered(json.dumps({"reply": case["reply"]}), reply_key_of(case["replyKey"]), case["operationId"], case["proof"], signing_key)[1], None,
                      f"{case['name']}: its masked reply alone opens, with no frame")


def prove_rendered_refused(t, c):
    refused = VECTORS["rendered"]["refused"]
    checks = ["form", "algorithms", "request", "result", "key", "signature", "piece", "frame", "masked", "presentation", "places"]
    for check in checks:
        t.assertTrue(any(case["check"] == check for case in refused), f"a case of {check}")
    for code in RENDERED_REFUSALS:
        t.assertTrue(any(case["code"] == code for case in refused), f"a case of {code}")
    order = [checks.index(case["check"]) for case in refused]
    t.assertEqual(order, sorted(order), "the cases in the order of the checks")
    got = []
    for case in refused:
        try:
            plaintext, frame = c.open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], signing_key)
            c.rendered(case["operationId"], parse_json(plaintext.decode("utf-8")), frame)
            got.append([case["name"], "rendered"])
        except (ReplyRefused, RenderingRefused) as refusal:
            got.append([case["name"], refusal.code])
    t.assertEqual(got, [[case["name"], case["code"]] for case in refused])


def prove_rendered_renders(t, c):
    for case in VECTORS["rendered"]["renders"]:
        t.assertEqual(c.tags_in(case["text"]), [value["tag"] for value in case["values"]], f"{case['name']}: its tags and handles, each once in its order")
        t.assertEqual(as_js(c.render(case["text"], case["received"])), as_js(case["values"]), case["name"])


def prove_rendered_shown(t, c):
    shown = VECTORS["rendered"]["shown"]
    t.assertTrue(shown, "the group is not empty")
    for case in shown:
        t.assertEqual(c.shown_text(case["text"], case["values"]), case["shown"], case["name"])


def prove_rendered_members(t, c):
    members = VECTORS["rendered"]["members"]
    t.assertTrue(any(case["holds"] for case in members) and any(not case["holds"] for case in members), "cases of both")
    for case in members:
        t.assertEqual(holds_rendered(case["result"]), case["holds"], case["name"])
        if case["holds"]:
            with t.assertRaises(RenderingRefused, msg=case["name"]) as refused:
                c.rendered(case["operationId"], case["result"], None)
            t.assertEqual(refused.exception.code, "reply_malformed", case["name"])
        else:
            t.assertEqual(c.rendered(case["operationId"], case["result"], None), case["result"], case["name"])


class ClientVectors(unittest.TestCase):
    def test_base64url_each_length_and_character_in_its_one_spelling(self):
        prove_base64url(self, genesysbrain_client)

    def test_thumbprints(self):
        prove_thumbprints(self, genesysbrain_client)

    def test_commitments(self):
        prove_commitments(self, genesysbrain_client)

    def test_origins(self):
        prove_origins(self, genesysbrain_client)

    def test_a_key_of_no_grammar_is_refused_at_the_sealing(self):
        key = generate_reply_key()
        request = {
            "ingress_key": IngressKey("A" * 43, key.public_jwk), "workspace": VECTORS["ids"]["project"]["minted"][0], "spaces": [VECTORS["ids"]["space"]["minted"][0]],
            "bearer": "gbs_x", "operation": "ingest", "consent": {"mode": "masked"}, "iat": 1, "payload": b"{}",
        }
        uuid = "0123abcd-89ab-4cde-8f01-23456789abcd"
        for invalid in (f'"{uuid}"', "short", "0123456789abcdef", uuid.upper(), uuid.replace("-4cde-", "-1cde-")):
            with self.assertRaises(ValueError, msg=invalid):
                seal_envelope({**request, "idempotency_key": invalid})
        self.assertIsInstance(seal_envelope({**request, "idempotency_key": uuid}), str, "the control")

    def test_an_id_of_another_form_than_the_server_mints_is_refused_at_the_sealing(self):
        """The vectors' ids, a project's and a Space's: each other form a ValueError before any byte is sealed, a line feed after a
        minted id among them; the minted forms sealed, the control."""
        prove_ids(self, genesysbrain_client)

    def test_the_consent_is_its_mode_alone_and_a_conversation_a_conversations_operations_alone(self):
        """@lesson -- the twin of the TypeScript sealer's: a model beside the mode, another member or mode, a conversation on a search,
        each a ValueError naming the argument and its form, never the value; the mode alone, and a chat's conversation, sealed."""
        key = generate_reply_key()
        request = {"ingress_key": IngressKey("A" * 43, key.public_jwk), "workspace": VECTORS["ids"]["project"]["minted"][0], "spaces": [VECTORS["ids"]["space"]["minted"][0]],
                   "bearer": "gbs_x", "operation": "search", "consent": {"mode": "masked"}, "iat": 1, "payload": b"{}"}
        for consent in ({"mode": "clear", "model": "tessa-coppervale"}, {"mode": "masked", "note": "x"}, {"mode": "open"}, {}, "clear", None):
            with self.assertRaisesRegex(ValueError, r"^consent: \{ mode: masked \} or \{ mode: clear \}, and no other member$", msg=repr(consent)):
                seal_envelope({**request, "consent": consent})
        turn = {"conv": "conv_" + "c" * 24, "csp": request["spaces"][0], "msg": "0" + "c" * 31, "want": "answer"}
        with self.assertRaisesRegex(ValueError, r"^conversation: a conversation's operations alone"):
            seal_envelope({**request, "conversation": turn})
        header = json.loads(decode_base64url(seal_envelope({**request, "consent": {"mode": "clear"}}).split(".")[0]))
        self.assertEqual(header["consent"], {"mode": "clear"}, "the control")
        chat = json.loads(decode_base64url(seal_envelope({**request, "operation": "chat", "conversation": turn}).split(".")[0]))
        self.assertEqual(chat["conv"], turn["conv"], "the control: a chat")

    def test_the_header_holds_the_minted_ids_whatever_wrote_them(self):
        """@lesson -- red with a sealer that updates the header with a conversation whole, or holds the request's project and Spaces
        before it writes the header: a conversation's ws or sp, or a request read otherwise the second time, sealed a name where the
        header holds an id. A conversation naming another member than a turn's four, its gesture and its zone is a ValueError naming it,
        and each of them of another form a ValueError naming the member; a turn's members sealed, the control, its gesture and its zone, a
        history its page."""
        key = generate_reply_key()
        project, space = VECTORS["ids"]["project"]["minted"][0], VECTORS["ids"]["space"]["minted"][0]
        name = "TEST_client_name"
        turn = {"conv": "conv_" + "c" * 24, "csp": space, "msg": "0" + "c" * 31, "want": "answer"}
        request = {"ingress_key": IngressKey("A" * 43, key.public_jwk), "workspace": project, "spaces": [space], "bearer": "gbs_x", "operation": "chat",
                   "consent": {"mode": "masked"}, "iat": 1, "payload": b"{}", "conversation": turn}

        def header_of(compact):
            return json.loads(decode_base64url(compact.split(".")[0]))

        for conversation in ({"ws": name}, {"sp": [name]}, {**turn, "ws": name}, {**turn, "idk": name}, ["conv"]):
            with self.assertRaisesRegex(ValueError, r"^conversation: chat names conv, csp, msg, want, pub, zone alone$", msg=repr(conversation)):
                seal_envelope({**request, "conversation": conversation})
        for member, value in (("conv", name), ("csp", name), ("msg", "8" + "c" * 31), ("want", name), ("msg", None), ("pub", "0" + "c" * 31), ("pub", name),
                              ("zone", 841), ("zone", -721), ("zone", 540.5), ("zone", "540"), ("zone", True)):
            with self.assertRaisesRegex(ValueError, rf"^conversation\.{member}: missing, or not of its form$", msg=member):
                seal_envelope({**request, "conversation": {**turn, member: value}})
        self.assertEqual(header_of(seal_envelope({**request, "conversation": {**turn, "pub": "8" + "c" * 31}}))["pub"], "8" + "c" * 31, "a turn's gesture")
        zoned = [header_of(seal_envelope({**request, "conversation": {**turn, "zone": zone}}))["zone"] for zone in (-720, 0, 840)]
        self.assertEqual(zoned, [-720, 0, 840], "a turn's zone sealed in its header, at its bounds and UTC's")
        with self.assertRaisesRegex(ValueError, r"^conversation: history names conv, csp, lim, cur alone$"):
            seal_envelope({**request, "operation": "history", "conversation": {"conv": turn["conv"], "csp": space, "pub": "8" + "c" * 31}})
        page = header_of(seal_envelope({**request, "operation": "history", "conversation": {"conv": turn["conv"], "csp": space, "lim": 2, "cur": "4"}}))
        self.assertEqual([page["conv"], page["csp"], page["lim"], page["cur"], "msg" in page, "want" in page], [turn["conv"], space, 2, "4", False, False], "a history's page")
        for off in ({"lim": 0}, {"lim": 101}, {"lim": 1.5}, {"lim": True}, {"cur": "0"}, {"cur": "2147483648"}, {"cur": 4}):
            with self.assertRaisesRegex(ValueError, r"^conversation\.(?:lim|cur): missing, or not of its form$", msg=repr(off)):
                seal_envelope({**request, "operation": "history", "conversation": {"conv": turn["conv"], "csp": space, **off}})

        class Shifting(dict):
            """A request whose `member` reads `first` the first time and `second` after."""

            def __init__(self, member, first, second):
                super().__init__(request)
                self.member, self.first, self.second, self.reads = member, first, second, 0

            def __getitem__(self, key):
                if key != self.member:
                    return super().__getitem__(key)
                self.reads += 1
                return self.first if self.reads == 1 else self.second

        for member, first, second in (("workspace", project, name), ("workspace", name, project), ("spaces", [space], [name]), ("spaces", [name], [space])):
            try:
                header = header_of(seal_envelope(Shifting(member, first, second)))
            except ValueError as error:
                self.assertRegex(str(error), r"^(?:workspace|spaces\[0\]): a (?:project|Space)'s id", member)
            else:
                self.assertEqual([header["ws"], header["sp"]], [project, [space]], f"{member}: sealed with the minted ids alone")
        header = header_of(seal_envelope(request))
        self.assertEqual([header["ws"], header["sp"], header["conv"], header["csp"], header["msg"], header["want"]], [project, [space], turn["conv"], space, turn["msg"], "answer"],
                         "the control")

    def test_exchange_proofs(self):
        prove_exchange_proofs(self, genesysbrain_client)

    def test_request_proofs(self):
        prove_request_proofs(self, genesysbrain_client)

    def test_rotation_proofs(self):
        prove_rotation_proofs(self, genesysbrain_client)

    def test_envelopes(self):
        prove_envelopes(self, genesysbrain_client)

    def test_an_envelope_sealed_afresh_is_new_each_time(self):
        ingress = IngressKey(KEYS["ingress"]["thumbprint"], public_of(KEYS["ingress"]))
        request = {"ingress_key": ingress, "workspace": VECTORS["ids"]["project"]["minted"][0], "spaces": [VECTORS["ids"]["space"]["minted"][0]], "bearer": "gbs_x",
                   "operation": "ingest", "consent": {"mode": "masked"}, "iat": 1800000000, "payload": b"\x01\x02"}
        one, two = seal_envelope(request).split("."), seal_envelope(request).split(".")
        self.assertEqual((len(one), one[1]), (5, ""))
        self.assertNotEqual(one[0], two[0], "the ephemeral key and the mid")
        self.assertNotEqual(one[2], two[2], "the IV")
        request["ingress_key"] = IngressKey("x", {**public_of(KEYS["ingress"]), "x": "A" * 43})
        with self.assertRaises(ValueError, msg="a point off the curve"):
            seal_envelope(request)

    def test_envelope_proofs(self):
        prove_envelope_proofs(self, genesysbrain_client)

    def test_reply_keys(self):
        prove_reply_keys(self, genesysbrain_client)

    def test_replies(self):
        prove_replies(self, genesysbrain_client)

    def test_the_renderings_open_and_their_values_stand_beside_their_tags_as_the_typescript_client_puts_them(self):
        """Each honest rendering of gbreply/1 opened beside its reply, its frame read as the file's sections, and the values its places
        render put beside their tags as the file holds them: the TypeScript client's own (packages/client/src/vectors.test.ts)."""
        prove_rendered_honest(self, genesysbrain_client)

    def test_the_reply_signing_keys_each_a_rendering_opens_under_its_signers_alone(self):
        prove_rendered_signers(self, genesysbrain_client)

    def test_a_signing_key_beside_members_of_its_own(self):
        """@lesson -- red with the reply-signing key read by its coordinates alone, or taken whatever its kid (reply.py, _opened_rendering):
        a JWK holding alg, use or kid beside them, or another kid's key, opened a rendering; each is no key, as the TypeScript reader reads it."""
        case = VECTORS["rendered"]["honest"][0]
        other = VECTORS["rendered"]["signers"]["otherSign"]["jwk"]
        with self.assertRaises(ReplyRefused, msg="another kid's key") as refused:
            open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], lambda kid: other)
        self.assertEqual(refused.exception.code, "reply_signing_key_unknown", "another kid's key")
        for member in ({"alg": "ES256"}, {"use": "sig"}, {"kid": "TEST"}, {"d": encode_base64url(bytes(32))}):

            def beside(kid, member=member):
                key = signing_key(kid)
                return None if key is None else {**key, **member}

            with self.assertRaises(ReplyRefused, msg=repr(member)) as refused:
                open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], beside)
            self.assertEqual(refused.exception.code, "reply_signing_key_unknown", repr(member))

    def test_the_refusals_of_a_rendering_in_the_clients_order(self):
        """Each refused case of the file refused with the code of its check, every check and every code among them, in their order: by the
        opener first, then by the reader of the places."""
        prove_rendered_refused(self, genesysbrain_client)

    def test_a_client_that_does_not_expect_a_rendering_refuses_a_body_that_carries_one(self):
        case = VECTORS["rendered"]["honest"][0]
        with self.assertRaises(ReplyRefused) as refused:
            open_reply(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"])
        self.assertEqual(refused.exception.code, "reply_malformed")

    def test_the_frame_its_caps_its_widths_and_the_frames_read_and_refused(self):
        prove_rendered_frames(self, genesysbrain_client)

    def test_a_text_of_the_clients_own_beside_the_values_its_results_carry(self):
        prove_rendered_renders(self, genesysbrain_client)

    def test_what_a_person_reads(self):
        """@lesson -- red with a value put in its tag's place by a pattern's replacement, a value of no text read as none, or the words of
        not_held beside a tag of any reason (rendering.py, shown_text): a value holding \\1 or \\g<0> read as a group of the pattern, an empty
        value kept its tag, a value past its cap read as not available -- each text as the TypeScript client writes it."""
        prove_rendered_shown(self, genesysbrain_client)

    def test_what_only_a_rendering_gives_at_every_depth(self):
        """@lesson -- red with the rule of what only a rendering gives read at the top levels alone, or by its members' names at every
        depth (rendering.py, holds_rendered): a tag beside a value deeper taken, or a true reply's operands refused."""
        prove_rendered_members(self, genesysbrain_client)

    def test_a_brief_nested_past_the_stack(self):
        """@lesson -- red with a brief's strings read by recursion (rendering.py, _strings_of): a row's brief nested some hundreds deep
        threw out of the reader a RecursionError, no refusal of the format's, where the TypeScript reader took it."""
        person = "[PERSON_1a2b3c4d5e6f7081]"
        brief = [f"TEST: {person} signed", {"last": person}]
        for _ in range(20_000):
            brief = {"summary": "TEST", "more": brief}
        places = places_of("search", {"data": [{"text": "TEST", "brief": brief}], "partial": False})
        self.assertEqual([(p["place"], p["index"], p["tags"]) for p in places], [("text", 0, []), ("brief", 0, [person])])

    def test_every_honest_renderings_masked_result_nests_within_the_bound(self):
        """@lesson -- red with a vector nested past what a client reads of the core's (packages/client/src/testing/renderedVectors.ts):
        every honest rendering's masked result is one a client takes, ANSWER_MOST_DEPTH lists and objects deep at the most."""
        for case in VECTORS["rendered"]["honest"]:
            self.assertTrue(within_depth(case["plaintext"], ANSWER_MOST_DEPTH), case["name"])

    def test_a_plan_whose_data_is_no_object(self):
        """@lesson -- red with a plan's data read as an object whatever it is (rendering.py, rendered): a list or a text beside a frame of
        no section threw a TypeError out of the reader, where the TypeScript reader gives the values alone."""
        told = {"requested": "app_encrypted.v1", "effective": "app_encrypted.v1"}
        for data in (["TEST one"], "TEST", 3, None):
            self.assertEqual(rendered("toolPrivate", {"data": data, "presentation": told}, []), {"data": {"values": []}, "presentation": told}, repr(data))
        self.assertEqual(rendered("toolPrivate", {"presentation": told}, []), {"presentation": told, "data": {"values": []}}, "no data")

    def test_a_number_as_ecmascript_writes_it(self):
        """A handle's text is the one the TypeScript client and the edge show: each number of a double's whole range as ECMAScript's
        Number::toString writes it, the shortest digits Python's repr gives laid out by ECMAScript's rule."""
        for value, text in NUMBER_TEXTS:
            self.assertEqual(number_text(value), text, repr(value))

    def test_what_the_reader_shows_holds_whatever_the_callers_process_sets(self):
        """@lesson -- red with a number's digits read through the decimal module (frame.py, number_text): a caller's context of four digits
        showed 1253 for 1252.75, and one that traps a rounding threw out of the reader. Under each caller's process, the renderings, a text
        of the client's own and each number as the file and the TypeScript reader give them."""
        for context in CALLERS_CONTEXTS:
            with self.subTest(context=repr(context)), a_callers_process(context):
                for value, text in NUMBER_TEXTS:
                    self.assertEqual(number_text(value), text, repr(value))
                for case in VECTORS["rendered"]["honest"]:
                    plaintext, frame = open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], signing_key)
                    self.assertEqual(rendered(case["operationId"], parse_json(plaintext.decode("utf-8")), frame), as_js(case["rendered"]), case["name"])
                for case in VECTORS["rendered"]["renders"]:
                    self.assertEqual(as_js(render(case["text"], case["received"])), as_js(case["values"]), case["name"])

    def test_key_proofs(self):
        prove_key_proofs(self, genesysbrain_client)

    def test_pkcs8(self):
        prove_pkcs8(self, genesysbrain_client)

    def test_a_memory_id_minted_is_of_a_clients_form(self):
        self.assertIsNotNone(CLIENT_MEMORY_ID.fullmatch(new_memory_id()))
        self.assertNotEqual(new_memory_id(), new_memory_id())

    def test_keys(self):
        key = generate_client_key()
        self.assertEqual(key.thumbprint, thumbprint(key.public_jwk))
        self.assertEqual(sorted(key.public_jwk), ["crv", "kty", "x", "y"], "no private part")
        self.assertIsNotNone(ec_public_key_of(key.public_jwk))
        reply = generate_reply_key()
        self.assertNotEqual(reply.thumbprint, key.thumbprint)
        self.assertEqual(sorted(reply.public_jwk), ["crv", "kty", "x", "y"])

    def test_the_anchor_is_called_never_copied(self):
        import genesysbrain_anchor
        import genesysbrain_client

        self.assertIs(genesysbrain_client.verify_certificate, genesysbrain_anchor.verify_certificate)
        self.assertIs(genesysbrain_client.compile_anchor, genesysbrain_anchor.compile_anchor)


FIRST = VECTORS["rendered"]["honest"][0]
PROTECTED, PAYLOAD = (json.loads(decode_base64url(segment)) for segment in FIRST["head"].split(".")[:2])
HEADER = json.loads(decode_base64url(FIRST["reply"].split(".")[0]))
OTHER = KEYS["client"]["thumbprint"]
ELSEWHERE = encode_base64url(bytes(32))
PERSON = "[PERSON_1a2b3c4d5e6f7081]"
HANDLE = "[RESULT_0f1e2d3c4b5a6978_1]"
CLEAR = {"requested": "app_encrypted.v1", "effective": "app_encrypted.v1"}
MASKED = {"requested": "masked", "effective": "masked"}


def segment_of(value):
    """A JSON segment: the base64url of a text as it stands, or of a value's canonical JSON."""
    return encode_base64url((value if isinstance(value, str) else canonical_json(value)).encode("utf-8"))


def spelled(value):
    """A value's JSON in another spelling than its canonical one: its members in reverse order."""
    return json.dumps(dict(reversed(list(value.items()))), separators=(",", ":"))


def touched(segment):
    return ("B" if segment.startswith("A") else "A") + segment[1:]


def body_of(protected=None, payload=None, head=None, piece=None, reply=None):
    """The first honest rendering's body, its head's JSON segments, its head, its piece or its reply in place of its own where given."""
    p, q, s = FIRST["head"].split(".")
    head = head if head is not None else ".".join((p if protected is None else segment_of(protected), q if payload is None else segment_of(payload), s))
    return json.dumps({"reply": FIRST["reply"] if reply is None else reply, "rendered": {"head": head, "piece": FIRST["piece"] if piece is None else piece}})


def reply_with(header=None, tag=None, ciphertext=None):
    h, k, iv, c, t = FIRST["reply"].split(".")
    return ".".join((h if header is None else segment_of(header), k, iv, c if ciphertext is None else ciphertext, t if tag is None else tag))


def outcome(body):
    """What a client makes of `body`: who refuses it -- the opener or the reader of the places --, its code, and the reply-signing keys
    it looked up; or rendered."""
    looked = []

    def key_of(kid):
        looked.append(kid)
        return signing_key(kid)

    try:
        plaintext, frame = open_rendered(body, reply_key_of(FIRST["replyKey"]), FIRST["operationId"], FIRST["proof"], key_of)
    except ReplyRefused as refusal:
        return "opener", refusal.code, len(looked)
    try:
        rendered(FIRST["operationId"], parse_json(plaintext), frame)
    except RenderingRefused as refusal:
        return "reader", refusal.code, len(looked)
    return "rendered", None, len(looked)


def padded(value, member, start, size):
    """`value` with `member` written `start` and as many x as make its canonical JSON `size` bytes."""
    base = len(canonical_json({**value, member: start}))
    return {**value, member: start + "x" * (size - base)}


def slot(tag, value):
    return {"tag": tag, "code": "value", "value": value}


class EachCheckAlone(unittest.TestCase):
    """Each check docs/architecture/formats/client.md gives a reader of gbreply/1, proved alone -- an input it alone refuses, whose next check would refuse it with
    another code or not at all -- and before the next; the head's two segments held to their bound before either is parsed."""

    def test_the_bodys_members_each_of_its_kind(self):
        honest = {"head": FIRST["head"], "piece": FIRST["piece"]}
        for name, body in (
            ("a reply that is no text", {"reply": 3, "rendered": honest}),
            ("a rendering that is null", {"reply": FIRST["reply"], "rendered": None}),
            ("a rendering that is a list of its two names", {"reply": FIRST["reply"], "rendered": ["head", "piece"]}),
            ("a head that is no text", {"reply": FIRST["reply"], "rendered": {"head": 3, "piece": FIRST["piece"]}}),
            ("a piece that is no text", {"reply": FIRST["reply"], "rendered": {"head": FIRST["head"], "piece": 3}}),
        ):
            self.assertEqual(outcome(json.dumps(body)), ("opener", "reply_malformed", 0), name)
        with self.assertRaises(ReplyRefused) as refused:
            open_reply(json.dumps({"reply": 3}), reply_key_of(FIRST["replyKey"]), FIRST["operationId"], FIRST["proof"])
        self.assertEqual(refused.exception.code, "reply_malformed")

    def test_a_replys_tag_and_its_header_at_their_bounds(self):
        key = reply_key_of(FIRST["replyKey"])
        cut = encode_base64url(decode_base64url(FIRST["reply"].split(".")[4])[:15])
        for name, compact, code, parsed in (
            ("a tag of fifteen bytes", reply_with(tag=cut), "reply_malformed", 1),
            ("a header of 1 KiB decoded, for another operation", reply_with(header=padded(HEADER, "op", "search", 1024)), "reply_not_for_request", 2),
            ("a header a byte past 1 KiB decoded", reply_with(header=padded(HEADER, "op", "search", 1025)), "reply_malformed", 1),
        ):
            with mock.patch.object(opener, "parse_json", wraps=opener.parse_json) as json_read, self.assertRaises(ReplyRefused, msg=name) as refused:
                open_reply(json.dumps({"reply": compact}), key, FIRST["operationId"], FIRST["proof"])
            self.assertEqual((refused.exception.code, json_read.call_count), (code, parsed), name)

    def test_the_heads_two_segments_held_to_their_bound_before_either_is_parsed(self):
        for name, protected, payload, code in (
            ("a protected header of 1 KiB decoded, another alg", padded(PROTECTED, "alg", "ES256", 1024), None, ("opener", "reply_alg_unsupported", 0)),
            ("a protected header a byte past 1 KiB decoded", padded(PROTECTED, "alg", "ES256", 1025), None, ("opener", "reply_malformed", 0)),
            ("a payload of 1 KiB decoded, another operation", None, padded(PAYLOAD, "op", "search", 1024), ("opener", "reply_not_for_request", 0)),
            ("a payload a byte past 1 KiB decoded", None, padded(PAYLOAD, "op", "search", 1025), ("opener", "reply_malformed", 0)),
        ):
            with mock.patch.object(opener, "parse_json", wraps=opener.parse_json) as parsed:
                got = outcome(body_of(protected=protected, payload=payload))
            self.assertEqual(got, code, name)
            self.assertEqual(parsed.call_count, 2 if code[1] == "reply_malformed" else 4, f"{name}: the body, the reply's header, and the head's segments within their bound parsed")

    def test_a_header_and_a_heads_segments_of_1_kib_nested_512_deep(self):
        """@lesson -- red with a reply's header or a head's segment parsed before its depth is read (reply.py, within_depth):
        1 KiB of brackets nests 512 deep. The refusal alone cannot distinguish a parse followed by a refusal."""
        deep = "[" * 512 + "]" * 512
        with mock.patch.object(opener, "parse_json", wraps=opener.parse_json) as parsed:
            got = [outcome(body) for body in (body_of(reply=reply_with(header=deep)), body_of(protected=deep), body_of(payload=deep))]
        self.assertEqual(got, [("opener", "reply_malformed", 0)] * 3)
        self.assertNotIn(deep, [call.args[0] for call in parsed.call_args_list])

    def test_a_head_of_no_object_and_of_no_canonical_form(self):
        for name, protected, payload in (
            ("a protected header that is null", "null", None),
            ("a protected header in another spelling", spelled(PROTECTED), None),
            ("a payload whose profile is a boolean, which has no canonical JSON", None, json.dumps({**PAYLOAD, "gbr": True}, separators=(",", ":"), sort_keys=True)),
        ):
            self.assertEqual(outcome(body_of(protected=protected, payload=payload)), ("opener", "reply_malformed", 0), name)

    def test_each_check_before_the_next(self):
        epk = {**PAYLOAD["epk"], "crv": "P-384"}
        h, k, iv, c, t = FIRST["reply"].split(".")
        for name, body, code in (
            ("the body's form before the reply's algorithms: a rendering that is a text, a reply of another alg",
             json.dumps({"reply": reply_with(header={**HEADER, "alg": "ECDH-ES+A128KW"}), "rendered": "TEST"}), "reply_malformed"),
            ("the reply's algorithms before its request: an ephemeral key of another curve, for another key, operation and request",
             body_of(reply=reply_with(header={**HEADER, "epk": epk, "kid": OTHER, "op": "toolPrivate", "rqh": ELSEWHERE})), "reply_alg_unsupported"),
            ("the reply's AEAD before its rendering's form: a ciphertext touched, a head of two segments",
             body_of(reply=reply_with(ciphertext=touched(c)), head=".".join(FIRST["head"].split(".")[:2])), "reply_unauthentic"),
            ("the form before the algorithms: a member more in the protected header, another alg",
             body_of(protected={**PROTECTED, "alg": "ES384", "x": "TEST"}), "reply_malformed"),
            ("the form's last before the algorithms: a payload in another spelling, every algorithm another",
             body_of(protected={"alg": "ES384", "kid": encode_base64url(bytes(31)), "typ": "gbcrep+jwe"}, payload=spelled({**PAYLOAD, "epk": epk, "gbr": "gbreply/2"})),
             "reply_malformed"),
            ("the algorithms before this request's: an ephemeral key of another curve, for another key, operation and request",
             body_of(payload={**PAYLOAD, "epk": epk, "rk": OTHER, "op": "toolPrivate", "rqh": ELSEWHERE}), "reply_alg_unsupported"),
            ("this request's before this result's: another request and another result", body_of(payload={**PAYLOAD, "rqh": ELSEWHERE, "rd": ELSEWHERE}),
             "reply_not_for_request"),
            ("this result's before the key, and no key looked up: another result, a kid no key resolves",
             body_of(protected={**PROTECTED, "kid": OTHER}, payload={**PAYLOAD, "rd": ELSEWHERE}), "reply_not_for_result"),
        ):
            self.assertEqual(outcome(body), ("opener", code, 0), name)

    def test_the_refusals_of_the_file_by_the_opener_or_the_reader_and_none_looks_up_a_key_before_rd_holds(self):
        checks = ["form", "algorithms", "request", "result", "key", "signature", "piece", "frame", "masked", "presentation", "places"]
        got, want = [], []
        for case in VECTORS["rendered"]["refused"]:
            looked = []

            def key_of(kid):
                looked.append(kid)
                return signing_key(kid)

            try:
                plaintext, frame = open_rendered(case["body"], reply_key_of(case["replyKey"]), case["operationId"], case["proof"], key_of)
                rendered(case["operationId"], parse_json(plaintext), frame)
                stage, code = "rendered", None
            except ReplyRefused as refusal:
                stage, code = "opener", refusal.code
            except RenderingRefused as refusal:
                stage, code = "reader", refusal.code
            at = checks.index(case["check"])
            got.append([case["name"], stage, code, bool(looked) if at < checks.index("key") else None])
            want.append([case["name"], "opener" if at <= checks.index("frame") else "reader", case["code"], False if at < checks.index("key") else None])
        self.assertEqual(got, want)

    def test_what_only_a_rendering_gives_where_a_reader_reads_one_whatever_it_holds(self):
        for name, operation_id, result in (
            ("values holding no object at a search's top", "search", {"data": [], "partial": False, "values": [], "presentation": MASKED}),
            ("values that are a text in a search's answer", "search", {"data": [], "partial": False, "answer": {"text": "TEST", "values": "TEST"}, "presentation": MASKED}),
            ("briefValues that are a number in a plan's data", "toolPrivate", {"data": {"steps": [{"step": 1, "value": 3, "public": True}], "briefValues": 3}, "presentation": MASKED}),
            ("values holding no object in a record of a tool's data", "toolRecords",
             {"data": {"type": "agreement", "rows": [{"id": ["space", "r1"], "document": None, "fields": {}, "participants": [], "values": []}]}, "presentation": MASKED}),
        ):
            self.assertTrue(holds_rendered(result), name)
            with self.assertRaises(RenderingRefused, msg=name) as refused:
                rendered(operation_id, result, None)
            self.assertEqual(refused.exception.code, "reply_malformed", name)

    def test_the_presentation_by_its_effective_mode(self):
        result = parse_json(FIRST["plaintext"])
        frame = decode_frame(bytes.fromhex(FIRST["frame"]))
        for name, presentation, given in (
            ("asked in clear, given masked, a rendering beside it", {**result["presentation"], "effective": "masked"}, frame),
            ("asked masked, given in clear, no rendering beside it", {**result["presentation"], "requested": "masked"}, None),
        ):
            with self.assertRaises(RenderingRefused, msg=name) as refused:
                rendered("search", {**result, "presentation": presentation}, given)
            self.assertEqual(refused.exception.code, "reply_malformed", name)

    def test_a_turns_reply_is_read_as_a_searchs(self):
        """@lesson -- red with a turn's reply read as an operation no rendering answers (genesysbrain_client/rendering.py, places_of,
        rendered): the masker's frame of a turn asked in clear refused as not for its result, and a turn in clear with no rendering, or
        masked holding values, taken. The file's turn opened with its rows' and its answer's values beside their tags; in clear with no
        frame, of a row or of none, and masked holding values, reply_malformed."""
        case = next(c for c in VECTORS["rendered"]["honest"] if c["operationId"] == "sendMessage")
        result = parse_json(case["plaintext"])
        self.assertEqual(as_js(rendered("sendMessage", result, decode_frame(bytes.fromhex(case["frame"])))), as_js(case["rendered"]))
        masked = {**result, "presentation": MASKED, "data": [{**row, "values": []} for row in result["data"]]}
        for name, given in (("in clear, a row", result), ("in clear, no row", {**result, "data": []}), ("masked, holding values", masked)):
            with self.assertRaises(RenderingRefused, msg=name) as refused:
                rendered("sendMessage", given, None)
            self.assertEqual(refused.exception.code, "reply_malformed", name)

    def test_the_frames_sections_the_places_exactly(self):
        result = parse_json(FIRST["plaintext"])
        frame = decode_frame(bytes.fromhex(FIRST["frame"]))
        text_0, text_1, brief_0 = frame
        one = {"data": [{"text": f"TEST {PERSON}", "brief": None}], "answer": {"text": f"TEST {PERSON}"}, "partial": False, "presentation": CLEAR}
        for name, given, sections in (
            ("the last place's section missing", result, [text_0, text_1]),
            ("a row's text's section of the index of no row", result, [text_0, {**text_1, "index": 2}, brief_0]),
            ("a text's section a slot short", result, [{**text_0, "slots": text_0["slots"][:-1]}, text_1, brief_0]),
            ("the masked result's members before the places: values at its top, the last place's section missing", {**result, "values": []}, [text_0, text_1]),
            ("a row's text's section written as its brief's", one, [{"place": "brief", "index": 0, "slots": [slot(PERSON, "TEST Zed")]},
                                                                    {"place": "answer", "index": 0, "slots": [slot(PERSON, "TEST Zed")]}]),
        ):
            with self.assertRaises(RenderingRefused, msg=name) as refused:
                rendered("search", given, sections)
            self.assertEqual(refused.exception.code, "reply_malformed" if "values" in given else "reply_not_for_result", name)

    def test_the_places_a_text_and_a_handle_hold(self):
        steps = {"data": {"steps": [{"step": 1, "result": "TEST 3"}, {"step": 2, "result": HANDLE, "kind": "number", "of": 2}]}}
        self.assertEqual(places_of("toolPrivate", steps), [{"place": "steps", "index": 0, "tags": [HANDLE], "handles": {HANDLE: ("number", 2)}}])
        rows = {"data": [{"text": 3}, {"text": None}, {"text": f"TEST {PERSON}"}]}
        self.assertEqual(places_of("search", rows), [{"place": "text", "index": 2, "tags": [PERSON]}])
        released = {"answer": {"released": {"tags": [PERSON, 3], "restsOn": [], "partialReads": "TEST", "unitsStatedTwice": [], "handles": []}}}
        self.assertEqual(places_of("search", released), [{"place": "released", "index": 0, "tags": [PERSON], "candidates": (0, -1, 0, 0)}],
                         "a tag that is no text left out, a list that is no list of no count a frame holds")

    def test_a_list_whose_counts_pass_its_frame_is_refused_before_a_place_is_made(self):
        """@lesson -- red with a list's places made before its counts are held to its frame (rendering.py, rendered, _list_sections): an
        identity counting 2^53 - 1 forms beside a frame of one section had a place made for each, and the reader did not end."""
        identity = "0a1b2c3d4e5f6071"
        page = {"generation": 1, "data": [{"identity": identity, "type": "PERSON", "tag": f"[PERSON_{identity}]", "root": identity, "members": [identity], "documents": 1,
                                           "passages": 1, "writings": 1, "forms": 2**53 - 1}], "nextCursor": None, "pairs": 0, "presentation": CLEAR}
        frame = [{"place": "form", "index": 0, "slots": [slot(f"[PERSON_{identity}]", "TEST")]}]
        with mock.patch.object(reading, "places_of", side_effect=AssertionError("a place made past the frame")) as made, self.assertRaises(RenderingRefused) as refused:
            rendered("listIdentities", page, frame)
        self.assertEqual((refused.exception.code, made.call_count), ("reply_not_for_result", 0))

    def test_a_released_answer_of_none_of_its_own_members(self):
        """A released member holding none of its own members past its candidates, as JSON writes TypeScript's undefined: opened with none of them, never a KeyError."""
        case = next(c for c in VECTORS["rendered"]["honest"] if c["name"].startswith("a released reason of the memory"))
        result = parse_json(case["plaintext"])
        bare = rendered("search", {**result, "answer": {"released": result["answer"]["released"]}}, decode_frame(bytes.fromhex(case["frame"])))["answer"]
        self.assertEqual([name for name in ("want", "reasoned", "steps", "marksUnused") if name in bare], [], "a member of none of its own members")

    def test_frames_each_refused_by_its_rule_alone(self):
        def tag_slot(tag, value=b""):
            return bytes([len(tag)]) + tag + bytes([0 if value else 2]) + len(value).to_bytes(2, "big") + value + bytes(64 - len(value))

        def section(*slots):
            return bytes([3, 0, 0]) + len(slots).to_bytes(2, "big") + b"".join(slots)

        handle = HANDLE.encode("ascii")
        rows = struct.pack(">II", 0, 1) + struct.pack(">I", 1) + struct.pack(">d", 5.0) + b"USD\0A\0\0\0" + bytes([0])
        for name, frame in (
            ("a tag of no UTF-8", section(tag_slot(b"[PERSON_1a2b3c4d5e6f708\xff]", b"TEST"))),
            ("a tag with text after it", section(tag_slot(PERSON.encode("ascii") + b"x", b"TEST"))),
            ("a handle too_long, its result's bytes zeros", section(bytes([len(handle)]) + handle + bytes([4, 1]) + (3).to_bytes(4, "big") + bytes(25))),
            ("a row chosen whose unit holds a byte after its end", section(bytes([len(handle)]) + handle + bytes([0, 3]) + (1).to_bytes(4, "big") + rows)),
            ("a section cut before its slot", bytes([1, 0, 0, 0, 1])),
            ("a slot cut inside its tag", bytes([1, 0, 0, 0, 1, len(PERSON)]) + PERSON.encode("ascii")[:10]),
            ("a handle cut after its code", bytes([3, 0, 0, 0, 1, len(handle)]) + handle + bytes([0])),
            ("a tag cut after its code", bytes([1, 0, 0, 0, 1, len(PERSON)]) + PERSON.encode("ascii") + bytes([0])),
        ):
            self.assertIsNone(decode_frame(frame), name)


DOCUMENT = VECTORS["document"]
REQUEST = DOCUMENT["request"]
TARGET = f"/v1/projects/{REQUEST['projectId']}/spaces/{REQUEST['spaceId']}/memories"
UUID_V4 = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
PAGE_NUMBER = re.compile(r"[1-9][0-9]{0,9}")


def case_named(prefix):
    found = [case for case in DOCUMENT["cases"] if case["name"].startswith(prefix)]
    assert found, f"no case of the vectors starts with: {prefix}"
    return found[0]


def answer_of(answer):
    found = DOCUMENT["answers"].get(answer) if isinstance(answer, str) else answer
    assert found is not None, f"no answer of the vectors is labelled {answer}"
    return found


def content_of(page):
    if isinstance(page, str):
        return page
    if "runs" in page:
        return "".join(text * times for text, times in page["runs"])
    return page.get("content")


def page_input(page):
    """The page as the client takes it: its text, or a DocumentPage of the members the vector gives, its runs written out."""
    if isinstance(page, str):
        return page
    return DocumentPage(content_of(page), page.get("number"), page.get("memoryId"), page.get("idempotencyKey"))


def version_input(version):
    """The version as the client takes it: a DocumentVersion of the members the vector gives, or the value as it is -- None, or one of
    another shape, which the client refuses."""
    if isinstance(version, dict):
        return DocumentVersion(version.get("id"), version.get("pages"))
    return version


def version_named(case):
    """The version a case's pages carry, as its outcome names it: None for a document not sent whole, and for a case that sends nothing.
    Its id is the part's mintedVersionId where the case gives no version; where it gives one, the outcome names that one."""
    outcome = case["outcome"]
    kinds = [kind for kind in ("ingested", "refused", "spent", "stopped") if kind in outcome]
    if not kinds:
        return None
    named = outcome.get("version") if kinds[0] == "ingested" else outcome[kinds[0]].get("version")
    if case.get("whole") is not True:
        assert named is None, f"{case['name']}: a document not sent whole names no version"
        return None
    assert named is not None, f"{case['name']}: a document sent whole names the version its pages carry"
    given = case.get("version")
    if given is None:
        assert named["id"] == DOCUMENT["mintedVersionId"], f"{case['name']}: no version given, the client mints one"
    else:
        assert named == given, f"{case['name']}: the version given is the one its pages carry"
    return named


def numbers_of(case):
    """Each page's number as a client numbers them: a number given, or the one before's plus one."""
    numbers, previous = [], 0
    for page in case["pages"]:
        given = page.get("number") if isinstance(page, dict) else None
        previous = given if isinstance(given, int) and not isinstance(given, bool) else previous + 1
        numbers.append(previous)
    return numbers


def pages_by_number(case):
    return {number: content_of(page) for number, page in zip(numbers_of(case), case["pages"])}


def sent_as(content):
    """What a page's envelope carries, by the vectors' set of white space: the empty content for a page of none but those, else the page
    whole."""
    return "" if all(ord(character) in DOCUMENT["whiteSpace"] for character in content) else content


def unpadded(plaintext):
    """The payload an envelope's plaintext holds, by docs/architecture/formats/client.md's words: its length in 4 bytes, the payload, zeros to the least power of two
    that holds it; any other plaintext an AssertionError."""
    length = int.from_bytes(plaintext[:4], "big")
    room = 1
    while room < length:
        room *= 2
    assert len(plaintext) == 4 + room, "the payload padded to its class"
    assert not any(plaintext[4 + length:]), "zeros past the payload"
    return plaintext[4:4 + length]


def opened(compact):
    """What the masker reads of an envelope: its protected header, and its payload, opened with the vectors' ingress key."""
    protected, encrypted_key, iv, ciphertext, tag = compact.split(".")
    assert encrypted_key == "", "the encrypted key is empty"
    header = json.loads(decode_base64url(protected))
    shared = private_key_of(KEYS[REQUEST["ingressKey"]]).exchange(ec.ECDH(), ec_public_key_of(header["epk"]))
    four = lambda n: n.to_bytes(4, "big")  # noqa: E731
    content_key = hashlib.sha256(four(1) + shared + four(7) + b"A256GCM" + four(0) + four(0) + four(256)).digest()
    payload = AESGCM(content_key).decrypt(decode_base64url(iv, 12), decode_base64url(ciphertext) + decode_base64url(tag, 16), protected.encode("ascii"))
    return header, unpadded(payload)


def run(case, client=genesysbrain_client, **over):
    """A case run on the fake transport by `client`'s document flow: its answers handed out in their order, nothing checked inside the
    transport, whose raises the client would wrap. Returns the result, the error and the events, each send with the clock it was made at,
    each wait its ms."""
    events = []
    clock = [DOCUMENT["clock"]["startMs"]]
    given = [0]

    def send(request):
        events.append(("send", clock[0], request))
        clock[0] += DOCUMENT["clock"]["sendMs"]
        if given[0] >= len(case["answers"]):
            raise RuntimeError(f"TEST: a send past the case's {len(case['answers'])} answers")
        answer = answer_of(case["answers"][given[0]])
        given[0] += 1
        if "throws" in answer:
            raise ConnectionError(answer["throws"])
        return DocumentAnswer(answer["status"], dict(answer["headers"]), json.loads(json.dumps(answer["body"])))

    def wait(ms):
        events.append(("wait", ms))
        clock[0] += ms

    request = {
        "origin": REQUEST["origin"], "project_id": REQUEST["projectId"], "space_id": REQUEST["spaceId"], "bearer": REQUEST["bearer"],
        "client_key": load_client_key(KEYS[REQUEST["clientKey"]]), "ingress_key": IngressKey(KEYS[REQUEST["ingressKey"]]["thumbprint"], public_of(KEYS[REQUEST["ingressKey"]])),
        "source_doc": REQUEST["sourceDoc"], "pages": [page_input(page) for page in case["pages"]], "send": send, "wait": wait, "now": lambda: clock[0],
    }
    if "maxAttempts" in case:
        request["max_attempts"] = case["maxAttempts"]
    if "retryDelayMs" in case:
        request["retry_delay_ms"] = case["retryDelayMs"]
    if "whole" in case:
        request["whole"] = case["whole"]
    if "version" in case:
        request["version"] = version_input(case["version"])
    if "closes" in case:
        request["closes"] = case["closes"]
    if "pagesFollow" in case:
        request["pages_follow"] = case["pagesFollow"]
    if "publishToSpace" in case:
        request["publish_to_space"] = case["publishToSpace"]
    for member in ("speaker", "source"):
        if member in case:
            request[member] = case[member]
    names = {"origin": "origin", "sourceDoc": "source_doc", "projectId": "project_id", "spaceId": "space_id"}
    request.update({names[name]: value for name, value in case.get("over", {}).items()})
    request.update(over)
    try:
        return client.ingest_document(**request), None, events
    except Exception as error:  # noqa: BLE001 -- every error is the case's to judge
        return None, error, events


def prove_document(t, c):
    """The document part's every case through `c`'s document flow, `t` a ClientDocument; a document id minted of its grammar, new each time."""
    t.assertGreaterEqual(len(DOCUMENT["cases"]), 50)
    for case in DOCUMENT["cases"]:
        t.check(case, run(case, client=c))
    t.assertIsNotNone(PDF_DOCUMENT_ID.fullmatch(c.new_document_id()))
    t.assertNotEqual(c.new_document_id(), c.new_document_id())


def prove_document_memory_ids(t, c):
    ids = DOCUMENT["memoryIds"]
    t.assertEqual([entry["hex"][0] for entry in ids["clientForm"]], list("0123456789abcdef"), "every first digit")
    for entry in ids["clientForm"]:
        t.assertEqual(c.in_client_form(entry["hex"]), entry["id"], entry["name"])
        with drawn(token_hex=[entry["hex"]]):
            t.assertEqual(c.new_memory_id(), entry["id"], f"{entry['name']}: minted, its bytes drawn as the file's")
    for entry in ids["malformed"] + [{"name": "no text", "id": None}]:
        with t.assertRaises(ValueError, msg=entry["name"]):
            c.in_client_form(entry["id"])


class ClientDocument(unittest.TestCase):
    def test_a_project_and_a_space_are_their_characters(self):
        """@lesson -- red with a flow that writes its target with the project's str: an Enum of ids, or any str subclass that prints
        otherwise, sent every page to a target naming its print while the envelope named the minted ids."""
        import enum

        class Ids(str, enum.Enum):
            PROJECT = REQUEST["projectId"]
            SPACE = REQUEST["spaceId"]

        result, error, events = run(case_named("three pages, each accepted at once"), project_id=Ids.PROJECT, space_id=Ids.SPACE)
        targets = [event[2].target for event in events if event[0] == "send"]
        self.assertIsNone(error, repr(error))
        self.assertEqual(targets, [f"/v1/projects/{REQUEST['projectId']}/spaces/{REQUEST['spaceId']}/memories"] * len(targets))
        self.assertGreater(len(targets), 0)

    """The document flow, genesysbrain_client/document.py, on a fake transport: every case of the vectors' `document` part, which the
    TypeScript package passes too (packages/client/src/document.test.ts), and each property the flow promises, a test of its own. A
    page split across two envelopes is red here, naming the page."""

    def read_sent(self, case, at, request):
        """A request as the core and the masker read it: its headers, its proof verified over the envelope, the envelope opened, its
        payload's members."""
        name = case["name"]
        self.assertEqual((request.method, request.target), ("POST", TARGET), name)
        follows = request.headers.get("gb-pages-follow")
        names = ["authorization", "content-type", "gb-document-page", "gb-envelope-proof", "idempotency-key"] + ([] if follows is None else ["gb-pages-follow"])
        self.assertEqual(sorted(request.headers), sorted(names), name)
        self.assertEqual((request.headers["content-type"], request.headers["authorization"]), ("application/jose", f"Bearer {REQUEST['bearer']}"), name)
        key = request.headers["idempotency-key"]
        self.assertIsNotNone(IDEMPOTENCY_KEY.fullmatch(key), name)
        header, payload = opened(request.body)
        self.assertEqual(
            [header["ws"], header["sp"], header["op"], header["ph"], header["consent"], header["idk"], header["kid"], header["sid"], header["exp"] - header["iat"]],
            [REQUEST["projectId"], [REQUEST["spaceId"]], "ingest", "create", {"mode": "masked"}, key, KEYS[REQUEST["ingressKey"]]["thumbprint"], credential_digest(REQUEST["bearer"]), 60], name,
        )
        self.assertEqual(header["iat"], at // 1000, f"{name}: an envelope's iat is the second it was sealed at, its send's")
        proof_header, empty, signature = request.headers["gb-envelope-proof"].split(".")
        self.assertEqual(empty, "", name)
        self.assertEqual(json.loads(decode_base64url(proof_header)), {"alg": "ES256", "typ": "gbenv-proof+jws", "kid": KEYS[REQUEST["clientKey"]]["thumbprint"], "htu": REQUEST["origin"] + TARGET}, name)
        signing_input = f"{proof_header}.{encode_base64url(request.body.encode('ascii'))}".encode("ascii")
        self.assertTrue(verifies(public_of(KEYS[REQUEST["clientKey"]]), signing_input, signature), f"{name}: the proof verifies over the envelope's bytes")
        read = json.loads(payload.decode("utf-8"))
        # A document published to its Space asks it on every page, True; any other carries no publication. A declared document says who
        # spoke and what it is on every page, as the case gives them; any other declares nothing.
        published = case.get("publishToSpace") is True
        declared = {member: case[member] for member in ("source", "speaker") if isinstance(case.get(member), str)}
        self.assertEqual(sorted(read), sorted(["content", "memoryId", "provenance"] + (["publishToSpace"] if published else []) + list(declared)), name)
        self.assertEqual(read.get("publishToSpace"), True if published else None, f"{name}: the publication the page asks, the case's")
        self.assertEqual([read.get("speaker"), read.get("source")], [declared.get("speaker"), declared.get("source")], f"{name}: the declaration the page carries, the case's")
        # A document sent whole names its version on each page, its list of pages and its id, the page among the list; pages sent alone
        # that close a version name its id, the case's closes; any other page names none of them.
        provenance = read["provenance"]
        whole = case.get("whole") is True
        closes = case.get("closes") if isinstance(case.get("closes"), str) else None
        members = ["docType", "pageNumber", "sourceDoc"] + (["pages", "version"] if whole else []) + ([] if closes is None else ["closes"])
        self.assertEqual(sorted(provenance), sorted(members), name)
        self.assertEqual(provenance.get("closes"), closes, f"{name}: the version the page closes, the case's")
        named = version_named(case)
        if whole and named is not None:
            self.assertEqual(provenance["pages"], named["pages"], f"{name}: the version's list of pages")
            if named["id"] == DOCUMENT["mintedVersionId"]:
                self.assertIsNotNone(DOCUMENT_VERSION.fullmatch(provenance["version"]), f"{name}: the version's id, minted")
            else:
                self.assertEqual(provenance["version"], named["id"], f"{name}: the version's id, as given")
            runs = parse_page_list(provenance["pages"])
            self.assertTrue(runs is not None and in_page_list(runs, int(provenance["pageNumber"])), f"{name}: page {provenance['pageNumber']} among its version's pages")
        self.assertEqual((provenance["sourceDoc"], provenance["docType"]), (REQUEST["sourceDoc"], "pdf"), name)
        self.assertIsNotNone(PAGE_NUMBER.fullmatch(provenance["pageNumber"]), name)
        self.assertIsNotNone(CLIENT_MEMORY_ID.fullmatch(read["memoryId"]), f"{name}: a memory id sent is of a client's form")
        # The page named in clear, as the provenance sealed beside it names it: its document, its number and its version's id.
        document_page = request.headers["gb-document-page"]
        version = provenance.get("version")
        self.assertEqual(document_page, f"{provenance['sourceDoc']}/{provenance['pageNumber']}" + ("" if version is None else f"/{version}"), name)
        return {
            "at": at, "page": int(provenance["pageNumber"]), "content": read["content"], "memory_id": read["memoryId"], "key": key, "header": header,
            "payload": payload, "body": request.body, "waits": [], "list": provenance.get("pages"), "version": provenance.get("version"),
            "closes": provenance.get("closes"), "document_page": document_page, "follows": follows,
        }

    def sends_of(self, case, events):
        sends = []
        for event in events:
            if event[0] == "send":
                sends.append(self.read_sent(case, event[1], event[2]))
            else:
                self.assertTrue(sends, f"{case['name']}: a wait before the first send")
                sends[-1]["waits"].append(event[1])
        return sends

    def assert_no_page_split(self, case, sends):
        """Every page in one piece: each envelope carries the whole of the page it names, and a page's envelopes one memory id and one
        key."""
        pages = pages_by_number(case)
        for sent in sends:
            whole = pages.get(sent["page"])
            self.assertIsNotNone(whole, f"{case['name']}: an envelope carries page {sent['page']}, which the document does not hold")
            if sent["content"] != sent_as(whole):
                self.fail(f"{case['name']}: page {sent['page']} was split: an envelope holds {content_units(sent['content'])} of its {content_units(whole)} UTF-16 code units")
        for page in {sent["page"] for sent in sends}:
            of_page = [sent for sent in sends if sent["page"] == page]
            memory_ids = {sent["memory_id"] for sent in of_page}
            if len(memory_ids) > 1:
                self.fail(f"{case['name']}: page {page} was split across envelopes of {len(memory_ids)} memory ids")
            self.assertEqual(len({sent["key"] for sent in of_page}), 1, f"{case['name']}: page {page}'s attempts kept its key")

    @staticmethod
    def kind_of(error):
        if error is None:
            return "next"
        if isinstance(error, PageRefused):
            return "stop"
        if isinstance(error, PageAttemptsSpent):
            return "spent"
        if isinstance(error, DocumentStopped):
            return "fail"
        raise error

    def trace_of(self, case, sends, error):
        """What the client did after each send: the next page, a retry after its wait, a reseal at once, or the stop the run ended
        with."""
        trace = []
        for i, sent in enumerate(sends):
            following = sends[i + 1] if i + 1 < len(sends) else None
            if following is None:
                self.assertEqual(sent["waits"], [], f"{case['name']}: no wait after the last send")
                trace.append({"then": self.kind_of(error)})
            elif following["page"] != sent["page"]:
                self.assertEqual(sent["waits"], [], f"{case['name']}: no wait between page {sent['page']} and page {following['page']}")
                trace.append({"then": "next"})
            else:
                self.assertLessEqual(len(sent["waits"]), 1, f"{case['name']}: one wait at most before a retry")
                trace.append({"then": "retry", "waitMs": sent["waits"][0]} if sent["waits"] else {"then": "reseal"})
        return trace

    def check(self, case, ran):
        """Every check of a case: its sends read, no page split, its trace, its payloads, its pages' ids, and how the document ended."""
        result, error, events = ran
        name = case["name"]
        sends = self.sends_of(case, events)
        self.assert_no_page_split(case, sends)
        self.assertEqual(len(sends), len(case["sends"]), f"{name}: the sends")
        self.assertEqual([s["page"] for s in sends], [s["page"] for s in case["sends"]], f"{name}: the pages of the sends, in their order")
        self.assertEqual([s["header"]["iat"] for s in sends], [s["iat"] for s in case["sends"]], f"{name}: each envelope sealed at its send")
        expected = [{"then": s["then"], "waitMs": s["waitMs"]} if "waitMs" in s else {"then": s["then"]} for s in case["sends"]]
        self.assertEqual(self.trace_of(case, sends, error), expected, f"{name}: what the client did after each answer")
        # Every page of a version carries one id and one list. Where the client minted the id, the payloads are compared with it in the
        # place of the part's mintedVersionId: the rest of each, byte for byte.
        named = version_named(case)
        minted = sends[0]["version"] if named is not None and named["id"] == DOCUMENT["mintedVersionId"] and sends else None

        def version_of(expected):
            return None if expected is None else DocumentVersion(minted if minted is not None else expected["id"], expected["pages"])

        if named is not None:
            self.assertEqual({(s["version"], s["list"]) for s in sends}, {(minted or named["id"], named["pages"])}, f"{name}: one version on every page, one id and one list")
        # Each send's page header, the vectors': the client's minted version's id in the place of the part's mintedVersionId.
        pages_named = [s["documentPage"] if minted is None else s["documentPage"].replace(DOCUMENT["mintedVersionId"], minted) for s in case["sends"]]
        self.assertEqual([s["document_page"] for s in sends], pages_named, f"{name}: each page's header")
        self.assertEqual([s["follows"] for s in sends], ["true" if s.get("pagesFollow") is True else None for s in case["sends"]], f"{name}: which pages say that others follow them")
        for i, s in enumerate(case["sends"]):
            if "payload" in s:
                text = s["payload"] if minted is None else s["payload"].replace(f'"version":"{DOCUMENT["mintedVersionId"]}"', f'"version":"{minted}"')
                self.assertEqual(sends[i]["payload"], text.encode("utf-8"), f"{name}: send {i + 1}'s payload, byte for byte")
        self.assertEqual(len({s["header"]["mid"] for s in sends}), len(sends), f"{name}: each attempt a new envelope")
        fixed = {number: page for number, page in zip(numbers_of(case), case["pages"]) if isinstance(page, dict) and "memoryId" in page}
        first_of = {}
        for s in sends:
            first_of.setdefault(s["page"], s)
        self.assertEqual(len({s["memory_id"] for s in first_of.values()}), len(first_of), f"{name}: each page its own memory id")
        self.assertEqual(len({s["key"] for s in first_of.values()}), len(first_of), f"{name}: each page its own key")
        for page, sent in first_of.items():
            if page in fixed:
                self.assertEqual([sent["memory_id"], sent["key"]], [fixed[page]["memoryId"], fixed[page].get("idempotencyKey")], f"{name}: page {page}'s ids, as given")
            else:
                self.assertIsNotNone(CLIENT_MEMORY_ID.fullmatch(sent["memory_id"]), f"{name}: page {page}'s memory id, minted in a client's form")
                self.assertIsNotNone(UUID_V4.fullmatch(sent["key"]), f"{name}: page {page}'s key, a random UUID")

        def ids_of(at):
            return [at.get("memoryId", first_of.get(at["page"], {}).get("memory_id")), at.get("idempotencyKey", first_of.get(at["page"], {}).get("key"))]

        outcome = case["outcome"]
        if "ingested" in outcome:
            self.assertIsNone(error, f"{name}: the document ingested whole")
            self.assertIsInstance(result, DocumentIngested, name)
            self.assertEqual(result.source_doc, REQUEST["sourceDoc"], name)
            self.assertEqual(
                [(p.number, p.memory_id, p.idempotency_key, p.job_id, p.repeated, p.attempts, p.document_id, p.version) for p in result.pages],
                [(p["number"], *ids_of({**p, "page": p["number"]}), p["jobId"], p["repeated"], p["attempts"], p.get("documentId"), p.get("version")) for p in outcome["ingested"]], name,
            )
            self.assertEqual(result.version, version_of(named), f"{name}: the version the result names, the one its pages carried")
        elif "refused" in outcome or "spent" in outcome or "stopped" in outcome:
            kind, at = next((k, outcome[o]) for k, o in ((PageRefused, "refused"), (PageAttemptsSpent, "spent"), (DocumentStopped, "stopped")) if o in outcome)
            self.assertIsInstance(error, kind, f"{name}: {kind.__name__}, not {error!r}")
            self.assertEqual([error.page, error.attempts, error.memory_id, error.idempotency_key], [at["page"], at["attempts"], *ids_of(at)], name)
            self.assertEqual(error.version, version_of(named), f"{name}: the version the error names, the one its pages carried, for the resumption")
            closes = case.get("closes") if isinstance(case.get("closes"), str) else None
            self.assertEqual(error.closes, closes, f"{name}: the version the pages closed, the case's, for the resumption")
            self.assertEqual([error.speaker, error.source], [at.get("speaker"), at.get("source")], f"{name}: the declaration the pages carried, the vectors', for the resumption")
            if "stopped" in outcome:
                self.assertNotIsInstance(error, (PageRefused, PageAttemptsSpent), name)
                self.assertEqual(str(error.__cause__), answer_of(case["answers"][-1])["throws"], f"{name}: the transport's raise, the cause")
            else:
                self.assertEqual([error.status, error.code], [at["status"], at["code"]], name)
            # A refusal names the version open on the document, the answer's where it carries one of its grammar; no other stop names one.
            if "refused" in outcome:
                self.assertEqual(error.open_version, at.get("openVersion"), f"{name}: the version open on the document, the answer's")
            else:
                self.assertFalse(hasattr(error, "open_version") or "openVersion" in at, f"{name}: a stop that is no refusal names no open version")
            self.assertEqual([p.number for p in error.ingested], at["ingested"], f"{name}: the pages accepted before the stop")
            for p in error.ingested:
                self.assertEqual([p.memory_id, p.idempotency_key], [first_of[p.number]["memory_id"], first_of[p.number]["key"]], name)
        elif "unsendable" in outcome:
            self.assertIsInstance(error, PageUnsendable, f"{name}: PageUnsendable, not {error!r}")
            self.assertEqual([{"page": p.page, "reason": p.reason, "units": p.units} for p in error.pages], outcome["unsendable"], name)
            first = outcome["unsendable"][0]
            self.assertEqual([error.page, error.reason, error.units, error.bound], [first["page"], first["reason"], first["units"], MAX_CONTENT_UNITS], name)
            self.assertEqual(sends, [], f"{name}: nothing sent")
        else:
            self.assertIsInstance(error, ValueError, f"{name}: a ValueError, not {error!r}")
            self.assertEqual(sends, [], f"{name}: nothing sent")
        return sends

    def test_the_white_space_is_the_vectors_set_and_not_isspace(self):
        # Python's isspace() takes the four separators U+001C to U+001F, which Unicode's White_Space does not: the set is the vectors'.
        self.assertEqual(list(WHITE_SPACE), DOCUMENT["whiteSpace"])
        self.assertTrue(all(chr(c).isspace() for c in (0x1C, 0x1D, 0x1E, 0x1F)) and not any(c in WHITE_SPACE for c in (0x1C, 0x1D, 0x1E, 0x1F)))

    def test_the_bound_is_the_constant_the_client_uses(self):
        self.assertEqual(DOCUMENT["maxContentUnits"], MAX_CONTENT_UNITS)
        self.assertEqual(DOCUMENT["maxPageNumber"], MAX_PAGE_NUMBER)
        self.assertEqual(DOCUMENT["maxPageListRuns"], MAX_PAGE_LIST_RUNS)
        self.assertIsNone(DOCUMENT_VERSION.fullmatch(DOCUMENT["mintedVersionId"]), "what stands for a minted id is no id")
        self.assertEqual(DOCUMENT["defaults"], {"maxAttempts": DEFAULT_MAX_ATTEMPTS, "retryDelayMs": DEFAULT_RETRY_DELAY_MS})
        for case in DOCUMENT["cases"]:
            for page in case["pages"]:
                if isinstance(page, dict) and "runs" in page:
                    self.assertEqual(content_units(content_of(page)), page["units"], f"{case['name']}: its runs written out, counted in UTF-16 code units")

    def test_the_page_lists_of_the_vectors(self):
        # A version's list read as its runs or refused, and pages written as their list in its one spelling, by the twin's reader and
        # writer, held to the texts masker-wire's own pass (packages/client/src/document.test.ts).
        lists = DOCUMENT["pageLists"]
        for entry in lists["read"]:
            runs = parse_page_list(entry["text"])
            self.assertIsNotNone(runs, f"{entry['name']}: read")
            if "runs" in entry:
                self.assertEqual([list(run) for run in runs], entry["runs"], entry["name"])
            else:
                self.assertEqual(len(runs), entry["runCount"], entry["name"])
            for page in entry.get("holds", []):
                self.assertTrue(in_page_list(runs, page), f"{entry['name']}: holds page {page}")
            for page in entry.get("lacks", []):
                self.assertFalse(in_page_list(runs, page), f"{entry['name']}: lacks page {page}")
        for entry in lists["refused"]:
            self.assertIsNone(parse_page_list(entry["text"]), entry["name"])
        for entry in lists["written"]:
            self.assertEqual(page_list_of(entry["pages"]), entry["text"], entry["name"])
        longest = max(len(entry["text"]) for entry in lists["read"])
        self.assertEqual(longest, PAGE_LIST_MAX_CHARACTERS, "the longest list read is the longest there is")

    def test_the_memory_ids_of_the_vectors_by_form(self):
        # A client's form, its first digit 0 to 7, the one a write binds; the reserved form, 8 to f, the core's own; ids of neither: the
        # twin's copy of a client's form held to the ids masker-wire's CLIENT_MEMORY_ID passes (packages/client/src/document.test.ts).
        ids = DOCUMENT["memoryIds"]
        for entry in ids["client"]:
            self.assertIsNotNone(CLIENT_MEMORY_ID.fullmatch(entry["id"]), entry["name"])
        for entry in ids["reserved"] + ids["malformed"]:
            self.assertIsNone(CLIENT_MEMORY_ID.fullmatch(entry["id"]), entry["name"])
        # The client's own check, before anything is sealed, as it reads the copy: a page given an id of a client's form is sent under it,
        # any other refused.
        accepted = {"status": 202, "headers": {}, "body": {"jobId": "job_" + "c" * 32, "repeated": False}}
        for entry in ids["client"]:
            result, error, events = run({"pages": [{"content": "TEST", "memoryId": entry["id"]}], "answers": [accepted]})
            self.assertIsNone(error, entry["name"])
            self.assertEqual(json.loads(opened(events[0][2].body)[1])["memoryId"], entry["id"], f"{entry['name']}: sent as given")
            self.assertEqual([p.memory_id for p in result.pages], [entry["id"]], entry["name"])
        for entry in ids["reserved"] + ids["malformed"]:
            result, error, events = run({"pages": [{"content": "TEST", "memoryId": entry["id"]}], "answers": [accepted]})
            self.assertIsInstance(error, ValueError, entry["name"])
            self.assertEqual(events, [], f"{entry['name']}: nothing sealed, nothing sent")

    def test_a_client_form_of_the_vectors(self):
        """@lesson -- red with a client's form made of other bits than masker-wire's, or a new memory id minted otherwise (document.py,
        in_client_form, new_memory_id): a first digit 8 to f kept, another bit cleared, a digit after it changed, or a text of no memory id's
        grammar taken -- each pair of the file as the TypeScript client makes it, and a new id the form of its random digits."""
        prove_document_memory_ids(self, genesysbrain_client)

    def test_a_page_is_in_a_list_exactly_when_one_run_holds_it(self):
        # The twin of masker-wire's agreement over lists of every shape, the same generator: each set of pages written, read back, searched
        # page by page against the set, and written again in the same spelling.
        seed = 0x5EED
        for _ in range(500):
            pages = []
            for page in range(1, 61):
                seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
                if seed % 3 != 0:
                    pages.append(page)
            if not pages:
                continue
            text = page_list_of(pages)
            runs = parse_page_list(text)
            self.assertIsNotNone(runs, text)
            for page in range(0, 63):
                self.assertEqual(in_page_list(runs, page), page in pages, f"{text} {page}")
            self.assertEqual(page_list_of([page for first, last in runs for page in range(first, last + 1)]), text)

    def test_a_list_past_the_longest_is_refused_on_its_length_never_split(self):
        # The twin of masker-wire's watch on String.prototype.split: a str whose split is watched, refused past the bound before it is split.
        class Watched(str):
            splits = 0

            def split(self, *args, **kwargs):
                Watched.splits += 1
                return str.split(self, *args, **kwargs)

        self.assertIsNone(parse_page_list(Watched("1," * (PAGE_LIST_MAX_CHARACTERS // 2 + 1))))
        self.assertIsNone(parse_page_list(Watched("1" * (PAGE_LIST_MAX_CHARACTERS + 1))))
        self.assertEqual(Watched.splits, 0)
        self.assertEqual(parse_page_list(Watched("1-3")), ((1, 3),))
        self.assertEqual(Watched.splits, 1, "the control: a list within the bound is split")

    def test_content_units_counts_as_typescript_does(self):
        grin, acute = chr(0x1F600), chr(0x301)
        self.assertEqual([content_units(text) for text in ("", "a", grin, "e" + acute, chr(0xD800), "a" * 3 + grin)], [0, 1, 2, 2, 1, 5])
        # A character outside the BMP is one code point and two units: len() would let a page one unit past the bound through.
        past = case_named("a page one unit past the bound")["pages"][1]
        self.assertEqual((len(content_of(past)), content_units(content_of(past))), (MAX_CONTENT_UNITS, MAX_CONTENT_UNITS + 1))

    def test_every_case_of_the_document_part(self):
        prove_document(self, genesysbrain_client)

    def test_one_envelope_a_page_never_two(self):
        case = case_named("three pages, each accepted at once")
        sends = self.check(case, run(case))
        for number, content in pages_by_number(case).items():
            of_page = [s for s in sends if s["page"] == number]
            if len(of_page) != 1:
                self.fail(f"page {number} was split across {len(of_page)} envelopes")
            self.assertEqual(of_page[0]["content"], content, f"page {number} in one piece")

    def test_the_pages_in_their_order(self):
        case = case_named("a document that meets a retry, a reseal and a refusal")
        self.assertEqual([s["page"] for s in self.check(case, run(case))], [1, 2, 2, 3, 3, 4])
        numbered = case_named("a page numbered by the caller")
        self.assertEqual([s["page"] for s in self.check(numbered, run(numbered))], [7, 8])

    def test_each_page_sealed_at_its_send(self):
        case = case_named("three pages, each accepted at once")
        iats = [s["header"]["iat"] for s in self.check(case, run(case))]
        clock = DOCUMENT["clock"]
        self.assertEqual(iats, [(clock["startMs"] + i * clock["sendMs"]) // 1000 for i in range(3)])
        self.assertEqual(len(set(iats)), 3, "a new instant for each page")
        retried = case_named("a 503 masker_unavailable")
        first, second, _ = self.check(retried, run(retried))
        self.assertEqual(second["header"]["iat"], (clock["startMs"] + clock["sendMs"] + 5000) // 1000, "the retry sealed after its wait")
        self.assertNotEqual(first["body"], second["body"], "a new envelope for the retry")

    def test_keys_kept_across_retries_and_distinct_across_pages(self):
        case = case_named("a document that meets a retry, a reseal and a refusal")
        sends = self.check(case, run(case))
        for page in (2, 3):
            of_page = [s for s in sends if s["page"] == page]
            self.assertEqual(len(of_page), 2)
            self.assertEqual(len({(s["key"], s["memory_id"]) for s in of_page}), 1, f"page {page}'s attempts: one key, one memory id")
        self.assertEqual(len({s["key"] for s in sends}), 4, "four pages, four keys")
        self.assertEqual(len({s["memory_id"] for s in sends}), 4, "four pages, four memory ids")

    def test_a_503_retried_then_accepted(self):
        case = case_named("a 503 masker_unavailable")
        result, error, events = ran = run(case)
        sends = self.check(case, ran)
        self.assertEqual([event for event in events if event[0] == "wait"], [("wait", 5000)])
        self.assertEqual(sends[0]["key"], sends[1]["key"])
        self.assertEqual([p.attempts for p in result.pages], [2, 1])

    def test_the_budget_spent(self):
        case = case_named("the budget spent on retries")
        result, error, events = ran = run(case)
        self.check(case, ran)
        self.assertIsInstance(error, PageAttemptsSpent)
        self.assertEqual([error.page, error.attempts, error.status, error.code], [2, 3, 503, "masker_unavailable"])
        self.assertEqual([event[1] for event in events if event[0] == "wait"], [5000, 5000])
        self.assertTrue(str(error).startswith("page 2 spent its 3 attempts"), str(error))

    def test_every_kind_of_stop_names_the_closes_the_call_gave(self):
        """Refused, attempts spent, a transport that raises, one that answers no status, a wait that raises, a 202 whose job cannot be
        read: each stop names the closes the pages carried, for the resumption to give back."""
        closes = "fedcba9876543210fedcba9876543210"
        accepted = {"status": 202, "headers": {"content-type": "application/json"}, "body": {"jobId": "job_" + "a" * 32, "repeated": False}}
        retry = "503 unavailable, Retry-After 5"

        def of(answers, **extra):
            return {"pages": ["TEST page one.", "TEST page two."], "closes": closes, "maxAttempts": 2, "answers": answers, **extra}

        sent = [0]

        def no_status(request):
            sent[0] += 1
            if sent[0] == 1:
                return DocumentAnswer(202, {"content-type": "application/json"}, {"jobId": "job_" + "a" * 32, "repeated": False})
            return DocumentAnswer(None, {}, None)

        def raising_wait(ms):
            raise RuntimeError("TEST: the wait raised")

        stops = [
            ("refused", run(of([accepted, "403 later_refusal, a code added later"])), PageRefused),
            ("attempts spent", run(of([accepted, retry, retry])), PageAttemptsSpent),
            ("transport raises", run(of([accepted, {"throws": "TEST: the transport raised"}])), DocumentStopped),
            ("no status", run(of([accepted]), send=no_status), DocumentStopped),
            ("wait raises", run(of([accepted, retry]), wait=raising_wait), DocumentStopped),
            ("202 with no job", run(of([accepted, "202 with an empty body"])), DocumentStopped),
        ]
        for name, (result, error, events), kind in stops:
            self.assertIsInstance(error, kind, name)
            self.assertEqual([error.page, error.closes, error.version, [p.number for p in error.ingested]], [2, closes, None, [1]], name)
        result, error, events = run({"pages": ["TEST page one."], "answers": [{"throws": "TEST: the transport raised"}]})
        self.assertIsInstance(error, DocumentStopped)
        self.assertIsNone(error.closes, "pages that close none")

    def test_a_413_stops_at_its_page(self):
        case = case_named("a 413 body_too_large")
        result, error, events = ran = run(case)
        sends = self.check(case, ran)
        self.assertIsInstance(error, PageRefused)
        self.assertEqual([error.page, error.status, error.code], [2, 413, "body_too_large"])
        self.assertEqual([s["page"] for s in sends], [1, 2], "page 3 never sent")
        self.assertEqual(str(error), "page 2 was refused: 413 body_too_large")

    def test_a_page_over_the_bound_refused_before_any_send(self):
        case = case_named("a page one unit past the bound")
        result, error, events = ran = run(case)
        self.check(case, ran)
        self.assertEqual(events, [], "no send, no wait")
        self.assertIsInstance(error, PageUnsendable)
        self.assertEqual([error.page, error.reason, error.units, error.bound], [2, "too_long", MAX_CONTENT_UNITS + 1, MAX_CONTENT_UNITS])
        self.assertEqual(str(error), f"nothing of the document was sent: page 2 is {MAX_CONTENT_UNITS + 1} UTF-16 code units, past the bound of {MAX_CONTENT_UNITS}")

    def test_a_resumption(self):
        case = case_named("the budget spent on retries")
        first = run(case)
        sends = self.check(case, first)
        error = first[1]
        self.assertIsInstance(error, PageAttemptsSpent)
        rest = case["pages"][error.page - 1:]
        resumed = {
            **case, "name": case["name"] + ", resumed", "pages": [{"content": rest[0], "number": error.page, "memoryId": error.memory_id, "idempotencyKey": error.idempotency_key}, *rest[1:]],
            "answers": [{"status": 202, "headers": {}, "body": {"status": "Accepted", "jobId": "job_" + str(i) * 32, "state": "queued", "repeated": i == 0}} for i in range(2)],
        }
        result, again_error, events = run(resumed)
        self.assertIsNone(again_error)
        resent = self.sends_of(resumed, events)
        self.assert_no_page_split(resumed, resent)
        self.assertEqual([(s["page"], s["memory_id"], s["key"]) for s in resent][0], (2, error.memory_id, error.idempotency_key))
        self.assertEqual(resent[0]["memory_id"], next(s for s in sends if s["page"] == 2)["memory_id"], "the memory id of the first time")
        self.assertEqual([(p.number, p.repeated) for p in result.pages], [(2, True), (3, False)])

    def test_a_declared_document_stopped_and_resumed_carries_one_declaration(self):
        """@lesson a declared document stopped and resumed with the speaker and the source its error names: every send of both runs
        carries the one declaration, which the core holds every page of a version to."""
        case = case_named("a declared document refused at its second page")
        first = run(case)
        sends = self.check(case, first)
        error = first[1]
        self.assertIsInstance(error, PageRefused)
        self.assertEqual([error.speaker, error.source], ["person", "said"], "the error names the declaration")
        rest = case["pages"][error.page - 1:]
        resumed = {
            "name": case["name"] + ", resumed", "speaker": error.speaker, "source": error.source,
            "pages": [{"content": rest[0]["content"], "number": error.page, "memoryId": error.memory_id, "idempotencyKey": error.idempotency_key}, rest[1]["content"]],
            "answers": [{"status": 202, "headers": {}, "body": {"status": "Accepted", "jobId": "job_" + str(i + 4) * 32, "state": "queued", "repeated": False}} for i in range(2)],
            "outcome": {"ingested": []},
        }
        result, again_error, events = run(resumed)
        self.assertIsNone(again_error, repr(again_error))
        resent = self.sends_of(resumed, events)
        self.assertEqual([s["page"] for s in resent], [2, 3], "the refused page, then the page after it")
        declarations = {(payload.get("speaker"), payload.get("source")) for payload in (json.loads(s["payload"].decode("utf-8")) for s in sends + resent)}
        self.assertEqual(declarations, {("person", "said")}, "one declaration on every send of both runs")
        self.assertEqual([p.number for p in result.pages], [2, 3])

    def test_a_document_sent_whole_resumed_with_the_version_its_error_names(self):
        # The page the error names with its ids, and every page of the version one id and one list, the id minted the first time.
        case = case_named("a document sent whole stopped by a send that throws")
        first = run(case)
        sends = self.check(case, first)
        error = first[1]
        self.assertIsInstance(error, DocumentStopped)
        self.assertIsInstance(error.version, DocumentVersion, "the error names the version")
        self.assertIsNotNone(DOCUMENT_VERSION.fullmatch(error.version.id))
        self.assertEqual(error.version.pages, "1-2")
        version = {"id": error.version.id, "pages": error.version.pages}
        job_id = "job_" + "7" * 32
        page = {"content": case["pages"][error.page - 1]["content"], "number": error.page, "memoryId": error.memory_id, "idempotencyKey": error.idempotency_key}
        resumed = {
            **case, "name": case["name"] + ", resumed", "version": version, "pages": [page],
            "answers": [{"status": 202, "headers": {}, "body": {"status": "Accepted", "jobId": job_id, "state": "queued", "repeated": True}}],
            "sends": [{"page": error.page, "iat": DOCUMENT["clock"]["startMs"] // 1000, "then": "next", "documentPage": f"{REQUEST['sourceDoc']}/{error.page}/{error.version.id}"}],
            "outcome": {"ingested": [{"number": error.page, "memoryId": error.memory_id, "idempotencyKey": error.idempotency_key, "jobId": job_id, "repeated": True, "attempts": 1}], "version": version},
        }
        resent = self.check(resumed, run(resumed))
        self.assertEqual({(s["version"], s["list"]) for s in sends + resent}, {(error.version.id, "1-2")}, "the first sending and the resumption, one version")

    def test_the_most_runs_a_list_holds(self):
        # A document sent whole in 256 runs is sent, its list on its pages; in 257 it is refused before anything is sealed.
        case = case_named("a document sent whole in 257 runs")
        self.check(case, run(case))
        odd = ",".join(str(2 * i + 1) for i in range(MAX_PAGE_LIST_RUNS))
        within = {
            **case, "name": case["name"] + ", its last page left out: 256 runs", "pages": case["pages"][:-1], "answers": ["401 unauthorized"],
            "sends": [{"page": 1, "iat": DOCUMENT["clock"]["startMs"] // 1000, "then": "stop", "documentPage": f"{REQUEST['sourceDoc']}/1/{DOCUMENT['mintedVersionId']}"}],
            "outcome": {"refused": {"page": 1, "attempts": 1, "status": 401, "code": "unauthorized", "ingested": [], "version": {"id": DOCUMENT["mintedVersionId"], "pages": odd}}},
        }
        self.check(within, run(within))

    def test_a_version_refused_names_what_is_wrong(self):
        # Given without whole, of another grammar, a page given outside its list, a page of it skipped, its end not reached, its runs past
        # the bound: each a ValueError of its own, as TypeScript's TypeError says it.
        said = [
            ("a version given without whole", r"a version is given only with whole=True, to resume "),
            ("a version that is no object", r"a version is a DocumentVersion, its id and its pages"),
            ("a version whose id is in uppercase hex", r"a version's id is 32 lowercase hex\Z"),
            ("a version whose id is one digit short", r"a version's id is 32 lowercase hex\Z"),
            ("a version with no list", r"a version's pages are a list of runs, 1-3,5-8, in its one spelling, 256 runs at most\Z"),
            ("a version whose list is not in its one spelling", r"a version's pages are a list of runs, 1-3,5-8, in its one spelling, 256 runs at most\Z"),
            ("a page given that is not among the version's pages", r"page 4 is not among the pages of its version, 1-3,5-8: with a version, "),
            ("a page of the version's list skipped between two pages given", r"page 3 of its version, 1-4, is skipped between page 2 and page 4: with a version, "),
            ("a page of the version's list skipped across its gap", r"page 5 of its version, 1-3,5-8, is skipped between page 3 and page 6: with a version, "),
            ("pages that stop before the version's last page", r"the pages given end at page 2, before the last page of their version, 1-3: with a version, "),
            ("a document sent whole in 257 runs", r"a document sent whole lists its pages in 256 runs of consecutive numbers at most, and the pages given make 257: the pages missing between them, sent empty, join the runs\Z"),
        ]
        for prefix, message in said:
            case = case_named(prefix)
            ran = run(case)
            self.check(case, ran)
            self.assertIsInstance(ran[1], ValueError, prefix)
            self.assertIsNotNone(re.match(message, str(ran[1])), f"{prefix}: {ran[1]}")

    def test_a_version_open_stops_the_document_and_the_pages_sent_again_with_closes_go_on(self):
        # A 409 version_open stops the document at its page, naming the open version; sent again from that page with closes that id,
        # every page carries it, the page with the ids of the first time, and the document goes on.
        case = case_named("a 409 version_open, a page sent alone while a version of its document is open")
        first = run(case)
        sends = self.check(case, first)
        error = first[1]
        self.assertIsInstance(error, PageRefused)
        self.assertEqual([error.page, error.status, error.code], [2, 409, "version_open"])
        self.assertIsNotNone(DOCUMENT_VERSION.fullmatch(error.open_version), "the open version, a version's id")
        self.assertEqual(str(error), f"page 2 was refused: 409 version_open, version {error.open_version} open on its document")
        self.assertEqual([(s["page"], s["closes"]) for s in sends], [(1, None), (2, None)], "page 3 never sent, and no page closes anything the first time")
        # The resumption the vectors hold is this one: the refused page with its number and its ids, the page after it, closes the open
        # version.
        again = case_named("the document a 409 version_open stopped")
        rest = case["pages"][error.page - 1:]
        self.assertEqual(again["pages"], [{"content": rest[0]["content"], "number": error.page, "memoryId": error.memory_id, "idempotencyKey": error.idempotency_key}, rest[1]])
        self.assertEqual(again["closes"], error.open_version, "closes, the version the error named")
        jobs = ["job_" + "5" * 32, "job_" + "6" * 32]
        clock = DOCUMENT["clock"]
        resumed = {
            **again, "name": case["name"] + ", sent again closing the version the error named", "closes": error.open_version,
            "answers": [{"status": 202, "headers": {}, "body": {"status": "Accepted", "jobId": job, "state": "queued", "repeated": False}} for job in jobs],
            "sends": [
                {"page": error.page + i, "iat": (clock["startMs"] + i * clock["sendMs"]) // 1000, "then": "next", "documentPage": f"{REQUEST['sourceDoc']}/{error.page + i}", **said}
                for i, said in enumerate(({"pagesFollow": True}, {}))
            ],
            "outcome": {"ingested": [
                {"number": 2, "memoryId": error.memory_id, "idempotencyKey": error.idempotency_key, "jobId": jobs[0], "repeated": False, "attempts": 1},
                {"number": 3, "jobId": jobs[1], "repeated": False, "attempts": 1},
            ]},
        }
        resent = self.check(resumed, run(resumed))
        self.assertEqual([(s["page"], s["closes"]) for s in resent], [(2, error.open_version), (3, error.open_version)], "every page sent again closes the open version")
        self.assertEqual([resent[0]["memory_id"], resent[0]["key"]], [error.memory_id, error.idempotency_key], "the refused page, its ids of the first time")

    def test_closes_refused_names_what_is_wrong(self):
        # Given with whole or beside a version, of another grammar than a version's id: each a ValueError of its own, as TypeScript's
        # TypeError says it.
        placed = r"closes is given only with pages sent alone, never with whole=True nor with a version\Z"
        grammar = r"closes is a version's id, 32 lowercase hex\Z"
        said = [
            ("closes with whole: true", placed), ("closes beside the version a stop named, whole: true", placed), ("closes beside a version given without whole", placed),
            ("closes in uppercase hex", grammar), ("closes one digit short", grammar), ("closes that is no text", grammar),
        ]
        for prefix, message in said:
            case = case_named(prefix)
            ran = run(case)
            self.check(case, ran)
            self.assertIsInstance(ran[1], ValueError, prefix)
            self.assertIsNotNone(re.match(message, str(ran[1])), f"{prefix}: {ran[1]}")
            self.assertEqual(ran[2], [], f"{prefix}: nothing sealed, nothing sent")

    def test_pages_follow_refused_names_what_is_wrong(self):
        # Given with whole, or of another type than a boolean: each a ValueError of its own, as TypeScript's TypeError says it.
        for prefix, message in (
            ("pagesFollow with whole: true", "pages_follow is given only with pages sent alone, never with whole=True"),
            ("pagesFollow that is no boolean", "pages_follow is True or False"),
        ):
            case = case_named(prefix)
            ran = run(case)
            self.check(case, ran)
            self.assertIsInstance(ran[1], ValueError, prefix)
            self.assertEqual(str(ran[1]), message, prefix)
            self.assertEqual(ran[2], [], f"{prefix}: nothing sealed, nothing sent")

    def test_a_memory_id_refused_names_the_form_a_write_binds(self):
        # One of the reserved form, the core's own, as one of another grammar, before anything is sealed, the page before it never sent:
        # each a ValueError of the one message, as TypeScript's TypeError says it.
        said = [
            ("a memory id of the reserved form, its first digit 8", 1), ("a memory id of the reserved form, its first digit f", 2), ("a memory id in uppercase hex", 1),
            ("a memory id one digit short", 1),
        ]
        for prefix, page in said:
            case = case_named(prefix)
            ran = run(case)
            self.check(case, ran)
            self.assertIsInstance(ran[1], ValueError, prefix)
            self.assertEqual(str(ran[1]), f"page {page}: a memory id is 32 lowercase hex, its first digit 0 to 7, a client's form", prefix)
            self.assertEqual(ran[2], [], f"{prefix}: nothing sealed, nothing sent")

    def test_a_wait_that_raises_and_a_transport_that_answers_no_status(self):
        case = case_named("a 503 masker_unavailable")
        abort = KeyError("TEST: the caller gave up")

        def wait(ms):
            raise abort

        result, error, events = run(case, wait=wait)
        self.assertIsInstance(error, DocumentStopped)
        self.assertNotIsInstance(error, PageAttemptsSpent)
        self.assertEqual([error.page, error.attempts], [1, 1])
        self.assertIs(error.__cause__, abort)
        result, mute, events = run(case, send=lambda request: None)
        self.assertIsInstance(mute, DocumentStopped)
        self.assertIsInstance(mute.__cause__, TypeError)

    def test_an_answer_given_as_a_dict_is_read_as_a_document_answer_is(self):
        case = case_named("a 503 masker_unavailable")
        retryable = answer_of(case["answers"][0])
        answers = iter([{"status": 503, "headers": {"Retry-After": "4"}, "body": retryable["body"]}, {"status": 202, "headers": {}, "body": {"jobId": "job_" + "b" * 32, "repeated": False}}])
        waits = []
        result, error, events = run(case, pages=["TEST: the only page."], send=lambda request: next(answers), wait=waits.append)
        self.assertIsNone(error)
        self.assertEqual(waits, [4000])
        self.assertEqual([(p.job_id, p.attempts) for p in result.pages], [("job_" + "b" * 32, 2)])

    def test_what_the_client_mints_for_a_document(self):
        case = case_named("a 503 masker_unavailable")
        one, two = self.check(case, run(case)), self.check(case, run(case))
        self.assertNotEqual(one[0]["memory_id"], two[0]["memory_id"])
        self.assertNotEqual(one[0]["key"], two[0]["key"])
        whole = case_named("a document sent whole with no version given")
        first, second = self.check(whole, run(whole)), self.check(whole, run(whole))
        self.assertIsNotNone(DOCUMENT_VERSION.fullmatch(first[0]["version"]))
        self.assertNotEqual(first[0]["version"], second[0]["version"], "a new version each time a document is sent whole")

    def test_a_surrogate_held_as_a_code_point_is_refused_though_its_halves_pair(self):
        # Python holds U+1F600 as one code point; its two halves as two are no text UTF-8 writes, so a page of them is refused before
        # anything is sent, as TypeScript refuses a surrogate alone.
        halves = "TEST: " + chr(0xD83D) + chr(0xDE00)
        result, error, events = run({**case_named("a page of spaces alone"), "pages": [halves]})
        self.assertIsInstance(error, PageUnsendable)
        self.assertEqual((error.page, error.reason, error.units), (1, "unstorable_text", 8))
        self.assertEqual(events, [])


def functions_table():
    """The client format's table of each function in both clients, a row at a time: what it holds, each side's names, each beside whether it is
    in bold, on its SDK's entry too, and the paths of the vectors that hold it; no row where the section is not there."""
    with open(os.path.join(HERE, "..", "..", "..", "docs", "architecture", "formats", "client.md"), encoding="utf-8") as file:
        sections = file.read().split("\n## Each function, in both clients\n")
    section = sections[1].split("\n## ")[0] if len(sections) == 2 else ""

    def names(cell):
        return [(found.group(2), found.group(1) is not None) for found in re.finditer(r"(\*\*)?`([^`]+)`", cell)]

    lines = [line for line in section.split("\n") if line.startswith("|")]
    rows = []
    for line in lines[2:]:
        what, typescript, python, vectors = (cell.strip() for cell in line.split("|")[1:-1])
        rows.append({"what": what, "typescript": names(typescript), "python": names(python), "vectors": [path for path, _ in names(vectors)]})
    return rows


def vector_groups(vectors):
    """The groups of the vectors: each member of the file but its keys and its warning, or, where one is an object of lists or objects,
    each of those."""
    groups = []
    for name, value in vectors.items():
        if name not in ("keys", "warning"):
            inner = [f"{name}.{member}" for member, held in value.items() if isinstance(held, (list, dict))] if isinstance(value, dict) else []
            groups += inner or [name]
    return groups


# Each group's proof by the table's path, beside the suite whose assertions and helpers it runs with.
PROOFS = {
    "base64url": (ClientVectors, prove_base64url), "thumbprints": (ClientVectors, prove_thumbprints), "pkcs8": (ClientVectors, prove_pkcs8),
    "envelopes": (ClientVectors, prove_envelopes), "origins": (ClientVectors, prove_origins), "commitments": (ClientVectors, prove_commitments),
    "exchangeProofs": (ClientVectors, prove_exchange_proofs), "requestProofs": (ClientVectors, prove_request_proofs),
    "rotationProofs": (ClientVectors, prove_rotation_proofs), "keyProofs": (ClientVectors, prove_key_proofs), "ids": (ClientVectors, prove_ids),
    "envelopeProofs": (ClientVectors, prove_envelope_proofs), "replyKeys": (ClientVectors, prove_reply_keys), "replies": (ClientVectors, prove_replies),
    "rendered.signers": (ClientVectors, prove_rendered_signers), "rendered.frames": (ClientVectors, prove_rendered_frames),
    "rendered.honest": (ClientVectors, prove_rendered_honest), "rendered.refused": (ClientVectors, prove_rendered_refused),
    "rendered.members": (ClientVectors, prove_rendered_members), "rendered.renders": (ClientVectors, prove_rendered_renders),
    "rendered.shown": (ClientVectors, prove_rendered_shown), "document": (ClientDocument, prove_document),
    "document.memoryIds": (ClientDocument, prove_document_memory_ids),
}


def binding_faults(rows, proofs, entry):
    """What fails to bind `rows` to `proofs`, each proof run on `entry` with every function a row names recorded where it calls it: a row of
    no group, a group a row names with no proof, a proof no row's group; a function a proof calls that no row of its group names; a row's
    function no proof of its groups calls; a group whose proof calls none of its row's functions. The twin of packages/client/src/testing/
    functionsTable.ts, bindingFaults."""
    named = {python for row in rows for python, _ in row["python"]}
    calls = {}
    for group, (suite, prove) in proofs.items():
        called = set()

        def spied(name, function):
            def call(*args, **kwargs):
                called.add(name)
                return function(*args, **kwargs)
            return call

        prove(suite(), types.SimpleNamespace(**{name: spied(name, getattr(entry, name)) if name in named and inspect.isfunction(getattr(entry, name)) else getattr(entry, name)
                                                for name in entry.__all__}))
        calls[group] = called

    def of(row):
        return [python for python, _ in row["python"]]

    return [f"{row['what']}: no group" for row in rows if not row["vectors"]] \
        + [f"{row['what']}: {group}, no proof" for row in rows for group in row["vectors"] if group not in calls] \
        + [f"{group}: a proof no row names" for group in calls if not any(group in row["vectors"] for row in rows)] \
        + [f"{group}: its proof calls {name}, which no row of {group} names" for group, called in calls.items() for name in sorted(called)
           if not any(group in row["vectors"] and name in of(row) for row in rows)] \
        + [f"{row['what']}: {name}, which no proof of its groups calls" for row in rows for name in of(row) if not any(name in calls.get(group, ()) for group in row["vectors"])] \
        + [f"{row['what']}: {group}, whose proof calls none of its functions" for row in rows for group in row["vectors"]
           if group in calls and not any(name in calls[group] for name in of(row))]


class EachFunctionInBothClients(unittest.TestCase):
    def test_each_row_of_the_table_is_bound_to_the_proofs_of_the_groups_it_names(self):
        """@lesson -- red with a row of the client format's table taken out, a group bound to a row whose functions its proof does not call, a
        function its group's proof calls that no row of that group names, or a function no proof of its row's groups calls (binding_faults):
        a function one client lacks, or a row standing behind a group that proves another function, passed."""
        rows = functions_table()
        self.assertTrue(rows, "the control: the table read")
        self.assertEqual(binding_faults(rows, PROOFS, genesysbrain_client), [])

    def test_each_function_of_the_table_on_this_clients_entries_and_each_group_of_the_vectors_in_a_row(self):
        """@lesson -- red with shown_text off the SDK's entry, a client's function on it not in bold, a group of the vectors no row names, or
        a row's path the file does not hold (genesysbrain/__init__.py; docs/architecture/formats/client.md, its table of each function in both
        clients): a function one client lacks, or vectors no row stands behind, passed. Its TypeScript side is tools/clients/parity.test.ts."""
        import genesysbrain
        import genesysbrain_client

        rows = functions_table()
        self.assertGreaterEqual(len(rows), 20, "the control: the table read")
        for row in rows:
            what = row["what"]
            self.assertTrue(row["python"] and len(row["python"]) == len(row["typescript"]), f"{what}: a name on each side, as many")
            for (typescript, typescript_bold), (python, bold) in zip(row["typescript"], row["python"]):
                self.assertEqual(bold, typescript_bold, f"{what}: {typescript} and {python} in bold alike")
                for entry in (genesysbrain_client, genesysbrain) if bold else (genesysbrain_client,):
                    self.assertTrue(python in entry.__all__ and callable(getattr(entry, python, None)), f"{what}: {python}, a function of {entry.__name__}")
            for path in row["vectors"]:
                held = VECTORS
                for member in path.split("."):
                    held = held.get(member) if isinstance(held, dict) else None
                self.assertTrue(isinstance(held, (list, dict)) and len(held) > 0, f"{what}: {path}, a group of the file, not empty")
        bold = {python for row in rows for python, in_bold in row["python"] if in_bold}
        shared = [name for name in genesysbrain.__all__ if inspect.isfunction(getattr(genesysbrain, name)) and getattr(genesysbrain_client, name, None) is getattr(genesysbrain, name)]
        self.assertEqual([name for name in shared if name not in bold], [], "a function the SDK's entry shares with the client's, in bold")
        paths = [path for row in rows for path in row["vectors"]]
        for group in vector_groups(VECTORS):
            self.assertTrue(any(group == path or group.startswith(path + ".") for path in paths), f"{group}: a row names it")


if __name__ == "__main__":
    unittest.main()
