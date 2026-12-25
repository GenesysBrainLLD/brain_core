"""The runtime's start, with no model: server.py as it is, torch, gliner2 and the packages' metadata replaced by stubs, so that neither
the weights nor torch are needed. The runtime serves while it loads and, until its identity is set, answers nothing but a refusal,
503 {"error": "unavailable"}, at every step of the load, a barrier holding it there while every handler is asked; once loaded, every
handler answers with the identity, the model in eval mode on its device and torch's threads set first. And server.py as a process:
a load that fails said and the runtime ended; told to end, whatever it is at, by SIGTERM or SIGINT and in any of its threads, ended at
once. And the deploy's probe of a runtime's health (deploy/images/runtime-health.py), its status line read whole.
The real model's job runs it on the runtime's own interpreter, on every change the gold set runs for (.github/workflows/ci.yml,
tools/gold/scope.ts); by hand, with any Python 3.11:
  python -I services/masker/ner-runtime/server_test.py
"""
import contextlib
import hashlib
import http.client
import importlib.metadata
import importlib.util
import itertools
import json
import os
import shutil
import socket
import signal
import struct
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))

# The stubs' versions, which the runtime string is made of: an identity read here is the stubs'.
VERSIONS = {"gliner2": "2.1.0", "transformers": "0.0.1+stub", "tokenizers": "0.0.2+stub"}
TORCH_VERSION = "0.0.0+stub"
RUNTIME = "gliner2==2.1.0 torch==0.0.0+stub transformers==0.0.1+stub tokenizers==0.0.2+stub cpu threads=1"
# The steps of the load, in the order verify_and_load takes them once the files are checked.
STEPS = ("set_num_threads", "version gliner2", "from_pretrained", "eval", "to", "version transformers",
         "version tokenizers")
TEXT = "Ada Lovelace wrote it."
# How long a test waits for the load to reach its barrier, or to end, and for an answer: a bound, never a delay.
BOUND_S = 60
# How long a runtime told to end may take to: far more than it takes, and far less than the grace of its pod.
ENDS_S = 10
UNAVAILABLE = (503, {"error": "unavailable"})


