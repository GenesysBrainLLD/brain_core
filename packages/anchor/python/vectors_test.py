"""Every case of packages/anchor/vectors.json through the Python verifier (genesysbrain_anchor/): each step's outcome -- the key accepted,
field by field, or the refusal code -- and the state after the case; the reply-signing key directory's lookups, each with the number of
fetches it made; the canonical JSON, the values no body holds, the thumbprints. The TypeScript verifier runs the same file
(packages/anchor/src/vectors.test.ts), so the two agree on every case of it. Beside them, the leniencies of Python's own libraries the
format refuses, each shown as it is -- json reads NaN, a duplicate member, an integer past 2^53, 1.0 and -0; bytes.decode keeps a
byte-order mark; cryptography's EllipticCurvePublicNumbers accepts a coordinate past the field's prime -- next to the vector the
verifier refuses: the reason each check in gbkey.py is there. CI runs it in the gates' job, on the interpreter of this directory's lock
(.github/workflows/ci.yml); by hand, from the environment `uv sync --frozen` makes here:
  python -I packages/anchor/python/vectors_test.py
"""

import gc
import json
import os
import sys
import threading
import time
import unittest
import weakref
from urllib.error import URLError

# Imported by its path: under -I the script's directory is not on sys.path. No bytecode is written beside it.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from cryptography.hazmat.primitives import hashes  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature  # noqa: E402

from genesysbrain_anchor import (  # noqa: E402
    PENDING_LIMIT, REREAD_INTERVAL_S, AnchorRefused, MemoryAnchorState, ReplyKeyDirectory, SharedRereads, accept_revocation, canonical_json, compile_anchor,
    decode_base64url, encode_base64url, parse_certificate, thumbprint, verify_certificate, within_depth,
)
from genesysbrain_anchor.gbkey import P256_FIELD_PRIME, ec_public_key  # noqa: E402

with open(os.path.join(HERE, "..", "vectors.json"), encoding="utf-8") as file:
    VECTORS = json.load(file)


def outcome(run):
    try:
        return {"accepted": run()}
    except AnchorRefused as error:
        return {"refused": error.code}


def run_case(test, case):
    if case.get("compiles") is False:
        # A release's anchor out of the format's grammar does not build: ValueError, never a refusal code, and no step.
        with test.assertRaises(ValueError, msg="the anchor compiles"):
            compile_anchor(VECTORS["anchors"][case["anchor"]])
        test.assertEqual((case["steps"], case["state"], case["after"]), ([], {"minVer": {}, "revoked": []}, {"minVer": {}, "revoked": []}))
        return
    if case.get("loads") is False:
        # A client's snapshot out of the format's grammar is not read: ValueError, never the empty state, and no step.
        with test.assertRaises(ValueError, msg="the snapshot loads"):
            MemoryAnchorState(case["state"])
        test.assertEqual((case["steps"], case["after"]), ([], {"minVer": {}, "revoked": []}))
        return
    anchor = compile_anchor(VECTORS["anchors"][case["anchor"]])
    state = MemoryAnchorState(case["state"])
    serving = {"document": {"certificates": []}, "fetched": 0}

    def fetch():
        serving["fetched"] += 1
        return serving["document"]

    directory = ReplyKeyDirectory(anchor, state, case["directory"]["env"], fetch) if "directory" in case else None
    for i, step in enumerate(case["steps"]):
        at = f"step {i + 1} ({step['op']})"
        if step["op"] == "certificate":
            got = outcome(lambda: verify_certificate(anchor, state, step["text"], env=step["env"], use=step["use"], now=step["now"]).as_dict())
            test.assertEqual(got, step["outcome"], at)
        elif step["op"] == "revocation":
            test.assertEqual(outcome(lambda: accept_revocation(anchor, state, step["text"])), step["outcome"], at)
        elif step["op"] == "add":
            test.assertEqual(directory.add(step["document"], step["now"]), step["added"], at)
        elif step["op"] == "resolve":
            serving["document"], serving["fetched"] = step["serves"], 0
            test.assertEqual(outcome(lambda: directory.resolve(step["kid"], step["now"]).as_dict()), step["outcome"], at)
            test.assertEqual(serving["fetched"], step["fetches"], f"{at}: the fetches it made")
        else:
            test.fail(f"{at}: an operation the vectors do not define")
    test.assertEqual(state.snapshot(), case["after"], "the state after the case")


