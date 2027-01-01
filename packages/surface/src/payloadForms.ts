// WHAT A REFUSAL SAYS OF A PAYLOAD OFF ITS FORM: the place, and the form that stands there, in the words of one table. A payload is what a
// client sends the masker, sealed in its envelope or in plain at the edge: a write's, a search's, a turn's, a history's, an opened tool's,
// a list of identities'. Every door that refuses one says it from here -- the core for the sealed door, which learns of a payload this much
// and no more, the edge, and the two SDKs for what they hold before they seal (the Python SDK by the table the generator writes) --, so
// that one fault reads alike wherever it is met. A FORM SAYS EACH CONDITION its reader holds there -- what goes with it or never beside it, the
// unit a length counts, how a number is written, where a count starts --, or whoever wrote a value is told a form that it has already
// (tools/clients/payloadPlaces.test.ts holds the two together). THE TRAP is a name: in a tool's call the members of `where` and of `cell` are fields' and
// columns' names as the client wrote them, and may be anybody's. A path holds the names this table declares and the places of lists, and
// no other: a member whose name is the client's is said by its place among its object's (payloadPlace). Pure: no schema library.

import {
    COLUMN_MOST, COMPARATORS, COMPUTE_MOST_VALUES, CURSOR_MOST, LINE_FILTERS, LIST_PAIRS_MOST, OPENED_TOOLS, PAYLOAD_MAX_CONTAINERS, PAYLOAD_MAX_DEPTH, PAYLOAD_PATH, PLAN_MOST_STEPS, REPLACES_BECAUSE,
    LINE_OWN_KEYS, MAX_PAGE_LIST_RUNS, MAX_PAGE_NUMBER, ROW_ID_MOST_UNITS, ROW_LABEL_MOST_UNITS, SEARCH_FIELDS, SEARCH_MOST_FIELDS, SEARCH_MOST_ROWS, SEARCH_MOST_SPACES, SOURCES, SPEAKERS, STEP_OPS,
    TYPED_RECORDS_MOST, TYPE_VERSION_MOST, QUESTION_WANTS, VERSION_MOST, WHOLE_MOST, WRITERS_MOST,
    type FormFault, type OpenedToolName, type PayloadIssueCode, type PayloadRefusal, type ToolMember,
} from '../../masker-wire/src/index.ts';
import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES, CLEAR_WIDTH } from '../../seal/src/formats.ts';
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
const CONSENT = '{mode: masked} or {mode: clear}, and no other member';
const MARK = `A list of 1 to ${CLEAR_NAMES_MOST} names, each once and none blank, each of at most ${CLEAR_NAME_BYTES} bytes of UTF-8, with no control character and no half of a surrogate pair`;
/** A mark's pad on the sealed door, which the clients write: no form of the names', and never beside none. */
const PAD = `Zeros, a text of as many as bring clear's JSON to ${number(CLEAR_WIDTH)} bytes of UTF-8, and beside clear alone: the clients write it`;
const MARKED: Forms = { '/clear': MARK, '/pad': PAD };
const TEXT = 'A text, not empty';
const DOCUMENT = "A document's id, doc_ and 32 lowercase hex, as a reply names it";
/** A name as the catalog holds one: a type's past its least, a field's. */
const named = (least: number): string => `${least} to 63 lowercase letters, digits and _, a letter first`;
/** A field under its name, where an object takes any: the name's form, and its value's. */
const fieldOf = (value: string): string => `a field's name, ${named(1)}; its value ${value}`;
const NUMBER = 'a number a double holds';

