// What a declared type and a typed write share on the wire, one copy for the core, the masker, the surface and the clients: the kinds a
// field is written in, the successions, a typed write's selector -- its type's id and version, `typ_<24 hex>@<version>`, a member of the
// envelope's protected header that its payload restates --, and whether a record's value is of its field's kind. Types alone and pure
// functions: no runtime's API.

/** The eight kinds a field is written in. */
export const FIELD_TYPES = Object.freeze(['string', 'number', 'date', 'entity', 'amount', 'identifier', 'boolean', 'list'] as const);
export type FieldType = (typeof FIELD_TYPES)[number];

/** How a unit's statements follow one another: `state`, one value at a time, a later one replacing it; `each`, occurrences, none replacing another. */
export const SUCCESSIONS = Object.freeze(['state', 'each'] as const);
export type Succession = (typeof SUCCESSIONS)[number];

/** A type's id, as the catalog mints it. */
export const TYPED_ID = /^typ_[a-f0-9]{24}$/;

/** A version's number: from 1, six digits at most, as a header's member is bounded. */
const VERSION = /^[1-9][0-9]{0,5}$/;

/** A typed write's selector, as the envelope's header writes it: its type's id, `@` and its version. */
export const SELECTOR = /^typ_[a-f0-9]{24}@[1-9][0-9]{0,5}$/;

/** The selector of a type's version. */
export function selectorOf(typeId: string, version: number): string {
    if (!TYPED_ID.test(typeId) || !VERSION.test(String(version))) throw new RangeError("a selector names a type's id and a version from 1");
    return `${typeId}@${version}`;
}

/** A selector's type id and version, or null for a text of no selector's form. */
export function selectorParts(selector: unknown): { readonly typeId: string; readonly version: number } | null {
    if (typeof selector !== 'string' || !SELECTOR.test(selector)) return null;
    const at = selector.indexOf('@');
    return { typeId: selector.slice(0, at), version: Number(selector.slice(at + 1)) };
}

/**
 * The most records a typed write carries: what one version's third stage writes at the most, eight sections of sixty records
 * (services/core/src/ingest/document/stageThree.ts, MAX_RECORD_SECTIONS; records.ts, MAX_RECORDS), held to them by a lesson.
 */
export const TYPED_RECORDS_MOST = 480;

/** The highest version of a type a typed write names. */
export const TYPE_VERSION_MOST = 999_999;

