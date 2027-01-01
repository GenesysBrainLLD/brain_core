"""A document ingested page by page, in Python: the twin of packages/client/src/document.ts, synchronous, its transport, its wait and
its clock the caller's, so that nothing here sleeps or reads the time. One sealed envelope a page, on the sealed ingest route, in the
pages' order, each sealed when it is sent and again for each attempt. A page is never split, for the core keeps the newer of two
envelopes of one page; every page is read before any is sealed, so that no page past MAX_CONTENT_UNITS (UTF-16 code units, as
TypeScript counts a string's length, never len()) and none holding a NUL or a surrogate (a Python str holds one only unpaired) leaves
a document half sent. A page keeps its memory id and its Idempotency-Key across its attempts, so that an attempt after a lost answer
is the same request; what an answer leads to is read off its status and the problem's retryable and action, never off a list of
codes. docs/architecture/formats/client.md is the normative text ("A document, page by page", "A memory id"), and both twins are held to the
`document` part of packages/client/vectors.json."""

import dataclasses
import math
import re
import secrets
import uuid
from dataclasses import dataclass
from typing import NamedTuple

from genesysbrain_anchor.gbkey import canonical_json

from .envelope import seal_envelope
from .formats import CLIENT_MEMORY_ID, IDEMPOTENCY_KEY, at_place, htu_of
from .proofs import envelope_proof

MAX_CONTENT_UNITS = 20000
"""The longest content a page holds, in UTF-16 code units: the masker's bound (packages/masker-wire/src/index.ts, MAX_CONTENT_UNITS),
which the vectors hold this constant to."""

MAX_PAGE_NUMBER = 2147483647
"""The largest page number the core's column holds: a page past it is refused there."""

MAX_PAGE_LIST_RUNS = 256
"""The most runs of pages a version's list holds (packages/masker-wire/src/index.ts, MAX_PAGE_LIST_RUNS), which the vectors hold this
constant to: a document sent whole in more runs is refused before anything is sent."""

PAGE_LIST_MAX_CHARACTERS = MAX_PAGE_LIST_RUNS * 21 + MAX_PAGE_LIST_RUNS - 1
"""The longest list of MAX_PAGE_LIST_RUNS runs: each two page numbers of ten digits and a hyphen, a comma between two. A text past it
is refused on its length, never split."""

DEFAULT_MAX_ATTEMPTS = 5
"""The most sends of one page, its first among them, unless the caller sets another budget."""

DEFAULT_RETRY_DELAY_MS = 1000
"""The wait before a retry whose answer carries no Retry-After in whole seconds, in milliseconds, unless the caller sets another."""

SPEAKERS = ("person", "agent")
"""Who a write says spoke (packages/masker-wire/src/edge.ts, SPEAKERS): what a document's pages may declare, every page alike."""

SOURCES = ("document", "said")
"""What a write says it is (packages/masker-wire/src/edge.ts, SOURCES): what a document's pages may declare, every page alike."""

WHITE_SPACE = (
    0x0009, 0x000A, 0x000B, 0x000C, 0x000D, 0x0020, 0x0085, 0x00A0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
    0x2007, 0x2008, 0x2009, 0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000,
)
"""Unicode's White_Space, its 25 code points: a page of these alone, or of no character, is empty, and is sent with the empty content.
A set of its own, never str.isspace(), which takes the separators U+001C to U+001F too: the two clients read one set, the vectors'."""

PDF_DOCUMENT_ID = re.compile(r"pdf_[a-f0-9]{16}")
DOCUMENT_VERSION = re.compile(r"[a-f0-9]{32}")
"""A version's id, read whole (fullmatch): 16 random bytes in lowercase hex."""
MEMORY_ID = re.compile(r"[a-f0-9]{32}")
"""A memory id of either form, read whole (fullmatch): 32 lowercase hex -- the twin of masker-wire's MEMORY_ID."""
# A run of a list, matched whole on a part of a text the length bound already holds: no nested quantifier, so that it fails by the eleventh
# digit, and [0-9], never a digit of another script, which int() would read (the vectors' page lists).
_RUN = re.compile(r"([1-9][0-9]{0,9})(?:-([1-9][0-9]{0,9}))?")
_DELAY_SECONDS = re.compile(r"[0-9]+")
_UNSTORABLE = re.compile("[%s%s-%s]" % (chr(0), chr(0xD800), chr(0xDFFF)))
_SPACES_AND_TABS = " " + chr(9)
_MAX_SAFE_INTEGER = 2**53 - 1
_WHITE = frozenset(WHITE_SPACE)


