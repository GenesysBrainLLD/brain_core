// The core's events and their closed sets (events.ts), and what its lines hold of what their hooks are handed (fields.ts):
// every name the product gives an error is one the set lists, so that no error of the product's is UNLISTED on a line; a
// failure's code reduced to its class, the connection codes by name first; a route's outcome and a job's as their lines hold
// them, never a pointer, a field's name or a node; the core's table one the writer holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { SPACE_WRITE_REFUSALS } from '../../../../packages/kernel-authorization/src/index.ts';
import { code, id, record, type FieldKind, type FieldTable, type IdKind } from '../../../../packages/kernel-contract/src/index.ts';
import { ENDED_STATEMENTS } from '../../../../packages/db/src/index.ts';
import { createLineWriter, mintTraceId } from '../../../../packages/line-writer/src/index.ts';
import { ABANDON_REASONS } from '../../../../packages/surface/src/index.ts';
import { INVALID_REQUEST_REASONS, ISSUE_CODES } from '../http/problem.ts';
import { mintIngestJobId } from '../http/ingestRoute.ts';
import { MEMORY_ID } from '../ingest/contract.ts';
import { STAGE_ENDS } from '../repositories/documentStages.ts';
import { mintDocumentId } from '../repositories/maskedIngest.ts';
import { createCoreLogger } from './coreLogger.ts';
import { CORE_EVENTS, ERROR_NAMES, FAILURES, LINE_IDS, OPERATIONS, REFUSALS, UNAUTHORIZED_REASONS } from './events.ts';
import { answerOutcome, codeClassOf, errorNameOf, failureFields, jobOutcomeFields } from './fields.ts';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

/** Every product module of the core and of the packages: no suite, no module of a testing/ directory, nothing of the masker's. */
function productModules(): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (name === 'node_modules' || name === 'testing' || name === 'python' || name === 'emitted') continue;
            if (statSync(path).isDirectory()) walk(path);
            else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(path);
        }
    };
    walk(join(REPO, 'services/core/src'));
    walk(join(REPO, 'packages'));
    return out;
}

test('every name the product\'s code gives an error is one the closed set lists: no error of the product\'s reaches a line UNLISTED', () => {
    const named = new Map<string, string>();
    for (const path of productModules()) {
        for (const match of readFileSync(path, 'utf8').matchAll(/this\.name = '([A-Za-z]+)'/g)) named.set(match[1], relative(REPO, path));
    }
    // A zero here would be a scan that found nothing: the names this repository is known to give are among the found.
    for (const known of ['SpaceReadFactsFailure', 'ReadRuleDisagreement', 'DeadlineExceeded', 'JobDeadlineExceeded', 'TokenRejected']) {
        assert.ok(named.has(known), `the scan finds ${known}`);
    }
    const listed = new Set<string>(ERROR_NAMES);
    const missing = [...named].filter(([name]) => !listed.has(name)).map(([name, path]) => `${name} (${path})`);
    assert.deepEqual(missing, [], 'named by the product and not listed');
    for (const name of ERROR_NAMES) assert.ok(FAILURES.includes(name), `a failure may be ${name}`);
});

test('a failure\'s code is held as its class: a connection\'s code by its name first, a SQLSTATE by its class, none for none, UNLISTED for anything else', () => {
    const cases: ReadonlyArray<readonly [unknown, string]> = [
        ['EPIPE', 'connection'], ['ECONNREFUSED', 'connection'], ['CONNECTION_CLOSED', 'connection'], ['CONNECT_TIMEOUT', 'connection'],
        ['57014', '57'], ['57P01', '57'], ['08006', '08'], ['40P01', '40'], ['23503', '23'], ['25P02', '25'], ['XX000', 'XX'], ['P0001', 'P0'],
        [null, 'none'], [undefined, 'none'],
        ['EPERM', 'unlisted'], ['MAX_PARAMETERS_EXCEEDED', 'unlisted'], ['72000', 'unlisted'], ['5701', 'unlisted'], ['merger', 'unlisted'], [57014, 'unlisted'],
    ];
    for (const [given, expected] of cases) assert.equal(codeClassOf(given), expected, String(given));
    assert.deepEqual(failureFields('SpaceReadFactsFailure', '57014'), { failure: 'SpaceReadFactsFailure', codeClass: '57', transient: true });
    assert.deepEqual(failureFields('PostgresError', '42501'), { failure: 'PostgresError', codeClass: '42', transient: false });
    assert.deepEqual(failureFields('merger', 'merger'), { failure: 'unlisted', codeClass: 'unlisted', transient: false });
    assert.equal(errorNameOf(new RangeError('a secret')), 'RangeError');
    assert.equal(errorNameOf(Object.assign(new Error('x'), { name: 'merger' })), 'unlisted');
    assert.equal(errorNameOf('a thrown string'), 'string');
});

