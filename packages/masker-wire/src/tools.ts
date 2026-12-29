// The agent's tools opened to outside agents, one entry a tool (services/core/src/search/tools.ts and answer/private.ts run them):
// every place that serves one reads it here -- the envelope's operation, the tool's name (packages/seal, ENVELOPE_OPERATIONS); its
// declaration, and with it the SDKs' method, the CLI's command and the local MCP tool (packages/surface/src/operations/tools.ts); its sealed
// route on the core (services/core/src/http/toolRoute.ts); and what the masker masks of its call (services/masker/src/calls/toolMask.ts) and
// of the search agent's (calls/completion.ts), which reads the agent's own tools' entries too. A tool leaves by its entry. A name where the
// call names the catalog passes only where the catalog the core read for the call holds it, any other marked by its member and never handed
// on; the texts are masked; the rest passes as written once the masker held it to its form, a call of another refused before the core reads it.

import { TIER12_TYPES } from '../../gbtag/src/grammar.ts';
import { MINTED_SPACE_ID } from '../../seal/src/formats.ts';
import { DOCUMENT_ID } from './completion.ts';
import { SOURCES, WRITERS_MOST } from './edge.ts';

/**
 * What a member holds, which the masker holds it to before anything reaches the core, and how it reads it: MASKED_KINDS masked as a
 * question's (an identity one text, a tag as written whole; a column's name too), every other kind as written once held to its form.
 */
export type MemberKind = 'identity' | 'words' | 'wordsOrList' | 'document' | 'documents' | 'type' | 'whole' | 'wholes' | 'period' | 'choice' | 'cursor'
    | 'record' | 'fieldValues' | 'contains' | 'cells' | 'filters' | 'plan' | 'writers';

export type ToolMember = {
    readonly kind: MemberKind;
    readonly description: string;
    readonly required?: true;
    readonly choices?: readonly string[];
    readonly least?: number;
    /** Of `filters`: its members by name; any other name is a field's, its value a text masked or a number. */
    readonly filters?: Readonly<Record<string, ToolMember>>;
};

/**
 * The kinds whose texts the masker masks; any other member passes as written, held to its grammar first. A plan's (plan.ts, planHolds):
 * its listed rows' ids and labels, and its lines' words, columns' names and cells' texts.
 */
export const MASKED_KINDS: readonly MemberKind[] = Object.freeze(['identity', 'words', 'wordsOrList', 'fieldValues', 'contains', 'cells', 'filters', 'plan'] as const);

/** A type's and a field's name, as the catalog's CHECKs hold them (services/core/db/ddl.sql). */
export const TYPE_NAME = /^[a-z][a-z0-9_]{2,62}$/;
export const FIELD_NAME = /^[a-z][a-z0-9_]{0,62}$/;
/** A day as a call writes it; the tool reads it against the calendar. */
export const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A type's id as the core mints it, kept by every version and rename of the type: what a records cursor names its type by. */
export const TYPE_ID = /^typ_[a-f0-9]{24}$/;
/**
 * A cursor's text as the surface publishes it, each key a reply writes in its own form: a Space's id as the server mints it, a record's id (a
 * memory id, 32 lowercase hex) or a unit's key's digest, a document's, a part's digest of 16 hex, an identity's tag, a type's id. The masker
 * holds a Space among them to one the call names (payload.ts).
 */
export const CURSOR_TEXT = new RegExp(`^(?:${MINTED_SPACE_ID.source.slice(1, -1)}|[a-f0-9]{32}|${DOCUMENT_ID.source.slice(1, -1)}|[0-9a-f]{16}|\\[(?:${TIER12_TYPES.join('|')})_[0-9a-f]{16}\\]|${TYPE_ID.source.slice(1, -1)})$`);
/** The bounds of a whole number a call or a cursor holds, an int4's as the columns that hold it; the most items a cursor holds. */
export const WHOLE_MOST = 2_147_483_647;
export const WHOLE_LEAST = -2_147_483_648;
export const CURSOR_MOST = 5;

/** The type a read of records names the lines of every table by: no type of the catalog bears it (record_types_type_name_reserved_chk). */
export const LINES_TYPE = 'table_line';

