// An agent's steps as the prompt of its release holds them (agent.ts). The release shows its model the marked names in the place of their
// tags, so that a step which says of such a name what else it is called, or which rows are its own, tells what a tag left in the prompt
// hides. Where the prompt leaves a tag of a marked name, under another type or of another writing of its class, the release holds each tool's step
// without what ties the two: what a summary of the name says of its other tags and of where they stand; and the call that asks for the name, where
// the rows it brought, or a record of them that another step shows, write the tag that is left. The rows stay, with how many they are and whether they
// are all; a computation's result stays, with what of its call names nobody else; and every other step is as it was. Which names those are is
// known once they are tied, by the statement before the release (storeReads.ts, readAnswerMaterial).

import type { AgentToolName } from '../../../../packages/masker-wire/src/index.ts';
import { tagsIn } from './prompts.ts';

/** What a release shows of its request's marked names: the tags in whose place they stand, and the identities of those tags and of their classes. */
export type NamesShown = { readonly tags: readonly string[]; readonly identities: readonly string[] };

/** A tool's step: its call as the completion handed it masked, and its reply. */
export type ToolStep = { readonly tool: AgentToolName; readonly call: Readonly<Record<string, unknown>>; readonly reply: unknown };
/** A step as a release holds it: its call as its model wrote it, in part, or none; and its reply, the very one where it says nothing less. */
export type StepReleased = { readonly call: 'as written' | Readonly<Record<string, unknown>> | null; readonly reply: unknown };

/** The members of a reply that say what else an identity may be called. */
const OTHER_TAGS = ['written_as_one_with', 'likely_same_entity', 'shares_one_word', 'candidates'] as const;
/** The members of a reply that hold its rows, and those that say of the rows how many they are, of what type and day, and whether they are all: never of whom. */
const ROWS = ['tables', 'rows', 'records', 'passages', 'steps'] as const;
const OF_ROWS = ['type', 'day', 'held_in', 'total', 'returned', 'complete', 'undated', 'no_document_day', 'no_role_period', 'period_note', 'note'] as const;

type Members = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Members => typeof value === 'object' && value !== null && !Array.isArray(value);
const written = (value: unknown): string => JSON.stringify(value) ?? '';
const without = (from: Members, ...members: readonly string[]): Members => Object.fromEntries(Object.entries(from).filter(([member]) => !members.includes(member)));

/** The tags of a text that are a marked name's or its class's: those in whose place the release shows the name, and those that it leaves as they are. */
export function tagsOfNames(text: string, names: NamesShown): { readonly shown: readonly string[]; readonly left: readonly string[] } {
    const all = tagsIn(text).filter((tag) => names.identities.includes(tag.slice(tag.lastIndexOf('_') + 1, -1)));
    return { shown: all.filter((tag) => names.tags.includes(tag)), left: all.filter((tag) => !names.tags.includes(tag)) };
}

/** The records of a path, each as it stands: neither its step, nor the identity it was reached through. */
const recordsOfPath = (hops: unknown): readonly unknown[] => (Array.isArray(hops) ? hops : [])
    .flatMap((hop) => (isObject(hop) && Array.isArray(hop.shown) ? hop.shown.map((edge) => (isObject(edge) ? without(edge, 'via') : edge)) : []));
