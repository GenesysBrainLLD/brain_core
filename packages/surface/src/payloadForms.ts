// WHAT A REFUSAL SAYS OF A PAYLOAD OFF ITS FORM: the place, and the form that stands there, in the words of one table. A payload is what a
// client sends the masker, sealed in its envelope or in plain at the edge: a write's, a search's, a turn's, a history's, an opened tool's,
// a list of identities'. Every door that refuses one says it from here -- the core for the sealed door, which learns of a payload this much
// and no more, the edge, and the two SDKs for what they hold before they seal (the Python SDK by the table the generator writes) --, so
// that one fault reads alike wherever it is met. THE TRAP is a name: in a tool's call the members of `where` and of `cell` are fields' and
// columns' names as the client wrote them, and may be anybody's. A path holds the names this table declares and the places of lists, and
// no other: a member whose name is the client's is said by its place among its object's (payloadPlace). Pure: no schema library.

import {
    COLUMN_MOST, COMPARATORS, COMPUTE_MOST_VALUES, CURSOR_MOST, LINE_FILTERS, LIST_PAIRS_MOST, OPENED_TOOLS, PAYLOAD_MAX_CONTAINERS, PAYLOAD_MAX_DEPTH, PAYLOAD_PATH, PLAN_MOST_STEPS, REPLACES_BECAUSE,
    ROW_ID_MOST_UNITS, ROW_LABEL_MOST_UNITS, SEARCH_FIELDS, SEARCH_MOST_FIELDS, SEARCH_MOST_ROWS, SEARCH_MOST_SPACES, SOURCES, SPEAKERS, STEP_OPS, TYPED_RECORDS_MOST, TYPE_VERSION_MOST, QUESTION_WANTS,
    VERSION_MOST, WHOLE_MOST, WRITERS_MOST,
    type FormFault, type OpenedToolName, type PayloadIssueCode, type PayloadRefusal, type ToolMember,
} from '../../masker-wire/src/index.ts';
import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES } from '../../seal/src/formats.ts';
import { atPlace, unknownMember } from './jsonSchema.ts';

/** A payload, by the operation its envelope names, or the edge's list of identities. */
export type PayloadName = 'ingest' | 'search' | 'chat' | 'history' | 'identities' | OpenedToolName;

/** The forms of a payload by place: a JSON Pointer of the names declared, `*` any place of a list, `{}` any member whose name is the client's. */
type Forms = Readonly<Record<string, string>>;

const oneOf = (list: readonly string[]): string => `One of ${list.join(', ')}`;
const number = (n: number): string => n.toLocaleString('en-US');

const SPACE = "A Space's id, space_ and 24 lowercase hex, as the server mints it";
const SPACES: Forms = { '/spaces': `A list of 1 to ${SEARCH_MOST_SPACES} Spaces' ids, each once, each space_ and 24 lowercase hex, as the server mints it`, '/spaces/*': SPACE };
const WRITER = "mine, for your own rows, or an app's id, app_ and 24 lowercase hex";
const writers = (at: string): Forms => ({ [at]: `A list of 1 to ${WRITERS_MOST} writers, each once, each ${WRITER}`, [`${at}/*`]: WRITER });
const SPEAKER = oneOf(SPEAKERS);
const SOURCE = oneOf(SOURCES);
const CONSENT = '{mode: masked} or {mode: clear}';
const MARK = `1 to ${CLEAR_NAMES_MOST} names, each once and none blank, each of at most ${CLEAR_NAME_BYTES} bytes of UTF-8 and of no control character`;
const TEXT = 'A text, not empty';
const DOCUMENT = "A document's id, doc_ and 32 lowercase hex, as a reply names it";

const INGEST: Forms = {
    '/memoryId': '32 lowercase hex',
    '/content': "A string, empty only on a document's page, whose provenance names its sourceDoc and pageNumber",
    '/publishToSpace': "true, published to its Space for its members to read; false or none, its writer's alone",
    '/speaker': SPEAKER,
    '/source': SOURCE,
    '/provenance': "A document's page alone, each member a string as the PDF client writes it: sourceDoc, pageNumber, docType, pages, version, closes",
    '/replaces': `A memory's write alone, no provenance: {document: doc_ and 32 lowercase hex, because: ${REPLACES_BECAUSE.join(' or ')}, version: a whole number from 1 to ${number(VERSION_MOST)}, if you name the one you read}`,
    '/type': `{id: typ_ and 24 lowercase hex, version: a whole number from 1 to ${number(TYPE_VERSION_MOST)}}, a typed write's: its records beside it, and neither content nor provenance`,
    '/records': `A list of 1 to ${TYPED_RECORDS_MOST} records, a typed write's: its type beside it, each an object of the type's fields by name`,
    '/records/*': "An object of the type's fields by name, each name in snake case",
    '/records/*/{}': "A field's value, of the kind its type declares",
    '/consent': '{mode: masked}: a write is answered with nothing to read in clear',
};