/**
 * The catalog's names as the core read them for a call, in the route's first statement: each type's name, and the names its fields have in
 * any version, each once. A call names a type, a field or a filter by one of them, or by nothing the core reads.
 */
export type ToolCatalog = ReadonlyArray<{ readonly type: string; readonly fields: readonly string[] }>;

export type OpenedTool = {
    readonly summary: string;
    readonly description: string;
    /** Its statements, round trips and the masker's calls a call costs, as counts, measured on the socket (tools/sealed/tools.test.ts). */
    readonly roundTrips: string;
    /** Its call's members beside `spaces`, the Spaces it reads, the envelope's own first. */
    readonly members: Readonly<Record<string, ToolMember>>;
    /** The texts its call holds in clear at most, where it is not TOOL_MOST_TEXTS. */
    readonly mostTexts?: number;
    /** Its reply, asked in clear, rendered whole once the tool ran, each tag of it beside its value (reply.render); a plan's handles are its computation's. */
    readonly renders?: true;
};

/** The texts a plan's call holds in clear at most, all together within one question's length. Provisional, to the final benchmark. */
export const PLAN_MOST_TEXTS = 256;

const CURSOR: ToolMember = { kind: 'cursor', description: 'The "next_cursor" a reply gave, as it gave it: where the next page starts.' };
/** What every tool's call may narrow its read to, as a search's: conditions more in its statements, which read no row its rule refuses. */
const WRITERS: ToolMember = {
    kind: 'writers',
    description: `The writers whose rows it reads, 1 to ${WRITERS_MOST}, each once: "mine", the rows the read reads as yours, or an app's id, the rows of its own namespace, which its keys write; none reads every writer's.`,
};
const SOURCE: ToolMember = { kind: 'choice', choices: SOURCES, description: 'What the rows it reads are: "document", texts uploaded, or "said", statements; none reads both.' };
const READ_FILTERS = { writers: WRITERS, source: SOURCE };

/** The route's own statements before the tool's: what every opened tool's call costs beside its tool's statements. */
const GATE = "counted with the reader's view's summary kept, whatever the Spaces the payload names: the credential, the project, the reader's candidates and "
    + "what the masker's call carries in 1 statement, the view's summary in 1 more where none is kept and the call may hold words in clear; 1 call to the "
    + 'masker (tool.mask), which opens the call; a call naming a Space the reader may not read 1 statement and 2 round trips, the gate\'s refusal, '
    + "the masker not called where it is the envelope's own";

/** What a reply asked in clear costs more, of a tool that renders it. */
const RENDERED_COST = '; asked in clear, where the reply holds a tag, 1 statement and 2 round trips more, which read the levels again and write its release, and 1 more '
    + 'call to the masker (reply.render)';

/** A value frozen whole, every object and list it holds: no module of either process can change what the masker masks of a call. */
const frozen = <T>(value: T): T => {
    if (value !== null && typeof value === 'object') for (const held of Object.values(value)) frozen(held);
    return Object.freeze(value);
};

