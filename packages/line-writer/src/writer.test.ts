// The central logger's writer and its contract (packages/kernel-contract/src/logger.ts), on a table of this suite's: a
// line in Cloud Logging's shape, its timestamp the clock it is given; no free string in any line, whatever field, name or
// position it is handed in, each refusal counted and the line written without it; and a writer that never throws -- a
// sink, a field or a clock that throws is counted, never passed on to the hook that called it. And the id an answer names its request by
// (requestId.ts), which leads to its line, and what answers a request that Node's own parser refused, on a connection of this suite's: the
// doors themselves are their servers' suites' (services/core/src/http/server.test.ts, tools/edge/edgeIngest.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNT, DURATION, FLAG, TRACE_ID, code, held, id, record } from '../../kernel-contract/src/index.ts';
import { REQUEST_ID_HEADER, answerUnread, requestIdOf, type UnreadConnection } from './requestId.ts';
import { createLineWriter, mintTraceId } from './writer.ts';

/** One word of a query, in lower case: a check of a code's shape alone takes it. */
const QUERY = 'merger';

const TABLE = Object.freeze({
    probe: Object.freeze({
        reason: code(['no_bearer', 'malformed_bearer']),
        jobId: id(/^job_[a-f0-9]{32}$/),
        rows: COUNT,
        took: DURATION,
        partial: FLAG,
        outcome: record({ refusal: code(['not_found']), rows: COUNT }),
    }),
    other: Object.freeze({ rows: COUNT }),
});

const JOB = `job_${'ab'.repeat(16)}`;
const TRACE = 'c'.repeat(32);

/** A writer of TABLE on a sink this suite reads, its clock an instant of the suite's. */
function writer(now: () => number = () => 1_761_739_200_123.25) {
    const lines: string[] = [];
    const logger = createLineWriter({ events: TABLE, sink: { write: (text: string) => { lines.push(text); } }, now });
    return { logger, lines, parsed: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>) };
}

test('a line is one JSON object in Cloud Logging\'s shape: its severity, its event as its message, a request\'s trace id, the timestamp of the clock it is given, then its fields in the table\'s order', () => {
    const { logger, lines, parsed } = writer();
    logger.request(TRACE, 'WARNING', 'probe', { outcome: { rows: 2, refusal: 'not_found' }, rows: 3, reason: 'no_bearer', jobId: JOB, took: 1.5, partial: false });
    logger.process('INFO', 'other', { rows: 0 });
    assert.equal(lines.length, 2);
    assert.ok(lines.every((line) => line.endsWith('\n') && !line.slice(0, -1).includes('\n')), 'one line each');
    assert.deepEqual(Object.keys(parsed()[0]), ['severity', 'message', 'logging.googleapis.com/trace', 'timestamp', 'reason', 'jobId', 'rows', 'took', 'partial', 'outcome']);
    assert.deepEqual(parsed()[0], {
        severity: 'WARNING', message: 'probe', 'logging.googleapis.com/trace': TRACE, timestamp: { seconds: 1_761_739_200, nanos: 123_250_000 },
        reason: 'no_bearer', jobId: JOB, rows: 3, took: 1.5, partial: false, outcome: { refusal: 'not_found', rows: 2 },
    });
    assert.deepEqual(parsed()[1], { severity: 'INFO', message: 'other', timestamp: { seconds: 1_761_739_200, nanos: 123_250_000 }, rows: 0 }, 'a process line has no trace id');
    assert.equal(logger.refusals().total, 0);
});

