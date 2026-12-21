// What the rehearsal holds of what it saw, as pure functions of it: a check is named conditions, each of which a lesson breaks alone
// (journey.test.ts), and what was seen. A reply is read whole: every text it holds at any depth, its members' names among them, so that
// what must not be there (steps/replies.ts) is found wherever the surface puts it, a member it adds tomorrow too; and what must be there
// is compared with what the run wrote -- the passage, its document, its version and its Space, the tag and the value it stands for --,
// never counted.

import { REDACTED, parseTags } from '../../packages/gbtag/src/index.ts';
import { PROBLEMS } from '../../packages/sdk/src/index.ts';
import { sortedJson, type Json as JsonValue } from '../../packages/surface/src/jsonSchema.ts';
import { asJson, listOf, type Json } from './contracts.ts';

/** Whether each thing a check holds was so, by its name: all of them, or the check is red. */
export type Conditions = Readonly<Record<string, boolean>>;

/** One thing a step holds, and whether it held: what it is, its conditions, and what was seen. */
export type Check = { readonly what: string; readonly ok: boolean; readonly conditions: Conditions; readonly seen: string };

const said = (seen: unknown): string => (typeof seen === 'string' ? seen : JSON.stringify(seen));

/** A check of its conditions, red where it has none: nothing held proves nothing. */
export function check(what: string, conditions: Conditions, seen: unknown = ''): Check {
    const held = Object.values(conditions);
    return { what, ok: held.length > 0 && held.every((ok) => ok === true), conditions, seen: said(seen) };
}

/** The conditions of a check that did not hold, by their names. */
export const brokenOf = (c: Check): readonly string[] => Object.entries(c.conditions).filter(([, ok]) => ok !== true).map(([name]) => name);

/** Whether two sets of texts are the same set, each once. */
export const sameSet = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x));

/**
 * A refusal as the surface declares its code: the code, its action and its next step, word for word, and its status -- the installation's
 * where `installation` holds, none where the refusal must be a client's own, which refuses before any request.
 */
export function refusalHolds(what: string, problem: Json | null, code: keyof typeof PROBLEMS, installation = true): Check {
    const declared = PROBLEMS[code] as { readonly status: number; readonly action: string; readonly nextStep: string };
    const status = problem?.status ?? null;
    return check(what, {
        'refused with its code': problem?.code === code,
        [installation ? "with the installation's status" : 'by the client itself, before any request']: status === (installation ? declared.status : null),
        'with its action': problem?.action === declared.action,
        'with its next step': problem?.nextStep === declared.nextStep,
    }, problem === null ? `no refusal came; ${code} was due` : { code: problem.code, status, action: problem.action, nextStep: problem.nextStep });
}

/** A text of a reply, and where it stands in it: the members and the places that lead to it. */
export type Found = { readonly at: string; readonly text: string };

/** Every text a value holds at any depth, a member's name as any other, and each number as it is written. */
export function textsOf(value: unknown, at = ''): readonly Found[] {
    if (typeof value === 'string') return [{ at, text: value }];
    if (typeof value === 'number') return [{ at, text: String(value) }];
    if (Array.isArray(value)) return value.flatMap((held, i) => textsOf(held, `${at}/${i}`));
    if (value === null || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([name, held]) => [{ at: `${at}/${name}`, text: name }, ...textsOf(held, `${at}/${name}`)]);
}

/** What says which of `writings` stand in a text, each as a word of its own, in any case and however its spaces run: a name inside another word is not it. */
export function finderOf(writings: readonly string[]): (text: string) => readonly string[] {
    const words = writings.map((writing) => [writing, new RegExp(`(?<![\\p{L}\\p{N}])${literal(writing)}(?![\\p{L}\\p{N}])`, 'iu')] as const);
    return (text) => words.filter(([, word]) => word.test(text)).map(([writing]) => writing);
}
export const holdsWriting = (text: string, writing: string): boolean => finderOf([writing])(text).length > 0;

