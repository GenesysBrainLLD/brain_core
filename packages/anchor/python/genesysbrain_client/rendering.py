"""What a client makes of a rendering, in Python: the twin of packages/client/src/rendering.ts (docs/architecture/formats/client.md, "The rendered
reply, gbreply/1"). The places of a masked result a frame renders -- each row's text, each row's brief, an answer's text, a plan's steps,
a released answer, a listed identity's forms, a list's pairs, the words of what displaces a row, the values beside its statement --, each
with its distinct tags and handles, held to the frame's places; each place's values beside it, as the edge's reply carries them; a released
answer opened as its model wrote it, its candidates picked; for a text of the client's own, the values the results it received already
carry (render); and what a person reads, each value in its tag's place (shown_text). A value beside a tag comes from a frame's section
alone: a masked result holding what only a rendering gives is refused, by the one rule every reader holds.

A masked result is JSON as Python reads it, compared as JavaScript compares it: a boolean is no number, and a member absent is no null."""

import math

from .frame import handle_shown
from .tags import RESULT_TAG, handles_in, parse_tags

# The mode of a reply rendered and sealed for its reader's reply key (packages/seal/src/formats.ts, SEALED_CLEAR).
SEALED_CLEAR = "app_encrypted.v1"
# The members only a rendering gives a masked result: the values beside a text's tags, beside a brief's, beside the words of what displaces
# a row and beside the values that stand beside its statement; what a release's part found.
RENDERED_MEMBERS = ("values", "briefValues", "nowValues", "besideValues", "releasedPart")
# The members a search's row lists what stands beside its statement under, by why, in the order a rendering reads them
# (packages/masker-wire/src/edge.ts, SEARCH_BESIDE).
SEARCH_BESIDE = ("undecided", "not_compared", "challenged", "challenges")
# The opened tools' operations, whose replies a rendering's rule holds as a search's (packages/masker-wire/src/tools.ts).
TOOL_OPERATIONS = ("toolRecords", "toolUnitHistory", "toolEntity", "toolRead", "toolRecordSearch", "toolPrivate")
# Those whose reply a frame renders whole, one section of the distinct tags its data holds (packages/masker-wire/src/tools.ts, toolRenders).
TOOLS_RENDERED = ("toolRecords", "toolUnitHistory", "toolRead")
# The operations whose reply a frame renders by its rows and its answer, the search's places for each: a search's and a turn's
# (packages/masker-wire/src/index.ts, RENDERED_OPERATIONS).
ROWS_OPERATIONS = ("search", "sendMessage")
# A released answer's lists of candidates, each beside the name of its frame's picks among it, in the frame's order.
_CANDIDATES = (("restsOn", "rows"), ("partialReads", "reads"), ("unitsStatedTwice", "units"), ("handles", "handles"))
# The members of a released answer its rendering alone gives: those the declaration gives an answer (packages/surface, SearchAnswer) and not a
# released one (ReleasedSearchAnswer), but the two whose presence refuses the reply (holds_rendered). The masker signs what a released answer
# says; what the core writes under one of these is none of it.
_RELEASED_BY_RENDERING = frozenset((
    "text", "stated", "from", "complete", "partialReads", "restsOn", "handles", "unitsStatedTwice", "unitsStatedTwiceTotal", "noAnswer", "part",
))
# The administrator's list of identities, whose rendering holds each identity's forms and the pairs the judge is unsure of; the members
# only its rendering gives at its top, those pairs and how many the judge is unsure of in all.
LIST_OPERATION = "listIdentities"
LIST_MEMBERS = ("unsure", "unsureOf")
# A conversation's history in clear, whose rendering holds each message's text and each released answer it opens, at the message's place;
# its two histories, whose masked page holds no member a rendering gives.
HISTORY_OPERATION = "readHistory"
HISTORY_OPERATIONS = (HISTORY_OPERATION, "readMaskedHistory")
# The operations a reply rendered carries a frame beside whatever it found: the masker renders a search's, a turn's, a list's and a history's every time.
_RENDERED_ALWAYS = ROWS_OPERATIONS + (LIST_OPERATION, HISTORY_OPERATION)

