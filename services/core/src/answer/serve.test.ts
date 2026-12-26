// The answer's path's own counts (serve.ts): how many of a request's marked names its release shows none of, by the marked name each tag
// its admission tied stands for, never by the tags.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentsAgain, linesAgain, namesUnused, readAgain, recordsAgain, withFacts } from './serve.ts';
import { ShownRows, restedOnOf, stillReads } from './reads.ts';
import { showFound } from './tools.ts';
import { stillRead } from '../http/clearRendering.ts';

const [KEY, GATE, SHED, MILL] = ['a', 'b', 'c', 'd'].map((d) => d.repeat(32));

// @lesson -- red with a release's names counted by its tags, by one name a tag, or by the tags its admission tied whatever its statement
// wrote (serve.ts, namesUnused): a name of two tags counted twice, a second writing of one name counted unused, or a name not shown counted shown.
test('@lesson the names a release shows none of, by the marked names each tag ties to: a name of two tags shown where either is, two writings of one name both shown by their one tag; none shown where the statement writes no line', () => {
    const admitted = { tags: ['[PERSON_aaaaaaaaaaaaaaaa]', '[ORGANIZATION_aaaaaaaaaaaaaaaa]', '[PERSON_bbbbbbbbbbbbbbbb]'], marks: [[0], [0], [1, 2]] };
    assert.deepEqual([
        namesUnused(4, admitted, admitted.tags), namesUnused(4, admitted, ['[ORGANIZATION_aaaaaaaaaaaaaaaa]']), namesUnused(4, admitted, ['[PERSON_bbbbbbbbbbbbbbbb]']),
        namesUnused(4, admitted, []), namesUnused(4, admitted, null),
    ], [1, 3, 2, 4, 4]);
});

// @lesson -- red with a turn's facts taken from its last completion alone, a fact two keep in the same words kept twice, one not kept then
// kept told both, two refusals of one reason told as one, or a later one's places read as the earlier's (serve.ts, withFacts, by the facts'
// marks): a fact or a forget lost, a memory written twice, a fact said not kept beside its memory, a refusal unsaid, or two at one place.
test('@lesson the facts of a turn\'s completions by their words\' marks: each one\'s kept beside the earlier\'s, a fact of the same words once whatever its masking, a fact not kept and then kept no longer told not kept, each refusal of its own words told, each memory forgotten once, a later one\'s places after every earlier place', () => {
    type Fact = NonNullable<Parameters<typeof withFacts>[0]>['remembered'][number];
    const fact = (place: number, masked: string) => ({ place, masked, memoryId: `m${place}${masked.length}` }) as unknown as Fact;
    const seen = { kept: new Map<string, number>(), refused: new Map<string, number>() };
    const first = withFacts(undefined, { remembered: [fact(1, 'The rent is [AMOUNT_aaaaaaaaaaaaaaaa_1].')], notKept: [{ place: 2, why: 'not_said' as const, text: 'The gate is red.' }], forget: ['a'] },
        seen, [KEY, GATE]);
    assert.deepEqual([first.remembered.map((f) => f.place), first.notKept.map((f) => f.place), first.forget], [[1], [2], ['a']], 'the first as it is');
    const both = withFacts(first, {
        remembered: [fact(1, 'The rent is [AMOUNT_bbbbbbbbbbbbbbbb_1].'), fact(2, 'The gate is red.')], notKept: [{ place: 3, why: 'form' as const }, { place: 4, why: 'form' as const }],
        forget: ['a', 'b'],
    }, seen, [KEY, GATE, SHED, MILL]);
    assert.deepEqual([both.remembered.map((f) => [f.place, f.masked]), both.notKept.map((f) => [f.place, f.why]), both.forget],
        [[[1, 'The rent is [AMOUNT_aaaaaaaaaaaaaaaa_1].'], [4, 'The gate is red.']], [[5, 'form'], [6, 'form']], ['a', 'b']]);
    const again = withFacts(both, { remembered: [fact(1, 'The gate is red.')], notKept: [{ place: 2, why: 'form' as const }], forget: [] }, seen, [GATE, MILL]);
    assert.deepEqual([again.remembered.length, again.notKept.length], [2, 2], 'a kept fact, and a refusal, told again by another completion: once');
    const unmarked = withFacts(again, { remembered: [fact(1, 'The gate is red.'), fact(2, 'The mill is shut.')], notKept: [], forget: [] }, { kept: new Map([['kept The gate is red.', 4]]), refused: new Map() });
    assert.deepEqual(unmarked.remembered.map((f) => f.masked).slice(2), ['The mill is shut.'], 'no marks: by its masked text');
});