class VectorCases(unittest.TestCase):
    """One test per case of the vectors, named by its group and its name."""


def _case_test(case):
    def test(self):
        run_case(self, case)

    test.__doc__ = f"{case['group']}: {case['name']}"
    return test


for _index, _case in enumerate(VECTORS["cases"]):
    setattr(VectorCases, f"test_{_index:03d}", _case_test(_case))


class FormatCases(unittest.TestCase):
    def test_canonical(self):
        """the canonical JSON of each value is the text given, byte for byte in UTF-8"""
        self.assertTrue(VECTORS["canonical"])
        for entry in VECTORS["canonical"]:
            self.assertEqual(canonical_json(entry["value"]), entry["canonical"], entry["name"])
            self.assertEqual(canonical_json(entry["value"]).encode("utf-8").hex(), entry["utf8"], entry["name"])

    def test_refused_canonical(self):
        """a value no body holds has no canonical JSON; the same members with values a body holds have one"""
        self.assertTrue(VECTORS["refusedCanonical"])
        for entry in VECTORS["refusedCanonical"]:
            with self.assertRaises(TypeError, msg=entry["name"]):
                canonical_json(entry["value"])
        self.assertEqual(canonical_json({"a": 1}), '{"a":1}')
        self.assertEqual(canonical_json({"a": "x"}), '{"a":"x"}')

    def test_thumbprints(self):
        """each JWK's RFC 7638 thumbprint is the kid given, over the canonical JSON of its required members"""
        for entry in VECTORS["thumbprints"]:
            jwk = entry["jwk"]
            self.assertEqual(thumbprint(jwk), entry["kid"], entry["name"])
            required = {k: jwk[k] for k in ("crv", "kty", "x", "y")}
            self.assertEqual(canonical_json(required), entry["canonical"], entry["name"])

    def test_a_payload_nested_past_two_is_refused_for_its_depth_before_it_is_parsed(self):
        """@lesson -- red with the payload parsed before its depth is read (gbkey.py, within_depth), or a string's brackets counted: a
        payload three deep that is no JSON refused for its depth before a parse that would recurse, as gbkey.ts refuses it; a string of
        brackets, an escaped quote among them, no depth at all. The same cases in packages/anchor/src/verify.test.ts."""
        def detail(text):
            try:
                parse_certificate(f"{encode_base64url(text.encode('utf-8'))}.{encode_base64url(bytes(64))}")
                return "read"
            except AnchorRefused as error:
                return str(error)

        self.assertEqual([detail(text) for text in ('{"a":{"b":{"c":', '{"a":"[[[{{{"', '{"a":"\\"[[[{{{"}')], [
            "anchor_malformed: a body nests at most 2 objects", "anchor_malformed: the payload is not JSON in UTF-8",
            "anchor_malformed: a certificate holds exactly env, exp, iss, kid, min_ver, nbf, pub, replaces, typ, use, ver",
        ])

    def test_a_string_left_open_is_read_in_one_pass(self):
        """@lesson -- red with a string's pattern that starts again at every quote of a string left open (gbkey.py, _STRINGS): 100 KB of
        escaped quotes held the scan for tens of seconds, where a parse refuses them at once. Read in one pass: well under two seconds."""
        started = time.monotonic()
        self.assertTrue(within_depth('"' + '\\"' * 50_000, 2))
        self.assertLess(time.monotonic() - started, 2.0)

    def test_one_string_of_millions_of_escapes_is_within_its_depth(self):
        """one string of four million escapes, valid JSON, within its depth, as packages/anchor/src/verify.test.ts reads it"""
        self.assertTrue(within_depth('{"a":"' + "\\n" * 4_000_000 + '"}', 64))

    def test_every_case_ran(self):
        """one test per case of the file, and as many in TypeScript's suite"""
        tests = [name for name in dir(VectorCases) if name.startswith("test_")]
        self.assertEqual(len(tests), len(VECTORS["cases"]))


