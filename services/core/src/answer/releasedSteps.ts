// An agent's steps as the prompt of its release holds them (agent.ts). The release shows its model the marked names in the place of their
// tags, so that a step which says of such a name what else it is called, or which rows are its own, tells what a tag left in the prompt
// hides. Where the prompt leaves a tag of a marked name, under another type or of another writing of its class, the release holds each tool's step
// without what ties the two: what a summary of the name says of its other tags and of where they stand; and of a call that asks for the name, or
// whose reply is of one thing that bears it, the rows by themselves, neither the call nor what it was of. What the rows say, and every other step,
// stays as it was. Which names those are is known once they are tied, by the statement before the release (storeReads.ts, readAnswerMaterial).

import type { AgentToolName } from '../../../../packages/masker-wire/src/index.ts';
import { tagsIn } from './prompts.ts';

/** What a release shows of its request's marked names: the tags in whose place they stand, and the identities of those tags and of their classes. */
export type NamesShown = { readonly tags: readonly string[]; readonly identities: readonly string[] };

/** A tool's step: its call as the completion handed it masked, and its reply. */
export type ToolStep = { readonly tool: AgentToolName; readonly call: Readonly<Record<string, unknown>>; readonly reply: unknown };

/** The members of a reply that say what else an identity may be called. */
const OTHER_TAGS = ['written_as_one_with', 'likely_same_entity', 'shares_one_word', 'candidates'] as const;
/** The members of a reply that hold its rows, and what is said of them all. */
const ROWS = ['type', 'tables', 'rows', 'records', 'passages', 'steps', 'note'] as const;

type Members = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Members => typeof value === 'object' && value !== null && !Array.isArray(value);
const written = (value: unknown): string => JSON.stringify(value) ?? '';
const without = (from: Members, ...members: readonly string[]): Members => Object.fromEntries(Object.entries(from).filter(([member]) => !members.includes(member)));

/** The tags of a text that are a marked name's or its class's; and those of them that the release leaves as they are. */
export function tagsOfNames(text: string, names: NamesShown): { readonly all: readonly string[]; readonly left: readonly string[] } {
    const all = tagsIn(text).filter((tag) => names.identities.includes(tag.slice(tag.lastIndexOf('_') + 1, -1)));
    return { all, left: all.filter((tag) => !names.tags.includes(tag)) };
}

/** The records of a path, each as it stands: neither its step, nor the identity it was reached through. */
const recordsOfPath = (hops: unknown): readonly unknown[] => (Array.isArray(hops) ? hops : [])
    .flatMap((hop) => (isObject(hop) && Array.isArray(hop.shown) ? hop.shown.map((edge) => (isObject(edge) ? without(edge, 'via') : edge)) : []));

/** A reply that says of its identity, or of its records', no tag of a marked name's as another of its own: how many there are goes with those left out. */
function notTied(reply: Members, names: NamesShown): Members {
    const tied = OTHER_TAGS.filter((member) => Array.isArray(reply[member]) && tagsOfNames(written(reply[member]), names).all.length > 0);
    if (tied.length === 0 && reply.hops === undefined) return reply;
    const said = Object.entries(without(reply, ...tied.flatMap((member) => [`${member}_total`, ...(member === 'candidates' ? ['total', 'returned'] : [])])))
        .map(([member, value]) => [member, (tied as readonly string[]).includes(member) ? (value as readonly unknown[]).filter((one) => tagsOfNames(written(one), names).all.length === 0) : value]);
    return Object.fromEntries(said.map(([member, value]) => [member, member === 'hops' && Array.isArray(value)
        ? value.map((hop) => (isObject(hop) && Array.isArray(hop.shown) ? { ...hop, shown: hop.shown.map((edge) => (isObject(edge) ? without(edge, 'via') : edge)) } : hop)) : value]));
}

/**
 * A tool's step as a release that shows `names`, and leaves a tag of theirs in its prompt, holds it: the step itself where it ties none; its call and
 * what its reply still says; its reply alone (`called` false); or null, where it says nothing but of the name. Of a step that asks for the name by a tag
 * shown, and whose reply leaves none of its others, the rows are the name's, and say so.
 */
export function stepReleased(step: ToolStep, names: NamesShown): { readonly called: boolean; readonly reply: unknown } | null {
    const { tool, call, reply } = step;
    if (!isObject(reply)) return { called: true, reply };
    const asked = tagsOfNames(written(tool === 'unit_history' ? reply.unit : call), names), said = tagsOfNames(written(reply), names);
    if (asked.all.length === 0) return { called: true, reply: said.left.length === 0 ? reply : notTied(reply, names) };
    if (tool === 'entity' && (call.list === undefined || call.list === 'candidates')) {
        return asked.left.length > 0 ? null : { called: true, reply: without(notTied(reply, names), 'places', 'places_total') };
    }
    if (asked.left.length + said.left.length === 0) return { called: true, reply };
    const rows = { ...without(reply, ...Object.keys(reply).filter((member) => !(ROWS as readonly string[]).includes(member))), ...(tool === 'graph' ? { records: recordsOfPath(reply.hops) } : {}) };
    return Object.values(rows).some((value) => Array.isArray(value) && value.length > 0) ? { called: false, reply: rows } : null;
}