test('no free string enters a line, in whatever field, name or position it is given: each refused and counted, the line written without it; the same positions with lawful values are written as given', () => {
    const { logger, lines, parsed } = writer();
    // The control: every position of the table, lawful, written as given.
    const lawful = { reason: 'malformed_bearer', jobId: JOB, rows: 1, took: 0, partial: true, outcome: { refusal: 'not_found', rows: 0 } } as const;
    logger.request(TRACE, 'INFO', 'probe', lawful);
    const { severity, message, timestamp, ...fields } = parsed()[0];
    assert.deepEqual([severity, message, parsed()[0]['logging.googleapis.com/trace'], typeof timestamp], ['INFO', 'probe', TRACE, 'object']);
    delete (fields as Record<string, unknown>)['logging.googleapis.com/trace'];
    assert.deepEqual(fields, lawful, 'the lawful line, whole');
    assert.equal(logger.refusals().total, 0, 'nothing refused of it');

    // The query's text in each position, a line each: what each line holds instead, and what each refusal is counted as.
    const cases: ReadonlyArray<readonly [what: string, write: () => void, holds: Record<string, unknown>, refused: readonly string[]]> = [
        ['a code', () => logger.request(TRACE, 'INFO', 'probe', { reason: QUERY as 'no_bearer' }), { reason: 'unlisted' }, ['probe.reason']],
        ['an id', () => logger.request(TRACE, 'INFO', 'probe', { jobId: QUERY }), {}, ['probe.jobId']],
        ['an id with the text after a lawful one', () => logger.request(TRACE, 'INFO', 'probe', { jobId: `${JOB}\n${QUERY}` }), {}, ['probe.jobId']],
        ['a count', () => logger.request(TRACE, 'INFO', 'probe', { rows: QUERY as unknown as number }), {}, ['probe.rows']],
        ['a duration', () => logger.request(TRACE, 'INFO', 'probe', { took: QUERY as unknown as number }), {}, ['probe.took']],
        ['a flag', () => logger.request(TRACE, 'INFO', 'probe', { partial: QUERY as unknown as boolean }), {}, ['probe.partial']],
        ['a name of a record', () => logger.request(TRACE, 'INFO', 'probe', { outcome: { [QUERY]: 'not_found' } as never }), { outcome: {} }, ['probe.outcome.unlisted']],
        ['a code of a record', () => logger.request(TRACE, 'INFO', 'probe', { outcome: { refusal: QUERY as 'not_found' } }), { outcome: { refusal: 'unlisted' } }, ['probe.outcome.refusal']],
        ['a field\'s name', () => logger.request(TRACE, 'INFO', 'probe', { [QUERY]: 'not_found' } as never), {}, ['probe.unlisted']],
        ['the fields themselves', () => logger.request(TRACE, 'INFO', 'probe', QUERY as never), {}, ['probe']],
        ['an event', () => logger.request(TRACE, 'INFO', QUERY as 'probe', { rows: 1 }), {}, ['unlisted']],
        ['a severity', () => logger.request(TRACE, QUERY as 'INFO', 'probe', {}), {}, ['probe.severity']],
        ['a trace id', () => logger.request(QUERY, 'INFO', 'probe', {}), {}, ['probe.trace']],
    ];
    for (const [what, write, holds, refused] of cases) {
        const before = logger.refusals();
        write();
        const line = parsed().at(-1) as Record<string, unknown>;
        assert.ok(!lines.at(-1)?.includes(QUERY), `${what}: the text is in no line: ${lines.at(-1)}`);
        const { severity: s, message: m, timestamp: t, refused: count, ...rest } = line;
        delete (rest as Record<string, unknown>)['logging.googleapis.com/trace'];
        assert.deepEqual(rest, holds, `${what}: what the line holds`);
        assert.equal(count, refused.length, `${what}: the line counts its refusals`);
        const after = logger.refusals();
        assert.equal(after.total - before.total, refused.length, `${what}: counted`);
        for (const path of refused) assert.equal((after.byPath.get(path) ?? 0) - (before.byPath.get(path) ?? 0), 1, `${what}: counted as ${path}`);
        assert.ok([...after.byPath.keys()].every((path) => !path.includes(QUERY)), `${what}: no refusal is counted by the text`);
        void s; void m; void t;
    }
    assert.ok(lines.every((line) => !line.includes(QUERY)));
});