def _empty(text):
    """Whether a page is empty: no character, or white space alone (WHITE_SPACE), read a code point at a time."""
    return all(ord(character) in _WHITE for character in text)


def content_units(text):
    """A text's length in UTF-16 code units, as the masker and TypeScript count it: two for a character outside the BMP."""
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def new_document_id():
    """A new document id, pdf_ and 8 random bytes in lowercase hex: never derived from the document's name or content, which the core
    holds in clear. A document keeps its id across its versions, so that a page supersedes the same page's earlier version."""
    return "pdf_" + secrets.token_hex(8)


def in_client_form(digits):
    """32 lowercase hex in a client's form, its first digit's top bit cleared and the rest as it is: a client's memory id from 16 random
    bytes in hex, as masker-wire's inClientForm makes it, held to the vectors' memoryIds. A ValueError for a text of another grammar."""
    if not isinstance(digits, str) or MEMORY_ID.fullmatch(digits) is None:
        raise ValueError("a memory id is 32 lowercase hex")
    return format(int(digits[0], 16) & 0x7, "x") + digits[1:]


def new_memory_id():
    """A new memory id, 16 random bytes in lowercase hex in a client's form (in_client_form), the one form a write binds: what a page, or
    the SDK's ingest, given none is sent with."""
    return in_client_form(secrets.token_hex(16))


def parse_page_list(text):
    """A version's list of pages read, its runs, each its first and its last page, both included, in their order; None when it is not
    one. The twin of masker-wire's parsePageList: its runs separated by commas, each a page's number or two joined by a hyphen, the first
    below the second; the runs increasing, apart by one page at least -- "1-3,5-8", never "1-3,4-8" nor "1-1" --, so that a set of pages
    has one spelling; each number of the page's grammar; MAX_PAGE_LIST_RUNS runs at most. Read on its length first, so that a text past
    the longest list is never split."""
    if not isinstance(text, str) or len(text) == 0 or len(text) > PAGE_LIST_MAX_CHARACTERS:
        return None
    parts = text.split(",")
    if len(parts) > MAX_PAGE_LIST_RUNS:
        return None
    runs = []
    after = 0
    for part in parts:
        run = _RUN.fullmatch(part)
        if run is None:
            return None
        first = int(run.group(1))
        last = first if run.group(2) is None else int(run.group(2))
        if last > MAX_PAGE_NUMBER or (run.group(2) is not None and last <= first) or (after > 0 and first <= after + 1):
            return None
        runs.append((first, last))
        after = last
    return tuple(runs)


def in_page_list(runs, page):
    """Whether a page is among a list's pages: a search of its runs, which are in their order. The twin of masker-wire's inPageList."""
    low, high = 0, len(runs) - 1
    while low <= high:
        middle = (low + high) // 2
        first, last = runs[middle]
        if page < first:
            high = middle - 1
        elif page > last:
            low = middle + 1
        else:
            return True
    return False


def page_list_of(pages):
    """The list of these pages, each a page's number and each past the one before, in its one spelling; None when they are none, or past
    MAX_PAGE_LIST_RUNS runs. The twin of masker-wire's pageListOf."""
    runs = []
    for page in pages:
        if runs and page == runs[-1][1] + 1:
            runs[-1][1] = page
        else:
            runs.append([page, page])
    if not runs or len(runs) > MAX_PAGE_LIST_RUNS:
        return None
    return ",".join(str(first) if first == last else f"{first}-{last}" for first, last in runs)


