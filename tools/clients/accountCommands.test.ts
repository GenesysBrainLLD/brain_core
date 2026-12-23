// `gb account`, as a person or a CI runs it: the CLI's main in this process, in a TEST home of no keychain, against a double of the core's
// description and one of the account service, both on 127.0.0.1. Every operation of the service through its command, held to the request it
// sends; what no line shows and no output prints; what a sign-in keeps, renewed once among runs; and the sign-in and its renewal at an
// identity provider's front, the account service's address their resource. The rules of the client itself are tools/clients/accountClient.test.ts's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GLOBAL_FLAGS } from '../../apps/cli/src/args.ts';
import { accountTokensAccount, keptAccountToken, readAccountTokens, storeAccountTokens, type Renewal } from '../../apps/cli/src/auth/accountToken.ts';
import { renewThroughProvider, revokeThroughProvider, signInThroughProvider, type AccountTokens } from '../../apps/cli/src/auth/authClient.ts';
import { ACCOUNT_COMMANDS, KEY_NOT_STORED_STEP, accountFlag } from '../../apps/cli/src/commands/account.ts';
import { main } from '../../apps/cli/src/main.ts';
import type { Keychain } from '../../apps/cli/src/store.ts';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { CLIENT_PROBLEMS, GenesysBrainError, LOCAL_COMMANDS } from '../../packages/sdk/src/index.ts';
import type { AccountOperation } from '../../packages/sdk/src/table.ts';
import { identityProvider } from '../../services/core/src/session/testing/identityProvider.ts';
import { ok } from './testing/person.ts';
import { CLI_CLIENT_ID, providerFront } from './testing/provider.ts';
import { KEYCHAIN_HERE, clientsWorld } from './testing/world.ts';

const id = (prefix: string, letter: string) => `${prefix}_${letter.repeat(20)}`;
const [ACCOUNT, OTHER, PROJECT] = [id('acc', 'a'), id('acc', 'b'), id('prj', 'c')];
const TOKEN = 'gbm_TEST-management-key';
/** The service's path is kept: the double answers under it alone. */
const UNDER = '/accounts';

type Sent = { readonly method: string; readonly path: string; readonly query: Readonly<Record<string, string>>; readonly body: unknown; readonly bearer: string | undefined };
type Answer = { readonly status: number; readonly body?: unknown };

