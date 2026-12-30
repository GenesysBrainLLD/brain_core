// Identities born of parts alone (core.entity_identity.parts_only): a name the masker minted of its parts, its whole never read, is saved
// with its mark and its value; no masking is handed it among the known identities, by any of the four reads (sealedIngestFacts.ts,
// carriedParts), nor among a document's session's names at any door (sessionColumn); a whole reading of it, a page's or a derived
// write's, promotes it, data that moves no generation of the registry's, and a whole one is never marked again, whichever of two claims
// commits first (registryWrite.ts, claimIdentities; maskedIngest.ts, claimed). A name that a card's words alone read is saved so too, and its
// type is the first whole reading's. Every value invented. Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DerivedMaskAnswer, DerivedMaskRequest, NamedPage } from '../../../../packages/masker-wire/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { WORD_KEYS_MOST } from '../schema/columns.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import type { ModelCall } from '../model/ports.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { readStageLaterSource } from './documentStages.ts';
import { readEdgeAdmission, type EdgeAdmissionFacts } from './edgeAdmission.ts';
import { claimIdentities, promotion, type ProposedIdentity } from './registryWrite.ts';
import {
    carriedParts, readSealedIngestFacts, readSealedIngestFactsUnderApiKey, registryGenerationOf, type SealedIngestFacts, type SealedIngestFactsUnderKey,
} from './sealedIngestFacts.ts';
import { insertEdgeChild } from './testing/edgeCredentials.ts';
import { blobUnder, commitmentOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, WAITS, derivedMasker, laterDoubles, laterPorts, lockWaits, receive, stageKey, stageWorld, throughStages, type LaterDoubles, type StageKey, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const person = (id: string): string => `[PERSON_${id}]`;
const DIGEST = 'e'.repeat(64);
/** A person's identity as a write proposes it: whole, or born of its parts alone. */
const proposed = (id: string, partsOnly?: boolean): ProposedIdentity => ({ id, class: 'name', type: 'PERSON', commitment: commitmentOf(id), ...(partsOnly === undefined ? {} : { partsOnly }) });

/** The registry's mark of each identity given, by id, and whether its canonical is in the Space: null where it holds none. */
async function marksOf(w: StageWorld, ids: readonly string[]): Promise<Record<string, { readonly partsOnly: boolean; readonly values: number } | null>> {
    const rows = await s.sql<Array<{ entity_id: string; parts_only: boolean; values: number }>>`SELECT e.entity_id, e.parts_only,
        (SELECT count(*)::int FROM core.entity_values v WHERE v.project_id = e.project_id AND v.entity_id = e.entity_id) AS values
        FROM core.entity_identity e WHERE e.project_id = ${w.projectId} AND e.entity_id IN ${s.sql([...ids])}`;
    return Object.fromEntries(ids.map((id) => {
        const row = rows.find((r) => r.entity_id === id);
        return [id, row === undefined ? null : { partsOnly: row.parts_only, values: row.values }];
    }));
}

/** The known identities and the registry's generation, as the routes' first statements read them (carriedParts), on `db`. */
async function carried(w: StageWorld, db = s.db): Promise<{ readonly generation: number; readonly known: readonly string[] }> {
    const parts = carriedParts(w.projectId, w.clusterId, sql`0`, sql`SELECT 1 WHERE false`);
    const [row] = await db.select({ known: parts.known, registryGeneration: parts.registryGeneration }).from(sql`(SELECT 1) AS one`);
    return { generation: registryGenerationOf(row!.registryGeneration), known: row!.known.map(([id]) => id).sort() };
}

/**
 * derived.mask as a double for a brief: each name given written as its person's tag in the brief's texts, and each proposed as the masker
 * would -- whole, or born of its parts alone --, its canonical among the write's values. Every other call as the stages' world's double.
 */
function proposing(names: ReadonlyArray<{ readonly name: string; readonly id: string; readonly partsOnly: boolean }>): LaterDoubles['masker'] {
    const base = derivedMasker();
    return {
        ...base,
        async derivedMask(request: DerivedMaskRequest): Promise<DerivedMaskAnswer> {
            const answer = await base.derivedMask(request);
            if (!request.call.startsWith(BRIEF_CALLER)) return answer;
            const masked = (text: string) => names.reduce((out, n) => out.replaceAll(n.name, person(n.id)), text);
            const blob = Buffer.from(blobUnder(request.currentEpoch)).toString('base64url');
            return {
                ...answer, derived: answer.derived.map((one) => ('masked' in one ? { ...one, masked: masked(one.masked) } : one)),
                identities: names.map((n) => ({ id: n.id, class: 'name', type: 'PERSON', commitment: commitmentOf(n.id), partsOnly: n.partsOnly })),
                values: names.map((n) => ({ id: n.id, blob })),
            };
        },
    };
}

/** The brief's model as a double: a brief whose summary is the one given, no party, no period. */
const briefOf = (summary: string) => ({
    async completeJson(call: ModelCall): Promise<unknown> {
        if (!call.caller.startsWith(BRIEF_CALLER)) throw new Error(`the model double has no answer for ${call.caller}`);
        return { title: 'TEST Minutes', kind: 'minutes', summary, parties: [], defined_terms: [], sections: ['TEST Minutes'], period: null, attribution: [] };
    },
});

/** A brief written by a version's second stage whose derived write proposes `x` born of its parts and `y` whole: the version written. */
async function partsAndWhole(w: StageWorld, x: string, y: string) {
    const written = await receive(s, w, { content: 'TEST Minutes of the meeting of the board.' });
    const two = await throughStages(s, w, written, 2, laterDoubles([]));
    const masker = proposing([{ name: 'TEST-Nell', id: x, partsOnly: true }, { name: 'TEST-Orrin Vale', id: y, partsOnly: false }]);
    const outcome = await runStageTwo({ ...laterPorts(w, s.db, laterDoubles([])), model: briefOf('TEST The board thanked TEST-Nell and TEST-Orrin Vale.'), masker }, two);
    assert.deepEqual(outcome, { kind: 'committed', written: 1 }, 'the brief committed');
    return written;
}

/** The known identities' ids each of the four reads hands a masking: a later stage's source, the sealed route's under a session and under a key, the edge's admission. */
async function knownByEveryRead(w: StageWorld, written: { readonly documentId: string; readonly version: number }): Promise<Record<string, readonly string[]>> {
    const scope = { projectId: w.projectId, clusterId: w.clusterId };
    const ids = (known: ReadonlyArray<{ readonly id: string }>) => known.map((k) => k.id).sort();
    const stage = await readStageLaterSource(s.db, { ...scope, documentId: written.documentId, version: written.version, stage: 3 });
    const secret = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    const sessionId = await new PostgresSessionStore(s.db).forSubject(w.writer, 'mint', (tx) => tx.insert({
        use: 'data', key: SESSION_KEY, tokenHash: secret, createdAt: AT, expiresAt: new Date(AT.getTime() + 3_600_000) }));
    const session = await readSealedIngestFacts(s.db, scope, { tokenHash: secret, at: AT.getTime() + 1_000, thumbprint: null }, DIGEST);
    const key = await readSealedIngestFactsUnderApiKey(s.db, scope, (await stageKey(s, w)).proof, DIGEST);
    const child = bearerSecretHash(`gbe_${mintBearerSecret()}`);
    await insertEdgeChild(s.db, sessionId, { tokenHash: child, subject: w.writer, createdAt: AT, expiresAt: new Date(AT.getTime() + 600_000) });
    const edge = await readEdgeAdmission(s.db, scope, { tokenHash: child, at: AT.getTime() + 1_000, audience: 'edge-rest' }, DIGEST);
    assert.ok(stage !== null && session.session !== null && key.key !== null && edge.credential !== null, 'the control: each read found its credential and the document');
    return {
        stage: ids(stage!.material.known), session: 'known' in session ? ids(session.known) : [], key: 'known' in key ? ids(key.known) : [],
        edge: 'known' in edge ? ids(edge.known) : [],
    };
}

/** What each door's first statement hands a masking with `page` named, in its order, and whether it read a session: the writer's document's, the key's app's under `key`. */
async function knownAtTheDoors(w: StageWorld, key: StageKey, page: NamedPage): Promise<Record<string, { readonly known: readonly string[]; readonly session: boolean } | null>> {
    const scope = { projectId: w.projectId, clusterId: w.clusterId };
    const secret = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    const sessionId = await new PostgresSessionStore(s.db).forSubject(w.writer, 'mint', (tx) => tx.insert({
        use: 'data', key: SESSION_KEY, tokenHash: secret, createdAt: AT, expiresAt: new Date(AT.getTime() + 3_600_000) }));
    const child = bearerSecretHash(`gbe_${mintBearerSecret()}`);
    await insertEdgeChild(s.db, sessionId, { tokenHash: child, subject: w.writer, createdAt: AT, expiresAt: new Date(AT.getTime() + 600_000) });
    const handed = (read: SealedIngestFacts | SealedIngestFactsUnderKey | EdgeAdmissionFacts) =>
        ('known' in read ? { known: read.known.map((k) => k.id), session: read.documentSession !== null } : null);
    return {
        session: handed(await readSealedIngestFacts(s.db, scope, { tokenHash: secret, at: AT.getTime() + 1_000, thumbprint: null }, DIGEST, page)),
        key: handed(await readSealedIngestFactsUnderApiKey(s.db, scope, key.proof, DIGEST, page)),
        edge: handed(await readEdgeAdmission(s.db, scope, { tokenHash: child, at: AT.getTime() + 1_000, audience: 'edge-rest' }, DIGEST, null, page)),
    };
}

// A brief's derived write proposes one name born of its parts and one whole: both saved with their values, the first marked; no read
// hands a masking the first, every read the second. @lesson -- red with the mark not saved (registryWrite.ts, claimed writing parts_only
// false) or not read (sealedIngestFacts.ts, carriedParts, its known read): each read hands the first; red with every name left out: none.
test('a name born of its parts alone is saved with its mark and its value, and no masking is handed it, by any of the four reads; a whole one is', WAITS, async () => {
    const w = await stageWorld(s);
    const [x, y] = [hex(8), hex(8)];
    const written = await partsAndWhole(w, x, y);
    assert.deepEqual(await marksOf(w, [x, y]), { [x]: { partsOnly: true, values: 1 }, [y]: { partsOnly: false, values: 1 } });
    const known = await knownByEveryRead(w, written);
    assert.deepEqual(known, { stage: [y], session: [y], key: [y], edge: [y] });
});

// A document's session names a whole name and, newer, one born of its parts; the project's newest name is a third. Each door's first
// statement, the page named, hands the session's whole name first and never the other; a page of no document, the project's newest first.
// @lesson -- red with the session's names read unfiltered (sealedIngestFacts.ts, sessionColumn, its join without NOT e.parts_only).
test('a document\'s session hands a masking none of its names born of their parts: each door, the page named, hands its whole name first and never the other', WAITS, async () => {
    const w = await stageWorld(s);
    const key = await stageKey(s, w);
    const [whole, parts, newest] = [hex(8), hex(8), hex(8)];
    for (const [i, [id, partsOnly]] of ([[whole, false], [parts, true], [newest, false]] as const).entries()) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only, created_at)
            VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${commitmentOf(id)}, ${partsOnly}, ${new Date(AT.getTime() + i * 1_000)})`;
    }
    const sourceDoc = `pdf_${hex(8)}`;
    for (const [kind, owner] of [['subject', w.writer], ['app', key.appId]]) {
        await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, session_known)
            VALUES (${w.projectId}, ${w.clusterId}, ${`doc_${hex(16)}`}, ${kind}, ${owner}, ${sourceDoc}, 1, ${[whole, parts]})`;
    }
    const sessions = { known: [whole, newest], session: true };
    assert.deepEqual(await knownAtTheDoors(w, key, { sourceDoc, pageNumber: 2, version: null }), { session: sessions, key: sessions, edge: sessions });
    const alone = { known: [newest, whole], session: false };
    assert.deepEqual(await knownAtTheDoors(w, key, { sourceDoc: `pdf_${hex(8)}`, pageNumber: 1, version: null }), { session: alone, key: alone, edge: alone },
        'the control: a page of no document, masked alone');
});