@dataclass(frozen=True)
class DocumentPage:
    """A page as the caller hands it when it gives more than its text: its number, from 1, the page before's plus one unless given;
    its memory id, 32 lowercase hex of a client's form, its first digit 0 to 7 (CLIENT_MEMORY_ID), and its Idempotency-Key, new and
    random unless given, as a resumption gives the ones an error named. A memory id of the reserved form, 8 to f, the core's own, is a
    ValueError before anything is sealed."""

    content: str
    number: int | None = None
    memory_id: str | None = None
    idempotency_key: str | None = None


_PAGE_MEMBERS = tuple(field.name for field in dataclasses.fields(DocumentPage))
_END_USER_NAMES = ("end_user", "endUser")


def _held(value):
    """A page's member as the client holds it: a str as the characters it holds, an int as its number, whatever a subclass prints."""
    if isinstance(value, str):
        return str.__str__(value)
    return int.__int__(value) if isinstance(value, int) and not isinstance(value, bool) else value


def _end_user_named(value):
    """The name under which a page, or its text, names an end user -- end_user or endUser, read as an attribute --, or None."""
    return next((name for name in _END_USER_NAMES if getattr(value, name, None) is not None), None)


def held_pages(pages):
    """A document's pages as the client holds them, each read once, before anything of the document is read or sent: a text as the
    characters it holds, a DocumentPage as its four members and nothing more of a subclass's. A page naming an end user -- a field, an
    attribute it inherits or a property's, on a DocumentPage, on its text or on a text of a subclass of str -- or another field is a
    ValueError, never dropped: no page of a document carries one; so are a page of no text nor DocumentPage, a mapping among them, pages
    that are no list nor tuple, and none."""
    if not isinstance(pages, (list, tuple)):
        raise ValueError("a document is one page at least")
    held = []
    for at, entry in enumerate(tuple(pages)):
        if isinstance(entry, DocumentPage):
            members = [getattr(entry, name) for name in _PAGE_MEMBERS]
            # A field of a subclass named by its place among the page's fields, never as written.
            stray = next((place for place, field in enumerate(dataclasses.fields(entry)) if field.name not in _PAGE_MEMBERS), None)
            if stray is not None:
                raise ValueError(f"ingest_document's page {at_place(at)}: its field {at_place(stray)}, is none a page takes")
            other = _end_user_named(entry) or _end_user_named(members[0])
            entry = None if other is not None else DocumentPage(*(_held(member) for member in members))
        elif isinstance(entry, str):
            other = _end_user_named(entry)
            entry = _held(entry)
        else:
            raise ValueError(f"ingest_document's page {at_place(at)}, is no text nor a DocumentPage")
        if other is not None:
            raise ValueError(f"a page of ingest_document takes no {other}")
        held.append(entry)
    if not held:
        raise ValueError("a document is one page at least")
    return tuple(held)


@dataclass(frozen=True)
class DocumentVersion:
    """A version of a document sent whole: its id, 32 lowercase hex, 16 random bytes the client mints for the version, and the list of
    its pages, as runs ("1-3,5-8"), in the one spelling parse_page_list reads. Every page of the version carries both, a resumption's
    among them: a stop names the version, and the resumption gives it back."""

    id: str
    pages: str


@dataclass(frozen=True)
class DocumentRequest:
    """A request as the caller's transport sends it: POST, to `target` at the origin the envelope's proof names; Content-Type,
    Authorization, Idempotency-Key, GB-Envelope-Proof and GB-Document-Page by their lowercase names, and GB-Pages-Follow on a page that
    others follow; the body the compact envelope."""

    method: str
    target: str
    headers: dict
    body: str


@dataclass(frozen=True)
class DocumentAnswer:
    """An answer as the caller's transport hands it back: its status, its headers, a mapping whose names are in any case, and its
    JSON body parsed, or None. A dict of the same three members is read as one."""

    status: int
    headers: dict
    body: object


