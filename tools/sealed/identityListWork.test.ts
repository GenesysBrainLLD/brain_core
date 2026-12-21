// The masker's work on a list asked with pairs, through the sealed world: the call the route makes, read again on two states of the same
// public data -- the same pairs of the same three persons, their scores of the same digits, sealed to one length --, the judge unsure of
// none of the pairs in one and of all of them in the other. The masker deciphers as many times and as many bytes on both: it opens every
// first writing the call names whatever pair it holds (services/masker/src/calls/identityList.ts, namedPairs). It watches
// createDecipheriv through node:module's syncBuiltinESMExports, which reaches the masker's imports of it, a module no module of the masker
// may reach (gate 2): so the suite lives under tools/. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { generateReplyKey } from '../../packages/client/src/index.ts';
import type { IdentityListRequest } from '../../packages/masker-wire/src/index.ts';
import { createIdentityListRoute } from '../../services/core/src/http/identityListRoute.ts';
import { createRequestProofVerifier, REQUEST_PROOF_HEADER } from '../../services/core/src/http/requestProof.ts';
import { createRequestListener, startHttpServer } from '../../services/core/src/http/server.ts';
import { builtSurface } from '../../services/core/src/http/testing/refusals.ts';
import { CONFIGURED_ORIGINS } from '../../services/core/src/http/testing/harness.ts';
import { identityList } from '../../services/masker/src/calls/identityList.ts';
import { systemRandom } from '../../services/masker/src/codec/gbc1.ts';
import { openArchive, sealArchive } from '../../services/masker/src/identity/archives.ts';
import { STATE_KEY, type StepState } from '../../services/masker/src/identity/step.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { readIdentityList } from '../../services/masker/src/server/readers.ts';
import { unsureAt } from '../../packages/identity-classes/src/classes.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

/** node:crypto as its CommonJS face, whose members syncBuiltinESMExports copies into every module's named imports. */
const crypto = createRequire(import.meta.url)('node:crypto') as typeof import('node:crypto');

const NAMES = ['Ingvild Marhaug', 'Ottilie Brennvik', 'Sander Holmqvist'].map((surface) => ({ surface, category: 'person' as const }));
const PAGES = ['Ingvild Marhaug chaired the board.', 'Ottilie Brennvik signed the minutes.', 'Sander Holmqvist kept the minutes.'];
const ASKED = `/v1/projects/${PROJECT}/identity-lists?limit=1`;
const HEADERS = { 'content-type': 'application/json' };

/** What `run` deciphers: how many deciphers it makes, and the bytes handed to them. */
function deciphered(run: () => unknown): { readonly calls: number; readonly bytes: number } {
    const counts = { calls: 0, bytes: 0 };
    const createDecipheriv = crypto.createDecipheriv;
    crypto.createDecipheriv = ((...args: Parameters<typeof createDecipheriv>) => {
        const decipher = createDecipheriv(...args);
        const update = decipher.update.bind(decipher) as (data: NodeJS.ArrayBufferView) => Buffer;
        counts.calls += 1;
        Object.assign(decipher, { update: (data: NodeJS.ArrayBufferView) => { counts.bytes += data.byteLength; return update(data); } });
        return decipher;
    }) as typeof createDecipheriv;
    syncBuiltinESMExports();
    try {
        run();
    } finally {
        crypto.createDecipheriv = createDecipheriv;
        syncBuiltinESMExports();
    }
    return counts;
}

// @lesson -- red with the first writings opened for the pairs held alone (services/masker/src/calls/identityList.ts, namedPairs, firstForms):
// a state of pairs the judge is unsure of deciphers the writings of their sides, one of none deciphers none of them.
test('@lesson the masker deciphers as many times and as many bytes on two states of the same public data, the judge unsure of none of their pairs and of all of them: every first writing the call names opened whatever it holds', { timeout: 180_000 }, async (t) => {
    const w = await sealedWorld(t, { double: { names: NAMES }, judge: judgeDouble({ score: () => 0.45 }) });
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const text of PAGES) assert.equal((await w.ingest(session, text)).status, 202);
    await worker.settled();
    // The route's own call to the masker, a page of one identity in clear and three pairs asked, taken as the route builds it.
    const made: IdentityListRequest[] = [];
    const masker = { identityList: (...args: Parameters<SealedWorld['channel']['identityList']>) => { made.push(args[0]); return w.channel.identityList(...args); } };
    const handlers = createIdentityListRoute({ database: w.h.database, masker, now: w.h.clock.now, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: w.h.clock.now }) });
    const server = await startHttpServer(createRequestListener({ plane: 'core', surface: builtSurface(Object.keys(handlers)), handlers, timer: w.h.timer, clock: w.h.clock.now }), { port: 0 });
    t.after(() => server.close());
    const asker = await w.h.signIn('owner');
    const body = JSON.stringify({ replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'clear' }, pairs: 3 });
    const proof = await w.h.proofFor(asker.bearer, 'POST', ASKED, { body, headers: HEADERS });
    const response = await fetch(server.url + ASKED, { method: 'POST', headers: { ...HEADERS, authorization: `Bearer ${asker.bearer}`, [REQUEST_PROOF_HEADER]: proof }, body });
    assert.equal(response.status, 200, await response.text());
    const [call] = made;
    assert.ok(call !== undefined && call.pairs !== null && call.pairs.firsts.length === 3 && call.forms.flat().length === 1, 'the control: one page writing, three firsts');

    // Two states of the state's types, every pair of the three persons scored: 0.15 in one, none of the band; 0.45 in the other, all of it.
    const keys = w.rootKeys();
    const real = openArchive(keys, PROJECT, 'state', STATE_KEY(keys), call.pairs.state) as StepState;
    assert.deepEqual(real.types.map(([, type]) => type), ['PERSON', 'PERSON', 'PERSON'], 'the control: the state types the three persons');
    const [x, y, z] = real.types.map(([id]) => id).sort() as [string, string, string];
    const sealedAt = (score: number) => sealArchive(keys, systemRandom, PROJECT, 'state', STATE_KEY(keys), { ...real, scores: [[x, y, score], [x, z, score], [y, z, score]] });
    const [none, all] = [sealedAt(0.15), sealedAt(0.45)];
    assert.equal(none.length, all.length, 'the control: the two states of one length');
    const unsure = unsureAt(real.threshold);
    assert.deepEqual([unsure(0.15), unsure(0.45)], [false, true], 'the control: the judge unsure of none of one\'s pairs, of all of the other\'s');
    const listed = (state: string) => () => identityList(readIdentityList({ ...call, pairs: { ...call.pairs!, state } }), { custody: w.masker.custody, clock: w.h.clock.now });
    // A call first, so that what a custody keeps after its first opening is kept for both.
    listed(none)();
    const [first, held, again] = [deciphered(listed(none)), deciphered(listed(all)), deciphered(listed(none))];
    assert.deepEqual(first, again, 'the control: one state read twice, the same deciphers');
    assert.ok(first.calls >= 2, `the control: the state's and the page's writing's deciphers seen, ${first.calls}`);
    assert.deepEqual(held, first, 'the judge unsure of all of the pairs against none of them');
});