export const OPENED_TOOLS = frozen({
    records: {
        summary: 'The units of a type of the catalog that pass the filters, a page at a time, one row a unit: its front -- what holds of it by its sources '
            + '--, its past and its rivals behind it, and the day its front next changes; or, of the type "table_line", the lines of every table. A page '
            + 'that filters on what holds may hold fewer than 25 units, or none, and still continue: read on until a reply says "complete".',
        description: 'A row is a unit, what its records are about: its front field by field at the caller\'s today -- one value, or several no source '
            + 'proved over the others, each with who said it and its day, the latest stated first --, what ended ("undecided" where no source orders '
            + 'the end against the front, an end each statement in front it may close carries beside it in a search\'s row and a record\'s mark, '
            + '"undecided" with no value), how many earlier, corrected, proposed '
            + 'and planned statements stand behind it with the newest three of each, and "next_change", the day its front next changes by the sources '
            + 'known; of an occurrence, its status and the range of its count. "field" and "contains" read a value in front, or a key\'s field; '
            + '"held_in" what held over a period, and with it "field" and "contains" the values that held then, together on one of its days, a row '
            + 'saying in "held_in" each value that held then with its days there, the last inclusive. A reply says whether it is "complete" and '
            + '"next_cursor", where the next page starts: 25 units or 60 '
            + 'lines a page at most, a reply 12,000 characters at most, a row longer than a reply in parts; a filter of what holds ("field" and '
            + '"contains" on a value in front, "held_in") reads the units a page may examine in one statement\'s time, so that its page may hold '
            + 'fewer than 25 units, or none, and still continue, until a reply says "complete"; how many units match ("total") where a '
            + 'participant, a mention, a role, a document, a period or a key\'s field bounds them and no filter of what holds is asked, none '
            + 'where nothing does or one is. A '
            + 'cursor holds the type\'s id, the last unit\'s key and the classes\' generation: a renamed type keeps its place, and a reply says '
            + '"reread" where the classes moved since. Names and words are written in clear where '
            + 'the memory holds them masked: "participant" and "mentions" a name, or a tag as a reply writes it; a role; the values of "field", '
            + '"contains", "contains_any" and "cell", and a column\'s name. The masker masks them as it masks a question, the value of a field or of a '
            + 'column as its rows write it, and the core reads the call masked. A type\'s name, a field\'s as "field" and "contains" key it, and any other name of "where" pass where the catalog holds them -- '
            + 'a type of it or "table_line", the type\'s own fields --, and a call naming any other is refused by the tool naming the member it stands '
            + 'in and listing the catalog, never the name; a document\'s id, a number, a day and a cursor pass as written, each held to its form first.',
        roundTrips: `${GATE}, the catalog's names among what it carries; a page of a type's units 3 statements and 6 round trips, the tool's 2 `
            + 'among them, and 1 masking where "where" holds a name or words in clear; a page of table lines found by a cell\'s text 2 statements and 4 '
            + 'round trips, and 2 maskings, the column\'s name and its text; a call naming a type, a field or a filter the catalog does not hold 1 '
            + 'statement and 2 round trips, the tool\'s refusal, no masking; no model\'s call'
            + RENDERED_COST,
        members: {
            type: { kind: 'type', required: true, description: 'A type of the catalog, its name in snake case, or "table_line" for the lines of every table the documents write.' },
            where: {
                kind: 'filters',
                filters: {
                    doc: { kind: 'documents', description: 'A document\'s id, or a list of them, as a reply names it.' },
                    participant: { kind: 'identity', description: 'An identity taking part: a name as written, or a tag as a reply writes it.' },
                    mentions: { kind: 'identity', description: 'An identity a record names: a name as written, or a tag as a reply writes it.' },
                    role: { kind: 'words', description: 'A participant\'s role, as the records write it.' },
                    field: { kind: 'fieldValues', description: '{a field: its value}.' },
                    contains: { kind: 'contains', description: 'Of a type, {a field: a part of it}; of table lines, words every line holds.' },
                    contains_any: { kind: 'wordsOrList', description: 'Words one of which a line holds.' },
                    cell: { kind: 'cells', description: '{a column\'s name, as the table\'s first line writes it: the text its cell holds, or a list of texts}.' },
                    event_in: { kind: 'period', description: 'A day "YYYY-MM-DD", or ["YYYY-MM-DD", "YYYY-MM-DD"]: the records of an event in that period.' },
                    document_in: { kind: 'period', description: 'A day, or two: the records of documents stated in that period, by the day each says it was issued or the one day it covers, or a statement\'s own; a document of none by its receipt, which only bounds it.' },
                    role_in: { kind: 'period', description: 'A day, or two: the records whose participant held the role then.' },
                    held_in: { kind: 'period', description: 'A day, or two: the units whose front held then, by the sources known; with "field" or '
                        + '"contains", those whose values asked held then, together on one of its days, each row saying in "held_in" the values that '
                        + 'held then and their days.' },
                    page: { kind: 'wholes', least: 1, description: 'A page\'s number, or a list of them.' },
                    table: { kind: 'wholes', least: 1, description: 'A table\'s number, or a list of them.' },
                },
                description: 'The filters. A type\'s: "doc" (documents\' ids), "participant" and "mentions" (a name or a tag), "role", "field" ({a field: its '
                    + 'value in front, or a key\'s}), "contains" ({a field: a part of it}), "held_in", "event_in", "document_in", "role_in" (a day "YYYY-MM-DD" '
                    + 'or ["YYYY-MM-DD", "YYYY-MM-DD"]). '
                    + 'The lines\': "doc", "page", "table" (numbers), "contains" (words every line holds), "contains_any" (words one of which it holds), "cell" '
                    + '({a column\'s name: the text its cell holds}). Any other name is a field\'s, which the tool names.',
            },
            cursor: CURSOR,
            ...READ_FILTERS,
        },
        renders: true,
    },
    unit_history: {
        summary: 'The statements of one unit, a row each, the latest stated first: what each says, its day, where it stands in the unit today, the days it held '
            + 'a value there and what closed it.',
        description: 'The unit is named by one of its records, by its id as a reply gives it, [its Space, its id]. A reply says how many statements the unit '
            + 'holds ("total"), whether it is "complete", and "next_cursor", where the next page starts: 25 statements a page at most, a reply 12,000 '
            + 'characters at most, a statement longer than a reply in parts. Its call holds no text in clear: the masker opens it and masks nothing.',
        roundTrips: `${GATE}; a page 2 statements and 4 round trips, the tool's 1 among them; no masking and no summary read; no model's call${RENDERED_COST}`,
        members: {
            record: { kind: 'record', required: true, description: 'A record of the unit, by its id as a reply gives it: [its Space, its id].' },
            cursor: CURSOR,
            ...READ_FILTERS,
        },
        renders: true,
    },
    entity: {
        summary: "Where the memory holds one identity, or one of its class at the answer's generation: its passages and records by document, its roles, the forms written as one with it, the persons whose names share a word with it.",
        description: 'Or, with "list", every one of its records, passages or, for a person, candidates, a page at a time: 25 records, 10 passages or '
            + '25 candidates. The '
            + 'identity is written in clear, a name the masker masks as it masks a question, or as a tag a reply writes; a name the masker takes for no one '
            + 'identity reaches the tool as no text, which it refuses.',
        roundTrips: `${GATE}; its summary 6 statements and 12 round trips, the tool's 5 among them; a page of its passages 2 statements and 4 round `
            + "trips; 1 masking where the identity is no tag; no model's call",
        members: {
            tag: { kind: 'identity', required: true, description: 'The identity: a name as written, or a tag as a reply writes it.' },
            list: { kind: 'choice', choices: ['records', 'passages', 'candidates'], description: 'Every one of its records, passages or, for a person, candidates, a page at a time.' },
            cursor: CURSOR,
            ...READ_FILTERS,
        },
    },
    read: {
        summary: 'A page of a document whole, in its order: its passages, and a table line by line; the first page with its brief and the days it covers.',
        description: 'The page that starts the document opens with its brief, null before one is written, and its period, the days it says it covers. A page longer '
            + 'than a reply comes in parts, none ending inside a tag, the cursor naming where the next resumes. Its call holds no text in clear: the masker '
            + 'opens it and masks nothing.',
        roundTrips: `${GATE}; a page 4 statements and 8 round trips, the tool's 3 among them, and, asked in clear where it holds a tag, 1 statement and 2 round trips more, `
            + 'which read the levels again and write its release, and 1 more call to the masker (reply.render); no masking and no summary read; no model\'s call',
        members: {
            doc: { kind: 'document', required: true, description: "A document's id, as a reply names it." },
            page: { kind: 'whole', least: 1, description: "A page's number; or \"passage\" in its place." },
            passage: { kind: 'whole', least: 1, description: "A passage's number, whose page is read; or \"page\" in its place." },
            cursor: CURSOR,
            ...READ_FILTERS,
        },
        renders: true,
    },
    record_search: {
        summary: 'The records of any type nearest a question by meaning: the best 12 only, never a complete set.',
        description: 'The question is written in clear; the masker masks it as it masks a search\'s question, and the core finds the records nearest the '
            + 'masked words\' vector. "records" reads a type whole.',
        roundTrips: `${GATE}; 2 statements and 4 round trips, the tool's 1 among them; 1 masking and 1 call to the vectors' model; no chat model's call`,
        members: {
            query: { kind: 'words', required: true, description: 'The words to search for, in clear.' },
            ...READ_FILTERS,
        },
    },
    private: {
        summary: 'A computation on the values the memory holds masked, one plan of steps a call: each step an operation on amounts, on rows, or on an '
            + 'earlier step\'s result.',
        description: 'Each step is an operation by its form: "op" and the keys it reads -- operands, an amount\'s tag as a reply writes it, a plain number, '
            + 'or {"step": n}, the result of an earlier step; rows listed {"id", "label", "value"}, an earlier step\'s, or a table\'s lines {"doc", "page", '
            + '"table", "contains", "contains_any", "cell", "value": the value\'s column, "label", "distinct", "lines", "from", "to", "skip"}. 16 steps at most, '
            + '2,000 rows or operands a step, the amounts\' tags of 64 writes at most a call (a tag\'s 16 hex digits after its type name its write), '
            + 'every refusal before any value is read. A table\'s lines come in the order their versions were received, as each first stage committed it -- a '
            + 'later version received and not committed moves no document --, and "distinct" keeps of a unit the one '
            + 'value its lines hold today by their sources\' proof -- two documents\' values stand beside each other until the period one of them covers, '
            + 'after the other\'s, has passed --, by its latest line: by the day its document states -- the day it says it was issued, else the '
            + 'one day it covers, else its receipt --, then its receipt; a unit whose lines give values no proof orders gives none, and is named in the '
            + 'step\'s "lines" ("units_stated_twice"), each value by its line, as written, and its document\'s day; a unit whose lines give its one value '
            + 'under other labels is named there too ("units_labelled_twice"), each line with its labels. A step whose result depends on a value answers a handle, its kind '
            + 'and the size of its public input: a citation, which a call asked in clear reads beside its value where every family the step read may '
            + 'leave, else beside why it stays a handle, rendered and sealed for the reply key by the masker; a step on public numbers '
            + 'alone answers its value or its rows in clear. The results live for the call alone: no handle names a result of another call, and none is '
            + 'kept. The ids, labels, columns\' names and words written in clear are masked as a question\'s: 256 texts at most a call, a listed '
            + 'row\'s id and label one each, all within one question\'s length.',
        roundTrips: `${GATE}; then 1 statement each a step's lines are read, 1 more where they name documents, and 1 for the writes the steps' `
            + 'amounts\' tags name; 1 call to the masker more (plan.compute) for every step that depends on a value, together; a plan of public steps '
            + 'alone no call more; 1 masking a text in clear; no model\'s call; asked in clear the same, the writes\' statement reading the levels again '
            + 'and writing the audit line, plan.compute rendering and sealing the handles',
        members: {
            steps: { kind: 'plan', required: true, description: 'The steps, in order, 1 to 16: each {"op": its operation, and the keys it reads}, an earlier step\'s result named {"step": n}.' },
            ...READ_FILTERS,
        },
        mostTexts: PLAN_MOST_TEXTS,
    },
} as const satisfies Readonly<Record<string, OpenedTool>>);