_ABSENT = object()
# The largest whole number a double holds with its successor, 2^53 - 1: JavaScript's Number.MAX_SAFE_INTEGER.
_MOST_SAFE = 2**53 - 1


class RenderingRefused(Exception):
    """A masked result beside its frame the client does not take, and why: reply_malformed or reply_not_for_result."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _same(a, b):
    """JavaScript's === on two JSON values as Python reads them: a boolean is no number, an object or a list is itself alone."""
    if a is _ABSENT or b is _ABSENT:
        return a is b
    if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None:
        return a is b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    if isinstance(a, str) and isinstance(b, str):
        return a == b
    return False


def holds_rendered(result):
    """Whether a masked result holds what only a rendering gives, the one rule of packages/seal/src/formats.ts (holdsRendered): a member
    of RENDERED_MEMBERS where a reader reads a rendering -- its top, its answer, its data, an item of its data's list or of a list its
    data holds, such an item's answer --, whatever it holds; at any depth, one holding an object with a member `tag`."""

    def named(held):
        return isinstance(held, dict) and any(member in held for member in RENDERED_MEMBERS)

    if isinstance(result, dict):
        data = result.get("data")
        items = data if isinstance(data, list) else [item for member in data.values() if isinstance(member, list) for item in member] if isinstance(data, dict) else []
        if named(result) or named(result.get("answer")) or named(data) or any(named(item) or (isinstance(item, dict) and named(item.get("answer"))) for item in items):
            return True
    # Each object or list still to read, and whether it stands inside a member a rendering gives: a stack, so that no depth runs out.
    pending = [(result, False)]
    while pending:
        held, inside = pending.pop()
        if isinstance(held, list):
            pending.extend((item, inside) for item in held if isinstance(item, (list, dict)))
        elif isinstance(held, dict):
            if inside and "tag" in held:
                return True
            pending.extend((member, inside or name in RENDERED_MEMBERS) for name, member in held.items() if isinstance(member, (list, dict)))
    return False


def tags_in(text):
    """The tags and then the handles of a text, each once, in the order they first stand: a pending tag none."""
    found = [(tag.start, text[tag.start:tag.end]) for tag in parse_tags(text) if tag.kind != "pending"] + handles_in(text)
    found.sort(key=lambda pair: pair[0])
    return list(dict.fromkeys(tag for _, tag in found))


def _strings_of(member):
    """Every string a member holds, in the order a walk of its values finds them: a string, a list's items, an object's members' values;
    read off a stack of what is still to read, its next on top, so that no depth runs out."""
    found = []
    pending = [member]
    while pending:
        held = pending.pop()
        if isinstance(held, str):
            found.append(held)
        elif isinstance(held, list):
            pending.extend(reversed(held))
        elif isinstance(held, dict):
            pending.extend(reversed(list(held.values())))
    return found


def _tool_tags_in(data):
    """The tags of an opened tool's reply its rendering gives a slot each (packages/masker-wire/src/answer.ts, toolTagsIn): those of every
    string its data holds, each once; none of a call the tool refused, or of no object."""
    if not isinstance(data, (dict, list)) or (isinstance(data, dict) and "error" in data):
        return []
    return list(dict.fromkeys(tag for text in _strings_of(data) for tag in tags_in(text)))


def _candidates_of(released):
    """How many candidates each of a released answer's lists holds, in the frame's order; -1 for one that is no list, which no frame counts."""
    return tuple(len(released[name]) if isinstance(released.get(name), list) else -1 for name, _ in _CANDIDATES)