@dataclass(frozen=True)
class PageIngested:
    """A page the core accepted: its job, whether that job was the first time's, the sends it took, and the document and the version its
    202 named it received into -- a version of 0 a page a newer one overtook --, None where the 202 named none."""

    number: int
    memory_id: str
    idempotency_key: str
    job_id: str
    repeated: bool
    attempts: int
    document_id: str | None = None
    version: int | None = None


@dataclass(frozen=True)
class DocumentIngested:
    """The pages the core accepted, in their order, and the version they carried: the one given or the one the client minted, None for
    a document not sent whole."""

    source_doc: str
    pages: tuple
    version: DocumentVersion | None


@dataclass(frozen=True)
class PageProblem:
    """Why the client refuses a page before it sends anything: too_long or unstorable_text, and its length in UTF-16 code units."""

    page: int
    reason: str
    units: int


_SAID = {
    "too_long": lambda p: f"page {p.page} is {p.units} UTF-16 code units, past the bound of {MAX_CONTENT_UNITS}",
    "unstorable_text": lambda p: f"page {p.page} holds text no row can hold, a NUL or an unpaired surrogate",
}


class PageUnsendable(Exception):
    """Pages the client refuses before it seals or sends any page of the document: nothing of it was sent, and what to do is the
    caller's. page, reason and units are the first's; pages every one, in the document's order; bound MAX_CONTENT_UNITS."""

    def __init__(self, pages):
        self.pages = tuple(pages)
        first = self.pages[0]
        self.page, self.reason, self.units, self.bound = first.page, first.reason, first.units, MAX_CONTENT_UNITS
        super().__init__("nothing of the document was sent: " + "; ".join(_SAID[p.reason](p) for p in self.pages))


class _Stop(NamedTuple):
    page: int
    memory_id: str
    idempotency_key: str
    attempts: int
    ingested: tuple
    version: DocumentVersion | None
    closes: str | None
    speaker: str | None
    source: str | None


class DocumentStopped(Exception):
    """The document stopped at a page: those before it accepted (`ingested`), those after it never sent, and the page not accepted as far
    as the client knows -- a page whose answer was lost, sent again with its number, memory id and key, is answered with the job of the
    first time. A resumption gives back `version` with whole=True, None for a document not sent whole, or `closes`, None for pages that
    close none, which the key's request holds in the page's payload."""

    def __init__(self, message, stop):
        super().__init__(message)
        # speaker and source: what every page declared, as the call gave them, None for none, which the resumption gives back.
        self.page, self.memory_id, self.idempotency_key, self.attempts, self.ingested, self.version, self.closes, self.speaker, self.source = stop


class PageRefused(DocumentStopped):
    """A page refused by an answer that is no acceptance, no retry and no reseal: its status and the problem's code, None when it
    named none, and open_version, the problem's openVersion, the id of the version open on the document that refused a page sent alone
    (409 version_open), None when the problem carries none of a version's grammar. Read off the answer, never off its code: the pages
    sent again from this one with closes that id close the version."""

    def __init__(self, stop, status, code, open_version=None):
        opened = "" if open_version is None else f", version {open_version} open on its document"
        super().__init__(f"page {stop.page} was refused: {status} {code if code is not None else '(no code)'}{opened}", stop)
        self.status, self.code, self.open_version = status, code, open_version


class PageAttemptsSpent(DocumentStopped):
    """A page whose budget of attempts was spent on retries and reseals: the last answer's status and code."""

    def __init__(self, stop, status, code):
        super().__init__(f"page {stop.page} spent its {stop.attempts} attempts, the last answered {status} {code if code is not None else '(no code)'}", stop)
        self.status, self.code = status, code


class _Planned(NamedTuple):
    number: int
    content: str
    memory_id: str
    idempotency_key: str


class _Next(NamedTuple):
    kind: str
    code: str | None = None
    job_id: str | None = None
    repeated: bool = False
    wait_ms: int | None = None
    open_version: str | None = None
    document_id: str | None = None
    version: int | None = None


def _whole(value):
    return isinstance(value, int) and not isinstance(value, bool) and -_MAX_SAFE_INTEGER <= value <= _MAX_SAFE_INTEGER