// @lesson -- red with a fact a later completion writes again dropped whole (serve.ts, withFacts): the memory it names as replaced lost where
// the writing kept first named none; red with the later writing's taking the place of one the kept writing named.
test('@lesson a fact written again in the same words naming the memory it replaces names it on the fact kept once; a kept fact that named one keeps its own', () => {
    type Fact = NonNullable<Parameters<typeof withFacts>[0]>['remembered'][number];
    const fact = (place: number, masked: string, replaces: unknown) => ({ place, masked, memoryId: `m${place}${masked.length}`, replaces }) as unknown as Fact;
    const [named, other] = [{ document: `doc_${'1'.repeat(32)}`, because: 'changed' }, { document: `doc_${'2'.repeat(32)}`, because: 'wrong' }];
    const seen = { kept: new Map<string, number>(), refused: new Map<string, number>() };
    const first = withFacts(undefined, { remembered: [fact(1, 'The gate is red.', null), fact(2, 'The mill is shut.', named)], notKept: [], forget: [] }, seen, [GATE, MILL]);
    const again = withFacts(first, { remembered: [fact(1, 'The gate is red.', named), fact(2, 'The mill is shut.', other)], notKept: [], forget: [] }, seen, [GATE, MILL]);
    assert.deepEqual(again.remembered.map((f) => [f.place, f.masked, f.replaces]), [[1, 'The gate is red.', named], [2, 'The mill is shut.', named]]);
    assert.deepEqual(first.remembered.map((f) => f.replaces), [null, named], 'the facts before it as they were');
});

// @lesson -- red with a row an answer rests on standing where what its showing rested on is no longer read (reads.ts, stillReads: the
// support's passages, the documents of what stood beside it at their versions), or those documents left out of the second read (serve.ts,
// documentsAgain).
test('@lesson a row an answer rests on stands where the second read still reads it and all its showing rested on: what displaced it, the copies folded into it, and the documents of what stood beside it, each at the version read', () => {
    const [ROW, MOVED, COPY, RIVAL] = ['e', 'f', 'a', 'b'].map((d) => `doc_${d.repeat(32)}`);
    const shown = new ShownRows();
    const row = { kind: 'passage', documentId: ROW, ordinal: 1 } as const;
    shown.add(row, [{ kind: 'passage', documentId: MOVED, ordinal: 2 }, { kind: 'passage', documentId: COPY, ordinal: 1 }], [[RIVAL, 3]]);
    const read = (passages: readonly string[], documents: ReadonlyArray<readonly [string, number]>) => ({ passages: new Map(passages.map((p) => [p, {}])),
        documents: new Map(documents), lines: new Map(), records: new Map() }) as unknown as Parameters<typeof stillReads>[0];
    const resting = { documentId: ROW, ordinal: 1 };
    const all = [`${ROW} 1`, `${MOVED} 2`, `${COPY} 1`];
    assert.deepEqual([
        stillReads(read(all, [[RIVAL, 3]]), shown)(resting), stillReads(read([`${ROW} 1`, `${COPY} 1`], [[RIVAL, 3]]), shown)(resting),
        stillReads(read([`${ROW} 1`, `${MOVED} 2`], [[RIVAL, 3]]), shown)(resting), stillReads(read(all, []), shown)(resting),
        stillReads(read(all, [[RIVAL, 4]]), shown)(resting), stillReads(read(all, []), new ShownRows())(resting),
    ], [true, false, false, false, false, true], 'all read; what displaced it gone; a copy gone; the rival gone; the rival at another version; a row shown alone');
    assert.deepEqual(documentsAgain([], [resting, { spaceId: 'space', recordId: 'r' } as never], shown), [[RIVAL, 3]], 'the second read names them');
});

