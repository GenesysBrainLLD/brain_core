"""The tests' guard in Python (tools/tests/confinement.py), held to its lessons: every case of tools/tests/confinement.json, which the
Node confinement is held to too; a script run through the guard from a proxy's environment, its proxies gone, its arguments and its exit
code kept, each call the guard admits seen by an audit hook the script adds after the guard's -- a floor, which stops whatever reaches
it off the machine -- and each it refuses, with the guard's own code, seen by none, the same script without the guard the positive
control; a name handed to a socket's own call, which the socket module resolves before its audit event, refused, its floor the name
itself, a label of 64 characters no DNS message carries, which the resolver fails on the machine; and the guard given no script, which
says how it is run and fails. The gates' job runs it on the anchor's environment, through the guard itself (.github/workflows/ci.yml):
  python -I tools/tests/confinement.py tools/tests/confinement_test.py
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

# Imported by its path: under -I the script's directory is not on sys.path. No bytecode is written beside it.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import confinement  # noqa: E402

GUARD = os.path.join(HERE, "confinement.py")
with open(os.path.join(HERE, "confinement.json"), encoding="utf-8") as file:
    TABLE = json.load(file)

# What a proxy is brought in by, toward a port of the loopback nothing listens on: the script never reaches it either way.
PROXY = "http://127.0.0.1:9"
PROXY_ENVIRONMENT = {
    "HTTP_PROXY": PROXY, "HTTPS_PROXY": PROXY, "ALL_PROXY": PROXY, "http_proxy": PROXY, "https_proxy": PROXY, "all_proxy": PROXY,
    "NO_PROXY": "", "no_proxy": "", "NODE_USE_ENV_PROXY": "1",
}

# The script: its floor first, then its probes, then its report on stdout, then its own exit. SOCKET_PATH is given.
SCRIPT = r'''
import json, os, socket, socketserver, sys, threading, urllib.request

SOCKET_PATH = %(socket)r
LETS = ("127.0.0.1", "localhost", "", SOCKET_PATH)
seen = []


class FloorReached(OSError):
    code = "TEST_FLOOR_REACHED"


def floor(event, args):
    """Added after the guard's hook: called for what the guard let through, kept, and stopped unless it is the script's own."""
    if event in ("socket.getaddrinfo", "socket.gethostbyname", "socket.gethostbyaddr"):
        target = args[0]
    elif event == "socket.getnameinfo":
        target = args[0][0]
    elif event in ("socket.connect", "socket.bind", "socket.sendto", "socket.sendmsg"):
        sock, address = args
        target = address if sock.family == socket.AF_UNIX else address[0] if isinstance(address, tuple) else address
    else:
        return
    seen.append([event, target if isinstance(target, str) or target is None else repr(target)])
    if target is not None and target not in LETS:
        raise FloorReached("reached the floor beneath the guard: %%s %%r" %% (event, target))


sys.addaudithook(floor)


def code_of(error):
    reason = getattr(error, "reason", None)
    found = reason if isinstance(reason, OSError) else error
    return getattr(found, "code", None) or type(found).__name__


def attempt(call):
    del seen[:]
    try:
        call()
        outcome = "ok"
    except Exception as error:  # noqa: BLE001 -- every outcome is reported
        outcome = code_of(error)
    return [outcome, list(seen)]


class Echo(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.sendall(self.request.recv(16))


tcp = socketserver.TCPServer(("127.0.0.1", 0), Echo)
unix = socketserver.UnixStreamServer(SOCKET_PATH, Echo)
for server in (tcp, unix):
    threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()


def asked(family, address):
    with socket.socket(family, socket.SOCK_STREAM) as s:
        s.connect(address)
        s.sendall(b"TEST")
        assert s.recv(16) == b"TEST"


def datagram(send):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        send(s)


def bound(address):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(address)


# A name no DNS message can carry, a label of 64 characters: a resolver fails it on the machine, so that a call the guard let
# through would be failed there, never asked of a server.
UNCARRIED = "t" * 64 + ".example.invalid"


opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
report = {
    "admitted": {
        "a server on 127.0.0.1": attempt(lambda: asked(socket.AF_INET, tcp.server_address)),
        "a server on a Unix socket": attempt(lambda: asked(socket.AF_UNIX, SOCKET_PATH)),
        "a lookup of localhost": attempt(lambda: socket.getaddrinfo("localhost", 80)),
        "a socket bound by localhost": attempt(lambda: bound(("localhost", 0))),
        "a socket bound by the empty host, the any address": attempt(lambda: bound(("", 0))),
    },
    "refused": {
        "getaddrinfo, a name": attempt(lambda: socket.getaddrinfo("example.invalid", 80)),
        "getaddrinfo, an address": attempt(lambda: socket.getaddrinfo("192.0.2.1", 80)),
        "create_connection, a name": attempt(lambda: socket.create_connection(("example.invalid", 80))),
        "create_connection, an address": attempt(lambda: socket.create_connection(("192.0.2.1", 9))),
        "connect, an address": attempt(lambda: socket.socket().connect(("192.0.2.1", 9))),
        "connect_ex, an address": attempt(lambda: socket.socket().connect_ex(("192.0.2.1", 9))),
        "connect, an IPv6 address": attempt(lambda: socket.socket(socket.AF_INET6).connect(("2001:db8::1", 9, 0, 0))),
        "connect, an address IPv4-mapped": attempt(lambda: socket.socket(socket.AF_INET6).connect(("::ffff:192.0.2.1", 9, 0, 0))),
        "gethostbyname, a name": attempt(lambda: socket.gethostbyname("example.invalid")),
        "gethostbyname_ex, a name": attempt(lambda: socket.gethostbyname_ex("example.invalid")),
        "gethostbyaddr, an address": attempt(lambda: socket.gethostbyaddr("192.0.2.1")),
        "getnameinfo, an address": attempt(lambda: socket.getnameinfo(("192.0.2.1", 80), 0)),
        "sendto, an address": attempt(lambda: datagram(lambda s: s.sendto(b"TEST", ("192.0.2.1", 9)))),
        "sendmsg, an address": attempt(lambda: datagram(lambda s: s.sendmsg([b"TEST"], [], 0, ("192.0.2.1", 9)))),
        "urllib, a name": attempt(lambda: opener.open("http://example.invalid/", timeout=5)),
    },
    "refused before the resolver": {
        "connect, a name": attempt(lambda: socket.socket().connect((UNCARRIED, 9))),
        "connect_ex, a name": attempt(lambda: socket.socket().connect_ex((UNCARRIED, 9))),
        "a datagram socket's connect, a name": attempt(lambda: datagram(lambda s: s.connect((UNCARRIED, 9)))),
        "sendto, a name": attempt(lambda: datagram(lambda s: s.sendto(b"TEST", (UNCARRIED, 9)))),
        "sendto with flags, a name": attempt(lambda: datagram(lambda s: s.sendto(b"TEST", 0, (UNCARRIED, 9)))),
        "sendmsg, a name": attempt(lambda: datagram(lambda s: s.sendmsg([b"TEST"], [], 0, (UNCARRIED, 9)))),
        "bind, a name": attempt(lambda: bound((UNCARRIED, 0))),
    },
    "proxies": sorted(name for name in os.environ if name.lower().endswith("_proxy")),
    "argv": sys.argv[1:],
}
tcp.shutdown()
unix.shutdown()
print(json.dumps(report))
sys.exit(3)
'''


class Table(unittest.TestCase):
    def test_one_table(self):
        """Each host of tools/tests/confinement.json is the machine's or not as it says, and each variable removed or kept."""
        machine = [case for case in TABLE["hosts"] if case["machine"]]
        self.assertTrue(len(machine) >= 15 and len(TABLE["hosts"]) - len(machine) >= 30, "both verdicts, many of each")
        for case in TABLE["hosts"]:
            self.assertEqual(confinement.on_the_machine(case["host"]), case["machine"], "%r: %s" % (case["host"], case["why"]))
        environment = {case["name"]: "TEST" for case in TABLE["variables"]}
        confinement.scrub(environment)
        for case in TABLE["variables"]:
            self.assertEqual(case["name"] not in environment, case["removed"], case["name"])


