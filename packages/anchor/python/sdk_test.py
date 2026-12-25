"""The clients' common vectors (packages/sdk/vectors.json) through the Python SDK (genesysbrain/), the twin of
tools/clients/sdkVectors.test.ts, so that a reading or a request one SDK changes alone is red in that SDK's suite: every answer read
to its verdict, every request held to the file, every secret printed in no form the file lists, connect's rule, one test a case and
every one counted (test_every_case_ran). Beside them, the SDK's own lessons, on a transport, a clock and a wait the suite hands it,
never a sleep, each named by what it holds.

CI runs it in the gates' job (.github/workflows/ci.yml); by hand, from the environment `uv sync --frozen` makes in this directory:

  python -I -B packages/anchor/python/sdk_test.py
"""

import ast
import collections.abc
import concurrent.futures
import contextlib
import dataclasses
import datetime
import email.utils
import enum
import errno
import hashlib
import http.server
import inspect
import io
import ipaddress
import itertools
import json
import logging
import math
import os
import pathlib
import pickle
import pprint
import re
import shutil
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import types
import unittest
import unittest.mock
import urllib.request
import uuid

# Imported by its path: under -I the script's directory is not on sys.path. No bytecode is written beside it.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from cryptography import x509  # noqa: E402
from cryptography.exceptions import InvalidSignature  # noqa: E402
from cryptography.hazmat.primitives import hashes, serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature, encode_dss_signature  # noqa: E402
from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # noqa: E402

from genesysbrain_anchor.gbkey import canonical_json, decode_base64url, ec_public_key_of, encode_base64url, thumbprint  # noqa: E402
from client_vectors_test import CALLERS_CONTEXTS, a_callers_process  # noqa: E402
from genesysbrain_anchor import AnchorRefused, SharedRereads, parse_certificate  # noqa: E402
import genesysbrain_client  # noqa: E402
from genesysbrain_client import load_client_key  # noqa: E402
from genesysbrain_client.document import CLIENT_MEMORY_ID, DocumentIngested, DocumentPage, DocumentVersion, PageIngested  # noqa: E402
from genesysbrain_client.envelope import concat_kdf  # noqa: E402
from genesysbrain_client.formats import ANSWER_MOST_DEPTH, CLEAR_WIDTH, member_order  # noqa: E402
from genesysbrain_client.keys import private_key_of  # noqa: E402
from genesysbrain_client.reply import ReplyRefused, open_reply  # noqa: E402

import genesysbrain  # noqa: E402
from genesysbrain import (  # noqa: E402
    CLIENT_PROBLEMS, CLIENT_STEPS, OPERATION_METHODS, OPERATIONS, PROBLEMS, REDACTED, RELEASE, SCHEMAS, Credential, GenesysBrain, GenesysBrainError, Secret, TransportAnswer,
    TransportRequest, connect_problem, merged_anchor_state, python_name, refused_here, render, urllib_transport,
)
from genesysbrain.client import whole_problem  # noqa: E402
from genesysbrain.generated import READ_SCHEMAS  # noqa: E402
from genesysbrain.validate import resolver_of, validate  # noqa: E402

with open(os.path.join(HERE, "..", "..", "sdk", "vectors.json"), encoding="utf-8") as file:
    VECTORS = json.load(file)

KEYS = VECTORS["keys"]
ORIGIN = VECTORS["origin"]
NOW_MS = VECTORS["nowMs"]
PROOF_MARK = VECTORS["proofMark"]
REPLY_KEY_MARK = VECTORS["replyKeyMark"]
RESOLVE = resolver_of({"components": {"schemas": SCHEMAS}})
# The same components as the SDK reads an answer and a refusal by, opened.
RESOLVE_READ = resolver_of({"components": {"schemas": READ_SCHEMAS}})
# What each of the SDK's requests names it by.
SELF = f"genesysbrain-python/{RELEASE}"


def encrypted_for(request, operation_id, plaintext, proof=None, reply_key=None):
    """The answer the core gives a request whose answer is encrypted (gbcrep/1): `plaintext`, or its JSON text as given, for the reply key
    its body carries, or `reply_key`, a sealed request's, bound to its proof or to `proof`, a new ephemeral key and IV each time, as
    packages/seal/src/gbcrep.ts encrypts it."""
    reply_key = reply_key if reply_key is not None else json.loads(request.body)["replyKey"]
    ephemeral = ec.generate_private_key(ec.SECP256R1())
    numbers = ephemeral.public_key().public_numbers()
    epk = {"crv": "P-256", "kty": "EC", "x": encode_base64url(numbers.x.to_bytes(32, "big")), "y": encode_base64url(numbers.y.to_bytes(32, "big"))}
    rqh = encode_base64url(hashlib.sha256((proof if proof is not None else request.headers["gb-request-proof"]).encode("utf-8")).digest())
    header = {
        "alg": "ECDH-ES", "cty": "application/json", "enc": "A256GCM", "epk": epk, "gbr": "gbcrep/1", "kid": thumbprint(reply_key), "op": operation_id, "rqh": rqh,
        "typ": "gbcrep+jwe",
    }
    protected = encode_base64url(canonical_json(header).encode("utf-8"))
    iv = os.urandom(12)
    text = plaintext if isinstance(plaintext, str) else json.dumps(plaintext)
    sealed = AESGCM(concat_kdf(ephemeral.exchange(ec.ECDH(), ec_public_key_of(reply_key)))).encrypt(iv, text.encode("utf-8"), protected.encode("ascii"))
    return json.dumps({"reply": ".".join((protected, "", encode_base64url(iv), encode_base64url(sealed[:-16]), encode_base64url(sealed[-16:])))}).encode("utf-8")


def public_of(key):
    return {member: key[member] for member in ("kty", "crv", "x", "y")}


def verifies(jwk, signing_input, signature):
    """Whether an ES256 signature in the JWS form verifies under a key."""
    key = ec_public_key_of(jwk)
    data = decode_base64url(signature, 64)
    if key is None or data is None:
        return False
    try:
        key.verify(encode_dss_signature(int.from_bytes(data[:32], "big"), int.from_bytes(data[32:], "big")), signing_input, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature:
        return False
    return True


def decoded(segment):
    return json.loads(decode_base64url(segment))


def sha256_base64url(data):
    return encode_base64url(hashlib.sha256(data).digest())


def python_inputs(operation_id, values):
    """The file's inputs, by the declaration's names, in the table's Python spelling; a name no operation declares, or of an operation the
    table does not hold, as written, for the SDK to refuse."""
    names = {entry["name"]: entry["python"] for entry in OPERATIONS.get(operation_id, {"inputs": []})["inputs"]}
    return {names.get(name, name): value for name, value in values.items()}


class Recorder:
    """A transport of the suite's: each request kept, each answer handed out in its order, the last one again once they run out."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.sent = []

    def __call__(self, request):
        self.sent.append(request)
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, BaseException):
            raise answer
        return answer


def answer(status, body=None, headers=None):
    """An answer of the core's: its body JSON when given."""
    data = b"" if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode("utf-8"))
    return TransportAnswer(status, {"Content-Type": "application/json", **(headers or {})}, data)


def problem(status, code, action, retryable=False):
    return answer(status, {"type": f"/problems/{code}", "title": code, "status": status, "code": code, "action": action, "retryable": retryable})


def client_of(transport, credential=None, **options):
    """The SDK at the file's origin and instant, on a transport of the suite's, its waits kept."""
    waits = []
    client = GenesysBrain(ORIGIN, credential=credential, transport=transport, now=options.pop("now", lambda: NOW_MS), sleep=waits.append, random=lambda: 0, **options)
    return client, waits


def credential_of(vector):
    if vector is None:
        return None
    return Credential(vector["kind"], vector["bearer"], load_client_key(KEYS[vector["key"]]), vector.get("use"))


def called(case):
    """The file's call made: the SDK, the requests it sent, and what it returned; an answer marked encrypted encrypted for the request."""
    body = case["answer"]["body"]
    sent = []

    def transport(request):
        sent.append(request)
        if case["answer"].get("encrypted"):
            return TransportAnswer(case["answer"]["status"], {"Content-Type": "application/json"}, encrypted_for(request, case["operationId"], body))
        return answer(case["answer"]["status"], body)

    client, _ = client_of(transport, credential_of(case["credential"]))
    inputs = python_inputs(case["operationId"], case["input"])
    inputs.update(python_inputs(case["operationId"], {name: load_client_key(KEYS[key]) for name, key in case["keys"].items()}))
    result = client.call(case["operationId"], **inputs)
    return client, sent, result


# ------------------------------------------------------------------ the file's cases, one test each


class Validation(unittest.TestCase):
    """One test per case of the file's validation, named by it: the verdict of the validator the SDK reads every answer with, by the declared
    schema and, of an answer or a refusal, by the opened one it is read by."""


def _validation_test(case):
    def test(self):
        instance = json.loads(case["text"]) if "text" in case else case["instance"]
        self.assertEqual(len(validate(instance, case["schema"], RESOLVE)) == 0, case["valid"], case["name"])
        # What the SDK makes of an answer or a refusal, by the opened schema it reads one by.
        if "taken" in case:
            self.assertEqual(len(validate(instance, case["schema"], RESOLVE_READ)) == 0, case["taken"], case["name"])

    test.__doc__ = f"validation: {case['name']}"
    return test


class Requests(unittest.TestCase):
    """One test per case of the file's requests: the request the SDK prepares, held to the file."""

    def check(self, case):
        client, sent, result = called(case)
        expected = case["expected"]
        self.assertEqual(len(sent), 1, "one request")
        request = sent[0]
        self.assertEqual(request.method, expected["method"])
        self.assertEqual(request.url, ORIGIN + expected["target"])
        self.assertEqual(sorted(request.headers), expected["headers"])
        self.assertEqual(request.headers["user-agent"], SELF, "its User-Agent, the SDK's name and release and nothing else")
        for name, value in expected["values"].items():
            self.assertEqual(request.headers[name], value, name)
        body = None if request.body is None else json.loads(request.body)
        proofs = {}
        for proof in expected["proofs"]:
            compact = request.headers.get(proof["name"]) if proof["in"] == "header" else (body or {}).get(proof["name"])
            self.assertIsInstance(compact, str, f"{proof['name']} is sent")
            proofs[proof["name"]] = compact
            if proof["in"] == "body":
                body[proof["name"]] = PROOF_MARK
            segments = compact.split(".")
            self.assertEqual(len(segments), 3, f"{proof['name']} is three segments")
            head, payload, signature = segments
            self.assertEqual(head, encode_base64url(canonical_json(decoded(head)).encode("utf-8")), f"{proof['name']}'s header is canonical JSON")
            self.assertEqual(payload, encode_base64url(canonical_json(decoded(payload)).encode("utf-8")), f"{proof['name']}'s payload is canonical JSON")
            self.assertEqual(decoded(head), proof["protected"], f"{proof['name']}'s protected header")
            read = decoded(payload)
            if proof.get("bodyHash"):
                self.assertEqual(read.pop("bh"), sha256_base64url(request.body), f"{proof['name']}'s bh is the body's as sent")
            self.assertEqual(read, proof["payload"], f"{proof['name']}'s payload")
            self.assertTrue(verifies(public_of(KEYS[proof["key"]]), f"{head}.{payload}".encode("ascii"), signature), f"{proof['name']} verifies")
            self.assertFalse(verifies(public_of(KEYS["next" if proof["key"] == "client" else "client"]), f"{head}.{payload}".encode("ascii"), signature), "under another key")
        # A reply key the SDK minted, held to the anchor's one grammar of a P-256 key, never the client's key, then marked.
        for name, member in (expected["body"] or {}).items():
            if member != REPLY_KEY_MARK:
                continue
            self.assertIsNotNone(ec_public_key_of(body[name]), f"{name} is a P-256 public key of one spelling")
            self.assertNotEqual(thumbprint(body[name]), KEYS[(case["credential"] or {}).get("key", "client")]["thumbprint"], f"{name} is not the client's key")
            body[name] = REPLY_KEY_MARK
        self.assertEqual(body, expected["body"])
        revealed = None if result is None else {name: value.reveal() if isinstance(value, Secret) else value for name, value in result.items()}
        self.assertEqual(revealed, case["answer"]["body"], "the answer read whole, a secret in it a Secret")
        if "boundAfter" in case:
            self.assertEqual(client.credential.client_key.thumbprint, KEYS[case["boundAfter"]]["thumbprint"], "bound to the new key after")


def _request_test(case):
    def test(self):
        self.check(case)

    test.__doc__ = f"requests: {case['name']}"
    return test


def _printed(callable_):
    stream = io.StringIO()
    with contextlib.redirect_stdout(stream):
        callable_()
    return stream.getvalue()


def _logged(result):
    stream = io.StringIO()
    logger = logging.getLogger("genesysbrain-sdk-test")
    handler = logging.StreamHandler(stream)
    logger.addHandler(handler)
    logger.propagate = False
    try:
        logger.warning("the answer: %s", result)
    finally:
        logger.removeHandler(handler)
    return stream.getvalue()


# Each form of printing the file names for Python, of the answer and of its secret.
PRINTERS = {
    "repr(result)": lambda result, secret: repr(result),
    "str(result)": lambda result, secret: str(result),
    "print(result)": lambda result, secret: _printed(lambda: print(result)),
    "pprint(result)": lambda result, secret: pprint.pformat(result),
    "repr(secret)": lambda result, secret: repr(secret),
    "str(secret)": lambda result, secret: str(secret),
    "format(secret)": lambda result, secret: format(secret) + format(secret, ">40"),
    "f-string of the secret": lambda result, secret: f"{secret} {secret!r} {secret!s} {secret:>40}",
    "%-format of the secret": lambda result, secret: "%s %r" % (secret, secret),
    "logging of the result": lambda result, secret: _logged(result),
    "json.dumps(result)": lambda result, secret: json.dumps(result),
    "json.dumps(secret)": lambda result, secret: json.dumps(secret),
    "pickle of the secret": lambda result, secret: repr(pickle.dumps(secret)),
    "pickle of the result": lambda result, secret: repr(pickle.dumps(result)),
}


class Secrets(unittest.TestCase):
    """One test per case of the file's secrets: the answer's secret a Secret, in no form of printing, reveal() its one way out."""

    def check(self, case):
        _, _, result = called(case)
        secret = result[case["secret"]]
        self.assertIsInstance(secret, Secret)
        self.assertEqual(secret.reveal(), case["canary"])
        for form in VECTORS["secrets"]["forms"]["python"]:
            printer = PRINTERS[form["id"]]
            if "raises" in form:
                with self.assertRaises(TypeError, msg=form["id"]) as raised:
                    printer(result, secret)
                self.assertEqual(form["raises"], "TypeError")
                self.assertNotIn(case["canary"], str(raised.exception), f"{form['id']}: its refusal names the canary")
                continue
            text = printer(result, secret)
            self.assertNotIn(case["canary"], text, f"{form['id']} printed the canary")
            self.assertIn(REDACTED, text, f"{form['id']} printed no {REDACTED}: {text}")
        self.assertEqual({**result, case["secret"]: case["canary"]}, case["answer"]["body"], "every member but the secret as the answer gave it")


def _secret_test(case):
    def test(self):
        self.check(case)

    test.__doc__ = f"secrets: {case['name']}"
    return test


for _index, _case in enumerate(VECTORS["validation"]):
    setattr(Validation, f"test_{_index:03d}", _validation_test(_case))
for _index, _case in enumerate(VECTORS["requests"]):
    setattr(Requests, f"test_{_index:03d}", _request_test(_case))
for _index, _case in enumerate(VECTORS["secrets"]["cases"]):
    setattr(Secrets, f"test_{_index:03d}", _secret_test(_case))


# ------------------------------------------------------------------ the sealing, and a call's behaviour
#
# The groups that hold what the SDK adds to an operation, as the TypeScript suite reads them: each case run on a transport of the suite's
# that answers the masker's certificates with the file's document, counting its reads, and every other request with the case's next
# scripted answer; the SDK's waits recorded, never slept; each sealed envelope opened with the file's TEST ingress key, as the masker does.

SEALING = VECTORS["sealing"]
MINTED = "<minted>"
# The speaker's zone a client sends where its caller gives none, as the file marks it: the machine's at the call's instant.
MACHINE_ZONE = "<machine>"
UUID_V4 = re.compile("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


class Script:
    """A transport of the suite's: each request kept and answered with the next scripted answer, and the certificates' route with its own,
    `certificates` in their order, or the file's document; a scripted throw raised as a refused connection whose message is the script's."""

    def __init__(self, answers, certificates=()):
        self.answers = list(answers)
        self.certificates = list(certificates)
        self.sent = []
        self.certificate_reads = 0

    def __call__(self, request):
        if request.url == ORIGIN + "/v1/masker/certificates":
            self.certificate_reads += 1
            scripted = self.certificates.pop(0) if self.certificates else None
            if scripted is None:
                return answer(200, SEALING["certificates"])
        else:
            self.sent.append(request)
            if not self.answers:
                raise AssertionError(f"TEST: a request past the case's answers: {request.method} {request.url}")
            scripted = self.answers.pop(0)
        if "throws" in scripted:
            raise ConnectionRefusedError(errno.ECONNREFUSED, scripted["throws"])
        # A text written as it is, where the case gives one: a member written twice, which no JSON value holds.
        if "encrypted" in scripted:
            body = encrypted_for(request, scripted["encrypted"]["operationId"], scripted.get("text", scripted["body"]), scripted["encrypted"].get("proof"))
            return TransportAnswer(scripted["status"], dict(scripted["headers"]), body)
        if "text" in scripted:
            return TransportAnswer(scripted["status"], dict(scripted["headers"]), scripted["text"].encode("utf-8"))
        body = b"" if scripted["body"] is None else json.dumps(scripted["body"]).encode("utf-8")
        return TransportAnswer(scripted["status"], dict(scripted["headers"]), body)


def behaving_client(credential, answers, options=None, certificates=()):
    """The SDK on a scripted transport, at the file's instant, sealing under the file's anchor unless `unanchored`; its waits recorded."""
    options = options or {}
    script = Script(answers, certificates)
    waits = []
    anchored = {} if options.get("unanchored") else {"environment": SEALING["environment"], "anchor": SEALING["anchor"]}
    client = GenesysBrain(
        ORIGIN, credential=credential_of(credential), transport=script, now=lambda: NOW_MS, sleep=waits.append, random=lambda: options.get("random", 0),
        retries=options.get("retries", 3), **anchored,
    )
    return client, script, waits


def unpadded(plaintext):
    """The payload an envelope's plaintext holds, by docs/architecture/formats/client.md's words: its length in 4 bytes, the payload, zeros to the
    least power of two that holds it; any other plaintext an AssertionError."""
    length = int.from_bytes(plaintext[:4], "big")
    room = 1
    while room < length:
        room *= 2
    assert len(plaintext) == 4 + room, "the payload padded to its class"
    assert not any(plaintext[4 + length:]), "zeros past the payload"
    return plaintext[4:4 + length]


def opened(compact):
    """An envelope opened as the masker opens it, with the file's TEST ingress key: its protected header and its payload."""
    protected, encrypted_key, iv, ciphertext, tag = compact.split(".")
    assert encrypted_key == "", "the encrypted key is empty"
    header = json.loads(decode_base64url(protected))
    ingress = private_key_of(KEYS[SEALING["ingressKey"]])
    shared = ingress.exchange(ec.ECDH(), ec_public_key_of(header["epk"]))
    plaintext = AESGCM(concat_kdf(shared)).decrypt(decode_base64url(iv, 12), decode_base64url(ciphertext) + decode_base64url(tag, 16), protected.encode("ascii"))
    return header, json.loads(unpadded(plaintext))


def iat_of(request):
    """The instant a request signs at: its request proof's iat, or its envelope's."""
    proof = request.headers.get("gb-request-proof")
    if proof is not None:
        return decoded(proof.split(".")[1])["iat"]
    return decoded(request.body.decode("ascii").split(".")[0])["iat"]


def outcome_of(test, raised, outcome, what, cause=None, step=None):
    """The call's end as the file says it: none, or a refusal of its code, action, status and spending, and its step, `step` or step_of's."""
    if "ok" in outcome:
        test.assertIsNone(raised, f"{what}: {raised!r}")
        return
    test.assertIsInstance(raised, GenesysBrainError, f"{what}: {raised!r}")
    test.assertEqual({"code": raised.code, "action": raised.action, "status": raised.status, "exhausted": raised.exhausted}, outcome, what)
    test.assertEqual(raised.next_step, step_of(raised, cause) if step is None else step, f"{what}: its step")
    says_its_step(test, raised)


def says_its_step(test, raised):
    """A refusal's str, as whoever reads it reads it, a traceback's last line among them: its code, its detail or title, and its step where it
    has one."""
    said = f"{raised.code}: {raised.title if raised.detail is None else raised.detail}" + ("" if raised.next_step is None else f"; next step: {raised.next_step}")
    test.assertEqual((str(raised), traceback.format_exception_only(raised)[-1].rstrip("\n")), (said, f"genesysbrain.errors.GenesysBrainError: {said}"), "its str says its step")


def step_of(raised, cause=None):
    """A refusal's step: its cause's where the file names one; else its code's, by the problem table for a problem the core answered, by
    the clients' own table too for a refusal the client made, after an answer or before any request."""
    if cause is not None:
        return CLIENT_STEPS[cause]
    entry = PROBLEMS.get(raised.code) or (CLIENT_PROBLEMS.get(raised.code) if raised.problem is None else None)
    return None if entry is None else entry["nextStep"]


def no_canary(test, raised, canary):
    """Every printable form of a refusal: none holds the canary."""
    if canary is None:
        return
    for printed in (str(raised), repr(raised), str(raised.detail), json.dumps(raised.to_problem(), ensure_ascii=False), repr(raised.to_problem())):
        test.assertNotIn(canary, printed)


class Sealed(unittest.TestCase):
    """One test per case of the file's sealed requests: the certificates read first, then the envelope of the inputs, opened."""

    def check(self, case):
        client, script, _ = behaving_client(case["credential"], [case["answer"]])
        try:
            client.call(case["operationId"], **python_inputs(case["operationId"], case["input"]))
        except GenesysBrainError as raised:
            self.fail(f"sealed and sent, never refused before its request: {raised}")
        expected = case["expected"]
        self.assertEqual(script.certificate_reads, 1, "the certificates read once, before the envelope")
        self.assertEqual(len(script.sent), 1)
        request = script.sent[0]
        self.assertEqual((request.method, request.url), (expected["method"], ORIGIN + expected["target"]))
        self.assertEqual(sorted(request.headers), expected["headers"])
        self.assertEqual(request.headers["user-agent"], SELF, "its User-Agent, the SDK's name and release and nothing else")
        for name, value in expected["values"].items():
            self.assertEqual(request.headers[name], value, name)
        header, payload = opened(request.body.decode("ascii"))
        envelope = expected["envelope"]
        self.assertEqual({name: value for name, value in header.items() if name not in envelope["random"]}, envelope["protected"], "the envelope's protected header")
        self.assertIsNotNone(UUID_V4.fullmatch(header["mid"]), "the envelope's id, a UUIDv4")
        wanted = dict(envelope["payload"])
        if wanted.get("memoryId") == MINTED:
            self.assertIsNotNone(CLIENT_MEMORY_ID.fullmatch(payload["memoryId"]), "a memory id minted in a client's form")
            wanted["memoryId"] = payload["memoryId"]
        if wanted.get("zone") == MACHINE_ZONE:
            # The machine's offset at the instant as the C library's local time gives it, never through the SDK's own reading.
            wanted["zone"] = time.localtime(NOW_MS // 1000).tm_gmtoff // 60
        self.assertEqual(payload, wanted, "the payload, opened with the TEST ingress key")
        proof_head, empty, signature = request.headers["gb-envelope-proof"].split(".")
        self.assertEqual(empty, "", "a detached proof")
        self.assertEqual(decoded(proof_head), expected["proof"])
        self.assertTrue(verifies(public_of(KEYS[case["credential"]["key"]]), f"{proof_head}.{encode_base64url(request.body)}".encode("ascii"), signature))


class Behaviour(unittest.TestCase):
    """One test per case of the file's retries: the requests, the waits, the clock and the call's end, as the TypeScript SDK's."""

    def check(self, case):
        client, script, waits = behaving_client(case["credential"], case["answers"], case["options"], case.get("certificates", ()))
        raised, given = None, None
        try:
            given = client.call(case["operationId"], **python_inputs(case["operationId"], case["input"]))
        except GenesysBrainError as error:
            raised = error
        expected = case["expected"]
        outcome_of(self, raised, expected["outcome"], case["name"], expected.get("cause"), expected.get("nextStep"))
        no_canary(self, raised, expected.get("canary"))
        if "answer" in expected:
            self.assertEqual(given, expected["answer"], "the answer, handed back as it came")
        if "problem" in expected:
            self.assertEqual(raised.problem, expected["problem"], "what the refusal keeps of the problem")
        if "requestId" in expected:
            self.assertEqual(raised.request_id, expected["requestId"], "the request's id its step has its caller report it with")
        if "detail" in expected:
            self.assertEqual(raised.detail, expected["detail"], "the detail, as the other language says it")
        self.assertEqual(len(script.sent), expected["requests"], "the requests sent")
        self.assertEqual(waits, expected["waits"], "the waits asked for")
        self.assertEqual(client.clock_offset_ms, expected["clockOffsetMs"], "the clock's correction")
        if "certificateReads" in expected:
            self.assertEqual(script.certificate_reads, expected["certificateReads"], "the certificates' reads")
        if "iats" in expected:
            self.assertEqual([iat_of(request) for request in script.sent], expected["iats"], "the instant each request signs at")
        if expected.get("sameIdempotencyKey"):
            keys = {request.headers.get("idempotency-key") for request in script.sent}
            self.assertEqual(len(keys), 1, "one Idempotency-Key")
            self.assertNotIn(None, keys)
        if expected.get("sameMemoryId"):
            self.assertEqual(len({opened(request.body.decode("ascii"))[1]["memoryId"] for request in script.sent}), 1, "one memory id")


class Pages(unittest.TestCase):
    """@lesson -- red with a page read against its reply's envelope (genesysbrain/client.py, _paged): an encrypted list refused by
    paginate before any request; with one reply key for every page (call); with a page's cursor not sent as the next one's; or with a
    page's members beside its data told to no one (paginate's page). One test a case of the file's pages, as the TypeScript SDK walks
    them: each page its own request, reply key and cursor, each told whole, the items in order."""

    def check(self, case):
        client, script, _ = behaving_client(case["credential"], case["answers"])
        items, told, raised = [], [], None
        try:
            for item in client.paginate(case["operationId"], page=told.append, **python_inputs(case["operationId"], case["input"])):
                items.append(item)
        except GenesysBrainError as error:
            raised = error
        expected = case["expected"]
        outcome_of(self, raised, expected["outcome"], case["name"])
        if "requestId" in expected:
            self.assertEqual(raised.request_id, expected["requestId"], "the refused page's request's id")
        self.assertEqual([request.url for request in script.sent], [ORIGIN + target for target in expected["targets"]], "each page at the cursor the page before gave")
        self.assertEqual(len({json.loads(request.body)["replyKey"]["x"] for request in script.sent}), len(script.sent), "a reply key of its own for each page")
        self.assertEqual(items, expected["items"], "the items, in their order")
        self.assertEqual(told, expected["told"], "each page told whole, as its call answered it")


class Heads(unittest.TestCase):
    """@lesson -- red with an answer's head read as http.client reads it (genesysbrain/client.py, urllib_transport): a fold kept in its
    value, a bare LF read as a line's end and its Date correcting the clock, the fields past a space before a colon read as the body. One
    test a case of the file's heads, its bytes served on a socket to the SDK's own transport, retries 0, as the TypeScript SDK's fetch
    reads them: the call's end, its requests and its clock."""

    def check(self, case, tls=None):
        listener = socket.create_server(("127.0.0.1", 0))
        requests, stopped = [], []

        def serve():
            while True:
                connection, _ = listener.accept()
                if stopped:
                    connection.close()
                    return
                with connection if tls is None else tls.wrap_socket(connection, server_side=True) as served:
                    request = b""
                    while b"\r\n\r\n" not in request and (chunk := served.recv(65536)):
                        request += chunk
                    requests.append(request)
                    served.sendall(case["raw"].encode("latin-1"))

        def stop():
            # A connection of the suite's own ends the loop where it waits: a listener closed under an accept wakes none on Linux.
            stopped.append(True)
            socket.create_connection(listener.getsockname()).close()
            thread.join()
            listener.close()

        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        self.addCleanup(stop)
        client = GenesysBrain(ORIGIN, credential=credential_of(case["credential"]), connect=f"{'http' if tls is None else 'https'}://127.0.0.1:{listener.getsockname()[1]}", now=lambda: NOW_MS, retries=0,
                              sleep=lambda wait: None)
        raised = None
        try:
            client.call(case["operationId"], **python_inputs(case["operationId"], case["input"]))
        except GenesysBrainError as error:
            raised = error
        outcome_of(self, raised, case["expected"]["outcome"], case["name"])
        self.assertEqual([len(requests), client.clock_offset_ms], [case["expected"]["requests"], case["expected"]["clockOffsetMs"]], "the requests sent and the clock's correction")


class HeadsOverHttps(unittest.TestCase):
    def test_each_head_is_read_over_https_as_over_http(self):
        """@lesson -- red with one TLS context for the process's whole life, made as the SDK is imported (genesysbrain/client.py,
        _StrictHTTPSHandler), as urllib's handler makes it from Python 3.12 on: a certificate trusted since is not. The endpoint's own
        scheme: each case of the file's heads served over TLS, under a certificate of the suite's for 127.0.0.1 the process trusts for the
        run alone (SSL_CERT_FILE), to the same end as over http."""
        key = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(x509.oid.NameOID.COMMON_NAME, "TEST loopback")])
        now = datetime.datetime.now(datetime.timezone.utc)
        certificate = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number())
                       .not_valid_before(now - datetime.timedelta(minutes=5)).not_valid_after(now + datetime.timedelta(hours=1))
                       .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), critical=False)
                       .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True).sign(key, hashes.SHA256()))
        folder = tempfile.mkdtemp()
        self.addCleanup(lambda: shutil.rmtree(folder))
        chain = os.path.join(folder, "loopback.pem")
        with open(chain, "wb") as file:
            file.write(certificate.public_bytes(serialization.Encoding.PEM))
            file.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(chain)
        # From Python 3.12 the opener reads the certificates it trusts where it is made, at the import: one is made here.
        strict = genesysbrain.client
        with unittest.mock.patch.dict(os.environ, {"SSL_CERT_FILE": chain}), unittest.mock.patch.object(strict, "_OPENER", urllib.request.build_opener(
                urllib.request.ProxyHandler({}), strict._NoRedirect(), strict._StrictHTTPHandler(), strict._StrictHTTPSHandler())):
            for case in VECTORS["heads"]:
                with self.subTest(case=case["name"]):
                    Heads.check(self, case, tls)