const rowsOf = (reply: Members): readonly unknown[] => [...ROWS.flatMap((member) => (Array.isArray(reply[member]) ? reply[member] as readonly unknown[] : [])), ...recordsOfPath(reply.hops)];
/** The records that a row names, each by its Space and its id. */
const recordsIn = (row: unknown): string[] => (Array.isArray(row) ? row.flatMap(recordsIn) : !isObject(row) ? [] : Object.entries(row).flatMap(([member, value]) =>
    ((member === 'id' || member === 'record') && Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string') ? [written(value)] : recordsIn(value))));

/** What a step asks of the names: by its call, or by the unit whose history it read. */
const askedOf = ({ tool, call, reply }: ToolStep, names: NamesShown) => tagsOfNames(written(tool === 'unit_history' && isObject(reply) ? reply.unit : call), names);

/** The records that the steps say are a name's by a tag shown and by one left both: asked by it, a call for the two held as one for the first, or in a row that writes it. */
export function recordsTied(steps: readonly ToolStep[], names: NamesShown): ReadonlySet<string> {
    const [shown, left] = [new Set<string>(), new Set<string>()];
    for (const step of steps) if (isObject(step.reply)) {
        const asked = askedOf(step, names);
        for (const row of rowsOf(step.reply)) {
            const said = tagsOfNames(written(row), names);
            for (const record of recordsIn(row)) {
                if (asked.shown.length + said.shown.length > 0) shown.add(record);
                if (said.left.length > 0 || (asked.left.length > 0 && asked.shown.length === 0)) left.add(record);
            }
        }
    }
    return new Set([...shown].filter((record) => left.has(record)));
}

/** A reply that says of its identity, or of its records', no tag of a marked name's as another of its own: how many there are goes with those left out. */
function notTied(reply: Members, names: NamesShown): Members {
    const ofNames = (value: unknown) => { const { shown, left } = tagsOfNames(written(value), names); return shown.length + left.length > 0; };
    const tied = OTHER_TAGS.filter((member) => Array.isArray(reply[member]) && ofNames(reply[member]));
    if (tied.length === 0 && reply.hops === undefined) return reply;
    const said = Object.entries(without(reply, ...tied.flatMap((member) => [`${member}_total`, ...(member === 'candidates' ? ['total', 'returned'] : [])])))
        .map(([member, value]) => [member, (tied as readonly string[]).includes(member) ? (value as readonly unknown[]).filter((one) => !ofNames(one)) : value]);
    return Object.fromEntries(said.map(([member, value]) => [member, member === 'hops' && Array.isArray(value)
        ? value.map((hop) => (isObject(hop) && Array.isArray(hop.shown) ? { ...hop, shown: hop.shown.map((edge) => (isObject(edge) ? without(edge, 'via') : edge)) } : hop)) : value]));
}

/**
 * A call in part: what of it writes no tag but `kept`. Any other may stand for a word of its model's own, which no prompt says became a tag. A list or an object
 * that this leaves empty goes with what it held.
 */
function inPart(value: unknown, kept: readonly string[]): unknown {
    const says = (text: string) => tagsIn(text).every((tag) => kept.includes(tag));
    if (typeof value === 'string') return says(value) ? value : undefined;
    if (Array.isArray(value)) { const some = value.map((one) => inPart(one, kept)).filter((one) => one !== undefined); return some.length === 0 && value.length > 0 ? undefined : some; }
    if (!isObject(value)) return value;
    const some = Object.entries(value).flatMap(([member, of]) => { const part = says(member) ? inPart(of, kept) : undefined; return part === undefined ? [] : [[member, part] as const]; });
    return some.length === 0 && Object.keys(value).length > 0 ? undefined : Object.fromEntries(some);
}

/**
 * A tool's step as a release that shows `names`, and leaves a tag of theirs in its prompt, holds it, `tied` the records that its steps say are a name's by both
 * (recordsTied): null where it says nothing but of the name. A step that asks for the name by a tag shown, and brought no other tag of it nor such a record, is
 * the step itself: the rows are the name's, and it says so.
 */
export function stepReleased(step: ToolStep, names: NamesShown, tied: ReadonlySet<string>): StepReleased | null {
    const { tool, call, reply } = step;
    if (!isObject(reply)) return { call: 'as written', reply };
    const [asked, said] = [askedOf(step, names), tagsOfNames(written(reply), names)];
    if (asked.shown.length + asked.left.length === 0) return { call: 'as written', reply: said.left.length === 0 ? reply : notTied(reply, names) };
    if (tool === 'entity' && (call.list === undefined || call.list === 'candidates')) {
        return asked.left.length > 0 ? null : { call: 'as written', reply: without(notTied(reply, names), 'places', 'places_total') };
    }
    const byRows = (asked.shown.length > 0 && said.left.length > 0) || (asked.left.length > 0 && said.shown.length > 0) || rowsOf(reply).some((row) => recordsIn(row).some((record) => tied.has(record)));
    const part = (kept: readonly string[]) => ({ tool, ...inPart(call, kept) as Members | undefined });
    if (byRows && tool === 'private') return { call: part([]), reply };
    // The two asked together: the name alone, of rows that write neither.
    if (!byRows) return { call: asked.shown.length > 0 && asked.left.length > 0 ? part(names.tags) : 'as written', reply };
    const rows = Object.fromEntries(Object.entries({ ...reply, ...(tool === 'graph' ? { records: recordsOfPath(reply.hops) } : {}) }).filter(([member]) => ([...ROWS, ...OF_ROWS] as readonly string[]).includes(member)));
    return rowsOf(rows).length > 0 ? { call: null, reply: rows } : null;
}
