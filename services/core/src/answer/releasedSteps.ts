// An agent's steps as the prompt of its release holds them (agent.ts). The release shows its model the marked names in the place of their tags, and
// may leave another tag of such a name in the prompt, under another type or of another writing of its class. A step ties the two where it says that they are one:
// it asked for the name and brought a row that writes the other tag alone, or a thing that the prompt shows so elsewhere; its reply lists the one among the
// writings of the other; or it gives, of what is the one's, the address of what the prompt writes by the other. What says so goes, and nothing else: what the call
// asked by, what the reply says of whose its rows are, a step's place in a path, such an address. Each row stays, whole or in part, with how many there are, how many
// are not shown, every notice and every result: each member of each tool's reply has its rule in RULES, which the compiler holds to the reply's own type. Which names
// are shown is known once they are tied, by the statement before the release (storeReads.ts, readAnswerMaterial).

import type { AgentToolName, ShownRow } from '../../../../packages/masker-wire/src/index.ts';
import type { Edge, GraphReply, TOOLS, ToolError } from '../search/tools.ts';
import type { PlanReply, PrivateReply } from './private.ts';
import { tagsIn, type FirstContext } from './prompts.ts';
import { shownBy } from './reads.ts';
import type { SearchReply } from './tools.ts';

/** A name that a release shows: the tags in whose place it stands, and the identities of those tags and of their class. */
export type NameShown = { readonly tags: readonly string[]; readonly identities: readonly string[] };

/** A tool's step: its call as the completion handed it masked, and its reply. */
export type ToolStep = { readonly tool: AgentToolName; readonly call: Members; readonly reply: unknown };
/** A step as a release holds it: its call as its model wrote it, in part, or none; and its reply, the very one where it says nothing less. */
export type StepReleased = { readonly call: 'as written' | Members | null; readonly reply: unknown };
/** What a prompt shows before its steps that a step may bring again: the first search's rows, and the documents it lists. */
export type ShownBefore = Pick<FirstContext, 'rows' | 'documents'>;

type Members = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Members => typeof value === 'object' && value !== null && !Array.isArray(value);
const membersOf = (value: unknown): readonly Members[] => (Array.isArray(value) ? value.filter(isObject) : []);
const written = (value: unknown): string => JSON.stringify(value) ?? '';

/** The tags of a text that are a name's or its class's: those in whose place it stands, and those that the release leaves as they are. */
export function tagsOfName(text: string, name: NameShown): { readonly shown: readonly string[]; readonly left: readonly string[] } {
    const all = tagsIn(text).filter((tag) => name.identities.includes(tag.slice(tag.lastIndexOf('_') + 1, -1)));
    return { shown: all.filter((tag) => name.tags.includes(tag)), left: all.filter((tag) => !name.tags.includes(tag)) };
}
/** Whether a text writes a tag that a release leaves of a name it shows. */
export const leavesATag = (text: string, names: readonly NameShown[]): boolean => names.some((name) => tagsOfName(text, name).left.length > 0);

// ------------------------------------------------------------------------------------------------------------- what of a reply stays

/**
 * What a rule reads of its step: whether its rows tie a name; which entries of a list of writings would; in which documents a place would; the names' tags
 * left in its call, or in a list of it; and a row, or a fragment of one, without the addresses in it that would, given the tags by which it was asked.
 */
type Ties = {
    readonly tied: boolean; readonly names: readonly NameShown[]; readonly apart: (entry: unknown) => boolean; readonly elsewhere: (document: string) => boolean;
    readonly asks: (list?: string) => string; readonly led: (row: unknown, by: string) => Members;
};
/**
 * What becomes of a member of a reply: it stays; its rows do, but for the addresses in them that would tie a name (`rows`); it says whose the rows are, or where in a path (`whose`), and goes
 * where the step ties a name; or it is made again, the members that stand in its place given.
 */