class Directory(unittest.TestCase):
    def test_a_document_that_is_not_one(self):
        """a fetch that hands back no document of certificates is the caller's error, a TypeError, never iterated"""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor = compile_anchor(VECTORS["anchors"][case["anchor"]])
        step = case["steps"][1]
        certificates = step["serves"]["certificates"]
        for document in ({"certificates": certificates[0]}, {}, None, {"certificates": certificates, "rootRevocations": "x"}):
            directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", lambda document=document: document)
            with self.assertRaises(TypeError, msg=repr(document)):
                directory.resolve(step["kid"], step["now"])
        directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", lambda: {"certificates": certificates, "rootRevocations": []})
        self.assertEqual(directory.resolve(step["kid"], step["now"]).kid, step["kid"], "the positive control")


    def test_lookups_share_one_reread_and_a_reread_comes_again_only_past_its_interval(self):
        """@lesson -- red with a reread for each lookup that misses (reply_keys.py, resolve): concurrent misses each fetched, a run of
        forged heads cost one fetch a head, and the lookups that waited for a failed reread fetched again where they share its failure."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor = compile_anchor(VECTORS["anchors"][case["anchor"]])
        added, step = case["steps"][0], case["steps"][1]
        first, rotated, now = added["added"][0], step["kid"], step["now"]

        def kid_of_a_new_key():
            numbers = ec.generate_private_key(ec.SECP256R1()).public_key().public_numbers()
            return thumbprint({"crv": "P-256", "kty": "EC", "x": encode_base64url(numbers.x.to_bytes(32, "big")), "y": encode_base64url(numbers.y.to_bytes(32, "big"))})

        forged = [kid_of_a_new_key() for _ in range(5)]
        serving, calls, entered, gate = [added["document"]], [], threading.Event(), threading.Event()

        def fetch():
            calls.append(1)
            entered.set()
            gate.wait(10)
            if isinstance(serving[0], BaseException):
                raise serving[0]
            return serving[0]

        def looked(directory, kids, at):
            """Each kid looked up at `at` on a thread of its own, the first inside its fetch before the others start: each one's outcome."""
            outcomes = {}

            def look(kid):
                try:
                    outcomes[kid] = directory.resolve(kid, at).kid
                except (AnchorRefused, OSError) as error:
                    outcomes[kid] = getattr(error, "code", None) or repr(error)

            entered.clear()
            gate.clear()
            threads = [threading.Thread(target=look, args=(kid,)) for kid in kids]
            threads[0].start()
            entered.wait(10)
            for thread in threads[1:]:
                thread.start()
            gate.set()
            for thread in threads:
                thread.join(10)
            return outcomes

        directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", fetch)
        self.assertEqual(looked(directory, [first, *forged], now), {first: first, **{kid: "reply_signing_key_unknown" for kid in forged}})
        self.assertEqual(len(calls), 1, "concurrent misses, one fetch")
        for at in (now, now + 1, now + REREAD_INTERVAL_S - 1):
            with self.assertRaises(AnchorRefused):
                directory.resolve(rotated, at)
        self.assertEqual(len(calls), 1, "a run of misses within the interval, none more")
        serving[0] = step["serves"]
        gate.set()
        self.assertEqual(directory.resolve(rotated, now + REREAD_INTERVAL_S).kid, rotated, "a key rotated in, found at its first use past the interval")
        self.assertEqual(len(calls), 2)
        failing = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", fetch)
        serving[0] = ConnectionError("the core did not answer")
        self.assertEqual(looked(failing, [first, forged[0]], now), {first: repr(serving[0]), forged[0]: repr(serving[0])}, "the failure, every lookup that waited")
        self.assertEqual(len(calls), 3)
        with self.assertRaises(ConnectionError):
            failing.resolve(first, now)
        self.assertEqual(len(calls), 4, "a failed reread starts no interval")


    def test_the_directories_of_one_process_share_their_rereads(self):
        """@lesson -- red with each directory's own rereads (reply_keys.py, SharedRereads): the clients of one process each fetched for
        a run of forged heads, and one made after another's reread fetched again for the key it brought."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor = compile_anchor(VECTORS["anchors"][case["anchor"]])
        added, step = case["steps"][0], case["steps"][1]
        first, rotated, now = added["added"][0], step["kid"], step["now"]
        numbers = [ec.generate_private_key(ec.SECP256R1()).public_key().public_numbers() for _ in range(3)]
        forged = [thumbprint({"crv": "P-256", "kty": "EC", "x": encode_base64url(n.x.to_bytes(32, "big")), "y": encode_base64url(n.y.to_bytes(32, "big"))}) for n in numbers]
        serving, calls = [added["document"]], []

        def fetch():
            calls.append(1)
            return serving[0]

        rereads = SharedRereads()

        def client(state=None):
            return ReplyKeyDirectory(anchor, MemoryAnchorState() if state is None else state, "prod", fetch, rereads)

        a, b = client(), client()
        self.assertEqual(a.resolve(first, now).kid, first)
        self.assertEqual(b.resolve(first, now).kid, first, "the key another's reread brought, no fetch")
        for directory, kid in ((a, forged[0]), (b, forged[1]), (client(), forged[2])):
            with self.assertRaises(AnchorRefused):
                directory.resolve(kid, now + 1)
        self.assertEqual(len(calls), 1, "a run of forged heads through three clients, one fetch")
        serving[0] = step["serves"]
        self.assertEqual(a.resolve(rotated, now + REREAD_INTERVAL_S).kid, rotated, "a key rotated in, found at its first use past the interval")
        self.assertEqual(client().resolve(rotated, now + REREAD_INTERVAL_S + 1).kid, rotated, "a client made after it: the key it brought")
        self.assertEqual(len(calls), 2)
        revoked = MemoryAnchorState()
        revoked.mark_revoked(VECTORS["anchors"][case["anchor"]]["principal"][0]["kid"])
        with self.assertRaises(AnchorRefused, msg="its own state: the root it holds revoked"):
            client(revoked).resolve(rotated, now + REREAD_INTERVAL_S + 1)
        self.assertEqual(len(calls), 2)

    def test_a_failed_reread_keeps_none_of_its_callers_frames(self):
        """@lesson -- red with a failed reread's outcome kept by the coordinator (reply_keys.py, SharedRereads): a traceback held every
        frame it passed through, the lookup's caller's among them, as long as the directory lived."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor, step = compile_anchor(VECTORS["anchors"][case["anchor"]]), case["steps"][1]

        class Held:
            pass

        def plain():
            raise ConnectionError("the core did not answer")

        def inner():
            try:
                raise ConnectionRefusedError(61, "Connection refused")
            except ConnectionRefusedError as reason:
                raise URLError(reason) from None

        for failing in (plain, inner):
            held = []

            def fetch(failing=failing, held=held):
                inside = Held()
                held.append(weakref.ref(inside))
                failing()

            directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", fetch)

            def caller(directory=directory, held=held):
                mine = Held()
                held.append(weakref.ref(mine))
                directory.resolve(step["kid"], step["now"])

            try:
                caller()
            except OSError:
                pass
            gc.collect()
            self.assertEqual([ref() for ref in held], [None, None], f"{failing.__name__}: the fetch's frame and its caller's, gone with the failure")

    def test_a_failed_rereads_frames_go_with_its_lookup_with_no_collector(self):
        """@lesson -- red with the reread's frame holding the future it failed (reply_keys.py, _reread): the failure, its traceback and
        each frame it passed through stayed in a cycle the cyclic collector alone frees, the lookup long done."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor, step = compile_anchor(VECTORS["anchors"][case["anchor"]]), case["steps"][1]

        class Held:
            pass

        held = []

        def fetch():
            inside = Held()
            held.append(weakref.ref(inside))
            raise ConnectionError("the core did not answer")

        directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", fetch)
        gc.disable()
        try:
            # Caught by hand: assertRaises clears the frames a traceback holds, which would break the cycle the lesson is there to find.
            try:
                directory.resolve(step["kid"], step["now"])
            except ConnectionError:
                pass
            self.assertEqual([ref() for ref in held], [None], "the fetch's frame gone with the failure, the collector off")
        finally:
            gc.enable()

    def test_a_failed_reread_is_held_for_its_lookups_alone(self):
        """@lesson -- red with a reread's failure kept by the coordinator (reply_keys.py, SharedRereads): a failure whose type takes an
        argument to make, and one holding another inside it, stayed there with every frame their tracebacks passed through, the
        lookups long done, until the next reread answered."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor, step = compile_anchor(VECTORS["anchors"][case["anchor"]]), case["steps"][1]

        class Held:
            pass

        class TransportDown(Exception):
            def __new__(cls, status):
                return super().__new__(cls, status)

        def down(held):
            inside = Held()
            held.append(weakref.ref(inside))
            raise TransportDown(503)

        def grouped(held):
            def timed_out():
                inside = Held()
                held.append(weakref.ref(inside))
                raise TimeoutError("the core did not answer")

            try:
                timed_out()
            except TimeoutError as inner:
                raise RuntimeError([inner]) from None

        for failing in (down, grouped):
            held, outcomes, entered, gate = [], [], threading.Event(), threading.Event()

            def fetch(failing=failing, held=held, entered=entered, gate=gate):
                entered.set()
                gate.wait(10)
                failing(held)

            shared = SharedRereads()
            directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", fetch, shared)

            def look(directory=directory, outcomes=outcomes):
                try:
                    directory.resolve(step["kid"], step["now"])
                except Exception as error:
                    outcomes.append((type(error).__name__, str(error)))

            threads = [threading.Thread(target=look) for _ in range(3)]
            threads[0].start()
            entered.wait(10)
            for thread in threads[1:]:
                thread.start()
            time.sleep(0.05)
            gate.set()
            for thread in threads:
                thread.join(10)
            gc.collect()
            self.assertEqual(len(outcomes), 3, f"{failing.__name__}: the failure, each lookup that waited")
            self.assertEqual(len(set(outcomes)), 1, failing.__name__)
            self.assertEqual([ref() for ref in held], [None], f"{failing.__name__}: nothing of it held once its lookups had it")
            self.assertIsNone(shared.reading, f"{failing.__name__}: the coordinator free")

    def test_a_certificate_read_before_its_start_is_held_within_its_bound(self):
        """@lesson -- red with every certificate read before its start held, or the first ones let go (reply_keys.py, PENDING_LIMIT):
        past the bound, the one that starts last is the one not held, found at its start by a reread alone."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        roots, now = VECTORS["roots"], case["steps"][1]["now"]
        anchor = compile_anchor(VECTORS["anchors"][case["anchor"]])
        main = ec.derive_private_key(int.from_bytes(decode_base64url(roots["main"]["private"]["d"]), "big"), ec.SECP256R1())
        upcoming = []
        for start in range(1, PENDING_LIMIT + 2):
            numbers = ec.generate_private_key(ec.SECP256R1()).public_key().public_numbers()
            pub = {"crv": "P-256", "kty": "EC", "x": encode_base64url(numbers.x.to_bytes(32, "big")), "y": encode_base64url(numbers.y.to_bytes(32, "big"))}
            body = {"env": "prod", "exp": now + 86400, "iss": roots["main"]["kid"], "kid": thumbprint(pub), "min_ver": 1, "nbf": now + 10 * start, "pub": pub,
                    "replaces": None, "typ": "gbkey/1", "use": "reply-sign-p256", "ver": 1}
            payload = canonical_json(body).encode("utf-8")
            r, s = decode_dss_signature(main.sign(payload, ec.ECDSA(hashes.SHA256())))
            upcoming.append((encode_base64url(payload) + "." + encode_base64url(r.to_bytes(32, "big") + s.to_bytes(32, "big")), body["kid"], body["nbf"]))
        calls = []
        directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", lambda: calls.append(1) or {"certificates": [text for text, _, _ in upcoming]})
        self.assertEqual(directory.add({"certificates": [text for text, _, _ in reversed(upcoming)]}, now), [])
        for _, kid, start in upcoming[:-1]:
            self.assertEqual(directory.resolve(kid, start).kid, kid, "held: found at its start")
        self.assertEqual(len(calls), 0, "with no fetch")
        _, last, start = upcoming[-1]
        self.assertEqual(directory.resolve(last, start).kid, last, "past the bound: found at its start by one reread")
        self.assertEqual(len(calls), 1)

    def test_a_failed_reread_shared_as_it_is(self):
        """@lesson -- red with a failure made again for the lookups that waited (reply_keys.py, resolve): a lookup that waited for the
        reread raised another message than the fetch's, a file's name lost, and a failure no copy could make had each lookup fetch again."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor, step = compile_anchor(VECTORS["anchors"][case["anchor"]]), case["steps"][1]

        class Rewritten(Exception):
            def __init__(self, text):
                super().__init__(f"{text}: the core is down")

        class Strict(Exception):
            def __new__(cls, code):
                return super().__new__(cls, code)

            def __init__(self, code):
                super().__init__(f"{code}: refused")

        for failure in (FileNotFoundError(2, "No such file or directory", "/srv/certificates.json"), Rewritten("unavailable"), Strict(503)):
            calls, entered, gate, outcomes = [], threading.Event(), threading.Event(), []

            def fetch(failure=failure, calls=calls, entered=entered, gate=gate):
                calls.append(1)
                entered.set()
                gate.wait(10)
                raise failure

            directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", fetch)

            def look(directory=directory, outcomes=outcomes):
                try:
                    directory.resolve(step["kid"], step["now"])
                except Exception as error:
                    outcomes.append((type(error).__name__, str(error)))

            threads = [threading.Thread(target=look) for _ in range(3)]
            threads[0].start()
            entered.wait(10)
            for thread in threads[1:]:
                thread.start()
            time.sleep(0.05)
            gate.set()
            for thread in threads:
                thread.join(10)
            self.assertEqual(outcomes, [(type(failure).__name__, str(failure))] * 3, repr(failure))
            self.assertEqual(len(calls), 1, f"{failure!r}: one fetch")

    def test_an_interrupted_reread_frees_its_slot(self):
        """@lesson -- red with the reread's slot freed by an Exception alone (reply_keys.py, _reread): a fetch a person's Ctrl-C
        interrupted, a KeyboardInterrupt, left the reread running for ever to the clients of the process, each later miss waiting on it.
        The lookup raises it; the slot is free, and the next lookup fetches again and finds the key."""
        case = next(c for c in VECTORS["cases"] if c["name"] == "an unknown kid, resolved by one fetch that brings it; then known")
        anchor, step = compile_anchor(VECTORS["anchors"][case["anchor"]]), case["steps"][1]
        calls = []

        def fetch():
            calls.append(1)
            if len(calls) == 1:
                raise KeyboardInterrupt
            return step["serves"]

        shared = SharedRereads()
        directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", fetch, shared)
        with self.assertRaises(KeyboardInterrupt):
            directory.resolve(step["kid"], step["now"])
        self.assertIsNone(shared.reading, "the slot free")
        self.assertEqual((directory.resolve(step["kid"], step["now"]).kid, len(calls)), (step["kid"], 2), "the next lookup fetched again, the key found")

    def test_a_take_that_raised_is_taken_again_by_the_next_lookup(self):
        """@lesson -- red with a shared document marked taken before its take ended (reply_keys.py, _take_shared): a take a person's Ctrl-C
        interrupted, or whose store's load failed, left the document untaken for good, the floor it raised never raised in that client -- a
        key below it still usable, the key it brought refused within the interval. The next lookup takes it again, a held key's among them,
        with no fetch; and a take that looks a key up of its own directory takes nothing again, so that no take loops."""
        case = next(c for c in VECTORS["cases"] if c["name"].startswith("a key held below the floor a later certificate raised"))
        anchor, (held, rotated, below) = compile_anchor(VECTORS["anchors"][case["anchor"]]), case["steps"]
        for failure in (KeyboardInterrupt(), OSError("TEST: the store did not load")):
            takes, calls = [], []

            def take(document, now, failure=failure, takes=takes):
                takes.append(1)
                if len(takes) == 1:
                    raise failure
                directory.add(document, now)

            directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", lambda calls=calls: calls.append(1) or rotated["serves"], SharedRereads(), take)
            directory.add(held["document"], held["now"])
            with self.assertRaises(type(failure)):
                directory.resolve(rotated["kid"], rotated["now"])
            with self.assertRaises(AnchorRefused, msg=f"{failure!r}: the key below the floor the document raised") as refused:
                directory.resolve(below["kid"], below["now"])
            self.assertEqual(refused.exception.code, "reply_signing_key_unknown")
            self.assertEqual((directory.resolve(rotated["kid"], below["now"]).kid, len(takes), len(calls)), (rotated["kid"], 2, 1), f"{failure!r}: taken again, one fetch")
        looked = []

        def looking(document, now):
            looked.append(directory.resolve(held["added"][0], now).kid)
            directory.add(document, now)

        directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", lambda: rotated["serves"], SharedRereads(), looking)
        directory.add(held["document"], held["now"])
        self.assertEqual((directory.resolve(rotated["kid"], rotated["now"]).kid, looked), (rotated["kid"], [held["added"][0]]), "the take's own lookup took nothing again")

    def test_certificates_held_to_their_start_whose_take_raised_are_held_again(self):
        """@lesson -- red with the certificates held to their start let go before their take ended (reply_keys.py, _weigh): a take that raised
        at their start dropped them, the floor one raises never raised in that client while no reread brought it back -- the key it passes
        still usable. The next lookup weighs them again, with no fetch: the key passed refused, the one held found."""
        case = next(c for c in VECTORS["cases"] if c["name"].startswith("a certificate read before its start is held: refused before it"))
        anchor, (added, early, _, passed, started) = compile_anchor(VECTORS["anchors"][case["anchor"]]), case["steps"]
        for failure in (KeyboardInterrupt(), OSError("TEST: the store did not load")):
            calls, failing = [], []

            def take(document, now, failure=failure, failing=failing):
                if failing:
                    failing.clear()
                    raise failure
                directory.add(document, now)

            directory = ReplyKeyDirectory(anchor, MemoryAnchorState(), "prod", lambda calls=calls: calls.append(1) or early["serves"], SharedRereads(), take)
            directory.add(added["document"], added["now"])
            with self.assertRaises(AnchorRefused):
                directory.resolve(early["kid"], early["now"])
            failing.append(1)
            with self.assertRaises(type(failure)):
                directory.resolve(passed["kid"], passed["now"])
            with self.assertRaises(AnchorRefused, msg=f"{failure!r}: the key the held certificate passes") as refused:
                directory.resolve(passed["kid"], passed["now"])
            self.assertEqual(refused.exception.code, "reply_signing_key_unknown")
            self.assertEqual((directory.resolve(started["kid"], started["now"]).kid, len(calls)), (started["kid"], 1), f"{failure!r}: weighed again, one fetch")


