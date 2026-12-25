"""The masker's NER runtime: one pinned GLiNER2 model behind a local HTTP endpoint that only the masker calls.

It reads clear text, so it runs inside the masker's boundary alone, on a Unix socket of mode 0600 or the loopback, and logs nothing a
text could reach: once it serves, its standard output and error go nowhere. A load that fails is said on the standard error the start
was given, and the runtime ends; told to, it ends at once (end_when_told). Its weights are held to the manifest before they are trusted;
an input the model refuses is 413 and any other failure a 5xx, never an empty answer; one call at a time; every reading of every label
is given.
  GET  /health                         200 {"status": "ok", "identity": {...}} once loaded, else 503
  POST /v1/detect   {"texts": [s...]}  200 {"identity": {...}, "spans": [[[start, end, reading, score, surface]...]...]}
  python -I server.py --manifest model.json --model-dir DIR (--uds PATH | --port N) [--threads N]    (services/masker/src/ner/adapter.ts)
"""
import argparse
import collections
import fcntl
import hashlib
import http.server
import json
import logging
import os
import signal
import socket
import socketserver
import stat
import struct
import sys
import threading
import warnings

logging.disable(logging.CRITICAL)
warnings.filterwarnings("ignore")

def configuration_of(manifest):
    """The sha256 of what of a manifest can change a span, in canonical JSON: keys sorted, no whitespace. The masker
    computes the same of its pinned description (services/masker/src/ner/model.ts, spanConfiguration) and refuses a
    runtime that reports another, so that a runtime started with another manifest is never stamped as the pinned one."""
    span = {
        "model": manifest["model"], "revision": manifest["revision"], "files": manifest["files"],
        "library": manifest["library"], "labelsVersion": manifest["labelsVersion"],
        # In the order the model is asked them, as the masker's spanConfiguration writes them: an object would be sorted.
        "labels": [list(x) for x in manifest["labels"]],
        "threshold": manifest["threshold"], "threads": manifest["limits"]["threads"],
    }
    text = json.dumps(span, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# The model and its identity, published as one: what a handler reads, once, before it answers anything but a refusal.
Loaded = collections.namedtuple("Loaded", ["model", "identity"])


def units(text):
    """A text's length in UTF-16 code units, the masker's measure of maxChars."""
    return len(text) + sum(1 for c in text if ord(c) > 0xFFFF)


class Runtime:
    def __init__(self, manifest, model_dir, threads, device):
        self.manifest = manifest
        self.model_dir = model_dir
        self.threads = threads
        self.device = device
        # None until the last step of verify_and_load, which sets the model and its identity together: the runtime
        # serves while it loads, and every handler refuses with 503 until then, never "ok" with no identity.
        self.loaded = None
        self.lock = threading.Lock()
        self.waiting = 0
        self.waiting_lock = threading.Lock()
        self.max_waiting = int(manifest["limits"]["maxQueued"])
        self.max_chars = int(manifest["limits"]["maxChars"])
        self.max_texts = int(manifest["limits"]["maxTexts"])
        # [label, reading, threshold], in the order the model is asked them. The library is called once a text at the lowest
        # threshold, and each label's own then decides: the library decodes each label greedily by score over the candidates
        # past the threshold it is given (gliner2 2.1.0, inference/candidate_decoder.py, finalize_spans), so a candidate of a
        # label past its own threshold is kept or dropped by those of its label that score more, all past it too: the spans
        # past each threshold are those the label read alone at it would give.
        self.labels = [(str(label), str(reading), float(threshold)) for label, reading, threshold in manifest["labels"]]
        self.reading_of = {label: reading for label, reading, _ in self.labels}
        self.threshold_of = {label: threshold for label, _, threshold in self.labels}
        # The library compares each score, a float32, with the threshold it is given cast to a float32
        # (inference/runtime.py, torch.where(scores >= threshold)); each label's own cut is compared so too, or a score of
        # exactly float32(0.02), under 0.02 as a double, would be the library's at the label's own threshold and not here.
        self.cut_of = {label: struct.unpack("f", struct.pack("f", threshold))[0] for label, _, threshold in self.labels}
        self.all_labels = [label for label, _, _ in self.labels]
        self.threshold = float(manifest["threshold"])
        if len(set(self.all_labels)) != len(self.all_labels):
            raise RuntimeError("the manifest asks a label twice")
        if not all(0 < t < 1 for t in self.threshold_of.values()) or self.threshold != min(self.threshold_of.values()):
            raise RuntimeError("the manifest's threshold is not its labels' lowest")

    def verify_and_load(self):
        for f in self.manifest["files"]:
            h = hashlib.sha256()
            with open(os.path.join(self.model_dir, f["path"]), "rb") as fh:
                for chunk in iter(lambda: fh.read(1 << 20), b""):
                    h.update(chunk)
            if h.hexdigest() != f["sha256"]:
                raise RuntimeError("a model file does not match the manifest")
        import torch
        from importlib.metadata import version
        from gliner2 import GLiNER2

        torch.set_num_threads(self.threads)
        lib = "gliner2==" + version("gliner2")
        if lib != self.manifest["library"]:
            raise RuntimeError("the library is not the manifest's")
        model = GLiNER2.from_pretrained(self.model_dir)
        model.eval()
        model.to(self.device)
        identity = {
            "model": self.manifest["model"],
            "revision": self.manifest["revision"],
            "threshold": self.threshold,
            "labels": self.manifest["labelsVersion"],
            "runtime": "%s torch==%s transformers==%s tokenizers==%s %s threads=%d" % (
                lib, torch.__version__, version("transformers"), version("tokenizers"), self.device, self.threads),
            "configuration": configuration_of(self.manifest),
        }
        self.loaded = Loaded(model, identity)

    def refuse(self, texts, most):
        if not isinstance(texts, list) or not texts or len(texts) > most:
            return True
        for t in texts:
            if not isinstance(t, str):
                return True
            if any(0xD800 <= ord(c) <= 0xDFFF for c in t):
                return True
            if units(t) > self.max_chars:
                return True
        return False

    def _spans_one(self, model, text, labels, threshold):
        """The library's own reading of one text: greedy by score per label (a span checkpoint's decoder)."""
        import torch

        if not text.strip():
            return []
        with torch.inference_mode():
            res = model.extract_entities(text, labels, threshold=threshold, include_spans=True,
                                         include_confidence=True)
        return self._spans_of(text, res)

    def _spans_of(self, text, res):
        """The spans of one text, from the library's result for that text, which it reads alone."""
        return self._ended(text, self._candidates(res))

    @staticmethod
    def _candidates(res):
        """The library's spans of one text as it gives them, (label, start, end, score), their ends as it put them."""
        return [(label, int(it["start"]), int(it["end"]), float(it["confidence"]))
                for label, items in (res.get("entities") or {}).items() for it in items]

    @staticmethod
    def _ended(text, spans):
        out = []
        for label, s, e, score in spans:
            # The library ends a text that does not end in . ! or ? with a period of its own, and a span over the
            # last word then takes it in (measured: "Brightwater Logistics Inc" gives the span "...Inc." one past
            # the end). That period is not the text's: the span ends where the text does.
            e = min(e, len(text))
            if s == len(text):
                continue
            if not (0 <= s < e):
                raise RuntimeError("a span outside the text")
            out.append((label, s, e, score))
        return out

    def detect_one(self, model, text):
        raw = self._spans_one(model, text, self.all_labels, self.threshold)
        # Each label's spans past its own threshold. Of two labels of one reading over one stretch, the higher score's (then
        # the earlier start, the earlier end, the label): one reading, asked in two phrasings, is one span. Two readings of one
        # stretch are both given.
        past = [r for r in raw if r[3] >= self.cut_of[r[0]]]
        chosen = []
        for k in sorted(past, key=lambda k: (-k[3], k[1], k[2], k[0])):
            if not any(self.reading_of[k[0]] == self.reading_of[c[0]] and k[1] < c[2] and c[1] < k[2] for c in chosen):
                chosen.append(k)
        chosen.sort(key=lambda k: (k[1], k[2], self.reading_of[k[0]]))
        return [[k[1], k[2], self.reading_of[k[0]], round(k[3], 6), text[k[1]:k[2]]] for k in chosen]

    def detect_all(self, model, texts):
        """The spans of each text, in the order given, each text read alone."""
        return [self.detect_one(model, t) for t in texts]

    def run(self, fn, model, texts):
        with self.waiting_lock:
            if self.waiting >= self.max_waiting:
                return None
            self.waiting += 1
        try:
            with self.lock:
                return fn(model, texts)
        finally:
            with self.waiting_lock:
                self.waiting -= 1


def make_handler(rt):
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
                # The client has gone -- its deadline, or its caller's abort --: nothing to answer, nothing to report.
                self.close_connection = True

        def do_GET(self):
            if self.path != "/health":
                return self.answer(404, {"error": "not_found"})
            loaded = rt.loaded
            if loaded is None:
                return self.answer(503, {"error": "unavailable"})
            return self.answer(200, {"status": "ok", "identity": loaded.identity})

        def do_POST(self):
            try:
                length = int(self.headers.get("content-length", "-1"))
            except ValueError:
                length = -1
            if length < 0 or length > rt.max_texts * rt.max_chars * 12 + 4096:
                self.close_connection = True
                return self.answer(413, {"error": "refused"})
            try:
                raw = self.rfile.read(length)
            except OSError:
                self.close_connection = True
                return None
            loaded = rt.loaded
            if loaded is None:
                return self.answer(503, {"error": "unavailable"})
            try:
                body = json.loads(raw.decode("utf-8"))
            except Exception:  # noqa: BLE001
                return self.answer(400, {"error": "bad_request"})
            try:
                if self.path == "/v1/detect":
                    texts = body.get("texts") if isinstance(body, dict) else None
                    if rt.refuse(texts, rt.max_texts):
                        return self.answer(413, {"error": "refused"})
                    out = rt.run(rt.detect_all, loaded.model, texts)
                    if out is None or len(out) != len(texts):
                        return self.answer(503, {"error": "unavailable"})
                    return self.answer(200, {"identity": loaded.identity, "spans": out})
                return self.answer(404, {"error": "not_found"})
            except Exception:  # noqa: BLE001
                return self.answer(500, {"error": "unavailable"})

    return Handler


class Quiet:
    """socketserver prints a traceback for any exception a request lets escape (handle_error): a client gone mid-request
    did so, and the message of a library's exception could have held the text. Nothing is printed."""

    def handle_error(self, request, client_address):
        pass


class UnixHTTPServer(Quiet, socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    # Past socketserver's backlog of 5, a burst of calls is refused by the kernel before the queue below can answer it
    # (measured: twelve calls at once, four refused at connect): the queue decides, not the backlog.
    request_queue_size = 128

    def get_request(self):
        request, _ = super().get_request()
        return request, ("local", 0)


class TCPHTTPServer(Quiet, http.server.ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128

    def server_bind(self):
        # HTTPServer's own bind looks the host's name up (socket.getfqdn) at every start: a lookup this runtime has no
        # use for, on the loopback address it binds.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


HELD = []


def take_socket_path(path):
    """The socket's path, for this runtime: a stale socket removed, never a live runtime's nor anything that is not a
    socket. The starts on one path are serialised by an exclusive lock beside it, held for the runtime's life, so that no
    start removes the socket another binds between its probe and its bind."""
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


def said(error):
    """A load's failure as one line: its kind and its message, which the load makes of the files, the library and the device it
    reads, never of a request's text."""
    return (" ".join(("the NER runtime did not load: %s: %s" % (type(error).__name__, error)).split()) + "\n").encode("utf-8", "replace")


def end_when_told():
    """Told by SIGTERM or SIGINT, the runtime ends at once, its status 0, whatever it is at: idle, loading, or in a pass, which is not
    waited for. A SIGINT its start has it ignore stays the start's: a terminal's Ctrl-C, which ./tools/up answers for all it started. As a
    container's first process, the kernel gives it no signal it does not ask for. A thread of its own waits for the signal, on a pipe
    written to by whichever thread takes it: Python's handlers run on the main thread alone, which a signal another thread takes wakes from
    no wait; and what a handler raises while a library loads, the library may take for its own."""
    told, tell = os.pipe()
    os.set_blocking(tell, False)
    signal.set_wakeup_fd(tell)
    signal.signal(signal.SIGTERM, lambda signum, frame: None)
    if signal.getsignal(signal.SIGINT) != signal.SIG_IGN:
        signal.signal(signal.SIGINT, lambda signum, frame: None)

    def end():
        os.read(told, 1)
        os._exit(0)

    threading.Thread(target=end, daemon=True).start()


def main():
    end_when_told()
    # No abbreviation: start.sh refuses --manifest, and an abbreviation of it would take its place.
    ap = argparse.ArgumentParser(allow_abbrev=False)
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--model-dir", required=True)
    ap.add_argument("--uds")
    ap.add_argument("--port", type=int)
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--device", default="cpu")
    a = ap.parse_args()
    if (a.uds is None) == (a.port is None):
        sys.exit("one of --uds or --port")
    with open(a.manifest) as f:
        manifest = json.load(f)
    threads = a.threads or int(manifest["limits"]["threads"])
    try:
        rt = Runtime(manifest, a.model_dir, threads, a.device)
    except RuntimeError as error:
        sys.exit(str(error))
    handler = make_handler(rt)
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
    reason = os.dup(2)
    silence()
    serving = threading.Thread(target=server.serve_forever, daemon=True)
    serving.start()
    try:
        rt.verify_and_load()
    except Exception as error:  # noqa: BLE001
        # A load that fails has published nothing: why, on the standard error the start was given, and the runtime ends.
        os.write(reason, said(error))
        sys.exit(1)
    os.close(reason)
    serving.join()


if __name__ == "__main__":
    main()