class ThroughTheGuard(unittest.TestCase):
    def run_script(self, guarded):
        with tempfile.TemporaryDirectory(prefix="confinement") as scratch:
            script = os.path.join(scratch, "probe.py")
            with open(script, "w", encoding="utf-8") as f:
                f.write(SCRIPT % {"socket": os.path.join(scratch, "s.sock")})
            command = [sys.executable, "-I"] + ([GUARD] if guarded else []) + [script, "TEST-first", "TEST second"]
            ran = subprocess.run(command, env=dict(os.environ, **PROXY_ENVIRONMENT), capture_output=True, text=True, timeout=120)
        self.assertEqual(ran.returncode, 3, ran.stdout + ran.stderr)
        return json.loads(ran.stdout)

    def test_a_script_through_the_guard_and_the_same_script_without_it(self):
        guarded = self.run_script(True)
        for name, (outcome, floor) in guarded["admitted"].items():
            self.assertEqual(outcome, "ok", name)
            self.assertTrue(floor, "%s: the floor saw it, beneath the guard" % name)
        for name, (outcome, floor) in list(guarded["refused"].items()) + list(guarded["refused before the resolver"].items()):
            self.assertEqual([outcome, floor], [confinement.CODE, []], "%s: the guard's, and nothing of it reached the floor" % name)
        self.assertEqual(guarded["proxies"], [], "the proxy variables gone")
        self.assertEqual(guarded["argv"], ["TEST-first", "TEST second"], "its own arguments")
        # The positive control: without the guard, the script holds its proxies, and each refused call reached the floor,
        # which stopped it.
        bare = self.run_script(False)
        for name, (outcome, floor) in bare["refused"].items():
            self.assertEqual(outcome, "TEST_FLOOR_REACHED", name)
            self.assertTrue(floor, "%s: the floor saw it" % name)
        # A name handed to a socket's own call is resolved before any audit event: without the guard the resolver fails it,
        # the name's own floor, and the audit floor is never called.
        for name, (outcome, floor) in bare["refused before the resolver"].items():
            self.assertEqual([outcome, floor], ["gaierror", []], "%s: the resolver's, beneath the audit floor" % name)
        self.assertTrue(set(PROXY_ENVIRONMENT) <= set(bare["proxies"]), "the proxies, without the guard: %r" % bare["proxies"])
        self.assertEqual([outcome for outcome, _ in bare["admitted"].values()], ["ok", "ok", "ok", "ok", "ok"])

    def test_no_script(self):
        ran = subprocess.run([sys.executable, "-I", GUARD], capture_output=True, text=True, timeout=60)
        self.assertEqual((ran.returncode, ran.stdout), (2, ""))
        self.assertIn("usage: python -I tools/tests/confinement.py <script.py>", ran.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
