// The masker's table of events on the central logger's contract: every field a closed kind, so that what a line holds is decided by its kind and no caller can put a word there; a lawful line of each event
// written whole, the permission; the words of a text, a key's bytes and a stranger's event refused and counted, never written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MASKER_REFUSALS } from '../../../../packages/masker-wire/src/index.ts';
import { FILE_REASONS } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { TRACE_ID, type FieldKind } from '../../../../packages/kernel-contract/src/index.ts';
import { CALLS, CALL_FAILURES, CERTIFICATE_REASONS, MASKER_EVENTS, START_REFUSALS } from './events.ts';
import { createMaskerLogger } from './maskerLogger.ts';

const CANARY = 'Zebulon Quixtar';
const KID = 'k'.repeat(43);
const TRACE = 'ab'.repeat(16);

function logger() {
    const lines: string[] = [];
    const writer = createMaskerLogger({ sink: { write: (text: string) => { lines.push(text); } }, now: () => 1_800_000_000_000 });
    return { writer, lines, parsed: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>) };
}

test('a field is a code, an id, a count or a duration, each of a closed set where it is a code: no event of the table holds a free string', () => {
    const kinds = new Set<string>();
    const read = (kind: FieldKind) => {
        kinds.add(kind.kind);
        if (kind.kind === 'code') assert.ok(kind.codes.length >= 2, 'a closed set');
        if (kind.kind === 'id') assert.ok(!kind.grammar.test(CANARY), 'a grammar no word of a text passes');
    };
    for (const fields of Object.values(MASKER_EVENTS)) for (const kind of Object.values(fields)) read(kind as FieldKind);
    assert.deepEqual([...kinds].sort(), ['code', 'count', 'duration', 'id']);
    assert.equal(TRACE_ID.test(TRACE), true);
    assert.ok(CALLS.length === 31 && CALL_FAILURES.length >= 7 && START_REFUSALS.length >= 10 && CERTIFICATE_REASONS.length >= 10);
});

test('the permission: a lawful line of each event is written whole, a request\'s with its trace id', () => {
    const { writer, parsed } = logger();
    writer.process('INFO', 'masker_started', { env: 'prod', port: 4443 });
    writer.process('CRITICAL', 'masker_start_refused', { refusal: 'masker_key_uncertified', use: 'ingress-p256', kid: KID, reason: 'anchor_expired' });
    writer.process('ALERT', 'masker_certificates_failed', { use: 'reply-sign-p256', kid: KID, reason: 'anchor_rollback' });
    writer.process('NOTICE', 'masker_stopped', { why: 'terminated', durationMs: 12.5 });
    writer.process('WARNING', 'masker_peer_refused', { why: 'not_the_core', peers: 3 });
    writer.process('INFO', 'masker_keys_swept', { dropped: 2, opened: 5, cached: 9 });
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: 'ingest_mask', status: 200, durationMs: 3, identities: 4, tier3: 2, forms: 4, pieces: 1, proposed: 3, known: 1, redactedLarge: 0 });
    writer.request(TRACE, 'WARNING', 'masker_call_answered', { call: 'ingest_fingerprint', status: 422, durationMs: 1, refusal: 'envelope_expired' });
    writer.request(TRACE, 'INFO', 'masker_call_answered', {
        call: 'question_mask', status: 200, durationMs: 2, readings: 3, masked: 2, droppedValueWords: 1, droppedSurface: 0, keptHeld: 1, keptSplit: 0, keptNested: 0,
        takenHeld: 2, vocabularyEntries: 120, vocabularyKeys: 9, vocabularyIds: 7, known: 4,
    });
    writer.request(TRACE, 'ERROR', 'masker_call_answered', { call: 'no_route', status: 404, durationMs: 0, failure: 'not_found' });
    writer.request(TRACE, 'INFO', 'masker_call_unanswered', { call: 'epoch_reseal', durationMs: 2 });
    writer.process('INFO', 'masker_edge_started', { port: 8443 });
    writer.request(TRACE, 'WARNING', 'masker_edge_answered', { route: 'edge_ingest', status: 503, problem: 'unavailable', refusal: 'masker_busy', coreCalls: 1, durationMs: 4 });
    const lines = parsed();
    assert.equal(lines.length, 13);
    assert.deepEqual([lines[12]!.route, lines[12]!.problem, lines[12]!.refusal, lines[12]!.coreCalls], ['edge_ingest', 'unavailable', 'masker_busy', 1]);
    assert.deepEqual([lines[8]!.call, lines[8]!.droppedValueWords, lines[8]!.takenHeld, lines[8]!.vocabularyEntries, lines[8]!.vocabularyKeys], ['question_mask', 1, 2, 120, 9]);
    assert.equal(writer.refusals().total, 0);
    assert.equal(lines[6]!['logging.googleapis.com/trace'], TRACE);
    assert.equal(lines[0]!['logging.googleapis.com/trace'], undefined);
    assert.deepEqual([lines[1]!.refusal, lines[1]!.use, lines[1]!.kid, lines[1]!.reason], ['masker_key_uncertified', 'ingress-p256', KID, 'anchor_expired']);
    for (const code of MASKER_REFUSALS) {
        const { writer: w, parsed: p } = logger();
        w.request(TRACE, 'WARNING', 'masker_call_answered', { call: 'ingest_mask', status: 422, refusal: code });
        assert.equal(p()[0]!.refusal, code, 'each of the channel\'s refusals is a code a line holds');
    }
});