/** Where `value` holds any of `writings`, at any depth: what it found and where. */
export function writingsIn(value: unknown, writings: readonly string[]): readonly string[] {
    const find = finderOf(writings);
    return textsOf(value).flatMap(({ at, text }) => find(text).map((writing) => `${writing} at ${at}`));
}

/** A text on one line, its spaces one each: what a passage, a value and a page's own words are compared as. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** A tag of a masked text, and the writing it stands in the place of. */
export type Behind = { readonly tag: string; readonly writing: string };

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/**
 * What stands behind each tag of a text read masked, the mark of an erased name among them, in its order, where it is the text it was
 * `written` as, word for word, but for what its tags stand for; null where it is not. A tag stands for words of one paragraph: past a
 * blank line, one at the head of a passage would stand for the whole passage lost before it.
 */
export function behindTags(masked: string, written: string): readonly Behind[] | null {
    const struck = [...masked.matchAll(new RegExp(literal(REDACTED), 'g'))].map(({ index }) => ({ start: index, end: index + REDACTED.length }));
    const tags = [...parseTags(masked), ...struck].sort((a, b) => a.start - b.start);
    const between = [...tags.map((tag, i) => masked.slice(tags[i - 1]?.end, tag.start)), masked.slice(tags.at(-1)?.end)];
    const held = new RegExp(`^${between.map(literal).join('((?:(?!\\n\\s*\\n).)+?)')}$`, 'su').exec(written.trim());
    return held === null ? null : tags.map((tag, i) => ({ tag: masked.slice(tag.start, tag.end), writing: oneLine(held[i + 1] as string) }));
}

/** A tag a reply renders, at any depth: its value, or the reason it stays a tag. */
export type Pair = { readonly at: string; readonly tag: string; readonly value: string | null; readonly reason: string | null };

export function pairsOf(value: unknown, at = ''): readonly Pair[] {
    if (value === null || typeof value !== 'object') return [];
    const held = value as Json;
    const own = typeof held.tag === 'string' && ('value' in held || 'reason' in held)
        ? [{ at, tag: held.tag, value: 'value' in held ? String(held.value) : null, reason: 'reason' in held ? String(held.reason) : null }] : [];
    return [...own, ...Object.entries(held).flatMap(([name, inner]) => pairsOf(inner, `${at}/${name}`))];
}

/** A text with each tag a value stands beside written as that value, the others as they are: what a reader in clear reads. */
export const restored = (text: unknown, beside: unknown): string =>
    pairsOf(beside).reduce((read, { tag, value }) => (value === null ? read : read.replaceAll(tag, value)), String(text));

/** The same reply with no rendered value in it: what it says beside its values, where no name may stand in clear whatever it lets out. */
export const unrendered = (value: unknown): unknown => JSON.parse(JSON.stringify(value, function (this: Json, name, held: unknown) { return name === 'value' && typeof this.tag === 'string' ? undefined : held; }) ?? 'null');

/** Some things found, for a check to say: the first three, and how many more. */
export const firstOf = (found: readonly string[]): string => `${found.slice(0, 3).join('; ')}${found.length > 3 ? ` and ${found.length - 3} more` : ''}`;

/** Some things of a step's replies held to one rule: how many there were, and what is wrong with each that breaks it. */
export type Ruled = { readonly name: string; readonly of: number; readonly wrong: readonly string[] };

/** The names a run knows the tags of: each tag, and the writings it read it in the place of. */
export type Known = ReadonlyMap<string, readonly string[]>;

/** Whether a tag's value is what the run wrote where the tag stands, however its spaces run. */
export const isOwn = (pair: Pair, known: Known): boolean => pair.value !== null && known.get(pair.tag)?.includes(oneLine(pair.value)) === true;

/** What a reading in clear renders of an object, each beside a list of its own: its text, its brief, the words of what displaces it, and the values beside its statement. */
const RENDERED: ReadonlyArray<readonly [beside: string, of: (held: Json) => unknown]> = [
    ['values', (held) => held.text], ['briefValues', (held) => held.brief], ['nowValues', (held) => asJson(held.displaced).now],
    ['besideValues', (held) => [held.undecided, held.not_compared, held.challenged, held.challenges]],
];