/** A day as a date field writes it: a year, its month, or a day of that month. */
const DATE = /^([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?$/;

/**
 * Whether a text is a date as a date field and its default write it, the one predicate of both: a year from 0001, a month of it, or a day that
 * month holds in the proleptic Gregorian calendar (its 29 February a leap year's alone). A form the calendar holds no day of is none.
 */
export function dateHolds(text: string): boolean {
    const parts = DATE.exec(text);
    if (parts === null || Number(parts[1]) < 1) return false;
    if (parts[2] === undefined) return true;
    const [year, month] = [Number(parts[1]), Number(parts[2])];
    if (month < 1 || month > 12) return false;
    if (parts[3] === undefined) return true;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
    return Number(parts[3]) >= 1 && Number(parts[3]) <= days;
}

/** The most items a list field holds, as a type's default list is bounded (services/core/src/catalog/contractRule.ts). */
export const LIST_MOST = 64;

/** The magnitudes a number is held safely within: 2^53 - 1 at the most, every whole number below it a double's own; none below 10^-6 but zero, which a runtime writes by an exponent. */
export const NUMBER_MOST = Number.MAX_SAFE_INTEGER;
export const NUMBER_LEAST = 0.000001;

/**
 * A number as its digits read -- its magnitude in decimal, no sign and no exponent --, as a record's value and a type's default are masked, so that
 * a card's or a phone's digits are read whatever sign or form they came in; null where it is not held safely, which refuses it.
 */
export function numberDigits(value: number): string | null {
    const size = Math.abs(value);
    return Number.isFinite(value) && size <= NUMBER_MOST && (size === 0 || size >= NUMBER_LEAST) ? String(size) : null;
}

/**
 * Whether a record's value is of its field's kind, as a client writes it in clear: a text for a string, an identifier, an entity's name and
 * an amount as written; a number held safely (numberDigits); a date's day; a boolean; a list of texts, LIST_MOST at most. An empty text is no value.
 */
export function valueHolds(type: FieldType, value: unknown): boolean {
    const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
    switch (type) {
        case 'string': case 'identifier': case 'entity': case 'amount': return text(value);
        case 'number': return typeof value === 'number' && numberDigits(value) !== null;
        case 'date': return typeof value === 'string' && dateHolds(value);
        case 'boolean': return typeof value === 'boolean';
        case 'list': return Array.isArray(value) && value.length <= LIST_MOST && value.every(text);
    }
}

/** A field of a typed write's contract, as the ingest's call carries it to the masker: its name, its kind, whether a record must state it, its default. */
export type TypedField = { readonly name: string; readonly type: FieldType; readonly required: boolean; readonly default?: unknown };

/**
 * A field of the type's unit key, and its values as the type's rows store them, masked, each once: how a record's key is written already. `cut`,
 * where they are not told to the end: `tags`, of those that hold a tag some may be missing; `words`, of those in clear too.
 */
export type TypedKey = { readonly field: string; readonly stored: readonly string[]; readonly cut?: (typeof KEY_CUTS)[number] };
export const KEY_CUTS = Object.freeze(['tags', 'words'] as const);

/** The most values of a field of the key that a call carries. */
export const KEY_VALUES_MOST = 8_192;

/**
 * The contract a typed write is held to, as the core read its version in the write's first statement and the ingest's call carries it: the
 * type's id, version and name, its fields in their order, and those of its unit's key whose value the masking writes one way in every record.
 */
export type TypedContract = {
    readonly typeId: string; readonly version: number; readonly typeName: string; readonly fields: readonly TypedField[]; readonly key?: readonly TypedKey[];
};

/** A typed write's selector as its payload restates it. */
export type TypedSelector = { readonly id: string; readonly version: number };

/**
 * A typed write's records as the masker answers them: its selector; each record's values masked, its fields in the contract's order; where
 * each record's lines start in the masked text, in UTF-16 units, what the first stage cites its passage by; and each record's digest (RECORD_MAC).
 */
export type TypedRecords = {
    readonly type: TypedSelector; readonly records: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly at: readonly number[]; readonly macs: readonly string[];
};

/**
 * A typed record's digest, which the masker makes in its write's masking over its lines, its Space, its write, its version and its place in the
 * write, and checks where a source sends its text: 32 bytes in base64url. A record proved by its own write, never by another's words.
 */
export const RECORD_MAC = /^[A-Za-z0-9_-]{43}$/;

/** A typed record's text in a source, bound to its record: the text's place among the source's, its Space, its write, its version's selector, its place in the write and its digest. */
export type RecordBinding = {
    readonly at: number; readonly space: string; readonly write: string; readonly version: string; readonly ordinal: number; readonly mac: string;
};

/**
 * A value as the canonical text writes it: a text as it is, a list's items each on a line of its own, a boolean as JSON writes it, a number by its
 * digits (numberDigits), a sign apart before them, so that the masking reads the digits whole and the value keeps its sign.
 */
export function renderedParts(value: unknown): readonly string[] {
    if (Array.isArray(value)) return value.map((item) => escapedLines(String(item)));
    if (typeof value === 'number') return [`${value < 0 ? '- ' : ''}${numberDigits(value) ?? JSON.stringify(value)}`];
    return [escapedLines(typeof value === 'string' ? value : JSON.stringify(value))];
}

/** The mark of a value's line's end in its rendering, and each kind's letter after it: a line feed, a carriage return, both. */
const MARK = '\u00b6';
const KIND: Readonly<Record<string, string>> = { '\n': 'n', '\r': 'r', '\r\n': 'c' };
const LINE_OF: Readonly<Record<string, string>> = { n: '\n', r: '\r', c: '\r\n' };

/** The mark that ends a rendered line its value ends with white space, or leaves empty after its field's name: what a trim of the line keeps. */
const GUARD = `${MARK}.`;

/**
 * A value as the rendering writes it: each line's end a line feed and the mark of its kind, `\u00b6n `, `\u00b6r ` or `\u00b6c `, which no field's
 * header begins with, a mark doubled, and a line its white space ends, or an empty first one, closed by GUARD: no value writes another line or
 * item, and a trimmed cut (cut.ts) holds it as written; undone by unescapedLines. `closed` false leaves its last line open, a prefix's (escapedOffset).
 */
export const escapedLines = (text: string, closed = true): string => {
    const lines = text.replaceAll(MARK, MARK + MARK).replace(/\r\n|\r|\n/gu, (end) => `\n${MARK}${KIND[end]!} `).split('\n');
    return lines.map((line, i) => ((closed || i < lines.length - 1) && ((i === 0 && line === '') || /\s$/u.test(line)) ? line + GUARD : line)).join('\n');
};

/** What a value's rendering writes for the value's own (escapedLines): a line's end with its kind's mark, a mark doubled, the guard. */
const LINE_MARKS = new RegExp(`\n${MARK}([nrc]) |${MARK}${MARK}|${MARK}\\.(?=\n|$)`, 'gu');

/** The same, the guard with the white space it closes: under a tag, that line would end without it, and be written again with no guard. */
const LINE_MARKS_SPACED = new RegExp(`${LINE_MARKS.source}|(?<!\\s)\\s+${MARK}\\.(?=\n|$)`, 'gu');

/** A value as it was, its rendering's marks read back (escapedLines). */
export const unescapedLines = (text: string): string => text.replace(LINE_MARKS,
    (all, kind?: string) => (kind !== undefined ? LINE_OF[kind]! : all === MARK + MARK ? MARK : ''));

/** Where an offset of a value stands in its rendering (escapedLines). */
export const escapedOffset = (text: string, at: number): number => escapedLines(text.slice(0, at), false).length;

/** A value's stretch of a text, by its field's name, in UTF-16 units. */
export type ValueStretch = { readonly field: string; readonly start: number; readonly end: number };

/**
 * A record's lines of the canonical text, its header and the blank line after it aside: a field's value after its name, a list's item a line
 * each, in its fields' order, and each value's stretch: what its third stage states of it, and where an erasure finds it in its passage.
 */
export function recordLines(record: Readonly<Record<string, unknown>>, fields: ReadonlyArray<{ readonly name: string }>): {
    readonly text: string; readonly stretches: readonly ValueStretch[];
} {
    let text = '';
    const stretches: ValueStretch[] = [];
    for (const field of fields) {
        if (!Object.hasOwn(record, field.name)) continue;
        for (const part of renderedParts(record[field.name])) {
            if (text.length > 0) text += '\n';
            const start = text.length + field.name.length + 2;
            text += `${field.name}: ${part}`;
            stretches.push({ field: field.name, start, end: start + part.length });
        }
    }
    return { text, stretches };
}

/**
 * The one text a typed write's masking reads (services/masker/src/calls/ingestMask.ts): each record its type's name and place, then its lines
 * (recordLines), a blank line after; each value's stretch and each record's start, in UTF-16 units. The template's words are the catalog's
 * names alone, so that what the masking reads of a value is the value's.
 */
export function renderRecords(typeName: string, records: ReadonlyArray<Readonly<Record<string, unknown>>>, fields: readonly TypedField[]): {
    readonly text: string; readonly stretches: ReadonlyArray<readonly ValueStretch[]>; readonly starts: readonly number[];
} {
    let text = '';
    const starts: number[] = [];
    const stretches = records.map((record, i) => {
        starts.push(text.length);
        text += `${typeName} ${i + 1}\n`;
        const lines = recordLines(record, fields);
        const at = text.length;
        text += lines.text.length === 0 ? '\n' : `${lines.text}\n\n`;
        return lines.stretches.map((s) => ({ field: s.field, start: at + s.start, end: at + s.end }));
    });
    return { text, stretches, starts };
}

/** A stretch of a typed write's rendering that is no value's; `inValue`, one among a value's own lines. */
export type ContractStretch = { readonly start: number; readonly end: number; readonly inValue?: true };

/**
 * What a typed write's rendering (renderRecords) writes that is no value's, by start: each record's header, its fields' names and the lines
 * between them, the contract's words; and inside a value the marks of its lines (LINE_MARKS_SPACED). Its masking reads them, and masks none.
 */
export function contractStretches(rendered: { readonly text: string; readonly stretches: ReadonlyArray<readonly ValueStretch[]> }): ContractStretch[] {
    const out: ContractStretch[] = [];
    let at = 0;
    for (const value of rendered.stretches.flat()) {
        out.push({ start: at, end: value.start });
        for (const m of rendered.text.slice(value.start, value.end).matchAll(LINE_MARKS_SPACED)) out.push({ start: value.start + m.index, end: value.start + m.index + m[0].length, inValue: true });
        at = value.end;
    }
    out.push({ start: at, end: rendered.text.length });
    return out;
}

/**
 * Why a typed write's value is refused: of no kind its field takes, a required field left out, a field its contract does not hold, a tag
 * copied that its writer reads in clear in no writing (copies.ts), something of it that its text's masking hides and no tag of its own can
 * stand for, as a part of a datum read across its edge.
 */
export const RECORD_ISSUES = Object.freeze(['kind', 'required', 'unknown_field', 'copied_tag', 'crossed', 'empty'] as const);
export type RecordIssue = (typeof RECORD_ISSUES)[number];

/** The most issues a refusal of records names: what an answer of the core names (services/core/src/http/problem.ts, MAX_ISSUES). */
export const RECORD_ISSUES_MOST = 16;

/** A refused value's path: its record's place from 0, its field's name, and a list's item's place where it is one. */
export const RECORD_PATH = /^\/records\/(0|[1-9][0-9]{0,5})(\/[a-z][a-z0-9_]{0,62}(\/(0|[1-9][0-9]?))?)?$/;

/**
 * A refused value of a record: its path and why. A member its contract does not hold is never named as written: its path is its record's,
 * `position` its place among that record's members, in the order JSON.parse lists them.
 */
export type RecordRefusal = { readonly path: string; readonly code: RecordIssue; readonly position?: number };
