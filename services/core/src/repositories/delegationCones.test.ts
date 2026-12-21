// A key's two cones through the delegation's one statement (delegation.ts): an issue writes the write cone, the read cone and the read
// cone's level of the clear, and refuses a Space gone by its cone and its place; a rotation's and an adoption's heir inherit both cones and
// both levels, the read cone without a Space gone since -- the key replaced handed back with its read cone, whence the reply says which --,
// a Space gone from the write cone refusing the heir, each Space gone named by its place in the cone, whatever the Spaces' ids' order. The
// Spaces are gone by their tombstones, as a Space's deletion leaves them. The write cone's live Spaces are held as one set in their ids'
// order, before the key replaced: a statement that a deletion stops on a Space holds those before it alone, as probes that do not wait
// see. The read cones are held by none, answered at once while a deletion holds one of their Spaces.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { newTestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { rows, startHarness, type Harness } from '../http/testing/harness.ts';
import type { Delegated, DelegationScope, SessionProof } from '../session/ports.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { readKeyAsked } from './delegation.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { held, soon } from './testing/held.ts';
import { lockWaits, WAITS } from './testing/stageWorld.ts';

let h: Harness;
const PRJ = projectIdOf('cones');
const [S1, S2, S3, S4] = ['s1', 's2', 's3', 's4'].map(spaceIdOf);
const OWNER = 'owner-cones';
let app = '';

before(async () => {
    h = await startHarness();
    await rows(h).project(PRJ, OWNER);
    for (const space of [S1, S2, S3, S4]) await rows(h).space(PRJ, space);
    app = await apiKeyWorld(h.scratch).app(PRJ);
});
after(async () => { await h?.close(); });

