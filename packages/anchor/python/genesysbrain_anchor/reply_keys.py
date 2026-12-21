"""The reply-signing keys a client holds, by kid, in Python: the twin of packages/anchor/src/replyKeys.ts.

A kid not held usable is what a rotation looks like: the client rereads the certificates through its caller's fetch, synchronous
here, and takes the key, or refuses with reply_signing_key_unknown. Lookups that miss while a reread runs wait for it, its outcome
theirs and gone with them, a failure among it raised as it is; after one, a miss rereads again only past REREAD_INTERVAL_S of the
caller's clock, or at once on a clock set back before it, so a run of forged heads costs one fetch. The clients of one process share
their rereads (SharedRereads), each taking what was read against its own anchor and state. A certificate read before its start is
held, PENDING_LIMIT at most, and weighed at its start. No fetch for a kid of no kid's shape; a fetch's failure, and a document that is
not one (a TypeError), start no interval. No module logs.
"""

import math
import threading
from concurrent.futures import Future

from .gbkey import AnchorRefused, is_kid, parse_certificate, refuse
from .verify import UnraisedState, accept_revocation, check_now, verify_certificate

_REPLY_USE = "reply-sign-p256"
# The least time between two rereads a lookup's miss makes, in seconds of the caller's clock: a failed one, and an add, start none.
REREAD_INTERVAL_S = 60
# The most certificates read before their start a directory holds: those that start first.
PENDING_LIMIT = 4


def _check_document(document):
    if not isinstance(document, dict) or not isinstance(document.get("certificates"), list) or not isinstance(document.get("rootRevocations", []), list):
        raise TypeError("a certificate document holds a list of certificates, and a list of revocations or none")


class SharedRereads:
    """The rereads the directories of one process's clients of one core share, so that a run of forged heads across them costs one
    fetch: the reread running now, whose outcome, a failure among it, is the lookups' that wait for it and goes with them; when the last
    that answered started, and the document it read, which each directory takes for itself."""

    def __init__(self):
        self.lock = threading.Lock()
        self.reading = None
        self.read_at = None
        self.document = None