def load_server():
    """server.py beside this file, loaded by its path: under -I the script's directory is not on sys.path. No bytecode
    is written beside it: the tree stays as checked out."""
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location("ner_runtime_server", os.path.join(HERE, "server.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


server = load_server()


def f32(x):
    """A double as the float32 nearest it, read back as a double."""
    return struct.unpack("f", struct.pack("f", x))[0]


class StubModel:
    """GLiNER2 reading three names, wherever a text has them: "Ada Lovelace" a person name, "Acme Inc" an organization's, "Paris" a
    city's, each at 0.9, returned in training mode and on no device, as from_pretrained returns the pinned model. Each text it reads is
    kept, with its labels, its threshold and whether the runtime's lock was held then; a test's `on_text` answers in its place, as
    candidates (label, start, end, score) the library decodes as its own (gliner2 2.1.0, finalize_spans)."""

    NAMES = (("Ada Lovelace", "person name"), ("Acme Inc", "company, merchant or organization name"), ("Paris", "city"))

    def __init__(self, step):
        self.step = step
        self.training = True
        self.device = None
        self.alone = []
        self.asked = []
        self.on_text = None
        self.lock = None
        self.lock_held = []

    def eval(self):
        self.step("eval")
        self.training = False
        return self

    def to(self, device):
        self.step("to")
        self.device = device
        return self

    def candidates(self, text):
        if self.on_text is not None:
            return self.on_text(text)
        out = []
        for name, label in self.NAMES:
            start = text.find(name)
            if start >= 0:
                out.append((label, start, start + len(name), 0.9))
        return out

    def extract_entities(self, text, labels, threshold, include_spans, include_confidence):
        self.alone.append(text)
        self.asked.append({"labels": list(labels), "threshold": threshold, "include_spans": include_spans,
                           "include_confidence": include_confidence})
        self.lock_held.append(self.lock is not None and self.lock.locked())
        entities = {}
        for label in labels:
            # The library's decoding: past the threshold given, compared as the library compares them, a float32 score with
            # the threshold cast to float32; greedy by score within a label.
            kept = []
            for _, s, e, score in sorted((c for c in self.candidates(text) if c[0] == label and f32(c[3]) >= f32(threshold)),
                                         key=lambda c: -c[3]):
                if not any(s < k[1] and k[0] < e for k in kept):
                    kept.append((s, e, score))
            if kept:
                # A confidence as the library gives it: a float32, read as a double.
                entities[label] = [{"start": s, "end": e, "confidence": f32(score)} for s, e, score in kept]
        return {"entities": entities}


class CountingLock:
    """A lock that counts how many times it is taken."""

    def __init__(self):
        self.inner = threading.Lock()
        self.taken = 0

    def __enter__(self):
        self.inner.acquire()
        self.taken += 1
        return self

    def __exit__(self, *exc):
        self.inner.release()

    def locked(self):
        return self.inner.locked()


class UnixConnection(http.client.HTTPConnection):
    def __init__(self, socket_path):
        super().__init__("localhost", timeout=BOUND_S)
        self.socket_path = socket_path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(BOUND_S)
        self.sock.connect(self.socket_path)


def ask(socket_path, method, route, payload=None):
    """One request, on a connection of its own: the status and the body read as JSON."""
    connection = UnixConnection(socket_path)
    try:
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        connection.request(method, route, body=body, headers={} if body is None else {"content-type": "application/json"})
        response = connection.getresponse()
        return response.status, json.loads(response.read().decode("utf-8"))
    finally:
        connection.close()


class Stubs:
    """torch, gliner2 and the packages' metadata replaced by stubs, a model directory whose files match the manifest,
    and the means to serve a runtime and run its load."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="ner")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.model_dir = os.path.join(self.dir, "model")
        os.mkdir(self.model_dir)
        files = []
        for name, data in (("config.json", b"{}"), ("model.safetensors", b"stub weights")):
            with open(os.path.join(self.model_dir, name), "wb") as f:
                f.write(data)
            files.append({"path": name, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
        # The pinned manifest, its files these: every limit, label and threshold the runtime reads is the real one.
        with open(os.path.join(HERE, "model.json")) as f:
            self.manifest = json.load(f)
        self.manifest["files"] = files

        # Where the load is held (a step's name, or None) and where it fails; what it did.
        self.hold = None
        self.fail_at = None
        self.reached = threading.Event()
        self.release = threading.Event()
        self.threads_set = []
        self.models = []
        self.servers = 0

        torch = types.ModuleType("torch")
        torch.__version__ = TORCH_VERSION
        torch.inference_mode = contextlib.nullcontext

        def set_num_threads(n):
            self.step("set_num_threads")
            self.threads_set.append(n)

        def from_pretrained(path):
            self.step("from_pretrained")
            self.models.append(StubModel(self.step))
            return self.models[-1]

        torch.set_num_threads = set_num_threads
        gliner2 = types.ModuleType("gliner2")
        gliner2.GLiNER2 = types.SimpleNamespace(from_pretrained=from_pretrained)
        saved = {name: sys.modules.get(name) for name in ("torch", "gliner2")}
        sys.modules.update(torch=torch, gliner2=gliner2)

        def restore():
            for name, module in saved.items():
                if module is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = module

        self.addCleanup(restore)

        def version(name):
            self.step("version " + name)
            return VERSIONS[name]

        patcher = mock.patch.object(importlib.metadata, "version", version)
        patcher.start()
        self.addCleanup(patcher.stop)
        # First of the cleanups: a load still held at the barrier is let go.
        self.addCleanup(lambda: self.release.set())

    def step(self, name):
        """A step of the load: held here while the test holds it here, failing here if the test fails it here."""
        if name == self.hold:
            self.reached.set()
            if not self.release.wait(BOUND_S):
                raise RuntimeError("the test never released the load")
        if name == self.fail_at:
            raise RuntimeError("the load fails at " + name)

    def serve(self, manifest=None):
        """A runtime and its server, as main() makes them before the load: the runtime and its socket's path."""
        rt = server.Runtime(manifest or self.manifest, self.model_dir, 1, "cpu")
        self.servers += 1
        socket_path = os.path.join(self.dir, "n%d.sock" % self.servers)
        httpd = server.UnixHTTPServer(socket_path, server.make_handler(rt))
        self.addCleanup(httpd.server_close)
        threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        self.addCleanup(httpd.shutdown)
        return rt, socket_path

    def start_load(self, rt):
        """verify_and_load on a thread of its own, as main() runs it beside the thread that serves: its error, if any,
        in self.load_error."""
        self.load_error = None

        def load():
            try:
                rt.verify_and_load()
            except Exception as error:  # noqa: BLE001
                self.load_error = error

        thread = threading.Thread(target=load, daemon=True)
        thread.start()
        return thread

    def end_load(self, thread):
        thread.join(BOUND_S)
        self.assertFalse(thread.is_alive(), "the load did not end")

    def assert_refusing(self, socket_path):
        self.assertEqual(ask(socket_path, "GET", "/health"), UNAVAILABLE)
        self.assertEqual(ask(socket_path, "POST", "/v1/detect", {"texts": [TEXT]}), UNAVAILABLE)

    def identity(self):
        return {
            "model": self.manifest["model"],
            "revision": self.manifest["revision"],
            "threshold": self.manifest["threshold"],
            "labels": self.manifest["labelsVersion"],
            "runtime": RUNTIME,
            "configuration": server.configuration_of(self.manifest),
        }


class LoadingTest(Stubs, unittest.TestCase):
    def test_at_every_step_of_the_load_every_handler_refuses(self):
        for step in STEPS:
            with self.subTest(step=step):
                self.hold, self.reached, self.release = step, threading.Event(), threading.Event()
                rt, socket_path = self.serve()
                load = self.start_load(rt)
                try:
                    self.assertTrue(self.reached.wait(BOUND_S), "the load never reached " + step)
                    self.assert_refusing(socket_path)
                finally:
                    self.release.set()
                    self.end_load(load)
                self.assertIsNone(self.load_error)

    def test_once_the_identity_is_set_every_handler_answers_with_it(self):
        rt, socket_path = self.serve()
        self.end_load(self.start_load(rt))
        self.assertIsNone(self.load_error)
        # What the load does before it publishes, done: torch's threads set, the model in eval mode on its device.
        self.assertEqual(self.threads_set, [1])
        self.assertEqual([(m.training, m.device) for m in self.models], [(False, "cpu")])
        identity = self.identity()
        self.assertEqual(ask(socket_path, "GET", "/health"), (200, {"status": "ok", "identity": identity}))
        self.assertEqual(ask(socket_path, "POST", "/v1/detect", {"texts": [TEXT]}),
                         (200, {"identity": identity, "spans": [[[0, 12, "person", 0.9, "Ada Lovelace"]]]}))

    def test_a_load_that_fails_at_any_step_leaves_every_handler_refusing(self):
        wrong = dict(self.manifest, files=[dict(f, sha256="0" * 64) for f in self.manifest["files"]])
        for step in ("a file's sha256",) + STEPS:
            with self.subTest(step=step):
                self.fail_at = None if step == "a file's sha256" else step
                rt, socket_path = self.serve(wrong if step == "a file's sha256" else None)
                self.end_load(self.start_load(rt))
                self.assertIsInstance(self.load_error, RuntimeError)
                self.assert_refusing(socket_path)


class DetectTest(Stubs, unittest.TestCase):
    """/v1/detect once the model is loaded: the manifest's labels asked, and nothing else, at the lowest threshold; each label's
    spans past its own threshold, every reading of a stretch given, of two labels of one reading the higher; each text read
    alone, under the call's one lock; no other route. The thresholds and the labels are the pinned manifest's."""

    def setUp(self):
        super().setUp()
        self.rt, self.socket_path = self.serve()
        self.end_load(self.start_load(self.rt))
        self.assertIsNone(self.load_error)
        self.model = self.models[-1]
        self.lock = CountingLock()
        self.rt.lock = self.model.lock = self.lock

    def label_of(self, reading):
        return next(label for label, r, _ in self.manifest["labels"] if r == reading)

    def threshold_of(self, label):
        return next(t for l, _, t in self.manifest["labels"] if l == label)

    def detect(self, texts):
        status, body = ask(self.socket_path, "POST", "/v1/detect", {"texts": texts})
        self.assertEqual(status, 200, body)
        self.assertEqual(body["identity"], self.identity())
        return body["spans"]

    def test_the_manifest_labels_are_asked_and_nothing_else_at_the_lowest_threshold(self):
        """No decoy: the model is asked the manifest's labels, in their order, and no label beside them; at the lowest of their
        thresholds, which is the manifest's own."""
        self.detect(["Ada Lovelace met Acme Inc in Paris."])
        labels = [label for label, _, _ in self.manifest["labels"]]
        self.assertEqual(self.model.asked, [{"labels": labels, "threshold": self.manifest["threshold"], "include_spans": True,
                                             "include_confidence": True}])
        self.assertEqual(self.manifest["threshold"], min(t for _, _, t in self.manifest["labels"]))

    def test_every_reading_past_its_own_threshold_and_none_under_it(self):
        """Each label's spans at or past its own threshold are given, under it none: one label's threshold is never another's."""
        person = self.label_of("person")
        tp = self.threshold_of(person)
        # The other: the manifest's first label of another reading and another threshold.
        other, reading, tc = next((l, r, t) for l, r, t in self.manifest["labels"] if r != "person" and t != tp)
        text = "Ada Bob Cy Dee"
        self.model.on_text = lambda t: [(person, 0, 3, tp), (person, 4, 7, tp - 1e-3), (other, 8, 10, tc), (other, 11, 14, tc - 1e-3)]
        self.assertEqual(self.detect([text]), [[[0, 3, "person", round(tp, 6), "Ada"], [8, 10, reading, round(tc, 6), "Cy"]]])
        # A score past the lowest threshold and under the label's own is no span: read at the other label's threshold, the
        # span under its own would be given.
        low = min(tp, tc) + (abs(tp - tc) / 2)
        hi_label = person if tp > tc else other
        self.model.on_text = lambda t: [(hi_label, 0, 3, low)]
        self.assertEqual(self.detect([text]), [[]])

    def test_a_score_is_held_to_its_threshold_in_float32_as_the_library_holds_it(self):
        """The library compares a float32 score with the threshold cast to float32: a score of exactly float32(t), under t as a
        double for 0.02, 0.03 and 0.9, is past a label's own threshold and given; the float32 just under it is not."""
        label, reading, t = next((l, r, t) for l, r, t in self.manifest["labels"] if f32(t) < t)
        at = f32(t)
        under = struct.unpack("f", struct.pack("I", struct.unpack("I", struct.pack("f", at))[0] - 1))[0]
        self.model.on_text = lambda text: [(label, 0, 3, at), (label, 4, 7, under)]
        self.assertEqual(self.detect(["Ada Bob"]), [[[0, 3, reading, round(at, 6), "Ada"]]])

    def test_two_readings_of_one_stretch_are_both_given(self):
        person, country = self.label_of("person"), self.label_of("country")
        self.model.on_text = lambda t: [(person, 0, 6, 0.9), (country, 0, 6, 0.8)]
        self.assertEqual(self.detect(["Jordan wrote."]), [[[0, 6, "country", 0.8, "Jordan"], [0, 6, "person", 0.9, "Jordan"]]])

    def test_two_labels_of_one_reading_over_one_stretch_are_one_span_the_higher(self):
        """A category asked in two phrasings is one reading: over one stretch, the higher score's span alone; apart, both."""
        two = [label for label, reading, _ in self.manifest["labels"] if reading == "bank_account"]
        self.assertEqual(len(two), 2, "the manifest asks the bank account in two phrasings")
        a, b = two
        text = "Account 12345678 and 87654321"
        self.model.on_text = lambda t: [(a, 8, 16, 0.6), (b, 8, 16, 0.7)]
        self.assertEqual(self.detect([text]), [[[8, 16, "bank_account", 0.7, "12345678"]]])
        self.model.on_text = lambda t: [(a, 0, 16, 0.8), (b, 8, 16, 0.7)]
        self.assertEqual(self.detect([text]), [[[0, 16, "bank_account", 0.8, "Account 12345678"]]])
        self.model.on_text = lambda t: [(a, 8, 16, 0.6), (b, 21, 29, 0.7)]
        self.assertEqual(self.detect([text]), [[[8, 16, "bank_account", 0.6, "12345678"], [21, 29, "bank_account", 0.7, "87654321"]]])

    def test_no_classify_route_a_request_to_it_is_refused_and_the_model_never_asked(self):
        for route in ("/v1/classify", "/v1/detect/", "/v1/types"):
            with self.subTest(route=route):
                self.assertEqual(ask(self.socket_path, "POST", route, {"texts": [TEXT]}), (404, {"error": "not_found"}))
        self.assertEqual(self.model.alone, [])

    def test_a_manifest_whose_threshold_is_not_its_labels_lowest_or_that_asks_a_label_twice_is_refused(self):
        lowest = min(t for _, _, t in self.manifest["labels"])
        for wrong in (dict(self.manifest, threshold=lowest + 0.01), dict(self.manifest, threshold=lowest / 2),
                      dict(self.manifest, labels=self.manifest["labels"] + [self.manifest["labels"][0]]),
                      dict(self.manifest, labels=[[l, r, 1.0] if i == 0 else [l, r, t]
                                                  for i, (l, r, t) in enumerate(self.manifest["labels"])])):
            with self.subTest(wrong=str(wrong["threshold"]) + " " + str(len(wrong["labels"]))):
                with self.assertRaises(RuntimeError):
                    server.Runtime(wrong, self.model_dir, 1, "cpu")
        server.Runtime(self.manifest, self.model_dir, 1, "cpu")

    def test_each_text_is_read_alone_under_the_call_lock_and_a_call_past_the_limit_is_refused(self):
        texts = ["Ada Lovelace wrote it.", "nobody", "Paris, Acme Inc"]
        self.assertEqual(self.detect(texts), [[[0, 12, "person", 0.9, "Ada Lovelace"]], [],
                                              [[0, 5, "city", 0.9, "Paris"], [7, 15, "organization", 0.9, "Acme Inc"]]])
        self.assertEqual(self.model.alone, texts)
        self.assertEqual((self.lock.taken, self.model.lock_held), (1, [True, True, True]))
        max_texts = self.manifest["limits"]["maxTexts"]
        self.assertEqual(ask(self.socket_path, "POST", "/v1/detect", {"texts": ["Paris"] * (max_texts + 1)}),
                         (413, {"error": "refused"}))
        max_chars = self.manifest["limits"]["maxChars"]
        self.assertEqual(ask(self.socket_path, "POST", "/v1/detect", {"texts": ["x" * (max_chars + 1)]}), (413, {"error": "refused"}))
        self.assertEqual(self.detect(["x" * max_chars]), [[]], "at the limit, read")


class StartTest(unittest.TestCase):
    """server.py as its start runs it, a process of its own on a socket: a load that fails said on its standard error, one line of
    the failure's kind and message, and the runtime ended with status 1; SIGTERM ending it with status 0 while it hashes its files."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="nerstart")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.model_dir = os.path.join(self.dir, "model")
        os.mkdir(self.model_dir)
        self.socket_path = os.path.join(self.dir, "s")

    def start(self, files):
        with open(os.path.join(HERE, "model.json")) as f:
            manifest = dict(json.load(f), files=files)
        path = os.path.join(self.dir, "model.json")
        with open(path, "w") as f:
            json.dump(manifest, f)
        proc = subprocess.Popen([sys.executable, "-I", os.path.join(HERE, "server.py"), "--manifest", path, "--model-dir", self.model_dir,
                                 "--uds", self.socket_path], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

        def stop():
            if proc.poll() is None:
                proc.kill()
            proc.communicate()
        self.addCleanup(stop)
        return proc

    def ended(self, proc):
        """Its status and what it said, once it has ended; a runtime alive past the bound fails the test, killed."""
        try:
            _, said = proc.communicate(timeout=BOUND_S)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            self.fail("the runtime was still alive %d s after its start" % BOUND_S)
        return proc.returncode, said.decode("utf-8")

    def test_a_load_that_fails_is_said_on_one_line_and_the_runtime_ends(self):
        with open(os.path.join(self.model_dir, "model.safetensors"), "wb") as f:
            f.write(b"other weights")
        absent = os.path.join(self.model_dir, "config.json")
        for files, why in (([{"path": "model.safetensors", "sha256": "0" * 64}], "RuntimeError: a model file does not match the manifest"),
                           ([{"path": "config.json", "sha256": "0" * 64}], "FileNotFoundError: [Errno 2] No such file or directory: '%s'" % absent)):
            with self.subTest(why=why):
                self.assertEqual(self.ended(self.start(files)), (1, "the NER runtime did not load: %s\n" % why))

    def test_sigterm_ends_the_runtime_while_it_loads(self):
        size = 16 << 30
        with open(os.path.join(self.model_dir, "model.safetensors"), "wb") as f:
            f.truncate(size)
        proc = self.start([{"path": "model.safetensors", "sha256": "0" * 64}])
        for _ in range(BOUND_S * 20):
            if os.path.exists(self.socket_path) or proc.poll() is not None:
                break
            threading.Event().wait(0.05)
        self.assertEqual(ask(self.socket_path, "GET", "/health"), UNAVAILABLE, "the control: serving, still hashing its files")
        proc.send_signal(signal.SIGTERM)
        self.assertEqual(self.ended(proc), (0, ""))


# server.py run as a process's main, its packages stubs whose one pass says it has begun and never ends; and one thread more, which gives
# itself the signal it is told, or the main thread: the system may have any thread of a process take the process's.
IN_ANOTHER_THREAD = """
import contextlib, importlib.metadata, os, runpy, signal, sys, threading, time, types

told, begun = int(sys.argv[1]), sys.argv[2]
sys.argv = sys.argv[3:]
# Its end late, as on a busy machine: whatever else the signal has a thread of it say or do comes first.
leave = os._exit
os._exit = lambda status: (time.sleep(0.2), leave(status))


def give():
    given = os.read(told, 2)
    if not given:
        os._exit(3)
    signal.pthread_kill(threading.main_thread().ident if given[1] else threading.get_ident(), given[0])
    threading.Event().wait()


class Model:
    def eval(self):
        return self

    def to(self, device):
        return self

    def extract_entities(self, *args, **kwargs):
        open(begun, "x").close()
        threading.Event().wait()


sys.modules["torch"] = types.SimpleNamespace(__version__="0.0.0+stub", set_num_threads=lambda n: None,
                                             inference_mode=contextlib.nullcontext)
sys.modules["gliner2"] = types.SimpleNamespace(GLiNER2=types.SimpleNamespace(from_pretrained=lambda path: Model()))
importlib.metadata.version = lambda name: "2.1.0"
threading.Thread(target=give, daemon=True).start()
runpy.run_path(sys.argv[0], run_name="__main__")
"""


class EndTest(Stubs, unittest.TestCase):
    """server.py as a process, told to end: ended at once, its status 0 and nothing said, whatever it is at and whichever of its threads
    takes the signal; a SIGINT its start has it ignore leaves it as it was."""

    def setUp(self):
        super().setUp()
        self.socket_path = os.path.join(self.dir, "s")
        self.begun = os.path.join(self.dir, "begun")

    def start(self, state="idle", sigint=signal.SIG_DFL):
        """The process, at what it is to be told at: idle; in a pass; or loading, hashing a file too long to end. And the pipe that tells
        its thread a signal. `sigint` is what its start has it do with a SIGINT, whatever this one's start has it do."""
        manifest = dict(self.manifest)
        if state == "loading":
            with open(os.path.join(self.model_dir, "long"), "wb") as f:
                f.truncate(16 << 30)
            manifest["files"] = [{"path": "long", "sha256": "0" * 64}]
        path = os.path.join(self.dir, "model.json")
        with open(path, "w") as f:
            json.dump(manifest, f)
        told, tell = os.pipe()
        self.addCleanup(os.close, tell)
        proc = subprocess.Popen([sys.executable, "-I", "-c", IN_ANOTHER_THREAD, str(told), self.begun, os.path.join(HERE, "server.py"),
                                 "--manifest", path, "--model-dir", self.model_dir, "--uds", self.socket_path],
                                preexec_fn=lambda: signal.signal(signal.SIGINT, sigint), pass_fds=(told,),
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        os.close(told)

        def stop():
            if proc.poll() is None:
                proc.kill()
            proc.communicate()
        self.addCleanup(stop)
        self.wait(proc, lambda: self.health() == (503 if state == "loading" else 200))
        if state == "in a pass":
            def leave():
                with contextlib.suppress(OSError, http.client.HTTPException):
                    ask(self.socket_path, "POST", "/v1/detect", {"texts": [TEXT]})
            threading.Thread(target=leave, daemon=True).start()
            self.wait(proc, lambda: os.path.exists(self.begun))
            os.unlink(self.begun)
        return proc, tell

    def health(self):
        try:
            return ask(self.socket_path, "GET", "/health")[0]
        except OSError:
            return None

    def wait(self, proc, reached):
        deadline = time.monotonic() + BOUND_S
        while not reached():
            self.assertTrue(proc.poll() is None and time.monotonic() < deadline, "the control: it got to where it is to be told")
            time.sleep(0.02)

    def ended(self, proc):
        """Its status and what it said, once it has ended; one that goes on past the bound fails the test, killed."""
        try:
            _, said = proc.communicate(timeout=ENDS_S)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            self.fail("the runtime goes on %d s after it was told to end" % ENDS_S)
        return proc.returncode, said.decode("utf-8")

    def test_told_to_end_it_ends_at_once_whatever_it_is_at_whichever_of_its_threads_takes_the_signal(self):
        # @lesson -- a handler of Python's runs on the main thread, which a signal another thread takes wakes from no wait: with the runtime's
        # end left to one, told to end it goes on, and its pod takes its whole grace.
        for state, signum, main in itertools.product(("idle", "in a pass", "loading"), (signal.SIGTERM, signal.SIGINT), (False, True)):
            with self.subTest(state=state, signal=signum.name, thread="the main" if main else "another"):
                proc, tell = self.start(state)
                os.write(tell, bytes([signum, main]))
                self.assertEqual(self.ended(proc), (0, ""))

    def test_a_sigint_its_start_has_it_ignore_is_left_to_the_start(self):
        # As ./tools/up starts it: every process of a terminal's group hears its Ctrl-C, which is the command's to answer, the masker ended
        # before what it asks (tools/product/up.ts).
        proc, _ = self.start(sigint=signal.SIG_IGN)
        proc.send_signal(signal.SIGINT)
        time.sleep(0.5)
        self.assertEqual((proc.poll(), self.health()), (None, 200))
        proc.send_signal(signal.SIGTERM)
        self.assertEqual(self.ended(proc), (0, ""))


PROBE = os.path.join(HERE, "..", "..", "..", "deploy", "images", "runtime-health.py")


class HealthProbeTest(unittest.TestCase):
    """The deploy's probe of a runtime, as Kubernetes runs it beside the masker: health where the status line is 200, read whole however
    many reads it comes in; any other line, or none, a failure."""

    def probed(self, parts):
        folder = tempfile.mkdtemp(dir="/tmp")
        path = os.path.join(folder, "s")
        server = socket.socket(socket.AF_UNIX)
        server.bind(path)
        server.listen(1)

        def answer():
            conn, _ = server.accept()
            with conn:
                conn.recv(1024)
                for part in parts:
                    conn.sendall(part)
                    time.sleep(0.05)

        thread = threading.Thread(target=answer)
        thread.start()
        try:
            return subprocess.run([sys.executable, "-I", PROBE, path], timeout=BOUND_S).returncode
        finally:
            thread.join(BOUND_S)
            server.close()
            shutil.rmtree(folder)

    def test_a_status_line_of_200_in_two_reads_is_health(self):
        self.assertEqual(self.probed([b"HTTP/1.0 2", b"00 OK\r\nContent-Length: 2\r\n\r\n{}"]), 0)

    def test_another_status_a_line_cut_short_or_none_is_a_failure(self):
        for parts in ([b"HTTP/1.0 503 Service Unavailable\r\n\r\n"], [b"HTTP/1.0 2"], [], [b"x 200 y\r\n"]):
            with self.subTest(parts=parts):
                self.assertEqual(self.probed(parts), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
