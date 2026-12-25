"""The judge's runtime with no model: server.py as it is, mlx, mlx_lm and the packages' metadata replaced by stubs, the model's process a
thread of the test's own running the real one's loop. The runtime serves while it loads and answers nothing but 503 until its identity
is set: each stub is a step of the load, at which a barrier holds it while every handler is asked. Then the pass itself, the chat
template asked as the manifest says, one sequence, the softmax's two answers and their ratio; every bound of the wire; a client that
leaves, or a deadline that passes, during its pass ending the model's process, one that leaves while it waits never read; a load that
fails putting the runtime down, saying why; and server.py as its start runs it: told to end, whatever it is at, by SIGTERM or SIGINT and
in any of its threads, ended at once, its model's process with it. The real model's job runs it on the runtime's own interpreter
(.github/workflows/ci.yml); by hand, with any Python 3.11:
  python -I tools/tests/confinement.py services/masker/judge-runtime/server_test.py
"""
import contextlib
import errno
import hashlib
import http.client
import importlib.metadata
import importlib.util
import itertools
import json
import math
import os
import platform
import queue
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))

# The stubs' versions, which the runtime string is made of; mlx-lm's is the manifest's, which the load requires.
VERSIONS = {"mlx": "0.0.1+stub", "mlx-lm": "0.32.2", "mlx-metal": "0.0.2+stub", "mlx-cuda-13": "0.0.3+stub",
            "transformers": "0.0.4+stub", "tokenizers": "0.0.5+stub"}
RUNTIME = ("mlx==0.0.1+stub mlx-lm==0.32.2 mlx-metal==0.0.2+stub transformers==0.0.4+stub tokenizers==0.0.5+stub python=="
           + platform.python_version())
# The steps of the load, in the order verify_and_load takes them once the files are checked: the warm-up's passes and its proposals last.
STEPS = ("version mlx-lm", "load", "encode A", "encode B", "metal", "processor", "device_info", "driver", "version mlx",
         "version mlx-metal", "version transformers", "version tokenizers", "pass", "generate")
# The stub tokenizer's vocabulary, and the token each answer starts with.
VOCAB = 50
ANSWER_IDS = {"A": 7, "B": 11}
TEXT = "Name 1: Alice Walker\nPassage 1a: met «Alice Walker» there."
# How long a test waits for the load, an answer or a request to queue: a bound, never a delay.
BOUND_S = 60
# How long a runtime told to end may take to: far more than it takes, and far less than the grace of its pod.
ENDS_S = 10
UNAVAILABLE = (503, {"error": "unavailable"})
JUDGE_SHA256 = "ed6dc99c983898716b8508074cdff779dc758151ade1792d61e237f2cd42ed23"
PROPOSER_SHA256 = "bf6c49effb3e481709a528eb7384d0ea24c0a930bfd6c3d3e3a34694f8ea4dd4"


