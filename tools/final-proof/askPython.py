"""The final proof's asker on the Python SDK (tools/final-proof/clients.ts runs it with `python -I -B`): one client on one key, its
settings the first line of its stdin, one JSON object -- the endpoint and its loopback, the environment and anchor, the key and its client
key's PKCS#8, the project --, never arguments, which ps shows to every user of the machine. Then each line an ask, and for each one line out:
what the SDK returned and the text its reader reads, shown_text's, or the refusal's problem. Nothing else is printed.
"""

import json
import os
import sys

# Imported by its path: under -I the script's directory is not on sys.path. No bytecode is written beside the SDK.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "packages", "anchor", "python"))

from genesysbrain import Credential, GenesysBrain, GenesysBrainError, load_client_key_pkcs8, shown_text  # noqa: E402


def main():
    settings = json.loads(sys.stdin.readline())
    credential = Credential("apiKey", settings["apiKey"], load_client_key_pkcs8(settings["clientKey"]))
    client = GenesysBrain(settings["endpoint"], credential=credential, environment=settings["environment"], anchor=settings["anchor"], connect=settings["connect"])
    for line in sys.stdin:
        ask = json.loads(line)
        try:
            reply = client.call("search", project_id=settings["projectId"], **ask["inputs"])
            answer = reply.get("answer") or {}
            out = {"id": ask["id"], "reply": reply, "text": shown_text(answer.get("text", ""), answer.get("values", []))}
        except GenesysBrainError as error:
            out = {"id": ask["id"], "refused": error.to_problem()}
        sys.stdout.write(json.dumps(out) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