def _is_count(value):
    """A count as JavaScript's Number.isSafeInteger reads one, from 0: a number and no boolean, whole, below 2^53."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return (isinstance(value, int) or (math.isfinite(value) and value.is_integer())) and 0 <= value <= _MOST_SAFE


def _forms_of(row):
    """How many form sections a listed identity takes: its `forms`, a row of no count none."""
    return int(row["forms"]) if isinstance(row, dict) and _is_count(row.get("forms")) else 0


def _list_sections(result):
    """How many sections a list's frame holds: its identities' forms, then its pairs; counted before a place is made, so that no count
    makes one past the frame."""
    rows = result.get("data") if isinstance(result.get("data"), list) else []
    return sum(_forms_of(row) for row in rows) + (int(result["pairs"]) if _is_count(result.get("pairs")) else 0)


def _beside_values(row):
    """The values a row lists beside its statement, in SEARCH_BESIDE's order and each list's: an entry's value, None for one that states
    none (packages/masker-wire/src/edge.ts, besideValuesOf)."""
    values = []
    for why in SEARCH_BESIDE:
        listed = row.get(why)
        if isinstance(listed, list):
            values.extend(entry["value"] if isinstance(entry, dict) and isinstance(entry.get("value"), str) else None for entry in listed)
    return values


def places_of(operation_id, result):
    """The places of a masked result a frame renders, in the frame's order: a search's or a turn's rows' texts, then their briefs, its answer's
    text, its released answer, a release's part, each displaced row's words of what displaces it, then each row's values beside its statement
    where one holds a value; a plan's steps, where one's result is a handle; a page's, records' or a history's reply whole (TOOLS_RENDERED), where it holds a tag; a list's identities' forms, `forms` of them an identity, each its `tag`,
    its own first (_own_tags), then its `pairs`. Each a dict {place, index, tags}; a plan's with each handle's kind and size as every step
    holding it writes them, or none to match; a released answer's with how many candidates of each list its frame picks among."""
    if not isinstance(result, dict):
        return []
    if operation_id == HISTORY_OPERATION:
        return _history_places(result.get("data") if isinstance(result.get("data"), list) else [])
    if operation_id == LIST_OPERATION:
        places = []
        for row in result["data"] if isinstance(result.get("data"), list) else []:
            for _ in range(_forms_of(row)):
                places.append({"place": "form", "index": len(places), "tags": [row.get("tag")]})
        places.extend({"place": "pair", "index": index, "tags": []} for index in range(int(result["pairs"]) if _is_count(result.get("pairs")) else 0))
        return places
    if operation_id in ROWS_OPERATIONS:
        rows = result.get("data") if isinstance(result.get("data"), list) else []
        texts, briefs, nows, besides = [], [], [], []
        for index, row in enumerate(rows):
            if not isinstance(row, dict):
                continue
            if isinstance(row.get("text"), str):
                texts.append({"place": "text", "index": index, "tags": tags_in(row["text"])})
            if row.get("brief", _ABSENT) is not _ABSENT and row["brief"] is not None:
                tags = [tag for text in _strings_of(row["brief"]) for tag in tags_in(text)]
                briefs.append({"place": "brief", "index": index, "tags": list(dict.fromkeys(tags))})
            displaced = row.get("displaced")
            if isinstance(displaced, dict) and isinstance(displaced.get("now"), str):
                nows.append({"place": "now", "index": index, "tags": tags_in(displaced["now"])})
            beside = [value for value in _beside_values(row) if value is not None]
            if beside:
                besides.append({"place": "beside", "index": index, "tags": list(dict.fromkeys(tag for value in beside for tag in tags_in(value)))})
        answer = result.get("answer")
        answers = [{"place": "answer", "index": 0, "tags": tags_in(answer["text"])}] if isinstance(answer, dict) and isinstance(answer.get("text"), str) else []
        released = answer.get("released") if isinstance(answer, dict) else None
        if isinstance(released, dict) and isinstance(released.get("tags"), list):
            answers.append({"place": "released", "index": 0, "tags": [tag for tag in released["tags"] if isinstance(tag, str)], "candidates": _candidates_of(released)})
        part = answer.get("part") if isinstance(answer, dict) else None
        if isinstance(part, dict) and isinstance(part.get("tags"), list):
            answers.append({"place": "part", "index": 0, "tags": [tag for tag in part["tags"] if isinstance(tag, str)]})
        return texts + briefs + answers + nows + besides
    data = result.get("data")
    if operation_id == "toolPrivate" and isinstance(data, dict) and isinstance(data.get("steps"), list):
        handles = {}
        for step in data["steps"]:
            if not isinstance(step, dict) or not isinstance(step.get("result"), str) or RESULT_TAG.fullmatch(step["result"]) is None:
                continue
            seen = handles.get(step["result"])
            kind, of = step.get("kind", _ABSENT), step.get("of", _ABSENT)
            same = seen is None or (_same(seen[0], kind) and _same(seen[1], of))
            handles[step["result"]] = (kind, of) if same else (_ABSENT, _ABSENT)
        return [] if not handles else [{"place": "steps", "index": 0, "tags": list(handles), "handles": handles}]
    if operation_id in TOOLS_RENDERED:
        tags = _tool_tags_in(data)
        return [] if not tags else [{"place": "text", "index": 0, "tags": tags}]
    return []