class ReplyKeyDirectory:
    """The verified reply-signing keys of one client, by kid, and its rereads of the certificates on a kid it does not hold.
    `fetch` returns the document served at GET /v1/masker/certificates; `take(document, now)` takes what a reread brought, its own
    add unless given; `lock` is held while it takes a document, its owner's taking among it."""

    def __init__(self, anchor, state, env, fetch, rereads=None, take=None):
        self._anchor = anchor
        self._state = state
        self._env = env
        self._fetch = fetch
        self._keys = {}
        self._pending = {}
        self._next_start = math.inf
        self._shared = SharedRereads() if rereads is None else rereads
        self._take = self.add if take is None else take
        self._added = None
        self._taken = None
        self.lock = threading.RLock()

    def add(self, document, now):
        """A document's revocations accepted and its certificates verified at `now`, as reply-signing keys of this client's environment:
        the kids it added, sorted. What the verifier refuses is skipped; one refused only as not yet valid is held to its start."""
        check_now(now)
        _check_document(document)
        with self.lock:
            for revocation in document.get("rootRevocations", ()):
                try:
                    accept_revocation(self._anchor, self._state, revocation)
                except AnchorRefused:
                    pass
            added = set()
            for certificate in document["certificates"]:
                try:
                    key = verify_certificate(self._anchor, self._state, certificate, env=self._env, use=_REPLY_USE, now=now)
                except AnchorRefused as error:
                    if error.code == "anchor_not_yet_valid":
                        self._hold(certificate)
                    continue
                self._keys[key.kid] = key
                self._pending.pop(key.kid, None)
                added.add(key.kid)
            return sorted(added)

    def resolve(self, kid, now):
        """The reply-signing key of `kid`, usable at `now`, the certificates held whose start came taken first: one held, with no
        fetch; else after the reread running now, or a new one where the last started REREAD_INTERVAL_S ago or more, or after `now`, the
        key among what the last read; else AnchorRefused reply_signing_key_unknown."""
        check_now(now)
        if not is_kid(kid):
            refuse("reply_signing_key_unknown", "the head names no kid")
        self._take_shared(now)
        if now >= self._next_start:
            with self.lock:
                self._weigh(now)
        held = self._usable(kid, now)
        if held is not None:
            return held
        shared = self._shared
        with shared.lock:
            reading = shared.reading
            mine = reading is None and (shared.read_at is None or now - shared.read_at >= REREAD_INTERVAL_S or now < shared.read_at)
            if mine:
                reading = shared.reading = Future()
        if mine:
            self._reread(reading, now)
        if reading is not None:
            try:
                reading.result()
            finally:
                # The reread's outcome, its failure among it, held for the lookups that waited for it alone.
                reading = None
        self._take_shared(now)
        held = self._usable(kid, now)
        if held is None:
            refuse("reply_signing_key_unknown", f"{kid} is none of the {len(self._keys)} reply-signing keys verified, the certificates read at {shared.read_at}")
        return held

    def _take_shared(self, now):
        """What the rereads this client shares last read, its own or another client's, taken once before a lookup and after a reread,
        against this client's own anchor and state: so that a hit takes a rotation another verified, and a miss a certificate another held.
        The lock is passed only for a document taken whole, never for one another thread of this client is taking still, nor for one whose
        take raised -- a store's load that failed, an interrupt --, which the next lookup takes again, so that no floor it raises is left."""
        if self._shared.document is None or self._shared.document is self._taken:
            return
        with self.lock:
            document = self._shared.document
            if document is not None and document is not self._added:
                # Marked before its take, so that a lookup the take makes itself takes nothing again.
                self._added = document
                try:
                    self._take(document, now)
                except BaseException:
                    self._added = None
                    raise
                self._taken = document

    def _reread(self, reading, now):
        """One reread at `now`: the document, held to its form, shared, and its start the last reread's; or its failure, for the
        lookups that wait on `reading` alone. The slot freed either way."""
        shared = self._shared
        try:
            document = self._fetch()
            _check_document(document)
        except BaseException as error:
            with shared.lock:
                shared.reading = None
            reading.set_exception(error)
            # This frame, which the failure's traceback holds, holds the future no more: so no cycle keeps the failure past its lookups.
            del reading
            return
        with shared.lock:
            shared.reading = None
            shared.read_at = now
            shared.document = document
        reading.set_result(document)

    def _hold(self, certificate):
        """A certificate read before its start, held where every other check admits it at that start, the state left as it is."""
        body = parse_certificate(certificate).body
        try:
            verify_certificate(self._anchor, UnraisedState(self._state), certificate, env=self._env, use=_REPLY_USE, now=body["nbf"])
        except AnchorRefused:
            return
        self._pending[body["kid"]] = (certificate, body["nbf"])
        self._next_start = min(self._next_start, body["nbf"])
        if len(self._pending) > PENDING_LIMIT:
            del self._pending[max(self._pending, key=lambda kid: (self._pending[kid][1], kid))]

    def _weigh(self, now):
        """The certificates held whose start came by `now`, taken against the state and the revocations of this moment, or let go; held again
        where their take raised, so that the next lookup weighs them again and no floor one raises is left."""
        due = {kid: held for kid, held in self._pending.items() if held[1] <= now}
        self._next_start = min((nbf for _, nbf in self._pending.values() if nbf > now), default=math.inf)
        if not due:
            return
        for kid in due:
            del self._pending[kid]
        try:
            self._take({"certificates": [certificate for certificate, _ in due.values()]}, now)
        except BaseException:
            self._pending.update(due)
            self._next_start = min(self._next_start, *(nbf for _, nbf in due.values()))
            raise

    def _usable(self, kid, now):
        key = self._keys.get(kid)
        if key is None or now < key.nbf or now >= key.exp:
            return None
        if key.issuer in self._anchor.revoked or self._state.is_revoked(key.issuer):
            return None
        slot = f"{key.env}/{key.use}"
        if key.ver < max(self._anchor.floors.get(slot, 0), self._state.min_ver_seen(slot)):
            return None
        return key
