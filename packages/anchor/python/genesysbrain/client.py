"""The Python SDK's client: the twin of packages/sdk/src/client.ts, synchronous, on the standard library
and the client's package in Python (genesysbrain_client). Every operation the core serves is called from the generated table
(generated.py), none written by hand: one call, driven by what the declaration says of the operation, its answers held to the types, the
required members and the forms their schemas declare and handed back as they came, whatever a later release's hold beside (READ_SCHEMAS),
a secret in a Secret. What the client adds to an operation is this alone: the masker's certificates verified with the anchor before
anything is sealed; a retry, on a retryable answer or a transport's failure, of a request safe, keyed -- one Idempotency-Key for every
try -- or a write declared repeatable; the clock corrected once by a stale answer's Date; `reseal` and `refresh_certificates`; a reply
key the call mints, its public half under the request's proof, its private half never leaving the call (gbcrep/1); and the SDK's name and
release in each request's User-Agent, outside every proof. What it cannot send it refuses before any request; the bytes go to the
endpoint, the origin every proof names, or to the loopback address `connect` names, and no redirect is followed. A method an operation,
its name in Python's spelling, its inputs the table's Python names; the module refuses to load over a table whose input takes a call's
own keyword."""

import dataclasses
import datetime
import errno
import functools
import http.client
import inspect
import ipaddress
import json
import math
import random as _random
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import weakref
from collections.abc import Mapping
from dataclasses import dataclass, replace

from genesysbrain_client import (
    AnchorRefused, ClientKey, DocumentIngested, DocumentPage, DocumentStopped, DocumentVersion, IngressKey, MemoryAnchorState, PageAttemptsSpent, PageIngested,
    PageUnsendable, RenderingRefused, ReplyKeyDirectory, ReplyRefused, SharedRereads, accept_revocation, compile_anchor, envelope_proof, exchange_proof, generate_reply_key,
    ingest_document, key_proof, new_document_id, new_memory_id, open_rendered, open_reply, origin_problem, rendered, request_proof, rotation_proofs, seal_envelope,
    verify_certificate,
)
from genesysbrain_client.document import CLIENT_MEMORY_ID, DOCUMENT_VERSION, MAX_CONTENT_UNITS, PDF_DOCUMENT_ID, DocumentAnswer, content_units, held_pages, in_page_list, parse_page_list
from genesysbrain_client.envelope import CONVERSATION_FORMS, CONVERSATION_HEADERS, CONVERSATION_OPTIONS
from genesysbrain_anchor import within_depth
from genesysbrain_client.formats import (
    ANSWER_MOST_DEPTH, CLEAR_NAME_BYTES, CLEAR_WIDTH, COPIES_MOST, IDEMPOTENCY_KEY, MINTED_SPACE_ID, at_place, copied_tags, member_order, payload_texts, whole_number,
)
from genesysbrain_client.reply import parse_json

from .errors import ACTIONS, GenesysBrainError, refused_here
from .generated import CLIENT_STEPS, OPERATIONS, READ_SCHEMAS, RELEASE, SCHEMAS
from .payload_forms import payload_issue, payload_place
from .secret import Secret, know_secret
from .validate import fault_in, pattern_finds, resolver_of, validate

# What a refusal of an encrypted reply says, by its code: a code of the client's, after the answer, which the core made.
_REPLY_TITLES = {
    "reply_malformed": "The answer is not an encrypted reply of its profile's form",
    "reply_alg_unsupported": "The encrypted reply is of an algorithm or a profile the client does not open",
    "reply_not_for_request": "The encrypted reply is not for this request",
    "reply_unauthentic": "The encrypted reply does not open under the reply key",
    "reply_not_for_result": "The rendering beside the reply is not of the masked result it came with",
    "reply_signing_key_unknown": "The rendering is signed by no reply-signing key the anchor verifies",
    "reply_signature_invalid": "The rendering's signature does not hold under the masker's reply-signing key",
}

# The longest wait a Retry-After is honoured for: a longer one ends the call, the refusal its caller's.
MAX_RETRY_AFTER_MS = 60_000
# The backoff's bounds: retry n waits from half to the whole of a ceiling of 1 s doubled n - 1 times and
# stopped at 10 s, the jitter placing it, so that no wait is below 0.5 s nor above 10 s.
BACKOFF_FIRST_MS = 500
BACKOFF_LAST_MS = 10_000
# The refusals of a sealed request whose answer's Date corrects the clock, as client_proof_stale's does a request proof's.
_SEALED_CLOCK_CODES = frozenset(("envelope_not_yet_valid", "envelope_expired"))
# Of the codes whose action is retry, those a client takes for a request that wrote nothing (packages/surface/src/actions.ts, NOTHING_WRITTEN).
_NOTHING_WRITTEN = frozenset(("masker_unavailable", "rate_limited", "request_timeout", "space_rekeying"))
# A header value the client sends: visible ASCII, spaces within it alone, none around it, which a transport trims.
_HEADER_VALUE = re.compile("[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?")
# A bearer a header carries: visible ASCII and nothing else, no white space.
_BEARER = re.compile("[\x21-\x7e]+")
# An error's code a transport's failure is named by beside its name: a system's or the platform's, never a message's text.
_ERROR_CODE = re.compile("[A-Z][A-Z0-9_]{0,63}")
# How long the standard library's transport waits on a socket, in seconds: the platform's fetch gives up after five minutes too.
TRANSPORT_TIMEOUT_S = 300

_LOOPBACK_HOSTS = ("127.0.0.1", "[::1]", "localhost")
_LOOPBACK_IPV4 = re.compile("127[.][0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}")
# A URL as connect takes one: its scheme, an authority with no white space, and what may follow, each read below.
_URL = re.compile("(?P<scheme>[A-Za-z][A-Za-z0-9+.-]*)://(?P<authority>[^/?#]*)(?P<path>[^?#]*)(?P<query>[?][^#]*)?(?P<fragment>#.*)?", re.DOTALL)
_PORT = re.compile("[0-9]*")
_RETRY_AFTER = re.compile("[0-9]{1,6}")
_PATH_PARAMETER = re.compile("[{]([A-Za-z]+)[}]")

# What each request names the SDK by (packages/surface/src/userAgent.ts): nothing of the system, the runtime nor the person.
_SELF = f"genesysbrain-python/{RELEASE}"

# The keywords of a call that are the call's own, never an input.
_CALL_OPTIONS = ("credential", "answered")
_UNSET = object()
# The members a document takes, by their Python names: the twin of the TypeScript SDK's DocumentInput.
_DOCUMENT_MEMBERS = (
    "project_id", "space_id", "pages", "source_doc", "whole", "version", "closes", "pages_follow", "max_attempts", "resume", "publish_to_space", "speaker", "source",
)


def _by_place(called):
    """A method or a constructor whose keywords are held to its own before it runs: one it does not take refused by its place among those
    given, as JSON.parse lists them, by its step -- never by Python's TypeError, which writes it back as given."""

    def held_to(function):
        takes = frozenset(name for name, parameter in inspect.signature(function).parameters.items() if parameter.kind in (parameter.POSITIONAL_OR_KEYWORD, parameter.KEYWORD_ONLY))

        @functools.wraps(function)
        def held(*args, **given):
            # Keywords it takes alone, or none -- the client's own clock, a page a document's run numbers --, cost one look at a set.
            if given and not given.keys() <= takes:
                stray = next(place for place, name in enumerate(member_order(given)) if name not in takes)
                raise refused_here(
                    "invalid_request", "fix_request", "A keyword it does not take", f"{called}'s keyword {at_place(stray)}, is none it takes", next_step=CLIENT_STEPS["keyword_unknown"],
                )
            return function(*args, **given)

        return held

    return held_to

_SCHEMA_ROOT = {"components": {"schemas": SCHEMAS}}
_RESOLVE = resolver_of(_SCHEMA_ROOT)
# The same components as an answer and a refusal are read by, opened: never a request's, whose typing error is said.
_RESOLVE_READ = resolver_of({"components": {"schemas": READ_SCHEMAS}})
# The members of a problem the declaration names: what a refusal keeps of the problem the core sent, each as it came. Another is taken and
# left out: a peer that named one as the client's own -- a stop, a recovery to run -- would have its word read as the client's.
_PROBLEM_MEMBERS = frozenset(SCHEMAS["Problem"]["properties"])


def _off_form(detail):
    """A value the client is made with, or one a caller makes for it, of another form than its help says: refused by what it is and its
    form, never the value, as the TypeScript SDK refuses one."""
    return refused_here("invalid_request", "fix_request", "A client made of a value of another form", detail, next_step=CLIENT_STEPS["option_off_form"])


def _off_callable(value):
    """Whether a value given -- None taken as none -- is no callable: the form of each the client calls, its clock, its wait, its randomness,
    its transport, a call's listener and a walk's page, as the TypeScript SDK holds each a function."""
    return value is not None and not callable(value)


def _is_store(store):
    """A store as the client calls one, whatever its class: its load and its save callables."""
    return callable(getattr(store, "load", None)) and callable(getattr(store, "save", None))


def _kept_document(document):
    """A document of texts, the twin of the TypeScript SDK's keptDocument: a list of certificates, and a list of revocations or none."""

    def texts(listed):
        return isinstance(listed, list) and all(isinstance(entry, str) for entry in listed)

    return isinstance(document, dict) and texts(document.get("certificates")) and ("rootRevocations" not in document or texts(document["rootRevocations"]))


def _is_rereads(rereads):
    """Rereads as the client reads them, whatever their class (an install of the anchor's own, or another's): the lock it holds them under, a
    context manager by its type; the reread running, None or a future; when the last began, None or a number; what it read, None or a
    document of texts (_kept_document)."""
    lock, reading, read_at, document = (getattr(rereads, name, _UNSET) for name in ("lock", "reading", "read_at", "document"))
    return (callable(getattr(type(lock), "__enter__", None)) and callable(getattr(type(lock), "__exit__", None))
            and (reading is None or callable(getattr(reading, "result", None)))
            and (read_at is None or (isinstance(read_at, (int, float)) and not isinstance(read_at, bool)))
            and (document is None or _kept_document(document)))


def python_name(name):
    """A name in Python's spelling, as the table's generator writes one: getJob is get_job, idempotencyKey idempotency_key."""
    return re.sub("[A-Z]", lambda letter: "_" + letter.group(0).lower(), name)


def connect_problem(connect):
    """Why `connect` is no loopback URL the client may send its bytes to, or None: http or https, 127.0.0.1, another address of
    127/8, [::1] or localhost, an optional port, and nothing else. The rule of connectProblem in the TypeScript SDK, read on the URL
    as written: a form the WHATWG parser would normalize first -- an address cut short, white space, a backslash -- is refused here."""
    if not isinstance(connect, str):
        return "connect is a URL"
    match = _URL.fullmatch(connect)
    if match is None or re.search("[\\s\\\\]", connect) is not None:
        return "connect is a URL"
    if match.group("scheme").lower() not in ("http", "https"):
        return "connect is http or https"
    authority = match.group("authority")
    if "@" in authority:
        return "connect is an origin alone"
    if authority.startswith("["):
        end = authority.find("]")
        if end < 0:
            return "connect is a URL"
        try:
            host = "[" + ipaddress.IPv6Address(authority[1:end]).compressed + "]"
        except ValueError:
            return "connect is a URL"
        rest = authority[end + 1:]
    else:
        host = authority.partition(":")[0]
        rest = authority[len(host):]
        host = host.lower()
    if rest != "" and (not rest.startswith(":") or _PORT.fullmatch(rest[1:]) is None or (rest[1:] != "" and int(rest[1:]) > 65535)):
        return "connect is a URL"
    if host not in _LOOPBACK_HOSTS and _LOOPBACK_IPV4.fullmatch(host) is None:
        return "connect names a loopback address alone"
    if match.group("query") is not None or match.group("fragment") is not None or match.group("path") not in ("", "/"):
        return "connect is an origin alone"
    return None


