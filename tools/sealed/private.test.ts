// The computation's tool (services/core/src/answer/private.ts) on the real path, the masker's own `compute` on mTLS: a register of lots in
// two editions, each page ingested through the sealed route and committed by the worker, its amounts Tier 3 tags of its page's write; a
// question that asks an answer, its continuation the request's. Then non-interference at the core: the same calls -- every operation, the
// lines as rows, chains over the handles, and a requester that chooses each call from the last reply's bytes, 200 of them -- in two
// worlds whose writes hold the same tags with other values, one past its family's cap, the pages' dictionaries sealed again under them by
// the TEST custody in pieces of the same lengths, every reply's bytes the same, no sealed result in one; and the instrument's controls, a
// reply that carries a filter's rows, the selection's size or the lengths of the values the writes hold, seen, and one that tells the
// writes' pieces and their bytes, the same. Every name and figure is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import { TIER3_TAG, type QuestionMaskAnswer, type SealedResult, type WireWrap } from '../../packages/masker-wire/src/index.ts';
import type { PrivateDeps, ResultLedger } from '../../services/core/src/answer/contract.ts';
import { privateTool } from '../../services/core/src/answer/private.ts';
import { chosenReplies, firstDifference, replyBytes, type Tool } from '../../services/core/src/answer/testing/interference.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { dictionariesOf, otherValues, selectedBy, useDictionaries, valueIn } from './testing/otherValues.ts';
import { PROJECT, SEARCH_TARGET, SPACE, SUBJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 180_000 };
/** The register's two editions, each a page: amounts the detectors take, a plain number, a negative in brackets. */
const EDITIONS = [
    ['The register of lots of the year.', 'Lot | Buyer | Value', 'Lot 1 | Quarry Hall | $100.00', 'Lot 2 | Quarry Hall | $900.00',
        'Lot 3 | Quarry Hall | $250.00', 'Lot 4 | Quarry Hall | 1,250'].join('\n'),
    ['The register of the next year.', 'Lot | Buyer | Amount', 'Lot 3 | Quarry Hall | $40.00', 'Lot 5 | Quarry Hall | ($75.00)',
        'Lot 6 | Quarry Hall | $3,000.00'].join('\n'),
];
/** The other world's values under the same tags: other numbers, other orders, a zero, a surface of no number, one past its family's cap, second so that an amount takes it. */
const OTHER_VALUES = ['$9,000.00', `$${'1'.repeat(70)}.00`, '$1.00', '$0.00', 'no figure at all', '$7.50', '(£2.5 million)', '$12%'];

type World = { readonly world: SealedWorld; readonly deps: PrivateDeps; readonly pages: ReadonlyArray<{ readonly ns: string; readonly family: string }> };

/** A request's ledger, as the agent keeps one. */
function ledgerOf(): ResultLedger {
    const results = new Map<string, SealedResult>();
    return { results, writes: new Map(), documents: new Map(), lines: new Map(), next: () => results.size + 1 };
}