def not_json():
    """Each kind of value the writer refuses, including a list whose iteration exhausts the caller's recursion limit.
    A fixed depth cannot force this error: how far the writer goes depends on the interpreter and its stack."""
    class OutOfFrames(list):
        def __iter__(self):
            raise RecursionError("TEST: no frame left while writing the list")

    cycle = []
    cycle.append(cycle)
    return [float("nan"), float("inf"), float("-inf"), {"TEST"}, b"TEST", object(), cycle, {("TEST",): 1}, OutOfFrames([0]),
            datetime.datetime.fromtimestamp(NOW_MS / 1000, datetime.timezone.utc), Secret("TEST-secret-value-0001"),
            {3: "TEST", "3": "TEST"}, {"TEST": [{True: 1, "true": 2}]}, {None: 1, "null": 2}, {1.5: 1, "1.5": 2}]


def put_in_mark(value, put):
    """An input of the file with `put` where it holds the mark of a value json cannot write; the input as it is where it holds none."""
    if isinstance(value, str) and value == VECTORS["notJsonMark"]:
        return put
    if isinstance(value, list):
        return [put_in_mark(item, put) for item in value]
    return {name: put_in_mark(member, put) for name, member in value.items()} if isinstance(value, dict) else value


class Refusals(unittest.TestCase):
    """One test per case of the file's refusals: the SDK's own, before any request, the certificates' read included. @lesson -- red with
    a value json does not write refused by input_off_schema's step, which reads a place off a schema, or as a body's or a payload's naming
    json's words and no member (genesysbrain/client.py, _as_json): each value of this language where the file marks one, the same refusal."""

    def check(self, case):
        if case.get("typescript"):
            self.skipTest("the TypeScript SDK's alone: a signal, or a walk's options of no object, which keywords have no form of")
        given = json.loads(case["text"]) if "text" in case else case["input"]
        marked = put_in_mark(given, None) != given
        options = case.get("options", {})
        for each in [put_in_mark(given, put) for put in not_json()] if marked else [given]:
            client, script, _ = behaving_client(case["credential"], [], {"unanchored": case.get("unanchored", False)})
            raised = None
            try:
                if case.get("certificates"):
                    client.certificates()
                elif case.get("paginate"):
                    next(client.paginate(case["operationId"], **python_inputs(case["operationId"], each), **options))
                else:
                    client.call(case["operationId"], **python_inputs(case["operationId"], each), **options)
            except GenesysBrainError as error:
                raised = error
            self.assertIsInstance(raised, GenesysBrainError, "the SDK's own refusal")
            self.assertEqual({"code": raised.code, "action": raised.action, "status": raised.status}, {**case["expected"], "status": None})
            if "detail" in case:
                self.assertEqual(raised.detail, case["detail"], "the detail, as the other language says it")
            self.assertEqual(raised.next_step, step_of(raised, case.get("cause")), "its cause's step, or its code's where that one holds")
            says_its_step(self, raised)
            self.assertEqual(len(script.sent) + script.certificate_reads, 0, "refused before any request")
            no_canary(self, raised, case.get("canary"))


def made_option(name, value):
    """A client's option of the file as this language makes it: a store or rereads given by their members an object of those attributes, each
    by its Python name, the rereads' lock their own; a function's mark a callable, a promise's a future that never settles."""
    marks = {VECTORS["functionMark"]: lambda: (lambda *args, **kwargs: None), VECTORS["promiseMark"]: concurrent.futures.Future}
    if name not in ("anchor_state", "rereads") or not isinstance(value, dict):
        return value
    members = {python_name(member): marks[given]() if isinstance(given, str) and given in marks else given for member, given in value.items()}
    return types.SimpleNamespace(**({"lock": threading.Lock()} if name == "rereads" else {}), **members)


class Clients(unittest.TestCase):
    """One test per case of the file's clients: the client made of its options, each by its Python keyword, a credential made of its
    members, or the SDK's own refusal before any request. @lesson -- red with a client made of a value of another form refused by the
    language's TypeError or ValueError, of no code and no step (genesysbrain/client.py, GenesysBrain and Credential)."""

    def check(self, case):
        if case.get("typescript"):
            self.skipTest("the TypeScript SDK's alone: a store of the certificates, which this SDK keeps none of")
        sent = []
        # Each option by its Python keyword: the TypeScript SDK's fetch is this one's transport, the file's own in place of the test's.
        options = {"transport": sent.append, **{"transport" if name == "fetch" else python_name(name): made_option(python_name(name), value)
                                               for name, value in case["options"].items() if name != "credential"}}
        raised = None
        try:
            given = case["options"].get("credential")
            if given is not None:
                key = load_client_key(KEYS[given["key"]]) if "key" in given else given["clientKey"]
                options["credential"] = Credential(given["kind"], given["bearer"], key, given.get("use"))
            GenesysBrain(**options)
        except GenesysBrainError as error:
            raised = error
        self.assertEqual(sent, [], "no request")
        expected = case["expected"]
        if "made" in expected:
            self.assertIsNone(raised, repr(raised))
            return
        self.assertIsInstance(raised, GenesysBrainError, "the SDK's own refusal")
        self.assertEqual((raised.code, raised.action, raised.status), (expected["code"], expected["action"], None))
        self.assertEqual(raised.next_step, CLIENT_STEPS[expected["cause"]], "its cause's step")
        if "detail" in expected:
            self.assertEqual(raised.detail, expected["detail"], "the detail, as the other language says it")
        says_its_step(self, raised)
        no_canary(self, raised, expected.get("canary"))


class CredentialsOfCalls(unittest.TestCase):
    def test_a_calls_credential_or_one_set_on_the_client_of_another_form_is_refused_before_any_request(self):
        """@lesson -- red with a credential of another form refused by the language's TypeError, of no code and no step (genesysbrain/client.py,
        _credential_for and the credential's setter): a call's own, and one set on the client, the SDK's own refusal before any request"""
        sent = []
        client = GenesysBrain(ORIGIN, credential=API_KEY, transport=sent.append, now=lambda: NOW_MS, sleep=lambda wait: None)
        for credential in ("TEST-credential", {"kind": "apiKey"}, 7):
            with self.assertRaises(GenesysBrainError, msg=repr(credential)) as raised:
                client.get_job(**JOB_INPUTS, credential=credential)
            self.assertEqual((raised.exception.code, raised.exception.next_step), ("invalid_request", CLIENT_STEPS["option_off_form"]), repr(credential))
            with self.assertRaises(GenesysBrainError, msg=repr(credential)) as raised:
                client.credential = credential
            self.assertEqual((raised.exception.code, raised.exception.next_step), ("invalid_request", CLIENT_STEPS["option_off_form"]), repr(credential))
            with self.assertRaises(GenesysBrainError, msg=repr(credential)) as raised:
                GenesysBrain(ORIGIN, credential=credential, transport=sent.append)
            self.assertEqual((raised.exception.code, raised.exception.next_step), ("invalid_request", CLIENT_STEPS["option_off_form"]), repr(credential))
        self.assertEqual(sent, [], "no request")


class RereadsOfAnotherForm(unittest.TestCase):
    def test_rereads_whose_lock_is_no_context_manager_by_its_type_are_refused_at_the_making(self):
        """@lesson -- red with rereads held by what the TypeScript SDK reads of them alone, never the lock this SDK holds them under
        (genesysbrain/client.py, _is_rereads): rereads of no lock, a number's, a lock of an __enter__ alone or an __exit__ alone, or of both on
        the object and not its type, which a with statement looks up, ended in the language's error at the first lookup; each refused at the
        making, before any request, option_off_form. The controls: a lock of the language's own, and the SDK's own rereads"""

        class Entering:
            def __enter__(self):
                return self

        class Exiting:
            def __exit__(self, *raised):
                return False

        sent = []
        for lock in (_UNSET_LOCK, 5, Entering(), Exiting(), types.SimpleNamespace(__enter__=lambda: None, __exit__=lambda *raised: False)):
            members = {"reading": None, "read_at": None, "document": None, **({} if lock is _UNSET_LOCK else {"lock": lock})}
            with self.assertRaises(GenesysBrainError, msg=repr(lock)) as raised:
                GenesysBrain(ORIGIN, transport=sent.append, rereads=types.SimpleNamespace(**members))
            self.assertEqual((raised.exception.code, raised.exception.next_step), ("invalid_request", CLIENT_STEPS["option_off_form"]), repr(lock))
        GenesysBrain(ORIGIN, transport=sent.append, rereads=types.SimpleNamespace(lock=threading.Lock(), reading=None, read_at=None, document=None))
        GenesysBrain(ORIGIN, transport=sent.append, rereads=SharedRereads())
        self.assertEqual(sent, [], "no request")


# Rereads given no lock at all, as the TypeScript SDK's are.
_UNSET_LOCK = object()


class Whole(unittest.TestCase):
    """The check after a document's run, the twin of tools/clients/documentWhole.test.ts: a run returns a document as done only when its
    pages admitted are the document whole -- every page given admitted once, in its order, under the memory id it was given, each under a
    job of its own."""

    IDS = ("0123456789abcdef0123456789ab0001", "0123456789abcdef0123456789ab0002", "0123456789abcdef0123456789ab0003")
    GIVEN = (DocumentPage("TEST one.", 1, IDS[0]), DocumentPage("TEST two.", 2, IDS[1]), DocumentPage("TEST three.", 3, IDS[2]))

    def admitted(self, number, memory_id=None):
        return PageIngested(number, memory_id or self.IDS[number - 1], f"TEST-page-key-000{number}-planned", "job_" + str(number) * 32, False, 1)

    def test_whole(self):
        self.assertIsNone(whole_problem(self.GIVEN, tuple(self.admitted(n) for n in (1, 2, 3))))
        self.assertIsNone(whole_problem([page.content for page in self.GIVEN], tuple(self.admitted(n) for n in (1, 2, 3))), "no memory id given: the numbers alone")

    def test_short(self):
        """@lesson -- red with a page named by its number (genesysbrain/client.py, whole_problem): each way a run comes back short said by
        the place of a page, as the TypeScript twin says it, never a value given"""
        for what, pages, said in (
            ("page two missing", (self.admitted(1), self.admitted(3)), "2 pages admitted of the 3 given"),
            ("page one twice in place of page two", (self.admitted(1), self.admitted(1), self.admitted(3)), "the page at place 1, from 0, admitted under another number"),
            ("pages two and three swapped", (self.admitted(1), self.admitted(3), self.admitted(2)), "the page at place 1, from 0, admitted under another number"),
            ("a page more", (self.admitted(1), self.admitted(2), self.admitted(3), self.admitted(3)), "4 pages admitted of the 3 given"),
            ("page three under another memory id", (self.admitted(1), self.admitted(2), self.admitted(3, "7fedcba9876543210fedcba987654321")),
             "the page at place 2, from 0, admitted under a memory id it was not given"),
            ("pages one and two under one job", (self.admitted(1), dataclasses.replace(self.admitted(2), job_id=self.admitted(1).job_id), self.admitted(3)),
             "the pages admitted at places 0 and 1, from 0, hold one job"),
        ):
            self.assertEqual(whole_problem(self.GIVEN, pages), said, what)


class Documents(unittest.TestCase):
    """One test per case of the file's documents: the pages sent, the stop as the SDK's refusal, the resumption, the refresh. @lesson --
    red with a refusal that sent back what its caller wrote (genesysbrain/client.py, resumption_problem; genesysbrain_client/document.py,
    _planned): a name in four scripts as a document's id, a page's number, the stop's document, page and pages admitted."""

    def check(self, case):
        client, script, waits = behaving_client(case["credential"], case["answers"])
        given = json.loads(case["text"]) if "text" in case else case["input"]
        raised, result = None, None
        try:
            # Every member the case gives, each as a keyword by its Python name, in the order the case writes them, one the document does not
            # take among them; a page the case gives with its number and ids is the twin's DocumentPage, as the TypeScript side's object is its.
            members = {python_name(name): value for name, value in given.items()}
            members["pages"] = [
                DocumentPage(page["content"], page.get("number"), page.get("memoryId"), page.get("idempotencyKey")) if isinstance(page, dict) else page
                for page in given["pages"]
            ]
            result = client.ingest_document(**members)
        except GenesysBrainError as error:
            raised = error
        expected = case["expected"]
        pages = [(request, opened(request.body.decode("ascii"))[1]) for request in script.sent]
        self.assertEqual([int(payload["provenance"]["pageNumber"]) for _, payload in pages], expected["sent"], "the pages sent, one a request")
        self.assertEqual([request.headers.get("gb-document-page") for request, _ in pages], expected["pagesNamed"], "each request names its page in its header")
        for number in set(expected["sent"]):
            of = [(request, payload) for request, payload in pages if int(payload["provenance"]["pageNumber"]) == number]
            self.assertEqual(len({payload["memoryId"] for _, payload in of}), 1, f"page {number}: one memory id")
            self.assertEqual(len({request.headers["idempotency-key"] for request, _ in of}), 1, f"page {number}: one key")
        for sent in expected.get("pagesSent", []):
            request, payload = next((r, p) for r, p in pages if int(p["provenance"]["pageNumber"]) == sent["page"])
            self.assertEqual((payload["memoryId"], request.headers["idempotency-key"]), (sent["memoryId"], sent["idempotencyKey"]), f"page {sent['page']}: the stop's")
        # Every request declares what the case says, its speaker and its source, and none where it says none.
        declared = expected.get("declared", {"speaker": None, "source": None})
        for _, payload in pages:
            self.assertEqual([payload.get("speaker"), payload.get("source")], [declared["speaker"], declared["source"]], "each request declares the document's writing")
        self.assertEqual(script.certificate_reads, expected["certificateReads"], "the certificates' reads")
        self.assertEqual(waits, expected["waits"], "the waits asked for")
        self.assertEqual(client.clock_offset_ms, expected["clockOffsetMs"], "the clock's correction")
        outcome = expected["outcome"]
        if "pages" in outcome:
            self.assertIsNone(raised, repr(raised))
            self.assertEqual([{"number": page.number, "jobId": page.job_id} for page in result.pages], outcome["pages"])
            return
        wanted = {name: value for name, value in outcome.items() if name not in ("document", "detail", "canary", "cause", "requestId")}
        # A refusal says its cause's step where the file names one, its code's where that one holds, the core's or the client's own.
        outcome_of(self, raised, wanted, case["name"], outcome.get("cause"))
        if "requestId" in outcome:
            self.assertEqual(raised.request_id, outcome["requestId"], "the request's id its answer named")
        if "detail" in outcome:
            self.assertEqual(raised.detail, outcome["detail"], "the detail, as the other language says it")
        if re.search(r"\bfrom its stop\b", str(raised.next_step)):
            self.assertIsNotNone(raised.document, "a step resuming from the stop, said beside one")
        no_canary(self, raised, outcome.get("canary"))
        stopped = raised.document
        summary = None if stopped is None else {
            "sourceDoc": stopped["sourceDoc"], "page": stopped["page"], "admitted": [p["number"] for p in stopped["ingested"]], "speaker": stopped.get("speaker"),
            "source": stopped.get("source"),
        }
        self.assertEqual(summary, outcome["document"], "where the document stopped, and what its pages declared")
        if stopped is not None:
            self.assertEqual(raised.to_problem()["document"], stopped, "the stop in the problem a program reads")
            json.dumps(raised.to_problem())


class StopOfAnyMapping(unittest.TestCase):
    def test_a_stop_of_any_mapping_holds_its_keys_to_their_form(self):
        """a stop given back as a mapping that is no dict, a read-only view of one: its keys held to their form as a dict's are, a quoted one
        refused by its name before any request, the certificates' read among them"""
        case = next(c for c in VECTORS["documents"] if c["name"].startswith("a resumption whose stop names the stopped page's key in the quotes"))
        client, script, _ = behaving_client(case["credential"], case["answers"])
        given = case["input"]
        pages = [DocumentPage(p["content"], p.get("number"), p.get("memoryId"), p.get("idempotencyKey")) if isinstance(p, dict) else p for p in given["pages"]]
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=given["projectId"], space_id=given["spaceId"], pages=pages, source_doc=given.get("sourceDoc"), resume=types.MappingProxyType(given["resume"]))
        self.assertEqual((raised.exception.code, len(script.sent), script.certificate_reads), ("malformed_idempotency_key", 0, 0))

    def test_a_page_given_as_a_mapping_is_refused_before_any_request(self):
        """@lesson -- red with a page given as a mapping, the TypeScript SDK's form of a page, refused only after the certificates' read as
        the flow's (genesysbrain_client/document.py, held_pages): refused with the document's members, before any request"""
        case = VECTORS["documents"][0]
        given = case["input"]
        for page in ({"content": "TEST page two."}, {"content": "TEST page two.", "number": 2}, types.MappingProxyType({"content": "TEST page two."})):
            client, script, _ = behaving_client(case["credential"], [])
            with self.assertRaises(GenesysBrainError, msg=repr(page)) as raised:
                client.ingest_document(project_id=given["projectId"], space_id=given["spaceId"], source_doc=given["sourceDoc"], pages=["TEST page one.", page])
            self.assertEqual((raised.exception.code, raised.exception.next_step, len(script.sent), script.certificate_reads),
                             ("invalid_request", CLIENT_STEPS["document_off_form"], 0, 0), repr(page))
            self.assertEqual(raised.exception.detail, "ingest_document's page at place 1, from 0, is no text nor a DocumentPage", repr(page))

    def test_a_member_named_by_no_text_is_named_where_json_parse_lists_the_name_json_writes(self):
        """@lesson -- red with a mapping's name that is no text placed as given (genesysbrain_client/formats.py, member_order): a stop given
        back with a member named by an integer, which json writes as an array index and JSON.parse lists first, as the TypeScript SDK names
        it, named after the stop's own; a truth value, None, a float and an integer past the greatest index are no index, named as given"""
        case = next(c for c in VECTORS["documents"] if c["name"].startswith("a stop read from a JSON text holding a member named by an array index"))
        given = json.loads(case["text"])
        stop = {member: value for member, value in given["resume"].items() if member != "7"}
        self.assertEqual(len(stop), 8)

        class Counted(int):
            def __str__(self):
                return "TEST"

            __repr__ = __str__

        class Named(str):
            def __getitem__(self, at):
                return "TEST"

        self.assertEqual(json.dumps({Counted(3): 1, Named("5"): 2}), '{"3": 1, "5": 2}', "the control: json writes each as its value, never as it prints")
        for name, place in ((0, 0), (7, 0), (4294967294, 0), (Counted(3), 0), (Named("5"), 0), (True, 8), (None, 8), (1.5, 8), (7.0, 8), (-1, 8), (4294967295, 8)):
            client, script, _ = behaving_client(case["credential"], [])
            with self.assertRaises(GenesysBrainError, msg=repr(name)) as raised:
                client.ingest_document(project_id=given["projectId"], space_id=given["spaceId"], pages=given["pages"], source_doc=given["sourceDoc"], resume={**stop, name: 1})
            self.assertEqual((raised.exception.detail, len(script.sent)), (f"ingestDocument's stop: its member at place {place}, from 0, is none a stop takes", 0), repr(name))


class DocumentIdsRefused(unittest.TestCase):
    def test_a_document_id_of_another_form_is_refused_under_the_call_made(self):
        """a document's project or Space of another form, the file's cases: refused under ingestDocument, the call the person made, with the
        input it names, before any request"""
        cases = [c for c in VECTORS["documents"] if c["name"].startswith(("a document's project's id", "a document's Space's id"))]
        self.assertEqual(len(cases), 16)
        for case in cases:
            client, script, _ = behaving_client(case["credential"], case["answers"])
            given = case["input"]
            with self.assertRaises(GenesysBrainError) as raised:
                client.ingest_document(project_id=given["projectId"], space_id=given["spaceId"], pages=given["pages"])
            named = "project_id" if case["name"].startswith("a document's project") else "space_id"
            detail = raised.exception.detail
            written = given["projectId"] if named == "project_id" else given["spaceId"]
            self.assertEqual((detail.split(": ")[0], len(script.sent)), (f"ingestDocument's {named}", 0), case["name"])
            self.assertRegex(detail, r": a string that matches \^(?:prj|space)_\[a-f0-9\]\{24\}\$$", case["name"])
            self.assertNotIn(written, detail, case["name"])


class AnchorStates(unittest.TestCase):
    """One test per case of the file's anchor states: what a store holds merged with a client's own, as the TypeScript SDK merges them; a
    snapshot no state writes refused."""

    def check(self, case):
        if case["merged"] is None:
            with self.assertRaises(ValueError):
                merged_anchor_state(*case["snapshots"])
        else:
            self.assertEqual(merged_anchor_state(*case["snapshots"]), case["merged"])


for _group, _cls in (("sealed", Sealed), ("retries", Behaviour), ("heads", Heads), ("pages", Pages), ("refusals", Refusals), ("clients", Clients), ("documents", Documents),
                     ("anchorStates", AnchorStates)):
    for _index, _case in enumerate(VECTORS[_group]):
        setattr(_cls, f"test_{_index:03d}", _request_test(_case))
        getattr(_cls, f"test_{_index:03d}").__doc__ = f"{_group}: {_case['name']}"
# The loop's names go with it: a TestCase left under a second name is loaded, and run, twice.
del _group, _cls


class ValidatorLevels(unittest.TestCase):
    def test_each_kind_of_level_is_read_to_validate_depth_and_refused_one_past(self):
        """the levels this validator reads, the generator's measure of the table (tools/clients/generate.ts, readingDepth): each kind,
        VALIDATE_DEPTH of them read whole and one more refused, TooDeep, so that no schema of the table, within them, is past this one"""
        from genesysbrain.validate import VALIDATE_DEPTH, TooDeep
        for kind in ("a member", "a member past the declared ones", "an item", "a tuple's place", "a member's name, then branches", "a branch of allOf",
                     "a branch of anyOf", "a branch of oneOf", "a $ref"):
            for levels in (VALIDATE_DEPTH, VALIDATE_DEPTH + 1):
                schemas, schema, instance = {"L0": {}}, {}, 1
                for level in range(1, levels + 1):
                    if kind == "a member":
                        schema, instance = {"properties": {"a": schema}}, {"a": instance}
                    elif kind == "a member past the declared ones":
                        schema, instance = {"additionalProperties": schema}, {"a": instance}
                    elif kind == "an item":
                        schema, instance = {"items": schema}, [instance]
                    elif kind == "a tuple's place":
                        schema, instance = {"prefixItems": [schema]}, [instance]
                    elif kind == "a member's name, then branches":
                        schema = {"propertyNames": schema} if level == levels else {"allOf": [schema]}
                    elif kind == "a $ref":
                        schemas[f"L{level}"] = {"$ref": f"#/components/schemas/L{level - 1}"}
                    else:
                        schema = {kind.split()[-1]: [schema]}
                instance = {"a": 1} if kind == "a member's name, then branches" else instance
                schema = {"$ref": f"#/components/schemas/L{levels - 1}"} if kind == "a $ref" else schema
                resolve = resolver_of({"components": {"schemas": schemas}})
                if levels > VALIDATE_DEPTH:
                    self.assertRaises(TooDeep, validate, instance, schema, resolve)
                else:
                    self.assertIsInstance(validate(instance, schema, resolve), list, kind)


class MemberOrders(unittest.TestCase):
    def test_a_mappings_members_in_the_order_json_parse_lists_an_objects(self):
        """@lesson -- red with a mapping's members placed in the order its dict holds them (genesysbrain/validate.py, client.py): the file's
        cases, an object's members in the order JSON.parse lists them, an array index's name first, ascending, then the others as written"""
        cases = VECTORS["memberOrders"]
        self.assertGreaterEqual(len(cases), 5)
        for case in cases:
            self.assertEqual(member_order(json.loads(case["text"])), case["order"], case["name"])

    def test_a_mappings_names_that_are_no_texts_in_the_order_json_parse_lists_the_names_json_writes(self):
        """@lesson -- red with a mapping's name that is no text placed as given (genesysbrain_client/formats.py, member_order): an integer's,
        which json writes as an array index, placed apart from where JSON.parse lists it. The file's Python mappings, each the JSON text
        json writes for it, their names in the order JSON.parse lists that text's, each name read back as json writes it"""
        cases = [case for case in VECTORS["memberOrders"] if "python" in case]
        self.assertGreaterEqual(len(cases), 3)
        for case in cases:
            mapping = ast.literal_eval(case["python"])
            self.assertEqual(json.dumps(mapping, separators=(",", ":")), case["text"], f"{case['name']}: the text json writes for it")
            self.assertEqual([next(iter(json.loads(json.dumps({name: 0})))) for name in member_order(mapping)], case["order"], case["name"])


