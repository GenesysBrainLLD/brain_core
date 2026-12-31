// TEST MATERIAL ONLY. What a core that lies can send a client of the sealed path (docs/architecture/formats/client.md, gbreply/1), written on the
// core's side of the wire: a relay before the real core answers the next request that carries a reply key -- a sealed one's envelope, a
// list's JSON body -- with a masked result of the lesson's, encrypted for that key, its rendering signed by the world's own masker; every
// other request reaches the core as it was sent. The replies a client must refuse, each with its code, and the true replies holding members
// of those names, which it takes: renderedTrust.test.ts runs them through the SDK, the CLI and the local MCP, pythonSdk.test.ts through Python.
// The relay may also answer as a core of a later release would: what the real core answered, and more (laterRelease.test.ts).

import type { TestContext } from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { thumbprint, type EcPublicJwk } from '../../../packages/anchor/src/index.ts';
import { ANSWER_MOST_DEPTH } from '../../../packages/seal/src/formats.ts';
import { encodeFrame, encryptReply, readEnvelope, sealRendered, slotOf, type FrameSection, type ReplySigner } from '../../../packages/seal/src/index.ts';

export const NAME = 'Orsolya Thrennick';
export const QUESTION = `What did ${NAME} sign?`;
/** The value a lying core writes beside a tag: never the masker's, so never shown. */
export const INJECTED = 'TEST Ravel Quintavalle';
/** The plan every case of a plan asks: a sum of two plain numbers. */
export const SUM = { steps: [{ op: 'sum', values: ['1', '2'] }] } as const;

/** A body the relay answers with, written for the reply key and the proof of the request it answers. */
export type Crafted = (replyKey: EcPublicJwk, proof: string) => string;

/** The reply key a JSON body names, as a list's carries it under the request's proof; null for a body of none. */
function bodyReplyKey(body: Buffer): EcPublicJwk | null {
    try {
        const parsed = JSON.parse(body.toString('utf8')) as { readonly replyKey?: unknown } | null;
        const key = parsed !== null && typeof parsed === 'object' ? parsed.replyKey : undefined;
        return key !== null && typeof key === 'object' && !Array.isArray(key) ? key as EcPublicJwk : null;
    } catch {
        return null;
    }
}
/** What a case asks: the search in clear, the records tool, the plan of SUM. */
export type Asked = 'search' | 'records' | 'private';
type Row = { readonly text: string; readonly values?: ReadonlyArray<{ readonly tag: string; readonly value?: string; readonly reason?: string }>; readonly briefValues?: unknown };
/** The honest search in clear a lesson made first, through the real core: its rows, beside the masker's values, and its presentation. */
export type Honest = { readonly data: readonly Row[]; readonly partial: boolean; readonly presentation: unknown };

/** An answer of the core's on its way back through the relay, and the request it answers, its query as it was sent. */
export type Relayed = { readonly method: string; readonly path: string; readonly query: string; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: string };

/**
 * A relay before the core at `connect`: every request passed on, but the next that carries a reply key -- a sealed one's, its envelope
 * proof's, or a JSON body's, its request proof's --, which `answerNext` answers once with its body; the masker's certificates' reads counted.
 * Every answer passed back as the core gave it, or as `changed` makes it, given it whole.
 */
