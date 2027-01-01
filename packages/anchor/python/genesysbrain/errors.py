"""A refusal as the Python SDK hands it to its caller: the twin of packages/sdk/src/errors.ts. One class, its problem's code, status, action
and whether a retry may answer, read off the answer (application/problem+json); or a refusal of the client's own, made before any request
or after the answer, with an action from the same table. Its next step is its code's, as the core said it or by the clients' tables
(generated.py), or the client's own where it knows more, never its operation's. A document stopped partway carries where it stopped
(`document`), what its resumption gives back, so that no page the core admitted is sent again. A REFUSAL HOLDS NO SECRET THE PROCESS KNOWS:
every text it is made with -- its code, title, detail, the core's request id, every string of its problem and of its document's stop, a
member's name among them -- is redacted of each value a Secret wrapped (secret.py) before the exception is made, so that its str, its repr,
a traceback and every attribute hold none. The peer's text is otherwise kept whole, for a program."""

from .generated import CLIENT_PROBLEMS, OPERATIONS, PROBLEMS
from .secret import redact_json

# The actions a problem names (packages/surface/src/schemas/common.ts, ACTIONS), the client's own refusals among them.
ACTIONS = (
    "fix_request", "retry", "use_new_idempotency_key", "reauthenticate", "sign_request", "use_edge", "seal_request", "reseal", "refresh_certificates",
    "restart_login", "ask_admin", "use_admin_session", "use_data_session", "close_version", "use_new_memory_id", "list_spaces", "ask_rows", "none",
)


# Each input's name as the declaration and the TypeScript SDK write it, by its keyword here.
_DECLARED = {entry["python"]: entry["name"] for operation in OPERATIONS.values() for entry in operation["inputs"]}


class GenesysBrainError(Exception):
    """A refusal: the core's, by its problem, or the client's own (status None). `request_id` is the id its answer's GB-Request-Id names, by
    which whoever runs the installation finds its line; None of a refusal no answer came with, or of a core of 1.0.x. `problem` is what the
    core answered, each member the declaration names, as it came; or, of an input that the client refuses by itself, the `issues` it found:
    the status, None of a refusal made before any request, tells the two apart. `exhausted` is whether the client spent its retries on it;
    `next_step` its code's step, or the client's own where it knows more, None where there is none (step_of_code); and `document` where a
    document stopped, for a refusal of one of its pages: a dict of sourceDoc, version, closes, page, memoryId, idempotencyKey, attempts,
    ingested, the pages admitted before it, speaker and source, as the TypeScript SDK's DocumentStop names them; what ingest_document's
    resume takes. `write` is, of a write that may have been made, a dict of what it was sent under by the operation's own keywords --
    idempotency_key, memory_id or message, zone --, each given by the caller or made by the call: given back beside the same input,
    client.ingest_memory(**{**given, **error.write}), it is the same write, for as long as its operation keeps its key
    (docs/guide/promises.md); None of any other refusal."""

    def __init__(self, code, action, retryable, title, status, detail=None, request_id=None, problem=None, exhausted=False, document=None, next_step=None, write=None):
        code, title = redact_json(code), redact_json(title)
        detail = None if detail is None else redact_json(detail)
        problem = None if problem is None else redact_json(problem)
        step = step_of_code(code, problem is not None) if next_step is None else next_step
        step = None if step is None else redact_json(step)
        # Its str, a traceback's last line, says the next step to whoever reads it.
        super().__init__(f"{code}: {title if detail is None else detail}" + ("" if step is None else f"; next step: {step}"))
        self.code = code
        self.action = action
        self.retryable = retryable
        self.title = title
        self.status = status
        self.detail = detail
        self.request_id = None if request_id is None else redact_json(request_id)
        self.problem = problem
        self.exhausted = exhausted
        self.document = None if document is None else redact_json(document)
        self.write = None if write is None else redact_json(write)
        self.next_step = step

    def to_problem(self):
        """The refusal as a problem a program reads, its members as the core names them: what a CLI prints and a tool's result
        carries, its next step among it, no traceback and no secret the process knows (a credential it never held, or one quoted cut in
        pieces, it cannot tell from the text around it: secret.py); a document's stop in `document`, the pages admitted and the page to
        send again; what a write was sent under in `write`, by the names the core gives them."""
        out = dict(self.problem or {})
        out.update({"code": self.code, "action": self.action, "retryable": self.retryable, "title": self.title, "status": self.status})
        if self.detail is not None:
            out["detail"] = self.detail
        if self.request_id is not None:
            out["requestId"] = self.request_id
        if self.next_step is not None:
            out["nextStep"] = self.next_step
        if self.exhausted:
            out["exhausted"] = True
        if self.document is not None:
            out["document"] = self.document
        if self.write is not None:
            out["write"] = {_DECLARED[name]: value for name, value in self.write.items()}
        return out


def step_of_code(code, answered):
    """The next step of a refusal of `code` by the clients' tables: a problem a peer answered by the table's alone, so that no peer has the
    client say its own words; or None for a code they do not hold, a core's newer than the client."""
    if code in PROBLEMS:
        return PROBLEMS[code]["nextStep"]
    return CLIENT_PROBLEMS[code]["nextStep"] if code in CLIENT_PROBLEMS and not answered else None


def refused_here(code, action, title, detail=None, next_step=None, request_id=None, problem=None):
    """A refusal of the client's own, made before any request or after an answer it cannot take: its next step its cause's where the
    code's reads what it does not carry (CLIENT_STEPS), the answer's request id where one came, and the issues of an input off its form, in
    `problem`, as the core's refusal of it would name them."""
    return GenesysBrainError(code, action, False, title, None, detail, request_id=request_id, next_step=next_step, problem=problem)


__all__ = ["ACTIONS", "GenesysBrainError", "refused_here", "step_of_code"]