test('@lesson a start a file refused names the file by its code and why by the judgment\'s reason: each of FILE_REASONS a reason its line holds, beside the certificates\'', () => {
    for (const reason of FILE_REASONS) {
        const { writer, parsed } = logger();
        writer.process('CRITICAL', 'masker_start_refused', { refusal: 'tls_ca_refused', reason });
        assert.deepEqual([parsed()[0]!.refusal, parsed()[0]!.reason, writer.refusals().total], ['tls_ca_refused', reason, 0], reason);
    }
});

test('the words of a text and a key\'s bytes are refused in whatever field they are handed, and counted; a stranger\'s event writes no name of its', () => {
    const { writer, lines } = logger();
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: CANARY, status: CANARY, durationMs: CANARY, refusal: CANARY, failure: CANARY, identities: CANARY } as never);
    writer.process('INFO', 'masker_start_refused', { refusal: CANARY, kid: CANARY, use: CANARY, reason: CANARY } as never);
    writer.process('INFO', CANARY as never, { [CANARY]: CANARY } as never);
    writer.request(CANARY, 'INFO', 'masker_call_unanswered', { call: 'ingest_mask', [CANARY]: 1 } as never);
    assert.ok(lines.length === 4, 'each line stands, without what was refused');
    assert.ok(!lines.join('').includes('Zebulon') && !lines.join('').includes('Quixtar'), lines.join(''));
    assert.ok(writer.refusals().total >= 12, `counted: ${writer.refusals().total}`);
    // The positive control: the same scan reads a line that holds it.
    assert.ok(`${lines.join('')}${CANARY}`.includes('Zebulon'));
});

// @lesson -- red with no computation in the table (log/events.ts): a compute call's line lost its call's name and its counts, each refused.
test('@lesson a computation\'s line names its call and counts its plan -- its operands, the writes and the earlier results it opened --, never a value', () => {
    const { writer, parsed } = logger();
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: 'compute', status: 200, durationMs: 1, budgetMs: 900, operands: 3, sourceWrites: 1, results: 2 });
    writer.request(TRACE, 'WARNING', 'masker_call_answered', { call: 'compute', status: 422, refusal: 'plan_malformed' });
    assert.deepEqual(parsed().map((l) => [l.call, l.operands, l.sourceWrites, l.results, l.refusal]), [['compute', 3, 1, 2, undefined], ['compute', undefined, undefined, undefined, 'plan_malformed']]);
    assert.equal(writer.refusals().total, 0, 'nothing refused');
});

test('a person\'s erasure\'s lines name each of its five calls and count what each did -- its identities, keys, texts, stretches, surfaces, values, pieces and sessions --, nothing refused', () => {
    const { writer, parsed } = logger();
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: 'erasure_keep', status: 200, durationMs: 1, identities: 5 });
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: 'erasure_handles', status: 200, durationMs: 1, identities: 3, erasureKeys: 2, pieceKeys: 4 });
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: 'erasure_rewrite', status: 200, durationMs: 1, texts: 2, erasureKeys: 1, redacted: 3, pieceKeys: 5 });
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: 'erasure_reseal', status: 200, durationMs: 1, identities: 1, forms: 2, tier3: 1, pieces: 2 });
    writer.request(TRACE, 'INFO', 'masker_call_answered', { call: 'erasure_forget', status: 200, durationMs: 1, sessions: 2 });
    assert.deepEqual(parsed().map((l) => [l.call, l.identities, l.redacted, l.forms, l.sessions]), [
        ['erasure_keep', 5, undefined, undefined, undefined], ['erasure_handles', 3, undefined, undefined, undefined], ['erasure_rewrite', undefined, 3, undefined, undefined],
        ['erasure_reseal', 1, undefined, 2, undefined],
        ['erasure_forget', undefined, undefined, undefined, 2],
    ]);
    assert.equal(writer.refusals().total, 0, 'nothing refused');
});
