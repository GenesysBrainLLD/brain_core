// The search's admission as the masker's edge reads it off the core (packages/masker-wire/src/edge.ts, isEdgeSearchAdmitAnswer): the project's
// clear vocabulary within its bounds, those that the internal route's reader holds a question's to (services/masker/src/server/readers.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_MOST_KEYS, vocabularyKeysRoom } from '../../gbtag/src/index.ts';
import { UNSET_PROFILE, isEdgeSearchAdmitAnswer } from './index.ts';

const entries = (most: number) => Array.from({ length: most }, (_, n) => `${1 + (n % 3)}${n.toString(36).padStart(20, 'A')}`);
const ids = (most: number) => Array.from({ length: most }, (_, n) => n.toString(16).padStart(16, '0'));
const admission = (vocabulary: Readonly<Record<string, unknown>>) => ({
    subject: 'TEST-subject', limits: null, host: null, ticket: 'TEST-ticket', ticketExpiresAt: 2_000_000_000, currentEpoch: 0, knownIdentities: [], vetoes: { pairs: [], past: false },
    registryGeneration: 0, profile: UNSET_PROFILE, policy: { forbidden: [], released: [], key: null, app: null, host: null }, vocabulary,
    roots: [{ purpose: 1, space: null, counter: 1, kid: 'TEST-kid', blob: 'AAAA' }],
});

// @lesson -- red with the edge holding the keys' entries to a room other than the core hands them in (edge.ts, isEdgeSearchAdmitAnswer): every search of a
// project whose phrases leave some of theirs would fail as the channel's.
test('@lesson an admission\'s vocabulary is read within the bounds that the core cuts it at: the phrases\' and the ids\' counts, and for the keys\' their own room and what the phrases leave of theirs; one past any, or one twice, refused', () => {
    const [phrases, few, some] = [entries(VOCABULARY_MOST_ENTRIES), entries(7), ids(VOCABULARY_MOST_IDS)];
    for (const [vocabulary, read] of [
        [{ entries: [], keys: [], ids: [] }, true],
        [{ entries: phrases, keys: entries(VOCABULARY_MOST_KEYS), ids: some }, true], [{ entries: phrases, keys: entries(VOCABULARY_MOST_KEYS + 1), ids: some }, false],
        [{ entries: few, keys: entries(vocabularyKeysRoom(7)), ids: [] }, true], [{ entries: few, keys: entries(vocabularyKeysRoom(7) + 1), ids: [] }, false],
        [{ entries: entries(VOCABULARY_MOST_ENTRIES + 1), keys: [], ids: [] }, false], [{ entries: [], keys: [], ids: ids(VOCABULARY_MOST_IDS + 1) }, false],
        [{ entries: [], keys: [few[0], few[0]], ids: [] }, false], [{ entries: [], ids: [] }, false],
    ] as const) assert.equal(isEdgeSearchAdmitAnswer(admission(vocabulary)), read, Object.entries(vocabulary).map(([list, of]) => `${of.length} ${list}`).join(', '));
});