/** The texts a tool's call holds in clear at most, the masker masking each; past it, or past one question's length all together, content_too_long. Provisional. */
export const TOOL_MOST_TEXTS = 16;

export type OpenedToolName = keyof typeof OPENED_TOOLS;
/** The tools whose reply asked in clear is rendered whole once they ran, by their entries' mark (`renders`). */
export type RenderedToolName = { [N in OpenedToolName]: (typeof OPENED_TOOLS)[N] extends { readonly renders: true } ? N : never }[OpenedToolName];
export const OPENED_TOOL_NAMES: readonly OpenedToolName[] = Object.freeze(Object.keys(OPENED_TOOLS) as OpenedToolName[]);

/** A tool the search's agent alone calls, marked so by its table: no envelope, route, SDK, CLI or MCP reads it; the masker's completion does. */
export type AgentOnlyTool = { readonly members: Readonly<Record<string, ToolMember>> };

/**
 * The agent's own tools beside the opened ones, whose calls the masker's completion masks by these members: `graph`, the relations from
 * an identity, and `search`, the passages nearest its words (services/core/src/search/tools.ts, services/core/src/answer/tools.ts). The
 * depth's bound is the core's, which refuses a deeper one by its name.
 */
export const AGENT_ONLY_TOOLS = frozen({
    graph: {
        members: {
            start: { kind: 'identity', required: true, description: 'The identity the relations start from: a tag as a reply writes it.' },
            depth: { kind: 'whole', least: 1, description: 'How many steps of relations it reads, from 1.' },
            roles: { kind: 'wordsOrList', description: 'The roles it reads, as the records write them: one, or a list.' },
            at: { kind: 'period', description: 'A day "YYYY-MM-DD", or ["YYYY-MM-DD", "YYYY-MM-DD"]: the relations held then.' },
        },
    },
    search: {
        members: { query: { kind: 'words', required: true, description: 'The words to search for.' } },
    },
} as const satisfies Readonly<Record<string, AgentOnlyTool>>);

