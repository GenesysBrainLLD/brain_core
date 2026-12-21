"""The rehearsal's Python door (tools/rehearsal/python.py) run as the run starts it, on a stand-in for the SDK, so that a lesson reads it
where the SDK is not installed (tools/rehearsal/python.test.ts): each call a lookup of the name it is given, for a connection of the
family it names, as a connection the SDK opens asks one -- what is answered the call's value, the error that refused it its failure.
"""

import os
import runpy
import socket
import sys
import types


class GenesysBrain:
    """A client of the stand-in, made as the door makes one: each call a lookup."""

    def __init__(self, *_, **__):
        pass

    def call(self, _op, name, family):
        """The addresses socket.getaddrinfo answers `name` at, each with its family, for a stream of `family`, as the SDK's asks."""
        answers = socket.getaddrinfo(name, 443, getattr(socket, family), socket.SOCK_STREAM)
        return sorted({(socket.AddressFamily(answer[0]).name, answer[4][0]) for answer in answers})


sdk = types.ModuleType("genesysbrain")
sdk.Credential = lambda *parts: parts
sdk.GenesysBrain = GenesysBrain
sdk.GenesysBrainError = type("GenesysBrainError", (Exception,), {})
sdk.load_client_key_pkcs8 = lambda pem: pem
sys.modules["genesysbrain"] = sdk
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "python.py"), run_name="__main__")
