// The document's session (core.documents.session_id and session_known): the route's second statement mints its id with the document's
// row and merges into it the names each fresh page proposed (maskedIngest.ts); a door's first statement reads it by the writer's own
// document, with whether the page completes the version open on it, and its names as the registry holds them (sealedIngestFacts.ts,
// sessionColumn). Each lesson red with its rule taken out of the statement. Every name and id here is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { inClientForm, type NamedPage } from '../../../../packages/masker-wire/src/index.ts';
import { SESSION_KNOWN_BOUND } from '../schema/index.ts';
import { namedEndUser } from './endUsers.ts';
import { enqueueMaskedIngest, type MaskedEnqueue } from './maskedIngest.ts';
import { keyOwner, readSession, sessionColumn, type DocumentOwner, type SessionRow } from './sealedIngestFacts.ts';
import { sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 30_000 };
const AT = new Date(Date.UTC(2026, 10, 17, 12, 0, 0));
const DOC = 'pdf_00000000000005e1';
const OTHER_DOC = 'pdf_00000000000005e2';
const V = 'abcdef01'.repeat(4);
const hex = (bytes: number) => randomBytes(bytes).toString('hex');
/** An identity's id, 16 hex of `n`, and a person's tag of it. */
const idOf = (n: number) => n.toString(16).padStart(16, '0');
const person = (n: number) => `[PERSON_${idOf(n)}]`;

type World = { readonly projectId: string; readonly clusterId: string; readonly owner: string; readonly incarnation: string };
let worlds = 0;
let tickets = 0;

async function world(): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_sess${n}`;
    const owner = `TEST-owner-sess${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnation }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`TEST session ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'TEST Space')`;
    return { projectId, clusterId: 'default', owner, incarnation };
}

/** A page received by the route's second statement: of DOC unless named, under the version given or alone, proposing these names. */
async function receive(w: World, write: { readonly page: number; readonly version?: string; readonly pages?: string; readonly names?: readonly number[]; readonly doc?: string;
    readonly subject?: string; readonly ticket?: number; readonly mark?: number; readonly memory?: true }): Promise<void> {
    const memoryId = inClientForm(hex(16));
    const input: MaskedEnqueue = {
        writing: { speaker: 'person', source: 'document', host: null }, jobId: `job_${hex(16)}`, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject: write.subject ?? w.owner },
        idempotencyKeyDigest: hex(32), projectIncarnationId: w.incarnation, request: { source: { type: 'text', content: 'TEST', memoryId } },
        sealed: sealedFor((write.names ?? []).map(person)), at: AT, erasureMark: write.mark ?? 0, registryGeneration: 0, receiptTicket: write.ticket ?? ++tickets + 1_000,
        page: write.memory === true ? null : {
            sourceDoc: write.doc ?? DOC, pageNumber: write.page, version: write.version === undefined ? null : { id: write.version, pages: write.pages ?? '1-3' }, closes: null,
        },
        item: null,
    };
    const answer = await enqueueMaskedIngest(s.db, input);
    assert.ok(answer.ok, JSON.stringify(answer));
}

/** The writer's document's session columns, as stored. */
async function sessionOf(w: World, doc = DOC, owner = w.owner): Promise<{ readonly id: string; readonly known: readonly string[] } | undefined> {
    const [row] = await s.sql<{ session_id: string; session_known: string[] }[]>`SELECT session_id, session_known FROM core.documents
        WHERE project_id = ${w.projectId} AND source_doc = ${doc} AND owner_id = ${owner}`;
    return row === undefined ? undefined : { id: row.session_id, known: row.session_known };
}

/** What a door's first statement reads of a page's session, through the one column every door shares. */
async function read(w: World, page: NamedPage, owner: DocumentOwner = { kind: 'subject', id: w.owner }) {
    const [row] = await s.db.select({ session: sessionColumn(s.db, page, { projectId: w.projectId, clusterId: w.clusterId, owner }, sql`SELECT 1 WHERE false`) })
        .from(sql`(SELECT 1) AS one`);
    return readSession((row?.session ?? null) as SessionRow | null);
}