@dataclass(frozen=True)
class Credential:
    """A credential the client calls with: a bound session's bearer or an API key's, and the client's key it is bound to. `kind` is
    session or apiKey; `use`, a session's when the caller knows it (the exchange's answer says it), data or admin: an operation of
    the other use is refused here. The bearer is held as a Secret, so that a credential printed prints none."""

    kind: str
    bearer: Secret
    client_key: ClientKey
    use: str = None

    def __post_init__(self):
        if self.kind not in ("session", "apiKey"):
            raise _off_form("a credential is a session's or an API key's")
        if isinstance(self.bearer, str):
            object.__setattr__(self, "bearer", Secret(self.bearer))
        if not isinstance(self.bearer, Secret):
            raise _off_form("a credential's bearer is a string or a Secret")
        if not isinstance(self.client_key, ClientKey):
            raise _off_form("a credential's client key is the ClientKey it is bound to (load_client_key, load_client_key_pkcs8)")
        if self.use not in (None, "data", "admin"):
            raise _off_form("a session's use is data or admin")


@dataclass(frozen=True)
class TransportRequest:
    """A request as the transport sends it: its method, its URL whole, its headers by their lowercase names, its body's bytes or None."""

    method: str
    url: str
    headers: dict
    body: bytes = None


@dataclass(frozen=True)
class TransportAnswer:
    """An answer as the transport hands it back: its status, its headers by their names in any case, its body's bytes."""

    status: int
    headers: dict
    body: bytes


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect handed back as the answer it is: a client follows no redirect with a proof."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class MalformedHead(http.client.HTTPException):
    """An answer's head the platform's fetch refuses, which the call ends on as transport_failed, as the TypeScript SDK's does: a line
    folded or ended by a bare LF, a field's name of no token or white space before its colon, a value holding a control but the tab, an
    interim 100 or a switch of protocols the client did not ask for."""


# A head's field line as the platform's fetch reads one (llhttp, strict): its name a token, its colon, a value of tabs, spaces, visible
# ASCII and bytes past it, ended by CR LF.
_FIELD_LINE = re.compile(rb"[!#$%&'*+.^_`|~0-9A-Za-z-]+:[\t\x20-\x7e\x80-\xff]*\r\n")
# The status line of an interim head the platform's fetch reads past: 102 to 199, an unasked 100 and a switch of protocols refused.
_INTERIM_STATUS = re.compile(rb"HTTP/1\.1 1(?:0[2-9]|[1-9][0-9])\b")


class _HeadLines:
    """The connection's file while an answer's head is read from it: each line read kept, any other read the file's."""

    def __init__(self, file):
        self.file = file
        self.lines = []

    def readline(self, limit=-1):
        line = self.file.readline(limit)
        self.lines.append(line)
        return line

    def __getattr__(self, name):
        return getattr(self.file, name)


def _strict_head(lines):
    """Whether an answer's heads are each a status line, field lines of their form and a blank line, each ended by CR LF, as fetch reads
    them: an interim head of 102 to 199 before the answer's, and none else, a 100 the client did not ask for among them refused."""
    ends = [at for at, line in enumerate(lines) if line in (b"\r\n", b"\n")]
    heads = [lines[start:end + 1] for start, end in zip([0, *[end + 1 for end in ends[:-1]]], ends)]
    return bool(ends) and ends[-1] == len(lines) - 1 and all(_INTERIM_STATUS.match(head[0]) is not None for head in heads[:-1]) and all(
        head[0].endswith(b"\r\n") and head[-1] == b"\r\n" and all(_FIELD_LINE.fullmatch(line) is not None for line in head[1:-1]) for head in heads)


class _StrictResponse(http.client.HTTPResponse):
    """An answer whose head is read as the platform's fetch reads one, or refused, MalformedHead: http.client reads a fold into its
    value, a bare LF as a line's end, and the fields past a space before a colon as the body."""

    def begin(self):
        file, self.fp = self.fp, _HeadLines(self.fp)
        try:
            super().begin()
        finally:
            lines, self.fp = self.fp.lines, file
        if not _strict_head(lines):
            raise MalformedHead("an answer's head of no form the platform's fetch reads")

    def _read_status(self):
        """A head's status, an interim one of 102 to 199 handed to http.client as a 100's, whose fields it reads and drops, so that the
        answer is the head after it, as fetch reads past one; a switch of protocols no request asked for refused, as fetch refuses one."""
        version, status, reason = super()._read_status()
        if status == http.client.SWITCHING_PROTOCOLS:
            raise MalformedHead("a switch of protocols the client did not ask for")
        return (version, http.client.CONTINUE, reason) if 102 <= status <= 199 else (version, status, reason)


class _StrictHTTP(http.client.HTTPConnection):
    response_class = _StrictResponse


class _StrictHTTPS(http.client.HTTPSConnection):
    response_class = _StrictResponse


class _StrictHTTPHandler(urllib.request.HTTPHandler):
    def do_open(self, http_class, req, **http_conn_args):
        return super().do_open(_StrictHTTP, req, **http_conn_args)


class _StrictHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        """Given no TLS context, so that each connection makes its own of the trust the machine holds then: the handler's, from Python 3.12
        on, is made with it, as this module is imported, and sees no certificate the program or the system gives later."""
        return self.do_open(_StrictHTTPS, req)


# No proxy of the environment's: a bearer goes to the endpoint, or to the loopback connect names, and nowhere else. Each answer's head
# read strictly, http or https.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect(), _StrictHTTPHandler(), _StrictHTTPSHandler())


def _fields(headers):
    """An answer's header lines by their names, each name's lines joined by ", " as fetch's Headers joins them, never its last alone."""
    fields = {}
    for name, value in headers.items():
        key = name.lower()
        fields[key] = f"{fields[key]}, {value}" if key in fields else value
    return fields


def urllib_transport(request):
    """The standard library's transport: urllib, no proxy, no redirect followed, any status an answer, its head read as fetch reads one."""
    sent = urllib.request.Request(request.url, data=request.body, headers=dict(request.headers), method=request.method)
    try:
        with _OPENER.open(sent, timeout=TRANSPORT_TIMEOUT_S) as answer:
            return TransportAnswer(answer.status, _fields(answer.headers), answer.read())
    except urllib.error.HTTPError as error:
        with error:
            return TransportAnswer(error.code, _fields(error.headers), error.read())


def _json_text(value):
    """A value's JSON as JavaScript's JSON.stringify writes it: no white space, its members in their order, a character out of ASCII
    as it is, a lone surrogate escaped."""
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return re.sub("[\ud800-\udfff]", lambda surrogate: f"\\u{ord(surrogate.group(0)):04x}", text)


class _NestedPastBound(ValueError):
    """A JSON text of the core's nested past ANSWER_MOST_DEPTH, read as one that does not parse."""


# The title of an answer nested past what a client reads.
_NESTED_TITLE = "The core's answer is nested deeper than a client reads"


def _answer_json(text):
    """A JSON text of the core's as a client reads one (genesysbrain_client/reply.py, parse_json): at most ANSWER_MOST_DEPTH lists and
    objects deep, its own the first, as the TypeScript SDK reads the same text, held to it before it is parsed (within_depth)."""
    if not within_depth(text, ANSWER_MOST_DEPTH):
        raise _NestedPastBound()
    return parse_json(text)


def _string_of(value):
    """A value of a query or a header as JavaScript's String writes it: true, not True; 5, not 5.0."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if value is None:
        return "null"
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    if isinstance(value, list):
        return ",".join("" if item is None else _string_of(item) for item in value)
    if isinstance(value, dict):
        return "[object Object]"
    return str(value)


def _uri_component(text):
    """encodeURIComponent: every character but the letters, the digits and - _ . ! ~ * ' ( ) percent-encoded in UTF-8."""
    return urllib.parse.quote(text, safe="!~*'()")


def _reveal(secret):
    return secret.reveal() if isinstance(secret, Secret) else secret


class _ClockCorrected(Exception):
    """What a document's send raises once an answer corrected the clock: the page sent again from that stop, a send none of its attempts."""


def _transport_failed(error, exhausted, document=None):
    """A request that did not reach the core, or whose answer did not come back: named by the error's name and its code alone -- a
    message may quote the request it failed on, a header's value and the bearer among it."""

    def code_of(value):
        number = getattr(value, "errno", None)
        if isinstance(number, int) and number in errno.errorcode:
            return errno.errorcode[number]
        code = getattr(value, "code", None)
        return code if isinstance(code, str) and _ERROR_CODE.fullmatch(code) is not None else None

    code = code_of(error) or code_of(getattr(error, "reason", None)) or code_of(error.__cause__ if isinstance(error, BaseException) else None)
    name = type(error).__name__
    return GenesysBrainError(
        "transport_failed", "retry", True, "The request did not reach the core, or its answer did not come back", None,
        detail=name if code is None else f"{name} {code}", exhausted=exhausted, document=document,
    )


# The actions whose step has a call asked again, or made as another.
_ASKED_ANEW = ("retry", "use_new_idempotency_key", "use_new_memory_id", "ask_rows")


def _sent_under(operation, values):
    """What a call's write is sent under, by the operation's keywords: its key, and what the call mints or adds; None for one that takes no key."""
    if values.get("idempotencyKey") is None:
        return None
    return {
        entry["python"]: values[entry["name"]] for entry in operation["inputs"]
        if entry["name"] == "idempotencyKey" or (entry["in"] in ("payload", "envelope") and (entry["minted"] or entry["name"] == "zone"))
    }


def _left_open(refusal):
    """Whether the core's last answer leaves its own write perhaps made: its deadline, what it needs down, a failure inside it, each of whose
    steps has it asked again under the same key. A refusal that has the caller do anything else, whatever its status, was made before the
    write."""
    return refusal.status is not None and (refusal.retryable or refusal.status == 500) and refusal.code not in _NOTHING_WRITTEN


def _said_instead(step, instead):
    """A refusal's step with what it says of a write (CLIENT_STEPS, perhaps_written), at a sentence's start or inside one, said as `instead`;
    None where it says none of it. The twin of the TypeScript SDK's saidInstead."""
    step, said = step or "", CLIENT_STEPS["perhaps_written"]
    at = step.find(said[1:]) - 1
    return None if at < 0 else step[:at] + (instead if step[at] == said[0] else instead[0].lower() + instead[1:])


# What no try tells of: a write none was sent of, or its dry run, which makes none whatever became of its answer.
_UNSENT = {"open": False, "own": False}


def _of_its_write(refusal, tries, write):
    """The refusal of a write, saying what became of it. Of one that may have been made, with what it was sent under, `write`: where a try was
    left open, or the client refused the answer, it says so once, and how the write is made again -- with what the refusal holds, or, of a
    write with no key, by looking first (CLIENT_STEPS, written_under, perhaps_written) --, after its own step, or in the place of one that
    has the write asked again or made as another, which is true of the try it answers, and whoever followed it would write twice where the
    core had taken a try before. Of one that no try sent, or whose every try the core refused before it wrote, that it was not made. The
    twin of the TypeScript SDK's ofItsWrite."""
    if not tries["open"] and not tries["own"]:
        next_step, write = _said_instead(refusal.next_step, CLIENT_STEPS["not_written"]), None
        if next_step is None:
            return refusal
    else:
        said = CLIENT_STEPS["perhaps_written"] if write is None else CLIENT_STEPS["written_under"]
        # A refusal of the client's own of an answer says it already.
        next_step = _said_instead(refusal.next_step, said)
        if next_step is None and not tries["open"] and not _left_open(refusal):
            return refusal
        if next_step is None:
            next_step = refusal.next_step if not tries["open"] else said if not refusal.next_step or refusal.action in _ASKED_ANEW else f"{refusal.next_step} {said}"
        if write is None and next_step == refusal.next_step:
            return refusal
    return GenesysBrainError(
        refusal.code, refusal.action, refusal.retryable, refusal.title, refusal.status, detail=refusal.detail, request_id=refusal.request_id, problem=refusal.problem,
        exhausted=refusal.exhausted, document=refusal.document, next_step=next_step, write=write,
    )


