"""The identity judge's runtime: one pinned language model behind a local HTTP endpoint that only the masker calls.

It reads names and the passages they stand in, in clear, so it runs inside the masker's boundary alone: on a Unix socket of mode
0600 or the loopback, logging nothing a text could reach, no access line, warning or traceback; a model it loads that fails is said as
the runtime ends, and told to, it ends at once (end_when_told). A score is one pass of one sequence and nothing else, so that a text
scores the same, bit for bit, wherever the fingerprint is the same. The model runs in a process of its own, which a request whose client
leaves, or whose deadline passes, during its pass ends, its texts and buffers with it, a new one loading; one still waiting for its turn
is dropped unread.
  GET /health    POST /v1/score {"text": s}    POST /v1/propose {"text": s}    (services/masker/src/judge/adapter.ts)
  python -I server.py --manifest model.json --model-dir DIR (--uds PATH | --port N)
"""
import argparse
import collections
import ctypes
import fcntl
import hashlib
import http.server
import json
import logging
import os
import platform
import queue
import select
import signal
import socket
import socketserver
import stat
import subprocess
import sys
import threading
import time
import warnings

logging.disable(logging.CRITICAL)
warnings.filterwarnings("ignore")

# What of the manifest can move an answer, and so tells two judges apart; the limits only refuse or queue a request.
CONFIGURED = ("model", "revision", "library", "files", "template", "numeric", "judge", "proposer", "threshold")
# The package of each backend mlx computes on, whose version is the runtime's as much as mlx's own.
BACKEND_PACKAGE = {"metal": "mlx-metal", "cuda": "mlx-cuda-13"}
UNAVAILABLE = {"error": "unavailable"}


def digest(value):
    """The sha256 of a value's canonical JSON: keys sorted, no white space, every character as it is."""
    text = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def configuration_of(manifest):
    return digest({key: manifest[key] for key in CONFIGURED})


def fingerprint_of(configuration, runtime, machine):
    """Another configuration, runtime or machine is another fingerprint: one text under one fingerprint scores alike."""
    return digest({"configuration": configuration, "runtime": runtime, "machine": machine})


def sysctl(name):
    """A string the kernel holds by its name, read through the C library rather than a process of its own."""
    call = ctypes.CDLL(None, use_errno=True).sysctlbyname
    call.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_size_t), ctypes.c_void_p, ctypes.c_size_t]
    call.restype = ctypes.c_int
    size = ctypes.c_size_t(0)
    if call(name.encode("ascii"), None, ctypes.byref(size), None, 0) != 0:
        raise OSError(ctypes.get_errno(), name)
    value = ctypes.create_string_buffer(size.value)
    if call(name.encode("ascii"), value, ctypes.byref(size), None, 0) != 0:
        raise OSError(ctypes.get_errno(), name)
    return value.value.decode("utf-8")


def processor():
    return sysctl("machdep.cpu.brand_string") if sys.platform == "darwin" else platform.processor()


def driver():
    """What drives the accelerator: on macOS the system's own build, which ships Metal; on Linux NVIDIA's kernel module."""
    if sys.platform == "darwin":
        return "macOS %s %s" % (platform.mac_ver()[0], sysctl("kern.osversion"))
    try:
        with open("/proc/driver/nvidia/version", encoding="utf-8") as f:
            return f.readline().strip()
    except OSError:
        return ""


def backend_of(mx):
    """The GPU backend mlx computes on: the scores were measured on a GPU, and the CPU's arithmetic would be another judge's."""
    if mx.metal.is_available():
        return "metal"
    if mx.cuda.is_available():
        return "cuda"
    raise RuntimeError("mlx finds no GPU")