/** A server on 127.0.0.1, closed at the test's end: its origin. */
async function served(t: TestContext, answer: (sent: Sent) => Answer): Promise<string> {
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            const url = new URL(request.url ?? '/', 'http://127.0.0.1');
            const text = Buffer.concat(chunks).toString('utf8');
            const { status, body } = answer({
                method: request.method ?? '', path: url.pathname, query: Object.fromEntries(url.searchParams), body: text === '' ? null : JSON.parse(text), bearer: request.headers.authorization,
            });
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(body === undefined ? undefined : JSON.stringify(body));
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

type Run = { readonly status: number; readonly stdout: string; readonly stderr: string; readonly json: Record<string, unknown> };

/**
 * A TEST home whose profile's core names an account service, or none: the CLI run in it, by a system of no keychain, and what the service was
 * sent. A page is empty and any other answer an empty object unless `answer` says.
 */
async function home(t: TestContext, options: { readonly service?: boolean; readonly answer?: (sent: Sent) => Answer | undefined } = {}) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-account-')));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const work = join(dir, 'work');
    mkdirSync(work);
    const sent: Sent[] = [];
    const asked: Sent[] = [];
    const service = await served(t, (request) => {
        sent.push(request);
        return options.answer?.(request) ?? { status: 200, body: { items: [], next: null, secret: 'TEST-a-secret' } };
    });
    const core = await served(t, (request) => {
        asked.push(request);
        return { status: 200, body: { openapi: '3.1.0', ...(options.service === false ? {} : { 'x-gb-accounts': { url: `${service}${UNDER}` } }) } };
    });
    const anchor = join(dir, 'TEST-anchor.json');
    writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    const base = { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC' };
    const gb = async (args: readonly string[], given: { readonly env?: Readonly<Record<string, string>>; readonly stdin?: string } = {}): Promise<Run> => {
        let [stdout, stderr] = ['', ''];
        const status = await main({
            argv: args, env: { ...base, GB_ACCOUNT_TOKEN: TOKEN, ...given.env }, cwd: work, platform: 'TEST-no-keychain', signal: new AbortController().signal,
            streams: { out: (text) => { stdout += text; }, err: (text) => { stderr += text; } },
            stdin: async () => given.stdin ?? '', lines: async function* () {}, input: async function* () {}, read: (file) => readFileSync(file),
        });
        let json: Record<string, unknown> = {};
        try {
            json = JSON.parse(stdout) as Record<string, unknown>;
        } catch {
            json = {};
        }
        return { status, stdout, stderr, json };
    };
    const added = await gb(['profile', 'add', 'TEST', '--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', 'TEST',
        '--anchor', anchor, '--connect', core]);
    assert.equal(added.status, 0, added.stdout + added.stderr);
    return { dir, sent, asked, gb, service: `${service}${UNDER}` };
}

/** A file of the home, of its owner's alone. */
function filed(dir: string, name: string, text: string): string {
    const path = join(dir, name);
    writeFileSync(path, text, { mode: 0o600 });
    return path;
}

/** Each input as a caller holds it, and as its flag gives it where that is another text: by its name, or by the operation's id and its name. */
const DOCUMENT = { TEST: 'a document' };
const AMOUNT = { amount: 5, currency: 'USD' };
const GIVEN: Readonly<Record<string, readonly [value: unknown, text?: string]>> = {
    account: [ACCOUNT], project: [PROJECT], configuration: [id('cfg', 'd')], connection: [id('con', 'e')], member: [id('mem', 'f')], key: [id('key', 'g')], restored_version: [3, '3'],
    version: [7, '7'], limit: [2, '2'], overlap_seconds: [0, '0'], name: ['TEST a name'], after: ['TEST+after/='], order: ['desc'], sort: ['name'], q: ['TEST & more'], from: ['2026-01-02'],
    to: ['2026-01-31'], by: ['day,model'], status: ['active'], created_by: [`key:${id('mgk', 'h')}`], provider: ['openai'], country: ['IT'], regime: [null, 'null'], use: ['general'],
    kind: ['organisation'], funding_default: ['customer'], developer_project_cap: [AMOUNT, JSON.stringify(AMOUNT)], document: [DOCUMENT, JSON.stringify(DOCUMENT)], note: ['TEST a note'],
    'connections.create kind': ['endpoint'], base_url: ['https://models.example.test/v1'], protocol: ['openai.chat'], models: [['a', 'b/c'], 'a,b/c'], regions: [['eu-west-1'], '["eu-west-1"]'],
    jurisdiction: ['EU'], retention: ['zero'], scopes: [['route', 'memory'], 'route,memory'], connections: [null, 'null'], expires_at: ['2027-01-01T00:00:00Z'], role: ['viewer'],
    description: ['TEST'], default_configuration: [null, 'null'], limits: [{ monthly_spend_cap: null }, '{"monthly_spend_cap":null}'], credential: ['TEST-provider-credential'],
};
const givenOf = (operation: AccountOperation, name: string): readonly [unknown, string] => {
    const [value, text] = name === 'key' && operation.operationId.startsWith('managementKeys.') ? [id('mgk', 'h')] : GIVEN[`${operation.operationId} ${name}`] ?? GIVEN[name] ?? [];
    assert.notEqual(value, undefined, `${operation.operationId} has an input this lesson gives no value for: ${name}`);
    return [value, text ?? String(value)];
};

const refusalOf = async (run: () => Promise<unknown>): Promise<GenesysBrainError> => {
    try {
        await run();
    } catch (error) {
        assert.ok(error instanceof GenesysBrainError, String(error));
        return error;
    }
    return assert.fail('not refused');
};

test('@lesson every operation of the account service is a command whose help says each input by a flag no global one holds, with no profile and no request; gb account --help lists them all, and words narrow them', async (t) => {
    const { gb, sent, asked } = await home(t);
    for (const { words, operation } of ACCOUNT_COMMANDS) {
        const command = ['gb account', ...words].join(' ');
        const { status, json, stderr } = await gb(['account', ...words, '--help']);
        assert.equal(status, 0, stderr);
        const help = json as unknown as { command: string; operationId: string; arguments: Array<{ name: string; flag: string; required: boolean; syntax?: string }>; words: string[]; flags: string[] };
        assert.deepEqual([help.command, help.operationId], [command, operation.operationId]);
        assert.deepEqual(help.arguments.map(({ name, required }) => [name, required]), operation.inputs.map(({ name, required }) => [name, required]), command);
        const own = [...operation.inputs.map(({ name }) => accountFlag(name)), ...(operation.paged ? ['all'] : []), ...(operation.secrets.length > 0 ? ['out'] : [])];
        assert.deepEqual(help.flags, own.toSorted(), `${command}: a flag an input, --all for a page, --out for a secret, none twice`);
        for (const flag of own) assert.ok(!Object.hasOwn(GLOBAL_FLAGS, flag), `${command}: --${flag} is a global flag, which the CLI takes first`);
        for (const { name, syntax } of help.arguments) if (name === 'credential') assert.match(syntax ?? '', /never on the line/);
        assert.deepEqual((await gb(['describe', 'account', ...words])).json, json, `gb describe says what ${command} --help does`);
    }
    const commandsOf = (run: Run) => (run.json.commands as Array<{ command: string }>).map(({ command }) => command);
    const listed = await gb(['account', '--help']);
    assert.deepEqual(commandsOf(listed), ACCOUNT_COMMANDS.map(({ words }) => ['gb account', ...words].join(' ')));
    const group = LOCAL_COMMANDS.find(({ command }) => command === 'gb account')!;
    assert.deepEqual([listed.json.command, listed.json.usage, listed.json.nextStep], [group.command, group.usage, group.nextStep], 'the group\'s own view, its commands under it');
    assert.deepEqual((listed.json.localCommands as Array<{ command: string }>).map(({ command }) => command), ['gb account status', 'gb account use']);
    assert.deepEqual(commandsOf(await gb(['account', 'plan', '--help'])), ['gb account plan get']);
    assert.deepEqual([(await gb(['account', 'TEST-nothing', '--help'])).json.code, (await gb(['account', 'TEST-nothing', 'list'])).json.code], ['usage', 'usage']);
    assert.deepEqual([sent, asked], [[], []], 'nothing asked of the service, nor of the core');
});

test('@lesson each command, every input it takes given, sends its operation\'s request and no other: its path, its query, its body and the token', async (t) => {
    const { dir, gb, sent } = await home(t);
    for (const [at, { words, operation }] of ACCOUNT_COMMANDS.entries()) {
        const line = operation.inputs.flatMap(({ name, secret }) => {
            const [, text] = givenOf(operation, name);
            return [`--${accountFlag(name)}`, secret ? `@${filed(dir, `credential-${at}`, `${text}\n`)}` : text];
        });
        const out = operation.secrets.length > 0 ? ['--out', join(dir, `minted-${at}`)] : [];
        const run = await gb(['account', ...words, ...line, ...out]);
        assert.equal(run.status, 0, `${operation.operationId}: ${run.stdout}${run.stderr}`);
        const inputs = (where: string) => operation.inputs.filter((input) => input.in === where).map(({ name }) => [name, givenOf(operation, name)[0]] as const);
        const path = inputs('path').reduce((all, [name, value]) => all.replace(`{${name}}`, String(value)), operation.path);
        assert.deepEqual(sent.splice(0), [{
            method: operation.method, path: `${UNDER}${path}`, query: Object.fromEntries(inputs('query').map(([name, value]) => [name, String(value)])),
            body: operation.body ? Object.fromEntries(inputs('body')) : null, bearer: `Bearer ${TOKEN}`,
        }], operation.operationId);
        if (operation.answer === null) assert.equal(run.stdout, '', `${operation.operationId} answers nothing`);
        assert.ok(![run.stdout, run.stderr].some((text) => text.includes(TOKEN)), `${operation.operationId}: the token printed`);
    }
});

test('@lesson --all walks a page to its end, one document in JSON and a line an item in NDJSON', async (t) => {
    const { gb, sent } = await home(t, { answer: ({ query }) => ({ status: 200, body: query.after === undefined ? { items: [{ n: 1 }, { n: 2 }], next: 'TEST-2' } : { items: [{ n: 3 }], next: null } }) });
    const line = ['account', 'projects', 'list', '--account', ACCOUNT, '--limit', '2'];
    assert.deepEqual((await gb(line)).json, { items: [{ n: 1 }, { n: 2 }], next: 'TEST-2' }, 'the control: one page, and where the next begins');
    assert.deepEqual((await gb([...line, '--all'])).json, { items: [{ n: 1 }, { n: 2 }, { n: 3 }], next: null });
    assert.equal((await gb([...line, '--all', '--format', 'ndjson'])).stdout, '{"n":1}\n{"n":2}\n{"n":3}\n');
    assert.deepEqual(sent.slice(1).map(({ query }) => query), [{ limit: '2' }, { limit: '2', after: 'TEST-2' }, { limit: '2' }, { limit: '2', after: 'TEST-2' }]);
});

test('@lesson gb account use keeps an account and a project of it, which a line that names none acts on; a project never beside another account, and a deletion names what it deletes', async (t) => {
    const { dir, gb, sent, asked } = await home(t);
    const none = await gb(['account', 'projects', 'list']);
    assert.deepEqual([none.status, none.json.code], [2, 'usage']);
    for (const line of [[], ['TEST-account'], [ACCOUNT, OTHER], [ACCOUNT, '--project', ACCOUNT]]) assert.equal((await gb(['account', 'use', ...line])).json.code, 'usage', line.join(' '));
    assert.deepEqual((await gb(['account', 'use', ACCOUNT, '--project', PROJECT])).json, { profile: 'TEST', account: ACCOUNT, project: PROJECT });
    assert.deepEqual([sent, asked], [[], []], 'no request of any of them');

    const paths = async (...lines: string[][]) => {
        for (const line of lines) assert.equal((await gb(['account', ...line])).status, 0, line.join(' '));
        return sent.splice(0).map(({ path }) => path.slice(UNDER.length));
    };
    const key = id('key', 'g');
    assert.deepEqual(await paths(['projects', 'list'], ['keys', 'get', key], ['projects', 'get', id('prj', 'z')], ['accounts', 'get', OTHER], ['projects', 'delete', PROJECT]), [
        `/v1/accounts/${ACCOUNT}/projects`, `/v1/accounts/${ACCOUNT}/projects/${PROJECT}/keys/${key}`, `/v1/accounts/${ACCOUNT}/projects/${id('prj', 'z')}`, `/v1/accounts/${OTHER}`,
        `/v1/accounts/${ACCOUNT}/projects/${PROJECT}`,
    ]);
    const foreign = await gb(['account', 'keys', 'list', '--account', OTHER]);
    assert.deepEqual([foreign.status, foreign.json.code], [2, 'usage'], 'the project kept is the kept account\'s');
    const deleted = await gb(['account', 'projects', 'delete']);
    assert.deepEqual([deleted.status, deleted.json.code], [2, 'usage']);
    assert.match(String(deleted.json.detail), /deletes what its own line names/);
    assert.equal((await gb(['account', 'keys', 'get', key, id('key', 'z')])).json.code, 'usage', 'a word past what the command takes');
    assert.deepEqual(sent, []);
    assert.deepEqual((await gb(['account', 'use', OTHER])).json, { profile: 'TEST', account: OTHER, project: null }, 'another account keeps no project of the last');

    writeFileSync(join(dir, 'state', 'genesysbrain', 'account-TEST.json'), '{"format":"TEST"}');
    const off = await gb(['account', 'projects', 'list']);
    assert.deepEqual([off.json.code, off.json.detail], ['config_invalid', "account-<profile>.json in the CLI's state folder: gb account use writes it again"]);
});

test('@lesson a provider\'s credential is read off a file or the stdin, a key\'s text, a cloud\'s object or null; on the line it is refused before any request and never quoted', async (t) => {
    const { dir, gb, sent } = await home(t);
    const line = ['account', 'connections', 'update', id('con', 'e'), '--account', ACCOUNT, '--credential'];
    const cloud = { TEST: 'cloud', key: 'TEST-cloud-credential' };
    for (const [given, stdin, credential] of [
        [`@${filed(dir, 'key', 'TEST-provider-credential\n')}`, '', 'TEST-provider-credential'], ['-', 'TEST-from-the-stdin\n', 'TEST-from-the-stdin'], ['-', JSON.stringify(cloud), cloud], ['-', 'null', null],
    ] as const) {
        const run = await gb([...line, given], { stdin });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.deepEqual(sent.splice(0).map(({ body }) => body), [{ credential }]);
    }
    const shown = await gb([...line, 'TEST-shown-credential']);
    assert.deepEqual([shown.status, shown.json.code], [2, 'usage']);
    assert.ok(!(shown.stdout + shown.stderr).includes('TEST-shown-credential'));
    const twice = await gb([...line, '-', '--models', '-'], { stdin: 'TEST' });
    assert.match(String(twice.json.detail), /each read the stdin: one does/);
    const number = await gb(['account', 'projects', 'list', '--account', ACCOUNT, '--limit', 'TEST-two']);
    assert.equal(number.json.detail, '--limit is a whole number');
    const json = await gb(['account', 'projects', 'update', PROJECT, '--account', ACCOUNT, '--limits', 'TEST{']);
    assert.equal(json.json.detail, '--limits is a JSON value: what it was given is none');
    assert.deepEqual(sent, []);
});

test('@lesson a key the service mints goes to a new file of its owner\'s alone and to no output, the file one GB_CREDENTIALS names; with no --out nothing is asked, and a file that does not take it says which key to revoke', async (t) => {
    const minted = { id: id('mgk', 'h'), name: 'TEST', secret: 'gbm_TEST-minted-once' };
    let folder: string | null = null;
    const { dir, gb, sent } = await home(t, {
        answer: ({ method }) => {
            if (folder !== null) rmSync(folder, { recursive: true });
            return method === 'POST' ? { status: 201, body: minted } : undefined;
        },
    });
    const line = ['account', 'management-keys', 'create', 'TEST', '--role', 'viewer', '--account', ACCOUNT];
    const none = await gb(line);
    assert.deepEqual([none.status, none.json.code], [2, 'usage']);
    const taken = await gb([...line, '--out', filed(dir, 'taken', 'TEST')]);
    assert.notEqual(taken.status, 0, 'a file that is there is written over by nothing');
    assert.equal(readFileSync(join(dir, 'taken'), 'utf8'), 'TEST');
    assert.deepEqual(sent, [], 'refused before the key was made');

    const out = join(dir, 'account.env');
    const run = await gb([...line, '--out', out]);
    assert.deepEqual([run.status, run.json], [0, { id: minted.id, name: 'TEST', stored: { kind: 'file-0600', location: out } }], run.stderr);
    assert.ok(!(run.stdout + run.stderr).includes(minted.secret));
    assert.deepEqual([statSync(out).mode & 0o777, readFileSync(out, 'utf8').split('\n').filter((read) => !read.startsWith('#'))], [0o600, [`GB_ACCOUNT_TOKEN=${minted.secret}`, '']]);
    sent.splice(0);
    assert.equal((await gb(['account', 'projects', 'list', '--account', ACCOUNT], { env: { GB_ACCOUNT_TOKEN: '', GB_CREDENTIALS: out } })).status, 0);
    assert.deepEqual(sent.map(({ bearer }) => bearer), [`Bearer ${minted.secret}`]);
    const project = await gb(['account', 'keys', 'create', 'TEST', '--account', ACCOUNT, '--project', PROJECT, '--out', join(dir, 'project.env')]);
    assert.equal(project.status, 0, project.stdout);
    assert.match(readFileSync(join(dir, 'project.env'), 'utf8'), /^GB_ACCOUNT_API_KEY=/m, 'a project\'s key is no account token');

    folder = join(dir, 'gone');
    mkdirSync(folder, { mode: 0o700 });
    const lost = await gb([...line, '--out', join(folder, 'account.env')]);
    assert.notEqual(lost.status, 0);
    assert.ok(!(lost.stdout + lost.stderr).includes(minted.secret), 'the secret in no output, though nothing holds it');
    assert.ok(lost.stdout.includes(minted.id), 'the key\'s id, to revoke it by');
    assert.ok((lost.stdout + lost.stderr).includes(KEY_NOT_STORED_STEP));
});

test('@lesson gb account status says the service\'s address, who calls and what is kept; signed out, or on an installation with no service, a command says so and the service is asked nothing', async (t) => {
    const accounts = [{ id: ACCOUNT, name: 'TEST', role: 'owner' }];
    const held = await home(t, { answer: ({ path }) => (path === `${UNDER}/v1/accounts` ? { status: 200, body: { items: accounts, next: null } } : undefined) });
    assert.deepEqual((await held.gb(['account', 'status'])).json, { service: held.service, signedIn: true, accounts, account: null, project: null });
    await held.gb(['account', 'use', ACCOUNT]);
    assert.equal((await held.gb(['account', 'status'])).json.account, ACCOUNT);
    held.sent.splice(0);
    const out = { env: { GB_ACCOUNT_TOKEN: '' } };
    assert.deepEqual((await held.gb(['account', 'status'], out)).json, { service: held.service, signedIn: false, accounts: null, account: ACCOUNT, project: null });
    const refused = await held.gb(['account', 'projects', 'list'], out);
    assert.deepEqual([refused.status, refused.json.code], [3, 'credential_missing']);
    const core = await held.gb(['account', 'projects', 'list'], { env: { GB_ACCOUNT_TOKEN: 'gbk_TEST-a-key-of-the-core' } });
    assert.deepEqual([core.json.code, (core.stdout + core.stderr).includes('TEST-a-key-of-the-core')], ['credential_invalid', false]);
    const admin = await held.gb(['--admin', 'account', 'projects', 'list']);
    assert.deepEqual([admin.status, admin.json.code], [2, 'usage']);
    assert.deepEqual(held.sent, []);

    const off = await home(t, { service: false });
    assert.deepEqual((await off.gb(['account', 'status'])).json, { service: null, signedIn: false, accounts: null, account: null, project: null });
    const none = await off.gb(['account', 'accounts', 'list']);
    assert.equal(none.json.code, 'account_service_none');
    assert.ok((none.stdout + none.stderr).includes(CLIENT_PROBLEMS.account_service_none.nextStep));
    assert.deepEqual(off.sent, []);
});

/** A keychain in memory, its writes counted. */
function keychainOf(tokens: AccountTokens | null) {
    const items = new Map<string, string>();
    let writes = 0;
    const keychain: Keychain = {
        read: async (account) => items.get(account) ?? null,
        write: async (account, value) => { writes += 1; items.set(account, value); },
        remove: async (account) => items.delete(account),
    } as Keychain;
    if (tokens !== null) items.set(accountTokensAccount('TEST'), Buffer.from(JSON.stringify(tokens), 'utf8').toString('base64url'));
    return { keychain, items, writes: () => writes };
}
const NOW = 1_800_000_000_000;
const tokensOf = (over: Partial<AccountTokens> = {}): AccountTokens => ({
    format: 'gb-account-tokens/1', access: 'TEST-access-1', refresh: 'TEST-refresh-1', expiresAt: NOW + 300_000, resource: 'https://accounts.example.test', subject: 'TEST-person', ...over,
});

test('@lesson a kept access token is given as it is until a minute before its end, then renewed once however many runs ask, the next refresh token stored before the access token is used', async () => {
    let locked = false;
    const presented: (string | null)[] = [];
    const over: Renewal = {
        now: () => NOW, sleep: async () => { await new Promise((resolve) => { setImmediate(resolve); }); },
        renew: async (tokens) => {
            presented.push(tokens.refresh);
            await new Promise((resolve) => { setImmediate(resolve); });
            return tokensOf({ access: 'TEST-access-2', refresh: 'TEST-refresh-2' });
        },
        lock: () => {
            if (locked) return null;
            locked = true;
            return () => { locked = false; };
        },
    };
    assert.equal(await keptAccountToken(null, 'TEST', over), null, 'no keychain, no token');
    assert.equal(await keptAccountToken(keychainOf(null).keychain, 'TEST', over), null, 'none kept');
    assert.equal(await keptAccountToken(keychainOf(tokensOf({ expiresAt: NOW + 60_001 })).keychain, 'TEST', over), 'TEST-access-1');
    assert.deepEqual(presented, []);

    const ending = keychainOf(tokensOf({ expiresAt: NOW + 60_000 }));
    assert.deepEqual(await Promise.all([1, 2, 3].map(() => keptAccountToken(ending.keychain, 'TEST', over))), ['TEST-access-2', 'TEST-access-2', 'TEST-access-2']);
    assert.deepEqual([presented.splice(0), ending.writes(), locked], [['TEST-refresh-1'], 1, false], 'one renewal, stored once, the lock given back');
    assert.equal((await readAccountTokens(ending.keychain, 'TEST'))?.refresh, 'TEST-refresh-2');

    const deaf = keychainOf(tokensOf({ expiresAt: NOW }));
    await assert.rejects(keptAccountToken({ ...deaf.keychain, write: async () => { throw new Error('TEST not written'); } } as Keychain, 'TEST', over), /TEST not written/, 'never used unstored');
    assert.equal(locked, false);
});

test('@lesson a kept token that cannot be renewed is a new sign-in: no refresh token, the provider\'s refusal, or another run that never ends its own; an item of another form is refused by its name', async () => {
    const over: Renewal = { now: () => NOW, sleep: async () => {}, renew: async () => { throw new Error('TEST renewed'); }, lock: () => null };
    const none = await refusalOf(() => keptAccountToken(keychainOf(tokensOf({ expiresAt: NOW, refresh: null })).keychain, 'TEST', over));
    assert.deepEqual([none.code, none.action], ['restart_login', 'restart_login']);
    const held = await refusalOf(() => keptAccountToken(keychainOf(tokensOf({ expiresAt: NOW })).keychain, 'TEST', over));
    assert.deepEqual([held.code, held.detail], ['restart_login', 'another run renews it, and did not end within 15 seconds']);
    const { keychain, items } = keychainOf(null);
    items.set(accountTokensAccount('TEST'), Buffer.from('{"format":"TEST","access":"TEST-access-1"}').toString('base64url'));
    const off = await refusalOf(() => readAccountTokens(keychain, 'TEST'));
    assert.equal(off.code, 'keychain_failed');
    assert.ok(!String(off.detail).includes('TEST-access-1'));
});

test('@lesson the one sign-in names the account service its resource, once on each request, and its tokens renew once each for the same person alone; a refresh token given up renews nothing, and a sign-in with no service asks what it always did', async (t) => {
    const idp = await identityProvider();
    const front = await providerFront(idp, { subject: 'TEST-person', password: 'TEST-password' });
    t.after(() => front.close());
    const resource = 'https://accounts.example.test/v1';
    const at = { issuer: front.url, clientId: CLI_CLIENT_ID };
    /** A person at the provider's page: the login posted, its redirect followed to the CLI's loopback. */
    const open = async (url: string) => {
        const authorization = /name="authorization" value="([^"]*)"/.exec(await (await fetch(url)).text())![1]!;
        const answer = await fetch(new URL('/login', url), { method: 'POST', redirect: 'manual', body: new URLSearchParams({ authorization, username: 'TEST-person', password: 'TEST-password' }) });
        void fetch(answer.headers.get('location')!).then((back) => back.text());
    };
    const signIn = (account?: { readonly renewed: boolean }) => signInThroughProvider({ ...at, nonce: 'TEST-nonce', open, ...(account === undefined ? {} : { account: { resource, now: () => NOW, ...account } }) });

    assert.equal((await signIn()).account, null);
    const { subject, account } = await signIn({ renewed: true });
    assert.deepEqual([subject, account?.subject, account?.resource, account?.expiresAt], ['TEST-person', 'TEST-person', resource, NOW + 300_000]);
    assert.equal((await signIn({ renewed: false })).account?.refresh, null);
    assert.deepEqual(front.authorizations.map(({ scope, resources }) => [scope, resources]), [['openid', []], ['openid email offline_access', [resource]], ['openid email', [resource]]]);
    assert.deepEqual(front.tokenRequests.map(({ resources }) => resources), [[], [resource], [resource]]);

    const renewed = await renewThroughProvider({ ...at, tokens: account!, now: () => NOW + 1 });
    assert.deepEqual([renewed.expiresAt, renewed.subject, renewed.resource], [NOW + 300_001, 'TEST-person', resource]);
    assert.ok(renewed.access !== account!.access && renewed.refresh !== null && renewed.refresh !== account!.refresh);
    assert.deepEqual(front.tokenRequests.at(-1), { grant: 'refresh_token', resources: [resource] });
    assert.equal((await refusalOf(() => renewThroughProvider({ ...at, tokens: account!, now: () => NOW }))).code, 'restart_login', 'a refresh token is taken once');

    front.renewsAs = 'none';
    const unnamed = await renewThroughProvider({ ...at, tokens: renewed, now: () => NOW });
    assert.equal(unnamed.subject, 'TEST-person', 'an answer with no ID token, which a renewal may leave out');
    front.renewsAs = 'another';
    const another = await refusalOf(() => renewThroughProvider({ ...at, tokens: unnamed, now: () => NOW }));
    assert.deepEqual([another.code, another.detail], ['restart_login', "the provider renewed the account service's tokens for another person"]);

    front.renewsAs = 'person';
    const last = (await signIn({ renewed: true })).account!;
    await revokeThroughProvider({ ...at, refresh: last.refresh! });
    assert.deepEqual(front.revoked, [last.refresh]);
    assert.equal((await refusalOf(() => renewThroughProvider({ ...at, tokens: last, now: () => NOW }))).code, 'restart_login');
});