def _planned(pages):
    """The pages with their numbers, memory ids and keys, each held to its grammar, a memory id to a client's form: a request of another
    shape is a ValueError, before anything is sealed."""
    pages = held_pages(pages)
    out = []
    previous = 0
    for entry in pages:
        page = DocumentPage(entry) if isinstance(entry, str) else entry
        if not isinstance(page.content, str):
            raise ValueError(f"the page after page {previous} is no text, nor a DocumentPage with its text in content")
        number = previous + 1 if page.number is None else page.number
        if not _whole(number) or number <= previous or number > MAX_PAGE_NUMBER:
            raise ValueError(f"the page after page {previous} is numbered off its form: a page's number is whole, past the one before, at most {MAX_PAGE_NUMBER}")
        memory_id = new_memory_id() if page.memory_id is None else page.memory_id
        if not isinstance(memory_id, str) or CLIENT_MEMORY_ID.fullmatch(memory_id) is None:
            raise ValueError(f"page {number}: a memory id is 32 lowercase hex, its first digit 0 to 7, a client's form")
        key = str(uuid.uuid4()) if page.idempotency_key is None else page.idempotency_key
        if not isinstance(key, str) or IDEMPOTENCY_KEY.fullmatch(key) is None:
            raise ValueError(f"page {number}: an idempotency key is a lowercase UUIDv4, unquoted")
        out.append(_Planned(number, "" if _empty(page.content) else page.content, memory_id, key))
        previous = number
    if len({p.memory_id for p in out}) != len(out):
        raise ValueError("two pages hold one memory id")
    if len({p.idempotency_key for p in out}) != len(out):
        raise ValueError("two pages hold one idempotency key")
    return out


def _version_gap(version, runs, numbers):
    """What keeps the pages given from being a version's pages from the first one given to the list's end, or None: a page given outside
    the list, a page of the list skipped between two pages given, or the pages given ending before the list's last. Read run by run --
    each page by the list's own search, in_page_list, the page after it off its run --, never page by page: a list of one run may hold
    two billion pages."""
    run, previous = 0, 0
    for number in numbers:
        if not in_page_list(runs, number):
            return f"page {number} is not among the pages of its version, {version.pages}"
        if previous > 0:
            # The list's page after the page before: the next number within its run, or the next run's first. The page before is in the
            # list and the pages given increase, so its run is found by walking the runs once; and it is not the list's last, for the
            # page given after it is in the list and past it.
            while runs[run][1] < previous:
                run += 1
            after = previous + 1 if previous < runs[run][1] else runs[run + 1][0]
            if number != after:
                return f"page {after} of its version, {version.pages}, is skipped between page {previous} and page {number}"
        previous = number
    last = runs[-1][1]
    return None if previous == last else f"the pages given end at page {previous}, before the last page of their version, {version.pages}"


def _runs_of(numbers):
    """How many runs of consecutive numbers the pages given make: each page not the one before's plus one starts one."""
    return sum(1 for i, number in enumerate(numbers) if i == 0 or number != numbers[i - 1] + 1)


def _version(whole, given, planned):
    """The version the pages carry, held to its grammar: a request of another shape is a ValueError, before anything is sealed. The
    version given when it resumes one; a new one for a document sent whole, its id minted and its list the pages given; None for a
    document not sent whole."""
    numbers = [page.number for page in planned]
    if given is not None:
        if not whole:
            raise ValueError("a version is given only with whole=True, to resume the version of a document sent whole that a stop named")
        if not isinstance(given, DocumentVersion):
            raise ValueError("a version is a DocumentVersion, its id and its pages, as a stop names it")
        if not isinstance(given.id, str) or DOCUMENT_VERSION.fullmatch(given.id) is None:
            raise ValueError("a version's id is 32 lowercase hex")
        runs = parse_page_list(given.pages)
        if runs is None:
            raise ValueError(f"a version's pages are a list of runs, 1-3,5-8, in its one spelling, {MAX_PAGE_LIST_RUNS} runs at most")
        gap = _version_gap(given, runs, numbers)
        if gap is not None:
            raise ValueError(f"{gap}: with a version, the pages given are its own from the first one given to its last, none skipped, each given its number past a gap")
        return given
    if not whole:
        return None
    pages = page_list_of(numbers)
    if pages is None:
        raise ValueError(
            f"a document sent whole lists its pages in {MAX_PAGE_LIST_RUNS} runs of consecutive numbers at most, and the pages given make {_runs_of(numbers)}: "
            "the pages missing between them, sent empty, join the runs"
        )
    return DocumentVersion(secrets.token_hex(16), pages)