// @lesson -- red with what stood beside a row handed on where the second read no longer reads its document at the version shown
// (clearRendering.ts, stillRead's beside).
test('@lesson an answer\'s rows keep beside them only what the second read still reads at the version shown: another\'s value gone, or of another version, is handed on not at all', () => {
    const [ROW, RIVAL, OTHER] = ['e', 'b', 'c'].map((d) => `doc_${d.repeat(32)}`);
    const beside = (by: string, version: number) => ({ why: 'undecided', field: 'value', value: 'east', by, record: null, day: '2040-03-05', version });
    const row = { documentId: ROW, ordinal: 1, alsoSaid: [], displaced: null, beside: [beside(RIVAL, 2), beside(OTHER, 1)], moved: [] } as unknown as Parameters<typeof stillRead>[0][number];
    const kept = stillRead([row], { passages: new Map([[`${ROW} 1`, {}]]), documents: new Map([[RIVAL, 2], [OTHER, 7]]) } as never);
    assert.deepEqual(kept.map((r) => r.beside.map((b) => b.by)), [[RIVAL]]);
});

// @lesson -- red with a row whose chain is cut handed on, or an answer resting on it standing (clearRendering.ts, stillRead's every link;
// answer/tools.ts, supportOfFound's links): the row shown displaced by a link whose closing rested on a link gone, or by an earlier one.
test('@lesson an answer\'s displaced row is handed on, and an answer rests on it, only while the second read reads every link of its chain: its last link gone, or the one before it, neither; the control, read whole, both, its rival beside it', () => {
    const [ROW, FIRST, BY, RIVAL] = ['e', 'a', 'f', 'b'].map((d) => `doc_${d.repeat(32)}`);
    const beside = { why: 'undecided', field: 'value', value: 'room 9', by: RIVAL, clusterId: 'space', record: 'r9', day: '2040-03-06', version: 1 };
    const [first, last] = [{ by: FIRST, nowOrdinal: 1, version: 1, record: null }, { by: BY, nowOrdinal: 2, version: 1, record: null }];
    const row = { documentId: ROW, ordinal: 1, version: 1, alsoSaid: [], displaced: { ...last, links: [first, last] }, beside: [beside], moved: [] } as unknown as Parameters<typeof stillRead>[0][number];
    const read = (passages: readonly string[]) => ({ passages: new Map(passages.map((p) => [p, {}])), lines: new Map(), records: new Map(),
        documents: new Map([[RIVAL, 1]]), supports: new Set(['space r9']) }) as never;
    const found = new ShownRows();
    showFound([row], found);
    const seen = (passages: readonly string[]) => [stillRead([row], read(passages)).map((r) => [r.displaced?.by ?? null, r.beside.map((b) => b.by)]),
        stillReads(read(passages), found)({ documentId: ROW, ordinal: 1 })];
    assert.deepEqual(seen([`${ROW} 1`, `${FIRST} 1`, `${BY} 2`]), [[[BY, [RIVAL]]], true], 'the control: read whole, its rival beside it');
    assert.deepEqual(seen([`${ROW} 1`, `${FIRST} 1`]), [[], false], 'its last link gone');
    assert.deepEqual(seen([`${ROW} 1`, `${BY} 2`]), [[], false], 'the link before the last gone: the last proves nothing the row could be shown by');
});

// @lesson -- red with a record an answer rests on standing on its own address alone (reads.ts, stillReads' support of a record, restedOnOf;
// serve.ts, recordsAgain, documentsAgain and readAgain of every row it rests on): an answer kept resting on a record whose rival or closer went.
test('@lesson a record an answer rests on stands where the second read still reads it with every record and document its showing rested on, each named to that read; what a thread keeps of it, the same', () => {
    const [RIVAL, CLOSER] = ['b', 'c'].map((d) => `doc_${d.repeat(32)}`);
    const [S, OWN, OTHER] = ['space', 'r'.repeat(32), 's'.repeat(32)];
    const shown = new ShownRows();
    const row = { kind: 'record', clusterId: S, memoryId: OWN } as const;
    shown.add(row, [{ kind: 'record', clusterId: S, memoryId: OTHER }], [[RIVAL, null], [CLOSER, null]]);
    const read = (supports: readonly string[], documents: readonly string[]) => ({ passages: new Map(), lines: new Map(), records: new Map([[`${S} ${OWN}`, {}]]),
        documents: new Map(documents.map((d) => [d, 1])), supports: new Set(supports) }) as unknown as Parameters<typeof stillReads>[0];
    const resting = { spaceId: S, recordId: OWN };
    assert.deepEqual([
        stillReads(read([`${S} ${OTHER}`], [RIVAL, CLOSER]), shown)(resting), stillReads(read([], [RIVAL, CLOSER]), shown)(resting),
        stillReads(read([`${S} ${OTHER}`], [CLOSER]), shown)(resting), stillReads(read([], []), new ShownRows())(resting),
    ], [true, false, false, true], 'all read; the record beside it gone; a document it named gone; a record shown alone');
    assert.deepEqual([recordsAgain([], [resting], shown), documentsAgain([], [resting], shown), readAgain([], [resting], shown)], [[[S, OTHER]], [[RIVAL, null], [CLOSER, null]], []],
        'the second read names them');
    const kept = ShownRows.of(restedOnOf([resting, { step: 1 }], shown));
    assert.deepEqual([stillReads(read([], [RIVAL, CLOSER]), kept)(resting), stillReads(read([`${S} ${OTHER}`], [RIVAL, CLOSER]), kept)(resting)], [false, true],
        'as a thread keeps it, the same');
});