test('a count is a whole number from zero, a duration a finite number from zero, a flag a boolean: anything else is refused', () => {
    const { logger, parsed } = writer();
    for (const rows of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, '3', null, true]) {
        logger.request(TRACE, 'INFO', 'probe', { rows: rows as number });
        assert.equal(parsed().at(-1)?.rows, undefined, String(rows));
    }
    for (const took of [-0.5, Number.NaN, Number.POSITIVE_INFINITY, '1', null]) {
        logger.request(TRACE, 'INFO', 'probe', { took: took as number });
        assert.equal(parsed().at(-1)?.took, undefined, String(took));
    }
    for (const partial of [0, 1, 'true', null]) {
        logger.request(TRACE, 'INFO', 'probe', { partial: partial as unknown as boolean });
        assert.equal(parsed().at(-1)?.partial, undefined, String(partial));
    }
    assert.equal(logger.refusals().byPath.get('probe.rows'), 8);
    assert.equal(logger.refusals().byPath.get('probe.took'), 5);
    assert.equal(logger.refusals().byPath.get('probe.partial'), 4);
    logger.request(TRACE, 'INFO', 'probe', { rows: 0, took: 0, partial: false });
    assert.deepEqual([parsed().at(-1)?.rows, parsed().at(-1)?.took, parsed().at(-1)?.partial], [0, 0, false], 'the bounds themselves are lawful');
});

test('the writer never throws: a sink, a field or a clock that throws is counted, and the caller goes on', () => {
    const broken = createLineWriter({ events: TABLE, sink: { write: () => { throw new Error('EPIPE'); } }, now: () => 0 });
    broken.process('INFO', 'other', { rows: 1 });
    assert.equal(broken.unwritten(), 1, 'a sink that throws: the line is lost, and counted');

    const { logger, lines } = writer();
    const throwing = Object.defineProperty({}, 'rows', { enumerable: true, get: () => { throw new Error(QUERY); } });
    logger.process('INFO', 'other', throwing as never);
    assert.deepEqual([lines.length, logger.unwritten(), logger.refusals().byPath.get('other.unreadable')], [0, 1, 1], 'a field that throws: no line, counted');

    const clockless = writer(() => { throw new Error('the clock'); });
    clockless.logger.process('INFO', 'other', { rows: 1 });
    assert.deepEqual([clockless.lines.length, clockless.logger.refusals().byPath.get('other.unreadable')], [0, 1], 'a clock that throws');

    const nowhere = writer(() => Number.NaN);
    nowhere.logger.process('INFO', 'other', { rows: 1 });
    assert.deepEqual(nowhere.parsed(), [{ severity: 'INFO', message: 'other', rows: 1, refused: 1 }], 'a clock that gives no instant: the line, without its timestamp');
});

test('a table the writer cannot hold is refused at construction: a field named as the line\'s own, an event that is no code, an id\'s grammar that is not anchored or is stateful', () => {
    for (const name of ['severity', 'message', 'logging.googleapis.com/trace', 'timestamp', 'refused']) {
        assert.throws(() => createLineWriter({ events: { probe: { [name]: COUNT } } }), TypeError, name);
    }
    for (const event of ['unlisted', 'Probe', 'probe-line', '']) assert.throws(() => createLineWriter({ events: { [event]: {} } }), TypeError, event);
    for (const grammar of [/job_[a-f0-9]{32}$/, /^job_[a-f0-9]{32}/, /^job_[a-f0-9]{32}$/g, /^job_[a-f0-9]{32}$/y,
        /^job_[a-f0-9]{32}$/m, /^job_[a-f0-9]{32}$/s, /^job_[a-f0-9]{1,32}\$/]) assert.throws(() => id(grammar), TypeError, String(grammar));
    // The permission: the flags that change no anchoring, and an escaped backslash before the anchor.
    for (const grammar of [/^job_[a-f0-9]{32}$/i, /^job_[a-f0-9]{32}$/u, /^job\\$/]) assert.doesNotThrow(() => id(grammar), String(grammar));
});