test('a route\'s outcome as its line holds it: a code as its class, a failure\'s and a throw\'s name within their sets; and a job\'s, never a pointer, a field\'s name or a node', () => {
    assert.deepEqual(answerOutcome({ failure: 'SpaceReadFactsFailure', code: '57014' }), { failure: 'SpaceReadFactsFailure', codeClass: '57', transient: true });
    assert.deepEqual(answerOutcome({ refusal: 'space_not_found', code: '23503' }), { refusal: 'space_not_found', codeClass: '23', transient: false });
    assert.deepEqual(answerOutcome({ thrown: 'merger', failure: 'merger' }), { thrown: 'unlisted', failure: 'unlisted' });
    assert.deepEqual(answerOutcome({ jobId: 'job_x', rows: 2 }), { jobId: 'job_x', rows: 2 }, 'the rest as it is, for the writer to hold');
    assert.deepEqual(jobOutcomeFields({ reason: 'invalid_request', paths: ['/source/merger', '/text'] }), { reason: 'invalid_request', paths: 2 });
    assert.deepEqual(jobOutcomeFields({ reason: 'unsupported_field', field: 'merger' }), { reason: 'unsupported_field' });
    assert.deepEqual(jobOutcomeFields({ written: 4, redactedLarge: 2 }), { written: 4, redactedLarge: 2 });
    // @lesson -- the count of the records a third stage dropped is never thrown away: its line holds it, as its job's outcome does.
    assert.deepEqual(jobOutcomeFields({ written: 4, recordsDropped: 2 }), { written: 4, recordsDropped: 2 });
    assert.deepEqual(jobOutcomeFields({ written: 0, unchanged: 'older_version' }), { written: 0 }, 'why a page was left as it was is the job\'s row\'s, not its line\'s');
    assert.deepEqual(jobOutcomeFields({ failure: 'PostgresError', code: '40P01' }), { failure: 'PostgresError', codeClass: '40', transient: true });
    assert.equal(jobOutcomeFields(undefined), undefined);
    // A memory's id is the client's: an outcome that held one would keep its reason alone, and the line is found by its job's id.
    assert.deepEqual(jobOutcomeFields({ reason: 'credential_revoked', memoryId: Buffer.from('TEST SECRET 1234').toString('hex') }), { reason: 'credential_revoked' });
});

test('@lesson the reasons a stage\'s job ends refused or abandoned with reach its attempt\'s line as themselves -- the contract\'s, the write gate\'s, the key\'s, a page masked before an erasure or before a veto, the abandonments --; any one of them taken out of the set is refused', () => {
    /** How many fields the core's writer refused of an attempt's line whose job ended with `reason`, under `events`. */
    const refusedOf = (events: typeof CORE_EVENTS, reason: string): number => {
        const writer = createLineWriter({ events, sink: { write: () => {} } });
        writer.process('NOTICE', 'job_attempt_ended', { jobId: `job_${'5e'.repeat(16)}`, attempt: 1, state: 'refused', durationMs: 1, outcome: jobOutcomeFields({ reason }) } as never);
        return writer.refusals().total;
    };
    const reasons = ['invalid_request', 'unsupported_field', 'credential_revoked', ...SPACE_WRITE_REFUSALS, STAGE_ENDS.erased.reason, STAGE_ENDS.vetoed.reason, ...ABANDON_REASONS];
    for (const reason of reasons) {
        assert.equal(refusedOf(CORE_EVENTS, reason), 0, `${reason}: refused by the core's own table`);
        // The control: the same line under a set less this one reason is refused, so the zero above reads the set.
        const outcome = CORE_EVENTS.job_attempt_ended.outcome as unknown as { fields: Record<string, unknown> };
        const set = (outcome.fields.reason as { codes: readonly string[] }).codes.filter((r) => r !== reason);
        const less = { ...CORE_EVENTS, job_attempt_ended: { ...CORE_EVENTS.job_attempt_ended, outcome: record({ ...outcome.fields, reason: code(set) } as never) } };
        assert.equal(refusedOf(less as typeof CORE_EVENTS, reason), 1, `${reason}: the set less it`);
    }
});