// The name born of its parts, then a page that names it whole: the page's claim promotes it, and every read hands it. @lesson -- red with
// the enqueue's claim promoting nothing (maskedIngest.ts, claimed taking no seen identity): it stays marked, and no read hands it.
test('a page that names whole a name born of its parts promotes it: every read then hands it, and the registry\'s generation stays, a promotion publishing nothing', WAITS, async () => {
    const w = await stageWorld(s);
    const [x, y] = [hex(8), hex(8)];
    const written = await partsAndWhole(w, x, y);
    const before_ = (await carried(w)).generation;
    await receive(s, w, { content: `TEST ${person(x)} signed the minutes.` });
    assert.deepEqual(await marksOf(w, [x]), { [x]: { partsOnly: false, values: 1 } });
    assert.deepEqual(await carried(w), { generation: before_, known: [x, y].sort() }, 'the promotion is data: the known names move, no generation');
    assert.deepEqual(await knownByEveryRead(w, written), { stage: [x, y].sort(), session: [x, y].sort(), key: [x, y].sort(), edge: [x, y].sort() });
});

/** The registry's type of a name, its version, whether it is held in part and how many keys of its words it keeps. */
async function typeOf(w: StageWorld, id: string): Promise<readonly unknown[]> {
    const [row] = await s.sql<Array<{ entity_type: string; type_version: number; parts_only: boolean; words: number }>>`SELECT entity_type, type_version, parts_only,
        pg_catalog.cardinality(word_keys)::int AS words FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${id}`;
    return row === undefined ? [] : [row.entity_type, row.type_version, row.parts_only, row.words];
}
const WORDS = Array.from({ length: WORD_KEYS_MOST }, (_, i) => `mw1_${String(i).padStart(64, '0')}`);