type Rule<V> = 'stays' | 'rows' | 'whose' | ((value: V, ties: Ties, reply: Members) => Members);
type MemberOf<R> = R extends unknown ? keyof R & string : never;
type ValueOf<R, M> = R extends unknown ? (M extends keyof R ? Exclude<R[M], undefined> : never) : never;
/** A rule for each member that a reply may have, whichever of its forms has it. */
type Rules<R> = { readonly [M in MemberOf<R>]-?: Rule<ValueOf<R, M>> };

/** What each tool answers, a refusal among it, as the tool itself is typed. A plan's reply, which no agent's step runs, is of a computation's members. */
type Replies = { readonly [T in keyof typeof TOOLS]: Awaited<ReturnType<(typeof TOOLS)[T]>> }
    & { readonly search: SearchReply | ToolError; readonly private: PrivateReply | PlanReply | ToolError };

/** A reply, or a part of one, by the rules of its members. */
const byRules = (rules: Readonly<Record<string, Rule<never>>>, reply: Members, ties: Ties): Members => Object.assign({}, ...Object.entries(reply).map(([member, value]): Members => {
    const rule = rules[member];
    if (typeof rule === 'function') return rule(value as never, ties, reply);
    if (rule === 'rows') return { [member]: Array.isArray(value) ? value.map((row) => ties.led(row, ties.asks())) : ties.led(value, ties.asks()) };
    return rule === 'stays' || !ties.tied ? { [member]: value } : {};
}));

/** The lists of an identity's other writings, and of who shares a word with it; and the cursor, which names the last of a page of these. */
const LISTS = ['written_as_one_with', 'likely_same_entity', 'shares_one_word', 'candidates', 'next_cursor'] as const;
/** Such a list without what would tie a name, and how many it has with that. */
const apart = (member: string) => (list: readonly unknown[], ties: Ties, reply: Members): Members => {
    const kept = list.filter((entry) => !ties.apart(entry));
    return kept.length === list.length ? { [member]: list } : { [member]: kept, [`${member}_total`]: reply[`${member}_total`] ?? list.length };
};

const REFUSED = { error: 'stays' } as const satisfies Rules<ToolError>;
/** How a page says how many rows there are, and what it gives of a row that no reply holds whole. */
const PAGED = { total: 'stays', returned: 'stays', complete: 'stays', part: 'rows', part_note: 'stays', part_gone: 'stays', gone_note: 'stays' } as const;

/** A record on a path: itself, without the identity it was reached through. */
const EDGE: Rules<Edge> = {
    record: 'stays', document: 'stays', type: 'stays', statement: 'stays', standing: 'stays', event_period: 'stays', participants: 'stays', participants_more: 'stays', via: 'whose',
    undecided: 'stays', not_compared: 'stays', challenged: 'stays', challenges: 'stays', no_longer_holds: 'stays', no_longer_holds_more: 'stays',
    written: 'stays', written_at: 'stays', order: 'stays', source: 'stays', speaker: 'stays', mine: 'stays', app: 'stays', host: 'stays', version: 'stays',
};
/** A step of a path: how many records it reaches and those shown, without its place. */
const HOP: Rules<GraphReply['hops'][number]> = {
    depth: 'whose', from: 'whose', records: 'stays', not_shown: 'stays', shown: (edges, ties) => ({ shown: edges.map((edge) => ties.led(byRules(EDGE, edge, ties), '')) }),
};
/** The steps of a path that ties a name, as the one list that they make: which record a step nearer the start holds says which name the start is. */
function inOneList(hops: GraphReply['hops'], ties: Ties): Members {
    const steps = hops.map((hop) => byRules(HOP, hop, ties)), sum = (member: string) => steps.reduce((n, step) => n + Number(step[member] ?? 0), 0);
    const records = steps.flatMap(({ shown }) => shown as readonly unknown[]), notShown = sum('not_shown');
    return { total: sum('records'), returned: records.length, ...(notShown === 0 ? {} : { not_shown: notShown }), records };
}