/** Every field of kind id in a table, by its path, records walked into. */
function idFields(table: FieldTable, path: string): Array<{ readonly path: string; readonly kind: IdKind }> {
    const out: Array<{ readonly path: string; readonly kind: IdKind }> = [];
    for (const [name, kind] of Object.entries(table) as Array<[string, FieldKind]>) {
        if (kind.kind === 'id') out.push({ path: `${path}.${name}`, kind });
        else if (kind.kind === 'record') out.push(...idFields(kind.fields, `${path}.${name}`));
    }
    return out;
}

/** The id fields of a table of events that are none of LINE_IDS, by their paths: the ids a line may hold are those. */
function idsOutsideTheList(events: Readonly<Record<string, FieldTable>>): string[] {
    const listed = new Set<IdKind>(Object.values(LINE_IDS));
    return Object.entries(events).flatMap(([event, fields]) => idFields(fields, event)).filter((f) => !listed.has(f.kind)).map((f) => f.path);
}

test('the ids a line holds are a closed list, each minted by the server: a field holding an id the client mints is red', () => {
    // The list, closed: another id is a change to this test, where its minter is said. The fourth, a document's, is minted by the
    // route's statement at the document's first receipt (maskedIngest.ts, mintDocumentId); the fifth, an audit line's, by the database.
    assert.deepEqual(Object.keys(LINE_IDS), ['job', 'key', 'session', 'document', 'audit']);
    // Every id field of the core's table is one of the list's, by identity: a grammar written at the field, even the same
    // one, is not the list's. A zero here would be a walk that found nothing: the eight known fields are among the found.
    const found = Object.entries(CORE_EVENTS).flatMap(([event, fields]) => idFields(fields, event)).map((f) => f.path).sort();
    assert.deepEqual(found, [
        'http_answered.caller.key',
        'http_answered.outcome.documentId', 'http_answered.outcome.jobId', 'http_answered.outcome.keyId', 'http_answered.outcome.minted', 'http_answered.outcome.released',
        'job_attempt_ended.documentId', 'job_attempt_ended.jobId',
    ]);
    assert.deepEqual(idsOutsideTheList(CORE_EVENTS), []);
    // The law's own control: a field holding a memory's id, the client's, is found.
    const withAClientId = { ...CORE_EVENTS, job_attempt_ended: { ...CORE_EVENTS.job_attempt_ended, memoryId: id(MEMORY_ID) } };
    assert.deepEqual(idsOutsideTheList(withAClientId), ['job_attempt_ended.memoryId']);
    // Each of the list is the server's: a job's id is the route's mint, a session's its row's default; neither grammar
    // takes a memory's id, the 32 hex characters a client chooses.
    const clientMinted = Buffer.from('TEST SECRET 1234').toString('hex');
    assert.ok(MEMORY_ID.test(clientMinted));
    assert.ok(LINE_IDS.job.grammar.test(mintIngestJobId()));
    assert.ok(LINE_IDS.session.grammar.test(randomUUID()));
    assert.ok(LINE_IDS.document.grammar.test(mintDocumentId()));
    // The session's id is its row's default, as the DDL the schema emits writes it (gate 15 holds the two one); a document's, the
    // grammar its row's CHECK holds.
    const ddl = readFileSync(join(REPO, 'services/core/db/ddl.sql'), 'utf8');
    assert.match(ddl, /CREATE TABLE "core"\."authentication_sessions" \(\n {4}"session_id" uuid NOT NULL DEFAULT \(pg_catalog\.gen_random_uuid\(\)\),\n/);
    const checked = /CONSTRAINT "documents_document_id_chk" CHECK \(document_id ~ '([^']+)'\)/.exec(ddl)?.[1];
    assert.ok(checked !== undefined, 'the document id\'s CHECK, in the DDL');
    for (const text of [mintDocumentId(), 'pdf_0123456789abcdef', clientMinted, `doc_${clientMinted.toUpperCase()}`]) {
        assert.equal(LINE_IDS.document.grammar.test(text), new RegExp(checked!).test(text), text);
    }
    for (const kind of Object.values(LINE_IDS)) assert.equal(kind.grammar.test(clientMinted), false, kind.grammar.source);
});