const SEARCH: Forms = {
    '/question': 'A string, not empty: what you ask, as you would write it',
    ...SPACES,
    '/want': oneOf(QUESTION_WANTS),
    '/limit': `A whole number from 1 to ${SEARCH_MOST_ROWS}`,
    '/fields': `1 to ${SEARCH_MOST_FIELDS} of a row's fields, each once: ${SEARCH_FIELDS.join(', ')}`,
    ...writers('/writers'),
    '/source': SOURCE,
    '/clear': MARK,
    '/consent': CONSENT,
};

const CHAT: Forms = { '/text': 'A string, not empty: what you say, as you would write it', '/speaker': SPEAKER, '/clear': MARK, '/consent': CONSENT };

/** A whole number's form, from the least a member takes. */
const whole = (least = 1): string => `A whole number from ${least} to ${WHOLE_MOST}`;
/** One value of a form or a list of them, and an item of the list. */
const orList = (at: string, one: string): Forms => ({ [at]: `${one}; or a list of them, one at least`, [`${at}/*`]: one });

const OPERAND = 'An amount\'s tag as a reply writes it, - before it allowed; a plain number; or {step: n}, a step before this one';
const COLUMN = `A column: its name as the table's first line writes it, a list of names, or a cell's place, 1 to ${COLUMN_MOST} after the line's first, -1 to -${COLUMN_MOST} from the last`;

/** A step's rows, at each of the keys an operation reads them by. */
const rowsForms = (at: string): Forms => ({
    [at]: `Rows listed, ${number(COMPUTE_MOST_VALUES)} at most, each {id, label, value}; {step: n}, a step before this one; or a table's lines, {value: its column, ${LINE_FILTERS.slice(0, 3).join(', ')}, ...}`,
    [`${at}/*`]: '{id, label, value}, each of them and no other member',
    [`${at}/*/id`]: `A text of 1 to ${ROW_ID_MOST_UNITS} characters, the id of no other row`,
    [`${at}/*/label`]: `A text of at most ${ROW_LABEL_MOST_UNITS} characters`,
    [`${at}/*/value`]: OPERAND,
    ...orList(`${at}/doc`, DOCUMENT), ...orList(`${at}/page`, whole()), ...orList(`${at}/table`, whole()), ...orList(`${at}/lines`, whole()), ...orList(`${at}/skip`, whole()),
    [`${at}/from`]: whole(), [`${at}/to`]: whole(),
    ...orList(`${at}/contains`, TEXT), ...orList(`${at}/contains_any`, TEXT),
    [`${at}/cell`]: "{a column's name: the text its cell holds, a list of texts, or a number}, one at least", [`${at}/cell/{}`]: 'A text, not empty, a list of them, or a number',
    [`${at}/value`]: COLUMN, [`${at}/distinct`]: COLUMN, [`${at}/label`]: `${COLUMN}; or a list of columns`,
});

const STEPS: Forms = {
    '/steps': `A list of 1 to ${PLAN_MOST_STEPS} steps, each {op: its operation, and the keys that operation reads}`,
    '/steps/*': '{op: its operation, and exactly the keys that operation reads}, of sum, mean, min and max either values or rows',
    '/steps/*/op': oneOf(STEP_OPS),
    '/steps/*/values': `A list of 1 to ${number(COMPUTE_MOST_VALUES)} operands, two for ratio and percent_change, one for abs`,
    ...Object.fromEntries(['values/*', 'threshold', 'a', 'b'].map((key) => [`/steps/*/${key}`, OPERAND])),
    '/steps/*/cmp': oneOf(COMPARATORS),
    '/steps/*/n': `A whole number from 1 to ${number(COMPUTE_MOST_VALUES)}`,
    '/steps/*/order': 'One of asc, desc',
    ...Object.fromEntries(['condition', 'when_true', 'when_false'].map((key) => [`/steps/*/${key}`, '{step: n}, a step before this one'])),
    ...rowsForms('/steps/*/rows'), ...rowsForms('/steps/*/left'), ...rowsForms('/steps/*/right'),
};

