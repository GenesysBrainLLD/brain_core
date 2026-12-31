// An agent's steps as the prompt of its release holds them (agent.ts). The release shows its model the marked names in the place of their tags, and
// may leave another tag of such a name in the prompt, under another type or of another writing of its class. A step ties the two where it says that they are one:
// it asked for the name and brought a row that writes the other tag alone, or a thing that the prompt shows so elsewhere; or its reply lists the one
// among the writings of the other. What says so goes, and nothing else: what the call asked by, what the reply says of whose its rows are, a step's place in a path.
// Each row stays, whole or in part, with how many there are, how many are not shown, every notice and every result: each member of each tool's reply has its rule in RULES,
// which the compiler holds to the reply's own type. Which names are shown is known once they are tied, by the statement before the release
// (storeReads.ts, readAnswerMaterial).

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

/** What a rule reads of its step: whether its rows tie a name; which entries of a list of writings would; and in which documents a place would. */
type Ties = { readonly tied: boolean; readonly apart: (entry: unknown) => boolean; readonly elsewhere: (document: string) => boolean; readonly names: readonly NameShown[] };
/**
 * What becomes of a member of a reply: it stays; it says whose the rows are, or where in a path (`whose`), and goes where the step ties a name; or it is made
 * again, the members that stand in its place given.
 */
type Rule<V> = 'stays' | 'whose' | ((value: V, ties: Ties, reply: Members) => Members);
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
const PAGED = { total: 'stays', returned: 'stays', complete: 'stays', part: 'stays', part_note: 'stays', part_gone: 'stays', gone_note: 'stays' } as const;

/** A record on a path: itself, without the identity it was reached through. */
const EDGE: Rules<Edge> = {
    record: 'stays', document: 'stays', type: 'stays', statement: 'stays', standing: 'stays', event_period: 'stays', participants: 'stays', participants_more: 'stays', via: 'whose',
    written: 'stays', written_at: 'stays', order: 'stays', source: 'stays', speaker: 'stays', mine: 'stays', app: 'stays', host: 'stays', version: 'stays',
};
/** A step of a path: how many records it reaches and those shown, without its place. */
const HOP: Rules<GraphReply['hops'][number]> = {
    depth: 'whose', from: 'whose', records: 'stays', not_shown: 'stays', shown: (edges, ties) => ({ shown: edges.map((edge) => byRules(EDGE, edge, ties)) }),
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
        lines_note: 'stays', key_note: 'stays', empty: 'stays', rows: 'stays', tables: 'stays', tables_with_no_such_column: 'stays', their_first_lines: 'stays', columns_note: 'stays',
        lines_of_another_shape: 'stays', shape_note: 'stays',
    },
    unit_history: {
        ...REFUSED, ...PAGED, next_cursor: 'stays', day: 'stays', unit_changed: 'stays', changed_note: 'stays', rows: 'stays',
        // What else a unit's key names is what its statements are about.
        unit: (unit, { tied, names }) => ({ unit: tied ? leftOut(unit, (text) => names.some((name) => { const { shown, left } = tagsOfName(text, name); return shown.length + left.length > 0; }), true) : unit }),
    },
    entity: {
        ...REFUSED, ...PAGED, tag: 'whose', list: 'whose', found: 'stays', empty: 'stays', note: 'stays', more_candidates: 'stays', records: 'stays', passages: 'stays', roles: 'stays', roles_total: 'stays',
        places: (places, { elsewhere }) => ({ places: places.filter(({ document }) => !elsewhere(document)) }), places_total: 'stays',
        written_as_one_with: apart('written_as_one_with'), written_as_one_with_total: 'stays', likely_same_entity: apart('likely_same_entity'), likely_same_entity_total: 'stays',
        shares_one_word: apart('shares_one_word'), shares_one_word_total: 'stays',
        candidates: (candidates, ties) => ({ candidates: candidates.filter((one) => !ties.apart(one)) }), next_cursor: (cursor, ties) => (ties.apart(cursor) ? {} : { next_cursor: cursor }),
    },
    graph: {
        ...REFUSED, start: 'whose', depth: 'whose', complete: 'stays', complete_scope: 'stays', hops: (hops, ties) => (ties.tied ? inOneList(hops, ties) : { hops }),
        cut_at: (cuts, { tied }) => ({ cut_at: tied ? cuts.map(({ entity: _, ...cut }) => cut) : cuts }), cut_at_more: 'stays', cut_note: 'stays', undated: 'stays', undated_note: 'stays',
        roles_apply_to: 'stays', roles_held_by_the_entity_reached_through: 'stays', written_as_one_with: apart('written_as_one_with'), written_as_one_note: 'stays', no_relation: 'stays',
        entities_reached: 'stays', how_to_read_the_rest: 'stays',
    },
    read: {
        ...REFUSED, document: 'stays', page: 'stays', last_page: 'stays', complete: 'stays', next_cursor: 'stays', passages: 'stays', part: 'stays', part_note: 'stays', part_gone: 'stays', gone_note: 'stays',
        written: 'stays', written_at: 'stays', order: 'stays', source: 'stays', speaker: 'stays', mine: 'stays', app: 'stays', host: 'stays', version: 'stays',
    },
    search: { ...REFUSED, rows: 'stays', not_shown: 'stays' },
    record_search: { ...REFUSED, best: 'stays', returned: 'stays', complete: 'stays', note: 'stays', not_shown: 'stays', records: 'stays' },
    private: {
        ...REFUSED, value: 'stays', public: 'stays', undefined_because: 'stays', lines: 'stays', rows: 'stays', rows_total: 'stays', rows_note: 'stays', result: 'stays', kind: 'stays', of: 'stays', note: 'stays', steps: 'stays',
    },
};

