"""The account service's operations in the Python SDK, `client.account.projects.list(account=...)`: the twin of packages/sdk/src/account.ts.
Each is called from the table the service's own document gives (account_generated.py), none written by hand. Where the service answers is
the installation's to say, in the core's description (getSurface, x-gb-accounts); one that names none has no account service, and nothing
is called. A call carries the account token alone, never a credential of the core's, and no proof. AN ANSWER IS HELD TO WHAT THE CLIENT
READS OF IT -- an object, a page's items and next, a secret's text --, never to its schema whole: the service ships apart from the clients,
and may add to what it says."""

import re
import types

from genesysbrain_client.formats import at_place, member_order

from .account_generated import ACCOUNT_GROUPS, ACCOUNT_OPERATIONS, ACCOUNT_SCHEMAS
from .client import (
    _BEARER, _SELF, MAX_RETRY_AFTER_MS, TransportRequest, _answer_json, _by_place, _json_text, _off_callable, _off_form, _read_answer, _retry_after_ms, _reveal, _string_of,
    _transport_failed, _uri_component, parse_json,
)
from .errors import GenesysBrainError, refused_here
from .generated import CLIENT_STEPS
from .secret import Secret, know_secret
from .validate import resolver_of, validate

_RESOLVE = resolver_of({"components": {"schemas": ACCOUNT_SCHEMAS}})
# A credential of the core's by its prefix, which is never sent to the account service: all but a management key's, gbm_.
_CORES_OWN = re.compile("gb(?!m_)[a-z]_")
# An error's code and a request's id, of the service's forms: any other text of a peer's is not carried as one.
_CODE = re.compile("[a-z][a-z0-9_]{0,63}")
_REQUEST_ID = re.compile("[A-Za-z0-9_=-]{1,255}")
_ADDRESS = re.compile(r"(?P<scheme>https?)://(?P<host>[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::(?P<port>[0-9]{1,5}))?(?P<path>/[^?#\s\\]*)?")
_LOOPBACK = re.compile(r"localhost|\[::1\]|127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}")
_PATH_INPUT = re.compile("[{]([a-z_]+)[}]")


def account_address_problem(address):
    """Why a client sends no credential to `address`, or None: https, or http to this machine's loopback; no user, query or fragment."""
    read = _ADDRESS.fullmatch(address) if isinstance(address, str) else None
    if read is None or int(read.group("port") or 0) > 65535:
        return "an address is https://host[:port][/path], with no user, query or fragment"
    return "http reaches this machine's loopback alone" if read.group("scheme") == "http" and _LOOPBACK.fullmatch(read.group("host")) is None else None


def held_account_token(token):
    """The account token a client is made with, held to its form and never quoted; None is none."""
    if token is not None and not isinstance(token, (str, Secret)) and not callable(token):
        raise _off_form("an account token is a string, a Secret, or a function that gives one")
    return token


