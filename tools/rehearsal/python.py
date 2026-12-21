"""The rehearsal's Python door (tools/rehearsal/doors.ts runs it with `python -I -B`): the Python SDK as an installation's caller uses it.
Its settings are the first line of its stdin, one JSON object -- the endpoint, the environment, the anchor, and the names it reaches at
addresses it is given, where it is given some (tools/rehearsal/hosts.ts) --, never arguments, which ps shows to every user of the machine.
Then each line a call: its id, the operation or the document's ingest, its inputs, and the credential it is made on, a key's or a person's
session's. For each one line out: what the SDK returned, or the refusal's problem. Nothing else.
"""

import json
import os
import socket
import sys

# Imported by its path: under -I the script's directory is not on sys.path. No bytecode is written beside the SDK.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "packages", "anchor", "python"))

from genesysbrain import Credential, GenesysBrain, GenesysBrainError, load_client_key_pkcs8  # noqa: E402


def resolving(hosts):
    """Each name of `hosts`, in lower case, answered by socket.getaddrinfo as the system answers its address, which every connection the
    SDK opens asks first; a name in another case of its ASCII letters too. Every other name, one of another script among them, is asked of
    the system; a connection's TLS server name is still the name it named."""
    if not hosts:
        return
    system = socket.getaddrinfo

    def getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):  # noqa: A002 -- the socket module's own names, as callers pass them
        address = hosts.get(host.lower()) if isinstance(host, str) and host.isascii() else None
        if address is None:
            return system(host, port, family, type, proto, flags)
        return system(address, port, family, type, proto, flags | socket.AI_NUMERICHOST)

    socket.getaddrinfo = getaddrinfo


def plain(value):
    """What the SDK returned, as JSON holds it: a document's ingest is a record of its own, a secret is never written."""
    if hasattr(value, "__dataclass_fields__"):
        return {name: plain(getattr(value, name)) for name in value.__dataclass_fields__}
    if isinstance(value, dict):
        return {key: plain(held) for key, held in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(held) for held in value]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


def main():
    settings = json.loads(sys.stdin.readline())
    # Its names given an address answered there from here on, before the SDK opens any connection.
    resolving(settings.get("hosts", {}))
    clients = {}
    for line in sys.stdin:
        asked = json.loads(line)
        held = asked["credential"]
        try:
            client = clients.get(held["bearer"])
            if client is None:
                credential = Credential(held["kind"], held["bearer"], load_client_key_pkcs8(held["clientKey"]), held.get("use"))
                client = GenesysBrain(settings["endpoint"], credential=credential, environment=settings["environment"], anchor=settings["anchor"])
                clients[held["bearer"]] = client
            if asked["op"] == "ingest_document":
                value = client.ingest_document(**asked["inputs"])
            else:
                value = client.call(asked["op"], **asked["inputs"])
            out = {"id": asked["id"], "value": plain(value)}
        except GenesysBrainError as error:
            out = {"id": asked["id"], "refused": error.to_problem()}
        except Exception as error:  # noqa: BLE001 -- the kind of failure alone: its text may hold what the call was made with
            out = {"id": asked["id"], "failed": type(error).__name__}
        sys.stdout.write(json.dumps(out) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