test('an id is held to the whole value, whatever its grammar\'s alternatives: no second line, no tail of free text', () => {
    const job = `job_${'ab'.repeat(16)}`;
    const alternated = id(/^job_[a-f0-9]{32}|key_[a-f0-9]{24}$/);
    for (const value of [`${job}\nMARKER-7f3a a query\'s text`, `${job} MARKER-7f3a`, `MARKER-7f3a key_${'ab'.repeat(12)}`]) {
        assert.equal(held(alternated, value, 'probe').value, undefined, JSON.stringify(value));
    }
    // The permission: each alternative, whole.
    assert.equal(held(alternated, job, 'probe').value, job);
    assert.equal(held(alternated, `key_${'ab'.repeat(12)}`, 'probe').value, `key_${'ab'.repeat(12)}`);
});

test('a trace id is 16 bytes of a CSPRNG in lowercase hex, another at each mint', () => {
    const minted = Array.from({ length: 64 }, () => mintTraceId());
    assert.ok(minted.every((one) => TRACE_ID.test(one)), minted.join(' '));
    assert.equal(new Set(minted).size, minted.length);
});

/** A request's trace, whose first digits its answer names it by. */
const REQUEST = '0123456789abcdef'.repeat(2);

test('an id is the form a client of the first release takes, req_ and 24 lowercase hex, and the first digits of its trace', () => {
    assert.equal(requestIdOf(REQUEST), 'req_0123456789abcdef01234567');
});

// @lesson -- red with a connection that failed taken for a request, or an answer written behind another (requestId.ts, answerUnread): a line for
// nobody, or bytes that garble what a client is reading.
test('@lesson what Node\'s parser refuses is answered with its status and its id, and its line asked once; a connection that failed is none, and behind an answer on its way nothing is written; the connection ends whichever it is', () => {
    const asked = (code: string, over: { readonly writable?: boolean; readonly answering?: { readonly headersSent: boolean; readonly id?: string } } = {}) => {
        const written: string[] = [];
        const lines: Array<readonly [string, number]> = [];
        let ended = 0;
        const answering = over.answering === undefined ? null : { headersSent: over.answering.headersSent, getHeader: (name: string) => (name === REQUEST_ID_HEADER ? over.answering?.id : undefined) };
        const connection = { writable: over.writable ?? true, _httpMessage: answering, write: (bytes: string) => { written.push(bytes); }, destroy: () => { ended += 1; } };
        answerUnread(Object.assign(new Error('TEST'), { code }), connection as unknown as UnreadConnection, (traceId, status) => { lines.push([requestIdOf(traceId), status]); });
        assert.equal(ended, 1, code);
        return { status: written.map((bytes) => bytes.split(' ')[1]), id: /^GB-Request-Id: (.*)\r$/mu.exec(written[0] ?? '')?.[1], lines };
    };
    for (const [code, status] of [['HPE_INVALID_METHOD', 400], ['HPE_HEADER_OVERFLOW', 431], ['HPE_CHUNK_EXTENSIONS_OVERFLOW', 413], ['ERR_HTTP_REQUEST_TIMEOUT', 408]] as const) {
        const { status: said, id, lines } = asked(code);
        assert.match(id!, /^req_[0-9a-f]{24}$/u);
        assert.deepEqual([said, lines], [[String(status)], [[id, status]]], code);
    }
    // A handshake or a connection that failed, which are no request; one that takes nothing any more; an answer on its way.
    for (const over of [{ code: 'ECONNRESET' }, { code: 'ERR_SSL_HTTP_REQUEST' }, { code: 'HPE_INVALID_METHOD', writable: false }, { code: 'HPE_INVALID_METHOD', answering: { headersSent: true } }]) {
        assert.deepEqual(asked(over.code, over), { status: [], id: undefined, lines: [] }, JSON.stringify(over));
    }
    // A request its route has, not answered yet: under the id its answer names since it arrived, its line the route's.
    assert.deepEqual(asked('HPE_INVALID_CHUNK_SIZE', { answering: { headersSent: false, id: requestIdOf(REQUEST) } }), { status: ['400'], id: requestIdOf(REQUEST), lines: [] });
});