def _closes(whole, version, given):
    """The version the pages close, held to its grammar: a request of another shape is a ValueError, before anything is sealed. None
    when none is given; only for pages sent alone, never with whole nor with a version; a version's id, 32 lowercase hex."""
    if given is None:
        return None
    if whole or version is not None:
        raise ValueError("closes is given only with pages sent alone, never with whole=True nor with a version")
    if not isinstance(given, str) or DOCUMENT_VERSION.fullmatch(given) is None:
        raise ValueError("closes is a version's id, 32 lowercase hex")
    return given


def _pages_follow(whole, given):
    """Whether the last page given says that others follow it, held to its form: only for pages sent alone, never with whole, whose
    pages name their list."""
    follow = False if given is None else given
    if not isinstance(follow, bool):
        raise ValueError("pages_follow is True or False")
    if follow and whole:
        raise ValueError("pages_follow is given only with pages sent alone, never with whole=True")
    return follow


def _problems(planned):
    """Every page the client refuses before it sends anything, in their order: past the bound first, then text no row can hold. An
    empty page is sent."""
    problems = []
    for page in planned:
        units = content_units(page.content)
        if units > MAX_CONTENT_UNITS:
            reason = "too_long"
        elif _UNSTORABLE.search(page.content) is not None:
            reason = "unstorable_text"
        else:
            continue
        problems.append(PageProblem(page.number, reason, units))
    return problems


def _header(headers, name):
    """A header's value by its name in any case, the first one of that name; None when none."""
    if headers is None or not hasattr(headers, "items"):
        return None
    for key, value in headers.items():
        if isinstance(key, str) and key.lower() == name:
            return value
    return None


def _retry_delay_ms(headers, fallback):
    """The wait a retryable answer asks for: its Retry-After in whole seconds, spaces and tabs around it aside; any other form, or
    none, the default."""
    value = _header(headers, "retry-after")
    if not isinstance(value, str):
        return fallback
    seconds = value.strip(_SPACES_AND_TABS)
    return int(seconds) * 1000 if _DELAY_SECONDS.fullmatch(seconds) is not None else fallback


def _members(answer):
    """An answer's status, headers and body: a DocumentAnswer's, or a dict's of the same names."""
    if isinstance(answer, dict):
        return answer.get("status"), answer.get("headers"), answer.get("body")
    return getattr(answer, "status", None), getattr(answer, "headers", None), getattr(answer, "body", None)


def _next(status, headers, body, fallback_ms):
    """What an answer leads to, by its status and the problem's members, never by its code: a 202 with its job, retryable, reseal, or
    refused, with the version the problem names open on the document when it names one of a version's grammar."""
    body = body if isinstance(body, dict) else {}
    code = body.get("code") if isinstance(body.get("code"), str) else None
    # The document and the version received, both or neither, as the 202's contract binds them: one alone, or one the client cannot read,
    # makes no acceptance, as a job it cannot read does not.
    named = "documentId" in body or "version" in body
    received = isinstance(body.get("documentId"), str) and _whole(body.get("version")) and body["version"] >= 0
    if status == 202 and isinstance(body.get("jobId"), str) and received == named:
        return _Next("accepted", job_id=body["jobId"], repeated=body.get("repeated") is True,
                     document_id=body["documentId"] if received else None, version=body["version"] if received else None)
    if body.get("retryable") is True:
        return _Next("retry", code=code, wait_ms=_retry_delay_ms(headers, fallback_ms))
    if body.get("action") == "reseal":
        return _Next("reseal", code=code)
    open_version = body.get("openVersion")
    open_version = open_version if isinstance(open_version, str) and DOCUMENT_VERSION.fullmatch(open_version) is not None else None
    return _Next("refused", code=code, open_version=open_version)