// @lesson -- red with a card's reading claimed whole (maskedIngest.ts, proposed; contract.ts, partsOnly), or a promotion that keeps the type or the
// words' keys that the card's words gave (registryWrite.ts, promotion): the first line on which a bank writes a shop says for good what it is.
test('@lesson a name\'s type is the first whole reading\'s, a page\'s or a derived write\'s, whatever type a card\'s words gave it before; no later reading moves it, and its version counts the change; its words\' keys go with its type', WAITS, async () => {
    const w = await stageWorld(s);
    const [shop, her, same] = [hex(8), hex(8), hex(8)];
    const written = async (id: string) => (await s.sql<Array<{ ctid: string }>>`SELECT ctid::text FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${id}`)[0]?.ctid;
    const paid = async (type: string, id: string, whole = false, words?: readonly string[]) => {
        await receive(s, w, { content: `TEST CARD [${type}_${id}] 9.50.`, inPart: whole ? [] : [id], ...(words === undefined ? {} : { identityWords: { [id]: words } }) });
        return typeOf(w, id);
    };
    const lined = await paid('PERSON', shop, false, WORDS), row = await written(shop);
    assert.deepEqual([lined, await paid('LOCATION', shop)], [['PERSON', 1, true, WORD_KEYS_MOST], ['PERSON', 1, true, WORD_KEYS_MOST]], 'two lines settle nothing');
    // Nor where the second waited for the first to commit, having seen no row of it.
    const second = (partsOnly: boolean) => s.db.execute(sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only)
        VALUES (${w.projectId}, ${shop}, 'name', 'LOCATION', ${commitmentOf(shop)}, ${partsOnly}) ON CONFLICT (project_id, entity_id) DO UPDATE SET ${promotion}`);
    assert.equal(await written(shop), row, 'and the second writes nothing over the first');
    await second(true);
    assert.deepEqual(await typeOf(w, shop), ['PERSON', 1, true, WORD_KEYS_MOST], 'two lines at once');
    assert.deepEqual([await paid('ORGANIZATION', shop, true), await paid('PERSON', shop, true, WORDS), await paid('LOCATION', shop)],
        [['ORGANIZATION', 2, false, 0], ['ORGANIZATION', 2, false, 0], ['ORGANIZATION', 2, false, 0]], 'the first context, and no other');
    assert.deepEqual([await paid('LOCATION', her), await paid('PERSON', her, true, WORDS)], [['LOCATION', 1, true, 0], ['PERSON', 2, false, WORD_KEYS_MOST]]);
    assert.deepEqual([await paid('PERSON', same, false, WORDS), await paid('PERSON', same, true)], [['PERSON', 1, true, WORD_KEYS_MOST], ['PERSON', 1, false, WORD_KEYS_MOST]], 'of one type: no change, the keys kept');
    // A derived write's claim, its verdict the type its texts are written by.
    const [firm, other] = [hex(8), hex(8)];
    const claim = (id: string, type: string, partsOnly: boolean) => s.db.transaction((tx) => claimIdentities(tx, w.projectId, [{ ...proposed(id, partsOnly), type }]));
    const claimed = async (id: string, type: string, partsOnly: boolean) => { const { types, rewritten } = await claim(id, type, partsOnly); return [types.get(id), rewritten.has(id)]; };
    assert.deepEqual([await claimed(firm, 'PERSON', true), await claimed(firm, 'ORGANIZATION', false), await claimed(firm, 'LOCATION', false), await typeOf(w, firm)],
        [['PERSON', true], ['ORGANIZATION', true], ['ORGANIZATION', true], ['ORGANIZATION', 2, false, 0]]);
    await claim(other, 'LOCATION', true);
    const at = await written(other);
    await claim(other, 'PERSON', true);
    assert.equal(await written(other), at, 'read in part again: nothing written');
    assert.deepEqual([await claimed(other, 'ORGANIZATION', false), await claimed(other, 'PERSON', true)], [['ORGANIZATION', true], ['ORGANIZATION', true]], 'a whole one, read in part after');
    const plain = hex(8);
    assert.deepEqual([await claimed(plain, 'PERSON', false), await claimed(plain, 'LOCATION', false), await claimed(plain, 'LOCATION', true)], [['PERSON', false], ['PERSON', false], ['PERSON', false]], 'one read whole from the first: no row of it writes another type');
});

// A derived write's claim of a name born of its parts, then another's of it whole: promoted, its type the verdict; a whole one, then a
// claim of it born of its parts: whole still, and no change of the registry. @lesson -- red with the derived claim promoting nothing
// (registryWrite.ts, claimed taking no seen identity), and with a whole one marked again (DO UPDATE SET parts_only = EXCLUDED.parts_only).
test('a derived write\'s whole claim promotes a name born of its parts; a claim of a whole one born of its parts leaves it whole, and the generation where it was', WAITS, async () => {
    const w = await stageWorld(s);
    const [x, y] = [hex(8), hex(8)];
    await s.db.transaction(async (tx) => { await claimIdentities(tx, w.projectId, [proposed(x, true), proposed(y)]); });
    assert.deepEqual([await marksOf(w, [x, y]), (await carried(w)).generation], [{ [x]: { partsOnly: true, values: 0 }, [y]: { partsOnly: false, values: 0 } }, 0]);
    const verdict = await s.db.transaction((tx) => claimIdentities(tx, w.projectId, [proposed(x, false)]));
    assert.deepEqual([[...verdict.types], (await marksOf(w, [x]))[x]?.partsOnly, (await carried(w)).generation], [[[x, 'PERSON']], false, 0], 'promoted, publishing nothing');
    await s.db.transaction(async (tx) => { await claimIdentities(tx, w.projectId, [proposed(y, true), proposed(x, true)]); });
    assert.deepEqual([await marksOf(w, [x, y]), (await carried(w)).generation], [{ [x]: { partsOnly: false, values: 0 }, [y]: { partsOnly: false, values: 0 } }, 0],
        'whole names claimed of their parts: whole still, no change');
});

// Two claims of one name at once, one born of its parts and one whole, the first held at its COMMIT while the second waits on its row: in
// either order the name ends whole. @lesson -- red with the DO UPDATE taking the later claim's mark (SET parts_only = EXCLUDED.parts_only):
// the whole claim first, the name ends marked.
test('two claims of one name at once, one born of its parts and one whole: the name ends whole, whichever commits first', WAITS, async (t) => {
    for (const first of [true, false]) {
        const w = await stageWorld(s);
        const x = hex(8);
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        t.signal.addEventListener('abort', () => release(), { once: true });
        let claimed!: () => void;
        const inserted = new Promise<void>((resolve) => { claimed = resolve; });
        const one = s.db.transaction(async (tx) => {
            await claimIdentities(tx, w.projectId, [proposed(x, first)]);
            claimed();
            await held;
        });
        await inserted;
        const two = s.db.transaction(async (tx) => { await claimIdentities(tx, w.projectId, [proposed(x, !first)]); });
        await lockWaits(t, s, 1, 'the second claim, on the first one\'s row', two);
        release();
        await Promise.all([one, two]);
        assert.deepEqual((await marksOf(w, [x]))[x]?.partsOnly, false, `the claim born of its parts ${first ? 'first' : 'second'}: whole`);
    }
});

// Only a name is read of its parts: the CHECK refuses an e-mail address's identity so marked. @lesson -- red with the CHECK dropped.
test('an identity born of its parts is a name\'s: one of an e-mail address so marked is refused by its CHECK', async () => {
    const w = await stageWorld(s);
    const id = hex(8);
    await assert.rejects(s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only)
        VALUES (${w.projectId}, ${id}, 'email', 'EMAIL', ${commitmentOf(id)}, true)`, (error: { constraint_name?: string }) => error.constraint_name === 'entity_identity_parts_only_chk');
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only)
        VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${commitmentOf(id)}, true)`;
    assert.deepEqual((await marksOf(w, [id]))[id], { partsOnly: true, values: 0 }, 'the control: a name so marked is saved');
});