const RULES: { readonly [T in AgentToolName]: Rules<Replies[T]> } = {
    records: {
        ...REFUSED, ...PAGED, next_cursor: 'stays', type: 'stays', day: 'stays', held_in: 'stays', reread: 'stays', undated: 'stays', no_document_day: 'stays', no_role_period: 'stays',
        period_note: 'stays', mentioned_only: 'stays', mention_note: 'stays', roles_written: 'stays', roles_total: 'stays', roles_note: 'stays', table_lines_no_record_holds: 'stays',
        lines_note: 'stays', key_note: 'stays', documents_not_read_whole: 'stays', unread_note: 'stays', empty: 'stays', rows: 'rows', tables: 'stays', tables_with_no_such_column: 'stays',
        their_first_lines: 'stays', columns_note: 'stays', lines_of_another_shape: 'stays', shape_note: 'stays',
    },
    unit_history: {
        ...REFUSED, ...PAGED, next_cursor: 'stays', day: 'stays', unit_changed: 'stays', changed_note: 'stays', rows: 'rows',
        // What else a unit's key names is what its statements are about.
        unit: (unit, { tied, names }) => ({ unit: tied ? leftOut(unit, (text) => names.some((name) => { const { shown, left } = tagsOfName(text, name); return shown.length + left.length > 0; }), true) : unit }),
    },
    entity: {
        ...REFUSED, ...PAGED, tag: 'whose', list: 'whose', found: 'stays', empty: 'stays', note: 'stays', more_candidates: 'stays', records: 'rows', passages: 'stays', roles: 'stays', roles_total: 'stays',
        places: (places, { elsewhere }) => ({ places: places.filter(({ document }) => !elsewhere(document)) }), places_total: 'stays',
        written_as_one_with: apart('written_as_one_with'), written_as_one_with_total: 'stays', likely_same_entity: apart('likely_same_entity'), likely_same_entity_total: 'stays',
        shares_one_word: apart('shares_one_word'), shares_one_word_total: 'stays',
        candidates: (candidates, ties) => ({ candidates: candidates.filter((one) => !ties.apart(one)) }), next_cursor: (cursor, ties) => (ties.apart(cursor) ? {} : { next_cursor: cursor }),
    },
    graph: {
        ...REFUSED, start: 'whose', depth: 'whose', complete: 'stays', complete_scope: 'stays', hops: (hops, ties) => (ties.tied ? inOneList(hops, ties) : { hops: hops.map((hop) => byRules(HOP, hop, ties)) }),
        cut_at: (cuts, { tied, led }) => ({ cut_at: cuts.map(({ entity, ...cut }) => led(tied ? cut : { entity, ...cut }, '')) }), cut_at_more: 'stays', cut_note: 'stays', undated: 'stays', undated_note: 'stays',
        roles_apply_to: 'stays', roles_held_by_the_entity_reached_through: 'stays', written_as_one_with: apart('written_as_one_with'), written_as_one_note: 'stays', no_relation: 'stays',
        entities_reached: 'stays', how_to_read_the_rest: 'stays',
    },
    read: {
        ...REFUSED, document: 'stays', page: 'stays', last_page: 'stays', complete: 'stays', next_cursor: 'stays', passages: 'stays', part: 'stays', part_note: 'stays', part_gone: 'stays', gone_note: 'stays',
        written: 'stays', written_at: 'stays', order: 'stays', source: 'stays', speaker: 'stays', mine: 'stays', app: 'stays', host: 'stays', version: 'stays',
    },
    search: { ...REFUSED, rows: 'rows', not_shown: 'stays' },
    record_search: { ...REFUSED, best: 'stays', returned: 'stays', complete: 'stays', note: 'stays', not_shown: 'stays', records: 'rows' },
    private: {
        // What it says of the lines of each list of its call, the units among them that two lines state apart.
        lines: (lines, { asks, led }) => ({ lines: Object.fromEntries(Object.entries(lines).map(([list, said]) => [list, {
            ...said, ...Object.fromEntries((['units_stated_twice', 'units_labelled_twice'] as const)
                .flatMap((units) => (said[units] === undefined ? [] : [[units, said[units].map((unit) => led(unit, asks(list)))]]))),
        }])) }),
        ...REFUSED, value: 'stays', public: 'stays', undefined_because: 'stays', rows: 'stays', rows_total: 'stays', rows_note: 'stays', result: 'stays', kind: 'stays', of: 'stays', note: 'stays', steps: 'stays',
    },
};

