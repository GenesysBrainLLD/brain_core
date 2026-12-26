// What a model's reply is told of (tools.ts, ToolOptions.onFragments), over worlds of what holds: worlds drawn at random, a unit of two hundred
// values, and case by case what a row says beside the records it names. No row of any tool shows what no memory it is told of says. Needs a
// server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readCountedRecords, readUnitHistory, searchRecords, type SaidIn } from '../repositories/storeReads.ts';
import { RECORDS_PAGE, records, unitHistory, type HistoryReply, type RecordsReply, type ToolOptions } from './tools.ts';
import { recordFragments } from './rows.ts';
import { placesIn } from './written.ts';
import { searchPassages } from '../repositories/passageSearch.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import type { Database } from '../../../../packages/db/src/index.ts';
import { sentAllBy } from '../repositories/testing/vectorPlans.ts';
import { foundFragments } from '../answer/tools.ts';
import {
    amountOf, closeWorlds, fact, followed, memoriesOf, NEAR, nextDay, openWorlds, outliving, PIER, PIER_A, PIER_B, PIER_C, pierBerth, readOf, s, said,
    SPACE, unsaid, worldOf, type HoldsCase, type Kind, type Memory, type Rec, type Told,
} from './testing/holdsWorlds.ts';

before(openWorlds);
after(closeWorlds);

/** A record of one survey, an occurrence, that a memory reports, or says ended. */
const survey = (memory: string, kind?: Kind): Rec => ({ id: `${memory}s`, memory, type: 'event', key: { name: 'survey', date: '2040-09-01', location: 'west room', participants: PIER }, values: {}, ...(kind === undefined ? {} : { kind }) });
/** A stream of numbers from a seed (mulberry32). */
const numbersFrom = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; };
/**
 * A world of one unit drawn from a seed: three to six memories of three writers, each stating the unit's state, a note of it or an occurrence -- stated, changed, corrected,
 * ended or proposed, of a period or of none, off a document that covers one or off a word said --, or replacing another and stating it, or nothing.
 */
function drawnCase(seed: number): HoldsCase {
    const next = numbersFrom(seed);
    const pick = <T,>(of: readonly T[]): T => of[Math.floor(next() * of.length)]!;
    const day = (from = '2040-01-01', most = 90) => nextDay(from, Math.floor(next() * most));
    const type = pick(['survey_item', 'survey_item', 'survey_note', 'survey_note', 'event']);
    const WORDS = { status: ['open', 'shut', 'mended', 'sold'], finding: ['a crack', 'a leak', 'no fault'] } as const;
    const facts = Array.from({ length: 3 + Math.floor(next() * 4) }, (_, k) => k).reduce<{ readonly memories: readonly Memory[]; readonly records: readonly Rec[] }>(({ memories, records }, k) => {
        const [writer, issued] = [pick([PIER_C, PIER_C, PIER_A, PIER_B]), next() < 0.3];
        const first = day();
        const earlier = memories.filter((m) => m.said);
        const replaces = !issued && earlier.length > 0 && next() < 0.35 ? { memory: pick(earlier).id, because: pick(['changed', 'wrong'] as const) } : undefined;
        const memory: Memory = { id: `m${k}`, writer, said: !issued, stated: day(), statedAttested: !issued || next() < 0.5, ticket: k + 1, text: `The word ${k} of the berth.`,
            ...(!issued && writer === PIER_C && next() < 0.15 ? { mandate: true } : {}), ...(issued && next() < 0.5 ? { covers: [first, day(nextDay(first, 10), 60)] as const } : {}), ...(replaces === undefined ? {} : { replaces }) };
        if (replaces !== undefined && next() < 0.5) return { memories: [...memories, memory], records };
        const kind = pick(['states', 'states', 'changes', 'changes', 'corrects', 'ends', 'proposes'] as const);
        const fields = type === 'event' ? [] : pick([['status'], ['status'], ['finding'], ['status', 'finding']] as const);
        const said = () => Object.fromEntries(fields.map((field) => [field, pick(WORDS[field])]));
        const [from, to] = [day(), next() < 0.5 ? null : day('2040-02-01', 90)];
        const record: Rec = type === 'event' ? { id: `s${k}`, memory: `m${k}`, type, key: { name: 'survey', date: '2040-02-15', location: 'west room', participants: 'crew' }, values: {}, ...(kind === 'corrects' ? {} : { kind }) }
            : { id: `s${k}`, memory: `m${k}`, type, key: { berth: PIER }, values: kind === 'ends' ? {} : said(), kind, ...(kind === 'ends' ? { ended: next() < 0.4 ? [] : [...fields] } : {}), ...(kind === 'corrects' && next() < 0.7 ? { wrong: said() } : {}),
                ...(kind === 'corrects' || next() < 0.6 ? {} : { period: [from, to !== null && to > from ? to : null] as const }) };
        return { memories: [...memories, memory], records: [...records, record] };
    }, { memories: [], records: [] });
    return { name: `drawn from ${seed}`, reader: 'r', day: day('2040-01-31'), expect: {}, ...facts };
}
// @lesson -- red with anything a tool's row shows -- a value, a day, a document, a record, that one stands behind, wrong or challenged -- told of no memory that says it, in a world no case draws
// (storeReads.ts, frontOfUnit's `toldOf`, `begun`, `stood` and `over`, markOf, displacementsOf; rows.ts and tools.ts, the fragments).
test('@lesson of worlds drawn at random, no row of any tool shows what no memory it is told of says', async () => {
    const drawn = Array.from({ length: 120 }, (_, n) => drawnCase(n + 1)).filter((c) => c.records.length > 0);
    for (const [n, c] of drawn.entries()) {
        const { project, recordOf, docs } = await worldOf(c, 300 + n);
        assert.deepEqual(await outliving(c, project, recordOf, docs), [], `${c.name}: ${JSON.stringify([c.day, c.memories, c.records])}`);
    }
});