test('@lesson gb auth login --out puts the access token beside the session in the one file, asking for none to renew it with; gb account reads it there', async (t) => {
    const sent: Sent[] = [];
    const service = await served(t, (request) => {
        sent.push(request);
        return { status: 200, body: { items: [], next: null } };
    });
    const world = await clientsWorld(t, { accountsPublicUrl: service, keychain: false });
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    const file = join(world.home, 'session.env');
    const run = await world.gb(['auth', 'login', '--out', file]);
    ok(run, 'gb auth login');
    assert.deepEqual(world.provider.authorizations.map(({ scope, resources }) => [scope, resources]), [['openid email', [service]]]);
    const token = /^GB_ACCOUNT_TOKEN=(.+)$/m.exec(readFileSync(file, 'utf8'))?.[1];
    assert.ok(token !== undefined && !(run.stdout + run.stderr).includes(token), 'in the file and in no output');
    assert.equal((ok(await world.gb(['account', 'status'], { env: { GB_CREDENTIALS: file } }), 'gb account status') as { signedIn: boolean }).signedIn, true);
    assert.deepEqual(sent.map(({ bearer }) => bearer), [`Bearer ${token}`]);
    assert.equal(existsSync(join(world.stateHome, 'genesysbrain', 'account-default.json')), false, 'nothing kept that no gb account use asked for');
});

