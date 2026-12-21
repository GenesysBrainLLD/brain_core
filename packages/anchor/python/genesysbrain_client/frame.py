"""The frame of gbreply/1 as a client reads it, in Python: the twin of packages/seal/src/frame.ts's reader (docs/architecture/formats/client.md,
"The frame" and "The released answer"). Each place of the masked result -- a row's text, its brief, an answer's text, a plan's steps, a
released answer, a release's part, the words of what displaces a row, the values beside its statement -- holds its distinct tags and
handles beside their values, or the code of why each stays a tag; a tag's value at its family's cap, a handle's result in typed fields at
its kind's and size's width; a released answer's text, where it comes from and its picks among its candidates after its slots, a release's
part's text and where it comes from after its slots. Read strictly, one encoding per frame: anything else is no frame. A handle's text is
its result's as the edge and the TypeScript client show it, a number as ECMAScript's Number::toString writes it."""

import math
import re
import struct

from .tags import RESULT_TAG, tag_at

FRAME_PLACES = ("text", "brief", "answer", "steps", "released", "part", "form", "pair", "now", "beside")
FRAME_CODES = ("value", "not_output", "not_held", "undefined", "too_long")
# Each family's cap, the bytes of UTF-8 a value takes in a frame whatever it is (packages/seal/src/formats.ts, FAMILY_CAPS).
FAMILY_CAPS = {
    "PERSON": 64, "ORGANIZATION": 128, "LOCATION": 64, "EMAIL": 256, "PHONE": 128, "IDENTIFIER": 128, "DOMAIN": 256, "AMOUNT": 64, "ADDRESS": 128,
    "DOB": 64, "CARD": 9,
}
_HANDLE_KINDS = (None, "number", "boolean", "rows")
_BRANCHES = (None, "yes", "no")
_ANSWERS = ("no", "yes")
_UNIT_BYTES = 8
_ROW_BYTES = 4 + 8 + _UNIT_BYTES
_COUNTS_BYTES = 8
_MOST_COUNT = 0xFFFFFFFF
# Where a released answer comes from, by its byte, and the bytes its text takes, whatever it holds (packages/masker-wire/src/answer.ts:
# RELEASED_FROM, RELEASED_TEXT_BYTES).
_RELEASED_FROM = ("memory", "knowledge")
_RELEASED_TEXT_BYTES = 8192
# A released answer's bytes before its text -- its from, its completeness, its total, its text's length --; the counts of its four lists
# of candidates; and the names of their picks, in that order.
_RELEASED_HEAD = 1 + 1 + 4 + 2
_RELEASED_COUNTS = 4 * 2
_PICKS = ("rows", "reads", "units", "handles")
# A release's part's bytes after its slots, whatever it holds: its from, its text's length, its text (packages/seal/src/frame.ts, PART_BYTES).
_PART_BYTES = 1 + 2 + _RELEASED_TEXT_BYTES


def handle_width(kind, of):
    """A handle's width: its result's counts, then a number and its unit, a yes or no, or its rows, then its branch; none for no result."""
    if kind is None:
        return 0
    if kind == "number":
        return _COUNTS_BYTES + 8 + _UNIT_BYTES + 1
    if kind == "boolean":
        return _COUNTS_BYTES + 1 + 1
    return _COUNTS_BYTES + _ROW_BYTES * of + 1


def number_text(value):
    """A finite number as ECMAScript's Number::toString writes it: the shortest decimal that reads back to it, the nearest of those, an
    exponent at 1e21 and above and below 1e-6. Python's repr gives the same digits, read here as text, never by an arithmetic of the
    caller's decimal context; the layout is ECMAScript's."""
    if value == 0:
        return "0"
    if value < 0:
        return "-" + number_text(-value)
    mantissa, _, power = repr(float(value)).partition("e")
    whole, _, fraction = mantissa.partition(".")
    written = (whole + fraction).lstrip("0")
    s = written.rstrip("0")
    k = len(s)
    n = len(written) + (int(power) if power else 0) - len(fraction)
    if k <= n <= 21:
        return s + "0" * (n - k)
    if 0 < n <= 21:
        return s[:n] + "." + s[n:]
    if -6 < n <= 0:
        return "0." + "0" * -n + s
    e = n - 1
    return (s if k == 1 else s[0] + "." + s[1:]) + "e" + ("+" if e >= 0 else "-") + str(abs(e))


def _number_shown(value, unit):
    text = number_text(value)
    return text if unit == "" else f"{text}%" if unit == "%" else f"{text} {unit}"