test('@lesson a document\'s session is minted with its row at its first receipt, the core\'s own and never its version\'s id, kept at every receipt after; another document and another writer\'s each have their own', WAITS, async () => {
    const w = await world();
    await receive(w, { page: 1, version: V, names: [0xa1] });
    const first = await sessionOf(w);
    assert.ok(first !== undefined);
    assert.match(first.id, /^[a-f0-9]{32}$/);
    assert.notEqual(first.id, V, 'never the version\'s id');
    assert.deepEqual(first.known, [idOf(0xa1)], 'the first page\'s name');
    await receive(w, { page: 2, version: V, names: [0xa2] });
    assert.equal((await sessionOf(w))?.id, first.id, 'kept at the next receipt');
    await receive(w, { page: 1, doc: OTHER_DOC, names: [0xa1] });
    const other = await sessionOf(w, OTHER_DOC);
    await s.sql`INSERT INTO core.users (subject) VALUES ('TEST-another-writer') ON CONFLICT DO NOTHING`;
    await receive(w, { page: 1, subject: 'TEST-another-writer' });
    const theirs = await sessionOf(w, DOC, 'TEST-another-writer');
    assert.ok(other !== undefined && theirs !== undefined);
    assert.equal(new Set([first.id, other.id, theirs.id]).size, 3, 'a session a document, a writer\'s');
});

test('@lesson a page\'s names join its session newest last, each once, the oldest dropped past the bound; a page masked before an erasure, an overtaken page and a memory\'s write add none', WAITS, async () => {
    const w = await world();
    const many = Array.from({ length: SESSION_KNOWN_BOUND }, (_, i) => 0x1000 + i);
    await receive(w, { page: 1, names: many, ticket: 10 });
    assert.deepEqual((await sessionOf(w))?.known, many.map(idOf), 'the bound, in the order of their ids');
    // Two new names and one again: the one again moves last, the two oldest go.
    await receive(w, { page: 2, names: [0x10, 0x1000, 0x11], ticket: 20 });
    const merged = (await sessionOf(w))?.known;
    assert.deepEqual(merged, [...many.slice(3).map(idOf), idOf(0x10), idOf(0x11), idOf(0x1000)], 'newest last, each once, within the bound');
    // A page masked under the mark before an erasure that committed since names nothing for the session.
    await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
    await receive(w, { page: 3, names: [0x20], ticket: 30, mark: 0 });
    assert.deepEqual((await sessionOf(w))?.known, merged, 'masked before an erasure: nothing');
    // A page its document overtook, its ticket below the newest version's: nothing either.
    await receive(w, { page: 4, names: [0x21], ticket: 5, mark: 1 });
    assert.deepEqual((await sessionOf(w))?.known, merged, 'overtaken: nothing');
    // The control: a page masked under the mark, received after, adds its name.
    await receive(w, { page: 5, names: [0x22], ticket: 40, mark: 1 });
    assert.deepEqual((await sessionOf(w))?.known.at(-1), idOf(0x22), 'the control');
    // A memory's write is a document of one page, no session of a document's pages.
    await receive(w, { page: 1, names: [0x23], memory: true, mark: 1 });
    const [memory] = await s.sql<{ session_known: string[] }[]>`SELECT session_known FROM core.documents WHERE project_id = ${w.projectId} AND source_doc LIKE 'mem_%'`;
    assert.deepEqual(memory?.session_known, []);
});