/** Every object a value holds at any depth, itself and its lists among them. */
const objectsIn = (value: unknown): readonly Json[] => (value === null || typeof value !== 'object' ? [] : [value as Json, ...Object.values(value).flatMap(objectsIn)]);

/** The tags a value shows in its texts, at any depth. */
const tagsIn = (value: unknown): readonly string[] => textsOf(value).flatMap(({ text }) => parseTags(text).map((t) => text.slice(t.start, t.end)));

/**
 * A reply asked in clear and allowed: presented in `mode`; each of `due`, a tag, beside what it stands for, and every other tag its texts
 * show, of those the run knows: in the list beside the very text that shows it, which the reply's answer and each of its rows or messages
 * has. What it may not hold is held with every other reply's (steps/replies.ts).
 */
export function clearHolds(reply: unknown, mode: string, due: readonly string[], known: Known): Conditions {
    const presentation = asJson(asJson(reply).presentation);
    const beside = (tag: string, rendered: unknown): boolean => pairsOf(rendered).some((p) => p.tag === tag && isOwn(p, known));
    const rendered = (shown: unknown, by: unknown): boolean => tagsIn(shown).every((tag) => !known.has(tag) || beside(tag, by));
    const whole = [asJson(reply).answer, ...listOf(asJson(reply).data)];
    return {
        'presented in clear, as asked': presentation.requested === mode && presentation.effective === mode,
        ...Object.fromEntries(due.map((tag) => [`${known.get(tag)?.[0] ?? tag} beside its own tag`, beside(tag, reply)])),
        'each tag it shows beside what it stands for': rendered(reply, reply)
            && objectsIn(reply).every((held) => RENDERED.every(([list, of]) => (held[list] === undefined && !whole.includes(held)) || rendered(of(held), held[list]))),
    };
}

/** A reply asked in clear and not allowed: presented as `presented` says, each of `due` there as a tag, no value beside any. */
export function withheldHolds(reply: unknown, presented: Json, due: readonly string[]): Conditions {
    const presentation = asJson(asJson(reply).presentation);
    const texts = textsOf(reply);
    return {
        'presented as its rights give it': Object.entries(presented).every(([member, value]) => presentation[member] === value),
        'the names there by their tags': due.length > 0 && due.every((tag) => texts.some(({ text }) => text.includes(tag))),
        'no value beside a tag': pairsOf(reply).every((p) => p.value === null),
    };
}

/** Whether two JSON values are one, whatever order their objects' keys came in. */
export const sameJson = (a: unknown, b: unknown): boolean => sortedJson(a as JsonValue) === sortedJson(b as JsonValue);

/** Whether an object says each member of `due` as `due` does, whatever else it says. */
export const says = (held: unknown, due: Json): boolean => Object.entries(due).every(([name, value]) => Object.hasOwn(asJson(held), name) && sameJson(asJson(held)[name], value));

/** The operations an installation serves its callers: every one of its OpenAPI documents', but a planned or an internal one. */
export function servedOperations(documents: readonly Json[]): readonly string[] {
    const ids = new Set<string>();
    for (const methods of documents.flatMap((document) => Object.values(asJson(document.paths)))) {
        for (const operation of Object.values(asJson(methods)).map(asJson)) {
            if (typeof operation.operationId === 'string' && operation['x-gb-stability'] !== 'planned' && operation['x-gb-plane'] !== 'internal') ids.add(operation.operationId);
        }
    }
    return [...ids].sort();
}

/** What was declared and not reached: each declared name the run never reached. */
export function coverage(what: string, declared: readonly string[], reached: ReadonlySet<string> | ReadonlyMap<string, unknown>): Check {
    const missing = declared.filter((name) => !reached.has(name));
    return check(what, { 'each reached': declared.length > 0 && missing.length === 0 },
        missing.length === 0 ? `${declared.length} of ${declared.length}` : `${declared.length - missing.length} of ${declared.length}; not reached: ${missing.join(', ')}`);
}
