"""A secret as the SDK hands one back: a value that does not print. An agent's script
prints what it gets -- print(res), repr(res), an f-string, json.dumps -- and a bearer, an API key or a token printed enters the
host's transcript and the model provider's logs, where a passive reader holds it. So every member the declaration marks
x-gb-secret comes back in this type: its repr and its str are redacted, json refuses it, pickling refuses it, and the value leaves
it through reveal() alone, a call a reader of the script sees. The twin of packages/sdk/src/secret.ts.
EVERY VALUE A SECRET WRAPS IS KNOWN TO THE PROCESS FROM THAT MOMENT, and a refusal is
redacted of each where it is made -- a GenesysBrainError's message, detail, title, problem and every attribute it prints (errors.py) --:
a peer that quotes a credential back in a problem prints none. Every credential the client knows passes through a Secret before an
error can quote it: a secret an answer gives (the client's _accepted), a credential's bearer, which Credential holds as a Secret. What
it cannot tell is a credential it never held, or one quoted cut in pieces or encoded otherwise: those are the text around them."""

import threading

REDACTED = "[redacted]"

# The shortest value the process redacts: a credential of the core's is three times as long, and a shorter value would cut words out
# of every text, the redaction's own among them.
SECRET_MIN_LENGTH = 16

# The values the process knows as secrets, the longest first, so that one holding another is redacted whole; a lock, since a script's
# threads may make secrets and refusals at once.
_KNOWN = set()
_LONGEST_FIRST = ()
_LOCK = threading.Lock()


def know_secret(value):
    """A value redacted from every refusal, from now on, for the life of the process."""
    global _LONGEST_FIRST
    if not isinstance(value, str) or len(value) < SECRET_MIN_LENGTH:
        return
    with _LOCK:
        if value not in _KNOWN:
            _KNOWN.add(value)
            _LONGEST_FIRST = tuple(sorted(_KNOWN, key=len, reverse=True))


def redact(text):
    """`text` with each value the process knows as a secret replaced by REDACTED, and the rest of it as it was."""
    for value in _LONGEST_FIRST:
        if value in text:
            text = text.replace(value, REDACTED)
    return text


def redact_json(value):
    """A JSON value with every string in it redacted, a member's name among them, and a Secret its redaction."""
    if isinstance(value, str):
        return redact(value)
    if isinstance(value, Secret):
        return REDACTED
    if isinstance(value, list):
        return [redact_json(item) for item in value]
    if isinstance(value, dict):
        return {redact(name) if isinstance(name, str) else name: redact_json(member) for name, member in value.items()}
    return value


class Secret:
    """A string that prints redacted; reveal() is the one way out."""

    __slots__ = ("_value",)

    def __init__(self, value: str) -> None:
        if not isinstance(value, str):
            raise TypeError("a secret is a string")
        object.__setattr__(self, "_value", value)
        know_secret(value)

    def reveal(self) -> str:
        """The value: the one way out."""
        return self._value

    def __setattr__(self, name, value):
        raise AttributeError("a secret does not change")

    def __repr__(self) -> str:
        return f"Secret({REDACTED})"

    def __str__(self) -> str:
        return REDACTED

    def __format__(self, spec: str) -> str:
        return REDACTED

    def __reduce__(self):
        raise TypeError("a secret is not pickled")

    def __eq__(self, other) -> bool:
        return isinstance(other, Secret) and other._value == self._value

    def __hash__(self) -> int:
        return hash((Secret, self._value))
