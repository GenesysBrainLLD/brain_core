// The account port's calls (client.ts) against a double on the loopback: each call's method, path, credential and body as the contract
// writes them; each answer of the contract as the core takes it; and whatever else -- silence, a connection cut, another status, a
// redirect, an answer malformed or past its bound -- the one failure, which says nothing of the address or the credential.

import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNTS_PAGE, ANSWER_MOST_BYTES, AccountsUnavailable, createAccountsClient, type AccountsClient } from './client.ts';
import { accountServiceDouble, type Answer, type ServiceDouble } from './testing/service.ts';

let double: ServiceDouble;
let client: AccountsClient;
const PROJECT = 'prj_0123456789abcdef01234567';
const INCARNATION = '0f0e0d0c-0b0a-4908-8706-050403020100';
const NONE: Answer = { status: 500 };

before(async () => {
    double = await accountServiceDouble(() => NONE);
    client = createAccountsClient({ service: double.service, callMs: 1_000 });
});
afterEach(() => { double.asked.length = 0; double.answer = () => NONE; });
after(async () => { await double?.close(); });

const answering = (answer: Answer) => { double.answer = () => answer; };
const askPlace = (account?: string) => client.askPlace({ project: PROJECT, incarnation: INCARNATION, subject: 'user-1', name: 'Notes', ...(account === undefined ? {} : { account }) });

/** The call refused as AccountsUnavailable, by `reason`, its message naming nothing of the service. */
async function unavailable(call: Promise<unknown>, reason: string, what: string): Promise<void> {
    await assert.rejects(call, (error: unknown) => {
        assert.ok(error instanceof AccountsUnavailable, `${what}: ${String(error)}`);
        assert.equal(error.reason, reason, what);
        assert.ok(!/127\.0\.0\.1|credential|user-1/.test(`${error.message} ${error.stack}`), what);
        assert.equal(error.cause, undefined, what);
        return true;
    });
}

test('a registration: a PUT of the project under the address\'s own path, with the credential, and the account where one is named; 200 and 201 both allow it, members it does not know ignored', async () => {
    for (const status of [200, 201]) {
        answering({ status, body: { account: 'acc_1', added: 'later' } });
        assert.deepEqual(await askPlace(), { allowed: true });
    }
    await askPlace('acc_1');
    const body = { incarnation: INCARNATION, subject: 'user-1', name: 'Notes' };
    const asked = { method: 'PUT', path: `/core/v1/projects/${PROJECT}`, authorization: 'Bearer test-account-credential' };
    assert.deepEqual(double.asked, [{ ...asked, body }, { ...asked, body }, { ...asked, body: { ...body, account: 'acc_1' } }]);
});

test('a registration refused: each code of the contract under its status, the accounts to choose from with account_required', async () => {
    for (const [status, code] of [[403, 'not_a_member'], [403, 'account_suspended'], [409, 'plan_limit']] as const) {
        answering({ status, body: { error: { code, message: 'words of the service' } } });
        assert.deepEqual(await askPlace(), { allowed: false, code });
    }
    answering({ status: 409, body: { error: { code: 'account_required' }, accounts: [{ id: 'acc_1', name: 'One', plan: 'x' }, { id: 'acc_2', name: 'Two' }] } });
    assert.deepEqual(await askPlace(), { allowed: false, code: 'account_required', accounts: [{ id: 'acc_1', name: 'One' }, { id: 'acc_2', name: 'Two' }] });
});

test('a registration answered by nothing of the contract is the service unavailable: no refusal and no permission is read in it', async () => {
    const cases: ReadonlyArray<readonly [string, Answer, string]> = [
        ['another refusal, a conflict', { status: 409, body: { error: { code: 'conflict' } } }, 'another_status'],
        ['a refusal under another status', { status: 409, body: { error: { code: 'not_a_member' } } }, 'another_status'],
        ['a refusal named as an object\'s own member', { status: 403, body: { error: { code: 'constructor' } } }, 'another_status'],
        ['an account to name, and none named', { status: 409, body: { error: { code: 'account_required' } } }, 'malformed_answer'],
        ['the credential refused', { status: 401, body: { error: { code: 'unauthorized' } } }, 'another_status'],
        ['a failure', { status: 503 }, 'another_status'],
        ['a redirect, never followed', { status: 307, headers: { location: 'http://127.0.0.1:9/elsewhere' } }, 'another_status'],
        ['a 200 of another service', { status: 200, text: '<html></html>' }, 'malformed_answer'],
        ['a 200 that names no account', { status: 200, body: {} }, 'malformed_answer'],
        ['an answer past its bound', { status: 200, body: { account: 'a', filler: 'x'.repeat(ANSWER_MOST_BYTES) } }, 'malformed_answer'],
        ['a connection cut', 'cut', 'no_answer'],
        ['silence', 'silence', 'timed_out'],
    ];
    for (const [what, answer, reason] of cases) {
        answering(answer);
        await unavailable(askPlace(), reason, what);
    }
    assert.equal(double.asked.length, cases.length, 'each asked once');
});

test('the changes: a GET after a cursor, encoded, a page at a time; an unknown cursor is null, and a malformed standing refuses the page whole', async () => {
    const page = {
        cursor: 'c 2', more: false, projects: [{ project: PROJECT, incarnation: INCARNATION.toUpperCase(), standing: 'suspended', why: 'x' }], people: [{ subject: 'user-1', state: 'barred' }],
    };
    answering({ status: 200, body: page });
    assert.deepEqual(await client.changes(''), {
        cursor: 'c 2', more: false, projects: [{ project: PROJECT, incarnation: INCARNATION, standing: 'suspended' }], people: [{ subject: 'user-1', state: 'barred' }],
    });
    await client.changes('c&1');
    assert.deepEqual(double.asked.map(({ method, path }) => [method, path]),
        [['GET', `/core/v1/changes?after=&limit=${ACCOUNTS_PAGE}`], ['GET', `/core/v1/changes?after=c%261&limit=${ACCOUNTS_PAGE}`]]);
    answering({ status: 410 });
    assert.equal(await client.changes('c1'), null);
    await unavailable(client.changes(''), 'another_status', 'the whole state gone');
    answering({ status: 200, body: { ...page, projects: [...page.projects, { project: PROJECT, incarnation: INCARNATION, standing: 'paused' }] } });
    await unavailable(client.changes('c1'), 'malformed_answer', 'a standing the contract does not name');
    answering({ status: 200, body: { ...page, more: true, cursor: 'c1' } });
    await unavailable(client.changes('c1'), 'malformed_answer', 'more, after the cursor it was asked from');
});

test('the counts: a POST of what each project holds and of those gone, told once a 204 says so', async () => {
    const at = new Date('2026-12-22T10:00:00Z');
    const told = { at, projects: [{ project: PROJECT, incarnation: INCARNATION, spaces: 2, documents: 3, bytes: 4 }], gone: [{ project: 'prj_gone', incarnation: INCARNATION }] };
    answering({ status: 204 });
    await client.counts(told);
    assert.deepEqual(double.asked.map(({ method, path, body }) => [method, path, body]), [['POST', '/core/v1/counts', { ...told, at: at.toISOString() }]]);
    answering({ status: 400 });
    await unavailable(client.counts(told), 'another_status', 'counts refused');
});

test('a call its caller ends is the caller\'s end, not the service\'s silence', async () => {
    answering('silence');
    const ended = new AbortController();
    const call = client.changes('', ended.signal);
    const reason = new Error('the caller ended');
    ended.abort(reason);
    await assert.rejects(call, reason);
});