class FileCases(unittest.TestCase):
    def test_every_case_ran(self):
        """one test per case of each group of the file, as many as the TypeScript suite reads, and no group empty"""
        groups = (
            (Validation, VECTORS["validation"]), (Requests, VECTORS["requests"]), (Secrets, VECTORS["secrets"]["cases"]), (Sealed, VECTORS["sealed"]),
            (Behaviour, VECTORS["retries"]), (Heads, VECTORS["heads"]), (Pages, VECTORS["pages"]), (Refusals, VECTORS["refusals"]), (Clients, VECTORS["clients"]),
            (Documents, VECTORS["documents"]), (AnchorStates, VECTORS["anchorStates"]),
        )
        for cls, cases in groups:
            self.assertTrue(cases, f"{cls.__name__}: the group is not empty")
            self.assertEqual(len([name for name in dir(cls) if name.startswith("test_")]), len(cases), cls.__name__)
            self.assertEqual(len({case["name"] for case in cases}), len(cases), f"{cls.__name__}: a case named twice")

    def test_the_deepest_a_client_reads_is_the_files(self):
        self.assertEqual(VECTORS["answerMostDepth"], ANSWER_MOST_DEPTH)

    def test_six_refusals_mark_a_value_json_cannot_write(self):
        """the refusals mark a value json cannot write in six cases, each run with every value of this language"""
        marked = [case for case in VECTORS["refusals"] if json.dumps(VECTORS["notJsonMark"]) in json.dumps(case["input"])]
        self.assertEqual((len(marked), {case.get("cause") for case in marked}), (6, {"input_not_json"}))

    def test_a_mark_is_padded_as_the_files_marks(self):
        """a search's mark sealed beside the zeros the TypeScript SDK writes: its JSON and theirs CLEAR_WIDTH bytes, whatever its names"""
        self.assertEqual(VECTORS["clearWidth"], CLEAR_WIDTH)
        for case in VECTORS["marks"]:
            payload = genesysbrain.client._padded({"operationId": "search"}, {"question": "q", "clear": case["clear"]})
            self.assertEqual(len(payload["pad"]), case["pad"], case["clear"])
            self.assertEqual(len(genesysbrain.client._json_text(case["clear"]).encode("utf-8")) + len(payload["pad"]), CLEAR_WIDTH)
        for name in ["\u00e9" * 64 + "e", "Orsolya\u0007Thrennick", "Orsolya \ud800"]:
            with self.assertRaises(genesysbrain.GenesysBrainError, msg=repr(name)) as refused:
                genesysbrain.client._padded({"operationId": "search"}, {"question": "q", "clear": [name]})
            self.assertEqual(refused.exception.code, "clear_refused", "by the code the core refuses a mark with")
            self.assertEqual(refused.exception.next_step, CLIENT_STEPS["mark_past_width"], "the mark's own step, never an issue it carries none of")

    def test_a_search_sends_its_mark_padded(self):
        """a search's mark sent as the client seals it: opened as the masker opens it, its names and the zeros to CLEAR_WIDTH; two marks of
        other names and counts, envelopes of one length"""
        sealed = VECTORS["sealed"][0]
        lengths = set()
        for clear in (["Qxv"], ["Orsolya Thrennick", "TEST depot Ltd"]):
            refused = {"status": 400, "headers": {"content-type": "application/problem+json"},
                       "body": {"type": "about:blank", "title": "TEST", "status": 400, "code": "invalid_request", "action": "fix_request", "retryable": False}}
            client, script, _ = behaving_client(sealed["credential"], [refused])
            with self.assertRaises(genesysbrain.GenesysBrainError):
                client.call("search", project_id=sealed["input"]["projectId"], question="Did Orsolya Thrennick sign the lease?", spaces=[sealed["input"]["spaceId"]],
                            want="answer", consent={"mode": "clear"}, clear=clear)
            self.assertEqual(len(script.sent), 1, "sealed and sent")
            _, payload = opened(script.sent[0].body.decode("ascii"))
            self.assertEqual(payload["clear"], clear)
            self.assertEqual(len(genesysbrain.client._json_text(clear).encode("utf-8")) + len(payload["pad"]), CLEAR_WIDTH, "its pad to the width")
            lengths.add(len(script.sent[0].body))
        self.assertEqual(len(lengths), 1, "one length")
        for clear in ([f"N{i}" for i in range(9)], ["Qxv", "Qxv"], [""]):
            client, script, _ = behaving_client(sealed["credential"], [])
            with self.assertRaises(genesysbrain.GenesysBrainError, msg=repr(clear)) as refused:
                client.call("search", project_id=sealed["input"]["projectId"], question="Did Orsolya Thrennick sign the lease?", spaces=[sealed["input"]["spaceId"]],
                            want="answer", consent={"mode": "clear"}, clear=clear)
            self.assertEqual((refused.exception.code, refused.exception.next_step, len(script.sent)), ("clear_refused", CLIENT_STEPS["input_off_schema"], 0),
                             "off the schema, by the code the core refuses a mark with and its cause's step, nothing sent")

    def test_the_forms_of_printing_are_this_suites(self):
        """the forms the file names for Python are the forms this suite prints, those that raise among them"""
        self.assertEqual(sorted(form["id"] for form in VECTORS["secrets"]["forms"]["python"]), sorted(PRINTERS))

    def test_connect(self):
        """a loopback origin alone, by the rule both SDKs read"""
        self.assertTrue(VECTORS["connect"]["accepted"] and VECTORS["connect"]["refused"])
        for connect in VECTORS["connect"]["accepted"]:
            self.assertIsNone(connect_problem(connect), connect)
        for case in VECTORS["connect"]["refused"]:
            self.assertIsNotNone(connect_problem(case["connect"]), case["name"])
            with self.assertRaises(GenesysBrainError, msg=case["name"]) as raised:
                GenesysBrain(ORIGIN, connect=case["connect"])
            self.assertEqual((raised.exception.code, raised.exception.detail, raised.exception.next_step),
                             ("invalid_request", connect_problem(case["connect"]), CLIENT_STEPS["option_off_form"]), case["name"])


# ------------------------------------------------------------------ the SDK's own

SESSION = Credential("session", "gbs_" + "TEST" * 10 + "TES", load_client_key(KEYS["client"]))
ADMIN = Credential("session", "gbs_" + "TEST" * 10 + "TES", load_client_key(KEYS["client"]), "admin")
API_KEY = Credential("apiKey", "gbk_" + "TEST" * 10 + "TES", load_client_key(KEYS["client"]))
JOB_ID = "job_" + "0123456789abcdef" * 2
# A project's id and a Space's in the forms the server mints, as the vectors' (packages/seal/src/testing/ids.ts: "demo" and "s1").
PROJECT_ID = "prj_64656d6f0000000000000000"
END_USER = "eu_" + "4e" * 12  # an end user of the key's app, of the form the server mints her id in
SPACE_ID = "space_733100000000000000000000"
JOB_INPUTS = {"project_id": PROJECT_ID, "job_id": JOB_ID}
QUEUED = {"jobId": JOB_ID, "state": "queued"}
PROJECT = {
    "projectId": "prj_" + "0" * 24, "name": "TEST", "role": "owner", "status": "active", "ownerId": "person", "administrators": ["person"],
    "recordExtraction": True, "masking": {"version": 0, "off": []}, "createdAt": "2027-01-15T08:00:00.000Z",
}

# The client's own names: every other public name of the class is an operation's.
CLIENT_OWN = {"call", "paginate", "ingest_document", "ingress_key", "refresh_certificates", "certificates", "now", "credential", "clock_offset_ms"}


class KeywordsByPlace(unittest.TestCase):
    def test_a_keyword_no_method_or_constructor_takes_is_refused_by_its_place(self):
        """@lesson -- red with a keyword a method or a constructor of the client does not take refused by Python's TypeError, which writes it
        back as given (genesysbrain/client.py, _by_place): in four scripts, each refused by its place, its step to call it with its own"""
        recorder = Recorder(answer(200, QUEUED))
        client, _ = client_of(recorder, API_KEY)
        key = load_client_key(KEYS["client"])
        for name in ("velmorande", "тевашорн", "泽瓦洛岚", "زيفالورن"):
            for called, place, call in (
                ("certificates", 1, lambda: client.certificates(answered=None, **{name: 1})), ("ingress_key", 0, lambda: client.ingress_key(**{name: 1})),
                ("refresh_certificates", 0, lambda: client.refresh_certificates(**{name: 1})), ("now", 0, lambda: client.now(**{name: 1})),
                ("GenesysBrain", 1, lambda: GenesysBrain(ORIGIN, retries=0, **{name: 1})), ("Credential", 0, lambda: Credential("apiKey", API_KEY.bearer, key, **{name: 1})),
                ("TransportRequest", 0, lambda: TransportRequest("GET", ORIGIN + "/", {}, **{name: 1})), ("TransportAnswer", 0, lambda: TransportAnswer(200, {}, b"", **{name: 1})),
                ("Secret", 1, lambda: Secret(value="TEST" * 10, **{name: 1})), ("DocumentPage", 1, lambda: DocumentPage("TEST page.", number=1, **{name: 1})),
                ("DocumentVersion", 2, lambda: DocumentVersion(id="0" * 32, pages="1", **{name: 1})), ("SharedRereads", 0, lambda: SharedRereads(**{name: 1})),
            ):
                with self.assertRaises(GenesysBrainError, msg=f"{called}, {name}") as raised:
                    call()
                self.assertEqual((raised.exception.code, raised.exception.detail, raised.exception.next_step),
                                 ("invalid_request", f"{called}'s keyword at place {place}, from 0, is none it takes", CLIENT_STEPS["keyword_unknown"]), f"{called}, {name}")
                no_canary(self, raised.exception, name)
        # A keyword named by an array index after one it takes: placed first, as JSON.parse lists an object's members.
        with self.assertRaises(GenesysBrainError) as raised:
            client.certificates(answered=None, **{"7": 1})
        self.assertEqual(raised.exception.detail, "certificates's keyword at place 0, from 0, is none it takes")
        self.assertEqual(recorder.sent, [], "nothing sent")
        # The controls: each takes its own keywords, and its help says them as they were written.
        self.assertEqual(client.now(), NOW_MS)
        self.assertEqual((GenesysBrain(ORIGIN, retries=0).endpoint, Credential(kind="apiKey", bearer=API_KEY.bearer, client_key=key).kind), (ORIGIN, "apiKey"))
        self.assertEqual((TransportAnswer(status=200, headers={}, body=b"").status, TransportRequest(method="GET", url=ORIGIN, headers={}).method), (200, "GET"))
        page = DocumentPage(content="TEST page.", number=2, memory_id="0123456789abcdef0123456789ab0002", idempotency_key="00000000-0000-4000-8000-000000000002")
        self.assertEqual((Secret(value="TEST" * 10).reveal(), dataclasses.replace(page, number=3).number, DocumentVersion(id="0" * 32, pages="1-3").pages), ("TEST" * 10, 3, "1-3"))
        self.assertIsNone(SharedRereads().document)
        self.assertEqual(str(inspect.signature(GenesysBrain.certificates)), "(self, *, answered=None)")
        self.assertEqual(list(inspect.signature(Credential).parameters), ["kind", "bearer", "client_key", "use"])
        self.assertEqual(list(inspect.signature(DocumentPage).parameters), ["content", "number", "memory_id", "idempotency_key"])

    def test_every_class_a_caller_makes_for_the_client_refuses_a_keyword_by_its_place(self):
        """@lesson -- red with a class the two packages export, which a caller makes and hands the client, refusing a keyword it does not take
        by Python's TypeError, which writes it back as given (genesysbrain/client.py, the values held by place): each refused by its place, its
        step to call it with its own, but those the SDK, the client or a module's function makes, each named with why"""
        made_elsewhere = {
            "GenesysBrainError": "the SDK's refusal, which a caller catches",
            "AnchorRefused": "the anchor's refusal", "ReplyRefused": "a reply's refusal", "RenderingRefused": "a rendering's refusal",
            "PageUnsendable": "a document's refusal", "DocumentStopped": "a document's stop", "PageRefused": "a page's stop", "PageAttemptsSpent": "a page's stop",
            "ClientKey": "made by generate_client_key, load_client_key and load_client_key_pkcs8, module functions",
            "ReplyKey": "minted by the client for each call", "IngressKey": "taken by the client from the certificates its anchor verified",
            "VerifiedKey": "the anchor's verifier's answer", "MemoryAnchorState": "the client's own state of its anchor, its store the caller's",
            "ReplyKeyDirectory": "the client's own keys of its renderings", "RotationRequest": "made by rotation_proofs, a module function",
            "DocumentRequest": "made by a document's flow for its send", "DocumentAnswer": "a send's answer to ingest_document, a module function",
            "AccountClient": "made by the client, its account",
            "DocumentIngested": "a document's result", "PageIngested": "a page's result", "PageProblem": "a page a document's refusal names",
        }
        exported = {name: getattr(package, name) for package in (genesysbrain, genesysbrain_client) for name in package.__all__ if inspect.isclass(getattr(package, name))}
        self.assertEqual(sorted(set(made_elsewhere) - set(exported)), [], "each one made elsewhere a class the packages export")
        held = sorted(set(exported) - set(made_elsewhere))
        self.assertGreaterEqual(len(held), 8)
        for called in held:
            for name in ("velmorande", "тевашорн", "泽瓦洛岚", "زيفالورن"):
                with self.assertRaises(GenesysBrainError, msg=f"{called}, {name}") as raised:
                    exported[called](**{name: 1})
                self.assertEqual((raised.exception.detail, raised.exception.next_step),
                                 (f"{called}'s keyword at place 0, from 0, is none it takes", CLIENT_STEPS["keyword_unknown"]), f"{called}, {name}")
                no_canary(self, raised.exception, name)


class Table(unittest.TestCase):
    def test_the_methods_are_the_tables_operations(self):
        """a method an operation, in Python's spelling, each calling its own, none written by hand"""
        self.assertEqual(OPERATION_METHODS, {python_name(operation_id): operation_id for operation_id in OPERATIONS})
        public = {name for name in dir(GenesysBrain) if not name.startswith("_")}
        self.assertEqual(public - CLIENT_OWN, set(OPERATION_METHODS))
        client = GenesysBrain(ORIGIN)
        client.call = lambda operation_id, **inputs: (operation_id, inputs)
        for name, operation_id in OPERATION_METHODS.items():
            self.assertEqual(getattr(client, name)(x=1), (operation_id, {"credential": genesysbrain.client._UNSET, "answered": None, "x": 1}), name)
            self.assertIn(operation_id, getattr(GenesysBrain, name).__doc__)
        self.assertEqual(python_name("getMaskerCertificates"), "get_masker_certificates")

    def test_each_method_says_its_next_step(self):
        """@lesson -- red with a method whose help said its summary alone: help() of each says its operation's next step, the table's"""
        for name, operation_id in OPERATION_METHODS.items():
            step = OPERATIONS[operation_id]["nextStep"]
            self.assertTrue(isinstance(step, str) and step, operation_id)
            self.assertTrue(getattr(GenesysBrain, name).__doc__.endswith(f"\n\nNext step: {step}"), operation_id)

    def test_no_input_takes_a_calls_own_keyword(self):
        """credential and answered are the call's own, and page a walk's: no input of the table is named either, nor a paged one page"""
        for operation in OPERATIONS.values():
            for entry in operation["inputs"]:
                own = ("credential", "answered", "page") if genesysbrain.client._paged(operation) else ("credential", "answered")
                self.assertNotIn(entry["python"], own, operation["operationId"])

    def test_inputs_by_their_python_names(self):
        """an input the operation does not take, its declared spelling among them, or one missing, or a path off its grammar, or a key
        that is a JWK alone: refused before any request"""
        recorder = Recorder(answer(200, QUEUED))
        client, _ = client_of(recorder, API_KEY)
        # One it does not take named by its place among those given, never as written.
        for inputs, why in (
            ({**JOB_INPUTS, "x": 1}, "the input at place 2, from 0, is none getJob takes"), ({"projectId": PROJECT_ID, "job_id": JOB_ID}, "the input at place 0, from 0, is none getJob takes"),
            ({"project_id": PROJECT_ID}, "requires job_id"), ({"project_id": PROJECT_ID, "job_id": "job_ABC"}, "job_id"), ({"project_id": PROJECT_ID, "job_id": JOB_ID + "\n"}, "job_id"),
        ):
            with self.assertRaises(GenesysBrainError, msg=why) as raised:
                client.get_job(**inputs)
            self.assertEqual((raised.exception.code, raised.exception.action, raised.exception.status), ("invalid_request", "fix_request", None))
            self.assertIn(why, raised.exception.detail)
            self.assertNotIn("projectId", raised.exception.detail)
        with self.assertRaises(GenesysBrainError) as raised:
            client.rotate_client_key(credential=SESSION, new_client_key=public_of(KEYS["next"]))
        self.assertEqual(raised.exception.code, "invalid_request")
        self.assertEqual(recorder.sent, [], "nothing sent")
        self.assertEqual(client.get_job(**JOB_INPUTS), QUEUED, "the control")

    def test_a_search_naming_no_space_is_refused_before_any_request(self):
        """a sealed search whose payload names no Space is refused by the client as an input missing is, never an IndexError: the
        envelope binds the first Space it names"""
        recorder = Recorder(answer(200, QUEUED))
        client, _ = client_of(recorder, API_KEY)
        with self.assertRaises(GenesysBrainError) as raised:
            client.call("search", project_id=PROJECT_ID, spaces=[], question="What did I sign?")
        self.assertEqual((raised.exception.code, raised.exception.action, raised.exception.status), ("invalid_request", "fix_request", None))
        self.assertIn("1 to 50 Spaces", raised.exception.detail)
        self.assertEqual(recorder.sent, [], "nothing sent")

    def test_a_conversations_envelope_is_sealed_with_its_members_as_the_typescript_sdk_seals_it(self):
        """@lesson -- red with a turn or a history refused as a sealed read naming no Space, or sealed without its conversation's members
        (client.py, _conversation_of): sendMessage sealed with its conversation and its Space, the path's, its own id minted for the call
        and what it wants, the fact its asker publishes where given; readHistory with its conversation, its Space and its page's size and
        cursor where given; an input off its form refused by its own name, never the header's member, nothing sent, the certificates' read
        among it; a search naming no Space refused as a read, the control"""
        sent = []

        def transport(request):
            if request.url == ORIGIN + "/v1/masker/certificates":
                return answer(200, SEALING["certificates"])
            sent.append(request)
            return problem(404, "conversation_not_found", "fix_request")

        client = GenesysBrain(
            ORIGIN, credential=API_KEY, transport=transport, now=lambda: NOW_MS, sleep=lambda wait: None, random=lambda: 0,
            environment=SEALING["environment"], anchor=SEALING["anchor"],
        )
        conversation = "conv_" + "0" * 24
        fact = "8" + "e" * 31
        cases = (
            ("sendMessage", {"text": "TEST", "want": "answer", "publish": fact}, {"conv": conversation, "csp": SPACE_ID, "want": "answer", "pub": fact}),
            ("readHistory", {"limit": 2, "cursor": "4", "consent": {"mode": "clear"}}, {"conv": conversation, "csp": SPACE_ID, "lim": 2, "cur": "4"}),
            ("readHistory", {}, {"conv": conversation, "csp": SPACE_ID}),
        )
        for operation_id, inputs, members in cases:
            with self.assertRaises(GenesysBrainError, msg=operation_id) as raised:
                client.call(operation_id, project_id=PROJECT_ID, space_id=SPACE_ID, conversation_id=conversation, **inputs)
            self.assertEqual(raised.exception.code, "conversation_not_found", operation_id)
            header = decoded(sent[-1].body.decode("ascii").split(".")[0])
            held = {member: header[member] for member in ("conv", "csp", "msg", "want", "pub", "lim", "cur") if member in header}
            self.assertEqual({**held, **({} if "msg" not in held else {"msg": None})}, {**members, **({} if "msg" not in held else {"msg": None})}, operation_id)
            self.assertEqual((header["op"], header["sp"]), ({"sendMessage": "chat", "readHistory": "history"}[operation_id], [SPACE_ID]), operation_id)
            if operation_id == "sendMessage":
                self.assertRegex(held["msg"], r"^[0-7][0-9a-f]{31}$", "the turn's own id, minted for the call")
        count = len(sent)
        for operation_id, inputs, name in (("readHistory", {"limit": 0}, "limit"), ("readHistory", {"cursor": "01"}, "cursor"), ("sendMessage", {"text": "TEST", "want": "later"}, "want")):
            with self.assertRaises(GenesysBrainError, msg=name) as raised:
                client.call(operation_id, project_id=PROJECT_ID, space_id=SPACE_ID, conversation_id=conversation, **inputs)
            self.assertEqual((raised.exception.code, raised.exception.status), ("invalid_request", None), name)
            self.assertTrue(raised.exception.detail.startswith(f"{operation_id}'s {name}: "), raised.exception.detail)
        self.assertEqual(len(sent), count, "nothing sent of an input off its form")
        with self.assertRaises(GenesysBrainError) as raised:
            client.call("search", project_id=PROJECT_ID, spaces=[], question="What did I sign?")
        self.assertEqual(raised.exception.title, "A sealed read names its Spaces", "the control: a search")

    def test_a_credential_of_the_other_use_is_refused_before_any_request(self):
        """a data session at an administrator's write, an API key at a session's operation, a session at a key's, no credential at all:
        refused here"""
        recorder = Recorder(answer(201, {}))
        client, _ = client_of(recorder)
        data = Credential("session", SESSION.bearer, SESSION.client_key, "data")
        cases = (
            (data, "admin_session_required", "use_admin_session"), (API_KEY, "key_not_accepted", "use_admin_session"), (None, "credential_missing", "reauthenticate"),
        )
        for credential, code, action in cases:
            with self.assertRaises(GenesysBrainError, msg=code) as raised:
                client.create_project(credential=credential, name="TEST")
            self.assertEqual((raised.exception.code, raised.exception.action, raised.exception.retryable), (code, action, False))
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(credential=ADMIN, **JOB_INPUTS)
        self.assertEqual(raised.exception.code, "data_session_required")
        with self.assertRaises(GenesysBrainError) as raised:
            client.create_end_user(credential=ADMIN, project_id=PROJECT_ID)
        self.assertEqual((raised.exception.code, raised.exception.action), ("api_key_required", "fix_request"))
        with self.assertRaises(GenesysBrainError) as raised:
            client.call("noSuchOperation")
        self.assertEqual(raised.exception.code, "invalid_request")
        self.assertEqual(recorder.sent, [])

    def test_a_key_of_another_form_is_refused_by_its_name_before_any_request(self):
        """an Idempotency-Key that is no lowercase UUIDv4 -- letters and dashes, a UUID in uppercase or of another version, quoted on one
        side, a space after it -- is refused malformed_idempotency_key, as the core refuses it, nothing sent; the clients' form, bare or
        quoted, sent: the control"""
        recorder = Recorder(answer(201, {}))
        client, _ = client_of(recorder)
        for key in ("TEST-idempotency-key-0001", str(uuid.uuid4()).upper(), "00000000-0000-1000-8000-000000000000", f'"{uuid.uuid4()}', f"{uuid.uuid4()} "):
            with self.assertRaises(GenesysBrainError, msg=key) as raised:
                client.create_project(credential=ADMIN, name="TEST", idempotency_key=key)
            self.assertEqual((raised.exception.code, raised.exception.action, raised.exception.status), ("malformed_idempotency_key", "fix_request", None), key)
        self.assertEqual(recorder.sent, [], "nothing sent")
        for key in (str(uuid.uuid4()), f'"{uuid.uuid4()}"'):
            try:
                client.create_project(credential=ADMIN, name="TEST", idempotency_key=key)
            except GenesysBrainError as error:
                self.assertNotEqual(error.code, "malformed_idempotency_key", key)
        self.assertEqual(len(recorder.sent), 2, "the control: the clients' form, bare or quoted, sent")

    def test_a_credential_prints_no_bearer(self):
        """a credential's bearer is held as a Secret: printed, it prints none"""
        for credential in (SESSION, API_KEY):
            for text in (repr(credential), str(credential), f"{credential}"):
                self.assertNotIn(credential.bearer.reveal(), text)
        for made in (lambda: Credential("cookie", "x", SESSION.client_key), lambda: Credential("session", "x", public_of(KEYS["client"]))):
            with self.assertRaises(GenesysBrainError) as raised:
                made()
            self.assertEqual((raised.exception.code, raised.exception.next_step), ("invalid_request", CLIENT_STEPS["option_off_form"]), "a credential of another form")


class SealedInputs(unittest.TestCase):
    def test_a_payload_member_off_its_schema_is_refused_by_its_name_before_any_request(self):
        """a call of an opened tool off the forms its schema publishes -- a field's or a filter's name of no field's form, a cursor's text of
        no reply's form -- refused, invalid_request naming its member, no request sent; a call on them goes on to its sealing"""
        recorder = Recorder(answer(200, QUEUED))
        client, _ = client_of(recorder, API_KEY)
        for member, inputs in (
            ("where", {"where": {"field": {"a field": "x"}}}), ("where", {"where": {"a filter": "x"}}), ("where", {"where": {"contains": {"Holder": "x"}}}),
            ("cursor", {"cursor": [SPACE_ID, "a record"]}),
        ):
            with self.assertRaises(GenesysBrainError, msg=member) as raised:
                client.tool_records(project_id=PROJECT_ID, spaces=[SPACE_ID], type="agreement", **inputs)
            self.assertEqual(raised.exception.code, "invalid_request")
            self.assertTrue(raised.exception.detail.startswith(f"toolRecords's {member}:"), raised.exception.detail)
        self.assertEqual(recorder.sent, [], "no request sent")
        with self.assertRaises(GenesysBrainError) as raised:
            client.tool_records(project_id=PROJECT_ID, spaces=[SPACE_ID], type="agreement", where={"field": {"holder": "x"}, "holder": "x"}, cursor=[SPACE_ID, "0" * 32])
        self.assertNotEqual(raised.exception.code, "invalid_request", "the control: past the check, at the sealing")

    def test_a_cursor_whose_spaces_place_holds_another_form_is_refused_by_its_member(self):
        """@lesson -- red with the tools' cursor published wider than the keys a reply writes: a records' cursor whose Space's place holds a
        name let past the SDK and sealed for the masker. The vectors' other forms of a Space's id, in a records' cursor and an entity's,
        whole or of a row given in parts: invalid_request naming cursor and its first item, never the text, no request sent."""
        recorder = Recorder(answer(200, QUEUED))
        client, _ = client_of(recorder, API_KEY)
        with open(os.path.join(HERE, "..", "..", "client", "vectors.json"), encoding="utf-8") as file:
            others = json.load(file)["ids"]["space"]["other"]
        for case in others:
            for cursor in ([case["id"], "0" * 32], [case["id"], "0" * 32, 1, "0123456789abcdef"]):
                for call in (lambda: client.tool_records(project_id=PROJECT_ID, spaces=[SPACE_ID], type="agreement", cursor=cursor),
                             lambda: client.tool_entity(project_id=PROJECT_ID, spaces=[SPACE_ID], tag="TEST", list="records", cursor=cursor)):
                    with self.assertRaises(GenesysBrainError, msg=case["name"]) as raised:
                        call()
                    self.assertEqual(raised.exception.code, "invalid_request", case["name"])
                    self.assertRegex(raised.exception.detail, r"^tool(?:Records|Entity)'s cursor: \$\.cursor\[0\]: matches 0 branches of oneOf, not one: does not match \^\(\?:space_", case["name"])
                    self.assertNotIn(case["id"], raised.exception.detail, case["name"])
        self.assertEqual(recorder.sent, [], "no request sent")

    def test_a_records_places_in_another_order_are_refused_by_its_member(self):
        """@lesson -- red with a record's member published as two places of either form: unit_history's record of an id then a Space, of
        two ids or of two Spaces passes the SDK and is sealed for the masker, which refuses it. Each refused, invalid_request naming
        record and its place, no request sent; a Space then an id goes on to its sealing, a list or a tuple."""
        recorder = Recorder(answer(200, QUEUED))
        client, _ = client_of(recorder, API_KEY)
        record = "0" * 32
        for value in ([record, SPACE_ID], [record, record], [SPACE_ID, SPACE_ID]):
            with self.assertRaises(GenesysBrainError, msg=repr(value)) as raised:
                client.tool_unit_history(project_id=PROJECT_ID, spaces=[SPACE_ID], record=value)
            self.assertEqual(raised.exception.code, "invalid_request", repr(value))
            self.assertRegex(raised.exception.detail, r"^toolUnitHistory's record: \$\.record\[[01]\]: does not match ", repr(value))
        self.assertEqual(recorder.sent, [], "no request sent")
        for value in ([SPACE_ID, record], (SPACE_ID, record)):
            with self.assertRaises(GenesysBrainError, msg=repr(value)) as raised:
                client.tool_unit_history(project_id=PROJECT_ID, spaces=[SPACE_ID], record=value)
            self.assertNotEqual(raised.exception.code, "invalid_request", "the control: past the check, at the sealing")


class ListBound(unittest.TestCase):
    def test_a_list_past_its_bound_is_refused_by_its_bound_alone(self):
        """@lesson -- red with a list's items read, and its repetitions scanned, before its bound (genesysbrain/validate.py): a client's
        thousands of fields cost as many errors and a quadratic scan before one is said. One error past maxItems; within it, its items and
        its repetitions read."""
        fields = {"type": "array", "items": {"type": "string", "enum": ["text", "spaceId"]}, "minItems": 1, "maxItems": 16, "uniqueItems": True}
        resolve = resolver_of({})
        many = [f"TEST-{i % 7}" for i in range(4000)]
        self.assertEqual(validate(many, fields, resolve, "$.fields"), ["$.fields: more than 16 items"])
        self.assertEqual(validate(["text"] * 17, fields, resolve, "$.fields"), ["$.fields: more than 16 items"], "one past it")
        self.assertEqual(validate(["text", "TEST-x", "text"], fields, resolve, "$.fields"), ["$.fields[1]: not one of ['text', 'spaceId']", "$.fields[2]: repeats an item before it"], "within it")
        self.assertEqual(validate(["text", "text", "spaceId", "text"], fields, resolve, "$.fields"), ["$.fields[1]: repeats an item before it", "$.fields[3]: repeats an item before it"],
                         "each repeat by its place, from 0, never by what it holds")


class TuplePlaces(unittest.TestCase):
    def test_a_tuples_place_is_read_against_its_own_schema(self):
        """@lesson -- red with a tuple's place read against items, or items read on the places too (genesysbrain/validate.py): each place
        by its position, the items past the places alone, the places binding no length, as draft 2020-12 reads them and as validate
        in packages/surface/src/jsonSchema.ts does."""
        resolve = resolver_of({})
        pair = {"type": "array", "prefixItems": [{"type": "string", "pattern": "^space_"}, {"type": "string", "pattern": "^[a-f0-9]{32}$"}], "minItems": 2, "maxItems": 2}
        space, record = "space_" + "0" * 24, "0" * 32
        self.assertEqual(validate([space, record], pair, resolve, "$.record"), [], "the control: a Space, then a record")
        self.assertEqual(validate([record, space], pair, resolve, "$.record"), ["$.record[0]: does not match ^space_", "$.record[1]: does not match ^[a-f0-9]{32}$"])
        self.assertEqual(validate([record, record], pair, resolve, "$.record"), ["$.record[0]: does not match ^space_"])
        self.assertEqual(validate([space, space], pair, resolve, "$.record"), ["$.record[1]: does not match ^[a-f0-9]{32}$"])
        tail = {"type": "array", "prefixItems": [{"type": "string"}], "items": {"type": "integer"}}
        self.assertEqual(validate(["one", 2, 3], tail, resolve), [], "items read past the places alone")
        self.assertEqual(validate(["one", "two"], tail, resolve), ["$[1]: a string, not 'integer'"])
        self.assertEqual(validate(["one"], {"prefixItems": [{"type": "string"}, {"type": "integer"}]}, resolve), [], "the places bound no length")