class AccountClient:
    """The operations of the installation's account service, each a function of its group (`projects.list`, `management_keys.create`), its
    inputs keywords by the table's names, a keyword of Python's with a last underscore (`from_`); `call(operation_id, ...)` by its id."""

    def __init__(self, token, describe, transport, sleep, retries, backoff):
        self._token, self._describe, self._transport, self._sleep, self._retries, self._backoff = token, describe, transport, sleep, retries, backoff
        self._address = None
        for group, names in ACCOUNT_GROUPS.items():
            setattr(self, group, types.SimpleNamespace(**{name: self._function(group, name, operation_id) for name, operation_id in names.items()}))

    def _function(self, group, name, operation_id):
        def function(*, answered=None, **inputs):
            return self.call(operation_id, answered=answered, **inputs)

        operation = ACCOUNT_OPERATIONS[operation_id]
        function.__name__ = name
        function.__qualname__ = f"AccountClient.{group}.{name}"
        function.__doc__ = f"{operation['summary']} ({operation['method']} {operation['path']})"
        return function

    @_by_place("address")
    def address(self):
        """The address of the installation's account service, which a person's sign-in names as its resource: read once a client,
        `account_service_none` where there is none."""
        if self._address is None:
            accounts = self._describe().get("x-gb-accounts")
            if accounts is None:
                raise refused_here("account_service_none", "none", "The installation has no account service", "the core's description names none")
            address = accounts.get("url") if isinstance(accounts, dict) else None
            problem = account_address_problem(address)
            if problem is not None:
                raise refused_here("response_invalid", "none", "The account service's address is none a client calls", problem, next_step=CLIENT_STEPS["account_address_off"])
            self._address = address
        return self._address

    def call(self, operation_id, /, *, answered=None, **inputs):
        """One operation, by its id: its inputs held to their declared forms, then its request, sent again where that is safe. `answered(status,
        headers)` is told the status and the headers, by their lowercase names, of the answer the call ends on."""
        operation = _operation_of(operation_id)
        if _off_callable(answered):
            raise _off_form("a call's answered is a function")
        values = _inputs_of(operation, inputs)
        # A token that is off, or none, is refused before anything is asked of the core; one a function gives is asked for each request.
        if not callable(self._token):
            _bearer_of(self._token)
        url = self.address().rstrip("/") + _target_of(operation, values)
        body = None
        if operation["body"]:
            body = _json_text({entry["name"]: values[entry["name"]] for entry in operation["inputs"] if entry["in"] == "body" and entry["name"] in values}).encode("utf-8")
        attempt = 0
        while True:
            attempt += 1
            bearer = _bearer_of(self._token() if callable(self._token) else self._token)
            headers = {"accept": "application/json", "authorization": f"Bearer {bearer}", "user-agent": _SELF}
            if body is not None:
                headers["content-type"] = "application/json"
            try:
                answer = _read_answer(self._transport(TransportRequest(operation["method"], url, headers, body)))
            except Exception as error:
                if operation["method"] != "GET" or attempt > self._retries:
                    raise _unanswered(error, attempt > 1) from None
                self._sleep(self._backoff(attempt))
                continue
            if 200 <= answer.status < 300:
                taken = _taken_of(operation, answer)
                if answered is not None:
                    answered(answer.status, dict(answer.headers))
                return taken
            # A 429 was refused before it did anything; what else failed may have been done, so only a read is asked again.
            again = answer.status == 429 or (answer.status == 503 and operation["method"] == "GET")
            after = _retry_after_ms(answer.headers.get("retry-after"))
            if not again or attempt > self._retries or (after is not None and after > MAX_RETRY_AFTER_MS):
                raise _refusal_of(operation, answer, again and attempt > 1)
            self._sleep(self._backoff(attempt) if after is None else after)

    def paginate(self, operation_id, /, *, answered=None, page=None, **inputs):
        """Every item of an operation that answers a page, page after page, a generator, each page one call: no snapshot, each read as it is
        when asked. `page` is told each page whole before its items."""
        operation = _operation_of(operation_id)
        if not operation["paged"]:
            raise refused_here(
                "invalid_request", "fix_request", "No such paged operation", f"{operation['operationId']} answers no page of items and next", next_step=CLIENT_STEPS["account_no_page"],
            )
        if _off_callable(page):
            raise _off_form("a walk's page is a function")
        while True:
            answer = self.call(operation_id, answered=answered, **inputs)
            if page is not None:
                page(answer)
            yield from answer["items"]
            if answer["next"] is None:
                return
            inputs = {**inputs, "after": answer["next"]}


def _operation_of(operation_id):
    operation = ACCOUNT_OPERATIONS.get(operation_id) if isinstance(operation_id, str) else None
    if operation is None:
        raise refused_here("invalid_request", "fix_request", "No such operation", "the call's first argument names no operation of the account service", next_step=CLIENT_STEPS["account_no_operation"])
    return operation


def _bearer_of(token):
    """The bearer a request carries, known to the process before anything quotes it; none, or one that is not the service's, refused unsent."""
    if token is None:
        raise refused_here(
            "credential_missing", "reauthenticate", "No account token to call with", "the account service takes an account token, and the client holds none",
            next_step=CLIENT_STEPS["account_token_missing"],
        )
    bearer = _reveal(token) if isinstance(token, (str, Secret)) else ""
    know_secret(bearer)
    if _CORES_OWN.match(bearer) is not None or _BEARER.fullmatch(bearer) is None:
        raise refused_here(
            "credential_invalid", "reauthenticate", "The account token is none the account service takes",
            "a credential of the core's, or a value no header carries: it is never printed", next_step=CLIENT_STEPS["account_token_off"],
        )
    return bearer


def _know_texts(value):
    """Every text a secret input holds, known to the process: a cloud's credentials are an object of them."""
    if isinstance(value, str):
        know_secret(value)
    elif isinstance(value, (dict, list)):
        for member in value.values() if isinstance(value, dict) else value:
            _know_texts(member)