def _history_places(data):
    """The places of a history's page: each message's text, then each released answer it opens, each at its message's place in the page."""
    texts, released = [], []
    for index, message in enumerate(data):
        if not isinstance(message, dict):
            continue
        if isinstance(message.get("text"), str):
            texts.append({"place": "text", "index": index, "tags": tags_in(message["text"])})
        answer = message.get("answer")
        member = answer.get("released") if isinstance(answer, dict) else None
        if isinstance(member, dict) and isinstance(member.get("tags"), list):
            released.append({"place": "released", "index": index, "tags": [tag for tag in member["tags"] if isinstance(tag, str)], "candidates": _candidates_of(member)})
    return texts + released


def _holds(section, place):
    """Whether a frame's section is the place: where it is, its tags each once, a plan's handles each of the kind and size its step writes,
    a released answer's counts its candidates'."""
    if section["place"] != place["place"] or section["index"] != place["index"] or len(section["slots"]) != len(place["tags"]):
        return False
    if "candidates" in place and ("released" not in section or tuple(len(section["released"]["picks"][picks]) for _, picks in _CANDIDATES) != place["candidates"]):
        return False
    tags = set(place["tags"])
    handles = place.get("handles")
    for slot in section["slots"]:
        if slot["tag"] not in tags:
            return False
        step = None if handles is None else handles.get(slot["tag"])
        if step is not None and ("handle" not in slot or not _same(slot["handle"]["kind"], step[0]) or not _same(slot["handle"]["of"], step[1])):
            return False
    return True


def _value_of(slot):
    """A slot as a reply carries it beside its tag: a handle's result beside the text it shows; one not defined, its counts beside its reason."""
    if slot["code"] != "value":
        return {"tag": slot["tag"], "reason": slot["code"], **({"result": slot["result"]} if "result" in slot else {})}
    if "result" not in slot:
        return {"tag": slot["tag"], "value": slot["value"]}
    return {"tag": slot["tag"], "value": handle_shown(slot["result"]), "result": slot["result"]}


def _holds_rendering(operation_id, result):
    """Whether the masked result of the search, of a turn, of an opened tool or of a list holds a member only a rendering gives
    (holds_rendered), a list's pairs at its top among them; another's none."""
    if operation_id not in ROWS_OPERATIONS and operation_id != LIST_OPERATION and operation_id not in TOOL_OPERATIONS and operation_id not in HISTORY_OPERATIONS:
        return False
    return holds_rendered(result) or (operation_id == LIST_OPERATION and isinstance(result, dict) and any(member in result for member in LIST_MEMBERS))