// ------------------------------------------------------------------------------------------------------------- what of a call stays

/** What stands in the place of what is left out of a call, of a unit's key or of an address. */
const LEFT_OUT = '...';
/**
 * A call, or a part of one, with LEFT_OUT for each text that `goes`. The member that holds one is not named, `whole`: that every row has one participant, one of them the
 * name and one the tag left, says that the two are one. Else a list keeps its other items, with a LEFT_OUT for each: what it asked for is no less than it was.
 */
function leftOut(value: unknown, goes: (text: string) => boolean, whole: boolean): unknown {
    if (typeof value === 'string') return goes(value) ? LEFT_OUT : value;
    if (Array.isArray(value)) {
        const items = value.map((item) => leftOut(item, goes, whole)), left = items.filter((item) => item === LEFT_OUT).length;
        return left === 0 || (!whole && left < items.length) ? items : LEFT_OUT;
    }
    if (!isObject(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([member, held]) => {
        const kept = goes(member) ? LEFT_OUT : leftOut(held, goes, whole);
        return [kept === LEFT_OUT ? LEFT_OUT : member, kept];
    }));
}

/** The tools whose very name says that every row is one identity's, one path's or one unit's: a call of theirs that ties a name goes whole. */
const OF_ONE: readonly AgentToolName[] = ['entity', 'graph', 'unit_history'];

// ------------------------------------------------------------------------------------------------------------- what ties

/** The names' tags that a value of a reply writes, in their order: all that the ties are read by. */
type TagsOf = (value: unknown) => string;
/** A thing that a prompt shows, by its address, and the names' tags that it shows of it. */
type Thing = { readonly at: string; readonly tags: string };
/**
 * A row of a reply: the names' tags in it, the things it shows, the document it is of; the list of the call that asked for it, where it has two; and, on a
 * path, its step, from 0, and the tags it was reached through.
 */
type Row = {
    readonly tags: string; readonly things: readonly Thing[]; readonly document?: string; readonly list?: string; readonly step?: number; readonly through?: readonly string[];
};

/** A thing's address: a record's by its id alone, which a history's cursor gives without its Space; a unit's by its type and its key; and a document's is its id. */
const addressOf = (row: ShownRow): string => written(row.kind === 'record' ? ['record', row.memoryId] : Object.values(row));
const recordAt = (id: unknown): readonly string[] => shownBy({ records: [{ id: typeof id === 'string' ? ['', id] : id }] }).map(addressOf);
const lineAt = (at: Members): readonly string[] => shownBy({ type: 'table_line', rows: [at] }).map(addressOf);
const unitAt = (type: unknown, unit: unknown): string => written(['unit', type, unit]);
/** The row that a key names, a fragment's in its reply or a cursor's in its call: a line, a passage of a list or of the page read, or a record, in a history after its day. */
function keyed(reply: Members, key: unknown): readonly string[] {
    const [first, second, third]: readonly unknown[] = Array.isArray(key) ? key : [];
    if (reply.type === 'table_line') return lineAt({ document: first, table: second, line: third });
    if (typeof reply.document === 'string') return shownBy({ document: reply.document, passages: [{ passage: first }] }).map(addressOf);
    if (reply.list === 'passages') return shownBy({ list: 'passages', passages: [{ document: first, passage: second }] }).map(addressOf);
    return recordAt(typeof first === 'number' ? second : key);
}
/** The address of a row itself: a unit's, a fragment's by its key, a record's of a list or of a path, a passage's. */
function itself(reply: Members, row: Members): readonly string[] {
    if (isObject(row.front)) return [unitAt(reply.type, row.unit)];
    if (Array.isArray(row.row)) return keyed(reply, row.row);
    return shownBy({ type: reply.type, rows: [row.record === undefined ? row : { id: row.record }] }).slice(0, 1).map(addressOf);
}