test('@lesson a page\'s answer line and its stages\' attempt lines name its document by the core\'s id, with the version and the stage: written whole; a PDF\'s id or a memory\'s, the client\'s, refused in the document\'s field, by its path', () => {
    /** The paths the core's writer refused of a 202's line and of an attempt's line, each naming `documentId`. */
    const refusedOf = (documentId: string): string[] => {
        const writer = createLineWriter({ events: CORE_EVENTS, sink: { write: () => {} } });
        writer.request(mintTraceId(), 'INFO', 'http_answered', {
            plane: 'core', operation: 'ingestMemory', method: 'POST', status: 202, durationMs: 1, written: true, outcome: { jobId: mintIngestJobId(), documentId, version: 0, overtaken: true },
        } as never);
        writer.process('INFO', 'job_attempt_ended', { jobId: mintIngestJobId(), documentId, version: 2, stage: 3, attempt: 1, state: 'succeeded', durationMs: 1 } as never);
        return [...writer.refusals().byPath.keys()].sort();
    };
    assert.deepEqual(refusedOf(mintDocumentId()), [], 'the core\'s id, a version and a stage');
    for (const theirs of ['pdf_0123456789abcdef', Buffer.from('TEST SECRET 1234').toString('hex')]) {
        assert.deepEqual(refusedOf(theirs), ['http_answered.outcome.documentId', 'job_attempt_ended.documentId'], theirs);
    }
});

test('@lesson an ended write\'s answer line says how its statement ended on the server, a word of the database client\'s closed set: each written whole, another refused by its path', () => {
    const refusedOf = (settled: string): string[] => {
        const writer = createLineWriter({ events: CORE_EVENTS, sink: { write: () => {} } });
        writer.request(mintTraceId(), 'WARNING', 'http_answered', {
            plane: 'core', operation: 'internalIngestMasked', method: 'POST', status: 503, durationMs: 1, written: false,
            outcome: { failure: 'IngestJobFailure', codeClass: '57', transient: true, settled },
        } as never);
        return [...writer.refusals().byPath.keys()].sort();
    };
    for (const settled of ENDED_STATEMENTS) assert.deepEqual(refusedOf(settled), [], settled);
    for (const word of ['committed', 'TEST']) assert.deepEqual(refusedOf(word), ['http_answered.outcome.settled'], word);
});

test('the core\'s table is one the writer holds, its sets the owners\' with the reasons of a 401 and the boundary\'s codes', () => {
    assert.doesNotThrow(() => createCoreLogger({ sink: { write: () => {} } }));
    assert.ok(Object.keys(CORE_EVENTS).length > 0);
    for (const operation of ['internalEdgeAdmit', 'internalIngestMasked', 'getJob', 'createSession', 'no_route']) assert.ok(OPERATIONS.includes(operation), operation);
    for (const reason of ['subject_not_admitted', 'subject_state_unavailable', 'exchange_abandoned', 'subject_barred', 'expired', 'no_bearer']) {
        assert.ok((UNAUTHORIZED_REASONS as readonly string[]).includes(reason), reason);
    }
    for (const refusal of ['not_found', 'no_host', 'project_not_found', 'space_rekeying', 'invalid_body', 'idempotency_key_reused']) assert.ok(REFUSALS.includes(refusal), refusal);
});

test('@lesson every reason an invalid_request names reaches its line as itself, from the one definition the closed set reads; any one of them taken out of the set is refused', () => {
    /** How many fields the core's writer refused of an answer's line whose outcome names `refusal`, under `events`. */
    const refusedOf = (events: typeof CORE_EVENTS, refusal: string): number => {
        const writer = createLineWriter({ events, sink: { write: () => {} } });
        writer.request(randomUUID().replaceAll('-', ''), 'WARNING', 'http_answered', {
            plane: 'core', operation: 'ingestMemory', method: 'POST', status: 400, durationMs: 1, written: true, problem: 'invalid_request', outcome: answerOutcome({ refusal }),
        } as never);
        return writer.refusals().total;
    };
    assert.ok(INVALID_REQUEST_REASONS.length > ISSUE_CODES.length && ISSUE_CODES.includes('end_user_of_a_key'));
    for (const reason of INVALID_REQUEST_REASONS) {
        assert.equal(refusedOf(CORE_EVENTS, reason), 0, `${reason}: refused by the core's own table`);
        // The control, in the same run: the same line under a set less this one reason is refused, so the zero above reads the set.
        const less = { ...CORE_EVENTS, http_answered: { ...CORE_EVENTS.http_answered, outcome: record({ refusal: code(REFUSALS.filter((r) => r !== reason)) }) } };
        assert.equal(refusedOf(less as typeof CORE_EVENTS, reason), 1, `${reason}: the set less it`);
    }
});
