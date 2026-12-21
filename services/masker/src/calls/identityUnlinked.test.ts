// identity.unlinked (calls/identityUnlinked.ts), on invented states sealed as a step seals them: of a person's erasure, each identity a
// score pairs with one of her class's and that is none of hers, by id; with two states, those both name; a state that does not open,
// refused; no state's identity that no score pairs with hers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Custody } from '../custody/custody.ts';
import { sealArchive } from '../identity/archives.ts';
import { STATE_KEY, type StepState } from '../identity/step.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { MaskerRefused } from './refusal.ts';
import { identityUnlinkedCall } from './identityUnlinked.ts';

const [HER, SHE, BO, CY, DI] = ['a1', 'a2', 'b2', 'c3', 'd4'].map((h) => h.repeat(8)) as [string, string, string, string, string];
const random = (n: number) => new Uint8Array(n).fill(4);
const custody = { openRoot: () => ({ ...TEST_KEYS, tag: TEST_KEYS.tag.slice(), lookup: TEST_KEYS.lookup.slice(), idem: TEST_KEYS.idem.slice(), erase: TEST_KEYS.erase.slice(),
    vocab: TEST_KEYS.vocab.slice(), judge: TEST_KEYS.judge.slice(), archive: TEST_KEYS.archive.slice() }), wrapKid: () => 'k', holdsWrapKey: () => true } as unknown as Custody;
const ROOTS = [{ purpose: 1 as const, space: null, counter: 0, kid: 'k', blob: new Uint8Array(60) }];
const state = (scores: Array<[string, string, number]>): string => sealArchive(TEST_KEYS, random, 'prj_t', 'state', STATE_KEY(TEST_KEYS), {
    threshold: 0.5, types: [HER, SHE, BO, CY, DI].map((id) => [id, 'PERSON'] as const), scores, apart: [], shapes: [],
} satisfies StepState);
const call = (states: string[], identities = [HER, SHE]) => identityUnlinkedCall({ workspace: 'prj_t', roots: ROOTS, identities, states }, { custody });

// @lesson -- red with an identity of her class proposed, or one a score pairs with no identity of hers (identityUnlinked.ts, the scores' walk).
test('@lesson the identities a score pairs with one of hers and that are none of hers, each once, by id, whatever the score', () => {
    const one = state([[HER, SHE, 0.9], [BO, HER, 0.2], [SHE, CY, 0.7], [BO, SHE, 0.1], [CY, DI, 0.9]]);
    assert.deepEqual(call([one]), { unlinked: [BO, CY] });
    assert.deepEqual(call([state([])]), { unlinked: [] });
});

// @lesson -- red with the states' identities joined, not met (identityUnlinked.ts, every state): an identity the earlier state alone read.
test('@lesson of two states, the identities both read beside her class: what the generation shown and the current one hold', () => {
    assert.deepEqual(call([state([[BO, HER, 0.2], [CY, HER, 0.3]]), state([[CY, SHE, 0.4], [DI, HER, 0.1]])]), { unlinked: [CY] });
});

test('a state that does not open is refused, material_unauthentic: sealed under another workspace', () => {
    const other = sealArchive(TEST_KEYS, random, 'prj_u', 'state', STATE_KEY(TEST_KEYS), { threshold: 0.5, types: [], scores: [] });
    assert.throws(() => call([other]), (error: unknown) => error instanceof MaskerRefused && error.code === 'material_unauthentic');
});