/** The rows of a reply, whole or in part, whichever tool gave them. */
function rowsOf(reply: unknown, tagsOf: TagsOf): readonly Row[] {
    if (!isObject(reply)) return [];
    const row = (value: unknown, at: readonly string[], document?: unknown): Row => {
        const tags = tagsOf(value);
        return { tags, things: at.map((one) => ({ at: one, tags })), ...(typeof document === 'string' ? { document } : {}) };
    };
    const heads = new Map(membersOf(reply.tables).map((table) => [`${table.document} ${table.table}`, table.first_line]));
    const rows = membersOf(reply.rows).map((one): Row => {
        // A unit is what its key says; whose each value of it is, the value says.
        if (isObject(one.front)) return { ...row(one, []), things: itself(reply, one).map((at) => ({ at, tags: tagsOf(one.unit) })) };
        // A computation's row is a line of a table, by its place; and a line stands under its table's first one, which names its columns.
        const [document, table, line] = typeof one.id === 'string' ? one.id.split('/') : [];
        if (line !== undefined) return row(one, lineAt({ document, table: Number(table), line: Number(line) }), document);
        return row('cells' in one ? [one, heads.get(`${one.document} ${one.table}`)] : one, itself(reply, one), one.document ?? one.documentId);
    });
    const steps = membersOf(reply.hops).flatMap((hop, step) => membersOf(hop.shown)
        .map(({ via, ...edge }): Row => ({ ...row(edge, itself(reply, edge), edge.document), step, through: Array.isArray(via) ? via.map(String) : [] })));
    // A page's passage is one thing, and each line of its table another, under the first where the passage has it.
    const passages = membersOf(reply.passages).map((one): Row => {
        const [at, ...lines] = shownBy({ document: reply.document, list: reply.list, passages: [one] }).map(addressOf);
        const texts = Array.isArray(one.lines) ? one.lines.map(String) : [], first = texts[0]?.startsWith('1: ') ? texts[0] : '';
        const whole = row(one, at === undefined ? [] : [at], one.document ?? reply.document);
        return { ...whole, things: [...whole.things, ...lines.map((line, i) => ({ at: line, tags: tagsOf([first, texts[i]]) }))] };
    });
    // What a computation says of the lines of each list of its call, by the units that two lines state apart.
    const units = Object.entries(isObject(reply.lines) ? reply.lines : {}).flatMap(([list, said]) => (!isObject(said) ? []
        : [...membersOf(said.units_stated_twice), ...membersOf(said.units_labelled_twice)].map((unit): Row => ({ ...row(unit, []), list }))));
    const { part } = reply, ofDocument = reply.type === 'table_line' || reply.list === 'passages';
    const fragment = isObject(part) && Array.isArray(part.row) ? [row(part.text, itself(reply, part), reply.document ?? (ofDocument ? part.row[0] : undefined))] : [];
    return [...rows, ...steps, ...fragment, ...membersOf(reply.records).map((one) => row(one, itself(reply, one), one.document)), ...passages, ...units];
}

/**
 * What a step asks its rows by: its call, or the list of it that they are of, of two matched the first; or the key of the unit whose history it read, which
 * its call names by a record.
 */
function askedBy({ tool, call, reply }: ToolStep, list?: string): unknown {
    if (list !== undefined) return call[list];
    return tool === 'unit_history' && isObject(reply) ? reply.unit : call.left ?? call;
}

/**
 * Whether what was asked by a name's tags, `asked`, stands so where a prompt writes `said`: by a tag shown, where the tag left stands without the name; by the tag left,
 * where the name stands without that tag.
 */