def load_server():
    """server.py beside this file, loaded by its path: under -I the script's directory is not on sys.path. No bytecode is
    written beside it: the tree stays as checked out."""
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location("judge_runtime_server", os.path.join(HERE, "server.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


server = load_server()


def read_manifest():
    with open(os.path.join(HERE, "model.json"), encoding="utf-8") as f:
        return json.load(f)


def softmax(values):
    top = max(values)
    exps = [math.exp(v - top) for v in values]
    total = sum(exps)
    return [e / total for e in exps]


class StubArray:
    """An mlx array as far as the pass reads one: indexed by a position or a tuple of them, read as a float."""

    def __init__(self, value):
        self.value = value

    def __getitem__(self, key):
        value = self.value
        for k in key if isinstance(key, tuple) else (key,):
            value = value[k]
        return StubArray(value)

    def __float__(self):
        return float(self.value)


class StubTokenizer:
    """A chat template that writes its messages out, each character of a text one token, and an answer's letter a first token of
    its own followed by another, so that the runtime is seen taking the first. What the template was asked is kept."""

    def __init__(self, step):
        self.step = step
        self.templated = []
        # What the runtime asks of the tokenizer's model, in its order: its cache of words resized, and each text encoded.
        self.events = []
        self._tokenizer = types.SimpleNamespace(backend_tokenizer=types.SimpleNamespace(model=types.SimpleNamespace(
            _resize_cache=lambda size: self.events.append(("words cached", size)))))

    def apply_chat_template(self, messages, **kwargs):
        self.templated.append((messages, kwargs))
        return "".join("<%s>%s" % (m["role"], m["content"]) for m in messages) + "<assistant>"

    def encode(self, text, **kwargs):
        self.events.append(("encode", text))
        if kwargs:
            self.step("encode " + text)
            if kwargs != {"add_special_tokens": False}:
                raise RuntimeError("an answer encoded with its special tokens")
            return [ANSWER_IDS[text], 3]
        return [ord(c) % VOCAB for c in text]


class StubModel:
    """The model's forward pass: the logits of every position of the one sequence it is given, `logits` at the last. Each call is
    kept, with whether the runtime's lock was held then; `gate`, when set, holds a call until it is opened, and tells `entered`; `failing`
    raises with a text."""

    def __init__(self, step):
        self.step = step
        self.logits = [0.1 * (i % 7) for i in range(VOCAB)]
        self.calls = []
        self.lock = None
        self.lock_held = []
        self.gate = None
        self.entered = threading.Event()
        self.failing = False

    def __call__(self, inputs, **kwargs):
        self.step("pass")
        self.calls.append((inputs.value, kwargs))
        self.lock_held.append(self.lock is not None and self.lock.locked())
        if self.failing:
            raise RuntimeError("Alice Walker")
        self.entered.set()
        if self.gate is not None and not self.gate.wait(BOUND_S):
            raise RuntimeError("the test never opened the gate")
        (sequence,) = inputs.value
        return StubArray([[[0.0] * VOCAB] * (len(sequence) - 1) + [list(self.logits)]])


class Shaped:
    """An mlx array as the recurrence's routing reads one: its shape and its dtype."""

    def __init__(self, shape, dtype="bfloat16"):
        self.shape, self.dtype = tuple(shape), dtype
        self.ndim = len(self.shape)


class CountingLock:
    """A lock that counts how many times it is taken."""

    def __init__(self):
        self.inner = threading.Lock()
        self.taken = 0

    def acquire(self, timeout=-1):
        taken = self.inner.acquire(timeout=timeout)
        self.taken += 1 if taken else 0
        return taken

    def release(self):
        self.inner.release()

    def locked(self):
        return self.inner.locked()


class InlineChild:
    """The model's process as a thread of the test's own, so that the stubs serve it: server.model_process itself, each line it is told
    and each it says a line of JSON as the real pipes carry them; ended, or dead on its own, it says nothing more and reads no request
    more, its pipe refusing one."""

    def __init__(self, manifest, model_dir):
        self.requests = queue.Queue()
        self.heard = queue.Queue()
        self.ended = False
        self.dead = False

        def lines():
            while True:
                line = self.requests.get()
                if line is None:
                    return
                yield line

        def say(message):
            if not self.ended:
                self.heard.put(json.loads(json.dumps(message, ensure_ascii=True, separators=(",", ":"))))

        threading.Thread(target=server.model_process, args=(manifest, model_dir, lines(), say), daemon=True).start()

    def tell(self, message):
        if self.dead:
            raise BrokenPipeError()
        self.requests.put(json.dumps(message, ensure_ascii=True, separators=(",", ":")))

    def next(self, timeout):
        return self.heard.get(timeout=timeout)

    def alive(self):
        return not (self.ended or self.dead)

    def die(self):
        self.dead = True
        self.requests.put(None)

    def end(self):
        self.ended = True
        self.requests.put(None)


class UnixConnection(http.client.HTTPConnection):
    def __init__(self, socket_path):
        super().__init__("localhost", timeout=BOUND_S)
        self.socket_path = socket_path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(BOUND_S)
        self.sock.connect(self.socket_path)


def ask(socket_path, method, route, payload=None, raw=None, length=None):
    """One request, on a connection of its own: the status and the body read as JSON. A payload is sent as JSON, `raw` as its
    bytes, `length` as the content-length declared with no body after it."""
    connection = UnixConnection(socket_path)
    try:
        body = raw if raw is not None else None if payload is None else json.dumps(payload).encode("utf-8")
        if length is None:
            connection.request(method, route, body=body, headers={} if body is None else {"content-type": "application/json"})
        else:
            connection.putrequest(method, route)
            connection.putheader("content-length", str(length))
            connection.endheaders()
        response = connection.getresponse()
        return response.status, json.loads(response.read().decode("utf-8"))
    finally:
        connection.close()


class Stubs:
    """mlx, mlx_lm, the machine's readers and the packages' metadata replaced by stubs, a model directory whose files match the
    manifest, and the means to serve a runtime and run its load."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="judge")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.model_dir = os.path.join(self.dir, "model")
        os.mkdir(self.model_dir)
        files = []
        for name, data in (("config.json", b"{}"), ("model.safetensors", b"stub weights" * 100_000)):
            with open(os.path.join(self.model_dir, name), "wb") as f:
                f.write(data)
            files.append({"path": name, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
        # The pinned manifest, its files these: every instruction, template, limit and threshold the runtime reads is the real one.
        self.manifest = read_manifest()
        self.manifest["files"] = files

        # Where the load is held (a step's name, or None) and where it fails; what it did.
        self.hold = None
        self.fail_at = None
        self.reached = threading.Event()
        self.release = threading.Event()
        self.metal, self.cuda = True, False
        self.versions = dict(VERSIONS)
        self.models, self.tokenizers, self.loads, self.generated = [], [], [], []
        self.reply = '{"groups": [[1, 2]]}'
        self.servers = 0
        # Why the runtime went down, each time it did: the front's down, which main() makes end the process.
        self.downs = []
        self.cache_limits = []
        self.clears = []

        mx = types.ModuleType("mlx.core")
        mx.array = StubArray
        mx.softmax = lambda a: StubArray(softmax(a.value))
        mx.metal = types.SimpleNamespace(is_available=lambda: self.step("metal") or self.metal)
        mx.cuda = types.SimpleNamespace(is_available=lambda: self.step("cuda") or self.cuda)
        mx.default_device = lambda: "the default device"
        mx.set_cache_limit = self.cache_limits.append
        mx.clear_cache = lambda: self.clears.append(len(self.clears))
        mx.device_info = lambda device: self.step("device_info") or {"device_name": "Stub GPU of " + device}
        mx.float32 = "float32"
        mx.zeros = lambda shape, dtype: Shaped(shape, dtype)
        mx.sigmoid = lambda x: Shaped(x.shape, x.dtype)
        self.kernels, self.launches, self.own = [], [], []

        def cuda_kernel(**declared):
            self.kernels.append(declared)

            def launch(**call):
                self.launches.append(call)
                return [Shaped(shape, dtype) for shape, dtype in zip(call["output_shapes"], call["output_dtypes"])]
            return launch

        mx.fast = types.SimpleNamespace(cuda_kernel=cuda_kernel)
        mlx = types.ModuleType("mlx")
        mlx.__path__ = []
        mlx.core = mx

        def load(path):
            self.step("load")
            self.loads.append(path)
            self.models.append(StubModel(self.step))
            self.tokenizers.append(StubTokenizer(self.step))
            return self.models[-1], self.tokenizers[-1]

        def generate(model, tokenizer, *, prompt, max_tokens, verbose):
            self.step("generate")
            self.generated.append({"model": model, "tokenizer": tokenizer, "prompt": prompt, "max_tokens": max_tokens,
                                   "verbose": verbose, "locked": model.lock is not None and model.lock.locked()})
            return self.reply

        mlx_lm = types.ModuleType("mlx_lm")
        mlx_lm.__path__ = []
        mlx_lm.load = load
        mlx_lm.generate = generate
        # mlx-lm's recurrence, and a model's module that imported it by name, as mlx-lm's model modules do.
        gated_delta = types.ModuleType("mlx_lm.models.gated_delta")

        def own(*args, **kwargs):
            self.own.append((args, kwargs))
            return "mlx-lm's own path"

        gated_delta.gated_delta_update = own
        gated_delta.compute_g = lambda A_log, a, dt_bias: Shaped(a.shape, "float32")
        models = types.ModuleType("mlx_lm.models")
        models.__path__ = []
        models.gated_delta = gated_delta
        a_model = types.ModuleType("mlx_lm.models.a_model")
        a_model.gated_delta_update = own
        mlx_lm.models = models
        self.a_model, self.own_update = a_model, own
        names = ("mlx", "mlx.core", "mlx_lm", "mlx_lm.models", "mlx_lm.models.gated_delta", "mlx_lm.models.a_model")
        saved = {name: sys.modules.get(name) for name in names}
        sys.modules.update({"mlx": mlx, "mlx.core": mx, "mlx_lm": mlx_lm, "mlx_lm.models": models,
                            "mlx_lm.models.gated_delta": gated_delta, "mlx_lm.models.a_model": a_model})

        def restore():
            for name, module in saved.items():
                if module is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = module

        self.addCleanup(restore)

        def version(name):
            self.step("version " + name)
            return self.versions[name]

        # Each load's runtime kept, and its error, as the model's process meets them: its loop says them as failed alone.
        self.runtimes, self.children = [], []
        test = self

        class Recorded(server.Runtime):
            def verify_and_load(self):
                test.runtimes.append(self)
                try:
                    super().verify_and_load()
                except Exception as error:
                    test.load_error = error
                    raise

        for patcher in (mock.patch.object(importlib.metadata, "version", version),
                        mock.patch.object(server, "processor", lambda: self.step("processor") or "Stub CPU"),
                        mock.patch.object(server, "driver", lambda: self.step("driver") or "Stub driver 1.0"),
                        mock.patch.object(server, "Runtime", Recorded)):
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
        """A runtime's front and its server, as main() makes them before the load, its model's processes threads of the test's: the
        front and its socket's path."""
        manifest = manifest or self.manifest

        def start():
            self.children.append(InlineChild(manifest, self.model_dir))
            return self.children[-1]

        front = server.Front(manifest, start, self.downs.append)
        self.servers += 1
        socket_path = os.path.join(self.dir, "j%d.sock" % self.servers)
        httpd = server.UnixHTTPServer(socket_path, server.make_handler(front))
        self.addCleanup(httpd.server_close)
        threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        self.addCleanup(httpd.shutdown)
        return front, socket_path

    def start_load(self, front):
        """The front's launch on a thread of its own, as main() runs it beside the thread that serves: the load's error in self.load_error."""
        self.load_error = None
        thread = threading.Thread(target=front.launch, daemon=True)
        thread.start()
        return thread

    def end_load(self, thread):
        thread.join(BOUND_S)
        self.assertFalse(thread.is_alive(), "the load did not end")

    def loaded(self):
        rt, socket_path = self.serve()
        self.end_load(self.start_load(rt))
        self.assertIsNone(self.load_error)
        self.assertEqual(self.downs, [])
        return rt, socket_path

    def assert_refusing(self, socket_path):
        self.assertEqual(ask(socket_path, "GET", "/health"), UNAVAILABLE)
        self.assertEqual(ask(socket_path, "POST", "/v1/score", {"text": TEXT}), UNAVAILABLE)
        self.assertEqual(ask(socket_path, "POST", "/v1/propose", {"text": TEXT}), UNAVAILABLE)

    def machine(self, accelerator="metal Stub GPU of the default device"):
        return {"machine": platform.machine(), "system": platform.platform(), "processor": "Stub CPU", "accelerator": accelerator,
                "driver": "Stub driver 1.0"}

    def identity(self, runtime=RUNTIME, machine=None):
        configuration = server.configuration_of(self.manifest)
        machine = machine or self.machine()
        return {
            "model": self.manifest["model"], "revision": self.manifest["revision"], "configuration": configuration,
            "runtime": runtime, "machine": machine, "fingerprint": server.fingerprint_of(configuration, runtime, machine),
            "threshold": self.manifest["threshold"],
            "instructions": {"judge": self.manifest["judge"]["instruction"], "propose": self.manifest["proposer"]["instruction"]},
        }


class ManifestTest(unittest.TestCase):
    def test_the_manifest_alone_names_the_model_its_revision_every_file_and_the_instructions_the_scores_were_measured_with(self):
        manifest = read_manifest()
        self.assertEqual((manifest["model"], manifest["licence"], manifest["library"]),
                         ("mlx-community/Qwen3.5-4B-MLX-4bit", "Apache-2.0", "mlx-lm==0.32.2"))
        self.assertRegex(manifest["revision"], r"\A[0-9a-f]{40}\Z")
        self.assertEqual(len(manifest["files"]), 12)
        self.assertEqual(len({f["path"] for f in manifest["files"]}), 12)
        for f in manifest["files"]:
            self.assertEqual(set(f), {"path", "sha256", "bytes"}, f["path"])
            self.assertRegex(f["sha256"], r"\A[0-9a-f]{64}\Z", f["path"])
            self.assertTrue(isinstance(f["bytes"], int) and f["bytes"] > 0, f["path"])
        self.assertEqual(manifest["template"], {"add_generation_prompt": True, "enable_thinking": False})
        self.assertEqual((manifest["judge"]["answers"], manifest["proposer"]["maxTokens"], manifest["threshold"]), (["A", "B"], 400, 0.5))
        self.assertEqual(manifest["limits"], {"maxChars": 24000, "maxQueued": 8, "cacheBytes": 1 << 30,
                                              "warm": {"windowCodePoints": 320, "pageCodePoints": 6000}})
        self.assertIsInstance(manifest["numeric"], str)
        # The recurrence's kernel on CUDA is a numeric mode of its own: the configuration the fingerprint covers names it, so that a
        # score it changes is under another fingerprint.
        self.assertIn("gated delta recurrence in one kernel a layer, on CUDA as on Metal", manifest["numeric"])
        # The instructions byte for byte: the scores were measured with these texts, the names' marks U+00AB and U+00BB among them.
        judge = manifest["judge"]["instruction"]
        self.assertEqual(hashlib.sha256(judge.encode("utf-8")).hexdigest(), JUDGE_SHA256)
        self.assertEqual(hashlib.sha256(manifest["proposer"]["instruction"].encode("utf-8")).hexdigest(), PROPOSER_SHA256)
        self.assertEqual([c for c in judge if ord(c) > 0x7F], ["«", "»"])
        # No line of the runtime names the model or its revision: the manifest does, alone.
        with open(os.path.join(HERE, "server.py"), encoding="utf-8") as f:
            source = f.read()
        for named in (manifest["model"], manifest["model"].split("/")[1], manifest["revision"], manifest["files"][4]["sha256"]):
            self.assertNotIn(named, source)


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

    def test_once_the_identity_is_set_every_handler_answers_with_its_fingerprint(self):
        rt, socket_path = self.loaded()
        self.assertEqual(self.loads, [self.model_dir])
        identity = self.identity()
        self.assertEqual(ask(socket_path, "GET", "/health"), (200, {"status": "ok", "identity": identity}))
        status, scored = ask(socket_path, "POST", "/v1/score", {"text": TEXT})
        self.assertEqual((status, set(scored), scored["fingerprint"]), (200, {"fingerprint", "score", "pa", "pb", "tokens"}, identity["fingerprint"]))
        status, proposed = ask(socket_path, "POST", "/v1/propose", {"text": TEXT})
        self.assertEqual((status, proposed), (200, {"fingerprint": identity["fingerprint"], "reply": self.reply, "tokens": proposed["tokens"]}))

    def test_a_load_that_fails_at_any_step_or_on_any_file_puts_the_runtime_down_saying_why(self):
        files = self.manifest["files"]
        wrong = {
            "a file's sha256": dict(self.manifest, files=[files[0], dict(files[1], sha256="0" * 64)]),
            # The same bytes but one: the sha256 of a file cut short is checked against its size first.
            "a file's size": dict(self.manifest, files=[files[0], dict(files[1], bytes=files[1]["bytes"] - 1)]),
            "a file missing": dict(self.manifest, files=files + [dict(files[0], path="tokenizer.json")]),
        }
        for step in tuple(wrong) + STEPS + ("another library", "no GPU"):
            with self.subTest(step=step):
                self.fail_at = step if step in STEPS else None
                self.versions = dict(VERSIONS, **({"mlx-lm": "0.32.1"} if step == "another library" else {}))
                self.metal = step != "no GPU"
                self.downs.clear()
                rt, socket_path = self.serve(wrong.get(step))
                self.end_load(self.start_load(rt))
                self.assertIsInstance(self.load_error, (RuntimeError, OSError))
                self.assertEqual(self.downs, [" ".join(("%s: %s" % (type(self.load_error).__name__, self.load_error)).split())])
                self.assert_refusing(socket_path)

    def test_the_load_takes_the_first_token_of_each_answer_encoded_alone(self):
        self.loaded()
        self.assertEqual(self.runtimes[-1].loaded.answers, (ANSWER_IDS["A"], ANSWER_IDS["B"]))

    def test_the_load_bounds_the_buffers_mlx_keeps_at_the_manifest_s_cache_bytes(self):
        self.loaded()
        self.assertEqual(self.cache_limits, [self.manifest["limits"]["cacheBytes"]])

    def test_the_load_turns_the_tokenizer_s_cache_of_words_off_before_it_reads_a_word(self):
        # @lesson -- the tokenizer's model kept each word it read for the process's life: her names, read by a pass, outlived its answer
        # and her erasure.
        self.loaded()
        events = self.tokenizers[-1].events
        self.assertEqual(events[0], ("words cached", 0), "off before any text is encoded")
        self.assertEqual([e for e in events if e[0] == "words cached"], [("words cached", 0)])

    def test_before_it_says_it_is_ready_the_load_reads_invented_texts_as_long_as_the_step_s_a_page_of_the_proposer_s_length_and_a_question_at_the_bound(self):
        # @lesson -- a backend compiles its kernels at their first pass: after a load that reads nothing, the first answers on a GPU whose
        # driver caches none take some seventy seconds more, past their callers' deadlines (the test above holds the load at each step).
        front, _ = self.loaded()
        model, tokenizer = self.models[-1], self.tokenizers[-1]
        warm = self.manifest["limits"]["warm"]
        users = [m[1]["content"] for m, _ in tokenizer.templated]
        self.assertEqual([len(u) for u in users],
                         [2 * warm["windowCodePoints"], 4 * warm["windowCodePoints"], warm["pageCodePoints"], self.manifest["limits"]["maxChars"]])
        self.assertEqual([m[0]["content"] for m, _ in tokenizer.templated],
                         [self.manifest["judge"]["instruction"]] * 2 + [self.manifest["proposer"]["instruction"]] * 2)
        self.assertEqual((len(model.calls), len(self.generated)), (2, 2), "two passes of the judge's and two proposals")
        self.assertTrue(all(w in server.WARM_WORDS for u in users for w in u.split()[:-1]), "invented words alone")
        self.assertIsNotNone(front.model)


class IdentityTest(Stubs, unittest.TestCase):
    def test_the_identity_holds_the_model_its_configuration_the_runtime_the_machine_the_fingerprint_the_threshold_and_the_instructions(self):
        rt, socket_path = self.loaded()
        identity = ask(socket_path, "GET", "/health")[1]["identity"]
        self.assertEqual(set(identity), {"model", "revision", "configuration", "runtime", "machine", "fingerprint", "threshold", "instructions"})
        self.assertEqual(set(identity["machine"]), {"machine", "system", "processor", "accelerator", "driver"})
        self.assertEqual(identity["instructions"], {"judge": self.manifest["judge"]["instruction"], "propose": self.manifest["proposer"]["instruction"]})
        self.assertEqual(identity, self.identity())
        self.assertRegex(identity["fingerprint"], r"\A[0-9a-f]{64}\Z")
        # The configuration is the sha256 of the manifest's members that move an answer, in canonical JSON, the characters as they are.
        configured = {key: self.manifest[key] for key in ("model", "revision", "library", "files", "template", "numeric", "judge", "proposer", "threshold")}
        canonical = json.dumps(configured, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        self.assertIn("«", canonical)
        self.assertEqual(identity["configuration"], hashlib.sha256(canonical.encode("utf-8")).hexdigest())
        whole = json.dumps({"configuration": identity["configuration"], "runtime": RUNTIME, "machine": self.machine()}, sort_keys=True,
                           separators=(",", ":"), ensure_ascii=False)
        self.assertEqual(identity["fingerprint"], hashlib.sha256(whole.encode("utf-8")).hexdigest())

    def test_on_cuda_the_accelerator_and_the_runtime_name_cuda_and_its_package(self):
        self.metal, self.cuda = False, True
        _, socket_path = self.loaded()
        runtime = RUNTIME.replace("mlx-metal==0.0.2+stub", "mlx-cuda-13==0.0.3+stub")
        machine = self.machine("cuda Stub GPU of the default device")
        self.assertEqual(ask(socket_path, "GET", "/health")[1]["identity"], self.identity(runtime, machine))

    def test_another_configuration_runtime_or_machine_is_another_fingerprint_and_the_limits_change_none(self):
        configuration = server.configuration_of(self.manifest)
        base = server.fingerprint_of(configuration, RUNTIME, self.machine())
        for key in server.CONFIGURED:
            other = dict(self.manifest, **{key: "another"})
            self.assertNotEqual(server.configuration_of(other), configuration, key)
        moved = dict(self.manifest, judge=dict(self.manifest["judge"], instruction=self.manifest["judge"]["instruction"] + " "))
        self.assertNotEqual(server.configuration_of(moved), configuration, "a space more in the instruction")
        self.assertEqual(server.configuration_of(dict(self.manifest, limits={"maxChars": 1, "maxQueued": 1, "cacheBytes": 1})), configuration)
        self.assertEqual(server.configuration_of(dict(self.manifest, licence="another")), configuration)
        self.assertNotEqual(server.fingerprint_of("0" * 64, RUNTIME, self.machine()), base)
        self.assertNotEqual(server.fingerprint_of(configuration, RUNTIME + " ", self.machine()), base)
        for field in ("machine", "system", "processor", "accelerator", "driver"):
            self.assertNotEqual(server.fingerprint_of(configuration, RUNTIME, dict(self.machine(), **{field: "another"})), base, field)
        self.assertEqual(server.fingerprint_of(configuration, RUNTIME, self.machine()), base, "the same, the same fingerprint")


class RecurrenceTest(Stubs, unittest.TestCase):
    """On CUDA the gated delta recurrence runs in the runtime's kernel, one a layer, where mlx-lm would step it token by token; on Metal
    mlx-lm's own kernel runs it, and nothing is routed. The kernel's arithmetic is Metal's, measured bit for bit on a GPU."""

    def args(self, B=1, T=9, Hk=16, Hv=32, Dk=128, Dv=128):
        return (Shaped((B, T, Hk, Dk)), Shaped((B, T, Hk, Dk)), Shaped((B, T, Hv, Dv)), Shaped((B, T, Hv)), Shaped((B, T, Hv)),
                Shaped((Hv,)), Shaped((Hv,)))

    def test_on_cuda_the_load_routes_mlx_lm_s_recurrence_to_one_kernel_a_layer_for_the_shapes_it_is_written_for(self):
        self.metal, self.cuda = False, True
        self.loaded()
        update = self.a_model.gated_delta_update
        self.assertIsNot(update, self.own_update)
        self.assertEqual(len(self.kernels), 1)
        self.assertEqual((self.kernels[0]["input_names"], self.kernels[0]["output_names"]),
                         (["q", "k", "v", "g", "beta", "state_in", "T"], ["y", "state_out"]))
        y, state = update(*self.args())
        call = self.launches[-1]
        self.assertEqual((call["grid"], call["threadgroup"], call["inputs"][-1]), ((32, 16, 32), (32, 2, 1), 9))
        self.assertEqual(dict(call["template"]), {"InT": "bfloat16", "StT": "float32", "GT": "float32", "BT": "bfloat16", "Dk": 128, "Dv": 128,
                                                  "Hk": 16, "Hv": 32})
        self.assertEqual((y.shape, state.shape, state.dtype), ((1, 9, 32, 128), (1, 32, 128, 128), "float32"))
        self.assertEqual(self.own, [])
        # Anything else is mlx-lm's own: a mask, a gate of its other kinds, keys of another width.
        for args, kwargs in ((self.args(), {"mask": Shaped((1, 9))}), (self.args(), {"lower_bound": 0.5}), (self.args(Dk=64), {}),
                             (self.args(), {"use_kernel": False})):
            self.assertEqual(update(*args, **kwargs), "mlx-lm's own path")
        self.assertEqual((len(self.own), len(self.launches)), (4, 1))

    def test_on_metal_nothing_is_routed(self):
        self.loaded()
        self.assertIs(self.a_model.gated_delta_update, self.own_update)
        self.assertEqual(self.kernels, [])


class MachineTest(unittest.TestCase):
    def test_the_processor_and_the_driver_are_read_on_this_platform_and_on_macos_without_a_process(self):
        self.assertIsInstance(server.processor(), str)
        self.assertIsInstance(server.driver(), str)
        if sys.platform == "darwin":
            with mock.patch("subprocess.Popen", side_effect=AssertionError("a process started")):
                self.assertTrue(server.processor())
                self.assertRegex(server.driver(), r"\AmacOS \d+(\.\d+)* \w+\Z")


class PassTest(Stubs, unittest.TestCase):
    """The answers once the model is loaded: the pass and its arithmetic, the proposer's generation, under one lock a request; every
    bound of the wire."""

    def setUp(self):
        super().setUp()
        self.front, self.socket_path = self.loaded()
        self.model, self.tokenizer = self.models[-1], self.tokenizers[-1]
        # What the load's warm-up read is its own (StartTest): the answers below are the requests'.
        self.model.calls.clear()
        self.model.lock_held.clear()
        self.model.entered.clear()
        self.generated.clear()
        self.tokenizer.templated.clear()
        self.lock = CountingLock()
        self.front.turn = self.model.lock = self.lock

    def score(self, text):
        status, body = ask(self.socket_path, "POST", "/v1/score", {"text": text})
        self.assertEqual(status, 200, body)
        return body

    def test_one_forward_pass_of_one_sequence_the_template_as_the_manifest_says_and_the_softmax_of_the_two_answers(self):
        self.model.logits[ANSWER_IDS["A"]], self.model.logits[ANSWER_IDS["B"]] = 2.5, -1.25
        body = self.score(TEXT)
        messages = [{"role": "system", "content": self.manifest["judge"]["instruction"]}, {"role": "user", "content": TEXT}]
        self.assertEqual(self.tokenizer.templated, [(messages, {"tokenize": False, "add_generation_prompt": True, "enable_thinking": False})])
        ids = self.tokenizer.encode(self.tokenizer.apply_chat_template(messages))
        self.assertEqual(self.model.calls, [([ids], {})], "one sequence, nothing beside it: no cache, no padding")
        probs = softmax(self.model.logits)
        pa, pb = probs[ANSWER_IDS["A"]], probs[ANSWER_IDS["B"]]
        self.assertEqual(body, {"fingerprint": self.identity()["fingerprint"], "score": pa / (pa + pb), "pa": pa, "pb": pb, "tokens": len(ids)})
        self.assertTrue(0.9 < body["score"] < 1)
        self.assertEqual(self.score(TEXT), body, "the same text, the same answer, bit for bit")

    def test_two_answers_of_no_probability_score_zero(self):
        self.model.logits[ANSWER_IDS["A"]] = self.model.logits[ANSWER_IDS["B"]] = float("-inf")
        self.assertEqual([self.score(TEXT)[k] for k in ("score", "pa", "pb")], [0.0, 0.0, 0.0])
        self.model.logits[ANSWER_IDS["A"]] = 0.0
        self.assertEqual(self.score(TEXT)["score"], 1.0)

    def test_the_proposer_generates_on_the_template_with_its_own_instruction_and_bound(self):
        status, body = ask(self.socket_path, "POST", "/v1/propose", {"text": "Page: Acme Ltd (formerly Acme Works)."})
        messages = [{"role": "system", "content": self.manifest["proposer"]["instruction"]},
                    {"role": "user", "content": "Page: Acme Ltd (formerly Acme Works)."}]
        prompt = self.tokenizer.apply_chat_template(messages)
        self.assertEqual(self.generated, [{"model": self.model, "tokenizer": self.tokenizer, "prompt": prompt, "max_tokens": 400,
                                           "verbose": False, "locked": True}])
        self.assertEqual(self.tokenizer.templated[0], (messages, {"tokenize": False, "add_generation_prompt": True, "enable_thinking": False}))
        self.assertEqual((status, body), (200, {"fingerprint": self.identity()["fingerprint"], "reply": self.reply,
                                                "tokens": len(self.tokenizer.encode(prompt))}))
        self.assertEqual(self.model.calls, [], "no pass of the judge's")

    def test_no_other_route_answers_and_the_model_is_never_asked(self):
        for method, route in (("GET", "/v1/score"), ("POST", "/health"), ("POST", "/v1/scores"), ("POST", "/v1/score/"),
                              ("POST", "/v1/detect"), ("GET", "/health/"), ("POST", "/v1/propose/")):
            with self.subTest(route=method + " " + route):
                self.assertEqual(ask(self.socket_path, method, route, None if method == "GET" else {"text": TEXT}),
                                 (404, {"error": "not_found"}))
        self.assertEqual((self.model.calls, self.generated), ([], []))

    def test_a_text_past_the_limit_or_holding_a_lone_surrogate_is_refused_and_a_body_of_no_text_is_a_bad_request(self):
        most = self.manifest["limits"]["maxChars"]
        refused = (413, {"error": "refused"})
        for route in ("/v1/score", "/v1/propose"):
            with self.subTest(route=route):
                self.assertEqual(ask(self.socket_path, "POST", route, {"text": "x" * (most + 1)}), refused)
                # A code point past the BMP is two units, as the masker measures it.
                self.assertEqual(ask(self.socket_path, "POST", route, {"text": "x" * (most - 1) + "\U0001f600"}), refused)
                for lone in ("\ud800", "\udc00", "a\udbffb"):
                    self.assertEqual(ask(self.socket_path, "POST", route, {"text": lone}), refused)
                self.assertEqual(ask(self.socket_path, "POST", route, length=most * 12 + 4097), refused)
                for raw in (b"{", b"\xff", b'{"text": "a"', b"[]"[:1]):
                    self.assertEqual(ask(self.socket_path, "POST", route, raw=raw), (400, {"error": "bad_request"}), raw)
                for body in ([TEXT], {"texts": [TEXT]}, {"text": 1}, {"text": None}, "text"):
                    self.assertEqual(ask(self.socket_path, "POST", route, body), (400, {"error": "bad_request"}), body)
        self.assertEqual((self.model.calls, self.generated), ([], []))
        self.assertEqual(self.score("x" * (most - 2) + "\U0001f600")["fingerprint"], self.identity()["fingerprint"], "at the limit, read")

    def test_each_request_takes_the_one_lock_and_a_full_queue_is_refused(self):
        self.score(TEXT)
        ask(self.socket_path, "POST", "/v1/propose", {"text": TEXT})
        self.assertEqual((self.lock.taken, self.model.lock_held, self.generated[-1]["locked"]), (2, [True], True))
        # The queue: one request under the lock, held there, and the rest waiting for it, up to maxQueued in all.
        self.model.gate = threading.Event()
        most = self.manifest["limits"]["maxQueued"]
        answers = []
        threads = [threading.Thread(target=lambda: answers.append(ask(self.socket_path, "POST", "/v1/score", {"text": TEXT})[0]))
                   for _ in range(most)]
        for thread in threads:
            thread.start()
        deadline = time.monotonic() + BOUND_S
        while self.front.waiting < most and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(self.front.waiting, most)
        self.assertEqual(ask(self.socket_path, "POST", "/v1/score", {"text": TEXT}), UNAVAILABLE)
        self.model.gate.set()
        for thread in threads:
            thread.join(BOUND_S)
        self.assertEqual(answers, [200] * most)
        self.assertEqual(self.front.waiting, 0)

    def test_a_pass_that_fails_is_a_500_that_says_nothing_of_it(self):
        self.model.failing = True
        self.assertEqual(ask(self.socket_path, "POST", "/v1/score", {"text": TEXT}), (500, {"error": "unavailable"}))
        self.model.failing = False
        self.assertEqual(ask(self.socket_path, "POST", "/v1/score", {"text": TEXT})[0], 200, "the same process answers the next")

    def wait_for(self, done, why):
        deadline = time.monotonic() + BOUND_S
        while not done() and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertTrue(done(), why)

    def sent(self, route, payload, headers=None):
        """A request sent on a connection of its own and left unread: the connection, which the test may close."""
        connection = UnixConnection(self.socket_path)
        body = json.dumps(payload).encode("utf-8")
        connection.request("POST", route, body=body, headers={"content-type": "application/json", **(headers or {})})
        return connection

    def test_a_client_that_leaves_while_its_pass_runs_ends_the_model_s_process_and_a_new_one_loads_and_answers(self):
        # @lesson -- the pass of a client gone ran to its end in the one process that holds the model, its text and its buffers with it:
        # a person's erasure ended her slice's request, and the runtime still read her names.
        self.model.gate = threading.Event()
        self.addCleanup(self.model.gate.set)
        first = self.children[-1]
        gone = self.sent("/v1/score", {"text": TEXT})
        self.assertTrue(self.model.entered.wait(BOUND_S), "the pass under way")
        gone.close()
        self.wait_for(lambda: first.ended, "the model's process ended at its client's leaving")
        self.wait_for(lambda: len(self.children) == 2 and self.front.model is not None, "another loaded")
        self.assertEqual(len(self.loads), 2, "the model loaded again")
        self.assertEqual(ask(self.socket_path, "POST", "/v1/score", {"text": TEXT})[0], 200)
        self.assertEqual(ask(self.socket_path, "GET", "/health")[1]["identity"]["fingerprint"], self.identity()["fingerprint"])

    def test_a_model_s_process_that_ended_on_its_own_while_idle_is_said_unavailable_and_another_loads(self):
        # @lesson -- red with a process dead while no pass runs left unseen: its health says ok, every request ends with no answer, none loads.
        def scored():
            try:
                return ask(self.socket_path, "POST", "/v1/score", {"text": TEXT})
            except (http.client.HTTPException, OSError):
                return "no answer"

        self.children[-1].die()
        self.assertEqual(ask(self.socket_path, "GET", "/health")[0], 503, "its health says it")
        # The masker asks its health before any request of a slice: another loads at its health's look, no request needed.
        self.wait_for(lambda: len(self.children) == 2 and self.front.model is not None, "another loaded at its health's look")
        self.assertEqual(ask(self.socket_path, "GET", "/health")[0], 200)
        self.children[-1].die()
        self.children[-1].alive = lambda: True
        self.assertEqual(scored(), UNAVAILABLE, "refused at its pipe, and not left with no answer")
        self.wait_for(lambda: len(self.children) == 3 and self.front.model is not None, "another loaded")
        self.assertEqual(scored()[0], 200)

    def test_a_model_s_process_whose_load_fails_after_the_first_puts_the_runtime_down_saying_why(self):
        self.fail_at = "load"
        self.children[-1].die()
        self.assertEqual(ask(self.socket_path, "GET", "/health")[0], 503, "its health says it")
        self.wait_for(lambda: self.downs != [], "the runtime down")
        self.assertEqual((len(self.children), self.front.model, self.downs), (2, None, ["RuntimeError: the load fails at load"]))

    def test_the_runtime_refuses_while_another_model_s_process_loads(self):
        self.hold = "load"
        self.reached, self.release = threading.Event(), threading.Event()
        self.model.gate = threading.Event()
        self.addCleanup(self.model.gate.set)
        gone = self.sent("/v1/score", {"text": TEXT})
        self.assertTrue(self.model.entered.wait(BOUND_S))
        gone.close()
        self.assertTrue(self.reached.wait(BOUND_S), "the next process loading")
        self.assert_refusing(self.socket_path)
        self.release.set()
        self.wait_for(lambda: self.front.model is not None, "loaded")

    def test_a_request_whose_client_leaves_while_it_waits_for_its_turn_is_never_read_by_the_model(self):
        self.model.gate = threading.Event()
        self.addCleanup(self.model.gate.set)
        holding = self.sent("/v1/score", {"text": TEXT})
        self.assertTrue(self.model.entered.wait(BOUND_S))
        waiting = self.sent("/v1/score", {"text": "Name 1: Bea Ross\nPassage 1a: «Bea Ross»."})
        self.wait_for(lambda: self.front.waiting == 2, "the second waits for its turn")
        waiting.close()
        self.wait_for(lambda: self.front.waiting == 1, "dropped while it waits")
        self.model.gate.set()
        self.assertEqual(holding.getresponse().status, 200)
        holding.close()
        self.assertEqual(len(self.model.calls), 1, "the model read the first alone")
        self.assertFalse(self.children[-1].ended, "and its process stands")

    def test_a_request_past_its_deadline_during_its_pass_ends_the_model_s_process_as_a_client_s_leaving_does(self):
        self.model.gate = threading.Event()
        self.addCleanup(self.model.gate.set)
        first = self.children[-1]
        late = self.sent("/v1/score", {"text": TEXT}, {server.DEADLINE_HEADER: "50"})
        self.assertTrue(self.model.entered.wait(BOUND_S))
        self.wait_for(lambda: first.ended, "ended at its deadline, its client still there")
        late.close()
        self.wait_for(lambda: self.front.model is not None, "another loaded")
        self.assertEqual(ask(self.socket_path, "POST", "/v1/score", {"text": TEXT}, )[0], 200)


class FrontEndTest(unittest.TestCase):
    """The front once the runtime is told to end: what it has started is ended, nothing more is started, and none of it is a load that
    failed."""

    def test_a_model_s_process_being_started_as_the_runtime_ends_is_ended_and_none_is_started_after(self):
        # @lesson -- a pass ended with its client has another model's process start: with the front's end not waiting for one being made, a
        # runtime told to end at that moment leaves it behind.
        starts, downs, ends = [], [], []
        starting, let, ended = threading.Event(), threading.Event(), threading.Event()

        def start():
            starts.append(1)
            starting.set()
            self.assertTrue(let.wait(BOUND_S))
            return types.SimpleNamespace(next=lambda timeout: None if ended.wait(BOUND_S) else self.fail("never ended"),
                                         end=lambda: ends.append(1) or ended.set())

        front = server.Front(read_manifest(), start, downs.append)
        launched = threading.Thread(target=front.launch, daemon=True)
        launched.start()
        self.assertTrue(starting.wait(BOUND_S))
        stopped = threading.Thread(target=front.stop, daemon=True)
        stopped.start()
        time.sleep(0.2)
        let.set()
        for thread in (stopped, launched):
            thread.join(ENDS_S)
            self.assertFalse(thread.is_alive())
        front.launch()
        self.assertEqual((starts, ends, downs), ([1], [1], []))


class ModelProcessTest(Stubs, unittest.TestCase):
    """The model's process as server.py runs it, its requests and answers handed in and out here: once a request is answered, nothing
    of its loop holds its text or its answer; and the pipe's lines read off its descriptor, nothing of a line kept once the next is asked."""

    def test_once_a_request_is_answered_nothing_of_the_model_s_process_holds_its_text_or_its_answer(self):
        # @lesson -- red with the last request's line, its JSON or its answer kept bound until another comes, which may be never: a person's
        # text is held in the model's process once their erasure has ended.
        self.reply = '{"groups": [[1, 2]]} Quill Ardent'
        marks = ("Zelda Fenwick", "Quill Ardent")
        said, held = [], []

        def text_of(value):
            if isinstance(value, str):
                return value
            if isinstance(value, (bytes, bytearray)):
                return bytes(value).decode("utf-8", "replace")
            return json.dumps(value, default=repr) if isinstance(value, (dict, list, tuple)) else ""

        def requests():
            yield json.dumps({"kind": "propose", "text": "Page: Zelda Fenwick signed."})
            # Asked for the next: every frame of the model's process, from the one asking up, read for what it still holds.
            frame = sys._getframe(1)
            while frame is not None:
                held.extend(m for value in frame.f_locals.values() for m in marks if m in text_of(value))
                frame = None if frame.f_code is server.model_process.__code__ else frame.f_back

        server.model_process(self.manifest, self.model_dir, requests(), said.append)
        self.assertEqual(["answer" in m for m in said], [False, True], "the control: ready, then the request answered")
        self.assertEqual(len(self.clears), 1, "mlx's buffers of the pass given back once it is answered")
        self.assertIn("Quill Ardent", json.dumps(said[-1]), "the control: its answer holds the reply's words")
        self.assertEqual(held, [], "nothing of the request or its answer held while the next is awaited")

    def test_the_pipe_s_lines_come_whole_and_nothing_of_one_is_kept_while_the_next_is_awaited(self):
        r, w = os.pipe()
        self.addCleanup(os.close, r)
        lines = server.pipe_lines(r)
        os.write(w, b'{"text":"Zelda Fenwick"}\n')
        self.assertEqual(next(lines), b'{"text":"Zelda Fenwick"}')
        got = []
        waiting = threading.Thread(target=lambda: got.append(next(lines)), daemon=True)
        waiting.start()
        time.sleep(0.2)
        self.assertTrue(waiting.is_alive(), "the control: the next line awaited at the descriptor")
        kept = [k for k, v in lines.gi_frame.f_locals.items() if b"Zelda" in (v if isinstance(v, (bytes, bytearray)) else b"")]
        self.assertEqual(kept, [], "nothing of the first line bound while the next is awaited")
        os.write(w, b'{"text":')
        os.write(w, b'"Bo"}\n{"a":1}\n')
        os.close(w)
        waiting.join(BOUND_S)
        self.assertEqual((got, list(lines)), ([b'{"text":"Bo"}'], [b'{"a":1}']), "a line across two writes whole, and the last one")


class ChildTest(unittest.TestCase):
    """The model's process as server.py starts it, with no model here: its load said failed over its pipe; and one hashing its files,
    ended mid-load, gone with its memory."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="judge-child")
        self.addCleanup(shutil.rmtree, self.dir, True)

    def manifest(self, size):
        model_dir = os.path.join(self.dir, "model")
        os.makedirs(model_dir, exist_ok=True)
        # Made anew, never written over: what a start that failed its test left there may be a named pipe that nothing reads any more.
        weights = os.path.join(model_dir, "model.safetensors")
        with contextlib.suppress(FileNotFoundError):
            os.unlink(weights)
        with open(weights, "wb") as f:
            f.truncate(size)
        manifest = dict(read_manifest(), files=[{"path": "model.safetensors", "sha256": "0" * 64, "bytes": size}])
        path = os.path.join(self.dir, "model.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(manifest, f)
        return path, model_dir

    def test_a_load_that_fails_is_said_failed_over_the_pipe_with_why_and_the_process_ends(self):
        child = server.Child(*self.manifest(16))
        self.addCleanup(child.end)
        self.assertEqual(child.next(BOUND_S), {"failed": True, "why": "RuntimeError: a model file does not match the manifest"})
        self.assertEqual(child.next(BOUND_S), None, "its pipe closed: it ended")

    def test_a_process_ended_mid_load_is_killed_and_gone(self):
        child = server.Child(*self.manifest(16 << 30))
        time.sleep(0.5)
        self.assertIsNone(child.proc.poll(), "the control: still hashing its files")
        child.end()
        self.assertEqual(child.proc.returncode, -signal.SIGKILL)
        self.assertEqual(child.next(BOUND_S), None)


# server.py run as a process's main, its model's process the program named, if one is; and one thread more, which gives itself the signal it
# is told, or the main thread: the system may have any thread of a process take the process's.
IN_ANOTHER_THREAD = """
import os, runpy, signal, subprocess, sys, threading, time

told, model = int(sys.argv[1]), sys.argv[2]
sys.argv = sys.argv[3:]
popen = subprocess.Popen
# Its end late, as on a busy machine: whatever else the signal has a thread of it say or do comes first.
leave = os._exit
os._exit = lambda status: (time.sleep(0.2), leave(status))


def give():
    given = os.read(told, 2)
    if not given:
        os._exit(3)
    signal.pthread_kill(threading.main_thread().ident if given[1] else threading.get_ident(), given[0])
    threading.Event().wait()


if model:
    subprocess.Popen = lambda command, **given: popen([command[0], "-I", model, *command[3:]], **given)
threading.Thread(target=give, daemon=True).start()
runpy.run_path(sys.argv[0], run_name="__main__")
"""
# A model's process with no model: ready at once; its one pass says it has begun, and ends with its requests' pipe alone.
MODEL = """
import os

os.write(1, b'{"ready": {"fingerprint": "stub"}}' + bytes([10]))
if os.read(0, 1):
    open(__file__ + ".begun", "x").close()
    while os.read(0, 4096):
        pass
"""

# server.py run as a process's main, and a signal given at one call of its start, named by its module and its name: before the call to every
# process of its group, itself the only one; or to its model's process alone, once the call has made it and before it has run a line.
AT_A_CALL = """
import importlib, os, runpy, sys, time

module, name, signum, whom = importlib.import_module(sys.argv[1]), sys.argv[2], int(sys.argv[3]), sys.argv[4]
sys.argv = sys.argv[5:]
call, leave = getattr(module, name), os._exit
# Its end late, as on a busy machine: whatever else its start does comes first.
os._exit = lambda status: (time.sleep(0.5), leave(status))


def told(*given, **named):
    setattr(module, name, call)
    if whom == "its group":
        os.killpg(0, signum)
    made = call(*given, **named)
    if whom == "its model's process":
        os.kill(made.pid, signum)
    return made


setattr(module, name, told)
runpy.run_path(sys.argv[0], run_name="__main__")
"""


class StartTest(unittest.TestCase):
    """server.py as its start runs it, with no model here: a model's process whose load fails, the runtime down with status 1 and why on
    its standard error, one line; told to end, from the first line of its start on, the runtime ended at once, its status 0 and nothing
    said, its model's process with it, whatever it is at and whichever of its threads takes the signal. A SIGINT its start has it ignore
    leaves it as it was, and a signal given to its model's process, from the moment that is made, ends neither."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="judgestart")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.addCleanup(self.end_models)
        self.socket_path = os.path.join(self.dir, "s")

    def start(self, size):
        path, model_dir = ChildTest.manifest(self, size)
        proc = subprocess.Popen([sys.executable, "-I", os.path.join(HERE, "server.py"), "--manifest", path, "--model-dir", model_dir,
                                 "--uds", self.socket_path], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        self.addCleanup(lambda: proc.poll() is None and proc.kill())
        return proc

    def ended(self, proc, bound=BOUND_S):
        """Its status and what it said, once it has ended; a runtime alive past the bound fails the test, killed."""
        try:
            _, said = proc.communicate(timeout=bound)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            self.fail("the runtime was still alive %d s later" % bound)
        return proc.returncode, said.decode("utf-8")

    def models(self):
        """The model's processes of this test's runtime still running, by the manifest's path on their command lines."""
        listed = subprocess.run(["ps", "-A", "-o", "pid=,args="], capture_output=True, text=True, check=True).stdout
        return [line for line in listed.splitlines() if "--child" in line and self.dir in line]

    def end_models(self):
        """What a start that failed its test left on, ended: no next one waits for it, and none is left once the test ends."""
        for line in self.models():
            with contextlib.suppress(ProcessLookupError):
                os.kill(int(line.split()[0]), signal.SIGKILL)

    def test_a_load_that_fails_puts_the_runtime_down_saying_why_on_one_line(self):
        self.assertEqual(self.ended(self.start(16)),
                         (1, "the judge runtime is down, its model did not load: RuntimeError: a model file does not match the manifest\n"))
        self.assertEqual(self.models(), [])

    def test_sigterm_ends_the_runtime_and_its_model_s_process(self):
        proc = self.start(16 << 30)
        deadline = time.monotonic() + BOUND_S
        while not self.models() and proc.poll() is None and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertEqual((proc.poll(), len(self.models())), (None, 1), "the control: the model's process hashing its files")
        proc.send_signal(signal.SIGTERM)
        self.assertEqual(self.ended(proc), (0, ""))
        self.assertEqual(self.models(), [])

    def told_starting(self, module, name, signum, whom):
        """The runtime, given the signal at that call of its start, its model's process hashing a file too long to end: in a group of its
        own, and whatever this one's start does with a SIGINT, with its own way of taking one."""
        self.end_models()
        path, model_dir = ChildTest.manifest(self, 16 << 30)
        proc = subprocess.Popen([sys.executable, "-I", "-c", AT_A_CALL, module, name, str(int(signum)), whom, os.path.join(HERE, "server.py"),
                                 "--manifest", path, "--model-dir", model_dir, "--uds", self.socket_path], start_new_session=True,
                                preexec_fn=lambda: signal.signal(signal.SIGINT, signal.SIG_DFL),
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        self.addCleanup(lambda: proc.poll() is None and proc.kill())
        return proc

    def test_told_to_end_as_it_starts_it_ends_at_once_and_starts_nothing_more(self):
        # @lesson -- red with the signals asked for once the manifest is read: told before, the runtime dies of the signal, and as a
        # container's first process it is not told at all. Red too with a start that goes on once it is told: a model's process is left behind.
        for (call, at), signum in itertools.product({("argparse", "ArgumentParser"): "at its first line", ("json", "load"): "reading its manifest",
                                                     ("subprocess", "Popen"): "making its model's process"}.items(), (signal.SIGTERM, signal.SIGINT)):
            with self.subTest(at=at, signal=signum.name):
                self.assertEqual((self.ended(self.told_starting(*call, signum, "its group"), ENDS_S), self.models()), ((0, ""), []))

    def test_a_signal_given_to_its_model_s_process_the_moment_it_is_made_is_no_load_that_failed(self):
        # @lesson -- red with the model's process ignoring the signals itself, once it runs: one given to the runtime's group before that ends
        # it, and the runtime, where it is not told first, says a load that failed and ends with status 1.
        for signum in (signal.SIGTERM, signal.SIGINT):
            with self.subTest(signal=signum.name):
                proc = self.told_starting("subprocess", "Popen", signum, "its model's process")
                self.wait(proc, lambda: self.health() == 503 and len(self.models()) == 1)
                time.sleep(0.5)
                self.assertEqual((proc.poll(), len(self.models())), (None, 1), "still loading")
                proc.send_signal(signum)
                self.assertEqual((self.ended(proc, ENDS_S), self.models()), ((0, ""), []))

    def told_at(self, state, sigint=signal.SIG_DFL):
        """The runtime, at what it is to be told at: idle; in a pass; or loading, its model's process at its file, a named pipe that never
        ends. And the pipe that tells its thread a signal. `sigint` is what its start has it do with a SIGINT, whatever this one's start has
        it do."""
        self.end_models()
        path, model_dir = ChildTest.manifest(self, 16)
        weights = os.path.join(model_dir, "model.safetensors")
        if state == "loading":
            os.unlink(weights)
            os.mkfifo(weights)
        model = os.path.join(self.dir, "model.py")
        with open(model, "w", encoding="utf-8") as f:
            f.write(MODEL)
        told, tell = os.pipe()
        self.addCleanup(os.close, tell)
        proc = subprocess.Popen([sys.executable, "-I", "-c", IN_ANOTHER_THREAD, str(told), "" if state == "loading" else model,
                                 os.path.join(HERE, "server.py"), "--manifest", path, "--model-dir", model_dir, "--uds", self.socket_path],
                                preexec_fn=lambda: signal.signal(signal.SIGINT, sigint), pass_fds=(told,),
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        os.close(told)
        self.addCleanup(lambda: proc.poll() is None and proc.kill())
        self.wait(proc, lambda: self.health() == (503 if state == "loading" else 200) and len(self.models()) == 1)
        if state == "loading":
            self.wait(proc, lambda: self.read_by_its_process(weights))
        if state == "in a pass":
            def leave():
                with contextlib.suppress(OSError, http.client.HTTPException):
                    ask(self.socket_path, "POST", "/v1/score", {"text": TEXT})
            threading.Thread(target=leave, daemon=True).start()
            self.wait(proc, lambda: os.path.exists(model + ".begun"))
            os.unlink(model + ".begun")
        return proc, tell

    def read_by_its_process(self, weights):
        """Whether the model's process has come to its file, the named pipe: opened to be written, it is refused until something reads it.
        Held open then, to the test's end, and its name free for another start's."""
        try:
            held = os.open(weights, os.O_WRONLY | os.O_NONBLOCK)
        except OSError as error:
            self.assertEqual(error.errno, errno.ENXIO)
            return False
        self.addCleanup(os.close, held)
        os.unlink(weights)
        return True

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

    def test_told_to_end_it_ends_at_once_whatever_it_is_at_whichever_of_its_threads_takes_the_signal(self):
        # @lesson -- a handler of Python's runs on the main thread, which a signal another thread takes wakes from no wait: with the runtime's
        # end left to one, told to end it goes on, and its pod takes its whole grace.
        for state, signum, main in itertools.product(("idle", "in a pass", "loading"), (signal.SIGTERM, signal.SIGINT), (False, True)):
            with self.subTest(state=state, signal=signum.name, thread="the main" if main else "another"):
                proc, tell = self.told_at(state)
                os.write(tell, bytes([signum, main]))
                self.assertEqual((self.ended(proc, ENDS_S), self.models()), ((0, ""), []))

    def test_a_sigint_its_start_has_it_ignore_is_left_to_the_start(self):
        # As ./tools/up starts it: every process of a terminal's group hears its Ctrl-C, which is the command's to answer, the masker ended
        # before what it asks (tools/product/up.ts).
        proc, _ = self.told_at("idle", sigint=signal.SIG_IGN)
        proc.send_signal(signal.SIGINT)
        time.sleep(0.5)
        self.assertEqual((proc.poll(), self.health(), len(self.models())), (None, 200, 1))
        proc.send_signal(signal.SIGTERM)
        self.assertEqual((self.ended(proc, ENDS_S), self.models()), ((0, ""), []))

    def test_a_signal_given_to_both_of_its_processes_as_it_loads_is_no_load_that_failed(self):
        # The model's process, told first and alone: one that ended by itself would have the runtime say so, and end with status 1.
        proc, _ = self.told_at("loading")
        (model,) = (int(line.split()[0]) for line in self.models())
        for signum in (signal.SIGTERM, signal.SIGINT):
            os.kill(model, signum)
        time.sleep(0.5)
        self.assertEqual((proc.poll(), len(self.models())), (None, 1))
        proc.send_signal(signal.SIGINT)
        self.assertEqual((self.ended(proc, ENDS_S), self.models()), ((0, ""), []))


if __name__ == "__main__":
    unittest.main(verbosity=2)