// @lesson -- red with a found row's showing resting on passages alone (tools.ts, supportOfFound's records): an answer kept resting on a row
// whose displacing link's record, or a record beside it, went while their documents stayed.
test('@lesson a found row an answer rests on stands where the second read still reads the record that closed what displaces it and each record beside it', () => {
    const [ROW, BY, RIVAL] = ['e', 'f', 'b'].map((d) => `doc_${d.repeat(32)}`);
    const [S, CLOSING, BESIDE] = ['space', 'c'.repeat(32), 'd'.repeat(32)];
    const link = { by: BY, nowOrdinal: 1, version: 1, record: [S, CLOSING] as const };
    const row = { documentId: ROW, ordinal: 1, version: 1, alsoSaid: [], displaced: { ...link, links: [link] },
        beside: [{ why: 'undecided', by: RIVAL, version: 2, clusterId: S, record: BESIDE }], moved: [] } as unknown as Parameters<typeof showFound>[0][number];
    const shown = new ShownRows();
    showFound([row], shown);
    const read = (supports: readonly string[]) => ({ passages: new Map([[`${ROW} 1`, {}], [`${BY} 1`, {}]]), lines: new Map(), records: new Map(),
        documents: new Map([[RIVAL, 2]]), supports: new Set(supports) }) as unknown as Parameters<typeof stillReads>[0];
    const resting = { documentId: ROW, ordinal: 1 };
    assert.deepEqual([stillReads(read([`${S} ${CLOSING}`, `${S} ${BESIDE}`]), shown)(resting), stillReads(read([`${S} ${BESIDE}`]), shown)(resting),
        stillReads(read([`${S} ${CLOSING}`]), shown)(resting)], [true, false, false], 'all read; the closing record gone; the record beside it gone');
});

// @lesson -- red with what holds now in the place of what of a found row no longer does, or what says that a value of it ended, left out of what its
// showing rests on (tools.ts, supportOfFound, besideDocuments), or the first of the passages its completion reads as its source (showFound): an answer
// kept resting on a row whose line gave a value, or an end, of a record gone, or of its document at another version.
test('@lesson a found row an answer rests on stands where the second read still reads each record that states what holds now in its place, or that a value of it ended, its document at the version read; the passage that states a value is a source, and a client is still handed the row', () => {
    const [ROW, LATER, ENDING] = ['e', 'f', 'a'].map((d) => `doc_${d.repeat(32)}`);
    const [S, HOLDS, ENDS] = ['space', 'c'.repeat(32), 'b'.repeat(32)];
    const row = { documentId: ROW, ordinal: 1, version: 1, alsoSaid: [], displaced: null, beside: [],
        moved: [{ field: 'office', value: 'room 4', now: [{ value: 'room 9', by: LATER, version: 2, clusterId: S, record: HOLDS, ordinal: 3 }], rests: [] },
            { field: 'floor', value: '1', now: [], ended: '2040-03-05', rests: [{ by: ENDING, version: 1, clusterId: S, record: ENDS, ordinal: 1 }] }] } as unknown as Parameters<typeof showFound>[0][number];
    const shown = new ShownRows();
    showFound([row], shown);
    assert.deepEqual(shown.rows, [{ kind: 'passage', documentId: ROW, ordinal: 1 }, { kind: 'passage', documentId: LATER, ordinal: 3 }], 'both sources');
    const read = (supports: readonly string[], version: number) => ({ passages: new Map([[`${ROW} 1`, {}]]), lines: new Map(), records: new Map(),
        documents: new Map([[LATER, version], [ENDING, 1]]), supports: new Set(supports.map((record) => `${S} ${record}`)) }) as unknown as Parameters<typeof stillReads>[0];
    const resting = { documentId: ROW, ordinal: 1 };
    assert.deepEqual([read([HOLDS, ENDS], 2), read([ENDS], 2), read([HOLDS], 2), read([HOLDS, ENDS], 3)].map((again) => stillReads(again, shown)(resting)),
        [true, false, false, false], 'all read; the record of what holds gone; that of the end; the first\'s document at another version');
    assert.deepEqual([recordsAgain([row], [], shown), documentsAgain([row], [], shown)], [[[S, HOLDS], [S, ENDS]], [[LATER, 2], [ENDING, 1]]], 'the second read names them');
    assert.equal(stillRead([row], read([], 2) as never).length, 1, 'the row, which told its client nothing of it');
});