# The gated delta recurrence of a linear-attention layer on CUDA, where mlx-lm steps it token by token, a graph node a token and a
# layer: one kernel a layer runs every token, as mlx-lm's packed kernel does on Metal, with its reduction and its fused multiply-adds
# where that kernel has them, so that the two backends compute the same bits from the same inputs (server_test.py).
RECURRENCE = r"""
    constexpr int lanes_per_row = 4;
    constexpr int rows_per_warp = 32 / lanes_per_row;
    constexpr int values_per_lane = Dk / lanes_per_row;
    constexpr int partials_per_lane = values_per_lane / 4;
    int n = blockIdx.z;
    int b_idx = n / Hv;
    int hv_idx = n % Hv;
    int hk_idx = hv_idx / (Hv / Hk);
    int lane = threadIdx.x;
    int lane_in_row = lane & (lanes_per_row - 1);
    int dv_idx = (blockIdx.y * blockDim.y + threadIdx.y) * rows_per_warp + lane / lanes_per_row;
    int steps = T[0];
    const InT* q_ = q + ((size_t)b_idx * steps * Hk + hk_idx) * Dk + lane_in_row * values_per_lane;
    const InT* k_ = k + ((size_t)b_idx * steps * Hk + hk_idx) * Dk + lane_in_row * values_per_lane;
    const InT* v_ = v + ((size_t)b_idx * steps * Hv + hv_idx) * Dv;
    InT* y_ = y + ((size_t)b_idx * steps * Hv + hv_idx) * Dv;
    const StT* i_state = state_in + ((size_t)n * Dv + dv_idx) * Dk + lane_in_row * values_per_lane;
    StT* o_state = state_out + ((size_t)n * Dv + dv_idx) * Dk + lane_in_row * values_per_lane;
    float state[values_per_lane];
    for (int i = 0; i < values_per_lane; ++i) state[i] = static_cast<float>(i_state[i]);
    const GT* g_ = g + (size_t)b_idx * steps * Hv;
    const BT* beta_ = beta + (size_t)b_idx * steps * Hv;
    for (int t = 0; t < steps; ++t) {
      float gt = static_cast<float>(g_[hv_idx]);
      float part[partials_per_lane];
      for (int pb = 0; pb < partials_per_lane; ++pb) {
        float acc = 0.0f;
        for (int i = 0; i < 4; ++i) {
          int e = pb * 4 + i;
          state[e] = __fmul_rn(state[e], gt);
          acc = __fmaf_rn(state[e], static_cast<float>(k_[e]), acc);
        }
        part[pb] = acc;
      }
      float kv = __fadd_rn(__fadd_rn(__fadd_rn(part[0], part[1]), __fadd_rn(part[2], part[3])),
                           __fadd_rn(__fadd_rn(part[4], part[5]), __fadd_rn(part[6], part[7])));
      kv = __fadd_rn(kv, __shfl_xor_sync(0xffffffffu, kv, 1));
      kv = __fadd_rn(kv, __shfl_xor_sync(0xffffffffu, kv, 2));
      float delta = __fmul_rn(__fsub_rn(static_cast<float>(v_[dv_idx]), kv), static_cast<float>(beta_[hv_idx]));
      for (int pb = 0; pb < partials_per_lane; ++pb) {
        float acc = 0.0f;
        for (int i = 0; i < 4; ++i) {
          int e = pb * 4 + i;
          state[e] = __fmaf_rn(static_cast<float>(k_[e]), delta, state[e]);
          acc = __fmaf_rn(state[e], static_cast<float>(q_[e]), acc);
        }
        part[pb] = acc;
      }
      float out = __fadd_rn(__fadd_rn(__fadd_rn(part[0], part[1]), __fadd_rn(part[2], part[3])),
                            __fadd_rn(__fadd_rn(part[4], part[5]), __fadd_rn(part[6], part[7])));
      out = __fadd_rn(out, __shfl_xor_sync(0xffffffffu, out, 1));
      out = __fadd_rn(out, __shfl_xor_sync(0xffffffffu, out, 2));
      if (lane_in_row == 0) y_[dv_idx] = static_cast<InT>(out);
      q_ += Hk * Dk;
      k_ += Hk * Dk;
      v_ += Hv * Dv;
      y_ += Hv * Dv;
      g_ += Hv;
      beta_ += Hv;
    }
    for (int i = 0; i < values_per_lane; ++i) o_state[i] = static_cast<StT>(state[i]);
"""


