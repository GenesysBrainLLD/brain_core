// identity.archives (calls/identityArchives.ts), on invented rows sealed as the step seals them: of a person's erasure, the judgments
// whose pair names her or whose windows came from a passage it rewrote or a write it sealed again, the proposals of such a page or of a
// pair of hers, the key index's rows of her ids; every row that does not open; and no other row.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Custody } from '../custody/custody.ts';
import { sealArchive } from '../identity/archives.ts';
import type { IndexRow, JudgmentRow, ProposalRow } from '../identity/step.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { identityArchivesCall } from './identityArchives.ts';

const [HER, BO, CY] = ['a1', 'b2', 'c3'].map((h) => h.repeat(8)) as [string, string, string];
const W = 'd4'.repeat(8);
const DOC = `doc_${'1'.repeat(32)}`;
const random = (n: number) => new Uint8Array(n).fill(4);
const custody = { openRoot: () => ({ ...TEST_KEYS, tag: TEST_KEYS.tag.slice(), lookup: TEST_KEYS.lookup.slice(), idem: TEST_KEYS.idem.slice(), erase: TEST_KEYS.erase.slice(),
    vocab: TEST_KEYS.vocab.slice(), judge: TEST_KEYS.judge.slice(), archive: TEST_KEYS.archive.slice() }), wrapKid: () => 'k', holdsWrapKey: () => true } as unknown as Custody;
const ROOTS = [{ purpose: 1 as const, space: null, counter: 0, kid: 'k', blob: new Uint8Array(60) }];
const key = (n: number) => n.toString(16).padStart(64, '0');
const source = (ordinals: number[], write = W) => ({ document: DOC, version: 1, write, ordinals });
const judgment = (n: number, a: string, b: string, sources = [source([9])]) => ({
    key: key(n), sealed: sealArchive(TEST_KEYS, random, 'prj_t', 'judgment', key(n), { a, b, score: 0.9, runtime: 'f'.repeat(64), sources } satisfies JudgmentRow),
});
const proposal = (n: number, pairs: Array<[string, string]>, s = source([9])) => ({
    key: key(n), sealed: sealArchive(TEST_KEYS, random, 'prj_t', 'proposal', key(n), { pairs, runtime: 'f'.repeat(64), source: s } satisfies ProposalRow),
});
const node = (n: number, id: string) => ({ key: key(n), sealed: sealArchive(TEST_KEYS, random, 'prj_t', 'node', key(n), { id, keys: { words: [], letters: [] } } as unknown as IndexRow) });
const call = (over: Partial<Parameters<typeof identityArchivesCall>[0]>) => identityArchivesCall({
    workspace: 'prj_t', roots: ROOTS, identities: [HER], passages: [], writes: [], keys: [], judgments: [], proposals: [], ...over,
}, { custody });

test('her rows by her ids: a judgment whose pair names her, a proposal of a pair of hers, her node\'s row of the index; another\'s left', () => {
    const answered = call({
        judgments: [judgment(1, HER, BO), judgment(2, BO, CY)], proposals: [proposal(3, [[BO, HER]]), proposal(4, [[BO, CY]])], keys: [node(5, HER), node(6, BO)],
    });
    assert.deepEqual(answered, { judgments: [key(1)], proposals: [key(3)], keys: [key(5)] });
});

test('the rows her erasure touched by their windows: a passage it rewrote, a write it sealed again; a row that does not open, whatever it holds', () => {
    const rows = { judgments: [judgment(1, BO, CY, [source([2])]), judgment(2, BO, CY, [source([7], 'e5'.repeat(8))]), judgment(3, BO, CY)], proposals: [proposal(4, [[BO, CY]], source([2]))] };
    assert.deepEqual(call({ ...rows, passages: [{ document: DOC, ordinal: 2 }] }), { judgments: [key(1)], proposals: [key(4)], keys: [] });
    assert.deepEqual(call({ ...rows, writes: ['e5'.repeat(8)] }).judgments, [key(2)]);
    const broken = { key: key(8), sealed: judgment(9, BO, CY).sealed };
    assert.deepEqual(call({ judgments: [broken] }).judgments, [key(8)], 'sealed as another row\'s');
});
