"""The strict grammar of gbtag/1's tags, in Python: the twin of packages/gbtag/src/grammar.ts, as a client reads a masked text. A tag
is one of the closed forms -- a type with an id, a counted type, a card's last four digits, a pending person of a chat's query -- and
nothing else that looks like one: no suffix, no lowercase, no other type. A computation's handle stands beside them
(packages/masker-wire, RESULT_TAG). A text is read in code points here, in UTF-16 code units there: every form is ASCII, so the two
find the same tags in the same order."""

import re
from dataclasses import dataclass

TIER12_TYPES = ("PERSON", "ORGANIZATION", "LOCATION", "EMAIL", "PHONE", "IDENTIFIER", "DOMAIN")
TIER3_TYPES = ("AMOUNT", "ADDRESS", "DOB")

_TAG = re.compile(
    r"\[(?:(" + "|".join(TIER12_TYPES) + r")_([0-9a-f]{16})|(" + "|".join(TIER3_TYPES) + r")_([0-9a-f]{16})_([1-9][0-9]{0,5})"
    r"|CARD_\*([0-9]{4})|PERSON_PENDING_([1-9][0-9]{0,5}))\]"
)
# A computation's handle, the whole text: the request's results namespace and its number, 1 to 999,999.
RESULT_TAG = re.compile(r"\[RESULT_([0-9a-f]{16})_([1-9][0-9]{0,5})\]")


@dataclass(frozen=True)
class Tag:
    """A tag read off a text: its kind (tier12, tier3, card or pending), its type where it has one, and where it stands."""

    kind: str
    type: str | None
    start: int
    end: int


def _parsed(match):
    if match.group(1) is not None:
        return Tag("tier12", match.group(1), match.start(), match.end())
    if match.group(3) is not None:
        return Tag("tier3", match.group(3), match.start(), match.end())
    if match.group(6) is not None:
        return Tag("card", None, match.start(), match.end())
    return Tag("pending", None, match.start(), match.end())


def tag_at(text, at):
    """The strict tag that begins at `at` of `text`, or None."""
    match = _TAG.match(text, at)
    return None if match is None else _parsed(match)


def parse_tags(text):
    """Every strict tag of a text, in order, with where it stands."""
    return [_parsed(match) for match in _TAG.finditer(text)]


def handles_in(text):
    """Every handle of a text, in order: its start and its text."""
    return [(match.start(), match.group(0)) for match in RESULT_TAG.finditer(text)]


__all__ = ["RESULT_TAG", "TIER12_TYPES", "TIER3_TYPES", "Tag", "handles_in", "parse_tags", "tag_at"]