def _page_payload(members, publish, declared):
    """A page's payload, its canonical JSON; a published document's with "publishToSpace":true where its name sorts, after the
    provenance and before the declared source and speaker: canonical_json holds no boolean, and these are the bytes a canonical writer of
    true writes (docs/architecture/formats/client.md, "A document, page by page")."""
    written = canonical_json(declared)[1:-1]
    return canonical_json(members)[:-1] + (',"publishToSpace":true' if publish else "") + ("," + written if written else "") + "}"


def ingest_document(*, origin, project_id, space_id, bearer, client_key, ingress_key, source_doc, pages, send, wait, now, max_attempts=None, retry_delay_ms=None, whole=False,
                    version=None, closes=None, publish_to_space=False, speaker=None, source=None, pages_follow=False):
    """A document ingested page by page, the twin of ingestDocument in packages/client/src/document.ts, whose DocumentIngest says each
    argument, here in snake_case; send may answer a dict of a DocumentAnswer's three members. What the client can refuse is refused before
    anything is sealed -- PageUnsendable, or a ValueError for a request of another shape --, and a refusal or a spent budget stops the
    document where a resumption takes it back (PageRefused, PageAttemptsSpent). Returns a DocumentIngested; the vectors' `document` part
    holds every case, as the TypeScript twin's."""
    project_id, space_id = (str.__str__(value) if isinstance(value, str) else value for value in (project_id, space_id))
    # The target and every page's envelope name the project and the Space by the characters they hold, whatever a subclass of str
    # would print: the same two, which the sealer holds to their forms.
    target = f"/v1/projects/{project_id}/spaces/{space_id}/memories"
    htu_of(origin, target)
    if not isinstance(source_doc, str) or PDF_DOCUMENT_ID.fullmatch(source_doc) is None:
        raise ValueError("a document id is pdf_ and 16 lowercase hex")
    max_attempts = DEFAULT_MAX_ATTEMPTS if max_attempts is None else max_attempts
    if not _whole(max_attempts) or max_attempts < 1:
        raise ValueError("the budget of attempts is a whole number from 1")
    retry_delay_ms = DEFAULT_RETRY_DELAY_MS if retry_delay_ms is None else retry_delay_ms
    if not _whole(retry_delay_ms) or retry_delay_ms < 0:
        raise ValueError("the default wait is a whole number of milliseconds")
    whole = False if whole is None else whole
    if not isinstance(whole, bool):
        raise ValueError("whole is True or False")
    # The writer's option to publish the document to its Space, as one memory's ingest asks it: every page's payload then carries
    # "publishToSpace": True, for the core holds a document to the publication its pages ask, all alike. False unless given (None is False).
    publish_to_space = False if publish_to_space is None else publish_to_space
    if not isinstance(publish_to_space, bool):
        raise ValueError("publish_to_space is True or False")
    # Who spoke the pages and what they are, as one memory's ingest declares them, each held as the characters it holds: every page's
    # payload carries each given, for the core refuses a page that declares otherwise than its version's. None, the door's default.
    speaker, source = (str.__str__(value) if isinstance(value, str) else value for value in (speaker, source))
    if speaker is not None and (not isinstance(speaker, str) or speaker not in SPEAKERS):
        raise ValueError("speaker is " + " or ".join(SPEAKERS))
    if source is not None and (not isinstance(source, str) or source not in SOURCES):
        raise ValueError("source is " + " or ".join(SOURCES))
    closes = _closes(whole, version, closes)
    pages_follow = _pages_follow(whole, pages_follow)
    planned = _planned(pages)
    version = _version(whole, version, planned)
    problems = _problems(planned)
    if problems:
        raise PageUnsendable(problems)
    # What a document sent whole adds to each page's provenance: its version's list of pages and its id, the same on every page; and
    # what pages sent alone that close a version add: its id, the same on every page.
    versioned = {} if version is None else {"pages": version.pages, "version": version.id}
    closing = {} if closes is None else {"closes": closes}
    declared = {**({} if speaker is None else {"speaker": speaker}), **({} if source is None else {"source": source})}

    ingested = []
    for page in planned:
        payload = _page_payload({
            "memoryId": page.memory_id, "content": page.content,
            "provenance": {"sourceDoc": source_doc, "pageNumber": str(page.number), "docType": "pdf", **versioned, **closing},
        }, publish_to_space, declared)
        attempts = 0
        while True:
            attempts += 1
            envelope = seal_envelope({
                "ingress_key": ingress_key, "workspace": project_id, "spaces": [space_id], "bearer": bearer, "operation": "ingest",
                "consent": {"mode": "masked"}, "iat": math.floor(now() / 1000), "idempotency_key": page.idempotency_key, "payload": payload,
            })
            # The page named in clear as its provenance names it, its document, its number and its version's id: the core masks it in its
            # document's session (docs/architecture/formats/client.md). And, of pages sent alone, whether others follow it: a hint of when
            # the brief is asked for, which no seal and no proof covers.
            headers = {
                "content-type": "application/jose", "authorization": f"Bearer {bearer}", "idempotency-key": page.idempotency_key,
                "gb-envelope-proof": envelope_proof(client_key, envelope, origin, target),
                "gb-document-page": f"{source_doc}/{page.number}" + ("" if version is None else f"/{version.id}"),
                **({"gb-pages-follow": "true"} if version is None and (pages_follow or page is not planned[-1]) else {}),
            }
            stop = _Stop(page.number, page.memory_id, page.idempotency_key, attempts, tuple(ingested), version, closes, speaker, source)
            try:
                answer = send(DocumentRequest("POST", target, headers, envelope))
            except Exception as error:
                raise DocumentStopped(f"page {page.number}: its request failed, and no answer was read", stop) from error
            status, answer_headers, body = _members(answer)
            if not isinstance(status, int) or isinstance(status, bool):
                raise DocumentStopped(f"page {page.number}: the transport answered no status", stop) from TypeError("an answer is its status, its headers and its body")
            next_ = _next(status, answer_headers, body, retry_delay_ms)
            if next_.kind == "accepted":
                ingested.append(PageIngested(page.number, page.memory_id, page.idempotency_key, next_.job_id, next_.repeated, attempts, next_.document_id, next_.version))
                break
            if next_.kind == "refused":
                raise PageRefused(stop, status, next_.code, next_.open_version)
            if attempts >= max_attempts:
                raise PageAttemptsSpent(stop, status, next_.code)
            if next_.kind == "retry":
                try:
                    wait(next_.wait_ms)
                except Exception as error:
                    raise DocumentStopped(f"page {page.number}: the wait before its retry failed", stop) from error
    return DocumentIngested(source_doc, tuple(ingested), version)


__all__ = [
    "CLIENT_MEMORY_ID", "DEFAULT_MAX_ATTEMPTS", "DEFAULT_RETRY_DELAY_MS", "DOCUMENT_VERSION", "MAX_CONTENT_UNITS", "MAX_PAGE_LIST_RUNS", "MAX_PAGE_NUMBER", "MEMORY_ID",
    "PAGE_LIST_MAX_CHARACTERS", "PDF_DOCUMENT_ID", "SOURCES", "SPEAKERS", "WHITE_SPACE", "DocumentAnswer", "DocumentIngested", "DocumentPage", "DocumentRequest", "DocumentStopped",
    "DocumentVersion", "PageAttemptsSpent", "PageIngested", "PageProblem", "PageRefused", "PageUnsendable", "content_units", "held_pages", "in_client_form", "in_page_list",
    "ingest_document", "new_document_id", "new_memory_id", "page_list_of", "parse_page_list",
]
