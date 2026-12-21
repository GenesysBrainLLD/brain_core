"""The real model's job takes the runtime for ready only on an answer that names its runtime: tools/gold/real-model.sh run
as it is, from a copy of the tree it reads, beside a stand-in for the runtime whose /health gives the answers a test
scripts and a stand-in for node that records how the gold set was called, so that neither the weights nor the runtime's
libraries are needed. A health answer with a null identity, one that is not "ok", one whose identity names no runtime, or
a runtime that is not a string, is empty, has spaces around it or a character that does not print, and one that is not
JSON or nests past what the parser reads, are not ready: the script asks again, half a second apart, and runs the gold
set with the runtime string of the first answer that names one. A runtime that ends before it names itself fails the
script with the last answer it gave, as it was read, whatever the tries after it read, never with a traceback. The real
model's job runs it on the runtime's own interpreter, on every change the gold set runs for (.github/workflows/ci.yml,
scope.ts); by hand: python -I tools/gold/real_model_test.py, any Python 3. With --stand-in, it is the runtime's stand-in."""
import http.server
import json
import os
import shlex
import shutil
import signal
import socketserver
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
THIS = os.path.abspath(__file__)
SCRIPT = os.path.join(HERE, "real-model.sh")
RUNTIME = "gliner2==2.1.0 torch==0.0.0+stub transformers==0.0.1+stub tokenizers==0.0.2+stub cpu threads=1"
IDENTITY = {"model": "m", "revision": "r", "threshold": 0.025, "labels": "en1", "runtime": RUNTIME, "configuration": "c"}
UNAVAILABLE = [503, '{"error":"unavailable"}']
NULL_IDENTITY = [200, '{"status":"ok","identity":null}']
# A request the stand-in closes unanswered: the script reads nothing on that try.
SILENT = None
# The bound on one run of the script, which asks every 0.5 s: past it the run's process groups are killed.
BOUND_S = 120


def ok(identity):
    return [200, json.dumps({"status": "ok", "identity": identity})]


def stand_in(plan_path, argv):
    """The runtime's stand-in: each GET /health given the plan's next answer, or closed unanswered (SILENT), and the time
    of each recorded; past the last one, the last one again ("repeat"), or the stand-in ends ("end")."""
    socket_path = argv[argv.index("--uds") + 1]
    with open(plan_path) as f:
        plan = json.load(f)
    with open(plan["pid"], "w") as f:
        f.write(str(os.getpid()))
    answers = plan["answers"]
    asked = []
    state = {"done": False}

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def address_string(self):
            return "local"

        def do_GET(self):
            answer = answers[min(len(asked), len(answers) - 1)]
            asked.append(time.monotonic())
            with open(plan["asked"], "w") as f:
                json.dump(asked, f)
            state["done"] = plan["then"] == "end" and len(asked) >= len(answers)
            if answer is SILENT:
                self.close_connection = True
                return
            status, body = answer
            data = body.encode("utf-8")
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    with socketserver.UnixStreamServer(socket_path, Handler) as server:
        while not state["done"]:
            server.handle_request()


def executable(path, text):
    with open(path, "w") as f:
        f.write(text)
    os.chmod(path, 0o755)