test('@lesson a door reads the session of the writer\'s own document: its id, `last` on the page its open version lacks, and its names as the registry holds them, newest first; another\'s document, none', WAITS, async () => {
    const w = await world();
    const page = (n: number, version: string | null = V): NamedPage => ({ sourceDoc: DOC, pageNumber: n, version });
    assert.deepEqual(await read(w, page(1)), { session: null, known: [] }, 'no document yet: masked alone');
    await receive(w, { page: 1, version: V, names: [0xb1, 0xb2] });
    const id = (await sessionOf(w))?.id;
    assert.deepEqual(await read(w, page(2)), { session: { id, last: false }, known: [{ id: idOf(0xb2), type: 'PERSON' }, { id: idOf(0xb1), type: 'PERSON' }] });
    await receive(w, { page: 2, version: V, names: [0xb3] });
    assert.deepEqual((await read(w, page(3))).session, { id, last: true }, 'the page that completes the version open on the document');
    assert.equal((await read(w, page(2))).session?.last, false, 'a page of it counted already');
    assert.equal((await read(w, page(3, 'fedcba98'.repeat(4)))).session?.last, false, 'a page of another version');
    assert.equal((await read(w, page(3, null))).session?.last, false, 'a page sent alone');
    // An identity the registry no longer holds is passed no more, whatever the session kept.
    await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${idOf(0xb1)}`;
    assert.deepEqual((await read(w, page(3))).known.map((k) => k.id), [idOf(0xb3), idOf(0xb2)]);
    assert.deepEqual(await read(w, page(3), { kind: 'subject', id: 'TEST-another-writer' }), { session: null, known: [] }, 'another writer\'s document: none');
});

test('@lesson a key\'s writer the session is read by is the namespace its statement composes from the rows it joins, its app\'s or its minted end user\'s, each its own document; an end user no row of the app holds reads none, a document written under her id or not', WAITS, async () => {
    const w = await world();
    const app = `app_${'c0'.repeat(12)}`;
    const [minted, another, unminted] = [`eu_${'d1'.repeat(12)}`, `eu_${'d2'.repeat(12)}`, `eu_${'d3'.repeat(12)}`];
    await s.sql`INSERT INTO core.apps (app_id, project_id, name, kind, created_by, idempotency_key_digest, request_fingerprint)
        VALUES (${app}, ${w.projectId}, 'TEST app', 'agent', 'TEST-admin', ${hex(32)}, ${hex(32)})`;
    for (const endUser of [minted, another]) {
        await s.sql`INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest) VALUES (${endUser}, ${w.projectId}, ${app}, ${hex(32)})`;
    }
    // A writer's namespace as a row names it: the app's id, or the app's id, a '/' and the end user's. The route asks no page beside an end
    // user (sealedIngestRoute.ts, end_user_with_a_page, before any statement): her namespace here is the statement's composition alone.
    const namespaceOf = (endUser?: string) => (endUser === undefined ? { kind: 'app', id: app } : { kind: 'app_end_user', id: `${app}/${endUser}` });
    for (const endUser of [undefined, minted, unminted]) {
        const namespace = namespaceOf(endUser);
        await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
            VALUES (${w.projectId}, ${w.clusterId}, ${`doc_${hex(16)}`}, ${namespace.kind}, ${namespace.id}, ${DOC}, 1)`;
    }
    const sessions = await s.sql<{ owner_id: string; session_id: string }[]>`SELECT owner_id, session_id FROM core.documents WHERE project_id = ${w.projectId}`;
    const page: NamedPage = { sourceDoc: DOC, pageNumber: 1, version: null };
    const key = { projectId: sql`${w.projectId}::pg_catalog.text`, appId: sql`${app}::pg_catalog.text`, holds: sql`true` };
    // The session as a key's first statement reads it: the end user's row joined by its key, her namespace composed from it.
    const sessionAs = async (endUser: string | undefined) => {
        const named = endUser === undefined ? null : namedEndUser(s.db, endUser, key);
        const select = s.db.select({ session: sessionColumn(s.db, page, { projectId: w.projectId, clusterId: w.clusterId, owner: keyOwner(key.appId, named) }, sql`SELECT 1 WHERE false`) })
            .from(sql`(SELECT 1) AS one`);
        const [row] = await (named === null ? select : select.leftJoin(named.row, named.on));
        return readSession((row?.session ?? null) as SessionRow | null).session?.id;
    };
    const of = (endUser?: string) => sessions.find((r) => r.owner_id === namespaceOf(endUser).id)?.session_id;
    assert.deepEqual([await sessionAs(undefined), await sessionAs(minted)], [of(), of(minted)], 'the app\'s and its minted end user\'s');
    assert.equal(await sessionAs(another), undefined, 'another end user\'s: none');
    assert.equal(await sessionAs(unminted), undefined, 'an id no row of the app holds: none, whatever was written under it');
});