def _header_value(operation, entry, value):
    """A header's value as the client sends it, or its refusal before any request: visible ASCII with no white space around it, and its
    declared grammar -- the operation's key refused by its name, malformed_idempotency_key, as the core refuses it --; on a sealed
    operation a quoted key in its bare spelling, the envelope's idk. The value is never named in the refusal, its input alone; a subclass
    of str is held and sent as the characters it holds, whatever its str() would print."""
    if isinstance(value, str):
        value = str.__str__(value)
    pattern = entry["schema"].get("pattern") if isinstance(entry["schema"], dict) else None
    if entry["name"] == "idempotencyKey" and not (isinstance(value, str) and isinstance(pattern, str) and pattern_finds(pattern, value)):
        raise refused_here(
            "malformed_idempotency_key", "fix_request", "The Idempotency-Key is malformed", f"{operation['operationId']}'s {entry['python']} is a lowercase UUIDv4",
        )
    if not isinstance(value, str) or _HEADER_VALUE.fullmatch(value) is None:
        raise refused_here(
            "invalid_request", "fix_request", "A header value the client cannot send",
            f"{operation['operationId']}'s {entry['python']} is visible ASCII, with no control character and no white space around it", next_step=CLIENT_STEPS["header_off_form"],
        )
    if isinstance(pattern, str) and not pattern_finds(pattern, value):
        raise refused_here(
            "invalid_request", "fix_request", "A header value outside its declared grammar", f"{operation['operationId']}'s {entry['python']}", next_step=CLIENT_STEPS["header_off_form"],
        )
    if operation["body"] != "sealed" or entry["name"] != "idempotencyKey":
        return value
    return value[1:-1] if len(value) >= 2 and value.startswith('"') and value.endswith('"') else value


def _stop_of(source_doc, stop, error):
    """Where a document stopped, as the TypeScript SDK's DocumentStop names it: the flow's stop, the pages admitted before it in every
    run of the document."""
    earlier = [] if stop is None else list(stop["ingested"])
    return {
        "sourceDoc": source_doc, "version": None if error.version is None else {"id": error.version.id, "pages": error.version.pages}, "closes": error.closes,
        "page": error.page, "memoryId": error.memory_id, "idempotencyKey": error.idempotency_key, "attempts": error.attempts,
        "ingested": earlier + [
            {"number": p.number, "memoryId": p.memory_id, "idempotencyKey": p.idempotency_key, "jobId": p.job_id, "repeated": p.repeated, "attempts": p.attempts,
             **({} if p.document_id is None else {"documentId": p.document_id, "version": p.version})}
            for p in error.ingested
        ],
        "speaker": error.speaker, "source": error.source,
    }


def _whole_members(held, names):
    """A stop's numbers as the ints they are, 2.0 as 2, as the TypeScript SDK reads the same JSON; any other value as it was given."""
    for name in names:
        number = whole_number(held.get(name))
        if number is not None:
            held[name] = number
    return held


_STOP_MEMBERS = frozenset(("sourceDoc", "version", "closes", "page", "memoryId", "idempotencyKey", "attempts", "ingested", "speaker", "source"))
_ADMITTED_MEMBERS = frozenset(("number", "memoryId", "idempotencyKey", "jobId", "repeated", "attempts", "documentId", "version"))


def _held_stop(stop):
    """A stop given back as _stop_of gives it, each member read once, its version's and its admitted pages' too; None for none. A stop of
    no mapping, or a member outside its own or an admitted page's -- an end user among them --, is a ValueError, never dropped."""
    if stop is None:
        return None
    if not isinstance(stop, Mapping):
        raise ValueError("a stop of ingest_document is a mapping, as the SDK gives it")
    held = {name: stop[name] for name in stop}
    _whole_members(held, ("page", "attempts"))
    # A member it does not take named by its place among the stop's, as JSON.parse lists them, never as written.
    stray = next((place for place, name in enumerate(member_order(held)) if name not in _STOP_MEMBERS), None)
    if stray is not None:
        raise ValueError(f"ingestDocument's stop: its member {at_place(stray)}, is none a stop takes")
    if isinstance(held.get("version"), Mapping):
        held["version"] = {name: held["version"][name] for name in held["version"]}
    if isinstance(held.get("ingested"), (list, tuple)):
        admitted = [_whole_members({name: page[name] for name in page}, ("number", "attempts", "version")) if isinstance(page, Mapping) else page for page in tuple(held["ingested"])]
        stray = next(((at, place) for at, page in enumerate(admitted) if isinstance(page, dict) for place, name in enumerate(member_order(page)) if name not in _ADMITTED_MEMBERS),
                     None)
        if stray is not None:
            raise ValueError(f"ingestDocument's stop, its page admitted {at_place(stray[0])}: its member {at_place(stray[1])}, is none such a page takes")
        held["ingested"] = admitted
    return held


def _remaining_pages(pages, stop):
    """The pages of a document from where a stop left it: each numbered as the flow numbers it, the stopped page given its memory id and
    its key, the pages before it left out, the pages after it as they were given."""
    out = []
    for page in _numbered(pages):
        if not isinstance(page.number, int) or page.number < stop["page"]:
            continue
        out.append(dataclasses.replace(page, memory_id=stop["memoryId"], idempotency_key=stop["idempotencyKey"]) if page.number == stop["page"] else page)
    if not out or out[0].number != stop["page"]:
        raise refused_here("invalid_request", "fix_request", "A resumption of another document", "the pages given hold no page the stop names", next_step=CLIENT_STEPS["stop_off"])
    return out


def _numbered(pages):
    """A document's pages, each numbered as the flow numbers it: its number given, or the one after the page before."""
    out = []
    previous = 0
    for entry in pages:
        page = DocumentPage(entry) if isinstance(entry, str) else entry
        previous = previous + 1 if page.number is None else page.number
        out.append(dataclasses.replace(page, number=previous))
    return out


# A job's id, as the declaration's answers name one.
_JOB_ID = re.compile(SCHEMAS["Job"]["properties"]["jobId"]["pattern"])
# The form of a request's id, req_ and 24 lowercase hex: an HTTP request's, which the core and the edge name in every answer's GB-Request-Id,
# and a person's request's, whose form the declaration writes (PersonRequest requestId).
_REQUEST_ID = SCHEMAS["PersonRequest"]["properties"]["requestId"]["pattern"]


def _request_id_of(headers):
    """An answer's GB-Request-Id, `headers` by their lowercase names, where it is of that form, read as the TypeScript SDK reads it; None for
    none or any other, a peer's text never carried."""
    found = headers.get("gb-request-id")
    return found if isinstance(found, str) and pattern_finds(_REQUEST_ID, found) else None


def _off_schema(errors):
    """An answer off its declared schema said by its errors' count, never their words, which quote the names and values a peer wrote."""
    return f"off its declared schema, {len(errors)} {'error' if len(errors) == 1 else 'errors'}"


def _shared_job(admitted, named):
    """Two pages admitted under one job, or None, each by its place among `admitted`, which `named` names: a page's write is its own job,
    a page sent again answered with its own first one. The twin of the TypeScript SDK's sharedJob; `admitted` are their job ids."""
    holders = {}
    for at, job_id in enumerate(admitted):
        holder = holders.get(job_id)
        if holder is not None:
            return f"{named} at places {holder} and {at}, from 0, hold one job"
        holders[job_id] = at
    return None


def _malformed_page_key(pages, stop):
    """Why a key that a document's pages or the stop given back to resume them name is of another form than a lowercase UUIDv4, bare, or
    None: the first such key, by where it is -- a page's place, the stop, a place among the pages it admitted --, never a value given.
    The twin of the TypeScript SDK's malformedPageKey."""
    named = [(f"the page {at_place(at)}", page.idempotency_key if isinstance(page, DocumentPage) else None)
             for at, page in enumerate(pages if isinstance(pages, (list, tuple)) else ())]
    if isinstance(stop, Mapping):
        named.append(("the stop", stop.get("idempotencyKey")))
        ingested = stop.get("ingested")
        for at, admitted in enumerate(ingested if isinstance(ingested, list) else ()):
            named.append((f"the stop's page admitted {at_place(at)}", admitted.get("idempotencyKey") if isinstance(admitted, Mapping) else None))
    for where, key in named:
        if key is not None and not (isinstance(key, str) and IDEMPOTENCY_KEY.fullmatch(key) is not None):
            return f"{where}: its key is a lowercase UUIDv4, bare"
    return None


def _unwhole_number(pages, stop):
    """Why a number a stop or its pages name is no whole number, by where it stands -- the stop's page, a page it admitted, a page given its
    number --, or None: each held whole before any is compared, a comparison of a text with a number a TypeError. The twin of the
    TypeScript SDK's unwholeNumber."""
    if stop is not None:
        if whole_number(stop.get("page")) is None:
            return "the stop's page is no whole number"
        ingested = stop.get("ingested") if isinstance(stop.get("ingested"), list) else []
        admitted = next((at for at, page in enumerate(ingested) if not (isinstance(page, dict) and whole_number(page.get("number")) is not None)), None)
        if admitted is not None:
            return f"the stop's page admitted {at_place(admitted)}: its number is no whole number"
    at = next((at for at, page in enumerate(pages) if isinstance(page, DocumentPage) and page.number is not None and whole_number(page.number) is None), None)
    return None if at is None else f"the page {at_place(at)}: its number is no whole number"


def resumption_problem(pages, stop):
    """Why a document's pages and the stop given back to resume them do not hold together, or None, a page by where it is, never by a
    value given: the rule a stop is held to before any page of its resumption is sent -- the pages it names admitted, its page, the ids
    they hold, its version and the one it closes. Followed, such a stop would skip a page no run sent and call the document whole, send a
    page under another's id, or resume as a version leaving out the pages admitted. The twin of the TypeScript SDK's resumptionProblem,
    held to it by the common vectors (documents)."""
    unwhole = _unwhole_number(pages, stop)
    if unwhole is not None:
        return unwhole
    given = _numbered(pages)
    holders = {"memoryId": {}, "idempotencyKey": {}}

    def claimed(where, number, ids, required):
        for name, form, what in (("memoryId", CLIENT_MEMORY_ID, "memory id"), ("idempotencyKey", IDEMPOTENCY_KEY, "key")):
            value = ids.get(name)
            if value is None and not required:
                continue
            if not isinstance(value, str) or form.fullmatch(value) is None:
                return f"{where}: its {what} is not of its form"
            holder = holders[name].get(value)
            if holder is not None and holder[0] != number:
                return f"one {what} held by two pages: {holder[1]}, and {where}"
            holders[name][value] = (number, where)
        return None

    def named(at, ids):
        page = given[at]
        if (page.memory_id is not None and page.memory_id != ids.get("memoryId")) or (page.idempotency_key is not None and page.idempotency_key != ids.get("idempotencyKey")):
            return f"the page {at_place(at)}, was given a memory id or a key the stop does not name for it"
        return None

    if stop is not None:
        source_doc = stop.get("sourceDoc")
        if not isinstance(source_doc, str) or PDF_DOCUMENT_ID.fullmatch(source_doc) is None:
            return "the stop names no document id"
        # A stop with no version member is resumed as no new version: a store that drops a null member would make it one of the pages
        # left, and the core would retire the pages before them.
        if "version" not in stop or "closes" not in stop:
            return "the stop names no version and no version it closes: each is null, or its own"
        version, closes = stop["version"], stop["closes"]
        if version is not None:
            held = version if isinstance(version, dict) else {}
            runs = parse_page_list(held.get("pages")) if isinstance(held.get("id"), str) and DOCUMENT_VERSION.fullmatch(held["id"]) is not None else None
            if runs is None:
                return "the stop's version is no version: its id 32 lowercase hex, its pages a list of runs"
            outside = next((at for at, page in enumerate(given) if not in_page_list(runs, page.number)), None)
            if outside is not None:
                return f"the page {at_place(outside)}, is not among the pages of the stop's version: the core would retire it"
            if closes is not None:
                return "the stop closes a version and is one: closes is for pages sent alone"
        elif closes is not None and (not isinstance(closes, str) or DOCUMENT_VERSION.fullmatch(closes) is None):
            return "the stop closes no version of its grammar: 32 lowercase hex"
        at = next((at for at, page in enumerate(given) if page.number == stop.get("page")), None)
        if at is None:
            return "the pages given hold no page the stop names"
        before = [at for at, page in enumerate(given) if isinstance(page.number, int) and page.number < stop["page"]]
        ingested = stop.get("ingested") if isinstance(stop.get("ingested"), list) else []
        numbers = [admitted.get("number") if isinstance(admitted, dict) else None for admitted in ingested]
        if numbers != [given[place].number for place in before]:
            return "the pages the stop names admitted are not the pages given before its page"
        for i, (place, admitted) in enumerate(zip(before, ingested)):
            where = f"the stop's page admitted {at_place(i)}"
            if not isinstance(admitted.get("jobId"), str) or _JOB_ID.fullmatch(admitted["jobId"]) is None:
                return f"{where}: its job is no job's id"
            problem = named(place, admitted) or claimed(where, given[place].number, admitted, True)
            if problem is not None:
                return problem
        problem = _shared_job([admitted["jobId"] for admitted in ingested], "the stop's pages admitted") or named(at, stop) or claimed("the stop", stop["page"], stop, True)
        if problem is not None:
            return problem
    for at, page in enumerate(given):
        if stop is not None and isinstance(page.number, int) and page.number <= stop["page"]:
            continue
        problem = claimed(f"the page {at_place(at)}", page.number, {"memoryId": page.memory_id, "idempotencyKey": page.idempotency_key}, False)
        if problem is not None:
            return problem
    return None