// @lesson -- red with what a unit's row says beside the records it names followed by no statement that says it (storeReads.ts, frontOfUnit's `toldOf`, `heldBy`;
// search/tools.ts, records): the day a value holds since or is attested until, the day the front next changes, a value of a window asked and the days it held
// there, the unit's words -- an answer that gives one outlives its statement --; or with more of them told than give it, statements that a row shows nothing of.
test('@lesson the records tool is told, beside the records a row names, one statement of each thing the row says that none of them does -- since when and until when a value holds, the next change, each value of a window by those that held it and the word that closed it, the unit\'s words, what closed, found wrong or challenges a record its lists name --, and of no other', async () => {
    const H = PIER_C;
    // Five values from February on, each closing the one before: the last in front, three more in the row's places of the newest, and the first of them, which
    // closed what held in January, named nowhere.
    const spring = [2, 3, 4, 5, 6].map((month, i) => fact(`later${month}`, `2040-0${month}-01`, 20 + i, { status: `of month ${month}` }, [`2040-0${month}-01`, null], {}, { kind: 'changes' }));
    const note = { type: 'survey_note' };
    const January = ['2040-01-10', '2040-01-20'] as const;
    const open = (id: string, day: string, ticket: number, until: string | null = null) => fact(id, `2040-01-${day}`, ticket, { status: 'open' }, [`2040-01-${day}`, until]);
    // One writer's value, said again since, and four that say another between the two, which its writer may not close it by: the row names the newest three.
    const fourOf = (period: ((n: number) => Rec['period']) | undefined, more: (n: number) => Partial<Memory>, of: Partial<Rec>): ReadonlyArray<readonly [Memory, ...Rec[]]> => [
        fact('m1', '2040-01-01', 1, { status: 'open' }, undefined, { writer: PIER_A }, note), fact('m2', '2040-05-01', 9, { status: 'open' }, undefined, { writer: PIER_A }, note),
        ...[1, 2, 3, 4].map((n) => fact(`b${n}`, `2040-02-0${n}`, n + 1, { status: 'shut' }, period?.(n), { writer: PIER_B, ...more(n) }, { ...note, ...of }))];
    const cases: ReadonlyArray<readonly [name: string, facts: ReadonlyArray<readonly [Memory, ...Rec[]]>, beside: readonly string[], window?: readonly [string, string] | undefined, type?: string]> = [
        ['nothing but what its records say', [fact('m1', '2040-03-01', 1, { status: 'open' }), fact('m2', '2040-03-05', 2, { finding: 'a crack' })], []],
        ['since when, by the first of five', ['01', '02', '03', '04', '05'].map((day, i) => open(`m${i + 1}`, day, i + 1)), ['m1']],
        ['since when, by the first to give the value, not another value\'s from the same day', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note),
            fact('m0', '2040-02-01', 2, { status: 'shut' }, ['2040-01-01', null], { writer: PIER_A }, note),
            ...['03', '04', '05'].map((day, i) => fact(`m${i + 3}`, `2040-02-${day}`, i + 3, { status: 'open' }, [`2040-02-${day}`, null], {}, note))], ['m1'], undefined, 'survey_note'],
        ['until when, by a document that covers the value in front, not one closed since', [fact('m1', '2039-01-15', 1, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', '2039-07-01'] }),
            fact('m0', '2039-05-15', 2, { status: 'shut' }, undefined, { said: false, covers: ['2039-01-01', '2039-07-01'] }), fact('m2', '2039-07-15', 3, { status: 'open' }, ['2039-07-15', null], {}, { kind: 'changes' }),
            ...['02', '03'].map((month, i) => fact(`m${i + 3}`, `2039-08-0${i + 1}`, i + 4, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', `2039-${month}-01`] }))], ['m1']],
        ['until when, by the document that covers it longest', ['07', '06', '05', '04'].map((month, i) => fact(`m${i + 1}`, `2039-0${i + 1}-15`, i + 1, { status: 'open' }, undefined,
            { said: false, covers: ['2039-01-01', `2039-${month}-01`] })), ['m1']],
        ['the next change, by the first of five plans', [fact('m0', '2040-01-01', 1, { status: 'open' }), ...[2, 3, 4, 5, 6].map((month, i) =>
            fact(`m${i + 1}`, `2040-03-0${i + 1}`, i + 2, { status: `of month ${month}` }, [`2041-0${month}-01`, null], {}, { kind: 'changes' }))], ['m1']],
        ['the next change, by the end of what a document covers', [fact('m1', '2040-01-05', 1, { status: 'open' }, undefined, { said: false, covers: ['2040-01-01', '2041-03-01'] }),
            ...['06', '07', '08'].map((day, i) => fact(`m${i + 2}`, `2040-01-${day}`, i + 2, { status: 'open' }, undefined, { said: false, covers: ['2040-01-01', '2040-05-01'] }))], ['m1']],
        ['the day a value ended, by the word that ended it', [fact('m1', '2040-03-01', 1, { status: 'open' }), fact('m2', '2040-03-05', 2, {}, undefined, {}, { kind: 'ends', ended: ['status'] }),
            fact('m3', '2040-03-08', 3, { finding: 'a crack' })], ['m2']],
        ['since when, by a statement that stands, not by one of the same found wrong, and what found that one wrong', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]), fact('mw', '2040-01-20', 2, { status: 'open' }, ['2040-01-01', null], { writer: PIER_A }),
            [said('rw', PIER_A, '2040-01-21', 3, 'I never saw it.', { replaces: { memory: 'mw', because: 'wrong' } })] as const,
            ...['03', '04', '05'].map((day, i) => fact(`m${i + 3}`, `2040-02-${day}`, i + 4, { status: 'open' }, [`2040-02-${day}`, null]))], ['m1', 'rw']],
        ['the next change, by a plan and not by a proposal of its day', [fact('m0', '2040-01-01', 1, { status: 'open' }), ...[2, 3, 4, 5, 6].map((month, i) =>
            fact(`m${i + 1}`, `2040-03-0${i + 1}`, i + 2, { status: `of month ${month}` }, [`2041-0${month}-01`, null], {}, { kind: 'changes' })),
            fact('mp', '2040-04-01', 9, { status: 'mended' }, ['2041-02-01', null], {}, { kind: 'proposes' })], ['m1']],
        ['the unit\'s words, by the end alone that names it', [fact('m1', '2040-03-01', 1, {}, undefined, {}, { kind: 'ends', ended: [] })], ['m1']],
        ['a window\'s value', [open('m1', '01', 1), ...spring], ['m1'], January],
        ['a window\'s value, by one of the two that held it all through', [open('m1', '01', 1), open('m2', '05', 2), ...spring], ['m1'], January],
        ['a window\'s value, by the two that held it one after the other', [open('m1', '01', 1, '2040-01-15'), open('m2', '15', 2, '2040-01-25'), ...spring], ['m1', 'm2'], January],
        ['a window\'s value, twice', [open('m1', '01', 1, '2040-01-13'), open('m2', '17', 2, '2040-01-25'), ...spring], ['m1', 'm2'], January],
        ['the day it stopped, by the value that took its place', [open('m1', '01', 1), fact('m2', '2040-01-15', 2, { status: 'shut' }, ['2040-01-15', null], {}, { kind: 'changes' }), ...spring], ['m1', 'm2'], January],
        ['the day it stopped, by the word that ended it', [open('m1', '01', 1), fact('m2', '2040-01-15', 2, {}, ['2040-01-15', null], {}, { kind: 'ends', ended: ['status'] }), ...spring], ['m1', 'm2'], January],
        ['the day it stopped, by a memory that replaced it and states nothing', [open('m1', '01', 1), [said('m2', H, '2040-01-15', 2, 'Never mind it.', { replaces: { memory: 'm1', because: 'changed' } })] as const, ...spring], ['m1', 'm2'], January],
        ['a window\'s value known by a receipt alone, from its day', [fact('m1', '2040-01-12', 1, { status: 'open' }, undefined, { said: false, statedAttested: false }), ...spring], ['m1'], January],
        ['nothing of a value known by a receipt after the window', [fact('m0', '2040-01-25', 3, { status: 'shut' }, undefined, { said: false, statedAttested: false }), open('m1', '01', 1), ...spring], ['m1'], January],
        ['a window\'s value, in front still, by the first receipt of it', ['2040-01-12', '2040-02-01', '2040-02-02', '2040-02-03'].map((day, i) => fact(`m${i + 1}`, day, i + 1, { status: 'open' }, undefined, { said: false, statedAttested: false })), ['m1'], January],
        ['nothing of a value found wrong, from the window\'s first day', [...['06', '05', '04', '03'].map((day, i) => fact(`w${i}`, `2040-01-${day}`, i + 2, { status: `mistake ${i}` }, [i === 3 ? '2040-01-10' : `2040-01-${day}`, null], { writer: PIER_B }, note)),
            ...[0, 1, 2, 3].map((i) => [said(`r${i}`, PIER_B, '2040-01-08', i + 8, 'A mistake.', { replaces: { memory: `w${i}`, because: 'wrong' } })] as const),
            fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), ...spring.map(([m, r]) => [m, { ...r, ...note }] as const)], ['m1', 'r0', 'r1', 'r2'], January, 'survey_note'],
        ['a window\'s values, two that stood beside each other', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), fact('m0', '2040-01-02', 2, { status: 'shut' }, ['2040-01-01', null], { writer: PIER_A }, note),
            ...spring.map(([m, r]) => [m, { ...r, ...note }] as const), ...spring.map(([m, r]) => [{ ...m, id: `${m.id}a`, writer: PIER_A, ticket: m.ticket + 10 }, { ...r, id: `${r.id}a`, memory: `${m.id}a`, ...note }] as const)], ['m0', 'm1'], January, 'survey_note'],
        ['nothing of the day a value is taken over on, within the days it held', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', '2040-01-12']), fact('w0', '2040-01-02', 2, { status: 'a mistake' }, ['2040-01-12', null]),
            fact('m2', '2040-01-20', 3, { status: 'open' }, undefined, { replaces: { memory: 'w0', because: 'wrong' } }), ...[1, 2, 3].flatMap((n) => [fact(`w${n}`, `2040-01-2${n}`, n + 3, { status: `mistake ${n}` }, undefined, { writer: PIER_A }),
                [said(`r${n}`, PIER_A, '2040-01-26', n + 7, 'A mistake.', { replaces: { memory: `w${n}`, because: 'wrong' } })] as const]), ...spring], ['m1', 'm2', 'r1', 'r2', 'r3'], January],
        ['nothing of an end that a value said again the same day passes over', [open('m1', '01', 1), fact('m0', '2040-01-14', 2, {}, ['2040-01-15', null], {}, { kind: 'ends', ended: ['status'] }),
            fact('m2', '2040-01-15', 3, { status: 'open' }, ['2040-01-15', null], {}, { kind: 'changes' }), ...spring], ['m1', 'm2'], January],
        ['the day a window\'s value holds from, by the one whose place a memory that found it wrong takes', [fact('m1', '2040-01-12', 1, { status: 'open' }, ['2040-01-12', null]),
            fact('m2', '2040-01-25', 2, { status: 'shut' }, undefined, { replaces: { memory: 'm1', because: 'wrong' } }), ...[1, 2, 3].flatMap((n) => [fact(`w${n}`, `2040-01-2${n}`, n + 3, { status: `mistake ${n}` }, undefined, { writer: PIER_A }),
                [said(`r${n}`, PIER_A, '2040-01-26', n + 7, 'A mistake.', { replaces: { memory: `w${n}`, because: 'wrong' } })] as const]), ...spring], ['m1', 'm2', 'r1', 'r2', 'r3'], January],
        ['the day a window\'s value holds from, by the one that held it, of two that start it that day', [fact('m1', '2040-01-13', 1, { status: 'open' }, ['2040-01-12', null]), fact('m2', '2040-01-14', 2, { status: 'open' }, ['2040-01-12', '2040-01-16']), ...spring],
            ['m1'], January],
        ['no day of a window, a value that ended before it', [open('m0', '01', 1, '2040-01-05'), open('m1', '06', 2), ...spring], ['m1'], January],
        ['since when, by the statement whose place a memory that found it wrong takes', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]),
            fact('m2', '2040-02-01', 2, { status: 'shut' }, undefined, { replaces: { memory: 'm1', because: 'wrong' } }), fact('mf', '2040-02-20', 19, { finding: 'a crack' }, ['2040-01-01', null], { writer: PIER_A }),
            ...[3, 4, 5].map((n) => fact(`m${n}`, `2040-02-0${n}`, n, { status: `mistake ${n}` }, undefined, { writer: PIER_A })),
            ...[3, 4, 5].map((n) => fact(`r${n}`, `2040-02-1${n}`, n + 10, { finding: 'a crack' }, undefined, { writer: PIER_A, replaces: { memory: `m${n}`, because: 'wrong' } }))], ['m1', 'r3']],
        // What marks the records a row's lists name, where nothing the row names says it.
        ['what found wrong a record its lists name, a memory that states nothing', [open('m1', '01', 1), [said('m2', H, '2040-01-15', 2, 'Never mind it.', { replaces: { memory: 'm1', because: 'wrong' } })] as const], ['m2']],
        ['what closed a record its lists name, a memory that states nothing, another\'s value standing', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), fact('m0', '2040-01-02', 2, { status: 'shut' }, ['2040-01-01', null], { writer: PIER_A }, note),
            [said('m2', H, '2040-01-15', 3, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const], ['m2'], undefined, 'survey_note'],
        ['what closed a record its lists name, an end of a value since taken over', [open('m1', '01', 1), fact('m2', '2040-02-01', 2, {}, undefined, {}, { kind: 'ends', ended: ['status'] }), fact('m3', '2040-03-01', 3, { status: 'shut' }, ['2040-03-01', null])], ['m2']],
        ['what is to close a statement before the day it was to hold from', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-12-01', null]), [said('m2', H, '2040-08-01', 2, 'Not then.', { replaces: { memory: 'm1', because: 'changed' } })] as const, fact('m3', '2040-01-02', 3, { finding: 'a crack' })], ['m2']],
        ['what challenges a record in front, a memory with no mandate', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), [said('m2', PIER_A, '2040-01-15', 2, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const],
            ['m2'], undefined, 'survey_note'],
        ['what challenges a record in front, the first change of it', fourOf(undefined, () => ({}), { kind: 'changes' }), ['b1'], undefined, 'survey_note'],
        ['what challenges a record in front, the first start of another value', fourOf((n) => [`2040-02-0${n}`, null], () => ({}), {}), ['b1'], undefined, 'survey_note'],
        ['what challenges a record in front, the first passed period of another value', fourOf(undefined, (n) => ({ said: false, covers: [`2040-02-0${n}`, `2040-03-0${n}`] }), {}), ['b1'], undefined, 'survey_note'],
        ['what challenges a correction, an end with no mandate', [fact('m1', '2040-02-04', 1, { status: 'shut' }, undefined, {}, note), fact('m2', '2040-03-07', 2, { status: 'mended' }, undefined, { said: false }, { ...note, kind: 'corrects', wrong: { status: 'shut' } }),
            fact('m3', '2040-02-20', 3, {}, ['2040-02-07', null], { writer: PIER_A }, { ...note, kind: 'ends', ended: ['status'] })], ['m3'], undefined, 'survey_note'],
        ['what challenges a record in front, a change found wrong, by the value that took its place', [fact('m1', '2040-01-01', 1, { status: 'open' }, undefined, { writer: PIER_A }, note), fact('m0', '2040-05-01', 20, { status: 'open' }, undefined, { writer: PIER_A }, note), fact('m2', '2040-01-05', 2, { status: 'shut' }, undefined, { writer: PIER_B }, { ...note, kind: 'changes' }),
            fact('m3', '2040-01-08', 3, { status: 'mended' }, undefined, { writer: PIER_B, replaces: { memory: 'm2', because: 'wrong' } }, note), ...[1, 2, 3].flatMap((n) => [fact(`w${n}`, `2040-01-2${n}`, n + 3, { finding: `mistake ${n}` }, undefined, {}, note),
                [said(`r${n}`, H, '2040-01-26', n + 7, 'A mistake.', { replaces: { memory: `w${n}`, because: 'wrong' } })] as const])], ['m2', 'r1', 'r2', 'r3'], undefined, 'survey_note'],
        ['nothing of the records that one its lists name challenges, more than the row names', [fact('z', '2040-01-03', 6, { finding: 'a crack' }, undefined, {}, note), [said('z2', H, '2040-01-04', 7, 'Never mind it.', { replaces: { memory: 'z', because: 'wrong' } })] as const,
            ...['1', '2', '3', '4', '5'].map((k, i) => fact(`a${k}`, `2040-01-0${k}`, i + 1, { status: 'open' }, undefined, { writer: `ns-quay${k}/agent` }, { ...note, kind: 'changes' })),
            fact('b', '2040-01-10', 8, { status: 'shut' }, undefined, { writer: PIER_B }, { ...note, kind: 'changes' }), fact('c', '2040-01-12', 9, { status: 'mended' }, undefined, { writer: PIER_A }, { ...note, kind: 'changes' })], ['z2'], undefined, 'survey_note'],
        ['what challenges an occurrence, another\'s word that it is off', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const, [said('m2', PIER_B, '2040-01-15', 2, 'The survey is off.'), survey('m2', 'ends')] as const], ['m2'], undefined, 'event'],
        ['what challenges an occurrence, another\'s memory in the place of its one report', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const, [said('m2', PIER_B, '2040-01-15', 2, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const],
            ['m2'], undefined, 'event'],
        ['what closed a report of an occurrence, a memory that took its place', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const, [said('m2', PIER_B, '2040-01-06', 2, 'The survey is on 1 September.'), survey('m2')] as const,
            [said('m3', PIER_B, '2040-01-15', 3, 'Not that I know.', { replaces: { memory: 'm2', because: 'changed' } })] as const], ['m3'], undefined, 'event'],
        ['an occurrence over, by the word that ended it, not by a memory with no mandate, nor by one to come, in the place of a report', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const,
            [said('m2', H, '2040-01-06', 2, 'The survey is on 1 September.'), survey('m2')] as const, [said('m3', PIER_B, '2040-01-15', 3, 'Not that I know.', { replaces: { memory: 'm1', because: 'changed' } })] as const,
            [said('m4', H, '2040-01-20', 4, 'The survey is off.', { mandate: true }), survey('m4', 'ends')] as const, [said('m5', H, '2040-08-01', 5, 'Another one then.', { replaces: { memory: 'm2', because: 'changed' } })] as const], ['m4'], undefined, 'event'],
        ['an occurrence over, by the word that ended it, not by a later one that proposes it again', [[said('m1', H, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const,
            [said('m2', H, '2040-01-15', 2, 'The survey is off.'), survey('m2', 'ends')] as const, [said('mp', H, '2040-01-20', 3, 'It may be on after all.'), survey('mp', 'proposes')] as const], ['m2'], undefined, 'event'],
        ['since when, by the first to say it, not by a proposal of its day', [...['01', '02', '03', '04'].map((day, i) => open(`m${i + 1}`, day, i + 1)), fact('mp', '2040-02-01', 9, { status: 'open' }, ['2040-01-01', null], {}, { kind: 'proposes' })], ['m1']],
        ['until when, by the document that covers it longest, not by a proposal of one', [...['07', '06', '05', '04'].map((month, i) => fact(`m${i + 1}`, `2039-0${i + 1}-15`, i + 1, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', `2039-${month}-01`] })),
            fact('mp', '2039-05-15', 9, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', '2039-07-01'] }, { kind: 'proposes' })], ['m1']],
        ['the next change, by the plan of its day, not by a memory that took a statement\'s place before', [open('m1', '01', 1), [said('m2', H, '2040-01-15', 2, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const, ...spring,
            fact('mn', '2040-06-15', 40, { status: 'to come' }, ['2040-08-15', null], {}, { kind: 'changes' })], []],
        ['the next change, by a memory that takes a statement\'s place on a day to come', [open('m1', '01', 1), [said('m2', H, '2040-08-15', 2, 'It moves then.', { replaces: { memory: 'm1', because: 'changed' } })] as const], ['m2']],
    ];
    for (const [n, [name, facts, beside, window, type = 'survey_item']] of cases.entries()) {
        const c: HoldsCase = { name: `what a row says beside its records: ${name}`, reader: 'r', day: '2040-07-01', expect: {}, memories: facts.map(([memory]) => memory), records: facts.flatMap(([, ...records]) => records) };
        const { project, docs, recordOf } = await worldOf(c, 100 + n);
        const { reply, told, named } = await followed(c, docs, recordOf, (options) => records(s.db, readOf(c, project), { type, ...(window === undefined ? {} : { where: { held_in: window } }) }, options));
        const row = (reply as RecordsReply).rows[0]!;
        assert.deepEqual([(reply as RecordsReply).rows.length, unsaid(c, type, row, told, window)], [1, []], `${name}: ${JSON.stringify(row)}`);
        assert.deepEqual([[...told].filter((memory) => !named.has(memory)).sort(), [...named].filter((memory) => !told.has(memory))], [beside, []], `${name}: ${JSON.stringify(row)}`);
    }
});

type Ran = { readonly 'Actual Rows'?: number; readonly 'Actual Loops'?: number; readonly 'Rows Removed by Filter'?: number; readonly 'Rows Removed by Join Filter'?: number;
    readonly 'Temp Written Blocks'?: number; readonly Plans?: readonly Ran[] };
/**
 * What the statements of `run` do, whatever the machine and its load: the rows the steps of their plans hand on and drop, and the blocks written aside where a
 * step has room for 64 kB alone, those of the kernel it asks among them.
 */
async function workOf(run: (db: Database) => Promise<unknown>): Promise<{ readonly rows: number; readonly blocks: number }> {
    const steps = (step: Ran): readonly Ran[] => [step, ...(step.Plans ?? []).flatMap(steps)];
    let [rows, blocks] = [0, 0];
    for (const sent of await sentAllBy(s, run)) await s.sql.begin(async (q) => {
        await q`SET LOCAL work_mem = '64kB'`;
        const [ran] = await q.unsafe(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF, FORMAT JSON) ${sent.sql}`, [...sent.params] as never[]);
        const { Plan: plan } = (ran!['QUERY PLAN'] as Array<{ readonly Plan: Ran }>)[0]!;
        blocks += plan['Temp Written Blocks'] ?? 0;
        for (const step of steps(plan)) rows += ((step['Actual Rows'] ?? 0) + (step['Rows Removed by Filter'] ?? 0) + (step['Rows Removed by Join Filter'] ?? 0)) * (step['Actual Loops'] ?? 0);
    });
    return { rows, blocks };
}

// @lesson -- red with the kernel asked for the standings of a unit's row at the day it is read, each value in front beside every other (storeReads.ts, frontOfUnit's `alone` and `marking`), or
// with a history that looks for where each of those is written through the unit's every statement (readUnitHistory's `written`): the invoices of one supplier read in seconds, or in none.
test('@lesson a unit of two hundred values in front beside each other, amounts of as many writes, has a model\'s read of its page, another\'s change challenging each and one found wrong, or neither, and of its history write aside little more than a client\'s, and go over each two of them a few times at most', async () => {
    const COUNT = 200;
    const unit = async (name: string, n: number, more: ReadonlyArray<readonly [Memory, ...Rec[]]>) => {
        const c: HoldsCase = { name, reader: 'r', day: '2041-06-01', expect: {},
            memories: [...Array.from({ length: COUNT }, (_, n) => said(`m${n}`, PIER_C, nextDay('2040-03-01', n), n + 1, `Of the berth, ${n}.`, { said: false })), ...more.map(([memory]) => memory)],
            records: [...Array.from({ length: COUNT }, (_, n) => pierBerth(`s${n}`, `m${n}`, { status: amountOf(`[AMOUNT_write${n}_1]`) })), ...more.flatMap(([, ...records]) => records)] };
        const { project, recordOf } = await worldOf(c, 280 + n);
        return { read: readOf(c, project), now: () => Date.parse(`${c.day}T12:00:00Z`), first: [...recordOf.keys()][0]! };
    };
    const [alone, challenged] = [await unit('a unit of many values in front', 0, []),
        await unit('a unit of many values in front, each challenged and one found wrong', 1, [fact('x', '2041-01-01', 300, { status: 'none of them' }, undefined, { writer: PIER_A }, { type: 'survey_note', kind: 'changes' }),
            [said('w', PIER_C, '2041-01-02', 301, 'Never the fourth.', { replaces: { memory: 'm3', because: 'wrong' } })]])];
    const calls: ReadonlyArray<readonly [string, (db: Database, options: ToolOptions) => Promise<unknown>]> = [['its page', (db, options) => records(db, alone.read, { type: 'survey_note' }, { now: alone.now, ...options })],
        ['its page, each value challenged', (db, options) => records(db, challenged.read, { type: 'survey_note' }, { now: challenged.now, ...options })],
        ['its history', (db, options) => unitHistory(db, alone.read, { record: [SPACE, alone.first] }, { now: alone.now, ...options })]];
    for (const [what, call] of calls) {
        const work = async (options: ToolOptions) => workOf(async (db) => assert.ok(!('error' in (await call(db, options) as object)), what));
        const [client, model] = [await work({}), await work({ forModel: true, onFragments: () => {} })];
        // Each two of the values once more is some thousand blocks, and each two looked for through the statements more than a million rows.
        assert.ok(model.blocks < 1.5 * client.blocks + 500 && model.rows < 10 * COUNT ** 2, `${what}: ${JSON.stringify({ client, model })}`);
    }
});

// @lesson -- red with a unit's words left to no statement on a page of its history that shows none of the record asked (storeReads.ts, readUnitHistory's `wordsIn`),
// or with what closed a statement or stands beside it, on another page, told of none (`marksIn`): an answer that gives them outlives them.
test('@lesson a page of a unit\'s history is told of the record asked, whose words it gives as the unit\'s, and of what closed each statement it shows, a statement of another page among them', async () => {
    const H = PIER_C;
    const count = 30;
    const c: HoldsCase = { name: 'a history of two pages', reader: 'r', day: '2041-01-01', expect: {},
        memories: Array.from({ length: count }, (_, n) => said(`m${n}`, H, nextDay('2040-03-01', n), n + 1, 'Of the berth.')),
        records: Array.from({ length: count }, (_, n) => pierBerth(`s${n}`, `m${n}`, { status: `state ${n}` }, { type: 'survey_item', kind: 'changes' })) };
    const { project, docs, recordOf } = await worldOf(c, 250);
    const asked = [...recordOf].find(([, record]) => record === `s${count - 1}`)![0];
    const page = (cursor?: unknown) => followed(c, docs, recordOf, (options) => unitHistory(s.db, readOf(c, project), { record: [SPACE, asked], ...(cursor === undefined ? {} : { cursor }) }, options));
    const first = await page();
    const { next_cursor, rows } = first.reply as HistoryReply;
    assert.ok(next_cursor !== undefined && rows.length < count, 'the control: two pages');
    const second = await page(next_cursor);
    const shown = (second.reply as HistoryReply).rows.map((row) => c.records.find((r) => r.id === recordOf.get(row.id[1]))!.memory);
    assert.deepEqual([(second.reply as HistoryReply).unit, shown.length + rows.length, shown.includes(`m${count - 1}`)], [{ berth: PIER }, count, false], 'the control: the unit\'s words on a page that shows no row of the record asked');
    assert.deepEqual([...second.told].sort(), [...shown, `m${count - rows.length}`, `m${count - 1}`].sort(), 'its rows, the one of the page before that closed the first of them, and the record asked');
    assert.deepEqual([...first.told].sort(), rows.map((row) => c.records.find((r) => r.id === recordOf.get(row.id[1]))!.memory).sort(), 'the first page: its rows alone');
});

// @lesson -- red with a mark that a record's own words do not say told of no memory that says it, by a unit's history, by a list, by the records nearest a question or by a search's
// row (storeReads.ts, frontOfUnit's `begun`, `stood` and `over`; markOf; displacementsOf's `valueIn` and `moved`), an answer that gives it outliving that memory; or told of one that says
// none of it; or with a value a line gives told in no write of its record.
test('@lesson each statement of a unit\'s history, each record of a list or nearest a question, and each row of a search is told of what says its marks where its own words do not, and of no other', async () => {
    const [H, state] = [PIER_C, { type: 'survey_note' }];
    // One writer's value, and another's change of it with no mandate to close it.
    const challenged = [fact('m1', '2040-01-01', 1, { status: 'open' }, undefined, { writer: PIER_A }, state), fact('m2', '2040-01-05', 2, { status: 'shut' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' })];
    const [reported, off] = [(id: string, writer: string, stated: string, ticket: number) => [said(id, writer, stated, ticket, `The survey is on 1 September, by ${id}.`), survey(id)] as const,
        (id: string, writer: string, stated: string, ticket: number, more: Partial<Memory> = {}) => [said(id, writer, stated, ticket, `The survey is off, by ${id}.`, more), survey(id, 'ends')] as const];
    const instead = (id: string, writer: string, stated: string, ticket: number, memory: string, because: 'changed' | 'wrong') => [said(id, writer, stated, ticket, `Not that, by ${id}.`, { replaces: { memory, because } })] as const;
    type Told = Readonly<Record<string, string>>;
    const cases: ReadonlyArray<readonly [name: string, facts: ReadonlyArray<readonly [Memory, ...Rec[]]>, history: Told, listed: Told, found: Told]> = [
        ['the day a correction holds from, by the statement whose place it takes, not by another field\'s of that day', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]), fact('m0', '2040-01-02', 2, { finding: 'a crack' }, ['2040-01-01', null], { writer: PIER_A }),
            fact('m2', '2040-02-01', 3, { status: 'shut' }, undefined, { replaces: { memory: 'm1', because: 'wrong' } })],
            { m0: 'm0', m1: 'm1 m2', m2: 'm1 m2' }, { m0: 'm0', m1: 'm1 m2', m2: 'm2' }, { m0: 'm0', m1: 'm1 m2', m2: 'm2' }],
        ['the day its own words say, by them alone, another of its value that starts it too', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]), fact('m2', '2040-01-02', 2, { status: 'open' }, ['2040-01-01', null])],
            { m1: 'm1', m2: 'm2' }, { m1: 'm1', m2: 'm2' }, { m1: 'm1', m2: 'm2' }],
        ['the day a covered period holds from, by the change within it', [fact('d1', '2040-01-05', 1, { status: 'shut' }, undefined, { said: false, covers: ['2040-01-01', '2041-01-01'] }), fact('m0', '2040-01-01', 2, { status: 'open' }, ['2040-01-01', null]),
            fact('m2', '2040-03-01', 3, { status: 'shut' }, ['2040-03-01', null], {}, { kind: 'changes' })],
            { d1: 'd1 m2', m0: 'm0 m2', m2: 'm2' }, { d1: 'd1', m0: 'm0 m2', m2: 'm2' }, { d1: 'd1', m0: 'm0 m2', m2: 'm2' }],
        ['the value of a challenger found wrong, by what took its place, closed since', [...challenged, fact('m3', '2040-01-08', 3, { status: 'mended' }, undefined, { writer: PIER_B, replaces: { memory: 'm2', because: 'wrong' } }, state),
            fact('m4', '2040-01-12', 4, { status: 'sold' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' })],
            { m1: 'm1 m2 m3 m4', m2: 'm1 m2 m3', m3: 'm2 m3 m4', m4: 'm1 m4' }, { m1: 'm1 m2 m3 m4', m2: 'm1 m2 m3 m4', m3: 'm1 m3 m4', m4: 'm1 m4' },
            { m1: 'm1 m2 m3 m4', m2: 'm1 m2 m3 m4', m3: 'm1 m3 m4', m4: 'm1 m4' }],
        ['the same corrected twice, by the correction that holds, not by the one that closed it', [...challenged, fact('m3', '2040-01-08', 3, { status: 'mended' }, undefined, { writer: PIER_B }, { ...state, kind: 'corrects', wrong: { status: 'shut' } }),
            fact('m4', '2040-01-10', 4, { status: 'sold' }, undefined, { writer: PIER_B }, { ...state, kind: 'corrects', wrong: { status: 'mended' } }), fact('m5', '2040-01-12', 5, { status: 'let' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' })],
            { m1: 'm1 m2 m4 m5', m2: 'm1 m2 m3', m3: 'm3 m4', m4: 'm2 m4 m5', m5: 'm1 m5' }, { m1: 'm1 m2 m4 m5', m2: 'm1 m2 m3 m5', m3: 'm1 m3 m4 m5', m4: 'm1 m4 m5', m5: 'm1 m5' },
            { m1: 'm1 m2 m4 m5', m2: 'm1 m2 m3 m4 m5', m3: 'm1 m3 m4 m5', m4: 'm1 m4 m5', m5: 'm1 m5' }],
        ['the value of a challenger that stands, by itself, not by another\'s of the same closed since', [...challenged, fact('m3', '2040-01-08', 3, { status: 'shut' }, undefined, {}, state), fact('m4', '2040-01-12', 4, { status: 'sold' }, undefined, {}, { ...state, kind: 'changes' })],
            { m1: 'm1 m2 m4', m2: 'm1 m2 m4', m3: 'm3 m4', m4: 'm1 m2 m4' }, { m1: 'm1 m2 m4', m2: 'm1 m2 m4', m3: 'm3 m4', m4: 'm1 m2 m4' }, { m1: 'm1 m2 m4', m2: 'm1 m2 m4', m3: 'm1 m2 m3 m4', m4: 'm1 m2 m4' }],
        ['a value of a record that holds another, and one of the words that displace a row', [fact('m1', '2040-01-01', 1, { status: 'open', finding: 'a crack' }), fact('m2', '2040-01-05', 2, { status: 'shut' }, undefined, {}, { kind: 'changes' }),
            fact('m3', '2040-01-01', 3, { status: 'wet' }, undefined, {}, state), fact('m4', '2040-01-05', 4, { status: 'dry', finding: 'a leak' }, undefined, {}, { ...state, kind: 'changes' }), fact('m5', '2040-01-08', 5, { finding: 'no fault' }, undefined, {}, { ...state, kind: 'changes' })],
            { m1: 'm1', m2: 'm2' }, { m1: 'm1 m2', m2: 'm2', m3: 'm3 m4', m4: 'm4 m5', m5: 'm5' }, { m1: 'm1 m2', m2: 'm2', m3: 'm3 m4 m5', m4: 'm4 m5', m5: 'm5' }],
        // A row of a search says nothing of an occurrence's end, which closes no report of it by name.
        ['an occurrence over, by the word that ended it, not by one known by its receipt alone', [reported('m1', H, '2040-01-05', 1), off('m2', H, '2040-01-15', 2), off('m3', H, '2040-01-20', 3, { said: false, statedAttested: false })],
            { m1: 'm1 m2', m2: 'm2', m3: 'm3' }, { m1: 'm1 m2', m2: 'm2', m3: 'm3' }, { m1: 'm1', m2: 'm2', m3: 'm3' }],
        ['an occurrence over, not by a memory that took the place of another report of it', [reported('m1', H, '2040-01-05', 1), reported('m2', H, '2040-01-06', 2), instead('m3', H, '2040-01-10', 3, 'm2', 'changed'), off('m4', H, '2040-01-15', 4)],
            { m1: 'm1 m4', m2: 'm2 m3', m4: 'm4' }, { m1: 'm1 m4', m2: 'm2 m3', m4: 'm4' }, { m1: 'm1', m2: 'm2 m3', m3: 'm3', m4: 'm4' }],
        ['an occurrence challenged, by another\'s word that it is off, not by a memory with no mandate in the place of one report of two', [reported('m1', PIER_A, '2040-01-05', 1), reported('m2', PIER_B, '2040-01-06', 2), instead('m3', H, '2040-01-10', 3, 'm2', 'changed'),
            off('m4', H, '2040-01-15', 4)], { m1: 'm1 m4', m2: 'm2 m4', m4: 'm4' }, { m1: 'm1 m4', m2: 'm2 m4', m4: 'm4' }, { m1: 'm1', m2: 'm2', m3: 'm3', m4: 'm4' }],
        ['an occurrence each report of which was replaced, by the memory with no mandate, not by the one that closed its own', [reported('m1', PIER_A, '2040-01-05', 1), reported('m2', PIER_B, '2040-01-06', 2), instead('m3', PIER_B, '2040-01-10', 3, 'm2', 'changed'),
            instead('m4', H, '2040-01-15', 4, 'm1', 'changed')], { m1: 'm1 m4', m2: 'm2 m3' }, { m1: 'm1 m4', m2: 'm2 m3' }, { m1: 'm1', m2: 'm2 m3', m3: 'm3', m4: 'm4' }],
        ['nothing of an occurrence one report of which was found wrong', [reported('m1', PIER_A, '2040-01-05', 1), reported('m2', PIER_B, '2040-01-06', 2), instead('m3', PIER_B, '2040-01-15', 3, 'm2', 'wrong')],
            { m1: 'm1', m2: 'm2 m3' }, { m1: 'm1', m2: 'm2 m3' }, { m1: 'm1', m2: 'm2 m3', m3: 'm3' }],
    ];
    for (const [n, [name, facts, history, listed, found]] of cases.entries()) {
        const c: HoldsCase = { name: `what marks a statement: ${name}`, reader: 'r', day: '2040-07-01', expect: {}, memories: facts.map(([memory]) => memory), records: facts.flatMap(([, ...records]) => records) };
        const { project, docs, recordOf } = await worldOf(c, 260 + n);
        const [read, memoryOf] = [readOf(c, project), memoriesOf(docs)];
        const memory = (id: string) => c.records.find((r) => r.id === recordOf.get(id))!.memory;
        const of = (told: ReadonlyArray<readonly SaidIn[]>) => [...new Set(told.flat().map(([document]) => memoryOf.get(document)!))].sort().join(' ');
        const beside = { embeddingModel: EMBEDDING_SPACE_STAMP, vector: NEAR, day: c.day };
        const { statements } = await readUnitHistory(s.db, { ...read, saidIn: true, day: c.day, record: [SPACE, [...recordOf.keys()][0]!], rows: RECORDS_PAGE });
        assert.deepEqual(Object.fromEntries(statements.map((row) => [memory(row.memoryId), of([[row.saidIn], row.marksIn ?? []])])), history, `${name}: its history, ${JSON.stringify(statements.map((row) => row.standing))}`);
        const nearest = await searchRecords(s.db, { ...read, ...beside, moved: true });
        const { rows: ofIdentity } = await readCountedRecords(s.db, { ...read, mentions: PIER, standingsAt: c.day, moved: true });
        for (const [what, rows] of [['the records nearest', nearest], ['an identity\'s', ofIdentity]] as const) {
            assert.deepEqual(Object.fromEntries(rows.map((row) => [memory(row.memoryId), of([placesIn(recordFragments(row, { ownerKind: row.ownerKind, ownerId: row.ownerId, speaker: null }))])])), listed, `${name}: ${what}, ${JSON.stringify(rows.map((row) => row.standing))}`);
        }
        const rows = await searchPassages(s.db, { ...read, ...beside, question: c.memories.map((m) => m.text).join(' '), forModel: true });
        assert.deepEqual(Object.fromEntries(rows.map((row) => [memoryOf.get(row.documentId), of([placesIn(foundFragments([row]))])])), found, `${name}: a search's rows`);
        // Each value a line of a row gives, in the write of its record, by which the erasure of a person that record names finds it.
        const written = new Map([...recordOf.keys()].map((id) => [id.slice(-16), memory(id)]));
        for (const { documentId, moved } of rows) for (const line of moved) {
            const [document, , write] = line.saidIn!;
            assert.deepEqual([written.get(write!), memoryOf.get(document) === memoryOf.get(documentId)], [memoryOf.get(document), !line.displacing], `${name}: the record of the value ${line.value}, on the row of ${memoryOf.get(documentId)}`);
        }
        if (name.startsWith('a value of a record')) assert.deepEqual(rows.flatMap((row) => row.moved.map((line) => [memoryOf.get(row.documentId), line.displacing, line.value])).sort(), [['m1', false, 'open'], ['m3', true, 'a leak'], ['m4', false, 'a leak']], 'the control: the lines');
    }
});