def handle_shown(result):
    """A result as a person reads it, the text the edge and a client show: a number and its unit, or yes or no; the values of the rows
    chosen in their rank's order, or none, and how many of how many; then what it did not read and a choice's branch."""
    notes = ([] if result["unread"] == 0 else [f"{result['all'] - result['unread']} of {result['all']} read"]) + (
        [] if result["branch"] is None else [f"the condition's {result['branch']}"])
    after = "" if not notes else f" ({', '.join(notes)})"
    if result["kind"] == "number":
        return _number_shown(result["value"], result["unit"]) + after
    if result["kind"] == "boolean":
        return result["answer"] + after
    chosen = sorted((row for row in result["rows"] if row["rank"] > 0), key=lambda row: row["rank"])
    shown = "none" if not chosen else "; ".join(_number_shown(row["value"], row["unit"]) for row in chosen)
    counted = str(len(chosen)) + " of " + str(len(result["rows"])) + " rows"
    return shown + " (" + ", ".join([counted] + notes) + ")"


def family_of(tag):
    """The family a tag's text names, the whole text one tag of gbtag/1's strict grammar: its type, a card's CARD; None otherwise."""
    read = tag_at(tag, 0)
    if read is None or read.end != len(tag) or read.kind == "pending":
        return None
    return "CARD" if read.kind == "card" else read.type


def _is_value(value):
    """A value a result holds: finite, never -0."""
    return math.isfinite(value) and not (value == 0 and math.copysign(1.0, value) < 0)


def _read_unit(data):
    """A unit read back: its UTF-8 up to its first 0, nothing but zeros after it; None for one that breaks that."""
    end = data.find(0)
    if end >= 0 and any(data[end:]):
        return None
    try:
        return (data if end < 0 else data[:end]).decode("utf-8")
    except UnicodeDecodeError:
        return None


def _holds_counts(unread, all_):
    return unread <= all_ <= _MOST_COUNT


def _read_result(data, at, kind, of):
    """A handle's result read back from its width at `at`, strictly; None for any field that breaks the layout."""
    width = handle_width(kind, of)
    unread, all_ = struct.unpack_from(">II", data, at)
    mark = data[at + width - 1]
    if mark >= len(_BRANCHES) or not _holds_counts(unread, all_):
        return None
    branch = _BRANCHES[mark]
    following = at + _COUNTS_BYTES
    if kind == "number":
        (value,) = struct.unpack_from(">d", data, following)
        unit = _read_unit(data[following + 8:following + 8 + _UNIT_BYTES])
        if unit is None or not _is_value(value):
            return None
        return {"kind": "number", "unread": unread, "all": all_, "value": value, "unit": unit, "branch": branch}
    if kind == "boolean":
        if data[following] >= len(_ANSWERS):
            return None
        return {"kind": "boolean", "unread": unread, "all": all_, "answer": _ANSWERS[data[following]], "branch": branch}
    if all_ > of:
        return None
    rows = []
    for _ in range(of):
        (rank,) = struct.unpack_from(">I", data, following)
        (value,) = struct.unpack_from(">d", data, following + 4)
        unit = _read_unit(data[following + 12:following + 12 + _UNIT_BYTES])
        if unit is None:
            return None
        if rank == 0 and not (value == 0 and math.copysign(1.0, value) > 0 and unit == ""):
            return None
        if rank != 0 and not _is_value(value):
            return None
        rows.append({"rank": rank, "value": value, "unit": unit})
        following += _ROW_BYTES
    ranks = sorted(row["rank"] for row in rows if row["rank"] != 0)
    if ranks != list(range(1, len(ranks) + 1)):
        return None
    return {"kind": "rows", "unread": unread, "all": all_, "rows": rows, "branch": branch}


def _read_undefined(data, at, kind, of):
    """A result not defined read back: of a number or a yes or no, its counts and its branch, every byte between them zero; else None."""
    if kind not in ("number", "boolean"):
        return None
    width = handle_width(kind, of)
    unread, all_ = struct.unpack_from(">II", data, at)
    mark = data[at + width - 1]
    if mark >= len(_BRANCHES) or not _holds_counts(unread, all_) or any(data[at + _COUNTS_BYTES:at + width - 1]):
        return None
    return {"kind": kind, "unread": unread, "all": all_, "branch": _BRANCHES[mark]}


def _holds_released(tail):
    """Whether a released answer holds its rules: complete only for the memory's, resting on no read that is not whole; a row, a read or a
    unit picked only by an answer of the memory, which rests on a row or a handle; a total only past the units picked, one at least."""
    memory = tail["from"] == "memory"
    rows, reads, units, handles = (sum(tail["picks"][name]) for name in _PICKS)
    return ((not tail["complete"] or (memory and reads == 0)) and (memory or rows + reads + units == 0) and (not memory or rows + handles > 0)
            and (tail["total"] == 0 or 0 < units < tail["total"]))