def recurrence_on_cuda(mx, gated_delta):
    """mlx-lm's gated_delta_update, the kernel taking the shapes it is written for: no mask, one gate a head, keys of 128, values of
    a multiple of 16, a float state; any other call, and any of mlx-lm's variants of the gate, goes to mlx-lm's own path."""
    kernel = mx.fast.cuda_kernel(name="gated_delta_packed", input_names=["q", "k", "v", "g", "beta", "state_in", "T"],
                                 output_names=["y", "state_out"], source=RECURRENCE)
    own = gated_delta.gated_delta_update

    def update(q, k, v, a, b, A_log, dt_bias, state=None, mask=None, *, use_kernel=True, lower_bound=None, allow_neg_eigval=False):
        if not use_kernel or lower_bound is not None or allow_neg_eigval or mask is not None:
            return own(q, k, v, a, b, A_log, dt_bias, state, mask, use_kernel=use_kernel, lower_bound=lower_bound,
                       allow_neg_eigval=allow_neg_eigval)
        B, T, Hk, Dk = k.shape
        Hv, Dv = v.shape[2:]
        if state is None:
            state = mx.zeros((B, Hv, Dv, Dk), dtype=mx.float32)
        g = gated_delta.compute_g(A_log, a, dt_bias)
        if Dk != 128 or Dv % 16 != 0 or Hv % Hk != 0 or g.ndim != 3 or state.dtype != mx.float32:
            return own(q, k, v, a, b, A_log, dt_bias, state, mask, use_kernel=use_kernel)
        beta = mx.sigmoid(b)
        y, state = kernel(inputs=[q, k, v, g, beta, state, T], grid=(32, Dv // 8, B * Hv), threadgroup=(32, 2, 1),
                          template=[("InT", q.dtype), ("StT", state.dtype), ("GT", g.dtype), ("BT", beta.dtype),
                                    ("Dk", Dk), ("Dv", Dv), ("Hk", Hk), ("Hv", Hv)],
                          output_shapes=[(B, T, Hv, Dv), state.shape], output_dtypes=[q.dtype, state.dtype])
        return y, state

    return update


def units(text):
    """A text's length in UTF-16 code units, the masker's measure of maxChars."""
    return len(text) + sum(1 for c in text if ord(c) > 0xFFFF)


# The model, its tokenizer, the token of each answer and the identity, published as one once the load has ended.
Loaded = collections.namedtuple("Loaded", ["model", "tokenizer", "answers", "identity"])

# The header in which a request names how long it may run, in milliseconds (services/masker/src/judge/adapter.ts, DEADLINE_HEADER).
DEADLINE_HEADER = "x-deadline-ms"

# Invented words: a backend compiles its kernels at the first pass of each kind, some seventy seconds on a GPU whose driver caches none,
# so the load reads texts of these as long as the step's before the runtime says it is ready, and no answer waits on a compilation.
WARM_WORDS = tuple("the board met in the hall to review the annual report of the society before its members voted on it".split())


def warm_texts(warm, most):
    """A judge's text as long as two names of one window each and of two each; a proposer's page of its whole length, and a question at the
    runtime's bound, `most` units, its values beside the page."""
    def prose(n):
        text = " ".join(WARM_WORDS)
        return " ".join([text] * (n // len(text) + 1))[:n]
    window = warm["windowCodePoints"]
    return (prose(2 * window), prose(4 * window)), (prose(warm["pageCodePoints"]), prose(most))


class Runtime:
    """The model's side, in the model's process: the load, then one pass or one proposal at a time as the front hands them over."""

    def __init__(self, manifest, model_dir):
        self.manifest = manifest
        self.model_dir = model_dir
        # None until the last step of verify_and_load.
        self.loaded = None

    def verify_and_load(self):
        for f in self.manifest["files"]:
            h = hashlib.sha256()
            size = 0
            with open(os.path.join(self.model_dir, f["path"]), "rb") as fh:
                for chunk in iter(lambda: fh.read(1 << 20), b""):
                    h.update(chunk)
                    size += len(chunk)
            if size != f["bytes"] or h.hexdigest() != f["sha256"]:
                raise RuntimeError("a model file does not match the manifest")
        from importlib.metadata import version

        import mlx.core as mx
        from mlx_lm import load

        if "mlx-lm==" + version("mlx-lm") != self.manifest["library"]:
            raise RuntimeError("the library is not the manifest's")
        # mlx keeps the buffers a pass frees for the next: past cacheBytes it gives them back, so that a runtime that reads prompts of
        # every length holds its weights and a pass, never a buffer of each length it read.
        mx.set_cache_limit(int(self.manifest["limits"]["cacheBytes"]))
        model, tokenizer = load(self.model_dir)
        # The tokenizer's model keeps each word it reads for the process's life: off before it reads one, so that no word of a request
        # outlives its answer, its ids the same.
        tokenizer._tokenizer.backend_tokenizer.model._resize_cache(0)
        answers = tuple(tokenizer.encode(a, add_special_tokens=False)[0] for a in self.manifest["judge"]["answers"])
        backend = backend_of(mx)
        if backend == "cuda":
            from mlx_lm.models import gated_delta

            own, update = gated_delta.gated_delta_update, recurrence_on_cuda(mx, gated_delta)
            for name, module in list(sys.modules.items()):
                if name.startswith("mlx_lm.models.") and getattr(module, "gated_delta_update", None) is own:
                    module.gated_delta_update = update
        machine = {"machine": platform.machine(), "system": platform.platform(), "processor": processor(),
                   "accelerator": "%s %s" % (backend, mx.device_info(mx.default_device())["device_name"]), "driver": driver()}
        package = BACKEND_PACKAGE[backend]
        runtime = "mlx==%s mlx-lm==%s %s==%s transformers==%s tokenizers==%s python==%s" % (
            version("mlx"), version("mlx-lm"), package, version(package), version("transformers"), version("tokenizers"),
            platform.python_version())
        configuration = configuration_of(self.manifest)
        identity = {
            "model": self.manifest["model"], "revision": self.manifest["revision"], "configuration": configuration,
            "runtime": runtime, "machine": machine, "fingerprint": fingerprint_of(configuration, runtime, machine),
            "threshold": self.manifest["threshold"],
            "instructions": {"judge": self.manifest["judge"]["instruction"], "propose": self.manifest["proposer"]["instruction"]},
        }
        loaded = Loaded(model, tokenizer, answers, identity)
        judge, proposer = warm_texts(self.manifest["limits"]["warm"], self.manifest["limits"]["maxChars"])
        for text in judge:
            self.score(loaded, text)
        for text in proposer:
            self.propose(loaded, text)
        self.loaded = loaded

    def forget(self):
        """What a request's pass left behind it given back: the buffers of its arrays, which mlx keeps for the next pass."""
        import mlx.core as mx

        mx.clear_cache()

    def prompt(self, tokenizer, instruction, text):
        messages = [{"role": "system", "content": instruction}, {"role": "user", "content": text}]
        return tokenizer.apply_chat_template(messages, tokenize=False, **self.manifest["template"])

    def score(self, loaded, text):
        import mlx.core as mx

        ids = loaded.tokenizer.encode(self.prompt(loaded.tokenizer, self.manifest["judge"]["instruction"], text))
        logits = loaded.model(mx.array([ids]))[0, -1]
        probs = mx.softmax(logits)
        pa, pb = float(probs[loaded.answers[0]]), float(probs[loaded.answers[1]])
        score = pa / (pa + pb) if pa + pb > 0 else 0.0
        return {"fingerprint": loaded.identity["fingerprint"], "score": score, "pa": pa, "pb": pb, "tokens": len(ids)}

    def propose(self, loaded, text):
        from mlx_lm import generate

        prompt = self.prompt(loaded.tokenizer, self.manifest["proposer"]["instruction"], text)
        reply = generate(loaded.model, loaded.tokenizer, prompt=prompt, max_tokens=int(self.manifest["proposer"]["maxTokens"]),
                         verbose=False)
        return {"fingerprint": loaded.identity["fingerprint"], "reply": reply, "tokens": len(loaded.tokenizer.encode(prompt))}


def pipe_lines(fd):
    """A pipe's lines read off its descriptor, with no buffer but this one: a line's bytes zeroed and dropped from it before it is given,
    and nothing of a line left bound here once the next one is asked for."""
    buf = bytearray()
    while True:
        cut = buf.find(b"\n")
        while cut < 0:
            chunk = os.read(fd, 1 << 16)
            if not chunk:
                return
            buf += chunk
            del chunk
            cut = buf.find(b"\n")
        line = bytes(buf[:cut])
        buf[:cut + 1] = bytes(cut + 1)
        del buf[:cut + 1]
        yield line
        del line


def write_all(fd, data):
    """The bytes written whole to a descriptor, through no buffer that would keep them."""
    view = memoryview(data)
    while view:
        view = view[os.write(fd, view):]


def model_process(manifest, model_dir, requests, say):
    """The model's process: the load, said ready with the identity or failed; then each request read as the front sends it, answered in
    turn, a pass that fails answered failed and nothing of it said. A request is held by the frame that serves it alone, which ends with
    its answer: once answered, nothing here holds its text or its answer, though no request more comes."""
    rt = Runtime(manifest, model_dir)
    try:
        rt.verify_and_load()
    except Exception as error:  # noqa: BLE001
        say({"failed": True, "why": " ".join(("%s: %s" % (type(error).__name__, error)).split())})
        return
    say({"ready": rt.loaded.identity})
    work = {"score": rt.score, "propose": rt.propose}

    def served(lines):
        line = next(lines, None)
        if line is None:
            return False
        try:
            request = json.loads(line)
            out = work[request["kind"]](rt.loaded, request["text"])
        except Exception:  # noqa: BLE001
            say({"failed": True})
            return True
        say({"answer": out})
        return True

    lines = iter(requests)
    while served(lines):
        rt.forget()


class Child:
    """The model's process, as the front holds it: server.py again, its requests and answers one JSON line each over its pipes, its
    answers read by a thread of its own; ended with SIGKILL, which takes its memory with it. The runtime alone ends it: a signal of TOLD
    given to both, as a terminal's Ctrl-C is, never reaches it, or it could be gone before the runtime is told, which would say a load that
    failed."""

    def __init__(self, manifest_path, model_dir):
        # Blocked in the thread that makes it while it is made: a process takes its maker's blocked signals with it, from its first moment
        # to its last. Another thread of the runtime takes one that comes meanwhile.
        before = signal.pthread_sigmask(signal.SIG_BLOCK, TOLD)
        try:
            self.proc = subprocess.Popen([sys.executable, "-I", os.path.abspath(__file__), "--child", "--manifest", manifest_path,
                                          "--model-dir", model_dir], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.DEVNULL, close_fds=True)
        finally:
            signal.pthread_sigmask(signal.SIG_SETMASK, before)
        self.heard = queue.Queue()
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        # Each answer heard in a frame of its own, off the pipe's descriptor: nothing of the last one kept here while the next is awaited.
        def heard(lines):
            line = next(lines, None)
            if line is None:
                return False
            self.heard.put(json.loads(line))
            return True

        try:
            lines = pipe_lines(self.proc.stdout.fileno())
            while heard(lines):
                pass
        except (OSError, ValueError):
            pass
        self.heard.put(None)

    def alive(self):
        return self.proc.poll() is None

    def tell(self, message):
        write_all(self.proc.stdin.fileno(), (json.dumps(message, ensure_ascii=True, separators=(",", ":")) + "\n").encode("ascii"))

    def next(self, timeout):
        """Its next message, None once it has ended; queue.Empty past `timeout` seconds, None waiting as long as it takes."""
        return self.heard.get(timeout=timeout)

    def end(self):
        """Ended, and its status: its own where it had ended already, SIGKILL's else."""
        try:
            self.proc.kill()
        except OSError:
            pass
        self.proc.wait()
        for pipe in (self.proc.stdin, self.proc.stdout):
            try:
                pipe.close()
            except OSError:
                pass
        return self.proc.returncode


# How often a request that waits looks whether its client has left or its deadline has passed.
POLL_S = 0.02
# A request whose client left or whose deadline passed: nothing to answer.
GONE = object()
# A pass that failed: a 500 that says nothing of it.
FAILED = object()

Model = collections.namedtuple("Model", ["child", "identity"])


class Front:
    """The runtime's side that serves: the queue, one request at a time under the turn, each handed to the model's process; the
    identity of the model loaded, None while none is."""

    def __init__(self, manifest, start, down):
        self.start = start
        self.down = down
        self.model = None
        # The model's process last started, loading or loaded: the runtime's end ends it with it, and none is started after.
        self.child = None
        self.stopped = False
        self.starting = threading.Lock()
        self.turn = threading.Lock()
        self.waiting = 0
        self.waiting_lock = threading.Lock()
        self.max_waiting = int(manifest["limits"]["maxQueued"])
        self.max_chars = int(manifest["limits"]["maxChars"])

    def launch(self):
        """A model's process started and its load waited for: ready, it serves; failed, or ended before it said, the runtime is down,
        told why, for whatever starts it to start it again. Once the runtime ends, none is started, and the one it ended did not fail."""
        with self.starting:
            if self.stopped:
                return
            child = self.child = self.start()
        message = child.next(None)
        if isinstance(message, dict) and isinstance(message.get("ready"), dict):
            self.model = Model(child, message["ready"])
            return
        if self.stopped:
            return
        status = child.end()
        why = message.get("why") if isinstance(message, dict) else None
        self.down(why if isinstance(why, str) else "its process ended, status %s, before it said" % status)

    def stop(self):
        """The model's process ended with the runtime, its memory with it, one being started too; and none started after."""
        with self.starting:
            self.stopped = True
            child = self.child
        if child is not None:
            child.end()

    def ended(self, model):
        """The model's process ended mid-pass, nothing of it kept, and another started, which serves once it has loaded."""
        self.model = None
        model.child.end()
        threading.Thread(target=self.launch, daemon=True).start()

    def dead(self, model):
        """A model's process found ended on its own: another started, once, where no request holds the turn -- one that does sees it at
        its pipe."""
        if self.turn.acquire(timeout=0):
            try:
                if self.model is model:
                    self.ended(model)
            finally:
                self.turn.release()

    def refuse(self, text):
        return any(0xD800 <= ord(c) <= 0xDFFF for c in text) or units(text) > self.max_chars

    def run(self, kind, text, gone, deadline):
        """One request in its turn: the answer, None where the queue is full or no model is loaded, GONE where its client left or its
        deadline passed first -- the pass then ended with its process --, FAILED where the pass failed."""
        with self.waiting_lock:
            if self.waiting >= self.max_waiting:
                return None
            self.waiting += 1
        try:
            while not self.turn.acquire(timeout=POLL_S):
                if gone() or time.monotonic() > deadline:
                    return GONE
            try:
                model = self.model
                if model is None:
                    return None
                if gone() or time.monotonic() > deadline:
                    return GONE
                # A process that ended on its own, idle, refuses the request at its pipe: another started, and this request refused.
                try:
                    model.child.tell({"kind": kind, "text": text})
                except OSError:
                    self.ended(model)
                    return None
                while True:
                    try:
                        message = model.child.next(POLL_S)
                        break
                    except queue.Empty:
                        if gone() or time.monotonic() > deadline:
                            self.ended(model)
                            return GONE
                if not isinstance(message, dict):
                    self.ended(model)
                    return FAILED
                return message["answer"] if "answer" in message else FAILED
            finally:
                self.turn.release()
        finally:
            with self.waiting_lock:
                self.waiting -= 1


def left(connection):
    """Whether the client has closed its side of the connection: readable and nothing to read, or reset."""
    try:
        if not select.select([connection], [], [], 0)[0]:
            return False
        return connection.recv(1, socket.MSG_PEEK) == b""
    except (OSError, ValueError):
        return True


def make_handler(front):
    routes = {"/v1/score": "score", "/v1/propose": "propose"}

    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        timeout = 60

        def log_message(self, *args):
            pass

        def address_string(self):
            return "local"

        def answer(self, status, body):
            data = json.dumps(body, ensure_ascii=True, separators=(",", ":")).encode("ascii")
            try:
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except OSError:
                # The client has gone, at its deadline or its caller's abort: nothing to answer, nothing to report.
                self.close_connection = True

        def do_GET(self):
            if self.path != "/health":
                return self.answer(404, {"error": "not_found"})
            model = front.model
            if model is None:
                return self.answer(503, UNAVAILABLE)
            if not model.child.alive():
                front.dead(model)
                return self.answer(503, UNAVAILABLE)
            return self.answer(200, {"status": "ok", "identity": model.identity})

        def do_POST(self):
            try:
                length = int(self.headers.get("content-length", "-1"))
            except ValueError:
                length = -1
            # A text of maxChars units, each escaped in JSON at most as \uXXXX twice, and room for the rest of the body.
            if length < 0 or length > front.max_chars * 12 + 4096:
                self.close_connection = True
                return self.answer(413, {"error": "refused"})
            try:
                raw = self.rfile.read(length)
            except OSError:
                self.close_connection = True
                return None
            # The request's deadline, its client's: past it, its pass is ended as at its client's leaving.
            given = self.headers.get(DEADLINE_HEADER)
            deadline = time.monotonic() + int(given) / 1000 if given is not None and given.isdigit() else float("inf")
            if front.model is None:
                return self.answer(503, UNAVAILABLE)
            try:
                body = json.loads(raw.decode("utf-8"))
            except Exception:  # noqa: BLE001
                return self.answer(400, {"error": "bad_request"})
            kind = routes.get(self.path)
            if kind is None:
                return self.answer(404, {"error": "not_found"})
            text = body.get("text") if isinstance(body, dict) else None
            if not isinstance(text, str):
                return self.answer(400, {"error": "bad_request"})
            if front.refuse(text):
                return self.answer(413, {"error": "refused"})
            out = front.run(kind, text, lambda: left(self.connection), deadline)
            if out is GONE:
                self.close_connection = True
                return None
            if out is FAILED:
                return self.answer(500, UNAVAILABLE)
            if out is None:
                return self.answer(503, UNAVAILABLE)
            return self.answer(200, out)

    return Handler


class Quiet:
    """socketserver prints a traceback for any exception a request lets escape, whose message could hold a text: none is."""

    def handle_error(self, request, client_address):
        pass


class UnixHTTPServer(Quiet, socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    # Past socketserver's backlog of 5 the kernel refuses a burst of calls before the queue can answer them: the queue decides.
    request_queue_size = 128

    def get_request(self):
        request, _ = super().get_request()
        return request, ("local", 0)


class TCPHTTPServer(Quiet, http.server.ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128

    def server_bind(self):
        # HTTPServer's own bind looks the host's name up, a lookup of no use on the loopback address it binds.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


HELD = []


def take_socket_path(path):
    """The socket's path, for this runtime: a stale socket removed, never a live runtime's nor anything that is not a socket.
    The starts on one path are serialised by an exclusive lock beside it, held for the runtime's life, so that no start removes
    the socket another binds between its probe and its bind."""
    lock = os.open(path + ".lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(lock)
        sys.exit("--uds names the socket of a runtime that is starting or running")
    HELD.append(lock)
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return
    if not stat.S_ISSOCK(st.st_mode):
        sys.exit("--uds names something that is not a socket")
    probe = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        probe.settimeout(2)
        probe.connect(path)
    except (ConnectionRefusedError, FileNotFoundError):
        os.unlink(path)
        return
    except OSError:
        sys.exit("--uds names a socket this runtime cannot probe")
    finally:
        probe.close()
    sys.exit("--uds names the socket of a runtime that is running")


def silence():
    """Standard output and error to nowhere, at the descriptors too, so that what a native library writes goes nowhere."""
    devnull = os.open(os.devnull, os.O_WRONLY)
    os.dup2(devnull, 1)
    os.dup2(devnull, 2)
    sys.stdout = open(os.devnull, "w")
    sys.stderr = open(os.devnull, "w")


# The signals that tell the runtime to end.
TOLD = (signal.SIGTERM, signal.SIGINT)


def end_when_told():
    """Told by SIGTERM or SIGINT, the runtime ends at once, its status 0, whatever it is at: starting, idle, loading, or in a pass, which is
    not waited for. A SIGINT its start has it ignore stays the start's: a terminal's Ctrl-C, which ./tools/up answers for all it started. As
    a container's first process, the kernel gives it no signal it does not ask for: so it asks before all else. A thread of its own waits
    for the signal, on a pipe written to by whichever thread takes it: Python's handlers run on the main thread alone, which a signal
    another thread takes wakes from no wait. Returns what is given the one thing to stop first, once there is one, its model's process:
    told before that, the runtime has nothing to stop, and whoever comes with it then waits there for the end, and starts nothing."""
    told, tell = os.pipe()
    os.set_blocking(tell, False)
    signal.set_wakeup_fd(tell)
    signal.signal(signal.SIGTERM, lambda signum, frame: None)
    if signal.getsignal(signal.SIGINT) != signal.SIG_IGN:
        signal.signal(signal.SIGINT, lambda signum, frame: None)
    ending, first = threading.Lock(), []

    def end():
        os.read(told, 1)
        # Taken for good: whoever comes with something to stop from now on waits for it.
        ending.acquire()
        for stop in first:
            stop()
        os._exit(0)

    def stop_first(stop):
        with ending:
            first.append(stop)

    threading.Thread(target=end, daemon=True).start()
    return stop_first


def main():
    stop_first = end_when_told()
    # No abbreviation: start.sh refuses --manifest, and an abbreviation of it would take its place.
    ap = argparse.ArgumentParser(allow_abbrev=False)
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--model-dir", required=True)
    ap.add_argument("--uds")
    ap.add_argument("--port", type=int)
    ap.add_argument("--child", action="store_true")
    a = ap.parse_args()
    with open(a.manifest, encoding="utf-8") as f:
        manifest = json.load(f)
    if a.child:
        # The model's process, which no signal of TOLD reaches (Child): its requests read off the descriptor of its standard input and its
        # answers written to that of the pipe it was given as its standard output, which then goes nowhere, as its errors do; no buffer of
        # either keeps a text.
        channel = os.dup(1)
        silence()

        def say(message):
            write_all(channel, (json.dumps(message, ensure_ascii=True, separators=(",", ":")) + "\n").encode("ascii"))

        return model_process(manifest, a.model_dir, pipe_lines(0), say)
    if (a.uds is None) == (a.port is None):
        sys.exit("one of --uds or --port")
    reason = os.dup(2)

    def down(why):
        # Why on the standard error the start was given, the only line the runtime writes; ended from whichever thread launched it.
        write_all(reason, (" ".join(("the judge runtime is down, its model did not load: " + why).split()) + "\n").encode("utf-8", "replace"))
        os._exit(1)

    front = Front(manifest, lambda: Child(os.path.abspath(a.manifest), a.model_dir), down)
    stop_first(front.stop)
    handler = make_handler(front)
    if a.uds:
        take_socket_path(a.uds)
        old = os.umask(0o077)
        try:
            server = UnixHTTPServer(a.uds, handler)
        finally:
            os.umask(old)
        os.chmod(a.uds, 0o600)
    else:
        server = TCPHTTPServer(("127.0.0.1", a.port), handler)
    silence()
    serving = threading.Thread(target=server.serve_forever, daemon=True)
    serving.start()
    try:
        front.launch()
        serving.join()
    finally:
        front.stop()


if __name__ == "__main__":
    main()