test('@lesson gb auth login keeps the tokens in the keychain, gb account renews them by its clock, and gb auth logout gives them up at the provider', { skip: !KEYCHAIN_HERE && 'no keychain a suite can make on this system' }, async (t) => {
    const service = await served(t, () => ({ status: 200, body: { items: [], next: null } }));
    const world = await clientsWorld(t, { accountsPublicUrl: service });
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    ok(await world.gb(['auth', 'login']), 'gb auth login');
    ok(await world.gb(['account', 'accounts', 'list']), 'gb account accounts list');
    assert.deepEqual(world.provider.tokenRequests.map(({ grant }) => grant), ['authorization_code'], 'fresh: none renewed');
    world.h.clock.advance(250_000);
    ok(await world.gb(['account', 'accounts', 'list']), 'gb account accounts list, within a minute of its end');
    ok(await world.gb(['account', 'accounts', 'list']), 'gb account accounts list, renewed');
    assert.deepEqual(world.provider.tokenRequests.map(({ grant }) => grant), ['authorization_code', 'refresh_token']);
    ok(await world.gb(['auth', 'logout']), 'gb auth logout');
    assert.equal(world.provider.revoked.length, 1);
    assert.equal((ok(await world.gb(['account', 'status']), 'gb account status') as { signedIn: boolean }).signedIn, false);
});