// @lesson -- red with what stood beside a row handed on by its document alone (clearRendering.ts, stillRead's beside records): another
// writer's value whose record went, its document still read, handed on beside the row.
test('@lesson an answer\'s rows keep beside them only the values whose record the second read still reads: one whose record went, its document read, handed on not at all', () => {
    const [ROW, RIVAL] = ['e', 'b'].map((d) => `doc_${d.repeat(32)}`);
    const beside = (record: string) => ({ why: 'undecided', field: 'value', value: 'east', by: RIVAL, clusterId: 'space', record, day: '2040-03-05', version: 2 });
    const row = { documentId: ROW, ordinal: 1, alsoSaid: [], displaced: null, beside: [beside('r1'), beside('r2')], moved: [] } as unknown as Parameters<typeof stillRead>[0][number];
    const kept = stillRead([row], { passages: new Map([[`${ROW} 1`, {}]]), documents: new Map([[RIVAL, 2]]), supports: new Set(['space r1']) } as never);
    assert.deepEqual(kept.map((r) => r.beside.map((b) => b.record)), [['r1']]);
});

// @lesson -- red with every document of the lines a computation counted read again whatever the answer says of them (serve.ts, linesAgain): an answer in clear that counts the lines of hundreds of
// thousands of documents past its statement's time; or with none read again where units or values are counted past those shown: a count of what its reader reads no more.
test('@lesson of the documents a computation read lines of, the second read reads again none for a number of lines; those of a unit\'s values shown and those a partial read names; and every one where more units or values are counted than shown', () => {
    const id = (n: number) => `doc_${String(n).padStart(32, '0')}`;
    const lines = new Map([1, 2, 3, 4].map((n) => [id(n), n]));
    const unit = (...documents: readonly number[]) => ({ unit: 'Lot 7', values: documents.map((n) => ({ documentId: id(n), table: 1, line: 2, value: String(n) })) });
    type Of = Parameters<typeof linesAgain>[0];
    const again = (of: Omit<Of, 'partialReads'> & Partial<Pick<Of, 'partialReads'>>) => linesAgain({ partialReads: [], ...of } as Of, lines).map(([documentId, version]) => [Number(documentId.slice(4)), version]);
    assert.deepEqual(again({}), [], 'a number of lines');
    assert.deepEqual(again({ unitsStatedTwice: [unit(1, 3)] as unknown as Of['unitsStatedTwice'] }), [[1, 1], [3, 3]], 'a unit\'s values');
    assert.deepEqual(again({ partialReads: [{ step: 1, tool: 'records', why: 'cut', call: { type: 'table_line', where: { doc: id(2) } } }, { step: 2, tool: 'read', why: 'cut', call: { doc: id(9) } }] as unknown as Of['partialReads'] }),
        [[2, 2], [9, null]], 'the documents partial reads name, one of no computation at the version found');
    assert.deepEqual(again({ unitsStatedTwice: [unit(1, 3)] as unknown as Of['unitsStatedTwice'], unitsStatedTwiceTotal: 7 }).sort(), [[1, 1], [2, 2], [3, 3], [4, 4]], 'units counted past those shown');
    assert.deepEqual(again({ unitsStatedTwice: [{ ...unit(1, 3), valuesTotal: 6 }] as unknown as Of['unitsStatedTwice'] }).sort(), [[1, 1], [2, 2], [3, 3], [4, 4]], 'a unit\'s values counted past those shown');
});