class Anchors(unittest.TestCase):
    def test_the_anchor_and_the_snapshot_held(self):
        """@lesson a root is an EC P-256 key with exactly its members,
        two main roots may live (the release after a loss of Rp), and a snapshot is what a state writes"""
        spec = VECTORS["anchors"]["next-release"]
        compile_anchor(spec)
        main = spec["principal"][0]
        with self.assertRaises(ValueError):
            compile_anchor({**spec, "principal": [{**main, "jwk": {**main["jwk"], "alg": "ES256"}}]})
        compile_anchor(VECTORS["anchors"]["after-loss"])
        compile_anchor({**spec, "revoked": []})
        with self.assertRaises(ValueError):
            MemoryAnchorState({"minVer": {}, "revoked": "x"})
        with self.assertRaises(ValueError):
            MemoryAnchorState({"minVer": {}, "revoked": None})
        self.assertEqual(MemoryAnchorState({"minVer": {"prod/ingress-p256": 2}}).snapshot(), {"minVer": {"prod/ingress-p256": 2}, "revoked": []})
        self.assertEqual(MemoryAnchorState(None).snapshot(), {"minVer": {}, "revoked": []})
        with self.assertRaises(ValueError):
            MemoryAnchorState({"minVer": {}, "revoked": ["not a kid"]})
        with self.assertRaises(ValueError):
            MemoryAnchorState({"minVer": {"prod/ingress-p256": 2**31}, "revoked": []})
        state = MemoryAnchorState({"minVer": {"prod/ingress-p256": 2**31 - 1}, "revoked": [main["kid"]]})
        self.assertTrue(state.is_revoked(main["kid"]), "the control")