def _read_released(data, at):
    """A released answer read back from `at`, strictly: its from of its list, its completeness a 0 or a 1, its text UTF-8 of 1 to
    _RELEASED_TEXT_BYTES bytes and zeros after it, its counts and a 0 or a 1 for each pick, within the frame, holding its rules; with where
    the next section starts. None otherwise."""
    text_at = at + _RELEASED_HEAD
    counts_at = text_at + _RELEASED_TEXT_BYTES
    if counts_at + _RELEASED_COUNTS > len(data):
        return None
    from_, complete = data[at], data[at + 1]
    total, length = struct.unpack_from(">IH", data, at + 2)
    if from_ >= len(_RELEASED_FROM) or complete > 1 or not 1 <= length <= _RELEASED_TEXT_BYTES or any(data[text_at + length:counts_at]):
        return None
    try:
        text = data[text_at:text_at + length].decode("utf-8")
    except UnicodeDecodeError:
        return None
    counts = struct.unpack_from(">4H", data, counts_at)
    following = counts_at + _RELEASED_COUNTS
    end = following + sum(counts)
    if end > len(data) or any(pick > 1 for pick in data[following:end]):
        return None
    picks = {}
    for name, count in zip(_PICKS, counts):
        picks[name] = [pick == 1 for pick in data[following:following + count]]
        following += count
    tail = {"from": _RELEASED_FROM[from_], "complete": complete == 1, "total": total, "text": text, "picks": picks}
    return (tail, following) if _holds_released(tail) else None


# The types a pair's side names, by their byte from 1, and the width of its value whatever its type: the widest cap of a name's family
# (packages/seal/src/frame.ts, PAIR_TYPES, PAIR_BYTES).
_PAIR_TYPES = ("PERSON", "ORGANIZATION", "LOCATION")
_PAIR_VALUE_BYTES = max(FAMILY_CAPS[t] for t in _PAIR_TYPES)
_SIDE_BYTES = 16 + 1 + 1 + 2 + _PAIR_VALUE_BYTES
_PAIR_BYTES = 1 + 4 + 8 + 8 + 2 * _SIDE_BYTES
_HEX16 = re.compile(r"[0-9a-f]{16}")


def _score(value):
    """Whether a threshold or a score is one a pair holds: finite, from 0 to 1, never -0."""
    return math.isfinite(value) and 0 <= value <= 1 and not (value == 0 and math.copysign(1, value) < 0)


def _read_side(data, at):
    """A side read back from `at`, strictly: an id of lowercase hex, a type and a code of their lists, a value within its family's cap and
    zeros after it. None otherwise."""
    raw = data[at:at + 16]
    type_byte, code_byte = data[at + 16], data[at + 17]
    (length,) = struct.unpack_from(">H", data, at + 18)
    if _HEX16.fullmatch(raw.decode("latin-1")) is None or not 1 <= type_byte <= len(_PAIR_TYPES) or code_byte >= len(FRAME_CODES):
        return None
    side_type, code = _PAIR_TYPES[type_byte - 1], FRAME_CODES[code_byte]
    if code == "undefined" or length > _PAIR_VALUE_BYTES or (code == "value") != (length > 0) or any(data[at + 20 + length:at + _SIDE_BYTES]):
        return None
    side = {"id": raw.decode("ascii"), "type": side_type, "code": code}
    if code == "value":
        if length > FAMILY_CAPS[side_type]:
            return None
        try:
            side["value"] = data[at + 20:at + 20 + length].decode("utf-8")
        except UnicodeDecodeError:
            return None
    return side


def _read_pair(data, at):
    """A pair read back from `at`, strictly: none every byte zero; else held, how many from one, a threshold and a score of 0 to 1 and its
    two sides, the smaller id first. None otherwise."""
    if at + _PAIR_BYTES > len(data):
        return None
    if data[at] == 0:
        return None if any(data[at:at + _PAIR_BYTES]) else {"held": False}
    if data[at] != 1:
        return None
    (of,) = struct.unpack_from(">I", data, at + 1)
    threshold, score = struct.unpack_from(">dd", data, at + 5)
    a, b = _read_side(data, at + 21), _read_side(data, at + 21 + _SIDE_BYTES)
    if a is None or b is None or of < 1 or not _score(threshold) or not _score(score) or not a["id"] < b["id"]:
        return None
    return {"held": True, "of": of, "threshold": threshold, "score": score, "a": a, "b": b}