function ties(name: NameShown, asked: string, said: string): boolean {
    const [by, of] = [tagsOfName(asked, name), tagsOfName(said, name)];
    return by.shown.length > 0 ? of.left.length > 0 && of.shown.length === 0 : by.left.length > 0 && of.shown.length > 0 && !by.left.some((tag) => of.left.includes(tag));
}

/** Whether an address goes, a thing's or a document's, that a row gives which writes the names' tags `said` of it. */
type Goes = (to: string, said: string) => boolean;
/** A record's id, alone or in a fragment's JSON, and a document's, as the stores hold them: what an address is known by, whichever member has it. */
const [RECORD, DOCUMENT] = [/(?<=^|")[0-9a-f]{32}(?=$|")/gu, /^doc_[0-9a-f]{32}$/u];
/**
 * What a row gives beside its own words -- the records that say so, that closed it, that stand beside it or hold now in its place, their documents, a unit's
 * lines --, with LEFT_OUT for each address in it that goes, and for its document's with it. Each says that what it leads to is of what its row is of: `said`,
 * what is written of that, with the value beside the address.
 */
function unled(value: unknown, said: string, tagsOf: TagsOf, goes: Goes): unknown {
    if (typeof value === 'string') return value.replace(RECORD, (id) => (goes(recordAt(id)[0]!, said) ? LEFT_OUT : id));
    if (Array.isArray(value)) return value.map((item) => unled(item, said, tagsOf, goes));
    if (!isObject(value)) return value;
    const of = `${said} ${tagsOf(value.value)}`, left = Object.entries(value).map(([member, held]) => [member, unled(held, of, tagsOf, goes)] as const);
    // Of a line it is the document, the table and the number: whichever of the two goes, both do.
    const line = lineAt(value).some((to) => goes(String(value.document), of) || goes(to, of));
    const gone = line || left.some(([member, held]) => written(held) !== written(value[member]));
    const document = (held: unknown) => typeof held === 'string' && DOCUMENT.test(held) && (gone || goes(held, of));
    return Object.fromEntries(left.map(([member, held]) => [member, (line && member === 'line') || document(held) ? LEFT_OUT : held]));
}

/**
 * The steps of `steps` as a release that shows `names` holds them, each at its place: the step itself where it ties no name, and none where it says
 * nothing but who a tag that is left is. Beside them, `before`, what the prompt shows before them.
 */