def _own_tag(row):
    """A listed identity's own tag, [<type>_<identity>], its type and its id each a text; None for a row of no such pair."""
    return f"[{row['type']}_{row['identity']}]" if isinstance(row.get("type"), str) and isinstance(row.get("identity"), str) else None


def _own_tags(result):
    """Whether each identity of a list's page holds its own tag (_own_tag), whatever its forms and whether a frame is beside it:
    another's, or a row of no type or id, is no page of the core's, masked or in clear."""
    rows = result.get("data") if isinstance(result, dict) else None
    return not isinstance(rows, list) or all(not isinstance(row, dict) or (_own_tag(row) is not None and row.get("tag") == _own_tag(row)) for row in rows)


def rendered(operation_id, result, frame):
    """The masked result of an operation beside its frame (decode_frame's, or None), or RenderingRefused: one holding what only a rendering
    gives, or a listed identity's tag not its own, refused; a reply rendered (app_encrypted.v1) carries a frame of its places exactly, a
    search's, a turn's, a list's and a history's whatever they found, a plan of no handle none; another mode none. Each section's values: a row's
    text's as `values`, its brief's as `briefValues`, what displaces it as `nowValues`, what stands beside it as `besideValues`; an answer's,
    a plan's steps' and an identity's forms' as `values`; a released answer by released_member, a part by _answer_opened, pairs as `unsure`."""
    if _holds_rendering(operation_id, result) or (operation_id == LIST_OPERATION and not _own_tags(result)):
        raise RenderingRefused("reply_malformed")
    presentation = result.get("presentation") if isinstance(result, dict) else None
    clear = isinstance(presentation, dict) and presentation.get("effective") == SEALED_CLEAR
    if frame is None:
        if clear and (operation_id in _RENDERED_ALWAYS or places_of(operation_id, result)):
            raise RenderingRefused("reply_malformed")
        return result
    if not clear:
        raise RenderingRefused("reply_malformed")
    if operation_id == LIST_OPERATION and _list_sections(result) != len(frame):
        raise RenderingRefused("reply_not_for_result")
    places = places_of(operation_id, result)
    if len(frame) != len(places) or not all(_holds(section, place) for section, place in zip(frame, places)):
        raise RenderingRefused("reply_not_for_result")
    if operation_id == LIST_OPERATION:
        return _list_opened(result, frame)

    def values(place, index):
        section = next((s for s in frame if s["place"] == place and s["index"] == index), None)
        return None if section is None else [_value_of(slot) for slot in section["slots"]]

    if operation_id == HISTORY_OPERATION:
        # Each message its text's values; a released answer it opens, the member opened by its released place (released_member).
        messages = []
        for index, message in enumerate(result["data"] if isinstance(result.get("data"), list) else []):
            if not isinstance(message, dict):
                messages.append(message)
                continue
            opened = next((s for s in frame if s["place"] == "released" and s["index"] == index), None)
            text = values("text", index)
            messages.append({**message, "values": [] if text is None else text, **({} if opened is None else {"answer": released_member(message["answer"], opened)})})
        return {**result, "data": messages}

    if operation_id == "toolPrivate":
        # A plan's data that is no object, which holds no place, gives the values alone.
        steps = values("steps", 0)
        data = result.get("data") if isinstance(result.get("data"), dict) else {}
        return {**result, "data": {**data, "values": [] if steps is None else steps}}
    if operation_id in TOOLS_RENDERED:
        # A tool's reply its one section renders, its values beside its rows as a plan's are beside its steps.
        whole = values("text", 0)
        return {**result, "data": {**(result["data"] if isinstance(result.get("data"), dict) else {}), "values": [] if whole is None else whole}}
    rows = []
    for index, row in enumerate(result["data"] if isinstance(result.get("data"), list) else []):
        if not isinstance(row, dict):
            rows.append(row)
            continue
        text, brief, now, beside = values("text", index), values("brief", index), values("now", index), values("beside", index)
        rows.append({**row, **({} if text is None else {"values": text}), **({} if brief is None else {"briefValues": brief}),
                     **({} if now is None else {"nowValues": now}), **({} if beside is None else {"besideValues": beside})})
    answer = values("answer", 0)
    released = next((s for s in frame if s["place"] == "released"), None)
    if released is not None:
        return {**result, "data": rows, "answer": released_member(result["answer"], released)}
    part = next((s for s in frame if s["place"] == "part"), None)
    if answer is None and part is None:
        return {**result, "data": rows}
    return {**result, "data": rows, "answer": _answer_opened(result["answer"], answer, part)}