def _inputs_of(operation, given):
    """The inputs given, by their declared names, each as it will be sent, held to its declared schema: refused by its name and its form,
    never its value."""
    takes = {entry["python"] for entry in operation["inputs"]}
    for place, name in enumerate(member_order(given)):
        if name not in takes:
            raise refused_here(
                "invalid_request", "fix_request", "An input the operation does not take", f"the input {at_place(place)}, is none {operation['operationId']} takes",
                next_step=CLIENT_STEPS["account_input_unknown"],
            )
    values = {}
    for entry in operation["inputs"]:
        called = f"{operation['operationId']}'s {entry['python']}"
        if entry["python"] not in given:
            if entry["required"]:
                raise refused_here(
                    "invalid_request", "fix_request", "An input the operation requires is missing", f"{operation['operationId']} requires {entry['python']}", next_step=CLIENT_STEPS["input_missing"],
                )
            continue
        value = given[entry["python"]]
        if entry["secret"]:
            value = _reveal(value)
            _know_texts(value)
        try:
            sent = parse_json(_json_text(value), names_once=True)
        except (TypeError, ValueError, RecursionError):
            raise refused_here("invalid_request", "fix_request", "An input that is not JSON", f"{called}: a JSON value", next_step=CLIENT_STEPS["input_not_json"]) from None
        errors = validate(sent, entry["schema"], _RESOLVE, f"$.{entry['name']}", 0, client=True)
        if errors:
            raise refused_here("invalid_request", "fix_request", "An input off its declared schema", f"{called}: {'; '.join(errors[:3])}", next_step=CLIENT_STEPS["account_input_off"])
        values[entry["name"]] = sent
    return values


def _target_of(operation, values):
    path = _PATH_INPUT.sub(lambda name: _uri_component(_string_of(values[name.group(1)])), operation["path"])
    query = [f"{entry['name']}={_uri_component(_string_of(values[entry['name']]))}" for entry in operation["inputs"] if entry["in"] == "query" and entry["name"] in values]
    return path if not query else path + "?" + "&".join(query)


def _request_id_of(headers):
    found = headers.get("x-request-id")
    return found if isinstance(found, str) and _REQUEST_ID.fullmatch(found) is not None else None


def _object_of(text):
    """An answer's JSON object, or None for any other text."""
    try:
        body = _answer_json(text)
    except ValueError:
        return None
    return body if isinstance(body, dict) else None


def _taken_of(operation, answer):
    """A success as the caller reads it: None for an operation with no body, its secrets each in a Secret, off what the client reads refused."""
    if operation["answer"] is None:
        return None
    body = _object_of(answer.text)
    page = body is None or not operation["paged"] or (isinstance(body.get("items"), list) and "next" in body and (body["next"] is None or isinstance(body["next"], str)))
    if body is None or not page or any(not isinstance(body.get(name), str) for name in operation["secrets"]):
        raise refused_here(
            "response_invalid", "none", "The account service's answer is none the client reads", f"{operation['operationId']} answered {answer.status} with a body off its form",
            next_step=CLIENT_STEPS["account_answer_off"], request_id=_request_id_of(answer.headers),
        )
    return {**body, **{name: Secret(body[name]) for name in operation["secrets"]}}


def _reading_of(status):
    """What a caller does next of a refusal, by its status: the service's codes are its own, and one the core's table holds too means
    another thing."""
    if status >= 500:
        return "retry", CLIENT_STEPS["account_unanswered"]
    return {
        401: ("reauthenticate", CLIENT_STEPS["account_refused_token"]), 403: ("ask_admin", CLIENT_STEPS["account_refused_role"]),
        404: ("fix_request", CLIENT_STEPS["account_refused_missing"]), 409: ("fix_request", CLIENT_STEPS["account_refused_state"]),
        429: ("retry", CLIENT_STEPS["account_refused_rate"]),
    }.get(status, ("fix_request", CLIENT_STEPS["account_refused_request"]))


def _refusal_of(operation, answer, exhausted):
    """The service's refusal, `{"error": {"code", "message"}}`; a body of any other form is read by its status alone."""
    error = (_object_of(answer.text) or {}).get("error")
    said = isinstance(error, dict) and isinstance(error.get("code"), str) and _CODE.fullmatch(error["code"]) is not None and isinstance(error.get("message"), str)
    request_id = _request_id_of(answer.headers)
    detail = f"{operation['operationId']} answered {answer.status}"
    if answer.status < 400 or (not said and answer.status < 500 and answer.status != 429):
        return GenesysBrainError(
            "unexpected_answer", "none", False, "The account service's answer is not a refusal of its form", answer.status, detail=detail, request_id=request_id,
            next_step=CLIENT_STEPS["account_answer_off"],
        )
    action, step = _reading_of(answer.status)
    return GenesysBrainError(
        error["code"] if said else "unavailable", action, action == "retry", "The account service refused the call", answer.status, detail=error["message"] if said else detail,
        request_id=request_id, exhausted=exhausted, next_step=step,
    )


def _unanswered(error, exhausted):
    """A request that got no answer: named by the error's name and its code alone, since a message may quote the bearer."""
    return GenesysBrainError(
        "transport_failed", "retry", True, "The request did not reach the account service, or its answer did not come back", None, detail=_transport_failed(error, exhausted).detail,
        exhausted=exhausted, next_step=CLIENT_STEPS["account_unanswered"],
    )


__all__ = ["AccountClient", "account_address_problem", "held_account_token"]
