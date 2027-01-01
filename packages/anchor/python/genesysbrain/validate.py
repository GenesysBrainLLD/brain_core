r"""An instance read against a JSON Schema as the SDK reads every answer: the twin of `validate` in
packages/surface/src/jsonSchema.ts, the reading the gate and the TypeScript SDK share, in the same vocabulary and to the same
verdicts. Its messages are its own; packages/sdk/vectors.json holds its verdicts to TypeScript's, case by case.
WHERE PYTHON READS OTHERWISE. A boolean equals a boolean alone, where Python holds True equal to 1 and to 1.0. A number is read as
JavaScript holds it, a double: an integer by its value, where json reads 1.0 as a float, but a client's float a number however whole,
which json writes with its point; compared by its double, where json reads an integer past 2^53 exactly. A string's length is its code
points, as JSON Schema and len count it. A pattern is JavaScript's, read with its u flag, where re's $ matches before a final newline,
its . takes U+2028 and U+2029, its \s and \d take more than JavaScript's and its \s not U+FEFF, and it has no \p: so a pattern is
written again for re, construct by construct, under re.ASCII for \d, \w and \b; a construct this does not write again is a ValueError,
never a second reading of the pattern."""

import functools
import math
import re

from genesysbrain_client.formats import at_place, member_order

# How many levels -- a $ref, a composition, a member or an item -- the validator reads before it refuses a schema.
VALIDATE_DEPTH = 64

class _Missing:
    def __repr__(self):
        return "MISSING"


# What a pointer that names no node resolves to: None is JSON's null, a node a document may hold.
MISSING = _Missing()


class TooDeep(Exception):
    """A schema the validator cannot read whole, deeper than VALIDATE_DEPTH levels: raised, never an error among the others, so that
    no composition reads it as a branch that does not match."""


def is_object(value):
    return isinstance(value, dict)


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _double(value):
    """A number as JavaScript holds it: the double nearest its value, an integer past the doubles infinite."""
    try:
        return float(value)
    except OverflowError:
        return math.inf if value > 0 else -math.inf


def is_int(value):
    """Whether a value is a number JavaScript's Number.isInteger takes: finite, and whole."""
    return _is_number(value) and math.isfinite(_double(value)) and _double(value).is_integer()


def is_num(value):
    """Whether a value is a finite number."""
    return _is_number(value) and math.isfinite(_double(value))


