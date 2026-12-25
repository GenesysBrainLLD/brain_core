// The account service's operations in both SDKs, `client.account`. The cases of packages/sdk/account-vectors.json, written by hand, through the
// TypeScript SDK against a double of the core and of the account service: each request the double was sent, each answer the caller has,
// each refusal by its code, its status and its next step, and the calls refused before anything is sent. The Python SDK answers the same file
// (packages/anchor/python/sdk_test.py, Account). Beside them, what is this SDK's own: a token a function gives, a call aborted, the
// address read once, a credential that reaches no printed form, and the token never sent to the core.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { ACCOUNT_OPERATIONS, CLIENT_PROBLEMS, CLIENT_STEPS, GenesysBrain, GenesysBrainError, REDACTED, RELEASE, Secret, accountAddressProblem, verifyAccountWebhook, type ClientOptions } from '../../packages/sdk/src/index.ts';
import { REPO } from './generate.ts';

type Answered = { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly text: string } | { readonly failed: true };
type Sent = { readonly method: string; readonly url: string; readonly body: unknown };
type Refused = {
    readonly code: string; readonly status: number | null; readonly action: string; readonly retryable: boolean; readonly step: keyof typeof CLIENT_STEPS | null; readonly detail: string | null;
    readonly requestId: string | null; readonly exhausted: boolean;
};
type Case = {
    readonly what: string; readonly token: string | null; readonly accounts: string | null; readonly call: string; readonly walk?: true; readonly input: Readonly<Record<string, unknown>>;
    readonly answers: readonly Answered[]; readonly requests: readonly Sent[]; readonly result?: unknown; readonly secrets?: Readonly<Record<string, string>>; readonly refused?: Refused;
    readonly asksTheCore: boolean; readonly waits: readonly (number | null)[];
};
const VECTORS = JSON.parse(readFileSync(join(REPO, 'packages', 'sdk', 'account-vectors.json'), 'utf8')) as {
    readonly addresses: { readonly held: readonly string[]; readonly refused: readonly unknown[] }; readonly cases: readonly Case[];
    readonly webhooks: readonly { readonly what: string; readonly secret: string; readonly header: string | null; readonly body: string; readonly now: number; readonly toleranceSeconds: number | null; readonly verified: boolean }[];
};
const CORE = 'https://api.example.test';
/** Whether an address is the core's: its whole origin, since a text that only begins as the core's may be another host's. */
const atTheCore = (url: string | URL | Request): boolean => new URL(String(url)).origin === CORE;
const SERVICE = 'https://accounts.example.test';
const TOKEN = 'gbm_TEST-management-key';
const ACCOUNT = `acc_${'a'.repeat(20)}`;

/** A client on a double: the core, whose description names `accounts`, and the account service, which gives `answers` in their order. */
function doubled(accounts: string | null, answers: readonly Answered[], options: Partial<ClientOptions>) {
    const sent: Sent[] = [];
    const bearers: (string | null)[] = [];
    const core: Headers[] = [];
    const waits: number[] = [];
    const left = [...answers];
    const client = new GenesysBrain({
        endpoint: CORE, random: () => 0, sleep: async (ms) => { waits.push(ms); },
        fetch: (async (url: string | URL | Request, init?: RequestInit) => {
            const headers = new Headers(init?.headers);
            if (atTheCore(url)) {
                core.push(headers);
                return Response.json(accounts === null ? { openapi: '3.1.0' } : { openapi: '3.1.0', 'x-gb-accounts': { url: accounts } });
            }
            assert.equal(init?.redirect, 'manual', 'a redirect is the client\'s to read, never fetch\'s to follow');
            assert.equal(headers.get('accept'), 'application/json');
            assert.equal(headers.get('content-type'), init?.body === undefined ? null : 'application/json');
            assert.equal(headers.get('user-agent'), `genesysbrain-typescript/${RELEASE}`, 'its User-Agent, the SDK\'s name and release and nothing else');
            sent.push({ method: init?.method ?? 'GET', url: String(url), body: init?.body === undefined ? null : JSON.parse(String(init.body)) });
            bearers.push(headers.get('authorization'));
            const answer = left.shift();
            assert.ok(answer !== undefined, 'a request past the case\'s answers');
            if ('failed' in answer) throw new TypeError(`TEST failed with ${headers.get('authorization')}`);
            return new Response(answer.status === 204 ? null : answer.text, { status: answer.status, headers: answer.headers });
        }) as typeof fetch,
        ...options,
    });
    return { client, sent, bearers, core, waits, left };
}