class PythonLeniencies(unittest.TestCase):
    """What Python's libraries accept that the format refuses, each beside the vector the verifier refuses."""

    def case(self, name):
        found = [c for c in VECTORS["cases"] if c["name"] == name]
        self.assertEqual(len(found), 1, name)
        return found[0]

    def test_json_reads_what_the_format_refuses(self):
        """json reads NaN, a duplicate member, 2^53 + 1 exactly, 1.0 and -0; each payload so written is refused"""
        self.assertNotEqual(json.loads('{"a":NaN}')["a"], json.loads('{"a":NaN}')["a"])
        self.assertEqual(json.loads('{"a":1,"a":2}'), {"a": 2})
        self.assertEqual(json.loads('{"a":9007199254740993}')["a"], 2**53 + 1)
        self.assertIsInstance(json.loads('{"a":1.0}')["a"], float)
        self.assertEqual(json.loads('{"a":-0}')["a"], 0)
        for name in ("not JSON: NaN as a version", "a duplicate member, two values", "an instant of 2^53 + 1, which a double reads as 2^53",
                     "a float: 2.0", "a negative zero: -0"):
            run_case(self, self.case(name))
            self.assertEqual(self.case(name)["steps"][0]["outcome"], {"refused": "anchor_malformed"}, name)

    def test_json_reads_a_floor_written_2_0_as_a_float(self):
        """@lesson json reads 2.0 as a float, where JavaScript reads the number 2; a floor and a snapshot's min_ver are read
        by their value, so the anchor written 2.0 compiles here as in TypeScript, and 2.5 in neither; and a floor past
        2^31 - 1 compiles in neither"""
        self.assertIsInstance(json.loads('{"a":2.0}')["a"], float)
        self.assertEqual(VECTORS["anchors"]["floor-written-2.0"]["floors"], {"prod/ingress-p256": 2.0})
        run_case(self, self.case("a floor written 2.0: compiled as the floor 2, one value as a JavaScript reader reads it"))
        self.assertEqual(VECTORS["anchors"]["floor-2^53+1"]["floors"], {"prod/ingress-p256": 2**53 + 1}, "read exactly, as written")
        run_case(self, self.case("a floor written 2^53 + 1, which a double reads as 2^53: not compiled"))
        self.assertEqual(MemoryAnchorState({"minVer": {"prod/ingress-p256": 2.0}}).snapshot(), {"minVer": {"prod/ingress-p256": 2}, "revoked": []})
        for value in (2.5, True, 2**31, -1):
            with self.assertRaises(ValueError, msg=repr(value)):
                MemoryAnchorState({"minVer": {"prod/ingress-p256": value}})

    def test_decode_keeps_a_byte_order_mark(self):
        """bytes.decode keeps a byte-order mark; the payload that starts with one is refused"""
        self.assertEqual(bytes((0xEF, 0xBB, 0xBF, 0x7B, 0x7D)).decode("utf-8"), chr(0xFEFF) + "{}")
        run_case(self, self.case("a byte-order mark before the JSON"))

    def test_public_numbers_accept_a_coordinate_past_the_prime(self):
        """EllipticCurvePublicNumbers takes x + p for the point whose x is 5; ec_public_key and the verifier refuse it"""
        small = VECTORS["keys"]["small"]["public"]
        x, y = decode_base64url(small["x"], 32), decode_base64url(small["y"], 32)
        unreduced = int.from_bytes(x, "big") + P256_FIELD_PRIME
        self.assertLess(unreduced, 2**256)
        ec.EllipticCurvePublicNumbers(unreduced, int.from_bytes(y, "big"), ec.SECP256R1()).public_key()
        self.assertIsNone(ec_public_key(unreduced.to_bytes(32, "big"), y))
        self.assertIsNotNone(ec_public_key(x, y), "the positive control: the same point, reduced")
        run_case(self, self.case("a coordinate not reduced: x + p, of the point whose x is 5"))


if __name__ == "__main__":
    unittest.main(verbosity=1)