export function stepsUntied(steps: readonly ToolStep[], names: readonly NameShown[], before: ShownBefore): ReadonlyArray<StepReleased | null> {
    const identities = new Set(names.flatMap((name) => name.identities));
    const tagsOf: TagsOf = (value) => tagsIn(written(value)).filter((tag) => identities.has(tag.slice(tag.lastIndexOf('_') + 1, -1))).join(' ');
    const rows = steps.map(({ reply }) => rowsOf(reply, tagsOf)), first = rowsOf({ rows: before.rows.map(({ brief: _, ...row }) => row) }, tagsOf);
    const asked = steps.map((step) => tagsOf(askedBy(step)));
    const gather = (into: Map<string, string>, at: string, tags: string) => { if (tags.trim() !== '') into.set(at, `${into.get(at) ?? ''} ${tags}`); };
    /** What the prompt writes of each thing, and in each document, wherever it does; and what is said of each row of a step's by who asked for it. */
    const writtenOf = (saidOf: (at: number, row: Row) => string): Map<string, string> => {
        const into = new Map<string, string>();
        for (const { documentId, title, kind, period } of before.documents) gather(into, documentId, tagsOf([title, kind, period]));
        for (const { documentId, brief } of before.rows) gather(into, documentId, tagsOf(brief));
        for (const [row, said] of [...first.map((row) => [row, ''] as const), ...rows.flatMap((own, at) => own.map((row) => [row, saidOf(at, row)] as const))]) {
            for (const { at, tags } of row.things) gather(into, at, `${tags} ${said}`);
            if (row.document !== undefined) gather(into, row.document, row.tags);
        }
        return into;
    };
    const things = writtenOf(() => '');
    /** Whether a row of a step's ties a name: by what the step asked or, past a path's first step, by what the row was reached through, which the steps before it reached. */
    const byRows = (name: NameShown, at: number): boolean => {
        const { call, reply } = steps[at]!, wholeOf = (row: Row) => [row.tags, ...row.things.map((thing) => things.get(thing.at) ?? '')].join(' ');
        const reached = (step: number) => [tagsOf(call.start), ...rows[at]!.filter((row) => (row.step ?? step) < step).map((row) => row.tags)].join(' ');
        const cut = isObject(reply) ? membersOf(reply.cut_at).map(({ entity }) => tagsOf(entity)) : [];
        const askedFor = (row: Row) => (row.list === undefined ? asked[at]! : tagsOf(askedBy(steps[at]!, row.list)));
        return cut.some((entity) => ties(name, entity, reached(Infinity))) || rows[at]!.some((row) => ((row.step ?? 0) === 0 ? ties(name, askedFor(row), wholeOf(row))
            : row.through!.some((tag) => ties(name, tag, wholeOf(row)) || ties(name, tag, reached(row.step!)))));
    };
    const tied = steps.map(() => new Set<NameShown>());
    for (const name of names) {
        const look = () => steps.forEach((_, at) => { if (byRows(name, at)) tied[at]!.add(name); });
        look();
        // What a call that stays brought is the name's, but what a path reached past it: the same, asked by the tag left or reached through it, is then the name's too.
        steps.forEach((_, at) => {
            if (tagsOfName(asked[at]!, name).shown.length === 0 || tied[at]!.has(name)) return;
            for (const row of rows[at]!) if ((row.step ?? 0) === 0) for (const thing of row.things) gather(things, thing.at, name.tags.join(' '));
        });
        look();
    }
    // Whom each step asked of, by id, and who its reply lists as one with them, or as sharing a word with them.
    const idsIn = (value: unknown) => tagsIn(written(value)).map((tag) => tag.slice(tag.lastIndexOf('_') + 1, -1));
    const listed = steps.map(({ reply }) => (isObject(reply) ? LISTS.map((list) => reply[list]) : []));
    /** Whether the prompt lists somebody else, of whom a step asked, beside a name: the name among theirs, or them among the name's. A tag left among theirs is then the name's. */
    const besideName = (name: NameShown, at: number): boolean => {
        const { call } = steps[at]!, who = idsIn([call.tag, call.start]);
        return tagsOfName(written(listed[at]), name).shown.length > 0
            || steps.some((_, other) => tagsOfName(asked[other]!, name).shown.length > 0 && idsIn(listed[other]).some((id) => who.includes(id)));
    };
    const refused = (reply: unknown): boolean => isObject(reply) && 'error' in reply;
    /** The names of which a step asked by a tag left alone. */
    const onlyLeft = (at: number) => names.filter((name) => { const { shown, left } = tagsOfName(asked[at]!, name); return shown.length === 0 && left.length > 0; });
    /** Each call as the release holds it; none for a step that goes whole. */
    const calls = steps.map(({ tool, call, reply }, at): StepReleased['call'] | undefined => {
        // Who a tag that is left is tells what the name's own summary does.
        if (tool === 'entity' && onlyLeft(at).length > 0 && (call.list === undefined || call.list === 'candidates') && !refused(reply)) return undefined;
        // A call for both says that they are one, as a call for a name's writings does, whatever it brought.
        const isTied = tied[at]!.size > 0;
        const both = names.some((name) => { const { shown, left } = tagsOfName(tagsOf(call), name); return shown.length > 0 && left.length > 0; });
        if (!isTied && !both) return 'as written';
        if (isTied && OF_ONE.includes(tool)) return null;
        // A tag that is no name's shown may stand for a word of its model's own, which no prompt says became a tag.
        const kept = names.filter((name) => !tied[at]!.has(name)).flatMap(({ tags }) => tags);
        return { tool, ...leftOut(call, (text) => tagsIn(text).some((tag) => !kept.includes(tag)), isTied) as Members };
    });
    /** The names' tags left in a call, or in a list of it. What is left of a call is said of what it brought; and so is, by a path that stays, what a row was reached through. */
    const asks = (at: number, list?: string): string => {
        const call = calls[at] === 'as written' ? steps[at]!.call : calls[at];
        return isObject(call) ? tagsOf(askedBy({ ...steps[at]!, call }, list)) : '';
    };
    const all = writtenOf((at, row) => ((row.step ?? 0) === 0 ? asks(at) : calls[at] === null ? '' : tagsOf(row.through)));
    /** Each step without what ties a name, and without each address that `goes`. */
    const told = (goes: Goes) => steps.map(({ tool, call, reply }, at): StepReleased | null => {
        const kept = calls[at];
        if (kept === undefined) return null;
        // A call may give an address too: of the record whose unit it reads, or of the row that it reads on from.
        const led = Object.entries(call)
            .filter(([member, value]) => (member === 'record' ? recordAt(value) : member === 'cursor' ? keyed(call, value) : []).some((to) => goes(to, asks(at))));
        const by = names.map((name) => ({ name, ...tagsOfName(asked[at]!, name) })), ofTheTag = onlyLeft(at);
        return {
            call: kept === null || led.length === 0 ? kept : { tool, ...(kept === 'as written' ? call : kept), ...Object.fromEntries(led.map(([member]) => [member, LEFT_OUT])) },
            reply: !isObject(reply) ? reply : byRules(RULES[tool], reply, {
                tied: tied[at]!.size > 0, names, asks: (list) => asks(at, list),
                elsewhere: (document) => by.some(({ name, shown }) => shown.length > 0 && ties(name, asked[at]!, things.get(document) ?? '')),
                apart: (entry) => by.some(({ name, shown: its }) => {
                    const { shown, left } = tagsOfName(tagsOf(entry), name);
                    return ofTheTag.includes(name) ? shown.length > 0 : left.length > 0 && (its.length > 0 || besideName(name, at));
                }),
                // What is written of a row: its own words, a unit's its key; what the prompt writes of it elsewhere; and by what it was asked.
                led: (row, asker) => {
                    if (!isObject(row)) return row as Members;
                    const said = [asker, tagsOf(isObject(row.front) ? row.unit : row), ...itself(reply, row).map((address) => all.get(address) ?? '')].join(' ');
                    return Object.fromEntries(Object.entries(row).map(([member, value]) => [member, unled(value, said, tagsOf, goes)]));
                },
            }),
        };
    });
    // Whose a thing is that an address leads to: what the prompt writes there says it; and where it writes no name, or shows no such thing, every row that still
    // gives the address does. One that writes the tag left itself, beside the name, leads there by that tag.
    const given = new Map<string, string[]>();
    const apartThere: Goes = (to, said) => {
        const there = all.get(to) ?? '';
        return names.some((name) => ties(name, said, there) && !tagsOfName(said, name).left.some((tag) => there.includes(tag)));
    };
    told((to, said) => { if (!DOCUMENT.test(to)) given.set(to, [...given.get(to) ?? [], said]); return apartThere(to, said); });
    const ofNobody = (name: NameShown, to: string) => { const { shown, left } = tagsOfName(all.get(to) ?? '', name); return shown.length + left.length === 0; };
    const byAnother: Goes = (to, said) => names.some((name) => ofNobody(name, to) && tagsOfName(said, name).shown.length === 0
        && (given.get(to) ?? []).some((other) => ties(name, said, other)));
    return told((to, said) => apartThere(to, said) || byAnother(to, said))
        .map((one, at) => (one !== null && written(one.reply) === written(steps[at]!.reply) ? { ...one, reply: steps[at]!.reply } : one));
}
