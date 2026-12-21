// What no reply may hold, whatever its step asked of it and whatever door it came by: each is read whole at the step's end (journey.ts),
// every text at any depth, so that what must not be there is found in a member no step looks at, and in one the surface adds tomorrow.
// Where the clear was not asked, nothing of what the project masks; where it was, a name as the value of its own tag alone. A part of a
// document the run wrote is that document's: a passage as its page reads, no tag but of its own words, its writer, its day. And of what
// went -- a document deleted, a person erased -- no reply after it says anything.

import { basename } from 'node:path';
import { parseTags } from '../../../packages/gbtag/src/index.ts';
import { sortedJson, type Json as JsonValue } from '../../../packages/surface/src/jsonSchema.ts';
import { check, finderOf, firstOf, holdsWriting, isOwn, oneLine, pairsOf, textsOf, unrendered, writingsIn, type Check, type Found, type Known, type Ruled } from '../checks.ts';
import { asJson, type Json } from '../contracts.ts';
import type { Reply } from '../doors.ts';
import { PEOPLE } from '../material.ts';
import type { Own, Rehearsal } from '../rehearsal.ts';
import { KEYS } from './project.ts';
import { recordsOf } from './readings.ts';

/** What stands in a reply, at what place of it, and the document of the run's it is a part of: the one the nearest object about it names. */
type Stood<T> = { readonly reply: Reply; readonly at: string; readonly held: T; readonly own: Own | null };
type Read = { readonly texts: ReadonlyArray<Stood<string>>; readonly objects: ReadonlyArray<Stood<Json> & { /** Whether it names that document itself. */ readonly names: boolean }> };

/** The document an object says it is, or is of, by its id. */
const documentIn = (held: Json): string | null => [held.documentId, held.document].find((id): id is string => typeof id === 'string') ?? null;

function readIn(documents: Readonly<Record<string, Own>>, { reply, held, at, own }: Stood<unknown>): Read {
    const textAt = ({ at: place, text }: Found, of: Own | null): Stood<string> => ({ reply, at: place, held: text, own: of });
    if (held === null || typeof held !== 'object') return { texts: textsOf(held, at).map((found) => textAt(found, own)), objects: [] };
    const named = [documentIn(held as Json), ...Object.values(held)].find((x): x is string => typeof x === 'string' && Object.hasOwn(documents, x));
    const of = named === undefined ? own : documents[named] as Own;
    const inner = Object.entries(held).map(([name, x]) => readIn(documents, { reply, at: `${at}/${name}`, held: x, own: of }));
    return {
        texts: [...Object.keys(held).map((name) => textAt({ at: `${at}/${name}`, text: name }, of)), ...inner.flatMap((x) => x.texts)],
        objects: [{ reply, at, held: held as Json, own: of, names: named !== undefined }, ...inner.flatMap((x) => x.objects)],
    };
}

/** What a document's readings keep behind a tag and show nowhere in clear. */
const hiddenIn = (own: Own): readonly string[] => own.pages.flatMap((page) => page.behind.map((b) => b.writing).filter((writing) => !holdsWriting(page.text, writing)));

/** What some documents keep behind a tag wherever one of them says it. */
const maskedBy = (documents: readonly Own[]): readonly string[] =>
    documents.flatMap(hiddenIn).filter((writing) => documents.every((own) => !holdsWriting(own.words, writing) || hiddenIn(own).includes(writing)));

/** A tag of a text that stands, of those the run knows, for no writing of `words`, or null. */
export const strangerIn = (known: Known, text: string, words: string): string | null =>
    parseTags(text).map((t) => text.slice(t.start, t.end)).find((tag) => known.get(tag)?.some((writing) => holdsWriting(words, writing)) === false) ?? null;

/** A part of a reply that names no document, held to those it was drawn from: whether it says in clear nothing they mask, and no tag but of their words. */
export function saidBy(known: Known, part: unknown, documents: readonly Own[]): { readonly masked: boolean; readonly tagged: boolean } {
    const words = documents.map((own) => own.words).join('\n');
    return { masked: writingsIn(part, maskedBy(documents)).length === 0, tagged: textsOf(part).every(({ text }) => strangerIn(known, text, words) === null) };
}