class BodiesPastTheirBound(unittest.TestCase):
    def test_a_declaration_past_its_routes_bound_is_refused_before_any_request(self):
        """@lesson -- red with a body sent whatever its size (client.py, the operation's bodyMost; x-gb-body-most): the core alone refused a
        declaration past 256 KiB, 413, once it had crossed the network. A contract within its own bounds past it, body_too_large, nothing sent."""
        recorder = Recorder(answer(201, {}))
        client, _ = client_of(recorder, ADMIN)
        wide = "\U0001F40B" * 500
        fields = [{"name": f"field_{i}", "type": "string", "description": wide, "required": False, "default": wide} for i in range(64)]
        with self.assertRaises(GenesysBrainError) as raised:
            client.declare_type(project_id=PROJECT_ID, name="wide_quote", description="\U0001F40B" * 2000, unit_key=[], subject=[], succession="each", fields=fields)
        self.assertEqual((raised.exception.code, raised.exception.status), ("body_too_large", None))
        self.assertEqual(recorder.sent, [], "nothing sent")


class BodiesNamingSpaces(unittest.TestCase):
    def test_a_body_naming_a_space_is_held_to_its_schema_before_any_request(self):
        """@lesson -- red with a JSON body sent as given: createKey's Spaces of another form than the server mints reached the transport,
        and the server alone refused them. The vectors' other forms refused, invalid_request naming spaces and the place, never the text,
        nothing sent; minted Spaces sent, the control."""
        recorder = Recorder(answer(201, {}))
        client, _ = client_of(recorder, ADMIN)
        with open(os.path.join(HERE, "..", "..", "client", "vectors.json"), encoding="utf-8") as file:
            others = json.load(file)["ids"]["space"]["other"]
        agent = load_client_key(KEYS["next"])
        body = {"project_id": PROJECT_ID, "app_id": "app_" + "0" * 24, "operations": ["ingest"], "client_key": agent}
        for case in others:
            with self.assertRaises(GenesysBrainError, msg=case["name"]) as raised:
                client.create_key(**body, spaces=[SPACE_ID, case["id"]])
            self.assertEqual(raised.exception.code, "invalid_request", case["name"])
            self.assertTrue(raised.exception.detail.startswith("createKey's spaces: $.spaces[1]: "), raised.exception.detail)
            self.assertNotIn(case["id"], raised.exception.detail, case["name"])
        # Any member of such a body, by its place and the form it takes, never by what was written there.
        for member, over, written in (("operations", {"operations": ["TESTpasted"]}, "TESTpasted"), ("overlap_seconds", {"overlap_seconds": 7654321}, "7654321")):
            with self.assertRaises(GenesysBrainError, msg=member) as raised:
                client.create_key(**{**body, **over}, spaces=[SPACE_ID])
            self.assertTrue(raised.exception.detail.startswith(f"createKey's {member}: $."), raised.exception.detail)
            self.assertNotIn(written, raised.exception.detail, member)
        self.assertEqual(recorder.sent, [], "nothing sent")
        with contextlib.suppress(GenesysBrainError):
            client.create_key(**body, spaces=[SPACE_ID])
        self.assertEqual(len(recorder.sent), 1, "the control: the minted Spaces sent")