const hex = (bytes: number) => randomBytes(bytes).toString('hex');
const gone = (space: string) => h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${PRJ} AND cluster_id = ${space}`;

/** The owner's administrator's session, as the delegation's statement reads it again. */
async function owner(): Promise<SessionProof> {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    return { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null };
}

/** One delegation by the owner, its new key bound to a fresh client's key. */
async function delegated(proof: SessionProof, kind: 'issue' | 'rotation' | 'adoption', over: Partial<DelegationScope> & { readonly replaces?: string } = {}): Promise<Delegated> {
    const client = newTestKey();
    const at = h.clock.now();
    const common = {
        proof, projectId: PRJ, keyId: `key_${hex(12)}`, tokenHash: bearerSecretHash(`gbk_${randomBytes(32).toString('base64url').slice(0, 43)}`),
        clientKey: { jwk: client.jwk, thumbprint: client.thumbprint }, at, operation: { keyDigest: hex(32), fingerprint: hex(32) },
    };
    const scope: DelegationScope = {
        appId: app, name: null, spaceIds: [S1], readSpaceIds: [], operations: ['ingest', 'search'], clear: 'on_request', readClear: 'forbidden', expiresAt: at + 3_600_000, ...over,
    };
    return new PostgresSessionStore(h.database.db).forSubject(OWNER, 'mint', (tx) => tx.delegate(kind === 'issue' ? { ...common, ...scope, kind }
        : kind === 'rotation' ? { ...common, ...scope, kind, replaces: over.replaces!, overlapEndsAt: at + 60_000 } : { ...common, kind, replaces: over.replaces! }));
}

const written = (d: Delegated) => {
    assert.ok(d.written !== null, JSON.stringify(d));
    return d;
};

test('an issue writes both cones in their order and the read cone\'s level, a Space of both admitted, the level forbidden where the issuer gives none', async () => {
    const proof = await owner();
    const issued = written(await delegated(proof, 'issue', { spaceIds: [S1, S2], readSpaceIds: [S3, S1], readClear: 'on_request' }));
    assert.deepEqual([issued.written!.spaceIds, issued.written!.readSpaceIds, issued.written!.clear, issued.written!.readClear], [[S1, S2], [S3, S1], 'on_request', 'on_request']);
    const plain = written(await delegated(proof, 'issue'));
    assert.deepEqual([plain.written!.readSpaceIds, plain.written!.readClear], [[], 'forbidden']);
    const [row] = await h.scratch.sql`SELECT read_space_ids, read_clear_policy FROM core.api_keys WHERE key_id = ${issued.written!.keyId}`;
    assert.deepEqual({ ...row }, { read_space_ids: [S3, S1], read_clear_policy: 'on_request' });
});

// @lesson -- red with the issue's statement written without the condition on its read cone: a key read a Space no row holds, which an
// administrator wrote by its name; red with the refusal naming the places of the wrong cone.
test('@lesson an issue naming a Space gone in either cone writes nothing, its statement naming each by its cone and its place; nothing written, no audit line', async () => {
    const proof = await owner();
    const none = spaceIdOf('none');
    const count = async () => (await h.scratch.sql`SELECT (SELECT count(*) FROM core.api_keys)::int AS keys, (SELECT count(*) FROM core.audit_logs)::int AS lines`)[0];
    const before = await count();
    for (const [what, spaceIds, readSpaceIds, expected] of [
        ['a read Space no row holds', [S1], [S2, none], { spaces: null, readSpaces: [1] }],
        ['both cones', [none, S1], [S2, none], { spaces: [0], readSpaces: [1] }],
        ['the write cone alone', [S1, none], [S2], { spaces: [1], readSpaces: null }],
    ] as const) {
        const refused = await delegated(proof, 'issue', { spaceIds, readSpaceIds });
        assert.deepEqual(refused, { written: null, ended: false, spacesGone: expected }, what);
    }
    assert.deepEqual(await count(), before);
});

// @lesson -- red with an heir's read cone copied whole (a Space gone since kept), with the write cone's refusal dropped, and with the key
// replaced handed back without its read cone, from which the reply names the Spaces dropped.
test('@lesson a rotation\'s and an adoption\'s heir inherit both cones and both levels, the read cone without a Space gone since, the key replaced handed back with its own; a write Space gone refuses the heir by its place', async () => {
    const proof = await owner();
    const first = written(await delegated(proof, 'issue', { spaceIds: [S1], readSpaceIds: [S2, S4, S3], readClear: 'on_request' }));
    const second = written(await delegated(proof, 'issue', { spaceIds: [S1], readSpaceIds: [S4, S2] }));
    await gone(S4);
    const rotated = written(await delegated(proof, 'rotation', { spaceIds: [S1], readSpaceIds: [S2, S4, S3], readClear: 'on_request', replaces: first.written!.keyId }));
    assert.deepEqual([rotated.written!.spaceIds, rotated.written!.readSpaceIds, rotated.written!.readClear, rotated.written!.lineageId],
        [[S1], [S2, S3], 'on_request', first.written!.keyId]);
    assert.deepEqual(rotated.replaced?.readSpaceIds, [S2, S4, S3], 'the key replaced, with its read cone');
    const adopted = written(await delegated(proof, 'adoption', { replaces: rotated.written!.keyId }));
    assert.deepEqual([adopted.written!.readSpaceIds, adopted.written!.readClear, adopted.replaced?.readSpaceIds], [[S2, S3], 'on_request', [S2, S3]]);
    // An adoption of a key whose own read cone holds the Space gone: its heir drops it, the key replaced handed back with it.
    const kept = written(await delegated(proof, 'adoption', { replaces: second.written!.keyId }));
    assert.deepEqual([kept.written!.readSpaceIds, kept.written!.readClear, kept.replaced?.readSpaceIds], [[S2], 'forbidden', [S4, S2]]);
    // The write cone holds: a Space of it gone refuses the heir, the read cone's never.
    const writer = written(await delegated(proof, 'issue', { spaceIds: [S2, S3], readSpaceIds: [S1] }));
    await gone(S3);
    assert.deepEqual(await delegated(proof, 'rotation', { spaceIds: [S2, S3], readSpaceIds: [S1], replaces: writer.written!.keyId }),
        { written: null, ended: false, spacesGone: { spaces: [1], readSpaces: null } });
    assert.deepEqual(await delegated(proof, 'adoption', { replaces: writer.written!.keyId }), { written: null, ended: false, spacesGone: { spaces: [1], readSpaces: null } });
});

/** Spaces of the project made for one lesson in the reverse of their labels' order, which is their ids': the heap's order is not the ids'. */
async function spacesInReverse(labels: readonly string[]): Promise<string[]> {
    const spaces = labels.map(spaceIdOf);
    for (const space of [...spaces].reverse()) await rows(h).space(PRJ, space);
    return spaces;
}

/** A Space's mark held uncommitted, as a Space's deletion holds the row from its first statement; committed when the lesson lets it go. */
const marking = (t: TestContext, space: string) => held(t, h.scratch.sql,
    (q) => q`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PRJ} AND cluster_id = ${space}`);

class RolledBack extends Error {}

/** Whether a transaction not the lesson's holds the row: taken FOR UPDATE NOWAIT in a transaction of the lesson's own, rolled back. */
async function heldElsewhere(row: { readonly space: string } | { readonly key: string }): Promise<boolean> {
    try {
        await h.scratch.sql.begin(async (q) => {
            await ('space' in row ? q`SELECT 1 FROM core.clusters WHERE project_id = ${PRJ} AND cluster_id = ${row.space} FOR UPDATE NOWAIT`
                : q`SELECT 1 FROM core.api_keys WHERE key_id = ${row.key} FOR UPDATE NOWAIT`);
            throw new RolledBack();
        });
    } catch (error) {
        if (error instanceof RolledBack) return false;
        if ((error as { code?: unknown }).code === '55P03') return true;
        throw error;
    }
    return false;
}

// @lesson -- red with the write cone held a Space at a time in the cone's order (delegation.ts, spacesGone), with its set taken in the heap's
// order (liveSpaces without its ORDER BY), with the project's Spaces outside the cone held, with none held, or with a rotation's key locked
// before its Spaces (lockReplacedStatement): stopped on s2, the statement held s3, or not s1, or held s0; or it never waited there.
for (const kind of ['issue', 'rotation', 'adoption'] as const) {
    test(`@lesson ${kind === 'issue' ? 'an issue whose write cone is' : `a${kind === 'adoption' ? 'n' : ''} ${kind} of a key whose write cone is`} [s3, s1, s2], s2 held by a Space's deletion: it waits there, s1 held, s3 and s0 outside the cone free${kind === 'issue' ? '' : ', the key not taken'}; once the mark commits, ${kind === 'rotation' ? 'the key read' : 'refused by s2\'s place'}`, WAITS, async (t) => {
        const proof = await owner();
        const [s0, s1, s2, s3] = await spacesInReverse([0, 1, 2, 3].map((i) => `o${kind[0]}${i}`));
        // The table read as small as it is: the planner reads its heap, whose order is not the ids', so the order held is the statement's.
        await h.scratch.sql.unsafe('ANALYZE core.clusters');
        const key = kind === 'issue' ? null
            : (await apiKeyWorld(h.scratch).key({ projectId: PRJ, appId: app, heldBy: OWNER, spaceIds: [s3!, s1!, s2!], createdAt: new Date(h.clock.now() - 60_000) })).keyId;
        const letGo = await marking(t, s2!);
        const asked = kind === 'issue' ? delegated(proof, 'issue', { spaceIds: [s3!, s1!, s2!] })
            : kind === 'adoption' ? delegated(proof, 'adoption', { replaces: key! })
            : new PostgresSessionStore(h.database.db).forSubject(OWNER, 'mint', (tx) => tx.lockReplaced(proof, PRJ, key!, hex(32)));
        await lockWaits(t, h.scratch, 1, `the ${kind}, on s2`, asked);
        const seen = { s0: await heldElsewhere({ space: s0! }), s1: await heldElsewhere({ space: s1! }), s3: await heldElsewhere({ space: s3! }),
            ...(key === null ? {} : { key: await heldElsewhere({ key }) }) };
        assert.deepEqual(seen, { s0: false, s1: true, s3: false, ...(key === null ? {} : { key: false }) }, 'stopped on s2: the Space before it held, those after it and outside the cone free, no key taken');
        await letGo();
        const answer = await asked;
        if ('callerOk' in answer) assert.deepEqual([answer.callerOk, answer.key?.keyId, answer.heir], [true, key, null], 'the key read under its lock once the mark committed');
        else assert.deepEqual(answer, { written: null, ended: false, spacesGone: { spaces: [2], readSpaces: null } }, 'refused by s2, by its place in the cone');
    });
}

// @lesson -- red with the positions of the Spaces gone taken in the order of the Spaces' ids, the set's (delegation.ts, spacesGone), not
// the cone's: two Spaces gone of a cone not in their ids' order named in the reverse order.
test('@lesson two Spaces gone of three, the cone [s3, s1, s2] not in their ids\' order: the issue\'s, the rotation\'s and the adoption\'s statements each refuse by their places in the cone, [0, 2]', async () => {
    const proof = await owner();
    const [s1, s2, s3] = await spacesInReverse(['p1', 'p2', 'p3']);
    const cone = [s3!, s1!, s2!];
    const [rotated, adopted] = [written(await delegated(proof, 'issue', { spaceIds: cone })), written(await delegated(proof, 'issue', { spaceIds: cone }))];
    for (const space of [s3!, s2!]) await gone(space);
    const refused = { written: null, ended: false, spacesGone: { spaces: [0, 2], readSpaces: null } };
    assert.deepEqual(await delegated(proof, 'issue', { spaceIds: cone }), refused, 'the issue');
    assert.deepEqual(await delegated(proof, 'rotation', { spaceIds: cone, replaces: rotated.written!.keyId }), refused, 'the rotation, by the key\'s list');
    assert.deepEqual(await delegated(proof, 'adoption', { replaces: adopted.written!.keyId }), refused, 'the adoption, by the key\'s list');
});

// @lesson -- red with a read cone's Spaces held as the write cone's are (delegation.ts, liveSpaces held for every cone): an issue, its dry
// run or an heir whose read cone names a Space a deletion holds waited for that deletion, a lock no key that only reads the Space needs.
test('@lesson the read cones hold no Space: while a Space\'s deletion holds a Space, an issue whose read cone names it, its dry run and an adoption of a key that reads it answer at once, the Space read live', WAITS, async (t) => {
    const proof = await owner();
    const [read] = await spacesInReverse(['q1']);
    const reader = written(await delegated(proof, 'issue', { readSpaceIds: [read!] }));
    const letGo = await marking(t, read!);
    const issued = await soon(delegated(proof, 'issue', { readSpaceIds: [read!] }));
    assert.deepEqual(issued === 'waiting' ? issued : issued.written?.readSpaceIds, [read], 'the issue, written at once');
    const asked = await soon(readKeyAsked(h.database.db, proof, PRJ, { appId: app, spaceIds: [S1], readSpaceIds: [read!], keyDigest: hex(32), replaces: null, at: h.clock.now() }));
    assert.deepEqual(asked === 'waiting' ? asked : asked.spacesGone, { spaces: null, readSpaces: null }, 'its dry run, at once');
    const adopted = await soon(delegated(proof, 'adoption', { replaces: reader.written!.keyId }));
    assert.deepEqual(adopted === 'waiting' ? adopted : adopted.written?.readSpaceIds, [read], 'the adoption, its heir written at once, reading the Space');
    await letGo();
});