def _read_part(data, at):
    """A release's part read back from `at`, strictly: its from of its list, its text UTF-8 of _RELEASED_TEXT_BYTES bytes at most and zeros
    after it, none but the memory's; None otherwise."""
    if at + _PART_BYTES > len(data):
        return None
    from_ = data[at]
    (length,) = struct.unpack_from(">H", data, at + 1)
    if from_ >= len(_RELEASED_FROM) or length > _RELEASED_TEXT_BYTES or any(data[at + 3 + length:at + _PART_BYTES]) or (length == 0 and from_ != 0):
        return None
    try:
        text = data[at + 3:at + 3 + length].decode("utf-8")
    except UnicodeDecodeError:
        return None
    return {"from": _RELEASED_FROM[from_], "text": text}


def decode_frame(data):
    """A frame read back, strictly, as a list of sections -- {place, index, slots}, each slot {tag, code} with its value, its result or a
    handle's {kind, of}, a released answer's part after its slots, {released}, and a release's part's, {part} --: its places in order,
    each once, a release's part's at index 0; a tag of the grammar or a handle, each once a place; a code of the set, a tag's never undefined, a handle's never too_long;
    a value where the code says so alone, within its width, zeros after it; a handle's result of its layout, one not defined its counts and
    branch alone; a released answer's part of its rules; nothing past the last section. None otherwise."""
    data = bytes(data)
    sections = []
    at = 0
    length = len(data)
    while at < length:
        if at + 5 > length:
            return None
        place_byte = data[at]
        index, count = struct.unpack_from(">HH", data, at + 1)
        at += 5
        if not 1 <= place_byte <= len(FRAME_PLACES) or (FRAME_PLACES[place_byte - 1] == "part" and index != 0):
            return None
        slots = []
        tags = set()
        for _ in range(count):
            if at + 1 > length:
                return None
            tag_length = data[at]
            if at + 1 + tag_length + 1 > length:
                return None
            try:
                tag = data[at + 1:at + 1 + tag_length].decode("utf-8")
            except UnicodeDecodeError:
                return None
            at += 1 + tag_length
            code_byte = data[at]
            at += 1
            if code_byte >= len(FRAME_CODES) or tag in tags:
                return None
            code = FRAME_CODES[code_byte]
            tags.add(tag)
            if RESULT_TAG.fullmatch(tag) is not None:
                if at + 5 > length or data[at] >= len(_HANDLE_KINDS):
                    return None
                kind = _HANDLE_KINDS[data[at]]
                (of,) = struct.unpack_from(">I", data, at + 1)
                at += 5
                if (kind is None and (of != 0 or code != "not_held")) or code == "too_long":
                    return None
                width = handle_width(kind, of)
                if at + width > length:
                    return None
                result = None
                if code in ("value", "undefined"):
                    result = (_read_result if code == "value" else _read_undefined)(data, at, kind, of)
                    if result is None:
                        return None
                elif any(data[at:at + width]):
                    return None
                at += width
                slot = {"tag": tag, "code": code}
                if result is not None:
                    slot["result"] = result
                slot["handle"] = {"kind": kind, "of": of}
                slots.append(slot)
                continue
            family = family_of(tag)
            if family is None or code == "undefined" or at + 2 > length:
                return None
            (value_length,) = struct.unpack_from(">H", data, at)
            at += 2
            width = FAMILY_CAPS[family]
            if at + width > length or value_length > width or (code == "value") != (value_length > 0) or any(data[at + value_length:at + width]):
                return None
            slot = {"tag": tag, "code": code}
            if code == "value":
                try:
                    slot["value"] = data[at:at + value_length].decode("utf-8")
                except UnicodeDecodeError:
                    return None
            at += width
            slots.append(slot)
        section = {"place": FRAME_PLACES[place_byte - 1], "index": index, "slots": slots}
        if section["place"] == "released":
            read = _read_released(data, at)
            if read is None:
                return None
            section["released"], at = read
        if section["place"] == "pair":
            pair = _read_pair(data, at) if count == 0 else None
            if pair is None:
                return None
            section["pair"] = pair
            at += _PAIR_BYTES
        if section["place"] == "part":
            part = _read_part(data, at)
            if part is None:
                return None
            section["part"] = part
            at += _PART_BYTES
        sections.append(section)
    for before, after in zip(sections, sections[1:]):
        a, b = FRAME_PLACES.index(before["place"]), FRAME_PLACES.index(after["place"])
        if not (a < b or (a == b and before["index"] < after["index"])):
            return None
    return sections


__all__ = ["FAMILY_CAPS", "FRAME_CODES", "FRAME_PLACES", "decode_frame", "family_of", "handle_shown", "handle_width", "number_text"]