/** One operation by its group's function, or its walk to the end; an id of no operation by `call`. */
async function called(client: GenesysBrain, { call, walk, input }: Case): Promise<unknown> {
    if (walk === true) {
        const walked: unknown[] = [];
        for await (const item of client.account.paginate(call as 'projects.list', input as never)) walked.push(item);
        return walked;
    }
    const [group, name] = call.split('.') as [string, string];
    const held = (client.account as unknown as Record<string, Record<string, (input: unknown) => Promise<unknown>>>)[group]?.[name];
    assert.equal(held !== undefined, Object.hasOwn(ACCOUNT_OPERATIONS, call), `${call}: a function of its group where the service has it`);
    return held === undefined ? client.account.call(call as 'accounts.list', input as never) : held(input);
}

const refusalOf = async (run: () => Promise<unknown>): Promise<GenesysBrainError> => {
    try {
        await run();
    } catch (error) {
        assert.ok(error instanceof GenesysBrainError, String(error));
        return error;
    }
    return assert.fail('not refused');
};

for (const held of VECTORS.cases) {
    test(`@lesson the account service, ${held.what}`, async () => {
        const { client, sent, bearers, core, waits, left } = doubled(held.accounts, held.answers, { accountToken: held.token });
        if (held.refused === undefined) {
            const answer = await called(client, held);
            if (held.secrets === undefined) assert.deepEqual(answer, held.result);
            else {
                const { ...members } = answer as Record<string, unknown>;
                for (const [name, secret] of Object.entries(held.secrets)) {
                    const given = members[name];
                    assert.ok(given instanceof Secret && given.reveal() === secret, `${name}: a Secret of the text answered`);
                    delete members[name];
                }
                assert.deepEqual(members, held.result);
                for (const printed of [JSON.stringify(answer), inspect(answer)]) for (const secret of Object.values(held.secrets)) assert.ok(!printed.includes(secret), 'printed in no form');
            }
        } else {
            const { step, detail, ...expected } = held.refused;
            const error = await refusalOf(() => called(client, held));
            assert.deepEqual({ code: error.code, status: error.status, action: error.action, retryable: error.retryable, requestId: error.requestId, exhausted: error.exhausted }, expected);
            assert.equal(error.nextStep, step === null ? CLIENT_PROBLEMS.account_service_none.nextStep : CLIENT_STEPS[step]);
            if (detail !== null) assert.equal(error.detail, detail);
            if (held.token !== null) assert.ok(!inspect(error).includes(held.token), 'the token is in no text of a refusal');
        }
        assert.deepEqual(sent, held.requests);
        assert.deepEqual(new Set(bearers), new Set(held.requests.length === 0 ? [] : [`Bearer ${held.token}`]));
        assert.equal(core.length, held.asksTheCore ? 1 : 0, 'the core asked for its description once, or not at all');
        assert.ok(core.every((headers) => headers.get('authorization') === null), 'the account token never goes to the core');
        assert.equal(waits.length, held.waits.length);
        held.waits.forEach((ms, at) => assert.ok(ms === null ? waits[at]! > 0 : waits[at] === ms, `wait ${at}: ${waits[at]}`));
        assert.deepEqual(left, [], 'every answer of the case was read');
    });
}

test('@lesson an address is one a client sends a credential to, or refused by what it is', () => {
    for (const address of VECTORS.addresses.held) assert.equal(accountAddressProblem(address), null, address);
    for (const address of VECTORS.addresses.refused) assert.equal(typeof accountAddressProblem(address), 'string', String(address));
});

