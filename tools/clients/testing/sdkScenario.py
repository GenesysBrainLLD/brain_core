"""TEST MATERIAL ONLY. An agent's script on the Python SDK, against the real server (tools/clients/pythonSdk.test.ts runs it with
`python -I -B`). Its settings come on its stdin as one JSON object, never as arguments, which ps shows to every user of the machine: the
endpoint and its loopback, the environment and anchor, the clock, an API key and its client key's PKCS#8 -- or, under `session`, a person's
session, its bearer, its client key's PKCS#8 and its use --, the project, the Space and the step. `ingest` ingests sealed and reads the job
back with ?fields=state; `follow` reads it by its id, with ?fields=state and whole; `search` asks sealed in the Space, in the consent and for
the want the settings name; `tool` calls the opened tools, an identity by its name; `spaces` lists the key's Spaces; `end user` mints one and
asks as her. Each prints one JSON line of metadata, or a refusal's problem: never the key, the client key, the content or a text. `call`
alone, for requests asked in clear, prints what the SDK returned of the operations it names, or the refusal, and on a text it names render's
values and what a person reads (shown_text): the values beside their tags are its point; `pages` a paged operation's items, as `call` prints.
"""

import decimal
import json
import os
import re
import sys

# Imported by its path: under -I the script's directory is not on sys.path. No bytecode is written beside the SDK.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "..", "packages", "anchor", "python"))

from genesysbrain import OPERATIONS, Credential, GenesysBrain, GenesysBrainError, load_client_key_pkcs8, render, shown_text  # noqa: E402

# A person's tag as the masker writes it: what a row's text holds in place of the name.
TAG = re.compile(r"\[PERSON_[0-9a-f]{16}\]")


def run(settings):
    """The step the settings name, as an agent's script makes it: what it prints, metadata alone; with `unlike`, in a process whose
    decimal context holds one digit rounding down and whose integers' texts hold the fewest digits Python allows."""
    if settings.get("unlike") is True:
        decimal.getcontext().prec, decimal.getcontext().rounding = 1, decimal.ROUND_DOWN
        sys.set_int_max_str_digits(640)
    now_ms = settings["nowMs"]
    session = settings.get("session")
    credential = Credential("apiKey", settings["apiKey"], load_client_key_pkcs8(settings["clientKey"])) if session is None else Credential(
        "session", session["bearer"], load_client_key_pkcs8(session["clientKey"]), use=session["use"])
    client = GenesysBrain(
        settings["endpoint"], credential=credential, environment=settings["environment"], anchor=settings["anchor"], connect=settings["connect"], now=lambda: now_ms,
    )
    project_id = settings["projectId"]
    try:
        if settings["step"] == "call":
            # The project given to each operation that takes one, as the agent's own: the credential's view takes none.
            takes = {operation: any(entry["python"] == "project_id" for entry in OPERATIONS[operation]["inputs"]) for operation, _ in settings["calls"]}
            results = [client.call(operation, **({"project_id": project_id} if takes[operation] else {}), **inputs) for operation, inputs in settings["calls"]]
            values = render(settings["text"], results) if "text" in settings else None
            return {"results": results, "rendered": values, "shown": None if values is None else shown_text(settings["text"], values)}
        if settings["step"] == "pages":
            operation, inputs = settings["paged"]
            return {"items": list(client.paginate(operation, project_id=project_id, **inputs))[:settings.get("most", 100)]}
        if settings["step"] == "ingest":
            accepted = client.ingest_memory(project_id=project_id, space_id=settings["spaceId"], content=settings["content"])
            job = client.get_job(project_id=project_id, job_id=accepted["jobId"], fields="state")
            return {"accepted": {name: accepted[name] for name in ("status", "jobId", "state", "repeated")}, "job": job}
        if settings["step"] == "spaces":
            return {"spaces": client.list_spaces(project_id=project_id)["data"]}
        if settings["step"] == "end user":
            minted = client.create_end_user(project_id=project_id)["endUserId"]
            refused = []
            for name in settings["names"]:
                try:
                    client.ask_erasure(project_id=project_id, identity=settings["identity"], end_user=name)
                    refused.append(None)
                except GenesysBrainError as error:
                    refused.append({"code": error.code, "named": "end_user" in str(error), "printed": name in str(error) or name in json.dumps(error.to_problem())})
            asked = client.ask_erasure(project_id=project_id, identity=settings["identity"], end_user=minted)
            read = client.get_person_request(project_id=project_id, request_id=asked["requestId"], end_user=minted)
            return {"minted": re.fullmatch(r"eu_[a-f0-9]{24}", minted) is not None, "refused": refused, "asked": asked["state"], "read": [read["kind"], read["state"]]}
        if settings["step"] == "search":
            asked = {name: settings[name] for name in ("consent", "want") if name in settings}
            found = client.search(project_id=project_id, question=settings["question"], spaces=[settings["spaceId"]], fields=["documentId", "text"], **asked)
            rows = found["data"]
            printed = {"rows": len(rows), "members": sorted({name for row in rows for name in row}), "masked": [TAG.search(row["text"]) is not None for row in rows],
                       "presentation": found["presentation"], "replyMembers": sorted(found)}
            if "answer" in found:
                answer = found["answer"]
                printed["answer"] = {**{name: value for name, value in answer.items() if name != "text"}, "textMasked": TAG.search(answer["text"]) is not None}
            return printed
        if settings["step"] == "tool":
            spaces = [settings["spaceId"]]
            found = client.tool_entity(project_id=project_id, spaces=spaces, tag=settings["name"])
            listed = client.tool_entity(project_id=project_id, spaces=spaces, tag=settings["name"], list="passages")
            first = listed["data"]["passages"][0]
            page = client.tool_read(project_id=project_id, spaces=spaces, doc=first["document"], passage=first["passage"])
            refused = client.tool_records(project_id=project_id, spaces=spaces, type="agreement", cursor=spaces)
            return {"tagMasked": TAG.fullmatch(found["data"]["tag"]) is not None, "found": found["data"]["found"], "presentation": found["presentation"],
                    "replyMembers": sorted(found), "pageMasked": [TAG.search(passage["text"]) is not None for passage in page["data"]["passages"]],
                    "refused": refused["data"]}
        job = client.get_job(project_id=project_id, job_id=settings["jobId"], fields="state")
        whole = client.get_job(project_id=project_id, job_id=settings["jobId"])
        return {"job": job, "whole": {name: whole.get(name) for name in ("kind", "state", "attempts", "outcome")}}
    except GenesysBrainError as error:
        return {"refused": error.to_problem()}


if __name__ == "__main__":
    print(json.dumps(run(json.loads(sys.stdin.read())), sort_keys=True))
