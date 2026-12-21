"""The tests stay on the machine, in Python: the twin of tools/tests/confinement.ts, one table of cases for both (confinement.json).
Every Python process the test runner or the CI starts runs its script through this one, as __main__, its arguments and exit its own:
  python -I tools/tests/confinement.py <script.py> [its arguments ...]
THE MACHINE: localhost, in any case of ASCII, a final dot allowed; 127.0.0.0/8, 0.0.0.0, ::1, ::, ::ffff:127.0.0.0/104 and
::ffff:0.0.0.0, in any form, none with a zone; and a Unix socket. THE SCRUB: every variable whose name ends in _proxy, in any case,
removed before the script runs: urllib reads each. THE CONFINEMENT raises OffTheMachine, an OSError as a network's failure is: the
methods of socket.socket handed an address check it first, as the module resolves a name before its audit event; an audit hook checks
each lookup (getaddrinfo of no host aside) and each socket's call, which a socket of the C module makes past those methods. NOT COVERED:
a process the script starts, but through this runner; a C extension's socket; a name a socket of the C module resolves before the hook;
macOS's proxy settings (no suite uses urllib's default opener); a reverse lookup of the machine's own address the hosts file lacks."""

import functools
import ipaddress
import os
import re
import runpy
import socket
import sys

CODE = "ERR_OFF_THE_MACHINE"

# ASCII alone, so that no letter of another script folds into the name: re.IGNORECASE alone would take U+017F for an s.
_NAME = re.compile(r"localhost\.?", re.IGNORECASE | re.ASCII)
_LOOPBACK = ipaddress.ip_network("127.0.0.0/8")
_ANY = ipaddress.ip_address("0.0.0.0")
_LOOPBACK6 = ipaddress.ip_address("::1")
_ANY6 = ipaddress.ip_address("::")
_PROXY = re.compile(r"_proxy\Z", re.IGNORECASE)
_FAMILIES = (socket.AF_INET, socket.AF_INET6)


class OffTheMachine(OSError):
    """What the confinement refused: the guard's own error, never the network's, since nothing was looked up or sent."""

    code = CODE

    def __init__(self, what, target):
        super().__init__("%s: %s %s: refused before any lookup or connection, since a test stays on the machine -- its names, its "
                         "addresses and a Unix socket alone (tools/tests/confinement.py)" % (CODE, what, target))
        self.target = target


def on_the_machine(host):
    """Whether host, a name or an address, is the machine's: the rule above, which tools/tests/confinement.json holds case by case."""
    if _NAME.fullmatch(host):
        return True
    # A zone names an interface, and an address with one is none of the machine's forms.
    if "%" in host:
        return False
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    if address.version == 6:
        if address.ipv4_mapped is None:
            return address in (_LOOPBACK6, _ANY6)
        address = address.ipv4_mapped
    return address in _LOOPBACK or address == _ANY


def scrub(environ):
    """Removes from environ, in place, every variable that brings a proxy in: a name ending in _proxy, in any case."""
    for name in [name for name in environ if _PROXY.search(name)]:
        del environ[name]


def _refuse_unless_on_the_machine(what, named):
    """Raises OffTheMachine unless named, a host as a call names it -- a str, or bytes in ASCII --, is the machine's."""
    host = named
    if isinstance(named, bytes):
        try:
            host = named.decode("ascii")
        except UnicodeDecodeError:
            host = None
    if not isinstance(host, str) or not on_the_machine(host):
        raise OffTheMachine(what, repr(named))


# What each method of a socket that is handed an address calls it, and where the address is among its arguments, as the C module
# takes them, positional alone: connect(address), connect_ex(address), bind(address), sendto(data[, flags], address) and
# sendmsg(buffers[, ancdata[, flags[, address]]]).
_ADDRESSED = {
    "connect": ("a connection to", lambda args: args[0] if args else None),
    "connect_ex": ("a connection to", lambda args: args[0] if args else None),
    "bind": ("a socket bound to", lambda args: args[0] if args else None),
    "sendto": ("a datagram to", lambda args: args[-1] if len(args) >= 2 else None),
    "sendmsg": ("a datagram to", lambda args: args[3] if len(args) >= 4 else None),
}
# The audit events of the same calls: connect_ex raises connect's.
_EVENTS = {"socket." + name: what for name, (what, _) in _ADDRESSED.items() if name != "connect_ex"}


def _refuse_unless_addressed_on_the_machine(what, sock, address):
    """Raises OffTheMachine unless sock, handed address, stays on the machine: a Unix socket, or a host of the machine's.

    An address that is none -- sendmsg's on a connected socket, or a call the module refuses itself -- is the module's to read. The
    empty host is the module's own spelling of the any address, 0.0.0.0 or ::, which it asks of no resolver: the machine's."""
    if sock.family == socket.AF_UNIX or address is None:
        return
    if sock.family not in _FAMILIES:
        raise OffTheMachine("a socket of the family", repr(sock.family))
    host = address[0] if isinstance(address, tuple) and address else address
    if host in ("", b""):
        return
    _refuse_unless_on_the_machine(what, host)


def _checked(name):
    """socket.socket's method name, its address checked before the C module reads it, and so before it resolves a name."""
    what, address_of = _ADDRESSED[name]
    method = getattr(socket.socket, name)

    @functools.wraps(method)
    def checked(self, *args, **kwargs):
        _refuse_unless_addressed_on_the_machine(what, self, address_of(args))
        return method(self, *args, **kwargs)

    return checked


def _audit(event, args):
    """The hook: each call of the socket module that would look a name up or reach an address, checked before it does."""
    if not event.startswith("socket."):
        return
    if event == "socket.getaddrinfo":
        if args[0] is not None:
            _refuse_unless_on_the_machine("a lookup of", args[0])
    elif event in ("socket.gethostbyname", "socket.gethostbyaddr"):
        _refuse_unless_on_the_machine("a lookup of", args[0])
    elif event == "socket.getnameinfo":
        sockaddr = args[0]
        _refuse_unless_on_the_machine("a lookup of", sockaddr[0] if isinstance(sockaddr, tuple) and sockaddr else sockaddr)
    elif event in _EVENTS:
        _refuse_unless_addressed_on_the_machine(_EVENTS[event], *args)


def confine():
    """Scrubs this process's environment, checks each method of a socket that is handed an address, and installs the hook: what
    main() does before the script, once."""
    scrub(os.environ)
    for name in _ADDRESSED:
        setattr(socket.socket, name, _checked(name))
    sys.addaudithook(_audit)


def main(argv):
    """Confines this interpreter, then runs argv[1] as __main__ with argv[2:] its arguments; its exit, or its exception, is its own."""
    if len(argv) < 2:
        sys.stderr.write("usage: python -I tools/tests/confinement.py <script.py> [its arguments ...]\n")
        return 2
    confine()
    target = argv[1]
    sys.argv = argv[1:]
    # As `python <script>` would: the script's directory first on the path, but in the isolated mode, where it is on none.
    if not (sys.flags.isolated or getattr(sys.flags, "safe_path", False)):
        sys.path[0] = os.path.dirname(os.path.realpath(target))
    runpy.run_path(target, run_name="__main__")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