// ------------------------------------------------------------------------------------------------------------- what of a call stays

/** What stands in the place of what is left out of a call, or of a unit's key. */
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
/** A row of a reply: the names' tags in it, the things it shows, the document it is of; and, on a path, its step, from 0, and the tags it was reached through. */
type Row = { readonly tags: string; readonly things: readonly Thing[]; readonly document?: string; readonly step?: number; readonly through?: readonly string[] };

/** A thing's address: a record's by its id alone, which a history's cursor gives without its Space. */
const addressOf = (row: ShownRow): string => written(row.kind === 'record' ? ['record', row.memoryId] : Object.values(row));
/** The address of the one row that a reply of it alone shows (reads.ts). */
const alone = (reply: Members): readonly string[] => shownBy(reply).slice(0, 1).map(addressOf);
const recordAt = (id: unknown): readonly string[] => alone({ records: [{ id }] });
const lineAt = (at: Members): readonly string[] => alone({ type: 'table_line', rows: [at] });
/** What a fragment of a unit's row, its JSON as a text, names of its records: an id's two parts, as a list of two texts. */
const PAIRS = /\["[^"\\]*","([^"\\]*)"\]/gu;

/** The rows of a reply, whole or in part, whichever tool gave them. */
function rowsOf(reply: unknown, tagsOf: TagsOf): readonly Row[] {
    if (!isObject(reply)) return [];
    const row = (value: unknown, at: readonly string[], document?: unknown): Row => { const tags = tagsOf(value); return { tags, things: at.map((one) => ({ at: one, tags })), ...(typeof document === 'string' ? { document } : {}) }; };
    // A unit's records, each by the unit's key and the values that it states.
    const unitRow = (unit: Members): Row => {
        const front = [...membersOf(Object.values(isObject(unit.front) ? unit.front : {}).flat()), ...membersOf([unit.occurrence])];
        const behind = Object.values(unit).flatMap((list) => (isObject(list) && Array.isArray(list.newest) ? list.newest.flatMap(recordAt) : []));
        return { tags: tagsOf(unit), things: [...front.flatMap((stated) => membersOf(stated.said_by).flatMap(({ id }) => recordAt(id)).map((at) => ({ at, tags: tagsOf([unit.unit, stated.value]) }))),
            ...behind.map((at) => ({ at, tags: tagsOf(unit.unit) }))] };
    };
    const heads = new Map(membersOf(reply.tables).map((table) => [`${table.document} ${table.table}`, table.first_line]));
    const rows = membersOf(reply.rows).map((one): Row => {
        if (isObject(one.front)) return unitRow(one);
        // A computation's row is a line of a table, by its place; and a line stands under its table's first one, which names its columns.
        const [document, table, line] = typeof one.id === 'string' ? one.id.split('/') : [];
        if (line !== undefined) return row(one, lineAt({ document, table: Number(table), line: Number(line) }), document);
        return row('cells' in one ? [one, heads.get(`${one.document} ${one.table}`)] : one, alone({ type: reply.type, rows: [one] }), one.document ?? one.documentId);
    });
    const steps = membersOf(reply.hops).flatMap((hop, step) => membersOf(hop.shown).map(({ via, ...edge }): Row => ({ ...row(edge, recordAt(edge.record), edge.document), step, through: Array.isArray(via) ? via.map(String) : [] })));
    const computed = Object.values(isObject(reply.lines) ? reply.lines : {}).filter(isObject).flatMap((said) => [...membersOf(said.units_stated_twice), ...membersOf(said.units_labelled_twice)]);
    const fragment = (part: unknown): readonly Row[] => {
        if (!isObject(part) || !Array.isArray(part.row) || typeof part.text !== 'string') return [];
        const [first, second, third] = part.row, { text } = part;
        // By its row's key: a statement's, its day, its record and a generation; a unit's, its type, a digest and a generation, its records in the text alone; any other, its address.
        const at = reply.type === 'table_line' || typeof third !== 'number' ? alone({ ...reply, rows: [], records: [], passages: [], part: { ...part, from: 0, characters: text.length } })
            : typeof first === 'number' ? recordAt(['', second]) : [...text.matchAll(PAIRS)].flatMap(([, id]) => recordAt(['', id]));
        return [row(text, at, reply.document ?? (reply.type === 'table_line' || reply.list === 'passages' ? first : undefined))];
    };
    return [
        ...rows, ...steps, ...fragment(reply.part),
        ...membersOf(reply.records).map((one) => row(one, recordAt(one.id), one.document)),
        ...membersOf(reply.passages).map((one) => row(one, alone({ document: reply.document, list: reply.list, passages: [one] }), one.document ?? reply.document)),
        ...computed.map((unit) => row(unit, [...membersOf(unit.values), ...membersOf(unit.lines)].flatMap(lineAt))),
    ];
}

/** What a step asks by: its call; or the key of the unit whose history it read, which its call names by a record. */
const askedBy = ({ tool, call, reply }: ToolStep): unknown => (tool === 'unit_history' && isObject(reply) ? reply.unit : call);

/**
 * Whether what was asked by a name's tags, `asked`, stands so where a prompt writes `said`: by a tag shown, where the tag left stands without the name; by the tag left,
 * where the name stands without that tag.
 */
function ties(name: NameShown, asked: string, said: string): boolean {
    const [by, of] = [tagsOfName(asked, name), tagsOfName(said, name)];
    return by.shown.length > 0 ? of.left.length > 0 && of.shown.length === 0 : by.left.length > 0 && of.shown.length > 0 && !by.left.some((tag) => of.left.includes(tag));
}

/**
 * The steps of `steps` as a release that shows `names` holds them, each at its place: the step itself where it ties no name, and none where it says
 * nothing but who a tag that is left is. Beside them, `before`, what the prompt shows before them.
 */
export function stepsUntied(steps: readonly ToolStep[], names: readonly NameShown[], before: ShownBefore): ReadonlyArray<StepReleased | null> {
    const identities = new Set(names.flatMap((name) => name.identities));
    const tagsOf: TagsOf = (value) => tagsIn(written(value)).filter((tag) => identities.has(tag.slice(tag.lastIndexOf('_') + 1, -1))).join(' ');
    // What the prompt writes of each thing, and in each document, wherever it does.
    const [things, documents] = [new Map<string, string>(), new Map<string, string>()];
    const gather = (into: Map<string, string>, of: string, tags: string) => { if (tags !== '') into.set(of, `${into.get(of) ?? ''} ${tags}`); };
    const rows = steps.map(({ reply }) => rowsOf(reply, tagsOf));
    for (const { documentId, title, kind, period } of before.documents) gather(documents, documentId, tagsOf([title, kind, period]));
    for (const { documentId, brief } of before.rows) gather(documents, documentId, tagsOf(brief));
    for (const row of [...rowsOf({ rows: before.rows.map(({ brief: _, ...row }) => row) }, tagsOf), ...rows.flat()]) {
        for (const { at, tags } of row.things) gather(things, at, tags);
        if (row.document !== undefined) gather(documents, row.document, row.tags);
    }
    const asked = steps.map((step) => tagsOf(askedBy(step)));
    /** Whether a row of a step's ties a name: by what the step asked or, past a path's first step, by what the row was reached through, which the steps before it reached. */
    const byRows = (name: NameShown, at: number): boolean => {
        const { call, reply } = steps[at]!, wholeOf = (row: Row) => [row.tags, ...row.things.map((thing) => things.get(thing.at) ?? '')].join(' ');
        const reached = (step: number) => [tagsOf(call.start), ...rows[at]!.filter((row) => (row.step ?? step) < step).map((row) => row.tags)].join(' ');
        const cut = isObject(reply) ? membersOf(reply.cut_at).map(({ entity }) => tagsOf(entity)) : [];
        return cut.some((entity) => ties(name, entity, reached(Infinity))) || rows[at]!.some((row) => ((row.step ?? 0) === 0 ? ties(name, asked[at]!, wholeOf(row))
            : row.through!.some((tag) => ties(name, tag, wholeOf(row)) || ties(name, tag, reached(row.step!)))));
    };
    const tied = steps.map(() => new Set<NameShown>());
    for (const name of names) {
        const look = () => steps.forEach((_, at) => { if (byRows(name, at)) tied[at]!.add(name); });
        look();
        // What a call that stays brought is the name's, but what a path reached past it: the same, asked by the tag left or reached through it, is then the name's too.
        steps.forEach((_, at) => { if (tagsOfName(asked[at]!, name).shown.length > 0 && !tied[at]!.has(name)) for (const row of rows[at]!) if ((row.step ?? 0) === 0) for (const thing of row.things) gather(things, thing.at, name.tags.join(' ')); });
        look();
    }
    // Whom each step asked of, by id, and who its reply lists as one with them, or as sharing a word with them.
    const idsIn = (value: unknown) => tagsIn(written(value)).map((tag) => tag.slice(tag.lastIndexOf('_') + 1, -1));
    const listed = steps.map(({ reply }) => (isObject(reply) ? LISTS.map((list) => reply[list]) : []));
    /** Whether the prompt lists somebody else, of whom a step asked, beside a name: the name among theirs, or them among the name's. A tag left among theirs is then the name's. */
    const besideName = (name: NameShown, at: number): boolean => { const { call } = steps[at]!, who = idsIn([call.tag, call.start]);
        return tagsOfName(written(listed[at]), name).shown.length > 0 || steps.some((_, other) => tagsOfName(asked[other]!, name).shown.length > 0 && idsIn(listed[other]).some((id) => who.includes(id))); };
    return steps.map((step, at): StepReleased | null => {
        const { tool, call, reply } = step, isTied = tied[at]!.size > 0;
        const by = names.map((name) => ({ name, ...tagsOfName(asked[at]!, name) })), ofTheTag = by.filter(({ shown, left }) => shown.length === 0 && left.length > 0);
        // Who a tag that is left is tells what the name's own summary does.
        if (tool === 'entity' && ofTheTag.length > 0 && (call.list === undefined || call.list === 'candidates') && !(isObject(reply) && 'error' in reply)) return null;
        const told = !isObject(reply) ? reply : byRules(RULES[tool], reply, {
            tied: isTied, names, elsewhere: (document) => by.some(({ name, shown }) => shown.length > 0 && ties(name, asked[at]!, documents.get(document) ?? '')),
            apart: (entry) => { const tags = tagsOf(entry); return by.some((one) => { const { shown, left } = tagsOfName(tags, one.name); return ofTheTag.includes(one) ? shown.length > 0 : left.length > 0 && (one.shown.length > 0 || besideName(one.name, at)); }); },
        });
        const said = written(told) === written(reply) ? reply : told;
        // A call for both says that they are one, as a call for a name's writings does, whatever it brought.
        const both = names.some((name) => { const { shown, left } = tagsOfName(tagsOf(call), name); return shown.length > 0 && left.length > 0; });
        if (!isTied && !both) return { call: 'as written', reply: said };
        if (isTied && OF_ONE.includes(tool)) return { call: null, reply: said };
        // A tag that is no name's shown may stand for a word of its model's own, which no prompt says became a tag.
        const kept = names.filter((name) => !tied[at]!.has(name)).flatMap(({ tags }) => tags);
        return { call: { tool, ...leftOut(call, (text) => tagsIn(text).some((tag) => !kept.includes(tag)), isTied) as Members }, reply: said };
    });
}