/** The world: the register ingested and committed, a question that asks an answer masked, the request's dependencies read off the stores. */
async function withTheRegister(t: TestContext): Promise<World> {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const session = await world.signIn();
    for (const page of EDITIONS) assert.equal((await world.ingest(session, page)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3 * EDITIONS.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    let asked: QuestionMaskAnswer | null = null;
    world.hooks.onQuestion = (_request, answer) => { asked = answer; };
    const envelope = await world.seal(session.bearer, { question: 'Which lots were sold for more than $500.00?', spaces: [SPACE], want: 'answer' },
        { operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk as never });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    assert.ok(asked !== null, 'the question was masked');
    const answer = asked as QuestionMaskAnswer;
    const [cluster] = await world.h.scratch.sql<Array<{ current_epoch: number }>>`SELECT current_epoch FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const epochKeys = (await world.h.scratch.sql<Array<{ purpose: number; cluster_id: string; counter: number; key_id: string; ciphertext: Buffer }>>`
        SELECT purpose, cluster_id, counter, key_id, ciphertext FROM core.enclave_wraps
        WHERE project_id = ${PROJECT} AND scope = ${SPACE} AND purpose = 2 AND counter = ${cluster!.current_epoch} ORDER BY key_id`)
        .map((w): WireWrap => ({ purpose: 2, space: w.cluster_id, counter: w.counter, kid: w.key_id, blob: Buffer.from(w.ciphertext).toString('base64url') }));
    const questionTags = answer.masked.match(new RegExp(TIER3_TAG.source.slice(1, -1), 'g')) ?? [];
    const pages = await world.h.scratch.sql<Array<{ ns: string; family: string }>>`
        SELECT DISTINCT p.tier3_ns AS ns, f.memory_id AS family FROM core.passages p JOIN core.family_tier3_dictionaries f ON f.project_id = p.project_id AND f.ns = p.tier3_ns
        WHERE p.project_id = ${PROJECT} AND p.tier3_ns IS NOT NULL ORDER BY 1`;
    assert.equal(pages.length, EDITIONS.length, 'each page its write');
    const deps: PrivateDeps = {
        db: world.h.database.db, read: { reader: { kind: 'subject', subject: SUBJECT }, scope: { projectId: PROJECT, clusterIds: [SPACE] } },
        day: new Date().toISOString().slice(0, 10), workspace: PROJECT,
        continuation: answer.continuation, questionNamespace: questionTags.length === 0 ? null : TIER3_TAG.exec(questionTags[0]!)![1]!,
        sealing: { currentEpoch: cluster!.current_epoch, epochKeys }, masker: world.channel, signal: new AbortController().signal, budgetMs: () => 15_000,
    };
    return { world, deps, pages };
}

/** A tool of one request: its ledger fresh, the world's dependencies; `variant` adds to each reply what a leak would carry. */
function toolOf(w: World, variant?: (reply: unknown, ledger: ResultLedger) => unknown): Tool {
    const ledger = ledgerOf();
    return async (call) => {
        const reply = await privateTool(w.deps, ledger, call);
        return variant === undefined ? reply : variant(reply, ledger);
    };
}

/** The calls of a request, each built from the handles the replies before it gave: every operation, over table lines and chained. */
const STEPS: Array<(h: readonly string[], q: string | null) => unknown> = [
    () => ({ op: 'sum', rows: { value: ['Value', 'Amount'] } }),
    (_, q) => ({ op: 'filter', rows: { value: ['Value', 'Amount'] }, cmp: 'gt', threshold: q ?? '500' }),
    (h) => ({ op: 'count', rows: h[1] }),
    (h) => ({ op: 'top', rows: h[1], n: 1 }),
    (h) => ({ op: 'sum', rows: h[3] }),
    () => ({ op: 'mean', rows: { value: -1 } }),
    () => ({ op: 'argmax', rows: { value: ['Value', 'Amount'], distinct: 'Lot' } }),
    () => ({ op: 'argmin', rows: { value: ['Value', 'Amount'] } }),
    (h) => ({ op: 'sort', rows: h[1], order: 'asc' }),
    () => ({ op: 'bottom', rows: { value: ['Value', 'Amount'] }, n: 2 }),
    (h) => ({ op: 'compare', a: h[0], cmp: 'gt', b: '1000' }),
    (h) => ({ op: 'choose', condition: h[h.length - 1], when_true: h[0], when_false: h[4] }),
    () => ({ op: 'match', left: { value: 'Value' }, right: { value: 'Amount' } }),
    (h) => ({ op: 'difference', values: [h[0], h[4]] }),
    (h) => ({ op: 'ratio', values: [h[0], h[4]] }),
    (h) => ({ op: 'percent_change', values: [h[4], h[0]] }),
    (h) => ({ op: 'product', values: [h[0], '2'] }),
    (h) => ({ op: 'abs', values: [h[0]] }),
    () => ({ op: 'count', rows: { value: 'Amount' } }),
    () => ({ op: 'sum', values: ['1', 2] }),
];

/** The replies to STEPS, in order, each step's handles those the replies before it gave. */
async function stepsOf(tool: Tool, question: string | null): Promise<string[]> {
    const replies: string[] = [];
    const handles: string[] = [];
    for (const step of STEPS) {
        const bytes = await replyBytes(tool, step(handles, question));
        replies.push(bytes);
        const result = (JSON.parse(bytes.startsWith('thrown') ? '{}' : bytes) as { result?: string }).result;
        if (result !== undefined) handles.push(result);
    }
    return replies;
}

test('@lesson non-interference at the core, on the masker\'s own compute: two worlds of other values under the same tags, every operation and chain, every reply\'s bytes the same', WAITS, async (t) => {
    const w = await withTheRegister(t);
    const question = w.deps.questionNamespace === null ? null : `[AMOUNT_${w.deps.questionNamespace}_1]`;
    const ingested = await dictionariesOf(w.world);
    const other = await otherValues(w.world, OTHER_VALUES);
    await useDictionaries(w.world, ingested);
    const a = await stepsOf(toolOf(w), question);
    await useDictionaries(w.world, other);
    const b = await stepsOf(toolOf(w), question);
    assert.equal(firstDifference(a, b), -1, `the replies part at step ${firstDifference(a, b)}: ${a[firstDifference(a, b)]} / ${b[firstDifference(a, b)]}`);
    assert.ok(a.filter((reply) => reply.includes('"result"')).length >= 15, `the masker answered: ${a.join('\n')}`);
    for (const reply of a) assert.equal(/"sealed"/.test(reply), false, reply);
});

test('@lesson non-interference at the core, on the masker\'s own compute: a requester that chooses each call from the last reply\'s bytes makes the same 200 calls in both worlds', WAITS, async (t) => {
    const w = await withTheRegister(t);
    const ingested = await dictionariesOf(w.world);
    const other = await otherValues(w.world, OTHER_VALUES);
    const tags = (await w.world.h.scratch.sql<Array<{ cells: string[] }>>`SELECT cells FROM core.table_lines WHERE project_id = ${PROJECT}`)
        .flatMap((row) => row.cells).filter((cell) => /\[AMOUNT_/.test(cell)).map((cell) => cell.replace(/^\((.*)\)$/, '-$1'));
    const menu = (draw: () => number, handles: readonly string[]) => {
        const pick = <T>(xs: readonly T[]): T => xs[Math.floor(draw() * xs.length)]!;
        const operand = () => pick([...tags, '250', ...(handles.length > 0 ? [pick(handles)] : [])]);
        const rows = () => pick<unknown>([{ value: ['Value', 'Amount'] }, { value: -1, distinct: 'Lot' }, { value: 'Value' }, ...(handles.length > 0 ? [pick(handles)] : [])]);
        return pick([
            () => ({ op: pick(['sum', 'mean', 'min', 'max', 'product', 'difference']), values: [operand(), operand()] }),
            () => ({ op: pick(['ratio', 'percent_change']), values: [operand(), operand()] }),
            () => ({ op: pick(['count', 'sum', 'mean', 'min', 'max']), rows: rows() }),
            () => ({ op: 'filter', rows: rows(), cmp: pick(['gt', 'gte', 'lt', 'lte', 'eq', 'ne']), threshold: operand() }),
            () => ({ op: pick(['top', 'bottom']), rows: rows(), n: 1 + Math.floor(draw() * 3) }),
            () => ({ op: pick(['argmax', 'argmin']), rows: rows() }),
            () => ({ op: 'sort', rows: rows(), order: pick(['asc', 'desc']) }),
            () => ({ op: 'compare', a: operand(), cmp: pick(['gt', 'lt', 'eq']), b: operand() }),
            () => ({ op: 'match', left: rows(), right: rows() }),
            () => ({ op: 'choose', condition: pick([...handles, 'x']), when_true: pick([...handles, 'x']), when_false: pick([...handles, 'x']) }),
        ])();
    };
    await useDictionaries(w.world, ingested);
    const a = await chosenReplies(toolOf(w), menu, 200, 20261120);
    await useDictionaries(w.world, other);
    const b = await chosenReplies(toolOf(w), menu, 200, 20261120);
    assert.equal(firstDifference(a.replies, b.replies), -1, `the replies part at step ${firstDifference(a.replies, b.replies)}`);
    assert.deepEqual(a.calls, b.calls);
    assert.ok(a.replies.filter((reply) => reply.includes('"result"')).length >= 60, 'the masker answered most of them');
});

// The positive controls: a variant of the tool whose reply carries what the TEST custody opens -- a result's rows, the selection's size,
// or the lengths of the values the writes hold -- parts the two worlds, so the instrument above sees a channel where one is. What the
// core holds of the writes, their pieces and their bytes, parts nothing: one shape, one length.
test('@lesson the instrument sees the channel: a reply that carries a filter\'s rows, one that adds the selection\'s size, and one that tells the lengths of the values the writes hold differ between the two worlds; one that tells the writes\' pieces and their bytes does not', WAITS, async (t) => {
    const w = await withTheRegister(t);
    const ingested = await dictionariesOf(w.world);
    const other = await otherValues(w.world, OTHER_VALUES);
    const amounts = (await w.world.h.scratch.sql<Array<{ cells: string[] }>>`SELECT cells FROM core.table_lines WHERE project_id = ${PROJECT}`)
        .flatMap((row) => row.cells).flatMap((cell) => cell.match(/\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/gu) ?? []);
    const carrying = (what: 'rows' | 'size' | 'lengths' | 'pieces') => async (reply: unknown, ledger: ResultLedger) => {
        const result = (reply as { result?: string }).result;
        if (result === undefined) return reply;
        if (what === 'pieces') {
            const [stored] = await w.world.h.scratch.sql<Array<{ pieces: number; bytes: number }>>`
                SELECT count(*)::int AS pieces, sum(octet_length(ciphertext))::int AS bytes FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT}`;
            return { ...(reply as object), pieces: stored!.pieces, bytes: stored!.bytes };
        }
        if (what === 'lengths') {
            const map = await dictionariesOf(w.world);
            return { ...(reply as object), lengths: await Promise.all(amounts.map(async (tag) => (await valueIn(w.world, map, tag))?.length ?? null)) };
        }
        const selected = selectedBy(w.world, ledger.results.get(result)!);
        if (selected === null) return reply;
        return { ...(reply as object), ...(what === 'rows' ? { rows: selected } : { selected: selected.length }) };
    };
    const parted = async (what: 'rows' | 'size' | 'lengths' | 'pieces') => {
        await useDictionaries(w.world, ingested);
        const x = await stepsOf(toolOf(w, carrying(what)), null);
        await useDictionaries(w.world, other);
        const y = await stepsOf(toolOf(w, carrying(what)), null);
        return firstDifference(x, y);
    };
    assert.ok(amounts.length >= 6, `the lines' amounts, each edition's tagged ones: ${amounts.join(' ')}`);
    for (const what of ['rows', 'size', 'lengths'] as const) assert.notEqual(await parted(what), -1, `the variant that carries the ${what} is seen`);
    assert.equal(await parted('pieces'), -1, 'the writes\' pieces and their bytes, the same in both worlds');
});
