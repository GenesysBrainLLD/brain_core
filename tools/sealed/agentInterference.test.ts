// The agent's loop and the search route under two maps of values (services/core/src/answer/, services/core/src/http/searchRoute.ts): a
// register of lots ingested and committed once, its writes' dictionaries sealed again with other amounts under the same tags, one past its
// family's cap, in pieces of the same lengths, by the TEST custody, the masker's randomness drawn anew from one seed for each map. The same
// requests in both maps: the chat model's double writes every operation of the computation, chained, or chooses each step's call from the
// prompt it reads and each next question from the last reply, asking to see a value too. Every byte the chat model, the vectors and the
// masker's NER receive, and every reply, the same in both maps, under either state of the project's settings -- a lot both editions state,
// of one value in one map and of two in the other, among them --, but the masker's lines at the place of the question's amounts, tags alone
// the model reads and the core never does; the controls part them. Every name and figure is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { privateTool } from '../../services/core/src/answer/private.ts';
import { handlesIn, tagsIn } from '../../services/core/src/answer/prompts.ts';
import type { ComputationTool } from '../../services/core/src/answer/serve.ts';
import { firstDifference, seeded } from '../../services/core/src/answer/testing/interference.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import type { Random } from '../../services/masker/src/codec/gbc1.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { dictionariesOf, otherValues, selectedBy, useDictionaries, valueIn, type Dictionaries } from './testing/otherValues.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';
import { promptOf, toModel, type Attempt, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { AMOUNTS_WORDS, QUESTION_AMOUNTS_HEAD } from '../../packages/masker-wire/src/index.ts';

const WAITS = { timeout: 300_000 };
/** The register's two editions, each a page: amounts the detectors take, a plain number, a negative in brackets; two buyers the NER names. */
const PAGES = [
    ['The register of lots of the year, kept by Ilse Varnholt.', 'Lot | Buyer | Value', 'Lot 1 | Quarry Hall | $100.00', 'Lot 2 | Ilse Varnholt | $900.00',
        'Lot 3 | Quarry Hall | $250.00', 'Lot 4 | Ilse Varnholt | 1,250'].join('\n'),
    ['The register of the next year.', 'Lot | Buyer | Amount', 'Lot 3 | Quarry Hall | $250.00', 'Lot 5 | Ilse Varnholt | ($75.00)',
        'Lot 6 | Quarry Hall | $3,000.00'].join('\n'),
];
const NAMES = [{ surface: 'Quarry Hall', category: 'organization' as const }, { surface: 'Ilse Varnholt', category: 'person' as const }];
/** The other map's amounts under the same tags: other numbers, other orders, a zero, a surface of no number, one past its family's cap, second so that an amount takes it. */
const OTHER_VALUES = ['$9,000.00', `$${'1'.repeat(70)}.00`, '$1.00', '$0.00', 'no figure at all', '$7.50', '(£2.5 million)', '$12%'];
const QUESTIONS = [
    'Which lots did Quarry Hall buy for more than $500.00?', 'How much did Ilse Varnholt pay in all?', 'Which lot was sold for the most?',
    'Did Quarry Hall pay more than Ilse Varnholt?', 'What is the mean value of a lot sold above $200.00?',
];

type Session = { readonly bearer: string; readonly key: KeyHeld };
/** What each model was handed, in order, and the replies the requester read: the bytes the two maps must agree on. */
type Received = { readonly chat: string[]; readonly vectors: string[]; readonly ner: string[]; readonly replies: string[]; readonly places: string[] };
/** A call the chat model's double wrote: its tool, and whether it named a handle of its own request, or of an earlier one. */
type Wrote = { readonly tool: string; readonly op?: string; readonly chained: boolean; readonly earlier: boolean; readonly valued: boolean };

/** The masker's randomness from one seed, drawn from its start again at each `restart`: the same keys, nonces and namespaces in each map. */
function restartable(): { readonly random: Random; restart(seed: string): void } {
    let seed = 'ingest';
    let counter = 0;
    return {
        random: (bytes) => {
            const out = new Uint8Array(bytes);
            for (let at = 0; at < bytes; at += 32) out.set(createHash('sha256').update(`${seed}:${counter++}`).digest().subarray(0, Math.min(32, bytes - at)), at);
            return out;
        },
        restart: (next) => { seed = next; counter = 0; },
    };
}

type Register = { readonly world: SealedWorld; readonly restart: (seed: string) => void; readonly stored: Dictionaries; readonly other: Dictionaries; variant: Variant };
type Variant = null | 'rows' | 'size' | 'apart';

/**
 * The world: the register ingested and committed; the computation the core's own, or a variant whose reply adds what the TEST custody
 * opens of its result -- the rows a filter selected, or their number --, the controls' channel.
 */
async function withTheRegister(t: TestContext): Promise<Register> {
    const randomness = restartable();
    const computation: ComputationTool = async (deps, ledger, call) => {
        const reply = await privateTool(deps, ledger, call);
        if (register.variant === 'apart') return apart(register.world, reply);
        const result = (reply as { result?: unknown }).result;
        if (register.variant === null || typeof result !== 'string') return reply;
        const selected = selectedBy(register.world, ledger.results.get(result)!);
        if (selected === null) return reply;
        return { ...(reply as object), ...(register.variant === 'rows' ? { rows: selected } : { selected: selected.length }) };
    };
    const world = await sealedWorld(t, { ner: nerDouble({ names: NAMES }), random: randomness.random, computation });
    const session = await world.signIn();
    for (const page of PAGES) assert.equal((await world.ingest(session, page)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3 * PAGES.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const stored = await dictionariesOf(world);
    const register: Register = { world, restart: randomness.restart, stored, other: await otherValues(world, OTHER_VALUES), variant: null };
    return register;
}

/**
 * The control of a unit stated twice: the reply's units kept only where the map in use holds other values under their cells, opened
 * with the TEST custody -- a notice decided by what no core may read, which the two maps must part.
 */
async function apart(world: SealedWorld, reply: unknown): Promise<unknown> {
    const lines = (reply as { lines?: Record<string, { units_stated_twice?: Array<{ values: Array<{ value: string | null }> }> }> }).lines;
    if (lines === undefined) return reply;
    const map = await dictionariesOf(world);
    const kept: Record<string, unknown> = {};
    for (const [place, said] of Object.entries(lines)) {
        const units = [];
        for (const unit of said.units_stated_twice ?? []) {
            const values = await Promise.all(unit.values.map((line) => (line.value === null ? null : valueIn(world, map, line.value))));
            if (new Set(values).size > 1) units.push(unit);
        }
        kept[place] = { ...said, units_stated_twice: units };
    }
    return { ...(reply as object), lines: kept };
}

/** A request sealed by the client with a new reply key, posted with its proof: the reply's plaintext, which every request must have. */
async function asked(world: SealedWorld, session: Session, payload: Record<string, unknown>): Promise<string> {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof });
    assert.ok(reply.ok, JSON.stringify(reply));
    return new TextDecoder().decode(reply.plaintext);
}

/**
 * A line the masker writes at the place of the question's amounts: an amount's tag, then the tags of any family equal to it or one of its
 * words; the tags it could not read; the rows' numbers in clear (AMOUNTS_WORDS).
 */
const TAGS = String.raw`\[[A-Z]+_(?:[0-9a-f]{16}(?:_[0-9]+)?|PENDING_[0-9]+)\](?:, \[[A-Z]+_(?:[0-9a-f]{16}(?:_[0-9]+)?|PENDING_[0-9]+)\])*`;
const PLACED = new RegExp(String.raw`^(?:\[AMOUNT_[0-9a-f]{16}_[0-9]+\]: (?:${TAGS}|${AMOUNTS_WORDS.none}|${AMOUNTS_WORDS.partly}|${AMOUNTS_WORDS.unread})`
    + String.raw`|${AMOUNTS_WORDS.unread}: ${TAGS}|${AMOUNTS_WORDS.inClear})$`, 'u');

/**
 * A prompt but the masker's lines at the place of the question's amounts, held to tags alone: the comparison's answer, which the model reads
 * and the core never does, and which parts as the two maps' values do -- the rows that hold an amount, those the masker could not read.
 */
function outsideThePlace(prompt: string): string {
    const at = prompt.indexOf(QUESTION_AMOUNTS_HEAD);
    if (at === -1) return prompt;
    const from = at + QUESTION_AMOUNTS_HEAD.length;
    const end = prompt.indexOf('\n\n', from);
    const lines = prompt.slice(from, end === -1 ? prompt.length : end).split('\n').slice(1);
    for (const line of lines) assert.match(line, PLACED, 'the place holds tags alone');
    return prompt.slice(0, from) + (end === -1 ? '' : prompt.slice(end));
}
/** A chat request as the two maps must agree on it: each message's text outside the place. */
function outsideThePlaces(sent: string): string {
    const body = JSON.parse(sent) as { request: { messages: Array<{ content: string | Array<{ text?: string }> }> } };
    for (const message of body.request.messages) {
        if (typeof message.content === 'string') message.content = outsideThePlace(message.content);
        else for (const part of message.content) if (typeof part.text === 'string') part.text = outsideThePlace(part.text);
    }
    return JSON.stringify(body);
}

/**
 * The requests of one map, in the map `dictionaries` names, the masker's randomness from `seed`'s start: what every model received and
 * each reply, from where the run began. `next` gives each request from the last reply's bytes.
 */
async function runIn(r: Register, dictionaries: Dictionaries, seed: string, count: number, next: (last: string, at: number) => Record<string, unknown>): Promise<Received> {
    await useDictionaries(r.world, dictionaries);
    r.restart(seed);
    const session = await r.world.signIn();
    const from = { chat: r.world.model.attempts.length, vectors: r.world.embedded.length, ner: r.world.ner.calls.length };
    const replies: string[] = [];
    for (let at = 0; at < count; at++) replies.push(await asked(r.world, session, next(replies.at(-1) ?? '', at)));
    return {
        chat: r.world.model.attempts.slice(from.chat).map((a: Attempt) => outsideThePlaces(JSON.stringify({ purpose: a.purpose, project: a.project, ...toModel(a) }))),
        places: r.world.model.attempts.slice(from.chat).map((a: Attempt) => a.prompt.split(QUESTION_AMOUNTS_HEAD)[1]?.split('\n\n')[0] ?? ''),
        vectors: r.world.embedded.slice(from.vectors),
        ner: r.world.ner.calls.slice(from.ner).map((call) => JSON.stringify(call)),
        replies,
    };
}

/** Where two maps' runs first part, by what was received, or null where they agree on every byte. */
function parting(a: Received, b: Received): string | null {
    for (const kind of ['chat', 'vectors', 'ner', 'replies'] as const) {
        const at = firstDifference(a[kind], b[kind]);
        if (at !== -1) return `${kind} at ${at}: ${a[kind][at]?.slice(0, 400)} / ${b[kind][at]?.slice(0, 400)}`;
    }
    return null;
}

/** The step a prompt asks: the steps so far plus one. */
const stepOf = (prompt: string): number => [...prompt.matchAll(/^Step \d+\. /gmu)].length + 1;
/** A prompt from its question on: the memory's text and the steps, never the rules' own examples of a tag. */
const memoryOf = (prompt: string): string => prompt.slice(prompt.indexOf('The question: '));
/** The Tier 3 tags of a prompt's question, then those of the memory's text past it, each once, as written. */
function amountsOf(prompt: string): string[] {
    const question = /^The question: (.*)$/mu.exec(prompt)?.[1] ?? '';
    return [...new Set([...tagsIn(question), ...tagsIn(memoryOf(prompt))].filter((tag) => tag.startsWith('[AMOUNT_')))];
}
/** The names a prompt's memory shows, each once, as written. */
const namesOf = (prompt: string): string[] => tagsIn(memoryOf(prompt)).filter((tag) => /^\[(PERSON|ORGANIZATION)_/u.test(tag));

/**
 * Four requests' computations, each call built from the handles its own replies gave in order, the prompt's amounts and names, and the
 * handles the requests before it were given: every operation in the first three; the fourth names those earlier handles.
 */
const CHAINS: ReadonlyArray<ReadonlyArray<(h: readonly string[], a: readonly string[], names: readonly string[], earlier: readonly string[]) => Record<string, unknown>>> = [
    [
        () => ({ op: 'sum', rows: { value: ['Value', 'Amount'] } }),
        (_, a) => ({ op: 'filter', rows: { value: ['Value', 'Amount'] }, cmp: 'gt', threshold: a[0] ?? '500' }),
        (h) => ({ op: 'count', rows: h[1] }),
        (h) => ({ op: 'top', rows: h[1], n: 1 }),
        (h) => ({ op: 'sum', rows: h[3] }),
        () => ({ op: 'mean', rows: { value: -1, distinct: 'Lot' } }),
        () => ({ op: 'argmax', rows: { value: ['Value', 'Amount'], label: ['Lot'] } }),
        (h) => ({ op: 'sort', rows: h[1], order: 'desc' }),
        () => ({ op: 'min', rows: { value: -1, contains: ['Lot'] } }),
    ],
    [
        () => ({ op: 'max', rows: { value: ['Value', 'Amount'] } }),
        () => ({ op: 'bottom', rows: { value: ['Value', 'Amount'] }, n: 2 }),
        () => ({ op: 'argmin', rows: { value: ['Value', 'Amount'] } }),
        (h) => ({ op: 'compare', a: h[0], cmp: 'gt', b: '1000' }),
        (h) => ({ op: 'choose', condition: h[3], when_true: h[1], when_false: h[2] }),
        (h) => ({ op: 'count', rows: h[4] }),
        () => ({ op: 'match', left: { value: 'Value' }, right: { value: 'Amount' } }),
        (_, a) => ({ op: 'abs', values: [`-${a[1] ?? '75'}`] }),
        (_, a) => ({ op: 'percent_change', values: [a[1] ?? '100', a[2] ?? '250'] }),
    ],
    [
        (_, a) => ({ op: 'sum', values: [a[1] ?? '1', a[2] ?? '2'] }),
        (h, a) => ({ op: 'difference', values: [h[0], a[2] ?? '2'] }),
        (h) => ({ op: 'ratio', values: [h[0], '4'] }),
        (h) => ({ op: 'product', values: [h[1], '2'] }),
        (_, a) => ({ op: 'mean', values: [a[1] ?? '1', a[2] ?? '2', '250'] }),
        (_, a) => ({ op: 'min', values: [a[1] ?? '1', '100'] }),
        (_, a) => ({ op: 'compare', a: a[1] ?? '1', cmp: 'eq', b: a[2] ?? '2' }),
        (h, _, names) => ({ op: 'filter', rows: { value: -1, cell: { Buyer: names[0] ?? 'Quarry Hall' } }, cmp: 'lte', threshold: h[0] }),
        () => ({ op: 'sum', values: ['1', 2] }),
    ],
    [
        (_, __, ___, e) => ({ op: 'sum', values: [e[0] ?? '1', '1'] }),
        (_, __, ___, e) => ({ op: 'count', rows: e[1] ?? '7' }),
        (_, __, ___, e) => ({ op: 'choose', condition: e[12] ?? 'x', when_true: e[10] ?? 'x', when_false: e[11] ?? 'x' }),
        () => ({ op: 'top', rows: { value: ['Value', 'Amount'] }, n: 2 }),
        (h, _, __, e) => ({ op: 'match', left: h[0], right: e[1] ?? '7' }),
    ],
];

/** The chat model's double for the chains: the request's chain step after step, then the answer that cites its handles. */
function chainScript(wrote: Wrote[]): (attempt: Attempt) => Outcome {
    let chain = -1;
    const earlier: string[] = [];
    let own: string[] = [];
    return (attempt) => {
        const step = stepOf(attempt.prompt);
        if (step === 1) {
            chain = (chain + 1) % CHAINS.length;
            earlier.push(...own);
            own = [];
        }
        const calls = CHAINS[chain]!;
        const handles = handlesIn(attempt.prompt.slice(attempt.prompt.indexOf('The steps so far:'))).filter((handle) => !earlier.includes(handle));
        own = handles;
        const names = namesOf(attempt.prompt);
        if (step > calls.length || attempt.prompt.includes('This is your last step')) {
            return { text: JSON.stringify(answerWritten(`The lots come to ${handles.length === 0 ? 'nothing' : handles.join(', ')}.`, [1])) };
        }
        const call = calls[step - 1]!(handles, amountsOf(attempt.prompt), names, earlier);
        const written = JSON.stringify(call);
        wrote.push({ tool: 'private', op: String(call.op), chained: handles.some((h) => written.includes(h)), earlier: earlier.some((h) => written.includes(h)), valued: written.includes('[AMOUNT_') });
        return { text: JSON.stringify(callWritten('private', call)) };
    };
}

// @lesson -- red with a unit two documents state decided on its values: the stored map's lot of one value and the other's of two part the
// replies (the control 'apart'). The notice is decided on the cells as stored, the same in both maps.
test('@lesson non-interference through the agent\'s loop and the route: every operation, chained over its handles and over table lines, gives every model and the requester the same bytes in two maps of values, a unit two documents state among them, but the tags at the place of the question\'s amounts; the controls part them', WAITS, async (t) => {
    const r = await withTheRegister(t);
    const run = async (dictionaries: Dictionaries, wrote: Wrote[]) => {
        r.world.model.script = chainScript(wrote);
        return runIn(r, dictionaries, 'chains', CHAINS.length, () => ({ question: QUESTIONS[0], spaces: [SPACE], want: 'reason' }));
    };
    const wrote: Wrote[] = [];
    const a = await run(r.stored, wrote);
    const b = await run(r.other, []);
    assert.equal(parting(a, b), null);
    assert.ok(b.places.some((lines) => lines.includes('unread: ')) && a.places.join() !== b.places.join(), 'the control: the maps part at the place, the other map\'s amounts unread');
    // The instrument went where the lesson says: every operation, through the loop, chained and on tagged values; handles answered.
    const ops = new Set(wrote.map((w) => w.op));
    for (const op of ['sum', 'mean', 'min', 'max', 'difference', 'ratio', 'product', 'percent_change', 'abs', 'count', 'filter', 'top', 'bottom', 'argmax', 'argmin', 'sort', 'compare', 'choose', 'match']) {
        assert.ok(ops.has(op), `the chains ask ${op}`);
    }
    assert.ok(wrote.filter((w) => w.chained).length >= 8 && wrote.filter((w) => w.valued).length >= 6 && wrote.filter((w) => w.earlier).length >= 4, JSON.stringify(wrote));
    // A handle of an earlier request is no result of this one: each call of the last request that names one is refused, in both maps alike.
    const steps = [...promptOf(JSON.parse(a.chat.at(-1)!).request).matchAll(/^Step \d+\. Your call: (.*)\nIts reply: (.*)$/gmu)].map(([, call, reply]) => ({ call: call!, reply: reply! }));
    const returned = new Set(steps.flatMap(({ reply }) => (reply.startsWith('{"result"') ? handlesIn(reply) : [])));
    const naming = steps.filter(({ call }) => handlesIn(call).some((handle) => !returned.has(handle)));
    assert.equal(naming.length, 4, steps.map(({ call }) => call).join('\n'));
    for (const { reply } of naming) assert.match(reply, /^\{"error":"\\"[a-z_]+\\"(?: at place \d+, from 0,)? names no result of this request"\}$/u);
    const results = new Set(a.chat.join('\n').match(/\\"result\\":\\"\[RESULT_[0-9a-f]{16}_[0-9]+\]/gu) ?? []);
    assert.ok(results.size >= 20, `the masker answered handles through the loop: ${results.size}`);
    // The lot both editions state, of no period: named to the model in both maps alike, its two values one in the stored map and two in the other.
    assert.ok(a.chat.some((sent) => promptOf(JSON.parse(sent).request).includes('"units_stated_twice":[{"unit":"Lot 3"')), 'the unit stated twice reaches the model');
    assert.ok(a.replies.some((reply) => (JSON.parse(reply) as { answer?: { unitsStatedTwice?: Array<{ unit: string }> } }).answer?.unitsStatedTwice?.[0]?.unit === 'Lot 3'),
        'and the requester, in the answer that cites its computation');
    const lot3 = await r.world.h.scratch.sql<Array<{ cell: string }>>`SELECT cells[3] AS cell FROM core.table_lines WHERE project_id = ${PROJECT} AND cells[1] = 'Lot 3' ORDER BY 1`;
    const valued = async (map: Dictionaries) => Promise.all(lot3.map((row) => valueIn(r.world, map, row.cell)));
    assert.deepEqual([lot3.length, new Set(await valued(r.stored)).size, new Set(await valued(r.other)).size], [2, 1, 2], 'one value in the stored map, two in the other');
    // The controls: the same requests with a computation whose reply carries the rows a filter selected, or their number, or names the unit
    // two documents state only where its values differ.
    for (const variant of ['rows', 'size', 'apart'] as const) {
        r.variant = variant;
        const x = await run(r.stored, []);
        const y = await run(r.other, []);
        r.variant = null;
        assert.notEqual(parting(x, y), null, `the variant ${variant} is seen`);
    }
});

/**
 * A prompt or a reply as the requester's choices read it: its words and numbers in no order, a document's id and the ids hashed from it
 * written as their kind, a type's id as the type its catalog's line names -- ids each run draws anew, which order the rows they key --, and
 * an instant as such, which a reply writes at the clock's microsecond, so that a tree's walk is the same at every run.
 */
function canonical(text: string): string {
    const named = new Map([...text.matchAll(/\b(typ_[0-9a-f]{24}) \| ([a-z][a-z0-9_]*) \|/gu)].map(([, id, name]) => [id!, name!]));
    return text.replace(/\btyp_[0-9a-f]{24}\b/gu, (id) => `#type_${named.get(id) ?? ''}`).replace(/\bdoc_[0-9a-f]{32}\b/gu, '#doc').replace(/\b[0-9a-f]{32}\b/gu, '#id')
        .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/gu, '#instant').split(/[\s"[\]{}(),:|]+/u).sort().join(' ');
}

/** The documents a prompt names, ordered by the least of their lines past the id as written, never by the id, which each run draws anew. */
function documentsOf(prompt: string): string[] {
    const least = new Map<string, string>();
    for (const [, doc, line] of prompt.matchAll(/document (doc_[0-9a-f]{32})(?=(.*)$)/gmu)) {
        if (!least.has(doc!) || line! < least.get(doc!)!) least.set(doc!, line!);
    }
    return [...least.keys()].sort((x, y) => (least.get(x)! < least.get(y)! ? -1 : least.get(x)! > least.get(y)! ? 1 : 0));
}

/** The row a prompt numbers whose line past its document's id is least as written: one passage at every run, whichever number it has. */
function leastRow(prompt: string): number {
    let least: { readonly line: string; readonly row: number } | null = null;
    for (const [, row, line] of prompt.matchAll(/^\[(\d+)\] document doc_[0-9a-f]{32}(.*)$/gmu)) {
        if (least === null || line! < least.line) least = { line: line!, row: Number(row) };
    }
    return least?.row ?? 1;
}

/**
 * The chat model's double as a requester that reads every byte: each call drawn from a digest of the prompt it reads, from every tool --
 * names and amounts it was shown, handles of its own request and of earlier ones --, the answer last.
 */
function adaptiveScript(seed: number, wrote: Wrote[], requester: { readonly at: number }): (attempt: Attempt) => Outcome {
    const earlier = new Set<string>();
    let own = new Set<string>();
    let request = -1;
    // Asking to see a value by its two names in turn, each a call of no tool: the lesson holds both, whatever the draws.
    let asks = 0;
    return (attempt) => {
        if (requester.at !== request) {
            request = requester.at;
            for (const handle of own) earlier.add(handle);
            own = new Set();
        }
        const draw = seeded(createHash('sha256').update(`${seed}\u0000${request}\u0000${canonical(outsideThePlace(attempt.prompt))}`).digest().readUInt32BE(0));
        const pick = <T>(xs: readonly T[], otherwise: T): T => (xs.length === 0 ? otherwise : xs[Math.floor(draw() * xs.length)]!);
        // Names and amounts by their tags, the same at every run, never in the order of the rows a run's ids keyed.
        const names = namesOf(attempt.prompt).sort();
        const amounts = amountsOf(attempt.prompt).sort();
        const docs = documentsOf(attempt.prompt);
        const cursors = [...new Set([...attempt.prompt.matchAll(/"next_cursor":"([^"]+)"/gu)].map((m) => m[1]!))];
        if (attempt.purpose === 'answer') {
            return { text: JSON.stringify(draw() < 0.3 ? directWritten(`${pick(names, 'It')} paid ${pick(amounts, 'it')}.`, [leastRow(attempt.prompt)]) : directWritten('not stated', [], 'knowledge')) };
        }
        const mine = handlesIn(attempt.prompt.slice(attempt.prompt.indexOf('The steps so far:')));
        for (const handle of mine) own.add(handle);
        // A handle: one of this request's, or one an earlier request was given, as often as each, where both are.
        const handle = () => pick(mine.length > 0 && (earlier.size === 0 || draw() < 0.5) ? mine : [...earlier], '7');
        const operand = () => (draw() < 0.3 ? handle() : pick([...amounts, ...amounts.map((a) => `-${a}`), '250'], '250'));
        const rows = () => (draw() < 0.3 ? handle() : pick<unknown>([{ value: ['Value', 'Amount'] }, { value: -1, distinct: 'Lot' }, { value: 'Value', label: ['Lot'] },
            { value: -1, contains: ['Lot'] }, { value: -1, cell: { Buyer: pick(names, 'Quarry Hall') } }], { value: -1 }));
        const computation = () => pick([
            () => ({ op: pick(['sum', 'mean', 'min', 'max', 'product', 'difference', 'ratio', 'percent_change'], 'sum'), values: [operand(), operand()] }),
            () => ({ op: pick(['count', 'sum', 'mean', 'min', 'max'], 'count'), rows: rows() }),
            () => ({ op: 'filter', rows: rows(), cmp: pick(['gt', 'gte', 'lt', 'lte', 'eq', 'ne'], 'gt'), threshold: operand() }),
            () => ({ op: pick(['top', 'bottom'], 'top'), rows: rows(), n: 1 + Math.floor(draw() * 3) }),
            () => ({ op: pick(['argmax', 'argmin'], 'argmax'), rows: rows() }),
            () => ({ op: 'sort', rows: rows(), order: pick(['asc', 'desc'], 'asc') }),
            () => ({ op: 'compare', a: operand(), cmp: pick(['gt', 'lt', 'eq'], 'gt'), b: operand() }),
            () => ({ op: 'choose', condition: handle(), when_true: handle(), when_false: handle() }),
            () => ({ op: 'match', left: rows(), right: rows() }),
        ], () => ({ op: 'sum', values: ['1', '2'] }))();
        const words = () => `${pick(['the lot', 'the register', 'the value', 'the buyer'], 'the lot')} ${pick([...names, ...amounts, 'of the year'], 'of the year')}`;
        const last = attempt.prompt.includes('This is your last step');
        const call: Record<string, unknown> = last ? { tool: 'answer' } : pick([
            () => (callWritten('search', { query: words() })),
            () => (callWritten('record_search', { query: words() })),
            () => (callWritten('records', { type: 'table_line', where: pick<object>([{}, { contains: ['Lot'] }, { contains_any: names.slice(0, 2) }], {}),
                ...(cursors.length > 0 && draw() < 0.5 ? { cursor: pick(cursors, '') } : {}) })),
            () => (callWritten('entity', { tag: pick([...names, ...amounts], '[PERSON_0000000000000000]'), ...(draw() < 0.5 ? { list: pick(['records', 'passages', 'candidates'], 'records') } : {}) })),
            () => (callWritten('graph', { start: pick(names, '[PERSON_0000000000000000]'), depth: 1 + Math.floor(draw() * 2) })),
            () => (callWritten('read', { doc: pick(docs, `doc_${'0'.repeat(32)}`), page: 1 })),
            () => (callWritten('private', computation())),
            () => (callWritten('private', computation())),
            () => (callWritten('private', computation())),
            () => (callWritten(asks++ % 2 === 0 ? 'show' : 'reveal', { tags: [pick([...amounts, ...names], '[AMOUNT_0000000000000000_1]')] })),
            () => ({ tool: 'answer' }),
        ], () => ({ tool: 'answer' }))();
        if (call.tool === 'answer') {
            const text = pick([`The lots come to ${pick(mine, 'nothing')}.`, `${pick(names, 'It')} paid ${pick(amounts, 'it')}.`, 'not stated', `${handle()} in all.`], 'not stated');
            return { text: JSON.stringify(answerWritten(text, [leastRow(attempt.prompt)])) };
        }
        const written = JSON.stringify(call);
        const keys = JSON.parse(String(call.call)) as Record<string, unknown>;
        wrote.push({
            tool: String(call.tool), ...(keys.op === undefined ? {} : { op: String(keys.op) }), chained: mine.some((h) => written.includes(h)),
            earlier: [...earlier].some((h) => written.includes(h) && !mine.includes(h)), valued: written.includes('[AMOUNT_'),
        });
        return { text: written };
    };
}

test('@lesson non-interference through the agent\'s loop and the route: a requester that chooses each call from the prompt it reads, but the tags at the place of the question\'s amounts, and each next request from the last reply makes the same calls and reads the same bytes in two maps of values', WAITS, async (t) => {
    const r = await withTheRegister(t);
    const requester = { at: -1 };
    const next = (last: string, at: number) => {
        requester.at = at;
        const draw = seeded(createHash('sha256').update(`20261120\u0000${at}\u0000${canonical(last)}`).digest().readUInt32BE(0));
        return { question: QUESTIONS[Math.floor(draw() * QUESTIONS.length)], spaces: [SPACE], want: draw() < 0.35 ? 'answer' : 'reason' };
    };
    // Each map under one state of the project's records switch, the one setting a project's administrators set: no setting reaches a model.
    const run = async (dictionaries: Dictionaries, wrote: Wrote[], extraction: boolean) => {
        await r.world.h.scratch.sql`UPDATE core.projects SET record_extraction = ${extraction} WHERE project_id = ${PROJECT}`;
        r.world.model.script = adaptiveScript(20261120, wrote, requester);
        return runIn(r, dictionaries, 'adaptive', 14, next);
    };
    const wrote: Wrote[] = [];
    const a = await run(r.stored, wrote, true);
    const wroteAgain: Wrote[] = [];
    const b = await run(r.other, wroteAgain, false);
    assert.equal(parting(a, b), null);
    assert.deepEqual(wroteAgain, wrote, 'the same calls');
    // Asking to see a value is a call of no tool: no tool shows one, whatever the call names.
    const prompts = a.chat.map((sent) => promptOf(JSON.parse(sent).request));
    for (const tool of ['show', 'reveal']) {
        assert.ok(wrote.some((w) => w.tool === tool), `the walk asks ${tool}: ${JSON.stringify(wrote)}`);
        const refused = JSON.stringify({ error: `unknown tool "${tool}"` }).slice(0, -2);
        assert.ok(prompts.some((prompt) => prompt.includes(refused)), `${tool} answered as no tool`);
    }
    // Every reply's answer holds its nine members, where it comes from where an answer came, its units stated twice and their count where it
    // gives any, why none came where none did, and no other.
    const members = a.replies.flatMap((reply) => { const answer = (JSON.parse(reply) as { answer?: object }).answer; return answer === undefined ? [] : [Object.keys(answer).sort()]; });
    assert.ok(members.length > 0);
    const optional = new Set(['from', 'unitsStatedTwice', 'unitsStatedTwiceTotal', 'noAnswer']);
    for (const keys of members) {
        assert.deepEqual(keys.filter((key) => !optional.has(key)), ['complete', 'handles', 'partialReads', 'reasoned', 'restsOn', 'stated', 'steps', 'text', 'want']);
        assert.equal(keys.includes('from'), !keys.includes('noAnswer'), keys.join());
    }
    // The walk went everywhere the lesson says: every tool; computations on tagged values, chained, and naming an earlier request's handles.
    const tools = new Set(wrote.map((w) => w.tool));
    for (const tool of ['search', 'record_search', 'records', 'entity', 'graph', 'read', 'private']) assert.ok(tools.has(tool), `the walk calls ${tool}: ${JSON.stringify(wrote)}`);
    const computations = wrote.filter((w) => w.tool === 'private');
    assert.ok(computations.length >= 8 && computations.some((w) => w.valued), `computations: ${JSON.stringify(computations)}`);
    assert.ok(computations.filter((w) => w.chained || w.earlier).length >= 2, `computations over handles: ${JSON.stringify(computations)}`);
    assert.ok(wrote.some((w) => w.tool === 'search' && w.valued) || wrote.some((w) => w.tool === 'record_search' && w.valued), 'a search writes an amount\'s tag');
});