def _side_value(side):
    """A side of a pair beside its tag, [TYPE_<id>]: its value, or the code of why it stays a tag."""
    tag = f"[{side['type']}_{side['id']}]"
    return {"tag": tag, "value": side["value"]} if side["code"] == "value" else {"tag": tag, "reason": side["code"]}


def _list_opened(result, frame):
    """A list rendered, its frame already its places: each identity's forms' values as its `values`; of records read, those held as
    `unsure` and how many the judge is unsure of in all as `unsureOf`, 0 where none is held, and neither where no record is. Its records
    the masker's places exactly or none: those held first, each of one count, which is no fewer than they are -- else reply_not_for_result."""
    records = [section["pair"] for section in frame if "pair" in section]
    held = [pair for pair in records if pair["held"]]
    of = held[0]["of"] if held else 0
    if any(pair["held"] for pair in records[len(held):]) or any(pair["of"] != of for pair in held) or of < len(held):
        raise RenderingRefused("reply_not_for_result")
    forms = [section for section in frame if section["place"] == "form"]
    at = 0
    rows = []
    for row in result["data"] if isinstance(result.get("data"), list) else []:
        if not isinstance(row, dict):
            rows.append(row)
            continue
        taken = forms[at:at + _forms_of(row)]
        at += len(taken)
        rows.append({**row, "values": [_value_of(slot) for section in taken for slot in section["slots"]]})
    unsure = [{"identity": pair["a"]["id"], "other": pair["b"]["id"], "score": pair["score"], "threshold": pair["threshold"],
               "values": [_side_value(pair["a"]), _side_value(pair["b"])]} for pair in held]
    return {**result, "data": rows, **({"unsure": unsure, "unsureOf": of} if records else {})}


def _answer_opened(member, values, part):
    """An answer as its reader reads it: its values beside its tags; the place of a release's part, the core's member, giving way to what
    the release found of the question, as its model wrote it, beside each distinct tag of its text its slot's value or reason, else
    not_held -- nothing where it found none."""
    opened = dict(member) if part is None else {name: value for name, value in member.items() if name != "part"}
    if values is not None:
        opened["values"] = values
    found = None if part is None else part["part"]
    if found is not None and found["text"] != "":
        slots = {slot["tag"]: _value_of(slot) for slot in part["slots"]}
        opened["releasedPart"] = {"from": found["from"], "text": found["text"],
                                  "values": [slots.get(tag, {"tag": tag, "reason": "not_held"}) for tag in tags_in(found["text"])]}
    return opened


def released_member(member, section):
    """A released answer as its reader reads it: its text as its model wrote it; stated where it is the memory's; the candidates its frame
    picks, each list in its order; where it comes from; beside each distinct tag and handle of its text, in the order it first stands, its
    slot's value or reason, else not_held; the member's own want, reasoned, steps and marksUnused, each where it holds it. A member of the
    core's no answer of today has, as a later release may add one, as it came; one its rendering alone gives (_RELEASED_BY_RENDERING) left
    out, whether the rendering gives it or not."""
    tail = section["released"]
    picked = {name: [item for item, pick in zip(member["released"][name], tail["picks"][picks]) if pick] for name, picks in _CANDIDATES}
    slots = {slot["tag"]: _value_of(slot) for slot in section["slots"]}

    def own(name):
        return {name: member[name]} if name in member else {}

    units = picked["unitsStatedTwice"]
    total = {} if tail["total"] == 0 else {"unitsStatedTwiceTotal": tail["total"]}
    opened = {
        **own("want"), "text": tail["text"], "stated": tail["from"] == "memory", "complete": tail["complete"],
        "partialReads": picked["partialReads"], **own("reasoned"), **own("steps"), "restsOn": picked["restsOn"], "handles": picked["handles"],
        "from": tail["from"],
        **({} if not units else {"unitsStatedTwice": units, **total}), **own("marksUnused"),
    }
    added = {name: value for name, value in member.items() if name != "released" and name not in _RELEASED_BY_RENDERING}
    return {**opened, **added, "values": [slots.get(tag, {"tag": tag, "reason": "not_held"}) for tag in tags_in(tail["text"])]}