class WaitTest(unittest.TestCase):
    def run_script(self, answers, then):
        """The script run once from a copy of the tree it reads: its exit, its output, the arguments node was given
        (None if it was not run) and the times of the health requests the stand-in was asked."""
        tree = tempfile.mkdtemp(prefix="gold")
        self.addCleanup(shutil.rmtree, tree, True)
        for d in ("tools/gold", "services/masker/ner-runtime", "bin", "weights"):
            os.makedirs(os.path.join(tree, d))
        script = os.path.join(tree, "tools/gold/real-model.sh")
        shutil.copyfile(SCRIPT, script)
        plan = os.path.join(tree, "plan.json")
        asked = os.path.join(tree, "asked")
        pid = os.path.join(tree, "stand-in.pid")
        calls = os.path.join(tree, "node-arguments")
        with open(plan, "w") as f:
            json.dump({"answers": answers, "then": then, "asked": asked, "pid": pid}, f)
        executable(os.path.join(tree, "services/masker/ner-runtime/start.sh"),
                   '#!/bin/sh\nexec "$GB_NER_PYTHON" -I %s --stand-in %s "$@"\n' % (shlex.quote(THIS), shlex.quote(plan)))
        executable(os.path.join(tree, "tools/node"), "#!/bin/sh\nprintf '%%s\\n' \"$@\" > %s\n" % shlex.quote(calls))
        # No network namespace, as on a machine without one: the runtime here is a stand-in, and nothing goes out.
        for name in ("unshare", "sudo"):
            executable(os.path.join(tree, "bin", name), "#!/bin/sh\nexit 1\n")
        env = {"PATH": os.path.join(tree, "bin") + ":/usr/bin:/bin", "HOME": tree, "RUNNER_TEMP": tree}
        run = subprocess.Popen(["sh", script, os.path.join(tree, "weights"), sys.executable, os.path.join(tree, "report.json")],
                               env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            out, _ = run.communicate(timeout=BOUND_S)
        except subprocess.TimeoutExpired:
            # The script's group, and the stand-in's: the script starts it in a session of its own.
            for group in [run.pid] + ([int(open(pid).read())] if os.path.exists(pid) else []):
                try:
                    os.killpg(group, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            run.communicate()
            self.fail("the script did not end")
        node = None
        if os.path.exists(calls):
            with open(calls) as f:
                node = f.read().split("\n")[:-1]
        with open(asked) as f:
            times = json.load(f)
        return run.returncode, out.decode("utf-8", "replace"), node, times

    def test_an_answer_that_names_no_runtime_is_not_ready(self):
        answers = [
            UNAVAILABLE,
            NULL_IDENTITY,
            [200, json.dumps({"status": "loading", "identity": IDENTITY})],
            ok({k: v for k, v in IDENTITY.items() if k != "runtime"}),
            ok(dict(IDENTITY, runtime="")),
            ok(dict(IDENTITY, runtime=None)),
            ok(dict(IDENTITY, runtime=5)),
            ok(dict(IDENTITY, runtime=" ")),
            ok(dict(IDENTITY, runtime=RUNTIME + "\n")),
            ok(dict(IDENTITY, runtime=RUNTIME.replace(" ", "\t", 1))),
            [200, "not json"],
            [200, "[" * 5000 + "]" * 5000],
            ok(IDENTITY),
        ]
        code, out, node, times = self.run_script(answers, "repeat")
        self.assertEqual(code, 0, out)
        self.assertNotIn("Traceback", out)
        self.assertEqual(len(times), len(answers), "the answer it took for ready")
        # Half a second apart at least: a lower bound, which a loaded machine only lengthens. Without the pause the
        # bound's 600 tries would pass in seconds, before a cold runtime has loaded.
        self.assertGreaterEqual(min(b - a for a, b in zip(times, times[1:])), 0.45)
        self.assertIn("the runtime ready in", out)
        self.assertIsNotNone(node, "the gold set did not run:\n" + out)
        self.assertEqual(node[node.index("--runtime") + 1], RUNTIME)

    def test_a_runtime_that_ends_before_it_names_itself_fails_the_script_with_its_last_answer(self):
        # The last answer given carries a JSON escape: it is printed as it was read, which dash's echo would not do.
        last = '{"status":"ok","identity":null,"note":"a\\nb"}'
        code, out, node, times = self.run_script([UNAVAILABLE, [200, last], SILENT, SILENT], "end")
        self.assertEqual(code, 2, out)
        self.assertEqual(len(times), 4)
        self.assertIsNone(node, "the gold set ran:\n" + out)
        self.assertIn("the runtime did not become ready; its last answer: " + last + "\n", out)
        self.assertNotIn("Traceback", out)


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--stand-in":
        stand_in(sys.argv[2], sys.argv[3:])
    else:
        unittest.main(verbosity=2)