def whole_problem(pages, admitted):
    """Why the pages a run admitted are not the document whole, or None, a page by its place: every page given admitted once, in its order,
    under the memory id it was given if it was given one, and each under a job of its own. ITS LIMIT: the pages a stop names admitted are the
    stop's word, a caller's. The twin of the TypeScript SDK's wholeProblem."""
    given = _numbered(pages)
    if len(admitted) != len(given):
        return f"{len(admitted)} pages admitted of the {len(given)} given"
    for at, (page, done) in enumerate(zip(given, admitted)):
        if done.number != page.number:
            return f"the page {at_place(at)}, admitted under another number"
        if page.memory_id is not None and done.memory_id != page.memory_id:
            return f"the page {at_place(at)}, admitted under a memory id it was not given"
    return _shared_job([done.job_id for done in admitted], "the pages admitted")


def _missing_credential():
    return refused_here("credential_missing", "reauthenticate", "No credential to call with", "the operation takes a session or an API key, and the client holds none")


def _retry_after_ms(value):
    """A Retry-After in whole seconds, as the core sends it, in milliseconds; None for none or another form."""
    if not isinstance(value, str) or _RETRY_AFTER.fullmatch(value) is None:
        return None
    return int(value) * 1000


_HTTP_DATE = re.compile(r"(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), ([0-9]{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ([0-9]{4}) ([0-9]{2}):([0-9]{2}):([0-9]{2}) GMT")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _date_ms(value):
    """A Date's instant in epoch milliseconds, read in RFC 9110's IMF-fixdate alone, a year from 1970 and a day of its month, or None:
    never as a form with no zone reads in one, as the TypeScript SDK's httpDateMs reads it."""
    found = _HTTP_DATE.fullmatch(value) if isinstance(value, str) else None
    if found is None or int(found.group(3)) < 1970:
        return None
    day, month, year, hour, minute, second = found.groups()
    try:
        when = datetime.datetime(int(year), _MONTHS.index(month) + 1, int(day), int(hour), int(minute), int(second), tzinfo=datetime.timezone.utc)
    except ValueError:
        return None
    return int(when.timestamp()) * 1000


def fields_refused(operation, fields):
    """A query's fields refused as the core refuses them before any statement, or None: each name one of the closed list its operation
    publishes (x-gb-fields), unknown_field, none empty, malformed_parameter -- a job's, as the TypeScript SDK holds them (fieldsRefused)."""
    if operation["fields"] is None or not any(entry["name"] == "fields" and entry["in"] == "query" for entry in operation["inputs"]):
        return None
    names = _string_of(fields).split(",")
    code = "malformed_parameter" if "" in names else "unknown_field" if any(name not in operation["fields"]["names"] for name in names) else None
    if code is None:
        return None
    return GenesysBrainError(
        "invalid_request", "fix_request", False, "A field off its closed list", None, detail=f"{operation['operationId']}'s fields: {', '.join(operation['fields']['names'])}",
        problem={"issues": [{"in": "query", "name": "fields", "code": code}]},
    )


# What a call names no operation the core serves by: its place, the call's first argument, never what was written there.
_NO_OPERATION = "the call's first argument names no operation the core serves"


def _inputs_of(operation, given):
    """The inputs the caller gave, by the table's Python names, held to the operation's: every one it requires, none it does not
    take, a path's held to its pattern, a key held a ClientKey. Returned by the declared names."""
    by_python = {entry["python"]: entry for entry in operation["inputs"]}
    # An input it does not take named by its place among those given, as JSON.parse lists them, never as written: a value pasted as a name
    # among them.
    for place, name in enumerate(member_order(given)):
        if name not in by_python:
            raise refused_here(
                "invalid_request", "fix_request", "An input the operation does not take", f"the input {at_place(place)}, is none {operation['operationId']} takes",
                next_step=CLIENT_STEPS["input_unknown"],
            )
    values = {}
    for entry in operation["inputs"]:
        if entry["in"] == "reply":
            # The client mints it for the call: one the caller gives would be a key whose private half the call does not hold.
            if entry["python"] in given:
                raise refused_here(
                    "invalid_request", "fix_request", "An input the client mints for the call", f"{operation['operationId']}'s {entry['python']} is minted for each call, never given",
                    next_step=CLIENT_STEPS["input_minted"],
                )
            continue
        if entry["python"] not in given:
            if entry["required"]:
                raise refused_here(
                    "invalid_request", "fix_request", "An input the operation requires is missing", f"{operation['operationId']} requires {entry['python']}", next_step=CLIENT_STEPS["input_missing"],
                )
            continue
        value = given[entry["python"]]
        if entry["in"] == "header":
            value = _header_value(operation, entry, value)
        if entry["in"] == "path":
            value = _check_path_value(operation, entry, value)
        if entry["in"] == "key" and not isinstance(value, ClientKey):
            raise refused_here(
                "invalid_request", "fix_request", "A key the client holds is required", f"{operation['operationId']}'s {entry['python']} is a ClientKey, never a JWK alone",
                next_step=CLIENT_STEPS["key_not_held"],
            )
        values[entry["name"]] = value
    if "fields" in values:
        refused = fields_refused(operation, values["fields"])
        if refused is not None:
            raise refused
    # A document's page beside an end user, refused here before any request as the core refuses it before any statement, and as a
    # document refuses an end user: a document is its app's.
    if "documentPage" in values and "endUser" in values:
        raise refused_here(
            "invalid_request", "fix_request", "A document's page names no end user", f"{operation['operationId']} takes document_page or end_user, never both",
            next_step=CLIENT_STEPS["page_beside_end_user"],
        )
    # A sealed read's envelope binds the first Space its payload names: one that names none is refused here, before any key is used. An
    # ingest's, a turn's and a history's is their path's.
    spaces = values.get("spaces")
    if operation["body"] == "sealed" and operation.get("envelopeOp") not in ("ingest", "chat", "history") and not (isinstance(spaces, (list, tuple)) and len(spaces) > 0):
        issue = payload_issue(operation["envelopeOp"], {"path": "/spaces", "code": "payload_invalid"})
        raise refused_here(
            "invalid_request", "fix_request", "A sealed read names its Spaces", f"{operation['operationId']}'s spaces: {issue['message']}", next_step=CLIENT_STEPS["spaces_missing"],
            problem={"issues": [issue]},
        )
    # Held to their published schema before they are sealed: an ingest's writing, publication, replacement and type; a search's Spaces, its
    # size, its fields, a closed list, and what it narrows to; an opened tool's call, every member of its payload; every member of the
    # envelope's own. Each as it is sealed: a tuple of Spaces, which the line above admits, the list it holds. Any other member is the
    # masker's to hold, its JSON aside.
    if operation["body"] == "sealed":
        held = _SEALED_MEMBERS_HELD.get(operation.get("envelopeOp") or "")
        for entry in operation["inputs"]:
            if entry["in"] in ("payload", "envelope") and entry["name"] in values:
                hold = _held_to_schema if entry["in"] == "envelope" or held is None or entry["name"] in held else _as_json
                values[entry["name"]] = hold(operation, entry, values[entry["name"]])
    # A JSON body that names a Space, every member given held to its published schema as it is sent: a Space's id of another form than
    # the server mints reaches no transport, as no sealed read's does. Any other body is the core's to hold, its JSON aside.
    if operation["body"] == "json":
        hold = _held_to_schema if _names_space(operation) else _as_json
        for entry in operation["inputs"]:
            if entry["in"] == "body" and entry["name"] in values:
                values[entry["name"]] = hold(operation, entry, values[entry["name"]])
    return values


# The form of a Space's id as the server mints it, as a schema publishes it.
_SPACE_FORM = f"^{MINTED_SPACE_ID.pattern}$"
# Whether an operation's JSON body names a Space, read once an operation, by its id.
_NAMING_SPACES = {}


def _holds_space_form(schema, followed):
    """Whether `schema`, each `$ref` in it followed once, holds the Space's form as a pattern."""
    if isinstance(schema, list):
        return any(_holds_space_form(item, followed) for item in schema)
    if not isinstance(schema, dict):
        return False
    if isinstance(schema.get("$ref"), str):
        if schema["$ref"] in followed:
            return False
        followed.add(schema["$ref"])
        return _holds_space_form(_RESOLVE(schema["$ref"]), followed)
    return schema.get("pattern") == _SPACE_FORM or any(_holds_space_form(member, followed) for member in schema.values())


def _names_space(operation):
    """Whether an operation's JSON body names a Space: a member of the body whose schema holds the Space's form."""
    known = _NAMING_SPACES.get(operation["operationId"])
    if known is None:
        known = any(entry["in"] == "body" and _holds_space_form(entry["schema"], set()) for entry in operation["inputs"])
        _NAMING_SPACES[operation["operationId"]] = known
    return known


def _check_path_value(operation, entry, value, called=None):
    """A path parameter held to its pattern before any request, or refused by the name a call's inputs are, under the name it was
    called by (`called`, the operation's own unless given), with the form it takes and never its value; handed back as the characters
    it holds, which the target is written with, whatever a subclass of str would print."""
    pattern = entry["schema"].get("pattern") if isinstance(entry["schema"], dict) else None
    if not isinstance(value, str) or (pattern is not None and not pattern_finds(pattern, value)):
        form = "a string" if pattern is None else f"a string that matches {pattern}"
        raise refused_here(
            "invalid_request", "fix_request", "A path parameter outside its grammar", f"{called or operation['operationId']}'s {entry['python']}: {form}", next_step=CLIENT_STEPS["path_off_grammar"],
        )
    return str.__str__(value)


# The input each member of a conversation's header is written from.
_CONVERSATION_INPUTS = {"conv": "conversationId", "csp": "spaceId", "msg": "message", "want": "want", "pub": "publish", "zone": "zone", "lim": "limit", "cur": "cursor"}


def _sealed_header(operation, values):
    """What the header takes of the inputs, once a call and before any request, each refused by the input it is read off, never by a
    member of the header, as the TypeScript SDK's sealedHeader: an ingest's type restated, and the strict tags its content and its records
    copy, COPIES_MOST at the most, an untyped content that copies none held to MAX_CONTENT_UNITS as the masker counts it (content_units);
    a turn's or a history's members, each held to the form the header holds it in (CONVERSATION_FORMS), which a declared schema may not say
    whole."""
    op = operation["envelopeOp"]
    if op in CONVERSATION_HEADERS:
        members = CONVERSATION_HEADERS[op] + tuple(member for member in CONVERSATION_OPTIONS[op] if _CONVERSATION_INPUTS[member] in values)
        off = next((member for member in members if not CONVERSATION_FORMS[member](values.get(_CONVERSATION_INPUTS[member]))), None)
        if off is not None:
            raise refused_here(
                "invalid_request", "fix_request", "An input the client does not seal",
                f"{operation['operationId']}'s {_python_of(operation, _CONVERSATION_INPUTS[off])}: not of the form its envelope's header holds", next_step=CLIENT_STEPS["input_not_sealed"],
            )
        return {"conversation": {member: values[_CONVERSATION_INPUTS[member]] for member in members}}
    if op != "ingest":
        return {}
    copies = copied_tags(payload_texts({"content": values.get("content"), "records": values.get("records")}))
    if len(copies) > COPIES_MOST:
        holding = [name for name in ("content", "records") if copied_tags(payload_texts({name: values.get(name)}))]
        raise refused_here(
            "invalid_request", "fix_request", "A write copying more tags than its envelope declares",
            f"{operation['operationId']}'s {' and '.join(holding)}: {COPIES_MOST} tags copied from masked reads at the most", next_step=CLIENT_STEPS["copies_past_most"],
        )
    content = values.get("content")
    units = content_units(content) if not copies and "type" not in values and "records" not in values and isinstance(content, str) else 0
    if units > MAX_CONTENT_UNITS:
        raise refused_here(
            "content_too_long", "fix_request", "A content past the masker's bound",
            f"{operation['operationId']}'s content is {units} UTF-16 code units, past the bound of {MAX_CONTENT_UNITS}",
        )
    given = values.get("type")
    return {**({} if given is None else {"selector": f"{given['id']}@{given['version']}"}), **({"copies": copies} if copies else {})}


