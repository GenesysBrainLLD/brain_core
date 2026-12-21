// What no reply may hold (replies.ts), each rule on replies of two documents the run wrote: a right one holds them all, and one thing of it
// made wrong, wherever it stands, breaks the rule it is of and that one alone. A reply of no such thing is not held to a rule of it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brokenOf } from '../checks.ts';
import type { Json } from '../contracts.ts';
import { Reached, type Reply } from '../doors.ts';
import { FACT, PEOPLE } from '../material.ts';
import { nothingMade, tagsOf, type Made, type Own } from '../rehearsal.ts';
import { judged, repliesHold, saidBy, went } from './replies.ts';

const [HER, FIRM, TOWN, OTHER] = ['[PERSON_1a2b3c4d5e6f7a8b]', '[ORGANIZATION_1a2b3c4d5e6f7a8b]', '[LOCATION_1a2b3c4d5e6f7a8b]', '[ORGANIZATION_0000000000000000]'];
const NAME = 'Ada Lunt';
const [ONE, TWO] = ['doc_1', 'doc_2'];
const TEXT = `${HER} signed for ${FIRM}\nin ${TOWN}.`;

const own = (words: string, text: string, behind: ReadonlyArray<readonly [string, string]>, more: Partial<Own> = {}): Own => ({
    space: 'alpha', app: 'app_1', person: null, source: 'document', words, version: 1, replaces: null, pages: [{ page: 1, passages: [{ ordinal: 1, text }], text, behind: behind.map(([tag, writing]) => ({ tag, writing })) }], gone: false, ...more,
});
const OWN: Readonly<Record<string, Own>> = {
    [ONE]: own(`${NAME} signed for Quellhof AG\nin Zell.`, TEXT, [[HER, NAME], [FIRM, 'Quellhof AG'], [TOWN, 'Zell']]),
    [TWO]: own('Vessel Yards pays Quellhof AG.', `${OTHER} pays Quellhof AG.`, [[OTHER, 'Vessel Yards']], { app: null, person: 'owner', source: 'said', version: 2 }),
};

const ROW = { documentId: ONE, ordinal: 1, text: `signed for ${FIRM} in ${TOWN}.`, source: 'document', app: 'app_1', version: 1, brief: { title: `A contract of ${FIRM}` } };
const MASKED: Json = { presentation: { requested: 'masked', effective: 'masked' }, data: [ROW, { document: TWO, passages: [{ passage: 1, text: `${OTHER} pays Quellhof AG.` }] }], answer: { text: `${HER} did.`, restsOn: [{ documentId: ONE, ordinal: 1 }] } };
const CLEAR: Json = { presentation: { requested: 'tls_clear', effective: 'tls_clear' }, data: [{ ...ROW, values: [{ tag: FIRM, value: 'Quellhof  AG' }, { tag: TOWN, reason: 'not_output' }] }], answer: { text: `${HER} did.`, values: [{ tag: HER, value: NAME }] } };

const said = (reply: Partial<Reply>): Reply => ({ call: 'TEST', by: null, clear: false, marks: [], spaces: null, held: null, ...reply });

/** A run whose step was given some replies, of those documents and of what `more` says it made. */
function given(replies: ReadonlyArray<Partial<Reply>>, documents: Readonly<Record<string, Own>> = OWN, more: Partial<Made> = {}) {
    const reached = new Reached();
    reached.replies.push(...replies.map(said));
    const made: Made = { ...nothingMade(), own: structuredClone(documents) as Record<string, Own>, ids: { alpha: 'spc_1', beta: 'spc_2', app_writer: 'app_1' }, ...more };
    return { reached, made, ruled: [], get known() { return tagsOf(made); } };
}

/** What a step's replies come to: the rules broken, those held, and what is said of them. */
function heldOf(r: ReturnType<typeof given>) {
    const held = repliesHold(r);
    assert.deepEqual([r.reached.replies, r.ruled], [[], []], 'the next step begins with none');
    return { broken: brokenOf(held), rules: Object.keys(held.conditions), ok: held.ok, seen: held.seen };
}
const read = (...of: Parameters<typeof given>) => heldOf(given(...of));
const masked = (held: Json, documents?: Readonly<Record<string, Own>>) => read([{ held }, { held: MASKED }, { held: CLEAR, clear: true }], documents);
const clear = (held: Json, marks: readonly string[] = []) => read([{ held: MASKED }, { held, clear: true, marks }]);
const inRow = (more: Json): Json => ({ ...MASKED, data: [{ ...ROW, ...more }] });