/**
 * The members a step of the search's agent writes of each tool but its computation: its entry's, but the read's filters, which narrow the
 * opened door's read alone. A step naming one is held back by its name, as a member no entry names is.
 */
export const AGENT_TOOL_MEMBERS: Readonly<Record<Exclude<OpenedToolName, 'private'> | keyof typeof AGENT_ONLY_TOOLS, Readonly<Record<string, ToolMember>>>> = frozen(
    Object.fromEntries([...Object.entries(OPENED_TOOLS), ...Object.entries(AGENT_ONLY_TOOLS)].filter(([name]) => name !== 'private').map(([name, entry]) => [
        name, Object.fromEntries(Object.entries(entry.members as Readonly<Record<string, ToolMember>>).filter(([member]) => !Object.hasOwn(READ_FILTERS, member))),
    ])) as Record<Exclude<OpenedToolName, 'private'> | keyof typeof AGENT_ONLY_TOOLS, Readonly<Record<string, ToolMember>>>,
);

/** Whether a tool's call can hold a text the masker masks: `read`'s cannot, its every member passing as written once held to its form. */
export const toolMasks = (name: OpenedToolName): boolean => Object.values(OPENED_TOOLS[name].members as Readonly<Record<string, ToolMember>>).some((member) => MASKED_KINDS.includes(member.kind));