class IntegersAlone(unittest.TestCase):
    def test_a_member_declared_an_integer_takes_no_float_however_whole(self):
        """@lesson -- red with a client's float read as an integer by its value (genesysbrain/validate.py, validate): a write's zone of
        540.0 sealed as 540.0, which the masker reads as 540, and so each whole float where an integer is declared. Each refused
        before any request, invalid_request naming its member by its place, never its value: a held member's, a search's size, a body's
        naming a Space and one's naming none; the integers sent as integers, and a fault the core refuses anyway left to it, the controls."""
        recorder = Recorder(answer(200, QUEUED))
        reader, _ = client_of(recorder, API_KEY)
        admin, _ = client_of(recorder, ADMIN)
        pair = {"project_id": PROJECT_ID, "identity": "0a" * 8, "other": "0b" * 8}
        key = {"project_id": PROJECT_ID, "app_id": "app_" + "0" * 24, "operations": ["ingest"], "client_key": load_client_key(KEYS["next"]), "spaces": [SPACE_ID]}
        replaced = {"document": "doc_" + "0" * 32, "because": "changed"}
        for member, written, call in (
            ("zone", 540.0, lambda value: reader.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST", zone=value)),
            ("replaces", 3.0, lambda value: reader.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST", replaces={**replaced, "version": value})),
            ("limit", 5.0, lambda value: reader.search(project_id=PROJECT_ID, spaces=[SPACE_ID], question="TEST", limit=value)),
            ("page", 2.0, lambda value: reader.tool_read(project_id=PROJECT_ID, spaces=[SPACE_ID], doc="doc_" + "0" * 32, page=value)),
            ("overlap_seconds", 60.0, lambda value: admin.create_key(**key, overlap_seconds=value)),
            ("generation", 7.0, lambda value: admin.veto_identities(**pair, generation=value)),
        ):
            with self.assertRaises(GenesysBrainError, msg=member) as raised:
                call(written)
            self.assertEqual([raised.exception.code, raised.exception.action], ["invalid_request", "fix_request"], member)
            self.assertRegex(raised.exception.detail, rf"'s {member}: \$\.\w+(\.version)?: a number, not 'integer'$", member)
            self.assertNotIn(repr(written), raised.exception.detail, member)
        self.assertEqual(recorder.sent, [], "refused before any request")
        for generation in (7, -1, 2.5):
            with contextlib.suppress(GenesysBrainError):
                admin.veto_identities(**pair, generation=generation)
        sent = [json.loads(request.body)["generation"] for request in recorder.sent]
        self.assertEqual([(value, type(value)) for value in sent], [(7, int), (-1, int), (2.5, float)],
                         "an integer sent as one, the control; a fault the core refuses anyway sent as given, the TypeScript SDK's way")

    def test_a_sealed_integer_is_sealed_as_one_and_a_conversations_float_refused_alike(self):
        """A write's zone of 540 sealed as the integer 540, the control; a turn's zone and a history's size of a whole float refused by
        their own names before any request, invalid_request off their schemas, never the value nor the header's member."""
        client, script, _ = behaving_client({"kind": "apiKey", "bearer": API_KEY.bearer, "key": "client"}, [{"status": 202, "headers": {"content-type": "application/json"}, "body": QUEUED}])
        with contextlib.suppress(GenesysBrainError):
            client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST", zone=540)
        _, payload = opened(script.sent[0].body.decode("ascii"))
        self.assertEqual((payload["zone"], type(payload["zone"])), (540, int))
        conversation = "conv_" + "0" * 24
        reads = script.certificate_reads
        for name, written, call in (
            ("zone", 540.0, lambda value: client.send_message(project_id=PROJECT_ID, space_id=SPACE_ID, conversation_id=conversation, text="TEST", want="rows", zone=value)),
            ("limit", 5.0, lambda value: client.read_history(project_id=PROJECT_ID, space_id=SPACE_ID, conversation_id=conversation, limit=value)),
        ):
            with self.assertRaises(GenesysBrainError, msg=name) as raised:
                call(written)
            error = raised.exception
            self.assertEqual((error.code, error.next_step), ("invalid_request", CLIENT_STEPS["input_off_schema"]), name)
            self.assertTrue(error.detail.startswith(f"{'sendMessage' if name == 'zone' else 'readHistory'}'s {name}: $.{name}: "), error.detail)
            self.assertNotIn(repr(written), error.detail, name)
        self.assertEqual((len(script.sent), script.certificate_reads), (1, reads), "nothing sent but the write")


class HeldAsSent(unittest.TestCase):
    def test_what_is_held_to_the_schema_is_what_is_sealed_or_sent(self):
        """@lesson -- red with a member held as the caller's object and serialized after it, or a path held by its characters and written
        by its str: a list that iterates once one way and then another, or an Enum of ids, put a name in a body or a target past the check;
        and red with a refusal that writes the name of a member no property declares. A tuple of Spaces is sent as a key's list."""
        name = "mara-quellen"

        class Shifting(list):
            """A list whose first iteration answers the minted Space, every later one its items."""

            def __init__(self, items):
                super().__init__(items)
                self.reads = 0

            def __iter__(self):
                self.reads += 1
                return iter([SPACE_ID] * len(self)) if self.reads == 1 else super().__iter__()

        recorder = Recorder(answer(201, {}))
        client, _ = client_of(recorder, ADMIN)
        reader, _ = client_of(recorder, API_KEY)
        agent = load_client_key(KEYS["next"])
        key = {"project_id": PROJECT_ID, "app_id": "app_" + "0" * 24, "operations": ["ingest"], "client_key": agent}
        with contextlib.suppress(GenesysBrainError):
            client.create_key(**key, spaces=Shifting([name]))
        with self.assertRaises(GenesysBrainError) as raised:
            reader.tool_records(project_id=PROJECT_ID, spaces=[SPACE_ID], type="agreement", where={"field": {"Mara Quellen": "x"}})
        self.assertEqual(raised.exception.code, "invalid_request")
        self.assertNotIn("Mara Quellen", raised.exception.detail, "a member's name no property declares, said by its place")
        self.assertEqual([json.loads(request.body)["spaces"] for request in recorder.sent], [[SPACE_ID]], "the Spaces held, as they were sent")

        class Ids(str, enum.Enum):
            PROJECT = PROJECT_ID
            SPACE = SPACE_ID

        with contextlib.suppress(GenesysBrainError):
            client.list_members(project_id=Ids.PROJECT, space_id=Ids.SPACE)
        with contextlib.suppress(GenesysBrainError):
            client.create_key(**{**key, "project_id": Ids.PROJECT}, spaces=(SPACE_ID,))
        paths = [request.url.split("?")[0] for request in recorder.sent[1:]]
        self.assertEqual([path.endswith(end) for path, end in zip(paths, (f"/v1/projects/{PROJECT_ID}/spaces/{SPACE_ID}/members", f"/v1/projects/{PROJECT_ID}/keys"))], [True, True], paths)
        self.assertEqual(json.loads(recorder.sent[2].body)["spaces"], [SPACE_ID], "a tuple of Spaces sent as the list it holds")
        self.assertFalse(any(name in request.url or name in (request.body or b"").decode("utf-8") for request in recorder.sent), "no name sent")

    def test_a_header_is_sent_as_the_characters_it_held(self):
        """@lesson -- red with a header held by its characters and sent by its str: an Enum of end users, or a str whose str() prints a
        name, put a text outside GB-End-User's grammar on the wire past the check."""

        class Who(str, enum.Enum):
            HER = END_USER

        class Printed(str):
            def __str__(self):
                return "tessa.coppervale"

        recorder = Recorder(answer(201, {}))
        reader, _ = client_of(recorder, API_KEY)
        for end_user in (Who.HER, Printed(END_USER)):
            with contextlib.suppress(GenesysBrainError):
                reader.ask_erasure(project_id=PROJECT_ID, identity="0a" * 8, end_user=end_user)
        self.assertEqual([request.headers.get("gb-end-user") for request in recorder.sent], [END_USER, END_USER], "the characters held, as they were sent")

    def test_a_sealed_read_seals_what_it_held(self):
        """@lesson -- red with a sealed read's member held as the caller's list and sealed after it: a list that iterates once one way and
        then another put a name in the envelope past the check."""
        name = "mara-quellen"
        other = SPACE_ID[:-1] + "1"

        class Shifting(list):
            """A list whose first iteration answers its items, every later one a name after them."""

            def __init__(self, items):
                super().__init__(items)
                self.reads = 0

            def __iter__(self):
                self.reads += 1
                return list.__iter__(self) if self.reads == 1 else iter([*list.__iter__(self), name])

        script = Script([{"throws": "TEST: no transport"}])
        client = GenesysBrain(ORIGIN, credential=API_KEY, transport=script, now=lambda: NOW_MS, sleep=lambda _ms: None, random=lambda: 0, retries=0,
                              environment=SEALING["environment"], anchor=SEALING["anchor"])
        with self.assertRaises(GenesysBrainError) as raised:
            client.search(project_id=PROJECT_ID, spaces=Shifting([SPACE_ID, other]), question="TEST?")
        self.assertEqual([raised.exception.code, len(script.sent)], ["transport_failed", 1], raised.exception.detail)
        _, payload = opened(script.sent[0].body.decode("ascii"))
        self.assertEqual(payload["spaces"], [SPACE_ID, other], "the Spaces held, as they were sealed")


class Retries(unittest.TestCase):
    def test_retry_after_then_the_backoff_with_the_same_idempotency_key(self):
        """a retryable refusal waited for as Retry-After says, then by the backoff, the Idempotency-Key minted once for them all"""
        unavailable = problem(503, "unavailable", "retry", retryable=True)
        recorder = Recorder(answer(503, json.loads(unavailable.body), {"Retry-After": "2"}), unavailable, answer(201, PROJECT))
        client, waits = client_of(recorder, ADMIN)
        self.assertEqual(client.create_project(name="TEST"), PROJECT)
        self.assertEqual(waits, [2000, 1000], "Retry-After's 2 s, then the backoff's second wait, half its 2 s ceiling with no jitter")
        keys = {request.headers["idempotency-key"] for request in recorder.sent}
        self.assertEqual((len(recorder.sent), len(keys)), (3, 1), "three requests, one Idempotency-Key")

    def test_the_retries_spent(self):
        """three retries after the first try, then the refusal, exhausted; a Retry-After past a minute is the caller's at once"""
        recorder = Recorder(problem(503, "unavailable", "retry", retryable=True))
        client, waits = client_of(recorder, API_KEY)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        self.assertEqual((raised.exception.code, raised.exception.exhausted, len(recorder.sent)), ("unavailable", True, 4))
        self.assertEqual(waits, [500, 1000, 2000], "the backoff's ceiling doubling from 1 s, each wait at the low end of its jitter, half the ceiling: from 0.5 s")
        recorder = Recorder(answer(429, {"type": "/problems/rate_limited", "title": "x", "status": 429, "code": "rate_limited", "action": "retry", "retryable": True}, {"Retry-After": "61"}))
        client, waits = client_of(recorder, API_KEY)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        self.assertEqual((raised.exception.code, raised.exception.exhausted, len(recorder.sent), waits), ("rate_limited", False, 1, []))

    def test_a_request_neither_safe_keyed_nor_repeatable_is_not_retried(self):
        """a DELETE with no Idempotency-Key that declares no repeat, refused retryably or never answered, is the caller's after one try"""
        recorder = Recorder(problem(503, "unavailable", "retry", retryable=True))
        client, waits = client_of(recorder, ADMIN)
        with self.assertRaises(GenesysBrainError) as raised:
            client.delete_closing_grant(project_id=PROJECT_ID, grant_id="grt_" + "a" * 24)
        self.assertEqual((raised.exception.code, len(recorder.sent), waits), ("unavailable", 1, []))
        recorder = Recorder(ConnectionRefusedError(errno.ECONNREFUSED, "TEST: a message that quotes gbk_TESTCANARYofatraceback"))
        client, waits = client_of(recorder, ADMIN)
        with self.assertRaises(GenesysBrainError) as raised:
            client.delete_closing_grant(project_id=PROJECT_ID, grant_id="grt_" + "a" * 24)
        self.assertEqual((raised.exception.code, raised.exception.exhausted, len(recorder.sent)), ("transport_failed", False, 1))
        self.assertEqual(raised.exception.detail, "ConnectionRefusedError ECONNREFUSED", "named by its name and its code alone")
        # Not chained either: a script's traceback prints a chained error's message, and a transport's may quote the bearer.
        printed = "".join(traceback.format_exception(raised.exception))
        self.assertNotIn("gbk_TESTCANARYofatraceback", printed)
        self.assertIn("transport_failed", printed, "the control: the traceback is the refusal's")

    def test_a_transport_that_fails_is_retried_for_a_safe_request(self):
        """a GET whose transport raises, retried, then transport_failed, exhausted; the answer after a failure read"""
        recorder = Recorder(ConnectionResetError("TEST"))
        client, waits = client_of(recorder, API_KEY)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        self.assertEqual((raised.exception.code, raised.exception.action, raised.exception.exhausted, len(recorder.sent)), ("transport_failed", "retry", True, 4))
        recorder = Recorder(ConnectionResetError("TEST"), answer(200, QUEUED))
        client, waits = client_of(recorder, API_KEY)
        self.assertEqual(client.get_job(**JOB_INPUTS), QUEUED)

    def test_the_clock_corrected_once_by_a_stale_answers_date(self):
        """client_proof_stale with a Date two minutes ahead: the offset taken, the request signed again at the core's second, once"""
        ahead = NOW_MS + 120_000
        stale = answer(401, {"type": "/problems/client_proof_stale", "title": "x", "status": 401, "code": "client_proof_stale", "action": "sign_request", "retryable": False},
                       {"Date": email.utils.formatdate(ahead / 1000, usegmt=True)})
        recorder = Recorder(stale, answer(200, QUEUED))
        client, waits = client_of(recorder, API_KEY)
        self.assertEqual(client.get_job(**JOB_INPUTS), QUEUED)
        iats = [decoded(request.headers["gb-request-proof"].split(".")[1])["iat"] for request in recorder.sent]
        self.assertEqual(iats, [NOW_MS // 1000, ahead // 1000])
        self.assertEqual((client.clock_offset_ms, waits), (ahead // 1000 * 1000 - NOW_MS, []))
        recorder = Recorder(stale)
        client, _ = client_of(recorder, API_KEY)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        self.assertEqual((raised.exception.code, len(recorder.sent)), ("client_proof_stale", 2), "corrected once, never twice")
        within = answer(401, json.loads(stale.body), {"Date": email.utils.formatdate(NOW_MS / 1000, usegmt=True)})
        recorder = Recorder(within)
        client, _ = client_of(recorder, API_KEY)
        with self.assertRaises(GenesysBrainError):
            client.get_job(**JOB_INPUTS)
        self.assertEqual((len(recorder.sent), client.clock_offset_ms), (1, 0), "a Date within a second is the core's own clock")


class Answers(unittest.TestCase):
    def test_an_answer_off_its_schema_is_response_invalid(self):
        """a job without its state, a job's id of another form, a status the operation does not declare, a body that is no JSON, NaN:
        response_invalid; a member more, a later release's: taken"""
        for given in (answer(200, {"jobId": JOB_ID}), answer(200, {**QUEUED, "jobId": "TEST"}), answer(201, QUEUED), answer(200, b"{not json"),
                      answer(200, b'{"jobId": NaN, "state": "queued"}')):
            client, _ = client_of(Recorder(given), API_KEY)
            with self.assertRaises(GenesysBrainError, msg=given.body) as raised:
                client.get_job(**JOB_INPUTS)
            self.assertEqual((raised.exception.code, raised.exception.action, raised.exception.status), ("response_invalid", "none", None))
        client, _ = client_of(Recorder(answer(200, {**QUEUED, "body": "TEST"})), API_KEY)
        self.assertEqual(client.get_job(**JOB_INPUTS), {**QUEUED, "body": "TEST"})

    def test_the_spaces_list_says_each_spaces_release(self):
        """the Spaces' list under a key and a data session alike: each Space beside its project's release of names, handed back as the core
        wrote it, before any search marks a name, a level no switch has today among them; a Space without its release or a family left out,
        response_invalid"""
        release = {"PERSON": "forbidden", "ORGANIZATION": "on_request", "LOCATION": "forbidden"}
        listed = {"data": [{"spaceId": SPACE_ID, "name": "notes", "release": release}]}
        later = {"data": [{"spaceId": SPACE_ID, "name": "notes", "release": {**release, "PERSON": "allowed"}}]}
        for credential in (API_KEY, Credential("session", SESSION.bearer, SESSION.client_key, "data")):
            for given in (listed, later):
                client, _ = client_of(Recorder(answer(200, given)), credential)
                self.assertEqual(client.list_spaces(project_id=PROJECT_ID), given, credential.kind)
        for space in ({"spaceId": SPACE_ID, "name": "notes"}, {"spaceId": SPACE_ID, "name": "notes", "release": {"PERSON": "forbidden", "ORGANIZATION": "on_request"}}):
            client, _ = client_of(Recorder(answer(200, {"data": [space]})), API_KEY)
            with self.assertRaises(GenesysBrainError, msg=str(space)) as raised:
                client.list_spaces(project_id=PROJECT_ID)
            self.assertEqual(raised.exception.code, "response_invalid", str(space))

    def test_a_refusal_is_its_problem(self):
        """a problem read off the answer: its code, action, status, title, detail and the request's id; to_problem its members"""
        request_id = "req_" + "0" * 23 + "7"
        refused = answer(404, {"type": "/problems/job_not_found", "title": "No such job", "status": 404, "code": "job_not_found", "action": "none", "retryable": False, "detail": "TEST"},
                         {"GB-Request-Id": request_id})
        client, _ = client_of(Recorder(refused), API_KEY)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        error = raised.exception
        self.assertEqual((error.code, error.action, error.retryable, error.status, error.title, error.detail, error.request_id, error.exhausted),
                         ("job_not_found", "none", False, 404, "No such job", "TEST", request_id, False))
        self.assertEqual(error.to_problem(), {**json.loads(refused.body), "requestId": request_id, "nextStep": PROBLEMS["job_not_found"]["nextStep"]})
        self.assertEqual(str(error), f"job_not_found: TEST; next step: {PROBLEMS['job_not_found']['nextStep']}")
        client, _ = client_of(Recorder(answer(502, b"<html>")), API_KEY, retries=0)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        self.assertEqual((raised.exception.code, raised.exception.retryable, raised.exception.status), ("unavailable", True, 502))
        here = refused_here("anchor_missing", "none", "No anchor")
        self.assertEqual(here.to_problem(), {
            "code": "anchor_missing", "action": "none", "retryable": False, "title": "No anchor", "status": None, "nextStep": CLIENT_PROBLEMS["anchor_missing"]["nextStep"],
        })

    def test_paginate(self):
        """every item of a paged operation, page after page, the next cursor sent; an operation of no page refused"""
        recorder = Recorder(answer(200, {"data": [PROJECT, PROJECT], "nextCursor": "c_TEST"}), answer(200, {"data": [PROJECT], "nextCursor": None}))
        client, _ = client_of(recorder, SESSION)
        self.assertEqual(list(client.paginate("listProjects", limit=2)), [PROJECT] * 3)
        self.assertEqual([request.url.split("?")[1] for request in recorder.sent], ["limit=2", "limit=2&cursor=c_TEST"])
        with self.assertRaises(GenesysBrainError):
            next(client.paginate("getJob", **JOB_INPUTS))

    def test_answered_is_told_the_status_and_the_headers(self):
        """a dry run's 200 told apart from an issue's 201, the headers by their lowercase names"""
        told = []
        client, _ = client_of(Recorder(answer(200, QUEUED, {"Retry-After": "3"})), API_KEY)
        client.get_job(answered=lambda status, headers: told.append((status, headers.get("retry-after"))), **JOB_INPUTS)
        self.assertEqual(told, [(200, "3")])


# What a row says of its writing, every row of a search whatever its fields (SearchRow): a person's document of another reader's, its day, a
# bound, which nothing displaces and its writer said once.
WRITTEN = {"writtenAt": "2026-11-30", "order": 1, "source": "document", "speaker": "person", "mine": False, "app": None, "host": None, "version": 1,
           "day": "2026-11-30", "dayIs": "bound", "displaced": None, "alsoSaid": []}


# What makes a refusal of the client's own in the Python packages: each call's first argument is its code.
_MAKERS = {"refused_here", "GenesysBrainError", "refuse", "AnchorRefused", "ReplyRefused", "RenderingRefused"}


def _texts(node):
    """The texts an expression gives as its value: a text, or each branch's of a conditional."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return [node.value]
    return _texts(node.body) + _texts(node.orelse) if isinstance(node, ast.IfExp) else []


def _codes_made(path):
    """The codes a module's refusals are made with: each maker's first argument where it gives a text, or a name a text is assigned to in
    its function; and the code of each problem written as a dict. What a caller's name holds is walked where it is made."""
    made = []
    for scope in [node for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))) if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]:
        assigned = collections.defaultdict(list)
        for node in ast.walk(scope):
            for target in node.targets if isinstance(node, ast.Assign) else []:
                if isinstance(target, ast.Name):
                    assigned[target.id] += _texts(node.value)
        for node in ast.walk(scope):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _MAKERS and node.args:
                first = node.args[0]
                made += _texts(first) or (assigned.get(first.id, []) if isinstance(first, ast.Name) else [])
            if isinstance(node, ast.Dict):
                made += [text for key, value in zip(node.keys, node.values) if isinstance(key, ast.Constant) and key.value == "code" for text in _texts(value)]
    return made


class NextSteps(unittest.TestCase):
    def test_each_refusal_says_its_codes_next_step(self):
        """@lesson -- red with a refusal that said no next step (genesysbrain/errors.py): every code of the problem table and of the clients' own
        table says its own in next_step, to_problem and its str, a traceback's line, the core's and the client's alike; a code no table holds
        says none; one given wins. Red with its str of its code and detail alone, which a person reading it read no step in"""
        self.assertEqual(set(PROBLEMS) & set(CLIENT_PROBLEMS), set())
        for table, status in ((PROBLEMS, 400), (CLIENT_PROBLEMS, None)):
            for code, entry in table.items():
                step = entry["nextStep"]
                self.assertTrue(isinstance(step, str) and step.endswith("."), code)
                error = GenesysBrainError(code, "none", False, "TEST", status)
                self.assertEqual((error.next_step, error.to_problem()["nextStep"]), (step, step), code)
                self.assertEqual(refused_here(code, "none", "TEST").next_step, step, code)
                self.assertEqual(str(error), f"{code}: TEST; next step: {step}", f"{code}: its str says its step")
        answered = GenesysBrainError("credential_invalid", "none", False, "TEST", 401, problem={"code": "credential_invalid"})
        self.assertEqual((answered.next_step, GenesysBrainError("unauthorized", "none", False, "TEST", 401, problem={}).next_step), (None, PROBLEMS["unauthorized"]["nextStep"]))
        unknown = GenesysBrainError("TEST_newer_code", "none", False, "TEST", 400)
        self.assertEqual((unknown.next_step, "nextStep" in unknown.to_problem(), str(unknown)), (None, False, "TEST_newer_code: TEST"))
        self.assertEqual(GenesysBrainError("usage", "fix_request", False, "TEST", None, next_step="TEST step.").to_problem()["nextStep"], "TEST step.")

    def test_each_refusal_of_a_code_reading_an_issue_says_its_causes_step(self):
        """@lesson -- red with the SDK's own refusals saying their code's step, which reads an issue none of them carries (genesysbrain/client.py):
        each refused_here of such a code gives its cause's step (CLIENT_STEPS), each GenesysBrainError of one carries its issues"""
        reading = sorted(code for code, entry in PROBLEMS.items() if re.search(r"\bissues?\b", entry["nextStep"]))
        self.assertEqual(reading, ["clear_refused", "invalid_request", "records_invalid"])
        tree = ast.parse(pathlib.Path(HERE, "genesysbrain", "client.py").read_text(encoding="utf-8"))
        made, missing = set(), set()
        for scope in [node for node in ast.walk(tree) if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]:
            assigned = collections.defaultdict(list)
            for node in ast.walk(scope):
                for target in node.targets if isinstance(node, ast.Assign) else []:
                    if isinstance(target, ast.Name):
                        assigned[target.id] += _texts(node.value)
            for node in ast.walk(scope):
                if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("refused_here", "GenesysBrainError") and node.args):
                    continue
                first = node.args[0]
                if not set(_texts(first) or (assigned.get(first.id, []) if isinstance(first, ast.Name) else [])) & set(reading):
                    continue
                made.add(node.lineno)
                keywords = {keyword.arg: keyword.value for keyword in node.keywords}
                step = keywords.get("next_step")
                if not (isinstance(step, ast.Subscript) and isinstance(step.value, ast.Name) and step.value.id == "CLIENT_STEPS") and "problem" not in keywords:
                    missing.add(node.lineno)
        self.assertGreater(len(made), 25)
        self.assertEqual(sorted(missing), [], "a refusal of a code whose step reads an issue, with no step of its cause and no issue")

    def test_every_code_the_client_makes_is_in_the_tables(self):
        """@lesson -- red with a code a refusal of the Python packages is made with and no table holds, which no type check refuses here:
        every refused_here, GenesysBrainError, refuse, AnchorRefused, ReplyRefused and RenderingRefused, and every problem written as a dict"""
        made = {}
        for package in ("genesysbrain", "genesysbrain_anchor", "genesysbrain_client"):
            for path in sorted(pathlib.Path(HERE, package).glob("*.py")):
                for code in [] if path.name == "generated.py" else _codes_made(path):
                    made.setdefault(code, path.name)
        from genesysbrain_client.formats import RENDERED_REFUSALS, REPLY_REFUSALS
        for code in (*REPLY_REFUSALS, *RENDERED_REFUSALS):
            made.setdefault(code, "formats.py")
        self.assertGreater(len(made), 25, sorted(made))
        self.assertEqual({code: where for code, where in made.items() if code not in PROBLEMS and code not in CLIENT_PROBLEMS}, {})


class SearchAnswers(unittest.TestCase):
    """A sealed search's reply opened under the call's reply key and held to SearchResult: the reply whole, its answer member where the
    core wrote one, exactly its members; one of a shape no release answers refused, response_invalid."""

    REPLY = {
        "data": [{"text": "TEST [PERSON_0123456789abcdef] row", **WRITTEN}], "partial": False, "presentation": {"requested": "masked", "effective": "masked"},
        "answer": {
            "want": "reason", "text": "TEST [PERSON_0123456789abcdef] paid [RESULT_0123456789abcdef_1] in all.", "stated": True, "complete": False,
            "partialReads": [{"step": 0, "tool": "search", "why": "ranked"}, {"step": 2, "tool": "records", "why": "not_complete", "call": {"type": "payment"}},
                             {"step": 3, "tool": "private", "why": "cut", "call": {"op": "filter"}}],
            "reasoned": True, "steps": 3, "restsOn": [{"documentId": "doc_TEST", "ordinal": 1}, {"spaceId": "space-TEST", "recordId": "rec_TEST"}, {"documentId": "doc_TEST", "table": 1, "line": 2},
                                                     {"typeId": "typ_aaaaaaaaaaaaaaaaaaaaaaaa", "version": 2}, {"step": 3}],
            "handles": ["[RESULT_0123456789abcdef_1]"],
        },
    }

    def searched(self, reply, want="reason", spaces=None):
        """The search asked for `want` over `spaces`, the suite's Space unless given, on a transport of the suite's, which answers `reply`
        encrypted for the envelope's reply key."""
        sent = []

        def transport(request):
            if request.url == ORIGIN + "/v1/masker/certificates":
                return answer(200, SEALING["certificates"])
            sent.append(request)
            header = decoded(request.body.decode("ascii").split(".")[0])
            body = encrypted_for(request, "search", reply, request.headers["gb-envelope-proof"], header["rpk"])
            return TransportAnswer(200, {"Content-Type": "application/json"}, body)

        client = GenesysBrain(
            ORIGIN, credential=API_KEY, transport=transport, now=lambda: NOW_MS, sleep=lambda wait: None, random=lambda: 0,
            environment=SEALING["environment"], anchor=SEALING["anchor"],
        )
        return client.search(project_id=PROJECT_ID, question="What did I pay?", spaces=[SPACE_ID] if spaces is None else spaces, want=want), sent

    def test_an_envelopes_member_off_its_schema_is_refused_by_its_name_before_any_request(self):
        """@lesson -- red with an envelope's member left to the sealer, whose refusal came after the certificates' read and named the
        header's member, conversation.zone for a turn's zone (genesysbrain/client.py, _inputs_of): a consent with a model beside its mode
        refused by the input's name and the place of the member more, never its name or value, before any request, the certificates' read
        among them."""
        reads = []

        def transport(request):
            reads.append(request)
            return answer(200, SEALING["certificates"])

        client = GenesysBrain(
            ORIGIN, credential=API_KEY, transport=transport, now=lambda: NOW_MS, sleep=lambda wait: None, random=lambda: 0,
            environment=SEALING["environment"], anchor=SEALING["anchor"],
        )
        for model in ("tessa-coppervale", "Tessa Coppervale", "12,500.00 EUR", "TessaCoppervale".ljust(43, "A")):
            with self.assertRaises(GenesysBrainError, msg=model) as raised:
                client.search(project_id=PROJECT_ID, question="What did I pay?", spaces=[SPACE_ID], consent={"mode": "clear", "model": model})
            error = raised.exception
            self.assertEqual((error.code, error.action, error.status), ("invalid_request", "fix_request", None), model)
            self.assertEqual(error.detail, "search's consent: $.consent: the member at place 1, from 0, is not allowed", model)
            self.assertEqual(error.next_step, CLIENT_STEPS["input_off_schema"], model)
            self.assertNotRegex(f"{error} {error.detail} {error.title}", "(?i)coppervale|500\\.00|model", model)
        self.assertEqual(reads, [], "no request, the certificates' read among them")

    def test_a_searchs_fields_off_their_closed_list_are_this_sdks_error_naming_fields_never_the_name(self):
        """@lesson -- red with a search's fields sealed as given: a name off the closed list, or one twice, reached the masker, whose
        refusal is the envelope's, naming no member. Held to the published schema, this SDK's invalid_request names fields, never the
        name; the core is sent nothing."""
        sent = []

        def transport(request):
            if request.url == ORIGIN + "/v1/masker/certificates":
                return answer(200, SEALING["certificates"])
            sent.append(request)
            return answer(500, {})

        client = GenesysBrain(
            ORIGIN, credential=API_KEY, transport=transport, now=lambda: NOW_MS, sleep=lambda wait: None, random=lambda: 0,
            environment=SEALING["environment"], anchor=SEALING["anchor"],
        )
        for fields in (["text", "tessaCoppervale"], ["amount12500"], ["text", "text"], ["Tessa Coppervale"], ["12,500.00 EUR"], ["text", "TessaCoppervale".ljust(43, "A")]):
            with self.assertRaises(GenesysBrainError, msg=str(fields)) as raised:
                client.search(project_id=PROJECT_ID, question="What did I pay?", spaces=[SPACE_ID], fields=fields)
            error = raised.exception
            self.assertEqual((error.code, error.action, error.status), ("invalid_request", "fix_request", None), fields)
            self.assertIn("fields", error.detail, fields)
            self.assertNotRegex(f"{error} {error.detail} {error.title}", "Coppervale|amount12500|500\\.00", fields)
        self.assertEqual(sent, [], "nothing sent to the core")

    def test_a_writing_or_a_filter_off_its_form_is_this_sdks_error_naming_its_member_never_its_value(self):
        """@lesson -- red with an ingest's speaker, source or publication, or a search's writers or source, sealed as given: the masker's
        refusal is the envelope's, naming no member. Held to the published schema, this SDK's invalid_request names the member and its
        form, never the value; the core is sent nothing."""
        sent = []

        def transport(request):
            if request.url == ORIGIN + "/v1/masker/certificates":
                return answer(200, SEALING["certificates"])
            sent.append(request)
            return answer(500, {})

        client = GenesysBrain(
            ORIGIN, credential=API_KEY, transport=transport, now=lambda: NOW_MS, sleep=lambda wait: None, random=lambda: 0,
            environment=SEALING["environment"], anchor=SEALING["anchor"],
        )
        cases = [
            ("speaker", lambda: client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST", speaker="Tessa Coppervale")),
            ("source", lambda: client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST", source="Coppervale")),
            ("publishToSpace", lambda: client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST", publish_to_space="Coppervale")),
            ("writers", lambda: client.search(project_id=PROJECT_ID, question="What did I pay?", spaces=[SPACE_ID], writers=["Tessa Coppervale"])),
            ("writers", lambda: client.search(project_id=PROJECT_ID, question="What did I pay?", spaces=[SPACE_ID], writers=["mine", "mine"])),
            ("source", lambda: client.search(project_id=PROJECT_ID, question="What did I pay?", spaces=[SPACE_ID], source="Coppervale")),
        ]
        for member, call in cases:
            with self.assertRaises(GenesysBrainError, msg=member) as raised:
                call()
            error = raised.exception
            self.assertEqual((error.code, error.action, error.status), ("invalid_request", "fix_request", None), member)
            self.assertIn(f": $.{member}", error.detail, member)
            self.assertNotRegex(f"{error} {error.detail} {error.title}", "Coppervale", member)
        self.assertEqual(sent, [], "nothing sent to the core")

    def test_a_revocations_holder_goes_as_written_in_the_one_request_and_in_no_problem(self):
        """the holder of a bulk revocation, a name, an amount or a name padded to a thumbprint's 43 characters, which only the core can hold
        to its rows: sent as written in the body of the one request, the answer read back; refused, in no problem this SDK makes of it"""
        for held_by in ("Tessa Coppervale", "12,500.00 EUR", "TessaCoppervale".ljust(43, "A")):
            recorder = Recorder(answer(200, {"revoked": 0}))
            client, _ = client_of(recorder, ADMIN)
            self.assertEqual(client.revoke_keys_held_by(project_id=PROJECT_ID, held_by=held_by), {"revoked": 0}, held_by)
            self.assertEqual([json.loads(request.body)["heldBy"] for request in recorder.sent], [held_by], held_by)
            refused, _ = client_of(Recorder(problem(403, "not_an_administrator", "ask_admin")), ADMIN)
            with self.assertRaises(GenesysBrainError, msg=held_by) as raised:
                refused.revoke_keys_held_by(project_id=PROJECT_ID, held_by=held_by)
            self.assertNotRegex(f"{raised.exception} {raised.exception.detail} {raised.exception.title}", "Coppervale|500\\.00", held_by)

    def test_the_policy_is_read_and_set_as_the_table_declares_it(self):
        """a project's switches: read with either session, set with the administrator's, the families and the names' releases named sent as
        the one body and the policy answered back; set with the data plane's session, or read with an API key, refused before any request"""
        families = dict.fromkeys(("PERSON", "ORGANIZATION", "LOCATION", "EMAIL", "PHONE", "IDENTIFIER", "DOMAIN", "AMOUNT", "ADDRESS", "DOB", "CARD"), "on_request")
        release = dict.fromkeys(("PERSON", "ORGANIZATION", "LOCATION"), "forbidden")
        policy = {"projectId": PROJECT_ID, "families": {**families, "EMAIL": "forbidden"}, "release": {**release, "PERSON": "on_request"}}
        recorder = Recorder(answer(200, policy), answer(200, policy))
        client, _ = client_of(recorder, ADMIN)
        self.assertEqual(client.put_policy(project_id=PROJECT_ID, families={"EMAIL": "forbidden"}, release={"PERSON": "on_request"}), policy)
        self.assertEqual(client.get_policy(credential=SESSION, project_id=PROJECT_ID), policy)
        self.assertEqual([(request.method, json.loads(request.body) if request.body else None) for request in recorder.sent],
                         [("PUT", {"families": {"EMAIL": "forbidden"}, "release": {"PERSON": "on_request"}}), ("GET", None)])

    def test_a_release_changes_alone(self):
        """@lesson -- red with a change of the policy that required its families (packages/surface/src/schemas/keys.ts, PolicyUpdate): a name's
        release alone sent as the one body, and nothing named, {}, as well"""
        families = dict.fromkeys(("PERSON", "ORGANIZATION", "LOCATION", "EMAIL", "PHONE", "IDENTIFIER", "DOMAIN", "AMOUNT", "ADDRESS", "DOB", "CARD"), "on_request")
        policy = {"projectId": PROJECT_ID, "families": families, "release": {"PERSON": "on_request", "ORGANIZATION": "forbidden", "LOCATION": "forbidden"}}
        recorder = Recorder(answer(200, policy), answer(200, policy))
        client, _ = client_of(recorder, ADMIN)
        self.assertEqual(client.put_policy(project_id=PROJECT_ID, release={"PERSON": "on_request"}), policy)
        self.assertEqual(client.put_policy(project_id=PROJECT_ID), policy)
        self.assertEqual([json.loads(request.body) for request in recorder.sent], [{"release": {"PERSON": "on_request"}}, {}])
        refused = Recorder(answer(200, policy))
        client, _ = client_of(refused)
        data = Credential("session", SESSION.bearer, SESSION.client_key, "data")
        for credential, call, code in ((data, client.put_policy, "admin_session_required"), (API_KEY, client.get_policy, "key_not_accepted")):
            with self.assertRaises(GenesysBrainError, msg=code) as raised:
                call(credential=credential, project_id=PROJECT_ID, **({"families": {"EMAIL": "on_request"}} if call == client.put_policy else {}))
            self.assertEqual(raised.exception.code, code)
        self.assertEqual(refused.sent, [], "nothing sent")

    def test_a_tuple_of_spaces_is_sealed_as_the_list_it_holds(self):
        """a search's Spaces given as a tuple, which the client admits as it admits a list: held to their schema and sealed as that list"""
        rows = {name: value for name, value in self.REPLY.items() if name != "answer"}
        found, sent = self.searched(rows, want="rows", spaces=(SPACE_ID,))
        self.assertEqual((found, opened(sent[0].body.decode("ascii"))[1]["spaces"]), (rows, [SPACE_ID]))

    def test_the_reply_whole_its_answer_member_included(self):
        """want sealed in the payload, and the reply returned whole: the rows, the presentation and the answer member as the core wrote it"""
        found, sent = self.searched(self.REPLY)
        self.assertEqual(found, self.REPLY)
        self.assertEqual(opened(sent[0].body.decode("ascii"))[1]["want"], "reason", "the want in the sealed payload")
        rows = {name: value for name, value in self.REPLY.items() if name != "answer"}
        self.assertEqual(self.searched(rows, want="rows")[0], rows, "rows: no member (the control)")

    def test_an_answer_member_of_no_release_is_response_invalid_and_a_later_ones_is_taken(self):
        """an answer without what both its forms hold, or one of another type: response_invalid; a member, a want, a resting row or a form no
        release had: handed back as it came"""
        member = self.REPLY["answer"]
        for what, other in (
            ("no want", {name: value for name, value in member.items() if name != "want"}), ("no steps", {name: value for name, value in member.items() if name != "steps"}),
            ("a want of no text", {**member, "want": 1}), ("a reasoned of no boolean", {**member, "reasoned": "yes"}), ("no object", "TEST"),
        ):
            with self.assertRaises(GenesysBrainError, msg=what) as raised:
                self.searched({**self.REPLY, "answer": other})
            self.assertEqual((raised.exception.code, raised.exception.status), ("response_invalid", None), what)
        for what, other in (
            ("a member more", {**member, "clear": "TEST"}), ("another want", {**member, "want": "summary"}),
            ("a resting row of a form more", {**member, "restsOn": [{"conversationId": "TEST"}]}),
            ("a partial read of another tool", {**member, "partialReads": [{"step": 1, "tool": "answer", "why": "cut"}]}),
            ("a form more", {"want": "answer", "reasoned": False, "steps": 0, "later": {"text": "TEST"}}),
        ):
            self.assertEqual(self.searched({**self.REPLY, "answer": other})[0], {**self.REPLY, "answer": other}, what)


# ------------------------------------------------------------------ the anchor, and a sealed request


def jwk_of(private_key):
    numbers = private_key.public_key().public_numbers()
    return {"kty": "EC", "crv": "P-256", "x": encode_base64url(numbers.x.to_bytes(32, "big")), "y": encode_base64url(numbers.y.to_bytes(32, "big"))}


def signed(private_key, body):
    """A gbkey/1 document: the canonical JSON of its body, and the root's ES256 signature over its bytes."""
    payload = canonical_json(body).encode("utf-8")
    r, s = decode_dss_signature(private_key.sign(payload, ec.ECDSA(hashes.SHA256())))
    return encode_base64url(payload) + "." + encode_base64url(r.to_bytes(32, "big") + s.to_bytes(32, "big"))


class TestMasker:
    """TEST MATERIAL ONLY: a main root and a recovery root of the suite's, and the masker's keys they certify, in memory."""

    def __init__(self):
        self.root = ec.generate_private_key(ec.SECP256R1())
        self.recovery = ec.generate_private_key(ec.SECP256R1())
        self.root_kid = thumbprint(jwk_of(self.root))
        self.recovery_kid = thumbprint(jwk_of(self.recovery))
        self.anchor = {"principal": [{"kid": self.root_kid, "jwk": jwk_of(self.root)}], "recovery": [{"kid": self.recovery_kid, "jwk": jwk_of(self.recovery)}]}
        self.keys = {}

    def certificate(self, ver, use="ingress-p256", env="dev", exp=None, min_ver=1, nbf=None):
        key = ec.generate_private_key(ec.SECP256R1())
        kid = thumbprint(jwk_of(key))
        self.keys[kid] = key
        now_s = NOW_MS // 1000
        body = {
            "typ": "gbkey/1", "iss": self.root_kid, "env": env, "use": use, "kid": kid, "pub": jwk_of(key), "ver": ver, "min_ver": min_ver,
            "nbf": now_s - 86400 if nbf is None else nbf, "exp": now_s + 86400 if exp is None else exp, "replaces": None,
        }
        return signed(self.root, body), kid

    def revocation(self):
        return signed(self.recovery, {"typ": "gbkey-revocation/1", "iss": self.recovery_kid, "revokes": self.root_kid})

    def opened(self, compact):
        """What the masker reads of an envelope: its protected header, and its payload opened with the ingress key it names."""
        protected, encrypted_key, iv, ciphertext, tag = compact.split(".")
        header = json.loads(decode_base64url(protected))
        shared = self.keys[header["kid"]].exchange(ec.ECDH(), ec_public_key_of(header["epk"]))
        plaintext = AESGCM(concat_kdf(shared)).decrypt(decode_base64url(iv, 12), decode_base64url(ciphertext) + decode_base64url(tag, 16), protected.encode("ascii"))
        return header, json.loads(unpadded(plaintext))


class Store:
    """An anchor's hot state kept by the suite: what was loaded, and each snapshot saved."""

    def __init__(self, snapshot=None):
        self.snapshot = snapshot
        self.saved = []

    def load(self):
        return self.snapshot

    def save(self, snapshot):
        self.saved.append(snapshot)


ACCEPTED = {"status": "Accepted", "jobId": JOB_ID, "state": "queued", "repeated": False}
INGEST = f"/v1/projects/{PROJECT_ID}/spaces/{SPACE_ID}/memories"


def masker_transport(document, *answers):
    """The core of the suite's: the masker's certificates at their route, the answers given at every other, in their order."""
    recorder = Recorder(*answers)

    def transport(request):
        if request.url.endswith("/v1/masker/certificates"):
            transport.certificates += 1
            return answer(200, document)
        return recorder(request)

    transport.certificates = 0
    transport.recorder = recorder
    return transport


def nested_text(levels):
    """A JSON text `levels` lists deep, its own the first."""
    return "[" * levels + "]" * levels


class CallersStack(unittest.TestCase):
    """@lesson -- red with a text of the core's parsed before its depth is read (within_depth). Observe the parser even where
    it has room to finish: a refusal after parsing is too late. Also read an answer at the bound on a small thread."""

    def refused(self, work):
        """The code `work` is refused with, or None: a GenesysBrainError's, a ReplyRefused's or an AnchorRefused's."""
        try:
            work()
        except (GenesysBrainError, ReplyRefused, AnchorRefused) as error:
            return error.code
        return None

    def deep(self, levels):
        """An answer in clear, a reply's body and a reply's plaintext, each `levels` deep, and a certificate's payload: the codes."""
        client, _ = client_of(Recorder(answer(200, nested_text(levels).encode("utf-8"))), API_KEY)
        certificate = f"{encode_base64url(nested_text(min(levels, 1_000)).encode('utf-8'))}.{encode_base64url(bytes(64))}"
        forbidden = {nested_text(levels), nested_text(min(levels, 1_000))}
        loads = json.loads

        def checked(text, *args, **kwargs):
            if text in forbidden:
                self.fail("a text past its depth bound reached the JSON parser")
            return loads(text, *args, **kwargs)

        with unittest.mock.patch.object(json, "loads", checked):
            return [self.refused(lambda: client.get_job(**JOB_INPUTS)), self.refused(lambda: open_reply(nested_text(levels), None, "search", "")),
                    self.refused(lambda: SearchAnswers.searched(self, nested_text(levels))), self.refused(lambda: parse_certificate(certificate))]

    def test_a_recursion_limit_of_100000_and_texts_99000_deep(self):
        previous = sys.getrecursionlimit()
        sys.setrecursionlimit(100_000)
        try:
            codes = self.deep(99_000)
        finally:
            sys.setrecursionlimit(previous)
        self.assertEqual(codes, ["response_invalid", "reply_malformed", "response_invalid", "anchor_malformed"])

    def test_a_caller_nearly_out_of_its_recursion_limit_gets_its_recursion_error(self):
        """@lesson -- red with a RecursionError of the parse read as a verdict on the reply (client.py, _answer_json): a caller left fewer
        frames under its limit than an answer at the bound needs got response_invalid, as if the core had sent one too deep. Once the answer
        has come, with no frame left, then one, then two and so on, it gets Python's RecursionError until it gets the answer, its member more
        taken, and never a refusal. How many it needs is each Python's own: from 3.12 on json parses in C, outside the limit."""
        deep = answer(200, json.dumps({**QUEUED, "deep": json.loads(nested_text(ANSWER_MOST_DEPTH - 1))}).encode("utf-8"))

        def called(left):
            def transport(request):
                least = 1
                while True:
                    try:
                        sys.setrecursionlimit(least)
                        break
                    except RecursionError:
                        least += 1
                sys.setrecursionlimit(least + left)
                return deep

            client, _ = client_of(transport, API_KEY)
            previous = sys.getrecursionlimit()
            try:
                return client.get_job(**JOB_INPUTS) and "taken"
            except RecursionError:
                return "RecursionError"
            except GenesysBrainError as error:
                return error.code
            finally:
                sys.setrecursionlimit(previous)

        ends = [called(left) for left in range(400)]
        self.assertEqual([end for end, _ in itertools.groupby(ends)], ["RecursionError", "taken"])

    def test_a_thread_of_256_kib_and_texts_900_deep_and_at_the_bound(self):
        at_the_bound = next(c for c in VECTORS["documents"] if c["name"].startswith("a page's acceptance nested ANSWER_MOST_DEPTH deep"))
        outcome = []

        def run():
            try:
                outcome.append(self.deep(900))
                Documents.check(self, at_the_bound)
                outcome.append("read at the bound")
            except BaseException as error:  # noqa: BLE001 -- what the thread raised, held to its assertion below
                outcome.append(error)

        previous = threading.stack_size(256 * 1024)
        try:
            thread = threading.Thread(target=run)
            thread.start()
        finally:
            threading.stack_size(previous)
        thread.join()
        self.assertEqual(outcome, [["response_invalid", "reply_malformed", "response_invalid", "anchor_malformed"], "read at the bound"])


class Anchor(unittest.TestCase):
    def test_the_newest_ingress_key_its_revocations_first(self):
        """revocations read first, a certificate of another use skipped, the newest ingress key of those that verify, the state saved"""
        masker = TestMasker()
        old, _ = masker.certificate(1)
        newest, newest_kid = masker.certificate(3)
        middle, _ = masker.certificate(2)
        reply, _ = masker.certificate(1, use="reply-sign-p256")
        store = Store()
        transport = masker_transport({"certificates": [old, reply, newest, middle], "rootRevocations": []}, answer(202, ACCEPTED))
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor, anchor_state=store)
        self.assertEqual(client.ingress_key().kid, newest_kid)
        self.assertEqual(client.ingress_key().kid, newest_kid)
        self.assertEqual(transport.certificates, 1, "read once")
        self.assertEqual(store.saved, [{"minVer": {"dev/ingress-p256": 1, "dev/reply-sign-p256": 1}, "revoked": []}], "the reply-signing key's slot too, as TypeScript's")
        self.assertEqual(client.refresh_certificates().kid, newest_kid)
        self.assertEqual(transport.certificates, 2, "read again on refresh")
        revoked = masker_transport({"certificates": [newest], "rootRevocations": [masker.revocation()]})
        client, _ = client_of(revoked, API_KEY, environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingress_key()
        self.assertEqual(raised.exception.code, "anchor_root_revoked", "the revocation read before the certificate it revokes the root of")

    def test_an_ingress_certificates_refusal_is_the_one_reported(self):
        """every certificate refused: the ingress key's refusal named, never another use's; none at all, anchor_malformed; each with its code's step"""
        masker = TestMasker()
        expired, _ = masker.certificate(1, exp=NOW_MS // 1000 - 1)
        reply, _ = masker.certificate(1, use="reply-sign-p256")
        for order in ([reply, expired], [expired, reply]):
            client, _ = client_of(masker_transport({"certificates": order}), API_KEY, environment="dev", anchor=masker.anchor)
            with self.assertRaises(GenesysBrainError) as raised:
                client.ingress_key()
            self.assertEqual((raised.exception.code, raised.exception.next_step), ("anchor_expired", step_of(raised.exception)))
        client, _ = client_of(masker_transport({"certificates": [reply]}), API_KEY, environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingress_key()
        self.assertEqual((raised.exception.code, raised.exception.next_step), ("anchor_use_mismatch", step_of(raised.exception)))
        client, _ = client_of(masker_transport({"certificates": []}), API_KEY, environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingress_key()
        self.assertEqual((raised.exception.code, raised.exception.next_step), ("anchor_malformed", step_of(raised.exception)))
        client, _ = client_of(masker_transport({"certificates": []}), API_KEY)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST")
        self.assertEqual((raised.exception.code, raised.exception.next_step), ("anchor_missing", step_of(raised.exception)), "no anchor, nothing sealed")
        with self.assertRaises(GenesysBrainError) as raised:
            GenesysBrain(ORIGIN, anchor=masker.anchor)
        self.assertEqual((raised.exception.code, raised.exception.next_step), ("invalid_request", CLIENT_STEPS["option_off_form"]), "an anchor of no environment")

    def test_the_anchor_verifies_at_the_clients_own_clock(self):
        """the masker's certificates verified at the client's own clock, never at one a peer's answer moved: a stale proof's Date
        corrects the proofs' clock alone, the twin of tools/clients/anchor.test.ts's"""
        masker = TestMasker()
        now_s = NOW_MS // 1000
        expired, _ = masker.certificate(1, nbf=1_600_000_000, exp=1_700_000_000)
        valid, _ = masker.certificate(1, exp=now_s + 90 * 86400)
        stale = json.loads(problem(401, "client_proof_stale", "sign_request").body)

        def run(certificate, date):
            """The job read, its first answer client_proof_stale with a Date at `date` (none with None); then the certificates read and
            verified: the anchor's verdict, the clock's correction in days, each proof's iat."""
            answers = ([] if date is None else [answer(401, stale, {"Date": email.utils.formatdate(date / 1000, usegmt=True)})]) + [answer(200, QUEUED)]
            transport = masker_transport({"certificates": [certificate]}, *answers)
            client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
            client.get_job(**JOB_INPUTS)
            iats = [decoded(request.headers["gb-request-proof"].split(".")[1])["iat"] for request in transport.recorder.sent]
            try:
                client.ingress_key()
                verdict = "verified"
            except GenesysBrainError as error:
                verdict = error.code
            return verdict, round(client.clock_offset_ms / 86_400_000), iats

        self.assertEqual((run(expired, None)[0], run(valid, None)[0]), ("anchor_expired", "verified"), "the controls: no answer moved the clock")
        # A Date 1,736 days back, inside the expired certificate's term; one 100 days ahead, past the valid one's. The proofs' clock moved
        # by each -- the core is the judge of a proof's age, and the request is signed again at its second --, the anchor's not.
        back, ahead = 1_650_000_000_000, NOW_MS + 100 * 86_400_000
        moved, forward = run(expired, back), run(valid, ahead)
        self.assertEqual((moved[1:], forward[1:]), ((-1736, [now_s, back // 1000]), (100, [now_s, ahead // 1000])), "the control: the proofs' clock corrected")
        self.assertEqual({"back": moved[0], "ahead": forward[0]}, {"back": "anchor_expired", "ahead": "verified"}, "the certificates verified at the clock a peer's Date moved")

    def test_a_sealed_ingest_retried_with_its_memory_id_and_key_and_sealed_again(self):
        """an ingest sealed to the verified key, its payload the inputs, its memory id minted once and its key once across a 503 and a
        reseal, each try sealed afresh, its envelope's proof over the envelope sent"""
        masker = TestMasker()
        certificate, kid = masker.certificate(1)
        reseal = problem(409, "envelope_stale", "reseal")
        unavailable = problem(503, "masker_unavailable", "retry", retryable=True)
        transport = masker_transport({"certificates": [certificate]}, unavailable, reseal, answer(202, ACCEPTED))
        client, waits = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
        self.assertEqual(client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST: met Ada.", end_user=END_USER), ACCEPTED)
        sent = transport.recorder.sent
        self.assertEqual((len(sent), waits), (3, [500]), "the 503 waited for, from 0.5 s, the reseal at once")
        payloads, epks = [], []
        for request in sent:
            self.assertEqual((request.method, request.url, request.headers["content-type"]), ("POST", ORIGIN + INGEST, "application/jose"))
            header, payload = masker.opened(request.body.decode("ascii"))
            self.assertEqual((header["kid"], header["ws"], header["sp"], header["op"], header["idk"]), (kid, PROJECT_ID, [SPACE_ID], "ingest", request.headers["idempotency-key"]))
            payloads.append(payload)
            epks.append(json.dumps(header["epk"]))
            proof_head, empty, signature = request.headers["gb-envelope-proof"].split(".")
            self.assertEqual(empty, "")
            self.assertEqual(decoded(proof_head), {
                "alg": "ES256", "typ": "gbenv-proof+jws", "kid": API_KEY.client_key.thumbprint, "htu": ORIGIN + INGEST, "eu": sha256_base64url(END_USER.encode("ascii")),
            })
            self.assertTrue(verifies(API_KEY.client_key.public_jwk, f"{proof_head}.{encode_base64url(request.body)}".encode("ascii"), signature))
        self.assertEqual(len({request.headers["idempotency-key"] for request in sent}), 1, "one Idempotency-Key")
        self.assertEqual(len({payload["memoryId"] for payload in payloads}), 1, "one memory id")
        self.assertIsNotNone(CLIENT_MEMORY_ID.fullmatch(payloads[0]["memoryId"]), "of a client's form")
        self.assertEqual(payloads[0], {"content": "TEST: met Ada.", "memoryId": payloads[0]["memoryId"], "zone": payloads[0]["zone"]})
        self.assertEqual({payload["zone"] for payload in payloads}, {time.localtime(NOW_MS // 1000).tm_gmtoff // 60}, "the machine's zone at the call, read once")
        self.assertEqual(len(set(epks)), 3, "each try sealed afresh")
        self.assertNotIn("gb-request-proof", sent[0].headers, "a sealed request carries the envelope's proof alone")

    def test_refresh_certificates_reads_them_again_once(self):
        """refresh_certificates: the certificates read again and verified, the request sealed to the key they now name, once"""
        masker = TestMasker()
        first, _ = masker.certificate(1)
        rotated, rotated_kid = masker.certificate(2)
        documents = [{"certificates": [first]}, {"certificates": [first, rotated]}]
        refresh = problem(409, "ingress_key_rotated", "refresh_certificates")
        recorder = Recorder(refresh, answer(202, ACCEPTED))

        def transport(request):
            if request.url.endswith("/v1/masker/certificates"):
                return answer(200, documents.pop(0))
            return recorder(request)

        client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
        self.assertEqual(client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST"), ACCEPTED)
        self.assertEqual([masker.opened(request.body.decode("ascii"))[0]["kid"] for request in recorder.sent][1], rotated_kid)
        self.assertEqual(documents, [], "read twice")

    def test_a_document_over_the_twins_flow(self):
        """ingest_document: each page one sealed request of the operation's, through genesysbrain_client's flow; a page whose transport
        raises stops the document there, transport_failed, with the stop that resumes it and the pages before it admitted"""
        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        document = "doc_" + "7" * 32
        jobs = [answer(202, {**ACCEPTED, "jobId": "job_" + str(n) * 32, "documentId": document, "version": n - 1}) for n in (1, 2)]
        transport = masker_transport({"certificates": [certificate]}, *jobs)
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
        result = client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST: page one.", "TEST: page two."], source_doc="pdf_0123456789abcdef")
        self.assertIsInstance(result, DocumentIngested)
        self.assertEqual([page.job_id for page in result.pages], ["job_" + "1" * 32, "job_" + "2" * 32])
        self.assertEqual([(page.document_id, page.version) for page in result.pages], [(document, 0), (document, 1)], "the document and the version each 202 named, 0 overtaken")
        provenance = [masker.opened(request.body.decode("ascii"))[1]["provenance"] for request in transport.recorder.sent]
        self.assertEqual([p["pageNumber"] for p in provenance], ["1", "2"])
        failing = masker_transport({"certificates": [certificate]}, jobs[0], ConnectionRefusedError(errno.ECONNREFUSED, "TEST: the transport failed"))
        client, _ = client_of(failing, API_KEY, environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST: page one.", "TEST: page two."])
        stop = raised.exception
        self.assertEqual((stop.code, stop.action, stop.status, stop.exhausted), ("transport_failed", "retry", None, False), "the second page's transport")
        self.assertEqual((stop.document["page"], [p["number"] for p in stop.document["ingested"]], len(failing.recorder.sent)), (2, [1], 2), "where it stopped, for resume")

    def test_a_page_naming_an_end_user_is_refused_before_any_request(self):
        """@lesson -- red with the pages read after the certificates, or an end user dropped from a page or a stop: a page of a subclass
        naming one, a field of any form or an attribute it inherits, a text's too, sent as the app's own; the call and a stop take none"""

        @dataclasses.dataclass(frozen=True)
        class Scoped(DocumentPage):
            end_user: str = "TEST-user-42"

        class Inherited(DocumentPage):
            end_user = END_USER

        @dataclasses.dataclass(frozen=True)
        class Labelled(DocumentPage):
            label: str = "TEST label"

        class Camel(DocumentPage):
            endUser = END_USER

        class Text(str):
            end_user = END_USER

        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        # A field of a subclass by its place among the page's fields; an end user read as an attribute by the name the SDK reads it under.
        field = "ingest_document's page at place 1, from 0: its field at place 4, from 0, is none a page takes"
        pages = ((Scoped("TEST synthetic page."), field), (Scoped("TEST synthetic page.", end_user=END_USER), field),
                 (Inherited("TEST synthetic page."), "a page of ingest_document takes no end_user"), (Labelled("TEST synthetic page."), field),
                 (Camel("TEST synthetic page."), "a page of ingest_document takes no endUser"), (Text("TEST synthetic page."), "a page of ingest_document takes no end_user"),
                 (DocumentPage(Text("TEST synthetic page.")), "a page of ingest_document takes no end_user"))
        for page, detail in pages:
            transport = masker_transport({"certificates": [certificate]}, answer(202, ACCEPTED))
            client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
            with self.assertRaises(GenesysBrainError) as raised:
                client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST page one.", page])
            error = raised.exception
            self.assertEqual((error.code, error.action, error.detail), ("invalid_request", "fix_request", detail))
            self.assertEqual((transport.certificates, transport.recorder.sent), (0, []), f"{type(page).__name__}: nothing read, nothing sent")
            self.assertNotIn(END_USER, str(error))
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST page one."], end_user=END_USER)
        self.assertEqual(raised.exception.detail, "ingestDocument's member at place 3, from 0, is none it takes", "by its place, never Python's TypeError")
        self.assertEqual((transport.certificates, transport.recorder.sent), (0, []), "an end user beside the pages: nothing read, nothing sent")
        stop = {"sourceDoc": "pdf_" + "0" * 16, "version": None, "closes": None, "page": 1, "memoryId": "0" * 32, "idempotencyKey": str(uuid.uuid4()),
                "attempts": 1, "ingested": [], "end_user": END_USER}
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST page one."], resume=stop)
        self.assertEqual(raised.exception.detail, "ingestDocument's stop: its member at place 8, from 0, is none a stop takes")
        self.assertEqual((transport.certificates, transport.recorder.sent), (0, []), "an end user beside a stop: nothing read, nothing sent")

    def test_a_stop_given_back_is_held_once_and_to_its_own_members(self):
        """@lesson -- red with a stop given back read again after its check, or with its own members alone not held: a stop of no
        mapping, an admitted page naming an end user, and pages of no list resumed past the checks; a member read twice sent another id"""
        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        memory_id, other_id, key = "0" + "1" * 31, "0" + "2" * 31, str(uuid.uuid4())
        stop = {"sourceDoc": "pdf_" + "0" * 16, "version": None, "closes": None, "page": 1, "memoryId": memory_id, "idempotencyKey": key,
                "attempts": 1, "ingested": []}

        class Duck:
            def __init__(self, members):
                self.members = members

            def __getitem__(self, name):
                return self.members[name]

            def get(self, name, default=None):
                return self.members.get(name, default)

            def __contains__(self, name):
                return name in self.members

            def __iter__(self):
                return iter(self.members)

        class Pages(collections.abc.Sequence):
            def __getitem__(self, index):
                return ["TEST one.", "TEST two."][index]

            def __len__(self):
                return 2

        admitted = {**stop, "page": 2, "ingested": [{"number": 1, "memoryId": other_id, "idempotencyKey": str(uuid.uuid4()), "jobId": JOB_ID,
                                                     "repeated": False, "attempts": 1, "end_user": END_USER}]}
        refused = ((Duck(dict(stop)), ["TEST one."], "a stop of ingest_document is a mapping, as the SDK gives it"),
                   (admitted, ["TEST one.", "TEST two."], "ingestDocument's stop, its page admitted at place 0, from 0: its member at place 6, from 0, is none such a page takes"),
                   (stop, Pages(), "a document is one page at least"))
        for given, pages, detail in refused:
            transport = masker_transport({"certificates": [certificate]}, answer(202, ACCEPTED))
            client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
            with self.assertRaises(GenesysBrainError) as raised:
                client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=pages, resume=given)
            self.assertEqual((raised.exception.code, raised.exception.detail), ("invalid_request", detail))
            self.assertEqual((transport.certificates, transport.recorder.sent), (0, []), f"{detail}: nothing read, nothing sent")

        class Counted(collections.abc.Mapping):
            """A stop whose memory id reads as the stop's the first time, and as another valid id after."""
            reads = 0

            def __getitem__(self, name):
                if name == "memoryId":
                    type(self).reads += 1
                    return memory_id if type(self).reads == 1 else other_id
                return stop[name]

            def __iter__(self):
                return iter(stop)

            def __len__(self):
                return len(stop)

        jobs = [answer(202, {**ACCEPTED, "jobId": "job_" + str(n) * 32}) for n in (1, 2)]
        transport = masker_transport({"certificates": [certificate]}, *jobs)
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
        client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST one.", "TEST two."], resume=Counted())
        sent = [masker.opened(request.body.decode("ascii"))[1]["memoryId"] for request in transport.recorder.sent]
        self.assertEqual((Counted.reads, sent[0]), (1, memory_id), "the stop read once, its page sent under the memory id checked")

    def test_a_documents_pages_are_held_once_and_sent_as_held(self):
        """@lesson -- red with the pages read again after they were held: a list that gives one page the first time it is read and
        another after sent a page no check had read"""

        class Shifting(list):
            reads = 0

            def __iter__(self):
                type(self).reads += 1
                return iter(["TEST page one."] if type(self).reads == 1 else ["TEST another page."])

        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        transport = masker_transport({"certificates": [certificate]}, answer(202, ACCEPTED))
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
        client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=Shifting(["TEST page one."]))
        self.assertEqual([masker.opened(request.body.decode("ascii"))[1]["content"] for request in transport.recorder.sent], ["TEST page one."])


# How long a lesson waits for a thread a save waits for before it reads the wait as a stall: past any run's, and waited out only by one.
STALL_S = 10


class WholeStore:
    """An anchor's hot state kept by the suite as a caller's store may keep it: the snapshot saved last, written whole."""

    def __init__(self):
        self.snapshot = None

    def load(self):
        return self.snapshot

    def save(self, snapshot):
        self.snapshot = snapshot


class OneProcessSaves(unittest.TestCase):
    """@lesson -- red with a client's save of the anchor's state held by its own lock alone (client.py, _took): two clients of one process
    on two threads sharing a store that writes whole, the one served version 2 reading the store for its save before the other saves a
    rotation to version 3, and writing after it, put the floor back to 2. The saves of one process are one at a time: the floor stays 3."""

    def test_two_clients_on_two_threads_keep_the_floor_a_rotation_raised(self):
        masker = TestMasker()
        newer, _ = masker.certificate(3, min_ver=3)
        older, _ = masker.certificate(2, min_ver=2)
        read, asked = threading.Event(), threading.Event()
        loads = []

        class Stale(WholeStore):
            """Written whole; its second read on the older client's thread, its save's, taken before the other client's call and handed
            after it ended, the wait bounded where that call waits on the save."""

            def load(self):
                held = self.snapshot
                if threading.current_thread().name == "older":
                    loads.append(held)
                    if len(loads) == 2:
                        read.set()
                        asked.wait(STALL_S)
                return held

        store = Stale()

        def made(certificate):
            return client_of(masker_transport({"certificates": [certificate]}), API_KEY, environment="dev", anchor=masker.anchor, anchor_state=store)[0]

        x, y = made(older), made(newer)
        threads = [threading.Thread(target=x.ingress_key, name="older"), threading.Thread(target=lambda: read.wait(STALL_S) and (y.ingress_key(), asked.set()), name="newer")]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertTrue(read.is_set(), "the control: the older client's save read the store before the other's")
        self.assertEqual(store.snapshot["minVer"]["dev/ingress-p256"], 3, "the floor the rotation raised, kept")
        with self.assertRaises(GenesysBrainError) as raised:
            made(older).ingress_key()
        self.assertEqual(raised.exception.code, "anchor_rollback")

    def test_a_store_whose_save_asks_a_client_of_the_process_ends(self):
        """@lesson -- red with the saves held by a lock no thread takes twice (client.py, _STATE_SAVES): a store whose save asks another
        client of the process for its ingress key, on the same thread, waited on itself for ever. In a process of its own, so that a
        wait for ever holds no lock of this one's: it ends, both states saved."""
        child = (
            "import sys\n"
            f"sys.path.insert(0, {HERE!r})\n"
            "import sdk_test as s\n"
            "masker = s.TestMasker()\n"
            "newer, _ = masker.certificate(3, min_ver=3)\n"
            "stores = [s.WholeStore(), s.WholeStore()]\n"
            "made = lambda store: s.client_of(s.masker_transport({'certificates': [newer]}), s.API_KEY, environment='dev', anchor=masker.anchor, anchor_state=store)[0]\n"
            "other = made(stores[1])\n"
            "class Asking(s.WholeStore):\n"
            "    def save(self, snapshot):\n"
            "        super().save(snapshot)\n"
            "        if stores[1].snapshot is None:\n"
            "            other.ingress_key()\n"
            "stores[0] = Asking()\n"
            "made(stores[0]).ingress_key()\n"
            "print([store.snapshot['minVer']['dev/ingress-p256'] for store in stores])\n"
        )
        with tempfile.TemporaryDirectory() as folder:
            script = os.path.join(folder, "asking.py")
            with open(script, "w", encoding="utf-8") as file:
                file.write(child)
            confinement = os.path.join(HERE, "..", "..", "..", "tools", "tests", "confinement.py")
            try:
                ran = subprocess.run([sys.executable, "-I", "-B", confinement, script], capture_output=True, text=True, timeout=30)
            except subprocess.TimeoutExpired:
                self.fail("the save that asked another client waited on itself past 30 s")
        self.assertEqual((ran.returncode, ran.stdout.strip()), (0, "[3, 3]"), ran.stderr[-2000:])

    def joined(self, asking, then):
        """A store whose first save runs `asking` on a thread of its own and joins it, as a store may wait for a thread that asks a
        client; the thread's end, or None where it was still waiting past STALL_S, kept in `then`."""

        class Joining(WholeStore):
            def save(self, snapshot):
                super().save(snapshot)
                if not then:
                    done = []
                    thread = threading.Thread(target=lambda: done.append(asking()), daemon=True)
                    thread.start()
                    thread.join(STALL_S)
                    then.append(done[0] if done else None)

        return Joining()

    def test_a_store_whose_save_waits_for_another_thread_asking_a_client_ends(self):
        """@lesson -- red with a client's save made under the locks it takes a document by (client.py, _took): a store whose save waits
        for a thread asking a client of the process -- another, on the lock of the process's saves, or the same one, on its directory's
        lock -- waited for ever. Each ends, the other thread's state saved by the save at work, no call waiting on it."""
        masker = TestMasker()
        newer, _ = masker.certificate(3, min_ver=3)

        def made(store):
            return client_of(masker_transport({"certificates": [newer]}), API_KEY, environment="dev", anchor=masker.anchor, anchor_state=store)[0]

        for same in (False, True):
            with self.subTest(same=same):
                then, others = [], WholeStore()
                first = [None]
                other = None if same else made(others)
                store = self.joined(lambda: (first[0] if same else other).certificates(), then)
                first[0] = made(store)
                first[0].certificates()
                self.assertTrue(isinstance(then[0], dict), "the thread a save waited for ended")
                held = [store] if same else [store, others]
                self.assertEqual([s.snapshot["minVer"]["dev/ingress-p256"] for s in held], [3] * len(held), "each state saved")

    def test_a_save_that_fails_is_raised_by_its_own_thread_alone(self):
        """@lesson -- red with a save that fails raised by the call that makes it whatever thread left the snapshot (client.py,
        _StateSaves): the store of a thread's client, full, failed the call of another thread's client that saved for it. That call
        ends; a call whose own save fails raises it, the control."""
        masker = TestMasker()
        newer, _ = masker.certificate(3, min_ver=3)

        class Full(WholeStore):
            def save(self, snapshot):
                raise OSError(errno.ENOSPC, "TEST: no room left")

        def made(store):
            return client_of(masker_transport({"certificates": [newer]}), API_KEY, environment="dev", anchor=masker.anchor, anchor_state=store)[0]

        then = []
        other = made(Full())
        store = self.joined(lambda: other.certificates(), then)
        made(store).certificates()
        self.assertTrue(isinstance(then[0], dict), "the other thread's call ended, its save left to this one")
        self.assertEqual(store.snapshot["minVer"]["dev/ingress-p256"], 3, "this call's own state saved")
        with self.assertRaises(OSError):
            made(Full()).certificates()

    def test_a_save_interrupted_is_raised_and_the_next_takes_saved(self):
        """@lesson -- red with the saves' turn left taken by an interrupt (client.py, _StateSaves.drain): a store whose save a person's
        Ctrl-C interrupted, a KeyboardInterrupt no `except Exception` catches, left every later drain of the process returning at once,
        no floor a rotation raised saved again. The call raises it; the next take's snapshot is saved."""
        masker = TestMasker()
        newer, _ = masker.certificate(3, min_ver=3)

        class Interrupted(WholeStore):
            """Written whole; its first save interrupted."""

            def __init__(self):
                super().__init__()
                self.saves = 0

            def save(self, snapshot):
                self.saves += 1
                if self.saves == 1:
                    raise KeyboardInterrupt
                super().save(snapshot)

        store = Interrupted()

        def drained():
            """A snapshot this lesson leaves in the process's saves saved here, its interrupt caught: no later lesson meets it."""
            with contextlib.suppress(KeyboardInterrupt):
                genesysbrain.client._STATE_SAVES.drain()

        self.addCleanup(drained)
        client = client_of(masker_transport({"certificates": [newer]}), API_KEY, environment="dev", anchor=masker.anchor, anchor_state=store)[0]
        with self.assertRaises(KeyboardInterrupt):
            client.certificates()
        self.assertEqual((store.saves, store.snapshot), (1, None), "the control: its save interrupted, nothing written")
        client.certificates()
        self.assertEqual(None if store.snapshot is None else store.snapshot["minVer"]["dev/ingress-p256"], 3, "the next take's snapshot saved")


def sealed_zones(instant_ms):
    """A memory's write and a chat turn sealed by the SDK at an instant, in the time zone this process runs in, on the suite's scripted
    transport: the write's payload's zone and the turn's header's, opened as the masker opens them."""
    refused = {"type": "/problems/conversation_not_found", "title": "No conversation", "status": 404, "code": "conversation_not_found", "action": "none", "retryable": False}
    script = Script([{"status": 202, "headers": {"content-type": "application/json"}, "body": ACCEPTED},
                     {"status": 404, "headers": {"content-type": "application/problem+json"}, "body": refused}])
    client = GenesysBrain(ORIGIN, credential=API_KEY, transport=script, now=lambda: instant_ms, sleep=lambda _ms: None, random=lambda: 0,
                          environment=SEALING["environment"], anchor=SEALING["anchor"])
    client.ingest_memory(project_id=PROJECT_ID, space_id=SPACE_ID, content="TEST: I visited the depot yesterday.")
    with contextlib.suppress(GenesysBrainError):
        client.send_message(project_id=PROJECT_ID, space_id=SPACE_ID, conversation_id="conv_" + "0a" * 12, want="rows", text="TEST: what did I do yesterday?")
    (_, write), (turn, _) = (opened(request.body.decode("ascii")) for request in script.sent)
    return {"write": write.get("zone"), "turn": turn.get("zone")}


class Zones(unittest.TestCase):
    """@lesson -- red with the SDK sending no zone (client.py, call, _zone_at): none in either; red with the offset's sign turned: Tokyo's
    -540; red with the zone read at the machine's clock, not the call's instant: Los Angeles's summer its winter's, or the other way."""

    def test_the_machines_zone_at_the_instant_of_a_write_and_a_turn_in_a_child_of_another_zone(self):
        """The SDK run as a child process in another time zone, the write's payload's zone and the turn's header's that zone's offset at the
        call's instant: Tokyo, Los Angeles in winter and in summer, Kiritimati, UTC-12 and UTC."""
        child = (
            "import json, sys\n"
            f"sys.path.insert(0, {HERE!r})\n"
            "import sdk_test as s\n"
            "print(json.dumps(s.sealed_zones(int(sys.argv[1]))))\n"
        )
        winter, summer = 1800014400000, 1805544000000
        with tempfile.TemporaryDirectory() as folder:
            script = os.path.join(folder, "zones.py")
            with open(script, "w", encoding="utf-8") as file:
                file.write(child)
            confinement = os.path.join(HERE, "..", "..", "..", "tools", "tests", "confinement.py")
            for tz, instant, zone in (("Asia/Tokyo", winter, 540), ("America/Los_Angeles", winter, -480), ("America/Los_Angeles", summer, -420),
                                      ("Pacific/Kiritimati", winter, 840), ("Etc/GMT+12", winter, -720), ("UTC", winter, 0)):
                ran = subprocess.run([sys.executable, "-I", "-B", confinement, script, str(instant)], env={"TZ": tz}, capture_output=True, text=True, timeout=60)
                self.assertEqual(ran.returncode, 0, ran.stderr[-2000:])
                self.assertEqual(json.loads(ran.stdout), {"write": zone, "turn": zone}, f"{tz} at {instant}")


class DatesAsFetchReadsThem(unittest.TestCase):
    """@lesson -- red with a Date read in the caller's time zone, or a field's last line kept alone (client.py, _date_ms and _fields): each
    case of a Date gives the correction it gives under UTC under two zones more, and a Date sent on two lines, joined as fetch's Headers
    joins them, corrects nothing, where the last line kept alone moved Python's clock and TypeScript's not."""

    def test_each_case_of_a_date_under_two_zones_more(self):
        cases = [case for case in VECTORS["retries"] if " Date" in case["name"]]
        zone = os.environ.get("TZ")
        try:
            for tz in ("America/Los_Angeles", "Asia/Kolkata"):
                os.environ["TZ"] = tz
                time.tzset()
                for case in cases:
                    with self.subTest(tz=tz, case=case["name"]):
                        Behaviour.check(self, case)
        finally:
            if zone is None:
                os.environ.pop("TZ", None)
            else:
                os.environ["TZ"] = zone
            time.tzset()

    def test_a_date_of_digits_not_asciis_corrects_nothing(self):
        """a transport that hands a header decoded as UTF-8: a Date of Arabic-Indic digits, which fetch's Latin-1 never reads as digits"""
        stale = problem_of(401, "client_proof_stale", "sign_request", False)
        recorder = Recorder(answer(401, stale, {"Date": "Fri, \u0661\u0665 Jan 2027 08:02:00 GMT"}))
        client, _ = client_of(recorder, API_KEY, retries=0)
        with self.assertRaises(GenesysBrainError):
            client.get_job(**JOB_INPUTS)
        self.assertEqual((len(recorder.sent), client.clock_offset_ms), (1, 0))

    def test_a_date_on_two_lines_corrects_nothing(self):
        ahead = datetime.datetime.fromtimestamp(NOW_MS / 1000 + 120, datetime.timezone.utc)
        day = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")[ahead.weekday()]
        month = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")[ahead.month - 1]
        date = f"{day}, {ahead.day:02d} {month} {ahead.year} {ahead.hour:02d}:{ahead.minute:02d}:{ahead.second:02d} GMT"
        stale = json.dumps(problem_of(401, "client_proof_stale", "sign_request", False)).encode("utf-8")
        sent = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802 -- the standard library's name
                sent.append(self.path)
                self.send_response_only(401)
                for _ in range(2):
                    self.send_header("Date", date)
                self.send_header("Content-Type", "application/problem+json")
                self.send_header("Content-Length", str(len(stale)))
                self.end_headers()
                self.wfile.write(stale)

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(lambda: (server.shutdown(), server.server_close(), thread.join()))
        client = GenesysBrain(ORIGIN, credential=API_KEY, connect=f"http://127.0.0.1:{server.server_address[1]}", now=lambda: NOW_MS, retries=0, sleep=lambda wait: None)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        self.assertEqual((raised.exception.code, len(sent), client.clock_offset_ms), ("client_proof_stale", 1, 0), "no correction, one request")


class AnchorState(unittest.TestCase):
    """@lesson -- red with the store read once, when the client was made, and its state saved whole after a verification: a client made
    before another saved a higher floor verified over its old state and put the floor back. It reads what the store holds before it
    verifies, and saves the merge of the store's and its own."""

    def made(self, masker, store, *certificates):
        return client_of(masker_transport({"certificates": list(certificates)}), API_KEY, environment="dev", anchor=masker.anchor, anchor_state=store)[0]

    def test_a_client_reads_its_store_at_its_takes_never_at_its_making(self):
        """@lesson -- red with the store read when the client is made (client.py, GenesysBrain): every take reads it before it verifies,
        so that read is one more, as the TypeScript twin's"""
        masker = TestMasker()
        newer, _ = masker.certificate(3, min_ver=3)

        class Counted(WholeStore):
            loads = 0

            def load(self):
                self.loads += 1
                return super().load()

        store = Counted()
        client = self.made(masker, store, newer)
        self.assertEqual(store.loads, 0, "none at its making")
        client.ingress_key()
        self.assertGreater(store.loads, 0, "the control: read at its take")

    def test_a_client_made_before_another_saved_refuses_the_older_version(self):
        """A and B made; A verifies version 3 and saves; B, served version 2, refuses it as a rollback; the floor stays 3, a third client refuses it"""
        masker = TestMasker()
        newer, _ = masker.certificate(3, min_ver=3)
        older, _ = masker.certificate(2, min_ver=2)
        store = WholeStore()
        a, b = self.made(masker, store, newer), self.made(masker, store, older)
        a.ingress_key()
        self.assertEqual(store.snapshot["minVer"]["dev/ingress-p256"], 3, "A saved its floor")
        with self.assertRaises(GenesysBrainError, msg="B, made before A saved, accepted version 2") as raised:
            b.ingress_key()
        self.assertEqual(raised.exception.code, "anchor_rollback")
        self.assertEqual(store.snapshot["minVer"]["dev/ingress-p256"], 3, "the floor B leaves")
        with self.assertRaises(GenesysBrainError) as third:
            self.made(masker, store, older).ingress_key()
        self.assertEqual(third.exception.code, "anchor_rollback")

    def test_a_save_landing_while_a_client_verifies_is_kept(self):
        """another's save landing while a client verifies, after the client read the store: kept, the client saving the merge of what
        the store holds when it saves"""
        masker = TestMasker()
        older, _ = masker.certificate(2, min_ver=2)

        class Landing(WholeStore):
            """A store that writes whole; its next read, once `landing` is set, returns what it held, then the other's save lands."""

            landing = None

            def load(self):
                read, land = self.snapshot, self.landing
                self.landing = None
                if land is not None:
                    land()
                return read

        store = Landing()
        b = self.made(masker, store, older)
        store.landing = lambda: setattr(store, "snapshot", {"minVer": {"dev/ingress-p256": 3}, "revoked": []})
        self.assertEqual(len(b.ingress_key().kid), 43, "B read the store before the other's save: it verifies version 2 over what it read")
        self.assertIsNone(store.landing, "the other's save landed while B verified")
        self.assertEqual(store.snapshot["minVer"]["dev/ingress-p256"], 3, "B's save kept the floor that landed")
        with self.assertRaises(GenesysBrainError) as raised:
            self.made(masker, store, older).ingress_key()
        self.assertEqual(raised.exception.code, "anchor_rollback")

    def test_the_control_a_single_run_saves_and_a_later_one_refuses(self):
        """the control: one client saves version 3's floor; a later one refuses version 2, and verifies version 3 again"""
        masker = TestMasker()
        newer, _ = masker.certificate(3, min_ver=3)
        older, _ = masker.certificate(2, min_ver=2)
        store = WholeStore()
        self.made(masker, store, newer).ingress_key()
        with self.assertRaises(GenesysBrainError) as raised:
            self.made(masker, store, older).ingress_key()
        self.assertEqual(raised.exception.code, "anchor_rollback")
        self.assertEqual(len(self.made(masker, store, newer).ingress_key().kid), 43)


# ------------------------------------------------------------------ a refusal of the core's, read and printed


SIX_ERRORS = {"code": "UPPER INVALID", "action": "unlisted_action", "retryable": "yes", "status": "400", "title": 17}


def canary():
    """A TEST bearer of an API key's form, made for the run: what the suite looks for on every output."""
    return "gbk_TEST" + encode_base64url(os.urandom(30))


def problem_of(status, code, action, retryable=False, **extra):
    return {"type": f"/v1/problems/{code}", "title": code, "status": status, "code": code, "action": action, "retryable": retryable, **extra}


def reflecting(bearer):
    """A valid 401 that quotes the bearer: in its detail, its title, an issue's message, its instance and a member of its own."""
    return problem_of(
        401, "credential_invalid", "reauthenticate", title=f"TEST credential {bearer} refused", detail=f"TEST: the credential {bearer} is not valid here",
        instance=f"/v1/credentials/current?token={bearer}", issues=[{"path": "/token", "code": "TEST", "message": f"TEST {bearer}"}], echo={"bearer": bearer},
    )


class Reflector:
    """A transport of the suite's that answers each request with the problem `problem_for` makes of the bearer it carried."""

    def __init__(self, problem_for):
        self.problem_for = problem_for
        self.sent = []

    def __call__(self, request):
        self.sent.append(request)
        bearer = request.headers.get("authorization", "").removeprefix("Bearer ")
        # The request's id the core answers with, a header, quoting it too.
        return answer(401, self.problem_for(bearer), {"GB-Request-Id": f"req_{bearer}"})


def printed_forms(error):
    """Every form of a refusal a program or a person reads: repr, str, the traceback, the attributes, to_problem."""
    return {
        "repr": repr(error), "str": str(error), "traceback": "".join(traceback.format_exception(error)), "detail": str(error.detail), "title": str(error.title),
        "problem": json.dumps(error.problem), "to_problem": json.dumps(error.to_problem()), "request_id": str(error.request_id), "vars": repr(vars(error)),
    }


class Problems(unittest.TestCase):
    """@lesson -- red with a problem taken as soon as its code and action are strings, or with the peer's detail put whole into the
    exception's str, repr and to_problem: a credential it quotes printed with it. A problem is read as the TypeScript SDK reads one
    (tools/clients/problems.test.ts)."""

    def call(self, transport, credential=API_KEY, retries=3):
        client, _ = client_of(transport, credential, retries=retries)
        with self.assertRaises(GenesysBrainError) as raised:
            client.get_job(**JOB_INPUTS)
        return raised.exception

    def test_the_controls(self):
        """a valid answer taken, an empty one refused; a valid problem read as its code and action, a code no table names among them"""
        self.assertEqual(len(validate(SIX_ERRORS, SCHEMAS["Problem"], RESOLVE)), 6, "the probe's control: the six errors found")
        self.assertEqual(validate(problem_of(401, "credential_invalid", "reauthenticate"), SCHEMAS["Problem"], RESOLVE), [])
        client, _ = client_of(Recorder(answer(200, QUEUED)), API_KEY)
        self.assertEqual(client.get_job(**JOB_INPUTS), QUEUED)
        self.assertEqual(self.call(Recorder(answer(200, {}))).code, "response_invalid")
        read = self.call(Recorder(answer(401, problem_of(401, "credential_invalid", "reauthenticate"))))
        self.assertEqual((read.code, read.action, read.retryable, read.status), ("credential_invalid", "reauthenticate", False, 401))
        unlisted = self.call(Recorder(answer(403, problem_of(403, "test_unlisted_code", "ask_admin"))))
        self.assertEqual((unlisted.code, unlisted.action, unlisted.status), ("test_unlisted_code", "ask_admin", 403))
        recorder = Recorder(answer(404, problem_of(404, "job_not_found", "retry", True)))
        retried = self.call(recorder)
        self.assertEqual((retried.code, retried.action, retried.exhausted, len(recorder.sent)), ("job_not_found", "retry", True, 4), "read off the answer, never off a list of codes")

    def test_six_schema_errors_are_response_invalid(self):
        """a problem of six schema errors: response_invalid, the client's own, none of its members, sent once"""
        recorder = Recorder(answer(400, SIX_ERRORS))
        error = self.call(recorder)
        self.assertEqual((error.code, error.action, error.retryable, error.status, error.problem, error.exhausted, len(recorder.sent)), ("response_invalid", "none", False, None, None, False, 1))
        for form, text in printed_forms(error).items():
            for member in ("UPPER INVALID", "unlisted_action"):
                self.assertNotIn(member, text, form)

    def test_a_problem_says_the_step_it_carries(self):
        """@lesson -- red with the step of a problem the core answered read off the client's table by its code, never the problem's
        (genesysbrain/client.py, _problem_of): a step the core carries, of a code newer than the client among them, said nowhere; one that
        carries none says its code's by the table, a client's own code none"""
        carried = "TEST: the step the core carries."
        known = self.call(Recorder(answer(404, problem_of(404, "job_not_found", "none", nextStep=carried))))
        newer = self.call(Recorder(answer(409, problem_of(409, "test_newer_code", "fix_request", nextStep=carried))))
        self.assertEqual((known.next_step, known.to_problem()["nextStep"], newer.code, newer.next_step), (carried, carried, "test_newer_code", carried))
        none = self.call(Recorder(answer(404, problem_of(404, "job_not_found", "none"))))
        own = self.call(Recorder(answer(401, problem_of(401, "credential_invalid", "reauthenticate"))))
        self.assertEqual((none.next_step, own.next_step), (PROBLEMS["job_not_found"]["nextStep"], None), "the control: none carried")
        # A document's page refused so: its step the one carried, where the document stopped.
        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        transport = masker_transport({"certificates": [certificate]}, answer(403, problem_of(403, "not_a_member", "ask_admin", nextStep=carried)))
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST: page one.", "TEST: page two."], max_attempts=3)
        self.assertEqual((raised.exception.code, raised.exception.next_step, raised.exception.document["page"]), ("not_a_member", carried, 1))

    def test_a_problem_off_its_declaration_sets_nothing(self):
        """a code off its grammar with a retryable, and a status member not the answer's, are response_invalid, sent once; an answer that
        is no problem is read by its status alone"""
        recorder = Recorder(answer(400, problem_of(400, "Not A Code", "reauthenticate", True)))
        hijack = self.call(recorder)
        self.assertEqual((hijack.code, hijack.action, hijack.status, len(recorder.sent)), ("response_invalid", "none", None, 1))
        recorder = Recorder(answer(503, problem_of(401, "unauthorized", "reauthenticate")))
        mismatch = self.call(recorder)
        self.assertEqual((mismatch.code, mismatch.status, len(recorder.sent)), ("response_invalid", None, 1))
        matched = self.call(Recorder(answer(401, problem_of(401, "unauthorized", "reauthenticate"))))
        self.assertEqual((matched.code, matched.status), ("unauthorized", 401), "the control: at its own status, read")
        recorder = Recorder(answer(503))
        empty = self.call(recorder)
        self.assertEqual((empty.code, empty.action, empty.exhausted, len(recorder.sent)), ("unavailable", "retry", True, 4))
        html = self.call(Recorder(answer(404, b"<html>TEST</html>")))
        self.assertEqual((html.code, html.action, html.status), ("unexpected_answer", "none", 404))

    def test_a_reflected_bearer_is_in_no_printed_form(self):
        """a valid problem quoting the bearer: in no repr, str, traceback, attribute or to_problem, the redaction marked where it was"""
        for held in ("a Secret", "a string"):
            bearer = canary()
            credential = Credential("apiKey", Secret(bearer) if held == "a Secret" else bearer, API_KEY.client_key)
            error = self.call(Reflector(reflecting), credential)
            self.assertEqual((error.code, error.action, error.status), ("credential_invalid", "reauthenticate", 401), held)
            self.assertEqual(validate(reflecting(bearer), SCHEMAS["Problem"], RESOLVE), [], "the control: the reflecting problem holds the schema")
            for form, text in printed_forms(error).items():
                self.assertNotIn(bearer, text, f"{held}: {form}")
            self.assertEqual(error.detail, "TEST: the credential [redacted] is not valid here", "the peer's text kept around the redaction")
            self.assertEqual(sorted(error.problem), ["action", "code", "detail", "instance", "issues", "retryable", "status", "title", "type"], "the declared members alone")
            self.assertIsNone(error.request_id, "the request's id quoting the bearer, of no person request's form, carried by no refusal")

    def test_the_providers_token_is_redacted(self):
        """the identity provider's token a sign-in exchanges is a credential the client knows: a refusal quoting it prints none of it"""
        token = "TEST." + encode_base64url(os.urandom(24)) + ".provider-token"
        recorder = Recorder(answer(400, problem_of(400, "exchange_proof_invalid", "restart_login", detail=f"TEST: {token} was refused")))
        client, _ = client_of(recorder, None, retries=0)
        with self.assertRaises(GenesysBrainError) as raised:
            client.create_session(provider_token=token, nonce_salt="AAECAwQFBgcICQoLDA0ODw", client_key=load_client_key(KEYS["client"]))
        self.assertEqual((raised.exception.code, len(recorder.sent)), ("exchange_proof_invalid", 1), "the control: the exchange sent and refused")
        for form, text in printed_forms(raised.exception).items():
            self.assertNotIn(token, text, form)
        self.assertEqual(raised.exception.detail, "TEST: [redacted] was refused")

    def test_a_page_accepted_off_its_schema_quoting_the_bearer_is_no_acceptance(self):
        """a page answered 202 whose job id quotes the bearer is no acceptance: the document stopped there, response_invalid, its detail
        counting the answer's errors and quoting none of the answer"""
        bearer = canary()
        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        transport = masker_transport({"certificates": [certificate]}, answer(202, {**ACCEPTED, "jobId": bearer}))
        client, _ = client_of(transport, Credential("apiKey", bearer, API_KEY.client_key), environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST: page one.", "TEST: page two."])
        error = raised.exception
        self.assertEqual((error.code, error.action, error.status, error.document["page"], error.document["ingested"]), ("response_invalid", "none", None, 1, []))
        self.assertEqual(error.detail, "ingestMemory 202: an answer off its declared schema, 1 error", "the detail counts the errors, never a member's name or value")
        for form, text in printed_forms(error).items():
            self.assertNotIn(bearer, text, form)

    def test_a_page_accepted_naming_its_document_or_its_version_alone_is_no_acceptance(self):
        """@lesson -- red with a success the document's flow does not take read as a problem (genesysbrain/client.py, ingest_document): the
        program is told that the core refused the page, where it answered one the client cannot read. A page answered 202 that names its
        document or its version alone, or a version below none: the document stopped there, response_invalid, said of the core's answer;
        one that names both, or neither, is an acceptance."""
        document = f"doc_{'0a' * 16}"
        masker = TestMasker()
        certificate, _ = masker.certificate(1)

        def ingested(named):
            transport = masker_transport({"certificates": [certificate]}, answer(202, {**ACCEPTED, **named}))
            client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
            return client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST: page one."])

        for what, named in (("its document alone", {"documentId": document}), ("its version alone", {"version": 1}), ("a version below none", {"documentId": document, "version": -1})):
            with self.assertRaises(GenesysBrainError, msg=what) as raised:
                ingested(named)
            error = raised.exception
            self.assertEqual((error.code, error.action, error.status, error.document["page"], error.document["ingested"]), ("response_invalid", "none", None, 1, []), what)
            self.assertEqual(error.title, "The core's answer does not hold its declared schema", what)
            self.assertEqual(error.detail, "ingestMemory 202: an answer that names its document or its version alone, or one the client cannot read", what)
        for named in ({"documentId": document, "version": 1}, {}):
            page = ingested(named).pages[0]
            self.assertEqual((page.document_id, page.version), (named.get("documentId"), named.get("version")), "the control")

    def test_a_document_stop_holding_a_known_secret_is_redacted(self):
        """a document stopped at a page a caller gave a key the process knows as a secret, a lowercase UUIDv4: the stop holds none of it"""
        bearer = canary()
        key = str(uuid.uuid4())
        Secret(key)
        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        transport = masker_transport({"certificates": [certificate]}, answer(401, problem_of(401, "unauthorized", "reauthenticate")))
        client, _ = client_of(transport, Credential("apiKey", bearer, API_KEY.client_key), environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=[DocumentPage("TEST: page one.", idempotency_key=key)])
        error = raised.exception
        self.assertEqual((error.code, error.document["page"], error.document["idempotencyKey"]), ("unauthorized", 1, "[redacted]"))
        for form, text in printed_forms(error).items():
            self.assertNotIn(key, text, form)
            self.assertNotIn(bearer, text, form)

    def test_a_document_page_refused_off_its_schema_is_refused_once(self):
        """a page refused with a problem off its schema: refused once, response_invalid, where the document stopped -- its retryable read
        by no flow"""
        masker = TestMasker()
        certificate, _ = masker.certificate(1)
        transport = masker_transport({"certificates": [certificate]}, answer(400, problem_of(400, "Not A Code", "reauthenticate", True)))
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=masker.anchor)
        with self.assertRaises(GenesysBrainError) as raised:
            client.ingest_document(project_id=PROJECT_ID, space_id=SPACE_ID, pages=["TEST: page one.", "TEST: page two."], max_attempts=3)
        error = raised.exception
        self.assertEqual((error.code, error.action, error.status, len(transport.recorder.sent)), ("response_invalid", "none", None, 1))
        self.assertEqual((error.document["page"], error.document["ingested"]), (1, []), "the stop kept, to resume from")

    def test_a_secret_an_answer_gave_is_redacted_later(self):
        """a key an issue answered, quoted by the next refusal: redacted"""
        issued = canary()
        body = {
            "keyId": "key_" + "fedcba987654" * 2, "appId": "app_" + "0123456789ab" * 2, "spaces": ["space_" + "00112233aabb" * 2], "operations": ["ingest"],
            "clear": "on_request", "readSpaces": [], "readClear": "forbidden", "clientKeyThumbprint": "A" * 43, "createdAt": "2027-01-15T08:00:00.000Z",
            "apiKey": issued, "secretShown": True, "name": "TEST-key", "expiresAt": None, "replaces": None, "replaceKind": None, "revokedAt": None,
        }
        recorder = Recorder(answer(201, body), answer(409, problem_of(409, "key_already_replaced", "fix_request", detail=f"TEST: {issued} was replaced")))
        client, _ = client_of(recorder, ADMIN, retries=0)
        issue = client.create_key(project_id=PROJECT_ID, app_id=body["appId"], operations=["ingest"], spaces=body["spaces"], client_key=load_client_key(KEYS["next"]))
        self.assertEqual(issue["apiKey"].reveal(), issued, "the control: the answer held the new key")
        with self.assertRaises(GenesysBrainError) as raised:
            client.revoke_key(project_id=PROJECT_ID, key_id=body["keyId"])
        for form, text in printed_forms(raised.exception).items():
            self.assertNotIn(issued, text, form)
        self.assertEqual(raised.exception.detail, "TEST: [redacted] was replaced")


# ------------------------------------------------------------------ a redirect, on a server of the suite's


class Redirect(unittest.TestCase):
    def test_a_redirect_is_never_followed(self):
        """the standard library's transport hands a 302 back as the answer it is, one request reaching the server, through no proxy"""
        seen = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802 -- the standard library's name
                seen.append((self.path, self.headers.get("Authorization") is not None))
                self.send_response(302)
                self.send_header("Location", "http://127.0.0.1:9/elsewhere")
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        proxies = {name: os.environ.get(name) for name in ("http_proxy", "HTTP_PROXY")}
        try:
            os.environ["http_proxy"] = os.environ["HTTP_PROXY"] = "http://127.0.0.1:9"
            client = GenesysBrain(ORIGIN, credential=API_KEY, connect=f"http://127.0.0.1:{server.server_address[1]}", retries=0)
            with self.assertRaises(GenesysBrainError) as raised:
                client.get_job(**JOB_INPUTS)
        finally:
            for name, value in proxies.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value
            server.shutdown()
            server.server_close()
            thread.join()
        self.assertEqual((raised.exception.code, raised.exception.status), ("unexpected_answer", 302))
        self.assertEqual(seen, [(f"/v1/projects/{PROJECT_ID}/jobs/{JOB_ID}", True)], "one request, at the loopback, not at the proxy")


class JobFields(unittest.TestCase):
    def test_a_jobs_fields_off_their_closed_list_are_refused_before_any_request(self):
        """@lesson -- red with a job's fields sent off their closed list (genesysbrain/client.py, fields_refused): the core refused them, a
        request later, where the SDK knew the list -- as the TypeScript SDK holds them (tools/clients/sdk.test.ts)."""
        recorder = Recorder(answer(200, {"jobId": JOB_ID, "state": "queued"}))
        client, _ = client_of(recorder, API_KEY)
        for fields, code in (("body", "unknown_field"), ("state,,jobId", "malformed_parameter")):
            with self.assertRaises(GenesysBrainError) as raised:
                client.get_job(project_id=PROJECT_ID, job_id=JOB_ID, fields=fields)
            self.assertEqual((raised.exception.code, raised.exception.to_problem()["issues"]), ("invalid_request", [{"in": "query", "name": "fields", "code": code}]), fields)
        self.assertEqual(recorder.sent, [], "no request")
        self.assertEqual(client.get_job(project_id=PROJECT_ID, job_id=JOB_ID, fields="state"), {"jobId": JOB_ID, "state": "queued"}, "the control")
        self.assertTrue(recorder.sent[0].url.endswith("?fields=state"))


# TEST MATERIAL ONLY: a frame laid out from docs/architecture/formats/client.md by the suite's own lines -- a tag's value at its family's cap, a
# number's result or a result not defined in its typed fields, a released answer's part after its slots --, and the masker's rendering
# sealed for a request's reply key beside the reply the core encrypts for it, its head signed by a reply-signing key of the suite's masker,
# as packages/seal/src/gbreply.ts seals it.
_PLACES = ("text", "brief", "answer", "steps", "released")
_CODES = ("value", "not_output", "not_held", "undefined", "too_long")
_FROM = ("memory", "knowledge")
_CAPS = {"PERSON": 64, "ORGANIZATION": 128, "LOCATION": 64, "EMAIL": 256, "PHONE": 128, "IDENTIFIER": 128, "DOMAIN": 256, "AMOUNT": 64, "ADDRESS": 128, "DOB": 64, "CARD": 9}
_FAMILIES = {family: {"exit": "on_request"} for family in _CAPS}
CLEAR = {"requested": "app_encrypted.v1", "effective": "app_encrypted.v1", "families": _FAMILIES}
PERSON = "[PERSON_1a2b3c4d5e6f7081]"
AMOUNT = "[AMOUNT_a1b2c3d4e5f60718_1]"
HANDLE = "[RESULT_0f1e2d3c4b5a6978_1]"


def frame_of(sections):
    out = bytearray()
    for section in sections:
        out += bytes([_PLACES.index(section["place"]) + 1]) + section["index"].to_bytes(2, "big") + len(section["slots"]).to_bytes(2, "big")
        for slot in section["slots"]:
            out += bytes([len(slot["tag"])]) + slot["tag"].encode("ascii") + bytes([_CODES.index(slot.get("reason", "value"))])
            if "handle" not in slot:
                value = slot.get("value", "").encode("utf-8")
                cap = _CAPS[re.match(r"\[([A-Z]+)_", slot["tag"]).group(1)]
                out += len(value).to_bytes(2, "big") + value + bytes(cap - len(value))
                continue
            result = slot.get("result")
            out += bytes([1]) + slot["handle"]["of"].to_bytes(4, "big")
            if result is None:
                out += bytes(25)
                continue
            mark = bytes([(None, "yes", "no").index(result["branch"])])
            fields = bytes(16) if "value" not in result else struct.pack(">d", result["value"]) + result["unit"].encode("utf-8").ljust(8, b"\0")
            out += result["unread"].to_bytes(4, "big") + result["all"].to_bytes(4, "big") + fields + mark
        released = section.get("released")
        if released is not None:
            text = released["text"].encode("utf-8")
            picks = [released["picks"][name] for name in ("rows", "reads", "units", "handles")]
            out += bytes([_FROM.index(released["from"]), int(released["complete"])])
            out += struct.pack(">IH", released["total"], len(text)) + text + bytes(8192 - len(text)) + struct.pack(">4H", *map(len, picks))
            out += bytes(int(pick) for listed in picks for pick in listed)
    return bytes(out)


def rendered_answer(request, operation_id, plaintext, sections, signer, kid, rd_of=None):
    """The reply to a sealed request, `plaintext` encrypted for its reply key, and beside it the rendering of `sections`, signed by
    `signer` under `kid`; `rd_of` the text its rd digests, the plaintext's unless given."""
    header = decoded(request.body.decode("ascii").split(".")[0])
    proof = request.headers["gb-envelope-proof"]
    text = plaintext if isinstance(plaintext, str) else json.dumps(plaintext)
    reply = json.loads(encrypted_for(request, operation_id, text, proof, header["rpk"]))["reply"]
    ephemeral = ec.generate_private_key(ec.SECP256R1())
    digest = lambda data: encode_base64url(hashlib.sha256(data.encode("utf-8")).digest())  # noqa: E731
    protected = encode_base64url(canonical_json({"alg": "ES256", "kid": kid, "typ": "gbreply+jws"}).encode("utf-8"))
    payload = encode_base64url(canonical_json({
        "epk": jwk_of(ephemeral), "gbr": "gbreply/1", "op": operation_id, "rd": digest(text if rd_of is None else rd_of), "rk": thumbprint(header["rpk"]), "rqh": digest(proof),
    }).encode("utf-8"))
    signing_input = f"{protected}.{payload}".encode("ascii")
    r, s = decode_dss_signature(signer.sign(signing_input, ec.ECDSA(hashes.SHA256())))
    iv = os.urandom(12)
    sealed = AESGCM(concat_kdf(ephemeral.exchange(ec.ECDH(), ec_public_key_of(header["rpk"])))).encrypt(iv, frame_of(sections), signing_input)
    head = f"{protected}.{payload}.{encode_base64url(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"
    piece = ".".join((encode_base64url(iv), encode_base64url(sealed[:-16]), encode_base64url(sealed[-16:])))
    return json.dumps({"reply": reply, "rendered": {"head": head, "piece": piece}}).encode("utf-8")


class Rendered(unittest.TestCase):
    """A reply asked in clear on the sealed path through the SDK: the masker's rendering beside it opened under a reply-signing key the
    anchor vouches for, each value beside its tag from the frame alone, as the TypeScript SDK puts it; each refusal with its code."""

    ROWS = {"data": [{"text": f"TEST {PERSON} paid {AMOUNT}.", **WRITTEN}], "partial": False, "presentation": CLEAR}
    REASON = {
        "want": "reason", "text": f"TEST {PERSON} paid {HANDLE} in all.", "stated": True, "complete": False,
        "partialReads": [{"step": 1, "tool": "private", "why": "cut", "call": {"op": "sum", "values": [AMOUNT, "2"]}}], "reasoned": True, "steps": 2,
        "restsOn": [{"step": 1}], "handles": [HANDLE],
    }
    SECTIONS = [
        {"place": "text", "index": 0, "slots": [{"tag": PERSON, "value": "TEST Zorabel Nuvvik"}, {"tag": AMOUNT, "value": "$1,250.75"}]},
        {"place": "answer", "index": 0, "slots": [{"tag": PERSON, "value": "TEST Zorabel Nuvvik"},
                                                  {"tag": HANDLE, "result": {"kind": "number", "unread": 1, "all": 4, "value": 1252.75, "unit": "USD", "branch": "yes"},
                                                   "handle": {"kind": "number", "of": 2}}]},
    ]

    def setUp(self):
        self.masker = TestMasker()
        ingress, _ = self.masker.certificate(1)
        reply, self.kid = self.masker.certificate(1, use="reply-sign-p256")
        self.document = {"certificates": [ingress, reply], "rootRevocations": []}

    def asked(self, make, operation="search", **inputs):
        """The operation asked on a transport of the suite's that answers it with `make(request)`: what the SDK returns, and the transport."""
        def transport(request):
            if request.url.endswith("/v1/masker/certificates"):
                transport.certificates += 1
                return answer(200, self.document)
            return TransportAnswer(200, {"Content-Type": "application/json"}, make(request))

        transport.certificates = 0
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor)
        call = client.search if operation == "search" else client.tool_private
        given = {"question": "What did I pay?", "consent": {"mode": "clear"}, "want": "reason"} if operation == "search" else {"steps": [{"op": "sum", "values": ["2", "3"]}]}
        return call(project_id=PROJECT_ID, spaces=[SPACE_ID], **{**given, **inputs}), transport

    def test_rows_an_answer_and_its_reason_rendered_beside_their_tags_the_handles_typed_fields_among_them(self):
        """@lesson -- red with the rendering beside a reply refused as a profile the SDK does not open (genesysbrain/client.py,
        _accepted): asked in clear, the Python SDK showed no value."""
        plaintext = {**self.ROWS, "answer": self.REASON}
        result, transport = self.asked(lambda request: rendered_answer(request, "search", plaintext, self.SECTIONS, self.masker.keys[self.kid], self.kid))
        self.assertEqual(result["data"][0]["values"], [{"tag": PERSON, "value": "TEST Zorabel Nuvvik"}, {"tag": AMOUNT, "value": "$1,250.75"}])
        self.assertEqual(result["answer"]["values"], [{"tag": PERSON, "value": "TEST Zorabel Nuvvik"}, {
            "tag": HANDLE, "value": "1252.75 USD (3 of 4 read, the condition's yes)",
            "result": {"kind": "number", "unread": 1, "all": 4, "value": 1252.75, "unit": "USD", "branch": "yes"},
        }])
        self.assertEqual(result["answer"]["partialReads"][0]["call"], {"op": "sum", "values": [AMOUNT, "2"]}, "a computation's operands, the result's own")
        self.assertEqual(render(f"TEST {HANDLE} and {PERSON}, not {AMOUNT}.", [result]), [
            result["answer"]["values"][1], {"tag": PERSON, "value": "TEST Zorabel Nuvvik"}, {"tag": AMOUNT, "value": "$1,250.75"}])
        self.assertEqual(transport.certificates, 1, "the certificates read once, for the seal, the reply-signing key its head names among them")

    def test_a_plans_handles_rendered_beside_its_steps_one_not_defined_beside_what_it_read(self):
        steps = {"steps": [{"step": 1, "result": HANDLE, "kind": "number", "of": 2}], "note": "TEST"}
        sections = [{"place": "steps", "index": 0, "slots": [{"tag": HANDLE, "reason": "undefined", "result": {"kind": "number", "unread": 1, "all": 2, "branch": None},
                                                               "handle": {"kind": "number", "of": 2}}]}]
        result, _ = self.asked(lambda request: rendered_answer(request, "toolPrivate", {"data": steps, "presentation": CLEAR}, sections, self.masker.keys[self.kid], self.kid),
                               operation="toolPrivate")
        self.assertEqual(result["data"]["values"], [{"tag": HANDLE, "reason": "undefined", "result": {"kind": "number", "unread": 1, "all": 2, "branch": None}}])

    def test_what_the_sdk_shows_and_gives_rests_on_the_reply_alone_whatever_the_callers_process(self):
        """@lesson -- red with a handle's text read through the caller's decimal context (genesysbrain_client/frame.py, number_text), or a
        number's digits read as written (genesysbrain_client/reply.py, parse_json): 1253 USD shown for a signed 1252.75, and a plan's public
        1000000000000000100 given as written where JSON.parse reads 1000000000000000128. Under each caller's process, one text and value."""
        handles = [f"[RESULT_0f1e2d3c4b5a6978_{n}]" for n in range(1, 5)]
        results = [{"kind": "number", "unread": 1, "all": 4, "value": 1252.75, "unit": "USD", "branch": "yes"},
                   {"kind": "number", "unread": 0, "all": 1, "value": 12345.67, "unit": "", "branch": None},
                   {"kind": "number", "unread": 0, "all": 1, "value": 1e21, "unit": "%", "branch": None},
                   {"kind": "number", "unread": 0, "all": 1, "value": 1.25e-7, "unit": "\u20ac", "branch": None}]
        shown = ["1252.75 USD (3 of 4 read, the condition's yes)", "12345.67", "1e+21%", "1.25e-7 \u20ac"]
        # The core's tokens as JSON.stringify writes its doubles, and a lying integer of 700 digits, which JSON.parse reads as Infinity.
        tokens = ["1000000000000000100", "121932631112635260", "1e+21", "1e-7", "1.5", "3", "9" * 700]
        given = [1000000000000000128, 121932631112635264, 1e21, 1e-7, 1.5, 3, math.inf]
        steps = [{"step": n + 1, "result": handle, "kind": "number", "of": 1} for n, handle in enumerate(handles)]
        steps += [{"step": 5 + n, "value": f"TOKEN{n}", "public": True} for n in range(len(tokens))]
        text = json.dumps({"data": {"steps": steps}, "presentation": CLEAR})
        for n, token in enumerate(tokens):
            text = text.replace(f'"TOKEN{n}"', token)
        sections = [{"place": "steps", "index": 0, "slots": [{"tag": h, "result": r, "handle": {"kind": "number", "of": 1}} for h, r in zip(handles, results)]}]
        for context in (None, *CALLERS_CONTEXTS):
            with self.subTest(context=repr(context)), contextlib.nullcontext() if context is None else a_callers_process(context):
                result, _ = self.asked(lambda request: rendered_answer(request, "toolPrivate", text, sections, self.masker.keys[self.kid], self.kid), operation="toolPrivate")
                self.assertEqual(result["data"]["values"], [{"tag": h, "value": s, "result": r} for h, s, r in zip(handles, shown, results)])
                public = [step["value"] for step in result["data"]["steps"][4:]]
                self.assertEqual([public, [type(value) for value in public]], [given, [int, int, float, float, float, int, float]])

    def test_a_run_of_forged_heads_costs_one_read_of_the_certificates_and_a_key_rotated_in_is_found_at_its_first_use(self):
        """@lesson -- red with the reply-signing keys read again for each head of a kid the client does not hold, or never seeded from
        the certificates read for the seal (genesysbrain/client.py, _took; genesysbrain_anchor/reply_keys.py, resolve)."""
        ingress, _ = self.masker.certificate(1)
        self.document = {"certificates": [ingress], "rootRevocations": []}
        rotated, kid = self.masker.certificate(1, use="reply-sign-p256")
        forged = [ec.generate_private_key(ec.SECP256R1()) for _ in range(3)]
        now = [NOW_MS]
        transport_of = {}

        def transport(request):
            if request.url.endswith("/v1/masker/certificates"):
                transport.certificates += 1
                return answer(200, self.document)
            return TransportAnswer(200, {"Content-Type": "application/json"}, transport_of["make"](request))

        transport.certificates = 0
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor, now=lambda: now[0])
        for key in forged:
            transport_of["make"] = lambda r, key=key: rendered_answer(r, "search", self.ROWS, self.SECTIONS[:1], key, thumbprint(jwk_of(key)))
            with self.assertRaises(GenesysBrainError) as raised:
                client.search(project_id=PROJECT_ID, spaces=[SPACE_ID], question="What did I pay?", consent={"mode": "clear"})
            self.assertEqual(raised.exception.code, "reply_signing_key_unknown")
        self.assertEqual(transport.certificates, 2, "read for the seal, and once again for the first forged head alone")
        self.document = {"certificates": [ingress, rotated], "rootRevocations": []}
        transport_of["make"] = lambda r: rendered_answer(r, "search", self.ROWS, self.SECTIONS[:1], self.masker.keys[kid], kid)
        now[0] = NOW_MS + 60_000
        result = client.search(project_id=PROJECT_ID, spaces=[SPACE_ID], question="What did I pay?", consent={"mode": "clear"})
        self.assertEqual(result["data"][0]["values"][0], {"tag": PERSON, "value": "TEST Zorabel Nuvvik"}, "a key rotated in, found at its first use past the interval")
        self.assertEqual(transport.certificates, 3)

    def test_each_refusal_with_its_code_and_nothing_rendered(self):
        """A rendering the SDK must refuse, each with its code and that code's step, the value written beside the tag nowhere in what it raised."""
        other = ec.generate_private_key(ec.SECP256R1())
        signer = self.masker.keys[self.kid]
        written = {**self.ROWS, "answer": {**self.REASON, "partialReads": [{"step": 1, "tool": "private", "why": "cut", "call": {"op": "sum", "values": [
            {"tag": PERSON, "value": "TEST Ravel"}]}}]}}
        released = {"place": "released", "index": 0, "slots": [{"tag": PERSON, "value": "TEST Ravel"}], "released": {
            "from": "memory", "complete": False, "total": 0, "text": f"TEST {PERSON} paid.", "picks": {"rows": [True], "reads": [], "units": [], "handles": []}}}
        cases = [
            ("rd the digest of other bytes", "reply_not_for_result", lambda r: rendered_answer(r, "search", self.ROWS, self.SECTIONS[:1], signer, self.kid, rd_of="{}")),
            ("a kid no certificate names", "reply_signing_key_unknown", lambda r: rendered_answer(r, "search", self.ROWS, self.SECTIONS[:1], other, thumbprint(jwk_of(other)))),
            ("another key signs under the kid", "reply_signature_invalid", lambda r: rendered_answer(r, "search", self.ROWS, self.SECTIONS[:1], other, self.kid)),
            ("a frame without the row's place", "reply_not_for_result", lambda r: rendered_answer(r, "search", self.ROWS, [], signer, self.kid)),
            ("a tag beside a value deep in the call an answer's partial read names", "reply_malformed",
             lambda r: rendered_answer(r, "search", written, self.SECTIONS, signer, self.kid)),
            ("a released answer's frame beside an answer masked", "reply_not_for_result",
             lambda r: rendered_answer(r, "search", {**self.ROWS, "answer": self.REASON}, [self.SECTIONS[0], released], signer, self.kid)),
            ("a search in clear with no rendering beside it", "reply_malformed", lambda r: encrypted_for(r, "search", self.ROWS, r.headers["gb-envelope-proof"],
                                                                                                        decoded(r.body.decode("ascii").split(".")[0])["rpk"])),
        ]
        for what, code, make in cases:
            with self.assertRaises(GenesysBrainError, msg=what) as raised:
                self.asked(make, want="rows")
            self.assertEqual((raised.exception.code, raised.exception.next_step), (code, step_of(raised.exception)), what)
            self.assertNotIn("TEST Ravel", json.dumps(raised.exception.to_problem()), what)



class Rereads(unittest.TestCase):
    """The reply-signing keys' rereads across the clients of one process: built with no coordinator of their own, of one origin and one
    transport, they share one reread, each taking what was read against its own anchor and state; a rotation a reread brings raises
    each client's stored state at once, and a new process reads it back; a certificate read before its start is taken at its start."""

    def setUp(self):
        self.masker = TestMasker()
        self.ingress, _ = self.masker.certificate(1)
        self.first, self.first_kid = self.masker.certificate(1, use="reply-sign-p256")
        self.served = {"certificates": [self.ingress, self.first], "rootRevocations": []}
        self.signer = (self.masker.keys[self.first_kid], self.first_kid)
        self.failing = False
        self.reads = 0

    def served_by(self, request):
        """The suite's core: the certificates it serves now, or 503; a sealed search rendered under the signer of the moment."""
        if request.url.endswith("/v1/masker/certificates"):
            self.reads += 1
            return answer(503, problem_of(503, "unavailable", "retry", True)) if self.failing else answer(200, self.served)
        return TransportAnswer(200, {"Content-Type": "application/json"}, rendered_answer(request, "search", Rendered.ROWS, Rendered.SECTIONS[:1], *self.signer))

    def forge(self):
        key = ec.generate_private_key(ec.SECP256R1())
        self.signer = (key, thumbprint(jwk_of(key)))

    def searched(self, client):
        try:
            return client.search(project_id=PROJECT_ID, spaces=[SPACE_ID], question="TEST who?", consent={"mode": "clear"})["data"][0]["values"][0]["value"]
        except GenesysBrainError as error:
            return error.code

    def test_a_turn_accepted_whose_reply_needs_certificates_the_core_refuses_may_have_been_made(self):
        """@lesson -- red with a call that ends on the refusal of the certificates' read its reply needs saying that read's step alone
        (genesysbrain/client.py, call): to ask again, of a turn the core has taken. The control, a search refused the same way, says it."""
        def transport(request):
            if request.url.endswith("/messages"):
                return TransportAnswer(200, {"Content-Type": "application/json"}, rendered_answer(request, "sendMessage", Rendered.ROWS, Rendered.SECTIONS[:1], *self.signer))
            return self.served_by(request)

        self.forge()
        client, _ = client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor, retries=0)
        client.ingress_key()
        self.failing = True
        asked = (
            (lambda: client.send_message(project_id=PROJECT_ID, space_id=SPACE_ID, conversation_id="conv_" + "0a" * 12, want="rows", text="TEST who?", consent={"mode": "clear"}),
             CLIENT_STEPS["perhaps_written"]),
            (lambda: client.search(project_id=PROJECT_ID, spaces=[SPACE_ID], question="TEST who?", consent={"mode": "clear"}), PROBLEMS["unavailable"]["nextStep"]),
        )
        for ask, step in asked:
            with self.assertRaises(GenesysBrainError) as raised:
                ask()
            self.assertEqual((raised.exception.code, raised.exception.status, raised.exception.next_step), ("unavailable", 503, step))
        self.assertEqual(self.reads, 3, "the control: the certificates read for the seal, then for each reply")

    def test_the_clients_of_one_process_built_with_no_option_share_one_reread(self):
        """@lesson -- red with a coordinator a client unless the caller hands one (genesysbrain/client.py, _shared_rereads): clients
        of the public constructor each read the certificates for a run of forged heads, and for a key rotated in."""
        suite = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802 -- the standard library's name
                self.answer(None)

            def do_POST(self):  # noqa: N802
                self.answer(self.rfile.read(int(self.headers["Content-Length"])))

            def answer(self, body):
                request = TransportRequest(self.command, self.path, {name.lower(): value for name, value in self.headers.items()}, body)
                given = suite.served_by(request)
                self.send_response(given.status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(given.body)))
                self.end_headers()
                self.wfile.write(given.body)

            def log_message(self, *args):
                pass

        def served():
            server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            self.addCleanup(lambda: (server.shutdown(), server.server_close(), thread.join()))
            return f"http://127.0.0.1:{server.server_address[1]}"

        clock = [NOW_MS]
        connect = served()
        endpoint = f"https://api-{os.urandom(4).hex()}.test.example"

        def made(origin=endpoint, address=connect, **options):
            return GenesysBrain(origin, credential=API_KEY, environment="dev", anchor=self.masker.anchor, connect=address, now=lambda: clock[0], retries=0, **options)

        clients = [made(), made(), made()]
        self.assertEqual([self.searched(c) for c in clients], ["TEST Zorabel Nuvvik"] * 3, "the control: each reads its ingress key, the signer among them")
        read = self.reads
        for c in clients:
            self.forge()
            self.assertEqual(self.searched(c), "reply_signing_key_unknown")
        self.assertEqual(self.reads - read, 1, "a run of forged heads across three clients: one read")
        clock[0] += 60_000
        rotated, kid = self.masker.certificate(2, use="reply-sign-p256")
        self.served = {"certificates": [self.ingress, self.first, rotated], "rootRevocations": []}
        self.signer = (self.masker.keys[kid], kid)
        self.assertEqual([self.searched(c) for c in clients], ["TEST Zorabel Nuvvik"] * 3, "a key rotated in")
        self.assertEqual(self.reads - read, 2, "one read past the interval, the others with none")
        self.forge()
        self.assertEqual(self.searched(made(f"https://api-{os.urandom(4).hex()}.test.example")), "reply_signing_key_unknown")
        self.assertEqual(self.reads - read, 4, "a client of another origin: its ingress read and its own reread")
        self.forge()
        self.assertEqual(self.searched(made(transport=lambda request: urllib_transport(request))), "reply_signing_key_unknown")
        self.assertEqual(self.reads - read, 6, "a client of a transport of its own: its ingress read and its own reread")
        self.forge()
        self.assertEqual(self.searched(made(address=served())), "reply_signing_key_unknown")
        self.assertEqual(self.reads - read, 8, "a client of the same origin at another address: its ingress read and its own reread")
        clock[0] += 60_000
        self.failing = True
        self.assertEqual([self.searched(c) for c in clients[:2]], ["unavailable"] * 2)
        self.assertEqual(self.reads - read, 10, "a read that fails starts no interval")

    def test_a_rotation_a_reread_brings_raises_each_clients_stored_state_at_once(self):
        """@lesson -- red with the state a reread raised left in memory (genesysbrain/client.py, _took as the directory's take): the
        floor a rotation raised reached no store, the reading client's or another's that took its read, and a new process took the
        older key."""
        clock = [NOW_MS]

        def transport(request):
            return self.served_by(request)

        def client(store, rereads=None):
            return client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor, anchor_state=store, now=lambda: clock[0], rereads=rereads)[0]

        stores = [WholeStore(), WholeStore()]
        a, b = client(stores[0]), client(stores[1])
        self.assertEqual([self.searched(a), self.searched(b)], ["TEST Zorabel Nuvvik"] * 2)
        slot = "dev/reply-sign-p256"
        floors = lambda: [s.snapshot["minVer"][slot] for s in stores]  # noqa: E731
        self.assertEqual(floors(), [1, 1])
        clock[0] += 60_000
        rotated, kid = self.masker.certificate(3, use="reply-sign-p256", min_ver=3)
        self.served = {"certificates": [self.ingress, self.first, rotated], "rootRevocations": []}
        self.signer = (self.masker.keys[kid], kid)
        read = self.reads
        self.assertEqual(self.searched(a), "TEST Zorabel Nuvvik")
        self.assertEqual(floors(), [3, 1], "the client that read it: its store raised at once")
        self.assertEqual(self.searched(b), "TEST Zorabel Nuvvik")
        self.assertEqual((floors(), self.reads - read), ([3, 3], 1), "another that took its read: its store raised, no read more")
        older, older_kid = self.masker.certificate(2, use="reply-sign-p256", min_ver=2)
        self.served = {"certificates": [self.ingress, older], "rootRevocations": []}
        self.signer = (self.masker.keys[older_kid], older_kid)
        clock[0] += 60_000
        self.assertEqual(self.searched(client(stores[0], SharedRereads())), "reply_signing_key_unknown", "a new process on the store: version 2 below its floor")
        self.assertEqual(self.searched(client(WholeStore(), SharedRereads())), "TEST Zorabel Nuvvik", "the control: a process with no state takes it")

    def test_a_certificate_read_before_its_start_is_taken_and_saved_at_its_start(self):
        """@lesson -- red with a certificate read before its start skipped (genesysbrain_anchor/reply_keys.py, _hold and _weigh): its key
        refused until a reread past the interval, and the floor it raises never saved when the key started."""
        clock = [NOW_MS]
        upcoming, kid = self.masker.certificate(3, use="reply-sign-p256", min_ver=3, nbf=NOW_MS // 1000 + 5)
        self.served = {"certificates": [self.ingress, self.first, upcoming], "rootRevocations": []}
        self.signer = (self.masker.keys[kid], kid)
        store = WholeStore()
        c = client_of(self.served_by, API_KEY, environment="dev", anchor=self.masker.anchor, anchor_state=store, now=lambda: clock[0])[0]
        self.assertEqual(self.searched(c), "reply_signing_key_unknown", "before its start")
        self.assertEqual(store.snapshot["minVer"]["dev/reply-sign-p256"], 1, "no floor raised before its start")
        read = self.reads
        clock[0] += 5_000
        self.assertEqual(self.searched(c), "TEST Zorabel Nuvvik", "at its start")
        self.assertEqual((store.snapshot["minVer"]["dev/reply-sign-p256"], self.reads - read), (3, 0), "its floor saved, and no read")


    def two_of_one_process(self, clock):
        """Two clients of one transport, which the rereads they share bring one document, at the suite's clock."""

        def transport(request):
            return self.served_by(request)

        return [client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor, now=lambda: clock[0])[0] for _ in range(2)]

    def test_a_client_that_holds_a_key_takes_the_rotation_another_verified_before_it_looks_the_key_up(self):
        """@lesson -- red with a lookup that finds a key returning before it takes what the rereads it shares last read
        (genesysbrain_anchor/reply_keys.py, _take_shared): a client holding the older key took it after another client of the process
        verified a rotation past it."""
        clock = [NOW_MS]
        a, b = self.two_of_one_process(clock)
        self.assertEqual([self.searched(a), self.searched(b)], ["TEST Zorabel Nuvvik"] * 2, "the control: each holds the first key")
        clock[0] += 60_000
        rotated, kid = self.masker.certificate(3, use="reply-sign-p256", min_ver=3)
        self.served = {"certificates": [self.ingress, self.first, rotated], "rootRevocations": []}
        self.signer = (self.masker.keys[kid], kid)
        self.assertEqual(self.searched(a), "TEST Zorabel Nuvvik", "a client verifies the rotation")
        read = self.reads
        self.signer = (self.masker.keys[self.first_kid], self.first_kid)
        self.assertEqual((self.searched(b), self.reads - read), ("reply_signing_key_unknown", 0), "the other refuses the older key, with no read")

    def test_a_thread_looks_a_key_up_once_another_thread_of_its_client_has_taken_the_rotation_whole(self):
        """@lesson -- red with a lookup that passes its directory's lock for a document another thread of its client is taking still
        (reply_keys.py, _take_shared): while one thread's store loaded for a rotation another client verified, a second thread of the
        client took a reply signed by the older key."""
        clock = [NOW_MS]
        loading, released = threading.Event(), threading.Event()

        class Loading(WholeStore):
            held = False

            def load(self):
                if self.held:
                    self.held = False
                    loading.set()
                    released.wait(10)
                return super().load()

        def transport(request):
            return self.served_by(request)

        store = Loading()
        a = client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor, anchor_state=store, now=lambda: clock[0])[0]
        b = client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor, now=lambda: clock[0])[0]
        self.assertEqual([self.searched(a), self.searched(b)], ["TEST Zorabel Nuvvik"] * 2, "the control: each holds the first key")
        clock[0] += 60_000
        rotated, kid = self.masker.certificate(3, use="reply-sign-p256", min_ver=3)
        self.served = {"certificates": [self.ingress, self.first, rotated], "rootRevocations": []}
        self.signer = (self.masker.keys[kid], kid)
        self.assertEqual(self.searched(b), "TEST Zorabel Nuvvik", "the control: another client verifies the rotation")
        store.held = True
        found = {}
        taking = threading.Thread(target=lambda: found.__setitem__("taking", self.searched(a)), daemon=True)
        taking.start()
        self.assertTrue(loading.wait(10), "the control: a thread takes the rotation, its store loading")
        self.signer = (self.masker.keys[self.first_kid], self.first_kid)
        meanwhile = threading.Thread(target=lambda: found.__setitem__("meanwhile", self.searched(a)), daemon=True)
        meanwhile.start()
        meanwhile.join(1)
        released.set()
        for thread in (taking, meanwhile):
            thread.join(10)
        self.assertEqual(found, {"taking": "TEST Zorabel Nuvvik", "meanwhile": "reply_signing_key_unknown"})

    def test_a_certificate_held_to_its_start_is_weighed_after_the_revocation_another_client_read(self):
        """@lesson -- red with a held certificate weighed before the client takes what the rereads it shares last read (reply_keys.py,
        resolve): at its start, the main root's revocation another client read came after the weighing, and the floor the revoked
        root's certificate raised stayed in the store."""
        clock = [NOW_MS]
        upcoming, kid = self.masker.certificate(3, use="reply-sign-p256", min_ver=3, nbf=NOW_MS // 1000 + 200)
        self.served = {"certificates": [self.ingress, self.first, upcoming], "rootRevocations": []}
        stores = [WholeStore(), WholeStore()]

        def transport(request):
            return self.served_by(request)

        a, b = (client_of(transport, API_KEY, environment="dev", anchor=self.masker.anchor, anchor_state=store, now=lambda: clock[0])[0] for store in stores)
        self.assertEqual([self.searched(a), self.searched(b)], ["TEST Zorabel Nuvvik"] * 2, "the control: each holds the first key, and the upcoming one")
        clock[0] += 60_000
        self.served = {"certificates": [self.ingress, self.first, upcoming], "rootRevocations": [self.masker.revocation()]}
        self.forge()
        self.assertEqual(self.searched(a), "reply_signing_key_unknown", "the control: a client reads the main root's revocation")
        clock[0] = NOW_MS + 200_000
        self.signer = (self.masker.keys[kid], kid)
        self.assertEqual(self.searched(b), "reply_signing_key_unknown", "the other refuses the revoked root's key at its start")
        kept = stores[1].snapshot
        self.assertEqual((kept["minVer"]["dev/reply-sign-p256"], len(kept["revoked"])), (1, 1), "no floor the revoked root's certificate raised")

    def test_a_certificate_another_client_held_is_found_at_its_start_by_one_that_never_missed(self):
        """@lesson -- red with a miss that rereads before it takes what the rereads it shares last read (reply_keys.py, _take_shared): at
        its start, past the interval, a client that never missed read the certificates again for a key another client held."""
        clock = [NOW_MS]
        a, b = self.two_of_one_process(clock)
        self.assertEqual([self.searched(a), self.searched(b)], ["TEST Zorabel Nuvvik"] * 2, "the control: each reads its ingress key")
        clock[0] += 60_000
        upcoming, kid = self.masker.certificate(3, use="reply-sign-p256", min_ver=3, nbf=NOW_MS // 1000 + 200)
        self.served = {"certificates": [self.ingress, self.first, upcoming], "rootRevocations": []}
        self.signer = (self.masker.keys[kid], kid)
        self.assertEqual(self.searched(a), "reply_signing_key_unknown", "the control: a client reads it before its start, and holds it")
        clock[0] = NOW_MS + 200_000
        read = self.reads
        self.assertEqual((self.searched(b), self.reads - read), ("TEST Zorabel Nuvvik", 0), "a client that never missed, at its start, the interval past: no read")


class Account(unittest.TestCase):
    """The account service's operations, `client.account`: the cases of packages/sdk/account-vectors.json, the twin of
    tools/clients/accountClient.test.ts, against a double of the core and of the account service."""

    TOKEN = "gbm_TEST-management-key"
    SERVICE = "https://accounts.example.test"
    CORE = "https://api.example.test"

    def client(self, accounts, answers, **options):
        """A client whose core names `accounts`, and whose account service gives `answers` in their order: with what each was sent."""
        world = types.SimpleNamespace(sent=[], bearers=[], core_requests=[], waits=[], left=list(answers))

        def transport(request):
            if request.url.startswith(self.CORE + "/"):
                world.core_requests.append(request.headers)
                return TransportAnswer(200, {}, json.dumps({} if accounts is None else {"x-gb-accounts": {"url": accounts}}).encode())
            self.assertEqual((request.headers["accept"], request.headers.get("content-type")), ("application/json", None if request.body is None else "application/json"))
            self.assertEqual(request.headers["user-agent"], SELF, "its User-Agent, the SDK's name and release and nothing else")
            world.sent.append({"method": request.method, "url": request.url, "body": None if request.body is None else json.loads(request.body)})
            world.bearers.append(request.headers["authorization"])
            answer = world.left.pop(0)
            if "failed" in answer:
                raise OSError(f"TEST failed with {request.headers['authorization']}")
            return TransportAnswer(answer["status"], answer["headers"], answer["text"].encode())

        world.client = GenesysBrain(self.CORE, transport=transport, sleep=world.waits.append, random=lambda: 0, **options)
        return world

    def called(self, client, case):
        """One operation by its group's function, or its walk to the end; an id of no operation by `call`."""
        operation = genesysbrain.ACCOUNT_OPERATIONS.get(case["call"])
        named = {} if operation is None else {entry["name"]: entry["python"] for entry in operation["inputs"]}
        inputs = {named.get(name, name): value for name, value in case["input"].items()}
        if case.get("walk"):
            return list(client.account.paginate(case["call"], **inputs))
        if operation is None:
            return client.account.call(case["call"], **inputs)
        group, name = case["call"].split(".")
        return getattr(getattr(client.account, python_name(group)), python_name(name))(**inputs)

    def test_every_case_of_the_file(self):
        """@lesson -- red with one SDK reading, sending or refusing a call to the account service as the other does not."""
        cases = json.loads(pathlib.Path(HERE, "..", "..", "sdk", "account-vectors.json").read_text("utf-8"))["cases"]
        self.assertGreater(len(cases), 30, "the control: the file read")
        for case in cases:
            with self.subTest(case["what"]):
                world = self.client(case["accounts"], case["answers"], account_token=case["token"])
                if "refused" in case:
                    expected = dict(case["refused"])
                    step, detail = expected.pop("step"), expected.pop("detail")
                    with self.assertRaises(GenesysBrainError) as caught:
                        self.called(world.client, case)
                    error = caught.exception
                    self.assertEqual(
                        {"code": error.code, "status": error.status, "action": error.action, "retryable": error.retryable, "requestId": error.request_id, "exhausted": error.exhausted}, expected)
                    self.assertEqual(error.next_step, CLIENT_PROBLEMS["account_service_none"]["nextStep"] if step is None else CLIENT_STEPS[step])
                    if detail is not None:
                        self.assertEqual(error.detail, detail)
                    if case["token"] is not None:
                        self.assertNotIn(case["token"], repr(error) + str(error))
                else:
                    answer = self.called(world.client, case)
                    for name, secret in case.get("secrets", {}).items():
                        self.assertNotIn(secret, repr(answer))
                        given = answer.pop(name)
                        self.assertIsInstance(given, Secret)
                        self.assertEqual(given.reveal(), secret)
                    self.assertEqual(answer, case["result"])
                self.assertEqual(world.sent, case["requests"])
                self.assertEqual(set(world.bearers), {f"Bearer {case['token']}"} if case["requests"] else set())
                self.assertEqual(len(world.core_requests), 1 if case["asksTheCore"] else 0)
                self.assertFalse([headers for headers in world.core_requests if "authorization" in {name.lower() for name in headers}], "the account token never goes to the core")
                self.assertEqual(len(world.waits), len(case["waits"]))
                for waited, wanted in zip(world.waits, case["waits"]):
                    self.assertTrue(waited > 0 if wanted is None else waited == wanted, waited)
                self.assertEqual(world.left, [])

    def test_the_addresses_a_credential_is_sent_to(self):
        """@lesson -- red with an address one SDK sends the account token to, and the other does not."""
        addresses = json.loads(pathlib.Path(HERE, "..", "..", "sdk", "account-vectors.json").read_text("utf-8"))["addresses"]
        for address in addresses["held"]:
            self.assertIsNone(genesysbrain.account_address_problem(address), address)
        for address in addresses["refused"]:
            self.assertIsInstance(genesysbrain.account_address_problem(address), str, address)

    def test_the_messages_the_service_posts(self):
        """@lesson -- red with a message one SDK takes as the service's own, and the other does not."""
        webhooks = json.loads(pathlib.Path(HERE, "..", "..", "sdk", "account-vectors.json").read_text("utf-8"))["webhooks"]
        self.assertEqual({case["verified"] for case in webhooks}, {True, False}, "the control: the file holds both")
        for case in webhooks:
            options = {"now": case["now"], **({} if case["toleranceSeconds"] is None else {"tolerance_seconds": case["toleranceSeconds"]})}
            for secret, body in ((case["secret"], case["body"]), (Secret(case["secret"]), case["body"].encode())):
                self.assertIs(genesysbrain.verify_account_webhook(secret, case["header"], body, **options), case["verified"], case["what"])
        signed = webhooks[0]
        for options in ({"now": float("nan")}, {"now": signed["now"], "tolerance_seconds": float("nan")}, {}):
            self.assertIs(genesysbrain.verify_account_webhook(signed["secret"], signed["header"], signed["body"], **options), False)

    def test_a_token_a_function_gives_and_the_address_read_once(self):
        """@lesson -- red with a token's function asked once for a call that is sent again, or the address read for each call."""
        page = {"status": 200, "headers": {}, "text": '{"items":[],"next":null}'}
        tokens = iter(range(1, 9))
        world = self.client(self.SERVICE, [{"status": 429, "headers": {"retry-after": "1"}, "text": ""}, page, page], account_token=lambda: Secret(f"TEST-token-{next(tokens)}"))
        for _ in range(2):
            world.client.account.projects.list(account="acc_" + "a" * 20)
        self.assertEqual(world.bearers, ["Bearer TEST-token-1", "Bearer TEST-token-2", "Bearer TEST-token-3"])
        self.assertEqual(len(world.core_requests), 1)

    def test_a_credential_given_is_sent_and_never_shown(self):
        """@lesson -- red with a provider's credential the service quotes back in a refusal shown in its detail."""
        secret = "TEST-provider-credential"
        world = self.client(self.SERVICE, [{"status": 422, "headers": {}, "text": json.dumps({"error": {"code": "invalid_request", "message": f"TEST {secret}"}})}], account_token=self.TOKEN)
        with self.assertRaises(GenesysBrainError) as caught:
            world.client.account.connections.update(account="acc_" + "a" * 20, connection="con_" + "c" * 20, credential=Secret(secret))
        self.assertEqual(caught.exception.detail, f"TEST {REDACTED}")
        self.assertEqual([sent["body"] for sent in world.sent], [{"credential": secret}])
        with self.assertRaises(GenesysBrainError):
            GenesysBrain(self.CORE, account_token=7)
        with self.assertRaises(GenesysBrainError) as caught:
            world.client.account.address(velmorande=1)
        self.assertEqual(caught.exception.detail, "address's keyword at place 0, from 0, is none it takes")

    def test_every_operation_is_a_function_of_its_group_that_says_what_it_does(self):
        for operation_id, operation in genesysbrain.ACCOUNT_OPERATIONS.items():
            group, name = operation_id.split(".")
            function = getattr(getattr(self.client(None, []).client.account, python_name(group)), python_name(name))
            self.assertEqual(function.__doc__, f"{operation['summary']} ({operation['method']} {operation['path']})")


if __name__ == "__main__":
    unittest.main(verbosity=1)
