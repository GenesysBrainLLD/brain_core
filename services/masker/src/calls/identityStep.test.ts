// identity.step (calls/identityStep.ts) on invented material sealed by the masker's own test custody: the work the call does ahead of the
// step -- each write's registry and each name's canonical opened, the passages of the documents present read, the pages rebuilt -- paces
// itself as the step does, so that a project's material is never opened and rebuilt in one stretch of the masker's event loop.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { sealFamilyDictionary, sealRegistryValue, shapeOf } from '../codec/gbc1.ts';
import { PACE_MENTIONS } from '../identity/pace.ts';
import { rebuiltPages, type StepPassage, type WriteRegistry } from '../identity/pages.ts';
import { YIELD_MS } from '../identity/pace.ts';
import { JudgeUnavailable } from '../judge/port.ts';
import { judgeDouble } from '../judge/testing/judgeDouble.ts';
import { identityStepCall, type IdentityStepCall } from './identityStep.ts';
import { MaskerRefused } from './refusal.ts';
import { SPACE, WORKSPACE, random, sealedWorld } from './testing/world.ts';

test('the call paces its work ahead of the step: a yield at each registry and canonical it opens, every PACE_MENTIONS passages it reads, and its rebuild\'s', async () => {
    // @lesson -- a call that opens a project's material and rebuilds its pages unpaced holds the masker's event loop for all of it in one
    // stretch: 23 to 42 ms on 20,000 mentions, 43 to 71 on 40,000. Here every pace yields: the clock passes YIELD_MS at each reading.
    const world = await sealedWorld();
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const epoch = world.epoch.counter;
    const ids = ['a1', 'b2'].map((h) => h.repeat(8));
    const forms = ['Ann Wren', 'Bo Quill'];
    const passage = `[PERSON_${ids[0]}] met [PERSON_${ids[1]}] at the hall.`;
    const registries = new Map<string, WriteRegistry>();
    const writes = Array.from({ length: 3 }, (_, w) => {
        const namespace = (w + 1).toString(16).padStart(16, '0');
        const family = (w + 1).toString(16).padStart(32, '0');
        const registry: WriteRegistry = {
            forms: ids.map((id, k) => ({ id, form: forms[k]! })),
            occurrences: Array.from({ length: 400 }, (_, k) => ({ id: ids[k % 2]!, place: 0, linked: false, detected: 'PERSON' })),
        };
        registries.set(namespace, registry);
        // The write's page, its 200 passages: each tag stands there where an occurrence does.
        const shape = shapeOf([Array<string>(200).fill(passage).join(' ')], namespace, true);
        const pieces = sealFamilyDictionary(key, epoch, { workspace: WORKSPACE, space: SPACE, family, namespace }, { tier3: [], ...registry }, shape, random);
        return { namespace, space: SPACE, family, epoch, wraps: [world.epoch], dictionary: pieces.map((p) => encodeBase64url(p)) };
    });
    const documents = writes.map((_, w) => ({ id: `doc_${String(w).padStart(32, '0')}`, version: 1 }));
    // Each write's page of 200 passages, at the version present and at one that is not: every passage read, those present rebuilt.
    const passages = writes.flatMap((write, w) => [1, 2].flatMap((version) => Array.from({ length: 200 }, (_, k) => ({
        document: documents[w]!.id, version, page: 1, ordinal: k + 1, namespace: write.namespace, text: passage,
    }))));
    const identities = ids.map((id, k) => ({
        id, type: 'PERSON', space: SPACE, wraps: [world.epoch],
        value: encodeBase64url(sealRegistryValue(key, epoch, { workspace: WORKSPACE, space: SPACE, entity: id }, forms[k]!.toLowerCase(), random)),
    }));
    const call: IdentityStepCall = {
        workspace: WORKSPACE, roots: [world.root], budgetMs: 1e9, generation: 1, documents, writes, passages, identities, types: [], inputs: [], keys: [], judgments: [], proposals: [],
        staged: null,
    };
    let yields = 0;
    let ahead = -1;
    let t = 0;
    const judge = { ...judgeDouble(), identity: async () => { ahead = yields; throw new JudgeUnavailable(); } };
    const deps = { custody: world.custody, random, clock: () => (t += YIELD_MS), judge, yieldToQuestions: async () => { yields += 1; } };
    await assert.rejects(identityStepCall(call, deps, new AbortController().signal), (error) => error instanceof MaskerRefused && error.code === 'judge_unavailable');
    let rebuild = 0;
    const present = passages.filter((p) => p.version === 1)
        .map((p): StepPassage => ({ document: p.document, version: p.version, page: p.page, ordinal: p.ordinal, write: p.namespace, text: p.text }));
    await rebuiltPages(present, registries, async () => { rebuild += 1; });
    assert.ok(rebuild > present.length, `the rebuild paces ${rebuild} times alone, at each of its ${present.length} passages and more`);
    assert.equal(ahead, writes.length + identities.length + Math.floor(passages.length / PACE_MENTIONS) + rebuild);
});