def json_type(value):
    """The JSON type of a value, `integer` for a number whole by its value."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if _is_number(value):
        return "integer" if is_int(value) else "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return "unknown"


def jeq(a, b):
    """JSON's equality: a boolean equals a boolean alone, a number is its double, and an object's keys are a set."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if _is_number(a) and _is_number(b):
        return _double(a) == _double(b)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(jeq(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return len(a) == len(b) and all(key in b and jeq(a[key], b[key]) for key in a)
    if _is_number(a) or _is_number(b) or isinstance(a, (list, dict)) or isinstance(b, (list, dict)):
        return False
    return a == b


def pointer_get(root, ref):
    """The node a local pointer `#/a/b` names in `root`, or MISSING."""
    if not isinstance(ref, str) or not ref.startswith("#/"):
        return MISSING
    node = root
    for raw in ref[2:].split("/"):
        part = raw.replace("~1", "/").replace("~0", "~")
        if isinstance(node, dict) and part in node:
            node = node[part]
        elif isinstance(node, list) and re.fullmatch("[0-9]+", part) is not None and int(part) < len(node):
            node = node[int(part)]
        else:
            return MISSING
    return node


def resolver_of(root):
    """A resolver of `#/...` pointers against one root: a document, or the table's schemas under components."""
    return lambda ref: pointer_get(root, ref)


# ------------------------------------------------------------------ JavaScript's patterns, read with the u flag

# JavaScript's \s: its WhiteSpace and LineTerminator, as the body of a class of re.
_JS_WHITE = "\\t\\n\\x0b\\x0c\\r \\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff"
# What JavaScript's . takes without the s flag: every code point but its four line terminators.
_JS_DOT = "[^\\n\\r\\u2028\\u2029]"
# Every code point, a lone surrogate among them: JavaScript's [^] under the u flag.
_ANY = "[\\x00-\\U0010ffff]"
# The characters a u pattern may escape as themselves: its syntax characters and the slash.
_IDENTITY = frozenset("^$\\.*+?()[]{}|/")
_HEX = re.compile("[0-9A-Fa-f]+")
_GROUP_NAME = re.compile("<([A-Za-z_][A-Za-z0-9_]*)>")
# A bounded quantifier, {n}, {n,} or {n,m}, its lazy mark after it read on its own: under the u flag a brace is nothing else.
_QUANTIFIER = re.compile("[{]([0-9]+)(,([0-9]*))?[}]")


def _code_point(cp):
    """A code point as re reads it, escaped: never a character a class or a pattern would read as syntax."""
    return f"\\U{cp:08x}"


class _Reader:
    """A JavaScript pattern read construct by construct, each written again for re."""

    def __init__(self, pattern):
        self.pattern = pattern
        self.at = 0

    def refuse(self, why):
        raise ValueError(f"the pattern {self.pattern!r} is not read here: {why}")

    def peek(self, length=1):
        return self.pattern[self.at:self.at + length]

    def hex_digits(self, count):
        text = self.peek(count)
        if len(text) != count or _HEX.fullmatch(text) is None:
            self.refuse("an escape of hex digits cut short")
        self.at += count
        return int(text, 16)

    def unicode_escape(self):
        """After \\u: a code point, four hex digits or {hex}, a surrogate pair of two escapes read as one code point, as the u flag reads it."""
        if self.peek() == "{":
            end = self.pattern.find("}", self.at)
            digits = self.pattern[self.at + 1:end] if end > 0 else ""
            if _HEX.fullmatch(digits) is None or int(digits, 16) > 0x10FFFF:
                self.refuse("a \\u{...} escape out of Unicode")
            self.at = end + 1
            return int(digits, 16)
        cp = self.hex_digits(4)
        if 0xD800 <= cp <= 0xDBFF and self.peek(2) == "\\u" and _HEX.fullmatch(self.pattern[self.at + 2:self.at + 6] or "x") is not None:
            low = int(self.pattern[self.at + 2:self.at + 6], 16)
            if 0xDC00 <= low <= 0xDFFF:
                self.at += 6
                return 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00)
        return cp

    def escape(self, in_class):
        """After a backslash: ("char", code point), or ("set", the text of re that reads the same characters), or ("text", re's own)."""
        if self.at >= len(self.pattern):
            self.refuse("a backslash at its end")
        e = self.pattern[self.at]
        self.at += 1
        if e in "dDwW":
            return ("set", "\\" + e)
        if e == "s":
            return ("set", _JS_WHITE if in_class else f"[{_JS_WHITE}]")
        if e == "S":
            if in_class:
                self.refuse("\\S in a class")
            return ("set", f"[^{_JS_WHITE}]")
        if e == "b":
            return ("char", 0x08) if in_class else ("text", "\\b")
        if e == "B":
            if in_class:
                self.refuse("\\B in a class")
            return ("text", "\\B")
        simple = {"t": 0x09, "n": 0x0A, "v": 0x0B, "f": 0x0C, "r": 0x0D}
        if e in simple:
            return ("char", simple[e])
        if e == "0":
            if self.peek().isdigit():
                self.refuse("\\0 before a digit")
            return ("char", 0)
        if e in "123456789":
            if in_class:
                self.refuse("a backreference in a class")
            digits = e
            while self.peek().isdigit():
                digits += self.peek()
                self.at += 1
            return ("text", f"(?:\\{digits})")
        if e == "k":
            if in_class:
                self.refuse("a named backreference in a class")
            match = _GROUP_NAME.match(self.pattern, self.at)
            if match is None:
                self.refuse("a group's name re cannot hold")
            self.at = match.end()
            return ("text", f"(?P={match.group(1)})")
        if e == "x":
            return ("char", self.hex_digits(2))
        if e == "u":
            return ("char", self.unicode_escape())
        if e == "c":
            letter = self.peek()
            if not ("A" <= letter <= "Z" or "a" <= letter <= "z"):
                self.refuse("\\c without a letter")
            self.at += 1
            return ("char", ord(letter) % 32)
        if e in _IDENTITY or (in_class and e == "-"):
            return ("char", ord(e))
        self.refuse(f"the escape \\{e}, which the u flag refuses or this does not write again")

    def class_atom(self):
        """One atom of a class: a code point, or a set of them."""
        c = self.pattern[self.at]
        self.at += 1
        if c == "\\":
            kind, value = self.escape(in_class=True)
            return (kind, value)
        return ("char", ord(c))

    def character_class(self):
        """After `[`: the class to its `]`, written again with every code point escaped, and its ranges kept."""
        negated = self.peek() == "^"
        if negated:
            self.at += 1
        if self.peek() == "]":
            self.at += 1
            return _ANY if negated else "(?!)"
        parts = []
        while True:
            if self.at >= len(self.pattern):
                self.refuse("a class not closed")
            if self.peek() == "]":
                self.at += 1
                break
            kind, value = self.class_atom()
            if self.peek() == "-" and self.pattern[self.at + 1:self.at + 2] not in ("]", ""):
                self.at += 1
                end_kind, end = self.class_atom()
                if kind != "char" or end_kind != "char":
                    self.refuse("a class escape in a range")
                if value > end:
                    self.refuse("a range out of order")
                parts.append(f"{_code_point(value)}-{_code_point(end)}")
                continue
            parts.append(_code_point(value) if kind == "char" else value)
        return "[" + ("^" if negated else "") + "".join(parts) + "]"

    def group_opening(self):
        """After `(`: the group's opening as re writes it, a named group's name as re spells one, (?P<name>)."""
        if self.peek(2) == "?<" and self.peek(3) not in ("?<=", "?<!"):
            match = _GROUP_NAME.match(self.pattern, self.at + 1)
            if match is None:
                self.refuse("a group's name re cannot hold")
            self.at = match.end()
            return f"(?P<{match.group(1)}>"
        for opening in ("?:", "?=", "?!", "?<=", "?<!"):
            if self.peek(len(opening)) == opening:
                self.at += len(opening)
                return "(" + opening
        if self.peek() == "?":
            self.refuse("a group's form JavaScript's u flag does not read")
        return "("

    def write(self):
        out = []
        while self.at < len(self.pattern):
            c = self.pattern[self.at]
            self.at += 1
            if c == "\\":
                kind, value = self.escape(in_class=False)
                out.append(_code_point(value) if kind == "char" else value)
            elif c == "[":
                out.append(self.character_class())
            elif c == "(":
                out.append(self.group_opening())
            elif c == ".":
                out.append(_JS_DOT)
            elif c == "$":
                out.append("\\Z")
            elif c == "^":
                out.append("\\A")
            elif c == "{":
                match = _QUANTIFIER.match(self.pattern, self.at - 1)
                if match is None:
                    self.refuse("a brace that bounds nothing, which the u flag refuses")
                self.at = match.end()
                out.append(match.group(0))
            elif c in ")|*+?":
                out.append(c)
            elif c == "}":
                self.refuse("a brace that closes nothing, which the u flag refuses")
            else:
                out.append(_code_point(ord(c)))
        return "".join(out)


@functools.lru_cache(maxsize=512)
def js_pattern(pattern):
    """The compiled re that reads as JavaScript's `new RegExp(pattern, 'u')` reads, or ValueError."""
    if not isinstance(pattern, str):
        raise ValueError("a pattern is a string")
    written = _Reader(pattern).write()
    try:
        return re.compile(written, re.ASCII)
    except re.error as error:
        raise ValueError(f"the pattern {pattern!r} is not read here: {error}") from error


def pattern_finds(pattern, text):
    """Whether JavaScript's `new RegExp(pattern, 'u').test(text)` holds: found anywhere in the text, as test finds it."""
    return js_pattern(pattern).search(text) is not None


# ------------------------------------------------------------------ the validator


def validate(instance, schema, resolve, at="$", depth=0, client=False):
    """The errors of `instance` against `schema` in the vocabulary of the surface's schemas, each a line; none when it holds.
    Raises TooDeep past VALIDATE_DEPTH levels. With `client`, a client's input: a member's name no property declares is said by its
    place among the members, never written."""
    if depth > VALIDATE_DEPTH:
        raise TooDeep(f"{at}: the schema is deeper than {VALIDATE_DEPTH} levels")
    if schema is True or (is_object(schema) and len(schema) == 0):
        return []
    if schema is False:
        return [f"{at}: no value is allowed"]
    if not is_object(schema):
        return []
    if "$ref" in schema:
        target = resolve(schema["$ref"])
        if target is MISSING:
            return [f"{at}: $ref {schema['$ref']!r} does not resolve"]
        return validate(instance, target, resolve, at, depth + 1, client)
    errors = []
    if "type" in schema:
        declared = schema["type"]
        types = declared if isinstance(declared, list) else [declared]
        actual = json_type(instance)
        if not (actual in types or (actual == "integer" and "number" in types)):
            return [f"{at}: a {actual}, not {declared!r}"]
    if "const" in schema and not jeq(instance, schema["const"]):
        errors.append(f"{at}: not {schema['const']!r}")
    if "enum" in schema and isinstance(schema["enum"], list) and not any(jeq(instance, value) for value in schema["enum"]):
        errors.append(f"{at}: not one of {schema['enum']!r}")
    if is_object(instance):
        properties = schema["properties"] if is_object(schema.get("properties")) else {}
        for name in schema["required"] if isinstance(schema.get("required"), list) else []:
            if name not in instance:
                errors.append(f"{at}: lacks {name}")
        additional = schema.get("additionalProperties")
        # Its members in the order JSON.parse lists them, as the TypeScript twin reads them: one member at one place, one error at one rank.
        for index, name in enumerate(member_order(instance)):
            value = instance[name]
            # A member's name read against propertyNames, as a value is: the name is the instance there.
            member = f"the member {at_place(index)}" if client else name
            if "propertyNames" in schema:
                errors.extend(validate(name, schema["propertyNames"], resolve, f"{at}: the name of {member}", depth + 1, client))
            if name in properties:
                errors.extend(validate(value, properties[name], resolve, f"{at}.{name}", depth + 1, client))
            elif additional is False:
                errors.append(f"{at}: {member}, is not allowed" if client else f"{at}: property {name} is not allowed")
            elif is_object(additional):
                errors.extend(validate(value, additional, resolve, f"{at}[{member}]" if client else f"{at}.{name}", depth + 1, client))
    if isinstance(instance, list):
        # A list past its bound is refused by its bound alone, before its items are read and before the scan for repetitions: a client's
        # thousands of items cost one comparison.
        if is_int(schema.get("maxItems")) and len(instance) > schema["maxItems"]:
            return [*errors, f"{at}: more than {schema['maxItems']} items"]
        # A tuple's place read against its own schema, by its position (prefixItems), and items against the places past them alone, as
        # draft 2020-12 reads the two; a place the list does not reach is a length's to refuse (minItems), never prefixItems'.
        places = schema["prefixItems"] if isinstance(schema.get("prefixItems"), list) else []
        for index, value in enumerate(instance):
            if index < len(places):
                errors.extend(validate(value, places[index], resolve, f"{at}[{index}]", depth + 1, client))
            elif "items" in schema:
                errors.extend(validate(value, schema["items"], resolve, f"{at}[{index}]", depth + 1, client))
        if is_int(schema.get("minItems")) and len(instance) < schema["minItems"]:
            errors.append(f"{at}: fewer than {schema['minItems']} items")
        # A repeat named by its place, from 0, never by what it holds: a list of ids refused quotes none of them.
        if schema.get("uniqueItems") is True:
            for index, y in enumerate(instance):
                if any(jeq(x, y) for x in instance[:index]):
                    errors.append(f"{at}[{index}]: repeats an item before it")
    if isinstance(instance, str):
        # Lengths in code points, as JSON Schema counts a string's length.
        length = len(instance)
        if is_int(schema.get("minLength")) and length < schema["minLength"]:
            errors.append(f"{at}: shorter than {schema['minLength']}")
        if is_int(schema.get("maxLength")) and length > schema["maxLength"]:
            errors.append(f"{at}: longer than {schema['maxLength']}")
        if isinstance(schema.get("pattern"), str) and not pattern_finds(schema["pattern"], instance):
            errors.append(f"{at}: does not match {schema['pattern']}")
    if is_num(instance):
        if is_num(schema.get("minimum")) and _double(instance) < _double(schema["minimum"]):
            errors.append(f"{at}: below {schema['minimum']}")
        if is_num(schema.get("maximum")) and _double(instance) > _double(schema["maximum"]):
            errors.append(f"{at}: above {schema['maximum']}")
    for sub in schema["allOf"] if isinstance(schema.get("allOf"), list) else []:
        errors.extend(validate(instance, sub, resolve, at, depth + 1, client))
    if isinstance(schema.get("anyOf"), list) and not any(len(validate(instance, sub, resolve, at, depth + 1, client)) == 0 for sub in schema["anyOf"]):
        errors.append(f"{at}: matches none of anyOf")
    if isinstance(schema.get("oneOf"), list):
        branches = [validate(instance, sub, resolve, at, depth + 1, client) for sub in schema["oneOf"]]
        matched = sum(1 for found in branches if not found)
        # Where no branch holds, each one's first error says the form it asks, so that a refusal names what would hold.
        if matched == 0:
            prefix = f"{at}: "
            forms = ", or ".join(found[0][len(prefix):] if found[0].startswith(prefix) else found[0] for found in branches)
            errors.append(f"{at}: matches 0 branches of oneOf, not one: {forms}")
        elif matched != 1:
            errors.append(f"{at}: matches {matched} branches of oneOf, not one")
    return errors


def _form_of(instance, forms):
    """Of a union's forms, the one that reads a value of this kind: a list's, or the object's that names most of its members; None for a
    plain value."""
    if isinstance(instance, list):
        return next((form for form in forms if form.get("type") == "array"), None)
    if not is_object(instance):
        return None
    named = lambda form: form["properties"] if is_object(form.get("properties")) else {}
    objects = [form for form in forms if form.get("type") == "object"]
    return max(objects, key=lambda form: (sum(1 for name in named(form) if name in instance), len(named(form))), default=None)


def _deref(schema, resolve):
    """A schema with its `$ref`s followed to the node they name, each once; None where one does not resolve or comes back to itself."""
    followed = set()
    while is_object(schema) and isinstance(schema.get("$ref"), str):
        if schema["$ref"] in followed:
            return None
        followed.add(schema["$ref"])
        schema = resolve(schema["$ref"])
    return None if schema is MISSING else schema


def fault_in(instance, schema, resolve):
    """Where `instance` is first off `schema`, as a payload's reader says where one is: the members' names and the lists' places that lead to
    the value off its form, and whether the last name is what is wrong, one no property declares -- a name's fault before a missing member's
    and that before a value's; None where it holds. Of a union, the place inside the form that reads a value of its kind (_form_of). The twin
    of the TypeScript SDK's faultIn (packages/surface/src/jsonSchema.ts)."""
    if not validate(instance, schema, resolve, client=True):
        return None
    node = _deref(schema, resolve)
    if not is_object(node):
        return (), False
    forms = [form for union in ("oneOf", "anyOf") for form in (node[union] if isinstance(node.get(union), list) else [])]
    forms = [form for form in (_deref(form, resolve) for form in forms) if is_object(form)]
    if forms:
        form = _form_of(instance, forms)
        return (None if form is None else fault_in(instance, form, resolve)) or ((), False)
    under = None
    if isinstance(instance, list):
        within = not (is_int(node.get("maxItems")) and len(instance) > node["maxItems"]) and not (is_int(node.get("minItems")) and len(instance) < node["minItems"])
        places = node["prefixItems"] if isinstance(node.get("prefixItems"), list) else []
        for index, item in enumerate(instance if within else ()):
            under = fault_in(item, places[index] if index < len(places) else node.get("items", True), resolve)
            if under is not None:
                return (index, *under[0]), under[1]
    if is_object(instance):
        declared = node["properties"] if is_object(node.get("properties")) else {}
        names = member_order(instance)
        for name in names:
            if (name not in declared and node.get("additionalProperties") is False) or ("propertyNames" in node and validate(name, node["propertyNames"], resolve, client=True)):
                return (name,), True
        for name in node["required"] if isinstance(node.get("required"), list) else []:
            if name not in instance:
                return (name,), False
        for name in names:
            under = fault_in(instance[name], declared[name] if name in declared else node.get("additionalProperties", True), resolve)
            if under is not None:
                return (name, *under[0]), under[1]
    return (), False


__all__ = [
    "MISSING", "VALIDATE_DEPTH", "TooDeep", "fault_in", "is_int", "is_num", "is_object", "jeq", "js_pattern", "json_type", "pattern_finds", "pointer_get", "resolver_of",
    "validate",
]
