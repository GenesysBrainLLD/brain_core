"""Where a sealed payload's member is off its form, and the form that stands there: what this SDK's refusal says of an input it holds before
it seals, as the masker's says it of the same. The twin of packages/surface/src/payloadForms.ts, whose table of words the generator writes
here (generated.py, PAYLOAD_FORMS, PLACE_CODES), held to it by the common vectors. A path holds the names the table declares and the places of lists, and
no other: a member whose name is the caller's own -- a field's, a column's -- is said by its place among its object's."""

import re

from genesysbrain_client.formats import at_place, member_order

from .generated import PAYLOAD_FORMS, PLACE_CODES

_ANY_PLACE = re.compile("/[0-9]+(?=/|$)")
# The places each payload's table names, each with those above it: a name that leads to none of them is the caller's, or one the table does not tell apart.
_PLACES = {
    of: frozenset("/".join(place.split("/")[: n + 1]) for place in forms if not place.endswith("/{}") for n in range(1, place.count("/") + 1))
    for of, forms in PAYLOAD_FORMS.items()
}


def payload_place(of, payload, fault):
    """Where a fault leads to in `payload` (validate.py, fault_in), as a refusal may say it: its path, as deep as the table has a form for, its
    code, and by its place among its object's members, in the order JSON.parse lists them, a member whose name is none its object takes, or
    is the caller's where the table takes any ({}). What is under a name the table does not tell apart is said of its object whole."""
    at, stray = fault
    forms, declared = PAYLOAD_FORMS[of], _PLACES[of]
    path = place = deepest = ""
    here = payload
    for n, segment in enumerate(at):
        listed = isinstance(here, list)
        stranger = stray and n == len(at) - 1
        if not listed and (stranger or f"{place}/{segment}" not in declared):
            names = member_order(here) if isinstance(here, dict) else []
            if segment not in names or deepest != path or not (stranger or f"{place}/{{}}" in forms):
                break
            return {"path": path, "code": "unrecognized_keys" if stranger else "payload_invalid", "position": list(names).index(segment)}
        path += f"/{segment}"
        place += "/*" if listed else f"/{segment}"
        here = here[segment] if listed else here.get(segment) if isinstance(here, dict) else None
        if place in forms:
            deepest = path
    return {"path": deepest, "code": PLACE_CODES.get(deepest, "payload_invalid")}


def payload_issue(of, place):
    """A refused place as an issue says it, the form that stands there in the table's words; of a name its object does not take, where it takes
    the caller's own, the form of one too: the name may be off that alone."""
    forms, known = PAYLOAD_FORMS[of], _ANY_PLACE.sub("/*", place["path"])
    if "position" not in place:
        return {**place, "message": forms[known]}
    where, own = f"the member {at_place(place['position'])}", forms.get(known + "/{}")
    if place["code"] == "unrecognized_keys":
        said = f"{where}, is none the object declares" + ("" if own is None else f": {own}")
    else:
        said = f"{where}: {own or forms.get(known)}"
    return {**place, "message": said}


__all__ = ["payload_issue", "payload_place"]