/** A tool's member's forms, by its kind (packages/masker-wire/src/tools.ts), at its place in the call. */
function memberForms(member: ToolMember, at: string): Forms {
    switch (member.kind) {
        case 'identity': return { [at]: "An identity, one text, not empty: its name as written, or its tag as a reply writes it" };
        case 'words': return { [at]: TEXT };
        case 'wordsOrList': return orList(at, TEXT);
        case 'document': return { [at]: DOCUMENT };
        case 'documents': return orList(at, DOCUMENT);
        case 'type': return { [at]: "A type's name as the catalog writes it, 3 to 63 characters in snake case, or table_line for the lines of every table" };
        case 'whole': return { [at]: whole(member.least) };
        case 'wholes': return orList(at, whole(member.least));
        case 'period': return { [at]: 'A day, YYYY-MM-DD; or a list of two, the first and the last', [`${at}/*`]: 'A day, YYYY-MM-DD' };
        case 'choice': return { [at]: oneOf(member.choices ?? []) };
        case 'cursor': return {
            [at]: `The next_cursor a reply gave, as it gave it: a list of 1 to ${CURSOR_MOST} whole numbers and keys`,
            [`${at}/*`]: 'A whole number or a key as the next_cursor gave it, a Space among them one the call names',
        };
        case 'record': return { [at]: "A record's id as a reply gives it, [its Space, its id], the Space one the call names" };
        case 'fieldValues': return { [at]: "{a field: its value}, each field's name in snake case, each value a text or a number", [`${at}/{}`]: 'A text or a number' };
        case 'contains': return {
            [at]: "A text, not empty, a list of them, or {a field: a part of its value}, each field's name in snake case", [`${at}/*`]: TEXT, [`${at}/{}`]: 'A text or a number',
        };
        case 'cells': return { [at]: "{a column's name: the text its cell holds, a list of texts, or a number}", [`${at}/{}`]: 'A text, a list of texts, one at least, or a number' };
        case 'filters': return Object.assign({
            [at]: "{a filter: its value}, each name in snake case; of any other name, a field's", [`${at}/{}`]: 'A text or a number',
        }, ...Object.entries(member.filters ?? {}).map(([name, filter]) => memberForms(filter, `${at}/${name}`)));
        case 'plan': return STEPS;
        case 'writers': return writers(at);
    }
}

const TOOLS = Object.fromEntries(Object.entries(OPENED_TOOLS).map(([name, { members }]) => [name, Object.freeze(Object.assign({ ...SPACES, '/consent': CONSENT },
    ...Object.entries(members as Readonly<Record<string, ToolMember>>).map(([member, spec]) => memberForms(spec, `/${member}`))) as Forms)])) as Readonly<Record<OpenedToolName, Forms>>;

/** THE TABLE: each payload's forms, by place. */
export const PAYLOAD_FORMS: Readonly<Record<PayloadName, Forms>> = Object.freeze({
    ingest: INGEST, search: SEARCH, chat: CHAT, history: { '/consent': CONSENT },
    identities: { '/consent': CONSENT, '/pairs': `A whole number of 0 to ${LIST_PAIRS_MOST}, the pairs the judge is unsure of the rendering holds, read asked in clear alone` },
    ...TOOLS,
});

/** A payload whole: no JSON object, or one past the bound of its structure. */
const WHOLE = `A JSON object of the members its operation declares, of at most ${number(PAYLOAD_MAX_CONTAINERS)} objects and lists, ${PAYLOAD_MAX_DEPTH} levels deep at the most`;

/** The places a refusal has a code of its own for, at the sealed door and in the SDKs; of any other it is payload_invalid, which the edge says of them all. */
export const PLACE_CODES: Readonly<Record<string, PayloadIssueCode>> = Object.freeze({ '/consent': 'consent_invalid', '/fields': 'fields_invalid' });

/** Every place a refusal may name, each once, and the payload whole: what a line of the log holds of one, a closed set. */
export const PAYLOAD_PLACES: readonly string[] = Object.freeze(['', ...new Set(Object.values(PAYLOAD_FORMS).flatMap((forms) => Object.keys(forms)))].sort());