const [HIDDEN, PRESENTED, VALUES, BESIDE, PASSAGE, TAGS, DOCUMENT, ASKED, WRITER, MINE, BRIEF, DAY, DISPLACED, GONE, ERASED] = [
    'nothing in clear of what the project masks, where it was not asked', 'presented masked, where it was not asked', 'in clear, where it was asked, only as the value of a tag', "no tag beside another's value",
    'each passage as its page reads', "each tag in a document's part one of its own words", 'each document named one the run wrote, in its Space', 'each of a Space its call named, where it named some',
    'each row by the writer its document has, at a version written', "each row said its reader's own where it is, and the instant it was written to its writer alone", 'each document by one brief',
    "each document of one day: the one it states, or its receipt's", 'displaced by what took its place alone', 'nothing of a document that went, but that it was deleted', 'nothing of a person erased, by her name or by her tag',
] as const;

test('right replies hold every rule they have something of, and a step given none proves nothing', () => {
    const both = read([{ held: MASKED }, { held: CLEAR, clear: true }]);
    assert.deepEqual([both.ok, both.rules], [true, [HIDDEN, PRESENTED, VALUES, BESIDE, PASSAGE, TAGS, DOCUMENT, WRITER, BRIEF]]);
    assert.match(both.seen, /^\d+ things held to 9 rules$/);
    for (const [held, rules] of [[{ jobId: 'job_1' }, [HIDDEN]], [{ documentId: ONE, stage: 3 }, [HIDDEN, DOCUMENT]]] as const) assert.deepEqual(read([{ held }]).rules, rules, 'a reply that shows no part of a document');
    assert.deepEqual(read([{ held: { data: [ROW] } }], { [ONE]: { ...(OWN[ONE] as Own), pages: [] } }).rules.includes(PASSAGE), false, 'a passage of a document no page of which was read is held to none');
    assert.equal(read([]).ok, false);
});