const INGEST: Forms = {
    '/memoryId': '32 lowercase hex',
    '/content': "A string, empty only on a document's page, whose provenance names its sourceDoc and pageNumber",
    '/publishToSpace': "true, published to its Space for its members to read; false, or left out, its writer's alone",
    '/speaker': SPEAKER,
    '/source': SOURCE,
    '/provenance': "A document's page alone, as the PDF client writes it: an object of sourceDoc and pageNumber and, where it has them, docType, pages, version and closes, each a string",
    '/provenance/sourceDoc': "pdf_ and 16 lowercase hex: its page's pageNumber beside it, and docType, pages, version and closes only beside the two",
    '/provenance/pageNumber': `The page's number in digits, a string, from 1 to ${number(MAX_PAGE_NUMBER)}, no 0 before it: its sourceDoc beside it`,
    '/provenance/docType': 'pdf, the one kind of document whose pages are written so',
    '/provenance/pages': `The version's pages, this one among them, in runs, 1-3,5,7-9: in order, a page left out between two, ${MAX_PAGE_LIST_RUNS} at most, none past ${number(MAX_PAGE_NUMBER)}; its version beside it, both or neither`,
    '/provenance/version': "The version's id, 32 lowercase hex, the same on each of its pages: its pages beside it, both or neither, and no closes",
    '/provenance/closes': 'The id of the version that a page sent alone closes, 32 lowercase hex: never beside pages and version',
    '/replaces': `A memory's write alone, no provenance: {document: doc_ and 32 lowercase hex, because: ${REPLACES_BECAUSE.join(' or ')}, version: a whole number from 1 to ${number(VERSION_MOST)}, if you name the one you read}`,
    '/type': `{id: typ_ and 24 lowercase hex, version: a whole number from 1 to ${number(TYPE_VERSION_MOST)}}, a typed write's: its records beside it, and neither content nor provenance`,
    '/records': `A list of 1 to ${TYPED_RECORDS_MOST} records, a typed write's: its type beside it, each an object of the type's fields by name`,
    '/records/*': `An object of the type's fields by name, each name ${named(1)}`,
    '/records/*/{}': fieldOf('of the kind its type declares'),
    '/consent': '{mode: masked}, and no other member: a write is answered with nothing to read in clear',
};

const SEARCH: Forms = {
    '/question': 'A string, not empty: what you ask, as you would write it',
    ...SPACES,
    '/want': oneOf(QUESTION_WANTS),
    '/limit': `A whole number from 1 to ${SEARCH_MOST_ROWS}`,
    '/fields': `A list of 1 to ${SEARCH_MOST_FIELDS}, each once, of ${SEARCH_FIELDS.join(', ')}`,
    ...writers('/writers'),
    '/source': SOURCE,
    ...MARKED,
    '/consent': CONSENT,
};

const CHAT: Forms = { '/text': 'A string, not empty: what you say, as you would write it', '/speaker': SPEAKER, ...MARKED, '/consent': CONSENT };

/** A whole number's form, from the least a member takes. */
const whole = (least = 1): string => `A whole number from ${least} to ${WHOLE_MOST}`;
/** One value of a form or a list of them, and an item of the list. */
const orList = (at: string, one: string): Forms => ({ [at]: `${one}; or a list of them, one at least`, [`${at}/*`]: one });

/** The numbers a plan writes as a text: those JavaScript would write with an exponent, which its reader takes for none. */
const AS_TEXT = 'nearer 0 than 0.000001 or from 1e21 as a text';
const EARLIER = '{step: n}, a step before this one, the first 1';
const OPERAND = `An amount's tag as a reply writes it or plain digits, 1,234.5, - before either allowed, a number ${AS_TEXT}; or ${EARLIER}`;
const COLUMN = `A column: its name as the table's first line writes it, a list of names, one at least, or a cell's place, 1 to ${COLUMN_MOST} after the line's first, -1 to -${COLUMN_MOST} from the last`;
/** A text's length as its reader counts it. */
const UNITS = 'UTF-16 units, an emoji two or more of them';