def _python_of(operation, name):
    """An input's name in Python's spelling, as the table gives it: what a refusal names it by."""
    return next(entry["python"] for entry in operation["inputs"] if entry["name"] == name)


# The members of an ingest's, a search's and a turn's sealed payload held to their schemas before sealing; every member of any other's.
_SEALED_MEMBERS_HELD = {
    "ingest": ("speaker", "source", "zone", "publishToSpace", "replaces", "type"), "search": ("spaces", "limit", "fields", "writers", "source", "clear"), "chat": ("speaker", "clear"),
}


def _zone_at(instant_ms):
    """The machine's zone at an instant, in epoch milliseconds, as the core reads a speaker's (packages/masker-wire, isZone): its offset
    from UTC in whole minutes east of UTC, never a zone's name."""
    offset = datetime.datetime.fromtimestamp(instant_ms / 1000, datetime.timezone.utc).astimezone().utcoffset()
    return int(offset.total_seconds() // 60)


_UNWRITTEN = re.compile(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff]")


def _padded(operation, payload):
    """A sealed payload as the client writes it: beside a search's mark, as many zeros as bring its names' JSON to CLEAR_WIDTH bytes
    (pad), so that the envelope is as long whatever names are marked. A name past its bytes, or holding a control character or half a
    surrogate pair, which JSON writes long and the masker refuses, is refused here, as the TypeScript twin refuses it."""
    if payload.get("clear") is None:
        return payload
    room = CLEAR_WIDTH - len(_json_text(payload["clear"]).encode("utf-8"))
    if room < 0 or any(len(name.encode("utf-8", "surrogatepass")) > CLEAR_NAME_BYTES or _UNWRITTEN.search(name) for name in payload["clear"]):
        issue = _mark_issue(operation["envelopeOp"])
        raise refused_here(
            "clear_refused", "fix_request", "A mark past its width", f"{operation['operationId']}'s clear: {issue['message']}", next_step=CLIENT_STEPS["mark_past_width"],
            problem={"issues": [issue]},
        )
    return {**payload, "pad": "0" * room}


def _as_json(operation, entry, value, code="invalid_request"):
    """A member of a JSON body or a sealed payload handed back as it will be sent: its JSON, read once, which no subclass's iteration
    moves, a whole number an int whatever its type, 540.0 as 540, which is what JSON.stringify writes; one json does not write as itself --
    a NaN or an infinity, a set, bytes, a cycle, a key of no text nor number, two names it writes as one text, 3 and "3" -- refused by its
    name and the cause's step, never its value, before any request, as the TypeScript SDK refuses one."""
    try:
        return parse_json(_json_text(value), names_once=True, whole=True)
    except (TypeError, ValueError, RecursionError):
        raise refused_here(
            code, "fix_request", "An input that is not JSON", f"{operation['operationId']}'s {entry['python']}: a JSON value", next_step=CLIENT_STEPS["input_not_json"],
        ) from None


def _held_to_schema(operation, entry, value):
    """A member held to its published schema before it is sealed or sent, and handed back as it will be (_as_json): a sealed payload's and a
    body's naming a Space. The refusal names where it is off and the form that stands there, never a name it was given: of a sealed payload by
    the issue, and in the words, that the masker refuses the same with (payload_forms.py), a mark's by the core's code, clear_refused."""
    code = "clear_refused" if entry["name"] == "clear" else "invalid_request"
    sent = _as_json(operation, entry, value, code)
    errors = validate(sent, entry["schema"], _RESOLVE, f"$.{entry['name']}", 0, client=True)
    if not errors:
        return sent
    issue = _sealed_issue(operation["envelopeOp"], entry["name"], sent, entry["schema"]) if operation["body"] == "sealed" else None
    words = "; ".join(errors[:3]) if issue is None else issue["message"] if issue["path"] == f"/{entry['name']}" and "position" not in issue else f"{issue['path']}: {issue['message']}"
    raise refused_here(
        code, "fix_request", "An input off its declared schema", f"{operation['operationId']}'s {entry['python']}: {words}", next_step=CLIENT_STEPS["input_off_schema"],
        problem=None if issue is None else {"issues": [issue]},
    )


def _mark_issue(of):
    """A mark off its form, as every door says it, by the core's reason and the form a mark takes."""
    return payload_issue(of, {"path": "/clear", "code": "invalid"})


def _sealed_issue(of, name, sent, schema):
    """Where a sealed payload's member is off its published schema, as the masker's reader says it, a consent whole, of two forms and no
    other; None for an input no payload holds, the header's own. The twin of the TypeScript SDK's sealedIssue."""
    at, stray = ((), False) if name == "consent" else fault_in(sent, schema, _RESOLVE)
    place = payload_place(of, {name: sent}, ((name, *at), stray))
    if place["path"] == "":
        return None
    return _mark_issue(of) if name == "clear" else payload_issue(of, place)


def _target_of(operation, values):
    """The request's target: the path with its parameters, and the query the caller gave, in the declaration's order."""
    path = _PATH_PARAMETER.sub(lambda name: _uri_component(_string_of(values.get(name.group(1)))), operation["path"])
    query = [
        f"{_uri_component(entry['name'])}={_uri_component(_string_of(values[entry['name']]))}"
        for entry in operation["inputs"] if entry["in"] == "query" and entry["name"] in values
    ]
    return path if not query else path + "?" + "&".join(query)


def _problem_of(status, headers, text):
    """A refusal as the core sent it, its problem read off the answer; or the client's own of an answer it cannot take, as the TypeScript
    SDK's problemOf reads one. A JSON object, whatever its media type, is held to the problem as an answer is to its schema, and to the
    answer's status, before any member is read: one that does not hold them is response_invalid, the client's own, carrying none of its
    members; one that does is read as it says, a code no table names among them, an action the client does not know read as none, its step
    the one it carries, its declared members kept. No JSON object is read by its status alone. `headers` by their lowercase names."""
    request_id = _request_id_of(headers)
    try:
        problem = _answer_json(text)
    except ValueError:
        problem = None
    if not isinstance(problem, dict):
        server = status >= 500
        return {
            "code": "unavailable" if server else "unexpected_answer", "action": "retry" if server else "none", "retryable": server, "status": status,
            "title": "The core's answer is not a problem", "detail": f"status {status}", "request_id": request_id, "problem": None,
            "next_step": CLIENT_STEPS["front_unavailable"] if server else None,
        }
    fault = _problem_fault(problem, status)
    if fault is not None:
        return {
            "code": "response_invalid", "action": "none", "retryable": False, "status": None, "title": "The core's refusal does not hold its declared problem",
            "detail": f"status {status}: {fault}", "request_id": request_id, "problem": None, "next_step": None,
        }
    return {
        "code": problem["code"], "action": problem["action"] if problem["action"] in ACTIONS else "none", "retryable": problem["retryable"] is True,
        "status": status, "title": problem["title"],
        "detail": problem["detail"] if isinstance(problem.get("detail"), str) else None, "request_id": request_id,
        "next_step": problem["nextStep"] if isinstance(problem.get("nextStep"), str) else None,
        "problem": {name: member for name, member in problem.items() if name in _PROBLEM_MEMBERS},
    }


def _problem_fault(problem, status):
    """Why a JSON object is no problem the client reads, or None: off what the declared schema asks of one, opened -- its errors counted, never
    quoted, since the validator's words quote the values it refused -- or its status not the answer's."""
    errors = validate(problem, READ_SCHEMAS["Problem"], _RESOLVE_READ)
    if errors:
        return f"a problem {_off_schema(errors)}"
    if problem["status"] != status:
        return "a problem whose status is not the answer's"
    return None


def merged_anchor_state(*snapshots):
    """The anchor's hot states merged, as the TypeScript SDK's mergedAnchorState merges them: each slot's highest floor and every root any
    of them saw revoked, each snapshot first held to what a state writes (MemoryAnchorState: a ValueError otherwise), its slots and its
    roots sorted. None is no snapshot."""
    floors, revoked = {}, set()
    for given in snapshots:
        if given is None:
            continue
        read = MemoryAnchorState(given).snapshot()
        for slot, floor in read["minVer"].items():
            if floor > floors.get(slot, -1):
                floors[slot] = floor
        revoked.update(read["revoked"])
    return {"minVer": {slot: floors[slot] for slot in sorted(floors)}, "revoked": sorted(revoked)}


# The rereads the clients of this process share where none is handed them: one coordinator a transport, an origin and an address the
# bytes go to, so that a run of forged heads across the clients of one core costs one fetch; a transport no `weakref` can point at, an
# object of slots, shares none.
_SHARED_REREADS = weakref.WeakKeyDictionary()
_SHARED_LOCK = threading.Lock()


class _StateSaves:
    """The saves of the anchor's state by this process's clients: each take leaves its snapshot, and the call that finds no saver at
    work makes every one left, one at a time, each the merge of what its store holds then -- so that two clients sharing a store put back
    no floor the other raised --, outside every lock of a client's: no call waits on a save, a store's that asks a client of the process
    among them, so a call whose snapshot another thread saves returns before it is in the store. A failure is raised by the call that
    made the save, where the snapshot was its own thread's, and by no other."""

    def __init__(self):
        self._lock = threading.Lock()
        self._left = []
        self._saving = False

    def leave(self, store, snapshot):
        with self._lock:
            self._left.append((store, snapshot, threading.get_ident()))

    def _next(self):
        """The next snapshot left, or None: the turn given up under the lock that found none."""
        with self._lock:
            if self._left:
                return self._left.pop(0)
            self._saving = False
            return None

    def drain(self):
        """Every snapshot left saved, unless another call saves them now: this thread's first failure raised once none is left."""
        with self._lock:
            if self._saving:
                return
            self._saving = True
        failure = None
        try:
            while (left := self._next()) is not None:
                store, snapshot, thread = left
                try:
                    store.save(merged_anchor_state(store.load(), snapshot))
                except Exception as error:
                    if failure is None and thread == threading.get_ident():
                        failure = error
        except BaseException:
            with self._lock:
                self._saving = False
            raise
        if failure is not None:
            raise failure


_STATE_SAVES = _StateSaves()


def _shared_rereads(transport, endpoint, connect):
    with _SHARED_LOCK:
        try:
            places = _SHARED_REREADS.setdefault(transport, {})
        except TypeError:
            return SharedRereads()
        if (endpoint, connect) not in places:
            places[(endpoint, connect)] = SharedRereads()
        return places[(endpoint, connect)]


def _read_schema(response):
    """The schema a success answer is read against: an encrypted reply's plaintext, once opened; another's its body's."""
    return response["reply"]["plaintext"] if response.get("reply") is not None else response["schema"]


def _paged(operation):
    """Whether an operation's answer is a page, {data, nextCursor}, as the schema its success is read against holds it (_read_schema)."""
    for response in operation["responses"]:
        if response["status"] == "200" and response["schema"] is not None:
            schema = _read_schema(response)
            while isinstance(schema, dict) and "$ref" in schema:
                schema = _RESOLVE(schema["$ref"])
            properties = schema.get("properties", {}) if isinstance(schema, dict) else {}
            return "data" in properties and "nextCursor" in properties
    return False


@dataclass(frozen=True)
class _Prepared:
    """A request as the client prepared it: its method, its target -- the path and the query, what the proofs name after the
    endpoint --, its headers by their lowercase names, and its body's bytes or None."""

    method: str
    target: str
    headers: dict
    body: bytes = None


@dataclass(frozen=True)
class _Answer:
    """An answer as the client reads it: its status, its headers by their lowercase names, its body's text."""

    status: int
    headers: dict
    text: str


class GenesysBrain:
    """The client of the operations the core serves: `endpoint` its canonical origin, what the proofs name; `credential` a Credential;
    `environment` and `anchor` (docs/architecture/formats/anchor.md), both required to seal; `anchor_state` a store of load() and save(snapshot) of
    the anchor's hot state, memory unless given, one two processes keep saving the merge of what it holds, atomically; `now` the clock in
    epoch ms; `connect` a loopback URL the bytes go to; `transport` a TransportRequest's function to a TransportAnswer, urllib's unless given;
    `sleep` a retry's wait in ms; `retries` past a request's first; `random` the jitter in [0, 1); `rereads` the process's unless given."""

    @_by_place("GenesysBrain")
    def __init__(self, endpoint, credential=None, environment=None, anchor=None, anchor_state=None, now=None, connect=None, transport=None, sleep=None, retries=3,
                 random=None, rereads=None):
        problem = origin_problem(endpoint)
        if problem is not None:
            raise _off_form(f"the endpoint is not a canonical origin: {problem}")
        if connect is not None:
            refused = connect_problem(connect)
            if refused is not None:
                raise _off_form(refused)
        if anchor is not None and environment is None:
            raise _off_form("an anchor verifies certificates of one environment, which the client names")
        retries = whole_number(retries)
        if retries is None or retries < 0:
            raise _off_form("retries is a whole number from 0")
        if credential is not None and not isinstance(credential, Credential):
            raise _off_form("a credential is a Credential")
        for name, value in (("transport", transport), ("now", now), ("sleep", sleep), ("random", random)):
            if _off_callable(value):
                raise _off_form(f"{name} is a function")
        # What it keeps and shares, held to what it calls and reads of each, never to a class.
        if anchor_state is not None and not _is_store(anchor_state):
            raise _off_form("the anchor's state is kept in a store: its load and its save functions")
        if rereads is not None and not _is_rereads(rereads):
            raise _off_form("the rereads shared hold none or the reread running, none or when the last began, a number, and none or what it read, a document of texts")
        self.endpoint = endpoint
        self.environment = environment
        self._credential = credential
        target = endpoint if connect is None else connect
        self._connect = target[:-1] if target.endswith("/") else target
        self._transport = transport if transport is not None else urllib_transport
        self._now = now if now is not None else (lambda: time.time_ns() // 1_000_000)
        self._sleep = sleep if sleep is not None else (lambda ms: time.sleep(ms / 1000))
        self._retries = retries
        self._random = random if random is not None else _random.random
        try:
            self._anchor = None if anchor is None else compile_anchor(anchor)
        except ValueError as error:
            raise _off_form(f"the anchor is of another form: {error}") from None
        self._anchor_store = anchor_state
        # Empty until a take raises it from the store, which every take reads before it verifies: a read here would be one more.
        self._anchor_state = MemoryAnchorState(None)
        self._offset_ms = 0
        self._ingress = None
        # The masker's reply-signing keys, by kid, from the certificates the anchor verified: what a rendering's head is opened with; a kid
        # the client holds no key of read off the certificates the core serves now, never a store's (genesysbrain_anchor/reply_keys.py).
        self._reply_keys = None if self._anchor is None or environment is None else ReplyKeyDirectory(
            self._anchor, self._anchor_state, environment, lambda: self.call("getMaskerCertificates"),
            _shared_rereads(self._transport, endpoint, self._connect) if rereads is None else rereads, self._took,
        )

    @property
    def credential(self):
        """The credential the client calls with, or None."""
        return self._credential

    @credential.setter
    def credential(self, credential):
        if credential is not None and not isinstance(credential, Credential):
            raise _off_form("a credential is a Credential")
        self._credential = credential

    @property
    def clock_offset_ms(self):
        """The correction the clock the client signs at carries, in milliseconds, from a stale answer's Date: 0 until one came."""
        return self._offset_ms

    @_by_place("now")
    def now(self):
        """The clock the client signs at, in epoch milliseconds: its own, corrected by a stale answer's Date -- a request proof's iat, an
        envelope's, whose age the core judges. Never the clock a certificate's term is read at, which is the client's own (_took)."""
        return self._now() + self._offset_ms

    def call(self, operation_id, /, *, credential=_UNSET, answered=None, **inputs):
        """One operation, by its operationId and its inputs by the table's Python names: the request its declaration makes, its answer
        read and checked. `credential` a call's own in place of the client's; `answered(status, headers)` told the status and the
        headers, by their lowercase names, of the answer the call ends on -- a dry run's 200 or an issue's 201, a job's Retry-After."""
        operation = OPERATIONS.get(operation_id) if isinstance(operation_id, str) else None
        if operation is None:
            raise refused_here("invalid_request", "fix_request", "No such operation", _NO_OPERATION, next_step=CLIENT_STEPS["no_operation"])
        # Its listener a callable, or refused before any request, never by the language's error once the answer came.
        if _off_callable(answered):
            raise _off_form("a call's answered is a function")
        credential = self._credential_for(operation, self._credential if credential is _UNSET else credential)
        values = _inputs_of(operation, inputs)
        # What the call mints, it mints once: a retry carries the same operation's key and the same memory id.
        idempotency_key = values.get("idempotencyKey")
        if idempotency_key is None and operation["idempotency"] == "required":
            idempotency_key = str(uuid.uuid4())
        if idempotency_key is not None:
            values["idempotencyKey"] = idempotency_key
        for entry in operation["inputs"]:
            # What the call mints of its payload or its envelope -- a memory's id, a turn's own --, it mints once.
            if entry["in"] in ("payload", "envelope") and entry["minted"] and entry["name"] not in values:
                values[entry["name"]] = new_memory_id()
            # The speaker's zone, where the operation takes one and the caller gives none: the machine's at the call, read once.
            if entry["name"] == "zone" and entry["in"] in ("payload", "envelope") and "zone" not in values:
                values["zone"] = _zone_at(self.now())
            # The reply key, the call's own: never exported, gone with the call.
            if entry["in"] == "reply":
                values[entry["name"]] = generate_reply_key()
        reply_key = next((values[entry["name"]] for entry in operation["inputs"] if entry["in"] == "reply"), None)
        header = _sealed_header(operation, values)
        tries = {"open": False, "own": False}
        try:
            return self._tried(operation, values, credential, header, reply_key, answered, tries)
        except GenesysBrainError as error:
            # The core may have made the write of a try left open, whatever refused the tries after it: a refusal of the last says so. A dry run
            # made none.
            if operation["safe"]:
                raise
            raise _of_its_write(error, _UNSENT if values.get("dryRun") is True else tries, _sent_under(operation, values)) from None

    def _tried(self, operation, values, credential, header, reply_key, answered, tries):
        """A call's tries, each its request prepared anew from what the call minted, to the answer of the last or its refusal; and in `tries`
        whether one was left open, its write perhaps made: no answer came, or a success the client refuses, or, another try following it, a
        retryable refusal whose code is none of _NOTHING_WRITTEN; and, `own`, whether the last was sent, so that what it ended with is of the
        write itself, and not of what came before it, as the read of the certificates it is sealed to. The last one's own refusal is told by
        its code's step. The twin of the TypeScript SDK's #tried."""
        repeatable = operation["safe"] or operation["repeatable"] or values.get("idempotencyKey") is not None
        attempt = 0
        corrected = False
        refreshed = False
        while True:
            attempt += 1
            prepared = self._prepare(operation, values, credential, header)
            tries["own"] = True
            try:
                answer = self._send(prepared)
            except Exception as error:
                tries["open"] = True
                if repeatable and attempt <= self._retries:
                    self._sleep(self._backoff(attempt))
                    continue
                raise _transport_failed(error, repeatable) from None
            if 200 <= answer.status < 300:
                # The reply is opened against the proof that covered its key: the envelope's for a sealed body, the request's for a JSON one.
                proof = prepared.headers.get("gb-envelope-proof" if operation["body"] == "sealed" else "gb-request-proof", "")
                try:
                    done = self._accepted(operation, answer, None if reply_key is None else (reply_key, proof))
                except GenesysBrainError:
                    tries["open"] = True
                    raise
                if answered is not None:
                    answered(answer.status, dict(answer.headers))
                binding = operation["keyBinding"]
                if binding is not None and binding["form"] == "rotation" and credential is not None:
                    self._credential = replace(credential, client_key=values[binding["key"]])
                return done
            refusal = _problem_of(answer.status, answer.headers, answer.text)
            stale = refusal["code"] == "client_proof_stale" or (operation["body"] == "sealed" and refusal["code"] in _SEALED_CLOCK_CODES)
            if stale and not corrected and self._corrects(answer):
                corrected = True
                attempt -= 1
                continue
            if refusal["action"] == "reseal" and operation["body"] == "sealed" and attempt <= self._retries:
                continue
            if refusal["action"] == "refresh_certificates" and operation["body"] == "sealed" and not refreshed:
                refreshed = True
                tries["own"] = False
                self.refresh_certificates()
                continue
            if refusal["retryable"] and repeatable and attempt <= self._retries:
                after = _retry_after_ms(answer.headers.get("retry-after"))
                if after is None or after <= MAX_RETRY_AFTER_MS:
                    # The next try's answer speaks of the next try alone: of a write this one may have made it says nothing.
                    if refusal["code"] not in _NOTHING_WRITTEN:
                        tries["open"] = True
                    self._sleep(after if after is not None else self._backoff(attempt))
                    continue
            raise GenesysBrainError(
                refusal["code"], refusal["action"], refusal["retryable"], refusal["title"], refusal["status"], detail=refusal["detail"],
                request_id=refusal["request_id"], problem=refusal["problem"], next_step=refusal["next_step"],
                exhausted=attempt > 1 and (refusal["retryable"] or refusal["action"] in ("reseal", "refresh_certificates")),
            )

    def paginate(self, operation_id, /, *, credential=_UNSET, answered=None, page=None, **inputs):
        """Every item of a paged operation (_paged), page after page, each page one call, a generator: an encrypted page opened as its call
        opens it, under a reply key of its own and its request's proof. The members beside a page's `data` -- a list's generation, pairs
        and presentation -- are that page's alone, told with it to `page`, a callable, before its items, an empty page among them; a walk is
        no snapshot, each page read as the core holds it when asked."""
        operation = OPERATIONS.get(operation_id) if isinstance(operation_id, str) else None
        if operation is None:
            raise refused_here("invalid_request", "fix_request", "No such paged operation", _NO_OPERATION, next_step=CLIENT_STEPS["no_page"])
        if not _paged(operation):
            raise refused_here(
                "invalid_request", "fix_request", "No such paged operation", f"{operation['operationId']} answers no page of data and nextCursor", next_step=CLIENT_STEPS["no_page"],
            )
        if _off_callable(page):
            raise _off_form("a walk's page is a function")
        cursor = inputs.get("cursor")
        while True:
            answer = self.call(operation_id, credential=credential, answered=answered, **{**inputs, **({} if cursor is None else {"cursor": cursor})})
            if page is not None:
                page(answer)
            yield from answer["data"]
            if answer.get("nextCursor") is None:
                return
            cursor = answer["nextCursor"]

    def ingest_document(self, *, credential=_UNSET, **members):
        """A document ingested page by page through the client's own flow (genesysbrain_client's ingest_document), one sealed request a page:
        its members project_id, space_id and pages, and source_doc, whole, version, closes, pages_follow, max_attempts, publish_to_space,
        speaker, source and resume where given, one it does not take refused by its place among them; its stop this SDK's refusal, with where
        it stopped (`document`) for `resume`, a certificate refreshed or a clock corrected resuming it once (packages/sdk/vectors.json, its
        documents)."""
        operation = OPERATIONS["ingestMemory"]
        held = self._credential_for(operation, self._credential if credential is _UNSET else credential)
        if held is None:
            raise _missing_credential()
        # A member it does not take named by its place among those given, as JSON.parse lists them and the TypeScript SDK names it: never as
        # written, nor by Python's TypeError, which writes it.
        stray = next((place for place, name in enumerate(member_order(members)) if name not in _DOCUMENT_MEMBERS), None)
        if stray is not None:
            raise refused_here(
                "invalid_request", "fix_request", "An input the operation does not take", f"ingestDocument's member {at_place(stray)}, is none it takes",
                next_step=CLIENT_STEPS["document_off_form"],
            )
        project_id, space_id, pages, source_doc, whole, version, closes, pages_follow, max_attempts, resume, publish_to_space, speaker, source = (
            members.get(name) for name in _DOCUMENT_MEMBERS
        )
        # Every page held as it is sent, and the stop given back as the SDK gave it, before the certificates are read or a page sent: one naming
        # an end user, or another member, is refused, never dropped.
        try:
            pages = held_pages(pages)
            resume = _held_stop(resume)
        except ValueError as error:
            raise refused_here("invalid_request", "fix_request", "An input the operation does not take", str(error), next_step=CLIENT_STEPS["document_off_form"]) from None
        # The document's project and Space, held to their paths' grammars as a call's are, before its certificates are read or a page sent.
        checked = {
            entry["name"]: _check_path_value(operation, entry, project_id if entry["name"] == "projectId" else space_id, "ingestDocument")
            for entry in operation["inputs"] if entry["in"] == "path"
        }
        project_id, space_id = checked["projectId"], checked["spaceId"]
        # A page's key of another form, given with its page or in the stop given back -- a quote in it among them, which a header alone may
        # wrap a key in --, is refused by the name every reader of a key refuses one with, before anything of the document is read or sent.
        malformed = _malformed_page_key(pages, resume)
        if malformed is not None:
            raise refused_here("malformed_idempotency_key", "fix_request", "The Idempotency-Key is malformed", malformed)
        if resume is not None and source_doc is not None and source_doc != resume["sourceDoc"]:
            raise refused_here(
                "invalid_request", "fix_request", "A resumption of another document", "the stop given is of another document than the sourceDoc given",
                next_step=CLIENT_STEPS["stop_of_another_document"],
            )
        # A stop that does not hold together with the pages is refused before any page is sent, never followed: followed, it would skip a
        # page no run sent, or send one under another page's memory id, and call the document whole.
        if resume is not None:
            problem = resumption_problem(pages, resume)
            if problem is not None:
                raise refused_here("invalid_request", "fix_request", "A resumption that does not hold together", problem, next_step=CLIENT_STEPS["stop_off"])
        # What every page declares, a resumption's what its stop's pages declared, for the core refuses a page that declares otherwise than
        # its version's: a value given beside the stop that is not the stop's is refused before any request, and none given is the stop's.
        asked = {"speaker": speaker, "source": source}
        writing = asked if resume is None else {"speaker": resume.get("speaker"), "source": resume.get("source")}
        otherwise = next((name for name in ("speaker", "source") if asked[name] is not None and asked[name] != writing[name]), None)
        if otherwise is not None:
            raise refused_here(
                "invalid_request", "fix_request", "A resumption that declares otherwise than its stop", f"the stop's pages declared another {otherwise}",
                next_step=CLIENT_STEPS["stop_declared_otherwise"],
            )
        document = resume["sourceDoc"] if resume is not None else (new_document_id() if source_doc is None else source_doc)
        stop = resume
        refreshed = False
        clock = {"corrected": False}
        while True:
            ingress_key = self.ingress_key()
            last = [None]
            unaccepted = [None]

            def send(request):
                last[0] = None
                unaccepted[0] = None
                answer = self._send(_Prepared(request.method, request.target, dict(request.headers), request.body.encode("utf-8")))
                last[0] = answer
                # A page's acceptance holds its declared answer, as a single ingest's does: one that does not is no acceptance, its
                # page refused as the client's own response_invalid, never a 202 with any jobId taken as the page's job.
                if 200 <= answer.status < 300:
                    try:
                        self._accepted(operation, answer, None)
                    except GenesysBrainError as error:
                        unaccepted[0] = error
                        return DocumentAnswer(answer.status, answer.headers, None)
                corrected = clock["corrected"]
                read = self._document_answer(answer, clock)
                # The clock this answer corrected: the flow stops at the page, which is sent again from that stop at the corrected clock,
                # as a fresh send -- none of the page's attempts, as a single ingest's resend is none of its retries.
                if not corrected and clock["corrected"]:
                    raise _ClockCorrected()
                return read

            if stop is None:
                given, flow = pages, {"whole": whole, "version": version, "closes": closes}
            else:
                given = _remaining_pages(pages, stop)
                held_version = None if stop.get("version") is None else DocumentVersion(stop["version"]["id"], stop["version"]["pages"])
                flow = {"whole": held_version is not None, "version": held_version, "closes": stop.get("closes")}
            try:
                done = ingest_document(
                    origin=self.endpoint, project_id=project_id, space_id=space_id, bearer=_reveal(held.bearer), client_key=held.client_key, ingress_key=ingress_key,
                    source_doc=document, pages=given, send=send, wait=self._sleep, now=self.now, max_attempts=max_attempts,
                    publish_to_space=publish_to_space, pages_follow=pages_follow, **writing, **flow,
                )
            except PageUnsendable as error:
                raise refused_here("invalid_request", "fix_request", "A document the client does not send", str(error), next_step=CLIENT_STEPS["document_unsendable"]) from None
            except DocumentStopped as error:
                reached = _stop_of(document, stop, error)
                if isinstance(error.__cause__, _ClockCorrected):
                    stop = reached
                    continue
                answered = last[0]
                if answered is None:
                    raise _transport_failed(error.__cause__, False, reached) from None
                invalid = unaccepted[0]
                # A success the flow takes for no acceptance is an answer off its schema, as one _accepted refused, and never a refusal of the
                # core's.
                if invalid is None and 200 <= answered.status < 300:
                    invalid = refused_here(
                        "response_invalid", "none", "The core's answer does not hold its declared schema",
                        f"{operation['operationId']} {answered.status}: an answer that names its document or its version alone, or one the client cannot read",
                        request_id=_request_id_of(answered.headers),
                    )
                if invalid is not None:
                    raise GenesysBrainError(invalid.code, invalid.action, False, invalid.title, None, detail=invalid.detail, request_id=invalid.request_id, document=reached) from None
                refusal = _problem_of(answered.status, answered.headers, answered.text)
                if refusal["action"] == "refresh_certificates" and not refreshed:
                    refreshed = True
                    self.refresh_certificates()
                    stop = reached
                    continue
                raise GenesysBrainError(
                    refusal["code"], refusal["action"], refusal["retryable"], refusal["title"], refusal["status"], detail=refusal["detail"],
                    request_id=refusal["request_id"], problem=refusal["problem"], next_step=refusal["next_step"],
                    exhausted=isinstance(error, PageAttemptsSpent) or (refreshed and refusal["action"] == "refresh_certificates"), document=reached,
                ) from None
            except ValueError as error:
                raise refused_here("invalid_request", "fix_request", "A document the client does not send", str(error), next_step=CLIENT_STEPS["document_unsendable"]) from None
            earlier = () if stop is None else tuple(
                PageIngested(p["number"], p["memoryId"], p["idempotencyKey"], p["jobId"], p["repeated"], p["attempts"], p.get("documentId"), p.get("version"))
                for p in stop["ingested"]
            )
            admitted = earlier + tuple(done.pages)
            # No success but the document whole: every page given admitted once, in its order, under the memory id given for it.
            incomplete = whole_problem(pages, admitted)
            if incomplete is not None:
                raise refused_here("document_incomplete", "none", "The document is not whole", incomplete)
            return DocumentIngested(done.source_doc, admitted, done.version)

    @_by_place("ingress_key")
    def ingress_key(self):
        """The masker's ingress key, as the anchor's verifier returned it from the certificates the core serves: read once, verified,
        the anchor's hot state raised and saved, by this call or by the process's saver at work then; the newest key of the ones that
        verify. Nothing is sealed to another."""
        if self._ingress is not None:
            return self._ingress
        self.certificates()
        return self._ingress

    @_by_place("certificates")
    def certificates(self, *, answered=None):
        """The masker's certificates as the core serves them now: verified by the anchor, its revocations first, the hot state raised
        and saved, by this call or by the process's saver at work then; or the anchor's refusal.
        What a command that prints them prints: the document the anchor verified."""
        if self._anchor is None or self.environment is None:
            raise refused_here("anchor_missing", "none", "No anchor to verify the masker's certificates with", "the client seals to no key its anchor has not verified")
        document = self.call("getMaskerCertificates", answered=answered)
        try:
            # At the client's own clock, never the one a stale answer's Date corrected: a certificate's term is the client's to judge.
            key, refusal = self._took(document, math.floor(self._now() / 1000))
        finally:
            _STATE_SAVES.drain()
        if key is None:
            code = "anchor_malformed" if refusal is None else refusal.code
            detail = "the core served no certificate of an ingress key" if refusal is None else str(refusal)
            raise refused_here(code, "none", "The anchor refused every certificate of the masker's ingress key", detail)
        self._ingress = IngressKey(key.kid, dict(key.pub))
        return document

    def _took(self, document, now_s):
        """A document of certificates taken at `now_s`, the client's own clock, under its directory's lock: what the anchor's store holds
        raised first, then the document's revocations, its reply-signing keys and its ingress keys verified, and the state left for the
        process's saves, which store it merged with the store's -- a rotation a reread brought, another client's among them -- once the
        lock is given back. The newest ingress key admitted and the refusal reported of one: an ingress certificate's where there is one."""
        with self._reply_keys.lock:
            held = None if self._anchor_store is None else self._anchor_store.load()
            if held is not None:
                read = merged_anchor_state(held)
                for slot, floor in read["minVer"].items():
                    self._anchor_state.raise_min_ver(slot, floor)
                for root in read["revoked"]:
                    self._anchor_state.mark_revoked(root)
            for revocation in document.get("rootRevocations") or []:
                try:
                    accept_revocation(self._anchor, self._anchor_state, revocation)
                except AnchorRefused:
                    pass
            self._reply_keys.add(document, now_s)
            chosen = None
            refusal = None
            for certificate in document["certificates"]:
                try:
                    key = verify_certificate(self._anchor, self._anchor_state, certificate, env=self.environment, use="ingress-p256", now=now_s)
                except AnchorRefused as error:
                    if refusal is None or refusal.code == "anchor_use_mismatch":
                        refusal = error
                    continue
                if chosen is None or key.ver > chosen.ver:
                    chosen = key
            if self._anchor_store is not None:
                _STATE_SAVES.leave(self._anchor_store, self._anchor_state.snapshot())
            return chosen, refusal

    @_by_place("refresh_certificates")
    def refresh_certificates(self):
        """The certificates read again and verified again: after the masker's key was rotated (refresh_certificates)."""
        self._ingress = None
        return self.ingress_key()

    def _credential_for(self, operation, credential):
        if not operation["credentials"]:
            return None
        if credential is None:
            raise _missing_credential()
        if not isinstance(credential, Credential):
            raise _off_form("a credential is a Credential")
        if credential.kind == "apiKey" and "apiKey" not in operation["credentials"]:
            raise refused_here(
                "key_not_accepted", "use_admin_session" if operation["sessionUse"] == "admin" else "reauthenticate", "An API key does not call this operation",
                f"{operation['operationId']} takes a session alone: a key does the data plane, and issues no keys, apps or policies",
            )
        if credential.kind == "session" and "session" not in operation["credentials"]:
            raise refused_here(
                "api_key_required", "fix_request", "The operation is an app's: its API key alone asks it",
                f"{operation['operationId']} takes an API key alone, never a session",
            )
        if credential.kind == "session" and credential.use is not None:
            if operation["sessionUse"] == "admin" and credential.use != "admin":
                raise refused_here("admin_session_required", "use_admin_session", "An administrator's session is required", f"{operation['operationId']} is a write of the administration")
            if operation["sessionUse"] == "data" and credential.use != "data":
                raise refused_here("data_session_required", "use_data_session", "A session of the data plane is required", f"{operation['operationId']} is of the data plane")
        # A bearer no header carries is refused here, never sent: the transport's refusal would quote it in its message.
        if _BEARER.fullmatch(_reveal(credential.bearer)) is None:
            raise refused_here(
                "credential_invalid", "reauthenticate", "The credential's bearer is no value a header carries",
                "it holds white space, a control character or a character out of ASCII, as a key file read whole keeps its newline: the credential is never printed",
            )
        return credential

    def _prepare(self, operation, values, credential, header):
        """The request the operation's declaration makes of these inputs, signed and sealed now; `header`, what a sealed one's header
        takes of them (_sealed_header)."""
        iat = math.floor(self.now() / 1000)
        target = _target_of(operation, values)
        headers = {}
        for entry in operation["inputs"]:
            if entry["in"] == "header" and entry["name"] in values:
                headers[entry["header"].lower()] = _string_of(values[entry["name"]])
        bearer = None if credential is None else _reveal(credential.bearer)
        body = None
        if operation["body"] == "json":
            members = {}
            for entry in operation["inputs"]:
                if entry["in"] == "body" and entry["name"] in values:
                    members[entry["name"]] = values[entry["name"]]
                if entry["in"] == "reply":
                    members[entry["name"]] = dict(values[entry["name"]].public_jwk)
            binding = operation["keyBinding"]
            if binding is not None:
                key = values[binding["key"]]
                members[binding["key"]] = dict(key.public_jwk)
                if binding["form"] == "exchange":
                    # The identity provider's token is a credential the client holds for the exchange: known before it is sent, so that
                    # a refusal that quotes it back is redacted of it.
                    know_secret(_string_of(values.get("providerToken")))
                    members[binding["proof"]] = exchange_proof(
                        key, self.endpoint, iat, _string_of(values.get("providerToken")), target, values.get("closeCompromise") is True,
                    )
                elif binding["form"] == "key":
                    if bearer is None:
                        raise _missing_credential()
                    members[binding["proof"]] = key_proof(key, self.endpoint, target, iat, bearer, operation["method"])
                else:
                    if credential is None or bearer is None:
                        raise _missing_credential()
                    proofs = rotation_proofs(credential.client_key, key, self.endpoint, iat, bearer, target)
                    members[binding["oldProof"]] = proofs.old_key_proof
                    members[binding["newProof"]] = proofs.new_key_proof
            body = _json_text(members)
            # Past what its route takes (x-gb-body-most), a transport's choice: refused here, as the core would refuse it, before it is sent.
            most = operation.get("bodyMost")
            if most is not None and len(body.encode("utf-8", "surrogatepass")) > most:
                raise refused_here("body_too_large", "fix_request", "The body is past the route's bound", f"{operation['operationId']}'s body: {most} bytes at the most")
            headers["content-type"] = "application/json"
        elif operation["body"] == "sealed":
            if credential is None or bearer is None:
                raise _missing_credential()
            payload = {entry["name"]: values[entry["name"]] for entry in operation["inputs"] if entry["in"] == "payload" and entry["name"] in values}
            payload_text = _json_text(_padded(operation, payload))
            # An ingest's Space is its path's, and a turn's or a history's; a read's -- a search's, a tool's --, the first its payload names,
            # the one whose epoch and consent the envelope binds. Every input the header holds is held before any request, by its name.
            op = operation["envelopeOp"]
            space_id = values["spaceId"] if op in ("ingest", "chat", "history") else values["spaces"][0]
            reply = next((values[entry["name"]] for entry in operation["inputs"] if entry["in"] == "reply"), None)
            body = seal_envelope({
                "ingress_key": self.ingress_key(), "workspace": values["projectId"], "spaces": [space_id], "bearer": bearer, "operation": op,
                "consent": values.get("consent", {"mode": "masked"}), "iat": iat, "payload": payload_text, "idempotency_key": values.get("idempotencyKey"),
                "reply_key": None if reply is None else dict(reply.public_jwk), **header,
            })
            end_user = values.get("endUser")
            headers["gb-envelope-proof"] = envelope_proof(credential.client_key, body, self.endpoint, target, None if end_user is None else _string_of(end_user))
            headers["content-type"] = "application/jose"
            # A memory's write that replaces another names its document in clear too, what the core reads its writer's candidate of its
            # Space by before the masking, and holds the masked payload's to.
            replaced = payload.get("replaces") if op == "ingest" else None
            if isinstance(replaced, dict) and isinstance(replaced.get("document"), str):
                headers["gb-replaces"] = replaced["document"]
        if bearer is not None:
            headers["authorization"] = f"Bearer {bearer}"
        if operation["proof"] == "request" and credential is not None and bearer is not None:
            headers["gb-request-proof"] = request_proof(credential.client_key, operation["method"], self.endpoint, target, iat, bearer, body, headers)
        return _Prepared(operation["method"], target, headers, None if body is None else body.encode("utf-8"))

    def _send(self, prepared):
        """The request sent to the connection's origin; its answer, its headers by their lowercase names, its body's text as UTF-8."""
        answer = self._transport(TransportRequest(prepared.method, self._connect + prepared.target, {**prepared.headers, "user-agent": _SELF}, prepared.body))
        if isinstance(answer, dict):
            answer = TransportAnswer(answer["status"], answer["headers"], answer["body"])
        if not isinstance(answer.status, int) or isinstance(answer.status, bool):
            raise TypeError("the transport answered no status")
        data = answer.body.encode("utf-8") if isinstance(answer.body, str) else bytes(answer.body or b"")
        text = data.decode("utf-8", errors="replace")
        # A byte-order mark is dropped, as the platform's decoder drops one.
        text = text[1:] if text.startswith("﻿") else text
        return _Answer(answer.status, {str(name).lower(): value for name, value in dict(answer.headers or {}).items()}, text)

    def _document_answer(self, answer, clock):
        """A page's answer as the document flow reads it: its body parsed, or None; an envelope refused for the clock correcting it once,
        by its Date. A refusal's body reaches the flow only as a problem the client reads (_problem_fault), since the flow reads its
        retryable and its action: one it does not is no body, the page refused, the stop read as _problem_of reads it."""
        try:
            body = None if answer.text == "" else _answer_json(answer.text)
        except ValueError:
            body = None
        if not 200 <= answer.status < 300 and isinstance(body, dict) and _problem_fault(body, answer.status) is not None:
            body = None
        code = body.get("code") if isinstance(body, dict) else None
        if not clock["corrected"] and code in _SEALED_CLOCK_CODES and self._corrects(answer):
            clock["corrected"] = True
        return DocumentAnswer(answer.status, answer.headers, body)

    def _corrects(self, answer):
        """The clock corrected by an answer's Date, when it is a second or more from the client's: whether it was."""
        date = _date_ms(answer.headers.get("date"))
        offset = 0 if date is None else date - self.now()
        # A Date is whole seconds: a clock within a second of the core's is the core's, and the request was refused for another reason.
        if abs(offset) < 1000:
            return False
        self._offset_ms += offset
        return True

    def _accepted(self, operation, answer, opening):
        """A success read: its status one the operation declares, its body held to what the declared schema asks, its secrets held in a
        Secret. An encrypted answer opened first with `opening`, the call's reply key and the proof its request was sent with, its
        plaintext held to what the plaintext's schema asks; the masker's rendering beside it (gbreply/1) under a reply-signing key the
        anchor vouches for, each value beside its tag from the frame alone."""
        # Each refusal of the answer carries its request's id, which its code's step has its caller report it with.
        said = {"request_id": _request_id_of(answer.headers)}
        response = next((r for r in operation["responses"] if r["status"] == str(answer.status)), None)
        if response is None:
            raise refused_here("response_invalid", "none", "The core answered a status the operation does not declare", f"{operation['operationId']} answered {answer.status}", **said)
        if response["schema"] is None:
            return None
        frame = None
        if response.get("reply") is not None:
            # Encrypted: the reply's form is the opener's to hold, never the envelope's schema's, so that one in clear is reply_malformed. Its
            # key is the call's: the generator refuses an encrypted answer whose request carries no reply key, which every call mints.
            try:
                if response["reply"].get("rendered") == "gbreply/1":
                    plaintext, frame = open_rendered(answer.text, opening[0], operation["operationId"], opening[1], self._reply_key)
                else:
                    plaintext = open_reply(answer.text, opening[0], operation["operationId"], opening[1])
            except ReplyRefused as refusal:
                raise refused_here(
                    refusal.code, "none", _REPLY_TITLES[refusal.code], f"{operation['operationId']} answered {answer.status} with a reply the client refuses: {refusal.code}", **said,
                ) from None
            try:
                body = _answer_json(plaintext.decode("utf-8"))
            except _NestedPastBound:
                raise refused_here(
                    "response_invalid", "none", _NESTED_TITLE, f"{operation['operationId']} answered {answer.status} with a plaintext nested past {ANSWER_MOST_DEPTH} lists and objects", **said,
                ) from None
            except (UnicodeDecodeError, ValueError):
                raise refused_here(
                    "response_invalid", "none", "The core's answer is not JSON", f"{operation['operationId']} answered {answer.status} with a plaintext that does not parse", **said,
                ) from None
            # Its secrets known before anything quotes the plaintext: a refusal of its schema's says no value of them.
            if isinstance(body, dict):
                for name in response["secrets"]:
                    if isinstance(body.get(name), str):
                        know_secret(body[name])
        else:
            try:
                body = _answer_json(answer.text)
            except _NestedPastBound:
                raise refused_here(
                    "response_invalid", "none", _NESTED_TITLE, f"{operation['operationId']} answered {answer.status} with a body nested past {ANSWER_MOST_DEPTH} lists and objects", **said,
                ) from None
            except ValueError:
                raise refused_here(
                    "response_invalid", "none", "The core's answer is not JSON", f"{operation['operationId']} answered {answer.status} with a body that does not parse", **said,
                ) from None
        # Read within the validator's levels, which the generator holds every schema of the table to, however deep the answer.
        errors = validate(body, _read_schema(response), _RESOLVE_READ)
        if errors:
            raise refused_here(
                "response_invalid", "none", "The core's answer does not hold its declared schema", f"{operation['operationId']} {answer.status}: an answer {_off_schema(errors)}", **said,
            )
        # An encrypted reply: no value beside a tag the core wrote; one the masker rendered, each place's values beside its tags, its frame
        # held to the places the masked result has.
        if response.get("reply") is not None:
            try:
                body = rendered(operation["operationId"], body, frame)
            except RenderingRefused as refusal:
                raise refused_here(
                    refusal.code, "none", _REPLY_TITLES[refusal.code], f"{operation['operationId']} answered {answer.status} with a rendering the client refuses: {refusal.code}", **said,
                ) from None
        if not response["secrets"] or not isinstance(body, dict):
            return body
        held = dict(body)
        for name in response["secrets"]:
            if isinstance(held.get(name), str):
                held[name] = Secret(held[name])
        return held

    def _reply_key(self, kid):
        """The reply-signing key of a kid, from a certificate the anchor verified, at the client's own clock; None for a kid none names.
        The states its lookup's takes left saved once its directory's lock is given back."""
        if self._reply_keys is None:
            return None
        try:
            return dict(self._reply_keys.resolve(kid, math.floor(self._now() / 1000)).pub)
        except AnchorRefused as error:
            if error.code == "reply_signing_key_unknown":
                return None
            raise
        finally:
            _STATE_SAVES.drain()

    def _backoff(self, attempt):
        ceiling = min(BACKOFF_LAST_MS, 2 * BACKOFF_FIRST_MS * 2 ** (attempt - 1))
        # Rounded half up, as JavaScript's Math.round rounds.
        return math.floor(ceiling / 2 + (self._random() * ceiling) / 2 + 0.5)


def _operation_method(operation_id):
    """The method of one operation: its call, by its operationId."""

    def method(self, /, *, credential=_UNSET, answered=None, **inputs):
        return self.call(operation_id, credential=credential, answered=answered, **inputs)

    method.__name__ = python_name(operation_id)
    method.__qualname__ = f"GenesysBrain.{method.__name__}"
    operation = OPERATIONS[operation_id]
    method.__doc__ = f"{operation['summary']} ({operation_id}: {operation['method']} {operation['path']})\n\nNext step: {operation['nextStep']}"
    return method


def _operation_methods():
    """The methods of the client, one an operation of the table, each set on the class: the table's operations by their Python names.
    A table whose input takes a call's own keyword, or whose operation takes a name the client has, is refused here."""
    methods = {}
    for operation_id, operation in OPERATIONS.items():
        for entry in operation["inputs"]:
            if entry["python"] in _CALL_OPTIONS:
                raise RuntimeError(f"{operation_id}'s input {entry['python']} takes the name of a call's own keyword")
        name = python_name(operation_id)
        if hasattr(GenesysBrain, name) or name in methods:
            raise RuntimeError(f"{operation_id} is {name}, a name the client already has")
        methods[name] = operation_id
        setattr(GenesysBrain, name, _operation_method(operation_id))
    return methods


# The client's methods of the table, by their names: each its operation's call.
OPERATION_METHODS = _operation_methods()

# The values a caller makes and hands the client -- a credential and its bearer, a transport's request and answer, a document's page and
# version, the rereads it shares --, a keyword they do not take refused by its place as the client's own methods refuse one.
for _made in (Credential, Secret, TransportRequest, TransportAnswer, DocumentPage, DocumentVersion, SharedRereads):
    _made.__init__ = _by_place(_made.__name__)(_made.__init__)
del _made

__all__ = [
    "BACKOFF_FIRST_MS", "BACKOFF_LAST_MS", "MAX_RETRY_AFTER_MS", "OPERATION_METHODS", "Credential", "GenesysBrain", "TransportAnswer", "TransportRequest", "connect_problem",
    "fields_refused", "merged_anchor_state", "python_name", "urllib_transport",
]