/** Whether a tool's call asks the embedding model for a vector, the one model an opened tool calls: the search by words. */
export const toolEmbeds = (name: OpenedToolName): boolean => name === 'record_search';

/**
 * Where a tool's call names the catalog, each by its path in the call, in the entry's order: a type's member; a filters' member, whose names
 * other than its filters' are a type's fields; a filter whose object's keys are fields' names. None where the call names no catalog's name.
 */
export const toolNameMembers = (name: OpenedToolName): readonly string[] => Object.entries(OPENED_TOOLS[name].members as Readonly<Record<string, ToolMember>>)
    .flatMap(([member, held]) => (held.kind === 'type' ? [member] : held.kind === 'filters' ? [member, ...Object.entries(held.filters ?? {})
        .flatMap(([filter, of]) => (of.kind === 'fieldValues' || of.kind === 'contains' ? [`${member}.${filter}`] : []))] : []));

/** Whether a tool's call is a plan the masker computes, the call's continuation minted at its opening: `private`'s alone. */
export const toolComputes = (name: OpenedToolName): boolean => Object.values(OPENED_TOOLS[name].members as Readonly<Record<string, ToolMember>>).some((member) => member.kind === 'plan');

/** Whether a tool's reply asked in clear is rendered whole after it ran, its masked reply under its envelope admitted again: by its entry's mark. */
export const toolRenders = (name: OpenedToolName): name is RenderedToolName => (OPENED_TOOLS[name] as OpenedTool).renders === true;

/** Whether a tool's call names the catalog, which the core then reads for it and hands the masker: `records`'s alone. */
export const toolReadsCatalog = (name: OpenedToolName): boolean => toolNameMembers(name).length > 0;

/** A name in snake case written in PascalCase: `record_search`, `RecordSearch`. */
type Pascal<S extends string> = S extends `${infer Head}_${infer Tail}` ? `${Capitalize<Head>}${Pascal<Tail>}` : Capitalize<S>;
/** A tool's operation on the surface, by its name: `toolRecords`, `toolRecordSearch`. */
export type ToolOperationId<N extends OpenedToolName = OpenedToolName> = `tool${Pascal<N>}`;
export const toolOperationId = <N extends OpenedToolName>(name: N): ToolOperationId<N> =>
    `tool${name.split('_').map((word) => word[0]!.toUpperCase() + word.slice(1)).join('')}` as ToolOperationId<N>;