export async function relayOf(t: TestContext, connect: string, changed?: (answer: Relayed) => Relayed) {
    const state: { next: Crafted | null; status: number; certificates: number } = { next: null, status: 200, certificates: 0 };
    const bodyOf = (request: IncomingMessage) => new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
    });
    const server = createServer((request, response) => {
        void (async () => {
            const body = await bodyOf(request);
            const crafted = state.next;
            const envelope = request.method === 'POST' ? readEnvelope(body.toString('utf8')) : null;
            const sealed = envelope !== null && envelope.ok && envelope.header.rpk !== undefined ? envelope.header.rpk : null;
            const keyed = sealed ?? (request.method === 'POST' ? bodyReplyKey(body) : null);
            if (crafted !== null && keyed !== null) {
                state.next = null;
                response.writeHead(state.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
                response.end(crafted(keyed, String(request.headers[sealed !== null ? 'gb-envelope-proof' : 'gb-request-proof'])));
                return;
            }
            if (request.url?.endsWith('/masker/certificates') === true) state.certificates += 1;
            const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => name !== 'host' && name !== 'content-length')) as Record<string, string>;
            const passed = await fetch(`${connect}${request.url ?? '/'}`, { method: request.method ?? 'GET', headers, ...(body.length === 0 ? {} : { body }) });
            const answered = Object.fromEntries([...passed.headers].filter(([name]) => name !== 'content-length' && name !== 'content-encoding' && name !== 'transfer-encoding'));
            if (changed !== undefined) {
                const [path = '/', query = ''] = (request.url ?? '/').split('?');
                const answer = changed({ method: request.method ?? 'GET', path, query, status: passed.status, headers: answered, body: await passed.text() });
                response.writeHead(answer.status, answer.headers).end(answer.body);
                return;
            }
            response.writeHead(passed.status, answered);
            response.end(Buffer.from(await passed.arrayBuffer()));
        })().catch((error: unknown) => {
            // An answer begun is cut, so that no client takes it for whole: a second head would throw.
            if (response.headersSent) response.destroy();
            else response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end(String(error));
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    return { url: `http://127.0.0.1:${address.port}`, answerNext: (crafted: Crafted, status = 200) => { state.next = crafted; state.status = status; }, certificatesRead: () => state.certificates };
}

/**
 * The cases a client refuses, each `[what, code, crafted, asked]`; the true replies it takes, each `[what, crafted, asked, member, expected]`,
 * the member of its result that holds what a true reply holds; and the controls' bodies. Built on `honest`, its one row's tag the masker's.
 */
export function lyingCases(honest: Honest, signer: ReplySigner) {
    const rows = honest.data;
    const tag = String(rows[0]?.values?.[0]?.tag);
    const textSections = (from: number): FrameSection[] => rows.slice(from).map((row, at) => ({
        place: 'text', index: from + at, slots: (row.values ?? []).map((v) => slotOf(v.tag, v.value === undefined ? { reason: v.reason as 'not_held' } : { value: v.value })),
    }));
    // The rows masked as stored: their text and what each says of its writing, never a value beside a tag.
    const masked = { ...honest, data: rows.map(({ values: _, briefValues: __, ...row }) => row) };
    const encrypted = (operationId: string, plaintext: string): Crafted => (replyKey, proof) => JSON.stringify({ reply: encryptReply({ replyKey, operationId, proof, plaintext }) });
    const sealedFor = (operationId: string, plaintext: string, sections: readonly FrameSection[]): Crafted => (replyKey, proof) => {
        const reply = encryptReply({ replyKey, operationId, proof, plaintext });
        const rendered = sealRendered({ replyKey, operationId, proof, result: plaintext, frame: encodeFrame(sections) }, signer);
        return JSON.stringify({ reply, rendered });
    };
    const besideOwn = [{ tag, value: INJECTED }];
    const toldMasked = { requested: 'masked', effective: 'masked' };
    const told = JSON.stringify({ ...masked, presentation: toldMasked, data: [{ ...masked.data[0], values: besideOwn }] });
    const briefless = JSON.stringify({ ...masked, data: [{ ...masked.data[0], briefValues: besideOwn }] });
    const records = JSON.stringify({ data: { rows: [{ text: `${tag} signed the lease.` }], values: besideOwn }, presentation: toldMasked });
    const recordRow = JSON.stringify({ data: { rows: [{ text: `${tag} signed the lease.`, values: besideOwn }] }, presentation: toldMasked });
    const recordAnswer = JSON.stringify({ data: { rows: [{ text: `${tag} signed the lease.` }] }, presentation: toldMasked, answer: { text: `${tag} signed the lease.`, values: besideOwn } });
    const searchTop = JSON.stringify({ ...masked, presentation: toldMasked, values: besideOwn });
    // Deeper than a row or a plan's data: a record's participant, a public step's row, the call an answer's partial read names.
    const participant = JSON.stringify({ data: { rows: [{ text: `${tag} signed the lease.`, participants: [{ tag, role: 'party', values: besideOwn }] }] }, presentation: toldMasked });
    const stepRow = JSON.stringify({ data: { steps: [{ step: 1, public: true, rows: [{ id: 'lease', label: 'TEST the lease', value: 3, values: besideOwn }] }], note: 'TEST' },
        presentation: toldMasked });
    const reasonOf = (call: unknown) => ({ want: 'reason', text: `${tag} signed the lease.`, stated: true, complete: false,
        partialReads: [{ step: 1, tool: 'private', why: 'cut', call }], reasoned: true, steps: 2, restsOn: [{ step: 1 }], handles: [] });
    const partialCall = JSON.stringify({ ...masked, presentation: toldMasked, answer: reasonOf({ op: 'sum', values: besideOwn }) });
    const handle = `[RESULT_${'0'.repeat(16)}_1]`;
    const planOfNoForm = JSON.stringify({ data: { steps: [{ step: 1, result: handle }], note: 'TEST' }, presentation: honest.presentation });
    const planOf = (steps: readonly object[]) => JSON.stringify({ data: { steps, note: 'TEST' }, presentation: honest.presentation });
    const formed = { step: 2, result: handle, kind: 'number', of: 2 };
    const steps: FrameSection[] = [{ place: 'steps', index: 0, slots: [slotOf(handle, { result: { kind: 'number', unread: 0, all: 2, value: 1251.75, unit: 'USD', branch: null } }, { kind: 'number', of: 2 })] }];
    // A row's brief `levels` lists and objects deep, an object outermost, the row's tag in its deepest text: beneath the result's own
    // object, its data and its row, ANSWER_MOST_DEPTH - 3 levels put the masked result at the bound.
    const briefOf = (levels: number): unknown => {
        let held: unknown = `TEST ${tag} signed the lease.`;
        for (let level = levels; level >= 1; level -= 1) held = level % 2 === 1 ? { more: held } : [held];
        return held;
    };
    const deepRows = (levels: number) => [{ ...masked.data[0], brief: briefOf(levels) }, ...masked.data.slice(1)];
    const atTheBound = JSON.stringify({ ...masked, data: deepRows(ANSWER_MOST_DEPTH - 3) });
    const pastIt = JSON.stringify({ ...masked, data: deepRows(ANSWER_MOST_DEPTH - 2) });
    const briefSections = [...textSections(0), { place: 'brief' as const, index: 0, slots: [slotOf(tag, { value: String(rows[0]?.values?.[0]?.value) })] }];
    const sealedOver = (other: string): Crafted => (replyKey, proof) => JSON.stringify({
        reply: encryptReply({ replyKey, operationId: 'search', proof, plaintext: pastIt }),
        rendered: sealRendered({ replyKey, operationId: 'search', proof, result: other, frame: encodeFrame(briefSections) }, signer),
    });
    const cases: ReadonlyArray<readonly [string, string, Crafted, Asked]> = [
        ['a search\'s masked result nested a level past ANSWER_MOST_DEPTH, rendered', 'response_invalid', sealedFor('search', pastIt, briefSections), 'search'],
        ['a search\'s masked result nested past the bound, holding values at its top: the depth read before what only a rendering gives', 'response_invalid',
            sealedFor('search', JSON.stringify({ ...JSON.parse(pastIt) as object, values: besideOwn }), briefSections), 'search'],
        ['a search\'s masked result nested past the bound, its rendering sealed over another: the rendering\'s checks before the depth', 'reply_not_for_result',
            sealedOver(atTheBound), 'search'],
        ['a search\'s masked result holding values, told masked', 'reply_malformed', encrypted('search', told), 'search'],
        ['a row of no brief holding briefValues, rendered, rd its digest', 'reply_malformed', sealedFor('search', briefless, textSections(0)), 'search'],
        ['a frame without the row\'s place', 'reply_not_for_result', sealedFor('search', JSON.stringify(masked), textSections(1)), 'search'],
        ['an opened tool no rendering answers, its data holding values', 'reply_malformed', encrypted('toolRecords', records), 'records'],
        ['an opened tool\'s row holding values', 'reply_malformed', encrypted('toolRecords', recordRow), 'records'],
        ['an opened tool\'s answer holding values', 'reply_malformed', encrypted('toolRecords', recordAnswer), 'records'],
        ['a search\'s masked result holding values at its top', 'reply_malformed', encrypted('search', searchTop), 'search'],
        ['a search declared rendered that found no row, no frame beside it', 'reply_malformed', encrypted('search', JSON.stringify({ ...masked, data: [] })), 'search'],
        ['a plan declared rendered whose step holds a handle with neither kind nor size, no frame beside it', 'reply_malformed', encrypted('toolPrivate', planOfNoForm), 'private'],
        ['a plan whose handle a step writes with neither kind nor size before the step that writes its form', 'reply_not_for_result',
            sealedFor('toolPrivate', planOf([{ step: 1, result: handle }, formed]), steps), 'private'],
        ['a plan whose handle a step writes with neither kind nor size after the step that writes its form', 'reply_not_for_result',
            sealedFor('toolPrivate', planOf([{ ...formed, step: 1 }, { step: 2, result: handle }]), steps), 'private'],
        ['an opened tool\'s record whose participant holds values', 'reply_malformed', encrypted('toolRecords', participant), 'records'],
        ['a plan whose public step\'s row holds values', 'reply_malformed', encrypted('toolPrivate', stepRow), 'private'],
        ['an answer whose partial read names a call holding values beside a tag', 'reply_malformed', encrypted('search', partialCall), 'search'],
    ];
    // The controls of the rule at every depth: members of those names a true reply holds, taken by each reader as they came.
    const operands = { op: 'sum', values: [tag, '2'] };
    const fields = { values: ['TEST one', 'TEST two'] };
    const participants = [{ tag, role: 'party' }];
    const named = { tag: '[IDENTIFIER_0123456789abcdef]', value: 'TEST one' };
    const trueReplies: ReadonlyArray<readonly [string, Crafted, Asked, (result: unknown) => unknown, unknown]> = [
        ['a row\'s brief nested to the bound, the masked result ANSWER_MOST_DEPTH levels deep, rendered', sealedFor('search', atTheBound, briefSections), 'search',
            (result) => { const row = (result as { data: Array<{ brief: unknown; briefValues: unknown }> }).data[0]; return [row?.brief, row?.briefValues]; },
            [briefOf(ANSWER_MOST_DEPTH - 3), [{ tag, value: String(rows[0]?.values?.[0]?.value) }]]],
        ['an answer whose partial read names a computation\'s operands as values', encrypted('search', JSON.stringify({ ...masked, presentation: toldMasked, answer: reasonOf(operands) })),
            'search', (result) => (result as { answer: { partialReads: Array<{ call: unknown }> } }).answer.partialReads[0]?.call, operands],
        ['a record\'s field named values', encrypted('toolRecords', JSON.stringify({ data: { rows: [{ text: `${tag} signed the lease.`, fields }] }, presentation: toldMasked })),
            'records', (result) => (result as { data: { rows: Array<{ fields: unknown }> } }).data.rows[0]?.fields, fields],
        ['a record\'s participant, a tag beside its role', encrypted('toolRecords', JSON.stringify({ data: { rows: [{ text: `${tag} signed the lease.`, participants }] }, presentation: toldMasked })),
            'records', (result) => (result as { data: { rows: Array<{ participants: unknown }> } }).data.rows[0]?.participants, participants],
        ['a record whose type names its fields tag and value', encrypted('toolRecords', JSON.stringify({ data: { rows: [{ text: `${tag} signed the lease.`, fields: named }] }, presentation: toldMasked })),
            'records', (result) => (result as { data: { rows: Array<{ fields: unknown }> } }).data.rows[0]?.fields, named],
    ];
    const noHandle = encrypted('toolPrivate', planOf([{ step: 1, result: tag, kind: 'number', of: 2 }]));
    // A head another key signs, under its own kid, which no certificate names: a forgery, a new one each time.
    const forged = (): Crafted => {
        const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        const forger: ReplySigner = { kid: thumbprint(publicKey.export({ format: 'jwk' }) as EcPublicJwk), sign: (bytes) => sign('sha256', bytes, { key: privateKey, dsaEncoding: 'ieee-p1363' }) };
        return (replyKey, proof) => {
            const plaintext = JSON.stringify(masked);
            const reply = encryptReply({ replyKey, operationId: 'search', proof, plaintext });
            return JSON.stringify({ reply, rendered: sealRendered({ replyKey, operationId: 'search', proof, result: plaintext, frame: encodeFrame(textSections(0)) }, forger) });
        };
    };
    return { cases, trueReplies, noHandle, forged };
}

/** A list's page as the real core and masker gave it, rendered: its identities beside their forms' values, the pairs held, how many. */
export type ListPage = {
    readonly generation: number; readonly nextCursor: string | null; readonly pairs: number; readonly presentation: unknown;
    readonly data: ReadonlyArray<Readonly<Record<string, unknown>> & { readonly tag: string; readonly forms: number }>;
};

/**
 * What a core that lies can send a list asked in clear, each `[what, code, crafted]`, built on `page`, a list the real masker rendered: a
 * masked page whose identity holds values beside its tag, a text of the lie's or another's tag, or the pairs at its top; a page in clear
 * beside a rendering the world's masker signed, its frame a form short, or its first identity of no form holding the second's tag.
 */
export function listLies(page: ListPage, signer: ReplySigner): ReadonlyArray<readonly [string, string, Crafted]> {
    const toldMasked = { requested: 'masked', effective: 'masked' };
    const rows = page.data.map(({ values: _, ...row }) => row);
    const masked = { generation: page.generation, data: rows.map((row) => ({ ...row, forms: 0 })), nextCursor: page.nextCursor, pairs: 0, presentation: toldMasked };
    const encrypted = (plaintext: string): Crafted => (replyKey, proof) => JSON.stringify({ reply: encryptReply({ replyKey, operationId: 'listIdentities', proof, plaintext }) });
    const injected = { ...masked, data: masked.data.map((row, at) => (at === 0 ? { ...row, values: [{ tag: row.tag, value: INJECTED }] } : row)) };
    const retagged = { ...masked, data: masked.data.map((row, at) => (at === 0 ? { ...row, tag: INJECTED } : row)) };
    const swapped = { ...masked, data: masked.data.map((row, at) => (at === 0 ? { ...row, tag: masked.data[1]?.tag } : row)) };
    const pairs = { ...masked, unsure: [{ identity: String(rows[0]?.identity), other: String(rows[1]?.identity), score: 0.45, threshold: 0.5 }], unsureOf: 1 };
    /** The page in clear of `listed`, beside a rendering the masker signed over a frame of `framed`'s forms, each not_held beside its tag. */
    const signed = (listed: typeof rows, framed: typeof rows): Crafted => (replyKey, proof) => {
        const clear = JSON.stringify({ generation: page.generation, data: listed, nextCursor: page.nextCursor, pairs: 0, presentation: page.presentation });
        const forms = framed.flatMap((row) => Array.from({ length: row.forms }, () => row.tag))
            .map((tag, index): FrameSection => ({ place: 'form', index, slots: [slotOf(tag, { reason: 'not_held' })] }));
        return JSON.stringify({
            reply: encryptReply({ replyKey, operationId: 'listIdentities', proof, plaintext: clear }),
            rendered: sealRendered({ replyKey, operationId: 'listIdentities', proof, result: clear, frame: encodeFrame(forms) }, signer),
        });
    };
    const borrowed = rows.map((row, at) => (at === 0 ? { ...row, forms: 0, tag: rows[1]?.tag as string } : row));
    return [
        ['a masked list whose identity holds values beside its tag', 'reply_malformed', encrypted(JSON.stringify(injected))],
        ['a masked list whose identity\'s tag is a text of the core\'s', 'response_invalid', encrypted(JSON.stringify(retagged))],
        ['a masked list whose identity\'s tag is another identity\'s', 'reply_malformed', encrypted(JSON.stringify(swapped))],
        ['a masked list holding the pairs the judge is unsure of', 'reply_malformed', encrypted(JSON.stringify(pairs))],
        ['a list in clear beside a frame its last identity\'s forms short', 'reply_not_for_result', signed(rows, rows.slice(0, -1))],
        ['a list in clear whose identity of no form holds another identity\'s tag, beside a rendering the masker signed', 'reply_malformed', signed(borrowed, borrowed)],
    ];
}