/** What finds in a text the writings it may not show: the people and what the run's documents mask wherever they say it, anywhere, a turn of the run's own among them; and what its own document masks. */
function hiddenFrom(documents: readonly Own[]): (own: Own | null) => ReturnType<typeof finderOf> {
    const anywhere = [...PEOPLE, ...maskedBy(documents)];
    const finders = new Map([null, ...documents].map((own) => [own, finderOf([...new Set([...anywhere, ...(own === null ? [] : hiddenIn(own))])])] as const));
    return (own) => finders.get(own) as ReturnType<typeof finderOf>;
}

/** Whether `by` is the credential of who wrote a document, as a row says it is its reader's own: a key of the app's that writes its Space, or the person's own, a host she let in among them; null where the run cannot tell whose it is. */
function wroteIt({ ids, people, credentials }: Rehearsal['made'], by: Reply['by'], own: Own): boolean | null {
    const name = by === 'host' ? 'owner' : typeof by === 'string' ? basename(by).replace(/\.(key|session)$/, '') : Object.keys(credentials).find((held) => credentials[held] === by);
    const key = KEYS[name === 'heir' ? 'outsider1' : name ?? ''];
    if (key !== undefined) return own.app === ids[`app_${key.app}`] && key.spaces.includes(own.space);
    return name !== undefined && Object.hasOwn(people, name) ? own.person === name : null;
}

const isPassage = ({ held, own }: Stood<Json>): boolean => typeof held.text === 'string' && (held.ordinal !== undefined || held.passage !== undefined) && own !== null && own.pages.length > 0;

/** Whether a passage is one its document's page reads, by its number and, where it says its page, on that one. */
const reads = ({ text, ordinal, passage = ordinal, page }: Json, own: Own): boolean =>
    own.pages.some((read) => (page === undefined || page === read.page) && read.passages.some((held) => held.ordinal === passage && oneLine(held.text).includes(oneLine(String(text)))));

/** Whether a row that says its writing says its document's: the app that wrote it, whose agent speaks and no host with it, uploaded or said, at the version the run wrote last. */
const byItsWriter = ({ source, app, version, speaker = 'agent', host = null }: Json, own: Own): boolean =>
    source === own.source && (app === undefined || app === own.app) && (version === undefined || Number(version) === own.version) && (own.app === null || (speaker === 'agent' && host === null));

/** When a row says it was written: the instant, its writer's alone to read, or the day. */
const writtenIn = ({ writtenAt, written_at = writtenAt, written = written_at }: Json): string | null => (typeof written === 'string' ? written : null);
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Whether a row's day is one its writing gives: any that a text uploaded states; a statement's the day it was said, by its speaker's zone its receipt's or one beside it; else its receipt's, where the row says one. */
function datedRight({ day, dayIs, ...held }: Json, own: Own): boolean {
    const written = writtenIn(held);
    if (written === null || (dayIs === 'stated' && own.source === 'document')) return true;
    const apart = Math.abs(Date.parse(String(day)) - Date.parse(written.slice(0, 10)));
    return apart === 0 || (dayIs === 'stated' && apart === DAY_MS);
}

/**
 * Whether a row is displaced by none; or by a document of the run's that stands, in words of its own: the one written in its place, while that
 * may hold it, or one whose statement a history the run read says closed a record of the row's document.
 */
function displacedRight({ own, closings }: Rehearsal['made'], { displaced, ...held }: Json): boolean {
    const { by = null, now } = asJson(displaced);
    const [later, of] = [own[String(by)], documentIn(held)];
    if (by === null || later === undefined) return by === null;
    const said = later.pages.length === 0 || later.pages.some((page) => page.passages.some(({ text }) => oneLine(text).includes(oneLine(String(now)))));
    const closed = later.replaces?.document === of ? later.replaces.holds : closings.includes(`${String(of)} ${String(by)}`);
    return said && !later.gone && by !== of && closed;
}