const declared = new Map<PayloadName, ReadonlySet<string>>();
/** The places a payload's table names, each with those above it: a name that leads to none of them is the client's, or one the table does not tell apart. */
function declaredBy(of: PayloadName): ReadonlySet<string> {
    let held = declared.get(of);
    if (held === undefined) {
        held = new Set(Object.keys(PAYLOAD_FORMS[of]).filter((place) => !place.endsWith('/{}'))
            .flatMap((place) => place.split('/').slice(1).map((_, n, parts) => `/${parts.slice(0, n + 1).join('/')}`)));
        declared.set(of, held);
    }
    return held;
}

/**
 * Where a fault leads to in `payload`, as a refusal may say it: its path of declared names and lists' places, as deep as the table has a form
 * for; and by its place among its object's members, in the order JSON.parse lists them, in `position`, a member whose name is none its object
 * takes, or is the client's where the table takes any (`{}`). What is under a name the table does not tell apart is said of its object whole.
 * `code`, what is wrong there, where the place does not say it (PLACE_CODES).
 */
export function payloadPlace(of: PayloadName, payload: unknown, fault: FormFault, code?: PayloadIssueCode): PayloadRefusal {
    const places = declaredBy(of);
    const forms = PAYLOAD_FORMS[of];
    let [path, place, at]: [string, string, unknown] = ['', '', payload];
    let deepest = '';
    for (const [n, segment] of fault.at.entries()) {
        const list = Array.isArray(at);
        const stranger = fault.stranger === true && n === fault.at.length - 1;
        if (!list && (stranger || !places.has(`${place}/${segment}`))) {
            const position = at !== null && typeof at === 'object' ? Object.keys(at).indexOf(String(segment)) : -1;
            if (position === -1 || deepest !== path || !(stranger || Object.hasOwn(forms, `${place}/{}`))) break;
            return { path, code: stranger ? 'unrecognized_keys' : code ?? 'payload_invalid', position };
        }
        path += `/${segment}`;
        place += list ? '/*' : `/${segment}`;
        at = at !== null && typeof at === 'object' ? (at as Readonly<Record<string | number, unknown>>)[segment] : undefined;
        if (Object.hasOwn(forms, place)) deepest = path;
    }
    return { path: deepest, code: code ?? PLACE_CODES[deepest] ?? 'payload_invalid' };
}

/** A list's place in a path. */
const ANY_PLACE = /\/[0-9]+(?=\/|$)/g;

/** A path's place in the table, its lists' places any; null where it is none of this payload's. */
function placeOf(of: PayloadName, path: string): string | null {
    const place = path.replace(ANY_PLACE, '/*');
    return place === '' || Object.hasOwn(PAYLOAD_FORMS[of], place) ? place : null;
}

/** An issue a refusal of a payload names: its place, and the form that stands there in the table's words. */
export type PayloadIssue = PayloadRefusal & { readonly message: string };

/** What is wrong with a text the masking cannot take, whatever member holds it. */
const ILL_FORMED = 'A text of well-formed Unicode: this one holds half of a surrogate pair';
/** What the first Space of a sealed read is beside its form. */
const BOUND_SPACE = 'The first Space a read names is the one its envelope binds';

/** A refused place as an issue says it, in the table's words; null for a place this payload has none of, which no door says. */
export function payloadIssue(of: PayloadName, { path, code, position }: PayloadRefusal): PayloadIssue | null {
    const place = PAYLOAD_PATH.test(path) ? placeOf(of, path) : null;
    if (place === null) return null;
    const forms = PAYLOAD_FORMS[of];
    const form = place === '' ? WHOLE : forms[place]!;
    const words = code === 'mask_input_refused' ? ILL_FORMED : code === 'space_mismatch' ? BOUND_SPACE : (position === undefined ? undefined : forms[`${place}/{}`]) ?? form;
    const message = position === undefined ? words : code === 'unrecognized_keys' ? unknownMember(position) : `the member ${atPlace(position)}: ${words}`;
    return { path, code, ...(position === undefined ? {} : { position }), message };
}

/** A search's mark refused as its issue says it, the same at every door: why, and the form it takes where that is why. */
export const markIssue = (reason: string): { readonly path: string; readonly code: string; readonly message?: string } => ({ path: '/clear', code: reason, ...(reason === 'invalid' ? { message: MARK } : {}) });

/** A refused place as a line of the log names it, its lists' places any: one of PAYLOAD_PLACES, to which the line's writer holds it. */
export function placeLogged({ path, position }: Pick<PayloadRefusal, 'path' | 'position'>): string {
    const place = path.replace(ANY_PLACE, '/*');
    return position !== undefined && PAYLOAD_PLACES.includes(`${place}/{}`) ? `${place}/{}` : place;
}