test('@lesson a token a function gives is asked for each request, a retry\'s too, and held as one given is; the address is read once a client, and again after a core that did not answer', async () => {
    const page = { status: 200, headers: {}, text: '{"items":[],"next":null}' };
    let asked = 0;
    const world = doubled(SERVICE, [{ status: 429, headers: { 'retry-after': '1' }, text: '' }, page, page], { accountToken: async () => new Secret(`TEST-token-${(asked += 1)}`) });
    await world.client.account.projects.list({ account: ACCOUNT });
    await world.client.account.projects.list({ account: ACCOUNT });
    assert.deepEqual(world.bearers, ['Bearer TEST-token-1', 'Bearer TEST-token-2', 'Bearer TEST-token-3']);
    assert.equal(world.core.length, 1);
    const off = doubled(SERVICE, [], { accountToken: () => 'gbk_TEST-a-key-of-the-core' });
    assert.equal((await refusalOf(() => off.client.account.accounts.list({}))).code, 'credential_invalid');
    assert.deepEqual(off.sent, []);
    let down = true;
    const late = new GenesysBrain({
        endpoint: CORE, retries: 0, accountToken: TOKEN,
        fetch: (async (url: string) => {
            if (down) throw new TypeError('TEST down');
            return atTheCore(url) ? Response.json({ 'x-gb-accounts': { url: SERVICE } }) : Response.json({ items: [], next: null });
        }) as typeof fetch,
    });
    assert.equal((await refusalOf(() => late.account.accounts.list({}))).code, 'transport_failed');
    down = false;
    assert.equal(await late.account.address(), SERVICE);
});

test('@lesson a credential given to a connection is sent, and quoted back is never shown; a token of another type, and an option the call does not take, refused before any call', async () => {
    const secret = 'TEST-provider-credential';
    const refused = { status: 422, headers: {}, text: JSON.stringify({ error: { code: 'invalid_request', message: `TEST ${secret}` } }) };
    const { client, sent } = doubled(SERVICE, [refused], { accountToken: TOKEN });
    const input = { account: ACCOUNT, connection: `con_${'c'.repeat(20)}`, credential: new Secret(secret) };
    const error = await refusalOf(() => client.account.connections.update(input as never));
    assert.equal(error.detail, `TEST ${REDACTED}`);
    assert.deepEqual(sent.map(({ body }) => body), [{ credential: secret }]);
    assert.throws(() => new GenesysBrain({ endpoint: CORE, accountToken: 7 as never }), GenesysBrainError);
    const none = doubled(SERVICE, [], { accountToken: TOKEN });
    await refusalOf(() => none.client.account.accounts.list({}, { TEST: 1 } as never));
    assert.equal(none.core.length + none.sent.length, 0);
});

test('@lesson a call its caller aborts ends with the caller\'s own reason, never read as a service that did not answer', async () => {
    const stop = new AbortController();
    const client = new GenesysBrain({
        endpoint: CORE, accountToken: TOKEN, sleep: async () => {},
        fetch: (async (url: string) => {
            if (atTheCore(url)) return Response.json({ 'x-gb-accounts': { url: SERVICE } });
            stop.abort(new Error('TEST stopped'));
            throw stop.signal.reason;
        }) as typeof fetch,
    });
    await assert.rejects(client.account.accounts.list({}, { signal: stop.signal }), /TEST stopped/);
});

test('@lesson a message the service posted is known by its signature in every case of the file, its body as text or as bytes, its secret as text or a Secret; and a clock or a tolerance that is no number proves nothing', () => {
    assert.ok(VECTORS.webhooks.some((w) => w.verified) && VECTORS.webhooks.some((w) => !w.verified), 'the control: the file holds both');
    for (const { what, secret, header, body, now, toleranceSeconds, verified } of VECTORS.webhooks) {
        const options = { now, ...(toleranceSeconds === null ? {} : { toleranceSeconds }) };
        assert.equal(verifyAccountWebhook(secret, header, body, options), verified, what);
        assert.equal(verifyAccountWebhook(new Secret(secret), header, Buffer.from(body), options), verified, what);
    }
    const { secret, header, body, now } = VECTORS.webhooks[0]!;
    assert.equal(verifyAccountWebhook(secret, header, body, { now: Number.NaN }), false);
    assert.equal(verifyAccountWebhook(secret, header, body, { now, toleranceSeconds: Number.NaN }), false);
    assert.equal(verifyAccountWebhook(secret, header, body), false, 'the machine\'s own clock, years past');
});
