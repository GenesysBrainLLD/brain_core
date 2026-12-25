"""The Python SDK of a release asked, by a program written on it, for each operation a line of its input names: the other end of
readByPython (tools/compare/readers.ts), which is the server. For each line it calls the client once, hands every request the client
sends over as a line, reads the answer from the next one, and says how the call ended: the code of the client's refusal, or none.

  python -I tools/tests/confinement.py tools/compare/read.py <the folder the release's packages stand in>
"""

import json
import os
import sys

sys.dont_write_bytecode = True
FOLDER = sys.argv[1]
sys.path.insert(0, os.path.join(FOLDER, "packages", "anchor", "python"))

from genesysbrain import Credential, GenesysBrain, GenesysBrainError, TransportAnswer  # noqa: E402
from genesysbrain_client import load_client_key  # noqa: E402

with open(os.path.join(FOLDER, "packages", "sdk", "vectors.json"), encoding="utf-8") as file:
    VECTORS = json.load(file)
SEALING = VECTORS["sealing"]


def say(line):
    sys.stdout.write(json.dumps(line) + "\n")
    sys.stdout.flush()


def transport(request):
    body = request.body.decode("utf-8") if isinstance(request.body, bytes) else request.body
    say({"request": {"url": request.url, "headers": dict(request.headers), "body": body}})
    answer = json.loads(sys.stdin.readline())
    return TransportAnswer(answer["status"], {"Content-Type": answer["type"]}, b"" if answer["body"] is None else answer["body"].encode("utf-8"))


def main():
    key, following = load_client_key(VECTORS["keys"]["client"]), load_client_key(VECTORS["keys"]["next"])
    for line in iter(sys.stdin.readline, ""):
        asked = json.loads(line)
        said = asked["credential"]
        client = GenesysBrain(
            VECTORS["origin"], credential=Credential(said["kind"], said["bearer"], key, said.get("use")), environment=SEALING["environment"], anchor=SEALING["anchor"],
            now=lambda: VECTORS["nowMs"], transport=transport, retries=0,
        )
        try:
            client.call(asked["operationId"], **asked["input"], **{name: following for name in asked["keys"]})
            say({"code": None})
        except GenesysBrainError as refused:
            say({"code": refused.code, "detail": refused.detail or refused.title})


main()