/** Whether a value is the first said of a document at a version: what each of its rows says alike. */
function alike(): (held: Json, value: unknown) => boolean {
    const first = new Map<string, string>();
    return (held, value) => {
        const [of, said] = [`${String(documentIn(held))} ${String(held.version)}`, sortedJson(value as JsonValue)];
        if (!first.has(of)) first.set(of, said);
        return first.get(of) === said;
    };
}

/** Things a step's replies hold, each held to one rule: what is wrong with each, null where nothing is; no condition where the replies hold none. */
const rule = <T extends Pick<Stood<unknown>, 'reply' | 'at'>>(name: string, things: readonly T[], wrong: (thing: T) => string | null): Ruled =>
    ({ name, of: things.length, wrong: things.flatMap((thing) => { const what = wrong(thing); return what === null ? [] : [`${thing.reply.call}: ${what} at ${thing.at}`]; }) });

type Judging = Pick<Rehearsal, 'reached' | 'known' | 'made' | 'ruled'>;

/** The replies given so far, held to what none may hold as the run knows it now; they are then forgotten. A step calls it itself before something goes that a reply may name until then. */
export function judged({ reached, known, made, ruled }: Judging): void {
    const replies = reached.replies.splice(0);
    const documents = Object.values(made.own);
    const hides = hiddenFrom(documents);
    const all = replies.map((reply) => ({ reply, ...readIn(made.own, { reply, at: '', held: unrendered(reply.held), own: null }), pairs: pairsOf(reply.held).map((pair) => ({ reply, ...pair })) }));
    const [texts, objects, pairs] = [all.flatMap((x) => x.texts), all.flatMap((x) => x.objects), all.flatMap((x) => x.pairs)];
    const asked = <T extends Pick<Stood<unknown>, 'reply'>>(things: readonly T[], clear: boolean): readonly T[] => things.filter(({ reply }) => reply.clear === clear);
    /** What a text shows in clear that it may not; a name its call marked is shown the model that answers, whose words name it. */
    const shown = ({ reply: { marks }, at, held, own }: Stood<string>): string | null => hides(own)(held).find((writing) => !(marks.includes(writing) && at.includes('/answer/'))) ?? null;
    const named = objects.flatMap(({ held, ...of }) => { const id = documentIn(held); return id === null ? [] : [{ ...of, held, id, document: made.own[id] }]; });
    /** What a reply names that stands in a Space: each document of the run's, and each record, whose id says its Space. */
    const placed = [
        ...named.flatMap(({ reply, at, id, document }) => (document === undefined ? [] : [{ reply, at, id, space: String(made.ids[document.space]) }])),
        ...replies.flatMap((reply) => recordsOf(reply.held).map(([space, id]) => ({ reply, at: 'a record', id, space }))),
    ];
    const rows = objects.flatMap(({ names, own, ...of }) => (names && own !== null ? [{ ...of, own }] : []));
    const [oneBrief, oneDay] = [alike(), alike()];
    const gone = finderOf(made.erased);
    ruled.push(
        rule('nothing in clear of what the project masks, where it was not asked', [...asked(texts, false).map((text) => ({ ...text, what: shown(text) })), ...asked(pairs, false).map((pair) => ({ ...pair, what: `${pair.tag} rendered` }))], ({ what }) => what),
        rule('presented masked, where it was not asked', asked(objects, false).filter(({ held }) => typeof asJson(held.presentation).requested === 'string'), ({ held }) => {
            const { requested, effective } = asJson(held.presentation);
            return requested === 'masked' && effective === 'masked' ? null : `presented ${String(requested)}, ${String(effective)}`;
        }),
        rule('in clear, where it was asked, only as the value of a tag', asked(texts, true), shown),
        rule("no tag beside another's value", asked(pairs, true).filter((pair) => pair.value !== null && known.has(pair.tag)), (pair) => (isOwn(pair, known) ? null : `${String(pair.value)} beside ${pair.tag}`)),
        rule('each passage as its page reads', objects.filter(isPassage), ({ held, own }) => (reads(held, own as Own) ? null : 'another passage')),
        rule("each tag in a document's part one of its own words", texts.filter(({ held, own }) => own !== null && parseTags(held).length > 0), ({ held, own }) => strangerIn(known, held, (own as Own).words)),
        rule('each document named one the run wrote, in its Space', named, ({ held, id, document }) => (document !== undefined && (held.spaceId === undefined || held.spaceId === made.ids[document.space]) ? null : `${id} in ${String(held.spaceId)}`)),
        rule('each of a Space its call named, where it named some', placed.filter(({ reply }) => reply.spaces !== null), ({ reply, id, space }) => (reply.spaces?.includes(space) === true ? null : `${id} of ${space}`)),
        rule('each row by the writer its document has, at a version written', rows.filter(({ held }) => typeof held.source === 'string'), ({ held, own }) => (byItsWriter(held, own) ? null : 'another writing')),
        rule("each row said its reader's own where it is, and the instant it was written to its writer alone", rows.flatMap((row) => { const own = wroteIt(made, row.reply.by, row.own); return own === null ? [] : [{ ...row, mine: own }]; })
            .filter(({ held }) => typeof held.mine === 'boolean' || writtenIn(held) !== null), ({ held, mine }) =>
            ((held.mine ?? mine) === mine && (mine ? INSTANT : DAY).test(writtenIn(held) ?? '') ? null : `${mine ? 'its' : "another's"} writing, of ${String(writtenIn(held))}`)),
        rule('each document by one brief', rows.filter(({ held }) => (held.brief ?? null) !== null), ({ held }) => (oneBrief(held, held.brief) ? null : 'another brief')),
        rule('each document of one day: the one it states, or its receipt\'s', rows.filter(({ held }) => typeof held.day === 'string' && typeof held.dayIs === 'string'), ({ held, own }) =>
            (oneDay(held, held.day) && datedRight(held, own) ? null : `the day ${String(held.day)}`)),
        rule('displaced by what took its place alone', rows.filter(({ held }) => held.displaced !== undefined || held.replaces !== undefined), ({ held, own }) =>
            (displacedRight(made, held) && [undefined, null, own.replaces?.document].includes(held.replaces as string) ? null : `displaced by ${String(asJson(held.displaced).by)}, in the place of ${String(held.replaces)}`)),
        rule('nothing of a document that went, but that it was deleted', documents.some((own) => own.gone) ? named : [], ({ held, id, document }) => (document?.gone === true && held.change !== 'deleted' ? `${id}, which went,` : null)),
        rule('nothing of a person erased, by her name or by her tag', made.erased.length > 0 ? replies.flatMap((reply) => textsOf(reply.held).map((found) => ({ reply, ...found }))) : [], ({ text }) => gone(text)[0] ?? null),
    );
}

/** Some documents of the run's deleted: the replies before it held to what stood then, and any after it to their having gone. */
export function went(r: Judging, ...documents: readonly string[]): void {
    judged(r);
    for (const own of documents.map((id) => r.made.own[id] as Own)) own.gone = true;
}

/** Every reply the step was given, held to what none may hold. */
export function repliesHold(r: Judging): Check {
    judged(r);
    const ruled = r.ruled.splice(0).filter((x) => x.of > 0);
    const wrong = ruled.flatMap((x) => x.wrong);
    const names = [...new Set(ruled.map((x) => x.name))];
    return check('every reply the step was given, read whole, holds what it may and no more', Object.fromEntries(names.map((name) => [name, ruled.every((x) => x.name !== name || x.wrong.length === 0)])),
        wrong.length > 0 ? firstOf(wrong) : `${ruled.reduce((sum, x) => sum + x.of, 0)} things held to ${names.length} rules`);
}