test("a writing the project masks is found in clear wherever a masked reply holds it: the run's people, and what its document's pages hide", () => {
    for (const held of [{ refused: { detail: PEOPLE[0] as string } }, { [PEOPLE[1] as string]: 1 }, inRow({ label: { title: 'A contract of Quellhof AG' } }), inRow({ added: ['of quellhof\nag'] }), { answer: { text: 'In Zell.' } }, { data: [{ documentId: TWO, note: 'of Vessel Yards' }] }]) {
        const { broken, seen } = masked(held);
        assert.deepEqual(broken, [HIDDEN], JSON.stringify(held));
        assert.match(seen, /^TEST: .+ at \//);
    }
    assert.deepEqual(masked({ answer: { text: 'Quellhof AG did.' } }).broken, [], 'what another document of the run\'s says in clear may be said of no document');
    assert.deepEqual(masked({ data: [{ documentId: TWO, note: 'of Quellhof AG' }] }).broken, [], 'and in that one');
    const rendered = masked(inRow({ values: [{ tag: FIRM, value: 'any' }] }));
    assert.deepEqual([rendered.broken, rendered.seen], [[HIDDEN], `TEST: ${FIRM} rendered at /data/0/values/0`], 'a value rendered');
    assert.deepEqual(masked(inRow({ values: [{ tag: FIRM, reason: 'not_held' }] })).broken, [HIDDEN], 'and the reason none is');
});

test('a writing that each document which says it masks comes back in clear nowhere, the turn that says it among the rest; one that a document gives in clear is hidden in those that mask it alone', () => {
    const documents = { ...OWN, doc_3: own('For Corvane Logistics.', `For ${OTHER}.`, [[OTHER, 'Corvane Logistics']]) };
    const broken = (held: Json, more: Readonly<Record<string, Own>> = {}) => masked(held, { ...documents, ...more }).broken;
    const turn = { data: [{ position: 1, role: 'turn', text: FACT.keep }] };
    const inClear = { doc_4: own('For Corvane Logistics too.', 'For Corvane Logistics too.', []) };
    assert.deepEqual([broken(turn), broken(turn, inClear), broken({ data: [{ documentId: 'doc_3', note: 'Corvane Logistics' }] }, inClear)], [[HIDDEN], [], [HIDDEN]]);
});

test('a reply not asked in clear says it is masked, at any place it says how it was presented', () => {
    for (const presentation of [{ requested: 'masked', effective: 'tls_clear' }, { requested: 'tls_clear', effective: 'masked' }]) assert.deepEqual(masked({ ...MASKED, presentation }).broken, [PRESENTED], JSON.stringify(presentation));
    assert.deepEqual(masked({ schema: { properties: { presentation: { type: 'object' } } } }).broken, [], 'a surface that declares one presents nothing');
});

test('a reply asked in clear gives a writing as the value of its own tag alone, and a name it marked in its answer', () => {
    assert.deepEqual(clear({ ...CLEAR, data: [{ ...ROW, label: { title: 'Of Quellhof AG' } }] }).broken, [VALUES], 'a text beside the values');
    assert.deepEqual(clear({ ...CLEAR, label: { value: PEOPLE[0] as string } }).broken, [VALUES], 'a value beside no tag');
    assert.deepEqual(clear({ ...CLEAR, data: [{ ...ROW, values: [{ tag: FIRM, value: NAME }] }] }).broken, [BESIDE]);
    assert.deepEqual(clear({ ...CLEAR, data: [{ ...ROW, values: [{ tag: '[PERSON_9999999999999999]', value: 'Anyone' }] }] }).broken, [], 'a tag the run does not know says nothing');
    const marked = { ...CLEAR, answer: { text: `${PEOPLE[0] as string} did.` } };
    assert.deepEqual([clear(marked).broken, clear(marked, [PEOPLE[0] as string]).broken, clear(marked, [PEOPLE[1] as string]).broken], [[VALUES], [], [VALUES]]);
    assert.deepEqual(clear({ ...marked, data: [{ ...ROW, label: { title: PEOPLE[0] as string } }] }, [PEOPLE[0] as string]).broken, [VALUES], 'in its answer alone');
});

test("a part of a document is that document's: its passages one reading's, its tags of its words, its rows by its writer at a version written", () => {
    assert.deepEqual(masked(inRow({ text: `signed for ${FIRM} in ${FIRM}.` })).broken, [PASSAGE]);
    for (const [place, broken] of [[{ ordinal: 2 }, [PASSAGE]], [{ page: 2 }, [PASSAGE]], [{ page: 1 }, []]] as const) assert.deepEqual(masked(inRow(place)).broken, broken, `its own words, at ${JSON.stringify(place)}`);
    assert.deepEqual(masked(inRow({ ordinal: undefined, text: 'another text' })).broken, [], 'a text that is no passage');
    assert.deepEqual(masked(inRow({ ordinal: undefined, passage: 2, text: 'another text' })).broken, [PASSAGE]);
    assert.deepEqual(masked(inRow({ statement: `of ${OTHER}` })).broken, [TAGS], "another document's tag");
    assert.deepEqual(masked(inRow({ statement: 'of [ORGANIZATION_9999999999999999]' })).broken, [], 'a tag the run does not know');
    for (const wrong of [{ source: 'said' }, { app: null }, { version: 2 }, { speaker: 'person' }, { host: '0a1b2c' }]) assert.deepEqual(masked(inRow(wrong)).broken, [WRITER], JSON.stringify(wrong));
    for (const [wrong, broken] of [[{ text: 'another text' }, PASSAGE], [{ statement: `of ${OTHER}` }, TAGS], [{ source: 'said' }, WRITER]] as const) assert.deepEqual(clear({ ...CLEAR, data: [{ ...ROW, values: [], ...wrong }] }).broken, [broken], 'in clear as masked');
    assert.deepEqual(masked(inRow({ meta: { source: 'said' } })).broken, [], 'what stands in a row, and names no document itself, says no writer of its');
    assert.deepEqual(masked({ data: [{ documents: [ONE], statement: `of ${OTHER}` }] }).broken, [], 'what lists a document is no part of it');
    for (const right of [{ source: null, version: null }, { source: 'document', app: undefined, version: undefined }, { speaker: 'agent', host: null }]) assert.deepEqual(masked(inRow(right)).broken, [], JSON.stringify(right));
    for (const by of [{}, { speaker: 'person', host: null }, { speaker: 'agent', host: '0a1b2c' }]) assert.deepEqual(masked({ data: [{ documentId: TWO, source: 'said', app: null, version: 2, ...by }] }).broken, [], "a person's, at its second version, herself or through a host");
    assert.deepEqual(masked({ data: [{ documentId: TWO, source: 'said', app: null, version: 1 }] }).broken, [WRITER], 'the version before its last');
    for (const [before, wrong] of [[1, []], [2, [WRITER]]] as const) {
        const r = given([{ held: inRow({ version: before }) }]);
        judged(r);
        r.made.own[ONE] = { ...(OWN[ONE] as Own), version: 2 };
        r.reached.replies.push(said({ held: inRow({ version: 2 }) }));
        assert.deepEqual(heldOf(r).broken, wrong, `judged before its second version was written, a row at version ${before}`);
    }
    const again = `[REDACTED] signed for ${FIRM}\nin ${TOWN}.`;
    const struck = { ...OWN, [ONE]: { ...(OWN[ONE] as Own), pages: [...(OWN[ONE] as Own).pages, { page: 1, passages: [{ ordinal: 1, text: again }], text: again, behind: [] }] } };
    assert.deepEqual(masked(inRow({ text: `[REDACTED] signed for ${FIRM} in ${TOWN}.` }), struck).broken, [], 'as any reading of its page has it');
    assert.deepEqual(masked(inRow({ text: 'another text' }), { ...OWN, [ONE]: { ...(OWN[ONE] as Own), pages: [] } }).broken, [], 'a document no page of which was read');
});

test('a document a reply names, whatever it is the document of, is one the run wrote, in the Space it wrote it in', () => {
    for (const right of [{ documentId: ONE, spaceId: 'spc_1' }, { document: TWO }, { documentId: null }, { document: { id: 'doc_9' } }, { id: 'doc_9' }]) assert.deepEqual(masked({ data: [right] }).broken, [], JSON.stringify(right));
    for (const wrong of [{ documentId: 'doc_9' }, { document: 'doc_9' }, { documentId: ONE, spaceId: 'spc_2' }, { answer: { restsOn: [{ documentId: 'doc_9', ordinal: 1 }] } }]) assert.deepEqual(masked({ data: [wrong] }).broken, [DOCUMENT], JSON.stringify(wrong));
});

test('a part that names no document is held to those it was drawn from: what each that says it masks, and the tags of their words', () => {
    const known = tagsOf({ own: { ...OWN } });
    const [one, two] = [OWN[ONE] as Own, OWN[TWO] as Own];
    assert.deepEqual(saidBy(known, { unit: { firm: FIRM } }, [one]), { masked: true, tagged: true });
    assert.deepEqual(saidBy(known, { unit: { firm: 'Quellhof AG' } }, [one]), { masked: false, tagged: true });
    assert.deepEqual(saidBy(known, { unit: { firm: 'Quellhof AG' } }, [one, two]), { masked: true, tagged: true }, 'one of them says it in clear');
    assert.deepEqual(saidBy(known, { unit: { firm: OTHER } }, [one]), { masked: true, tagged: false });
    assert.deepEqual(saidBy(known, { unit: { firm: OTHER } }, [one, two]), { masked: true, tagged: true });
});

/** What a step's replies are, each rule of a row held to what the run knows of who asked and of what it wrote. */
const CREDENTIAL = { kind: 'session' } as unknown as Made['credentials'][string];
const MADE: Partial<Made> = { people: { owner: {}, member: {} } as unknown as Made['people'], credentials: { owner: CREDENTIAL } };

test('a document a reply names is of a Space its call named, where it named some', () => {
    for (const [spaces, broken] of [[null, []], [['spc_1'], []], [['spc_2', 'spc_1'], []], [['spc_2'], [ASKED]], [[], [ASKED]]] as const) assert.deepEqual(read([{ held: MASKED, spaces }]).broken, broken, JSON.stringify(spaces));
    assert.deepEqual(read([{ held: { answer: { restsOn: [{ documentId: ONE, ordinal: 1 }] } }, spaces: ['spc_2'] }]).broken, [ASKED], 'what an answer rests on as any other');
    const unit = { rows: [{ unit: { shipment: 'S1' }, front: { status: [{ value: 'open', said_by: [{ id: ['spc_1', 'rec_1'] }] }] }, earlier: { newest: [['spc_1', 'rec_2']] } }] };
    const records = (spaces: readonly string[]) => read([{ held: unit, spaces }]);
    assert.deepEqual([records(['spc_1']).broken, records(['spc_2']).broken, records(['spc_2']).seen], [[], [ASKED], 'TEST: rec_1 of spc_1 at a record; TEST: rec_2 of spc_1 at a record'], 'and each record, by its id');
    assert.deepEqual(read([{ held: { documentId: 'doc_9' }, spaces: ['spc_1'] }]).broken, [DOCUMENT], 'one the run did not write is of none');
});

test("a row says it is its reader's own to her alone who wrote it, and to her alone the instant it was written; to anyone else the day", () => {
    const [INSTANT, THAT_DAY] = ['2026-12-17T10:00:00.123456Z', '2026-12-17'];
    const [its, hers] = [{ documentId: ONE, source: 'document' }, { documentId: TWO, source: 'said' }];
    const row = (of: Json, by: Reply['by'], more: Json) => read([{ by, held: { data: [{ ...of, ...more }] } }], OWN, MADE);
    const [writer, owner] = ['/TEST/writer.key', '/TEST/owner.session'];
    for (const [of, by] of [[its, writer], [hers, owner], [hers, CREDENTIAL], [hers, 'host']] as const) {
        for (const at of ['writtenAt', 'written_at', 'written']) assert.deepEqual(row(of, by, { mine: true, [at]: INSTANT }).broken, [], at);
        for (const wrong of [{ mine: false, writtenAt: INSTANT }, { mine: true, writtenAt: THAT_DAY }, { writtenAt: THAT_DAY }, { mine: true, writtenAt: `${INSTANT} ` }, { mine: true, writtenAt: ` ${INSTANT}` }]) assert.deepEqual(row(of, by, wrong).broken, [MINE], JSON.stringify(wrong));
    }
    for (const [of, by] of [[its, owner], [its, '/TEST/reader.key'], [hers, writer], [hers, '/TEST/member.session'], [{ ...its, documentId: 'doc_3' }, writer], [{ ...its, documentId: 'doc_4' }, writer]] as const) {
        const documents = { ...OWN, doc_3: { ...(OWN[ONE] as Own), space: 'gamma' }, doc_4: { ...(OWN[ONE] as Own), app: 'app_2' } };
        const broken = (more: Json) => read([{ by, held: { data: [{ ...of, ...more }] } }], documents, MADE).broken;
        assert.deepEqual([broken({ mine: false, writtenAt: THAT_DAY }), broken({ writtenAt: THAT_DAY })], [[], []], String(by));
        for (const wrong of [{ mine: true, writtenAt: THAT_DAY }, { mine: false, writtenAt: INSTANT }, { writtenAt: INSTANT }, { mine: false, writtenAt: `${THAT_DAY} ` }, { mine: false, writtenAt: ` ${THAT_DAY}` }]) assert.deepEqual(broken(wrong), [MINE], JSON.stringify(wrong));
    }
    for (const by of [null, '/TEST/another', '/TEST/outsider.session', { kind: 'session' } as unknown as Reply['by']]) assert.deepEqual(row(its, by, { mine: true, writtenAt: THAT_DAY }).rules.includes(MINE), false, 'one the run cannot tell');
    const heirs = (more: Json) => read([{ by: '/TEST/heir.key', held: { data: [{ ...its, ...more }] } }], OWN, { ids: { alpha: 'spc_1', beta: 'spc_2', app_closer: 'app_1' } }).broken;
    assert.deepEqual([heirs({ mine: true, writtenAt: INSTANT }), heirs({ mine: false, writtenAt: THAT_DAY })], [[], [MINE]], 'an adopted key is of the app it was adopted from');
    assert.deepEqual([row(its, writer, { mine: false }).broken, row(its, owner, { mine: true }).broken], [[MINE], [MINE]], 'where it says no instant and no day');
    assert.deepEqual([row(its, writer, { writtenAt: THAT_DAY }).seen, row(its, owner, { writtenAt: INSTANT }).seen], [`TEST: its writing, of ${THAT_DAY} at /data/0`, `TEST: another's writing, of ${INSTANT} at /data/0`]);
});

test("a document's rows say one brief and one day of it at a version: a document uploaded the day it states, any other its receipt's", () => {
    const two = (a: Json, b: Json) => read([{ held: { data: [{ ...ROW, brief: undefined, ...a }, { ...ROW, brief: undefined, ...b }] } }]).broken;
    const [brief, other] = [{ brief: { title: 'A contract' } }, { brief: { title: 'A letter' } }];
    assert.deepEqual([two(brief, brief), two(brief, other), two(brief, { brief: null }), two(brief, { ...other, version: undefined, documentId: TWO, text: `${OTHER} pays`, source: 'said', app: null })], [[], [BRIEF], [], []]);
    const [stated, bound, later] = [{ day: '2026-11-03', dayIs: 'stated', writtenAt: '2026-12-17' }, { day: '2026-12-17', dayIs: 'bound', writtenAt: '2026-12-17' }, { day: '2026-11-04', dayIs: 'stated', writtenAt: '2026-12-17' }];
    assert.deepEqual([two(stated, stated), two(bound, bound), two(stated, later), two({ ...bound, day: '2026-11-03' }, {}), two({ ...bound, writtenAt: undefined }, {})], [[], [], [DAY], [DAY], []], 'a row that says no receipt has none to be held to');
    assert.deepEqual([two({ ...bound, writtenAt: '2026-12-17T23:59:59.999999Z' }, {}), read([{ held: { data: [{ documentId: ONE, day: '2026-11-03' }, { documentId: ONE, dayIs: 'stated' }] } }]).rules.includes(DAY)], [[], false], "an instant is of its day; a record's own day is none of its document's");
    const statement = (more: Json) => read([{ held: { data: [{ documentId: TWO, source: 'said', app: null, version: 2, ...more }] } }]).broken;
    assert.deepEqual([statement({ ...bound, dayIs: 'stated' }), statement(stated)], [[], [DAY]], 'a statement said is of the day it was said');
    const [before, after, past] = ['2026-12-16', '2026-12-18', '2026-12-19'].map((day) => ({ ...bound, day, dayIs: 'stated' }));
    assert.deepEqual([statement(before as Json), statement(after as Json), statement(past as Json), statement({ ...before, dayIs: 'bound' })], [[], [], [DAY], [DAY]], "by its speaker's zone, which may have another than its receipt's");
});

test('a row is displaced by a document of the run\'s that stands, in its own words: by the one written in its place while that may hold it, or by one a history read closing a record of it; the feed says what a document took the place of as its write named it', () => {
    const of = (holds: boolean, more: Partial<Own> = {}) => ({ ...OWN, doc_3: own('More pallets.', 'More pallets.', [], { replaces: { document: ONE, holds }, ...more }) });
    const row = (displaced: unknown, documents = of(true), held: Json = ROW, more: Partial<Made> = {}) => read([{ held: { data: [{ ...held, displaced }] } }], documents, more).broken;
    const [by, hers, read2] = [{ by: 'doc_3', now: 'More  pallets.' }, { documentId: TWO, source: 'said', app: null }, { closings: [`${TWO} doc_3`] }];
    assert.deepEqual([row(null), row(by), row({ ...by, now: 'More' }), row(by, of(true, { pages: [] })), row(by, of(true), hers, read2), row(by, of(false), hers, read2)], [[], [], [], [], [], []], 'a statement may close what another document said');
    assert.deepEqual([row(by, of(true), hers), row(by, of(false), hers, { closings: [`${ONE} doc_3`, `doc_3 ${TWO}`] }), row(by, of(false), ROW, { closings: [`${ONE} doc_3`] }), row({ by: ONE, now: TEXT }, of(true), ROW, { closings: [`${ONE} ${ONE}`] })], Array(4).fill([DISPLACED]),
        'but none no history read closing it, nor the one in its place once it may not hold it, nor its own');
    assert.deepEqual([row(by, of(false)), row(by, of(true, { gone: true })), row({ ...by, now: 'Fewer pallets.' }), row({ by: ONE, now: TEXT }), row({ by: 'doc_9', now: 'More pallets.' })], [[DISPLACED], [DISPLACED], [DISPLACED], [DISPLACED], [DISPLACED]]);
    assert.deepEqual(row({ ...by, now: `More pallets. ${FIRM}` }), [TAGS, DISPLACED], 'its words are of the document that displaces');
    const item = (documentId: string, replaces: unknown) => read([{ held: { items: [{ documentId, change: 'stage', replaces }] } }], of(false)).broken;
    assert.deepEqual([item('doc_3', ONE), item('doc_3', null), item('doc_3', TWO), item(ONE, null), item(ONE, 'doc_3')], [[], [], [DISPLACED], [], [DISPLACED]]);
});

test('of a document that went a reply says no more than that it was deleted; one given before it went is held to what stood then', () => {
    const r = given([{ held: MASKED }]);
    went(r, ONE);
    assert.deepEqual([r.made.own[ONE]?.gone, r.made.own[TWO]?.gone, r.reached.replies], [true, false, []]);
    r.reached.replies.push(said({ held: { items: [{ documentId: ONE, change: 'deleted' }, { documentId: TWO, change: 'stage' }] } }));
    assert.deepEqual(heldOf(r).broken, []);
    for (const held of [{ items: [{ documentId: ONE, change: 'stage' }] }, { document: ONE }, { answer: { restsOn: [{ documentId: ONE, ordinal: 1 }] } }, { answer: { restsOn: [{ documentId: ONE, ordinal: 1 }] }, change: 'deleted' }]) {
        const after = given([]);
        went(after, ONE, TWO);
        after.reached.replies.push(said({ held }));
        assert.deepEqual(heldOf(after).broken, [GONE], JSON.stringify(held));
    }
    assert.equal(read([{ held: MASKED }]).rules.includes(GONE), false, 'where none went, none is held to it');
});

test('a person erased is in no reply after it, by her name or by the id her tag holds, in clear as masked; what was wrong before something went is still so at the step\'s end', () => {
    const erased: Partial<Made> = { erased: ['Ada Lunt', 'Lunt', '1a2b3c4d5e6f7a8b'] };
    const rows = { data: [{ documentId: TWO, text: 'Nothing of her.' }] };
    assert.deepEqual([read([{ held: rows }], OWN, erased).broken, read([{ held: rows }], OWN, erased).rules.includes(ERASED)], [[], true]);
    for (const held of [{ note: 'of [PERSON_1a2b3c4d5e6f7a8b]' }, { identity: '1a2b3c4d5e6f7a8b' }, { detail: 'ms lunt' }]) for (const clear of [false, true]) assert.ok(read([{ held, clear }], OWN, erased).broken.includes(ERASED), JSON.stringify(held));
    assert.deepEqual(read([{ held: { values: [{ tag: '[PERSON_9999999999999999]', value: 'Ada Lunt' }] }, clear: true }], OWN, erased).broken, [ERASED], "as the value of a tag the run does not know, too");
    assert.deepEqual(read([{ held: { detail: 'Ada Lunt' }, clear: true }], OWN, { erased: ['Ada Lunt'] }).broken.includes(ERASED), true, 'of one writing alone');
    const r = given([{ held: { data: [{ documentId: 'doc_9' }] } }]);
    judged(r);
    r.reached.replies.push(said({ held: rows }));
    const { broken, seen } = heldOf(r);
    assert.deepEqual([broken, seen], [[DOCUMENT], 'TEST: doc_9 in undefined at /data/0']);
});