/** A step's rows, at each of the keys an operation reads them by. */
const rowsForms = (at: string): Forms => ({
    [at]: `[{id, label, value}], ${number(COMPUTE_MOST_VALUES)} at most; ${EARLIER}; or a table's lines by ${[...LINE_FILTERS, ...LINE_OWN_KEYS].join(', ')}`,
    [`${at}/*`]: '{id, label, value}, each of them and no other member',
    [`${at}/*/id`]: `A text of 1 to ${ROW_ID_MOST_UNITS} ${UNITS}, the id of no other row`,
    [`${at}/*/label`]: `A text of at most ${ROW_LABEL_MOST_UNITS} ${UNITS}`,
    [`${at}/*/value`]: OPERAND,
    ...orList(`${at}/doc`, DOCUMENT), ...orList(`${at}/page`, whole()), ...orList(`${at}/table`, whole()), ...orList(`${at}/lines`, whole()), ...orList(`${at}/skip`, whole()),
    [`${at}/from`]: whole(), [`${at}/to`]: whole(),
    ...orList(`${at}/contains`, TEXT), ...orList(`${at}/contains_any`, TEXT),
    [`${at}/cell`]: "{a column's name: the text its cell holds, a list of texts, or a number}, one at least",
    [`${at}/cell/{}`]: `a column's name, its value a text or a list of texts, none of the three empty, or a number, ${AS_TEXT}`,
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
    ...Object.fromEntries(['condition', 'when_true', 'when_false'].map((key) => [`/steps/*/${key}`, EARLIER])),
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
        case 'type': return { [at]: `A type's name as the catalog writes it, ${named(3)}, or table_line for the lines of every table` };
        case 'whole': return { [at]: whole(member.least) };
        case 'wholes': return orList(at, whole(member.least));
        case 'period': return { [at]: 'A day, YYYY-MM-DD; or a list of two, the first and the last', [`${at}/*`]: 'A day, YYYY-MM-DD' };
        case 'choice': return { [at]: oneOf(member.choices ?? []) };
        case 'cursor': return {
            [at]: `The next_cursor a reply gave, as it gave it: a list of 1 to ${CURSOR_MOST} whole numbers and keys`,
            [`${at}/*`]: 'A whole number or a key as the next_cursor gave it, a Space among them one the call names',
        };
        case 'record': return { [at]: "A record's id as a reply gives it, a list of two: its Space, one the call names, and its id, 32 lowercase hex" };
        case 'fieldValues': return { [at]: '{a field: its value}, by its name', [`${at}/{}`]: fieldOf(`a text or ${NUMBER}`) };
        case 'contains': return {
            [at]: 'A text, not empty, a list of them, one at least, or {a field: a part of its value}', [`${at}/*`]: TEXT, [`${at}/{}`]: fieldOf(`a text or ${NUMBER}`),
        };
        case 'cells': return { [at]: "{a column's name: the text its cell holds, a list of texts, or a number}", [`${at}/{}`]: `a column's name; its value a text, a list of texts, one at least, or ${NUMBER}` };
        case 'filters': return Object.assign({
            [at]: "{a filter: its value}; of any other name, a field's", [`${at}/{}`]: fieldOf(`a text or ${NUMBER}`),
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
const WHOLE = `A JSON object in UTF-8 with no byte-order mark, of the members its operation declares, of at most ${number(PAYLOAD_MAX_CONTAINERS)} objects and lists, ${PAYLOAD_MAX_DEPTH} levels deep at the most`;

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

/**
 * A refused place as an issue says it, in the table's words; null for a place this payload has none of, which no door says. Of a name its object
 * does not take, where it takes the client's own, the form of one too: the name may be off that alone.
 */
export function payloadIssue(of: PayloadName, { path, code, position }: PayloadRefusal): PayloadIssue | null {
    const place = PAYLOAD_PATH.test(path) ? placeOf(of, path) : null;
    if (place === null) return null;
    const forms = PAYLOAD_FORMS[of];
    const form = place === '' ? WHOLE : forms[place]!;
    const own = position === undefined ? undefined : forms[`${place}/{}`];
    const words = code === 'mask_input_refused' ? ILL_FORMED : code === 'space_mismatch' ? BOUND_SPACE : own ?? form;
    const message = position === undefined ? words : code === 'unrecognized_keys' ? `${unknownMember(position)}${own === undefined ? '' : `: ${own}`}` : `the member ${atPlace(position)}: ${words}`;
    return { path, code, ...(position === undefined ? {} : { position }), message };
}

/** A search's mark refused as its issue says it, the same at every door: why, and where that is its form, the form, its names' or, at `/pad`, its pad's. */
export const markIssue = (reason: string, path: '/clear' | '/pad' = '/clear'): { readonly path: string; readonly code: string; readonly message?: string } =>
    ({ path, code: reason, ...(reason === 'invalid' ? { message: MARKED[path]! } : {}) });

/** A refused place as a line of the log names it, its lists' places any: one of PAYLOAD_PLACES, to which the line's writer holds it. */
export function placeLogged({ path, position }: Pick<PayloadRefusal, 'path' | 'position'>): string {
    const place = path.replace(ANY_PLACE, '/*');
    return position !== undefined && PAYLOAD_PLACES.includes(`${place}/{}`) ? `${place}/{}` : place;
}