def _carried(result):
    """The values a rendered result carries, in the frame's order of places: every row's text's -- a listed identity's forms' --, then
    every row's brief's, an answer's, a plan's steps', then the sides of a list's pairs, then the words of what displaces each row, then the
    values beside each row's statement."""
    if not isinstance(result, dict):
        return []
    data = result.get("data")
    rows = [row for row in data if isinstance(row, dict)] if isinstance(data, list) else []
    lists = [row.get("values") for row in rows] + [row.get("briefValues") for row in rows]
    if isinstance(result.get("answer"), dict):
        lists.append(result["answer"].get("values"))
    if isinstance(data, dict):
        lists.append(data.get("values"))
    if isinstance(result.get("unsure"), list):
        lists.extend(pair.get("values") for pair in result["unsure"] if isinstance(pair, dict))
    lists.extend(row.get("nowValues") for row in rows)
    lists.extend(row.get("besideValues") for row in rows)
    return [v for listed in lists if isinstance(listed, list) for v in listed if isinstance(v, dict) and isinstance(v.get("tag"), str)]


def render(text, received):
    """A text of the client's own beside the values the rendered results it received carry: each distinct tag and handle
    of the text, in the order it first stands, with the first value one of them carries for it, else the first reason one gives, else
    not_held. No request: the values are those already received."""
    carried = [value for result in received for value in _carried(result)]
    out = []
    for tag in tags_in(text):
        given = [value for value in carried if value["tag"] == tag]
        out.append(next((value for value in given if "value" in value), given[0] if given else {"tag": tag, "reason": "not_held"}))
    return out


# What a person reads beside a tag no writing the search may read holds -- a value only another Space of the reader holds among them.
NOT_HELD_WORDS = "(not available in this search)"


def shown_text(text, values):
    """A text with each tag beside a value shown in its place, a tag no writing the search may read holds with the words that say so, and
    every other tag as it stands: what a person reads. Of a tag given twice the later holds, a reason other than not_held giving nothing.
    Each tag and handle is replaced once, in one pass and never by a pattern, so that a value reads as written, one that looks like a tag too."""
    shown = {}
    for value in values:
        if "value" in value:
            shown[value["tag"]] = value["value"]
        elif value.get("reason") == "not_held":
            shown[value["tag"]] = f"{value['tag']} {NOT_HELD_WORDS}"
    spans = sorted([(tag.start, tag.end) for tag in parse_tags(text) if tag.kind != "pending"] + [(start, start + len(handle)) for start, handle in handles_in(text)])
    out = []
    at = 0
    for start, end in spans:
        tag = text[start:end]
        given = shown.get(tag)
        out += [text[at:start], tag if given is None else given]
        at = end
    return "".join(out) + text[at:]


__all__ = [
    "HISTORY_OPERATION", "HISTORY_OPERATIONS", "LIST_MEMBERS", "LIST_OPERATION", "NOT_HELD_WORDS", "RENDERED_MEMBERS", "ROWS_OPERATIONS", "SEALED_CLEAR",
    "TOOL_OPERATIONS", "RenderingRefused",
    "holds_rendered", "places_of", "released_member", "render", "rendered", "shown_text", "tags_in",
]
