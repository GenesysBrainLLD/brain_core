// The account service's operations in the TypeScript SDK, `client.account.projects.list({ account })`: each called from the table its own
// document gives (accountGenerated.ts), none written by hand. Where the service answers is the installation's to say, in the core's
// description (getSurface, x-gb-accounts); one that names none has no account service, and nothing is called. A call carries the account
// token alone, never a credential of the core's, and no proof. AN ANSWER IS HELD TO WHAT THE CLIENT READS OF IT -- an object, a page's
// items and next, a secret's text --, never to its schema whole: the service ships apart from the clients, and may add to what it says.

import { validate, resolverOf, atPlace, type Json } from '../../surface/src/jsonSchema.ts';
import { USER_AGENT } from '../../surface/src/userAgent.ts';
import { ACCOUNT_OPERATIONS, ACCOUNT_SCHEMAS, type AccountGroupsOf, type AccountInputs, type AccountOperationId, type AccountOutputs } from './accountGenerated.ts';
import { GenesysBrainError, refusedHere, type ProblemAction } from './errors.ts';
import { CLIENT_STEPS } from './generated.ts';
import { Secret, knowSecret } from './secret.ts';
import type { AccountInput, AccountOperation } from './table.ts';
import { BEARER, MAX_RETRY_AFTER_MS, answerJson, answerUtf8, backoffMs, givenOff, heldOptions, isFunction, jsonText, offForm, platformCodeOf, retryAfterMs, reveal } from './wire.ts';

/** What the account service knows the caller by: a value, or a function that gives one for each request, since a person's token expires. */
export type AccountToken = Secret | string | (() => Secret | string | Promise<Secret | string>);

/** What one call may add: a signal that aborts it, and a listener told the status and the headers of the answer it ends on. */
export type AccountCallOptions = { readonly signal?: AbortSignal; readonly answered?: (status: number, headers: Headers) => void };

/** The operations whose answer is a page, `{ items, next }`. */
export type AccountPagedOperationId = { [K in AccountOperationId]: AccountOutputs[K] extends { readonly items: readonly unknown[]; readonly next: string | null } ? K : never }[AccountOperationId];
type ItemOf<K extends AccountPagedOperationId> = AccountOutputs[K] extends { readonly items: readonly (infer T)[] } ? T : never;

/** A walk's options: a call's, and `page`, told each page whole before its items. */
export type AccountPageOptions<K extends AccountPagedOperationId = AccountPagedOperationId> = AccountCallOptions & { readonly page?: (page: AccountOutputs[K]) => void };

/** What the core's client hands this one: its own transport and waits, the name it sends a request under, and the core's description. */
export type AccountHost = {
    readonly token: AccountToken | null; readonly describe: () => Promise<unknown>; readonly fetch: typeof globalThis.fetch; readonly sleep: (ms: number) => Promise<void>;
    readonly retries: number; readonly random: () => number; readonly self: string;
};

const CALL_OPTIONS: ReadonlySet<string> = new Set(Object.keys({ signal: true, answered: true } satisfies Record<keyof AccountCallOptions, true>));
const PAGE_OPTIONS: ReadonlySet<string> = new Set([...CALL_OPTIONS, 'page']);
const resolveSchema = resolverOf({ components: { schemas: ACCOUNT_SCHEMAS } } as unknown as Json);

/** A credential of the core's by its prefix, which is never sent to the account service: all but a management key's, gbm_. */
const CORES_OWN = /^gb(?!m_)[a-z]_/u;
/** An error's code and a request's id, of the service's forms: any other text of a peer's is not carried as one. */
const CODE = /^[a-z][a-z0-9_]{0,63}$/u;
const REQUEST_ID = /^[A-Za-z0-9_=-]{1,255}$/u;
const ADDRESS = /^(?<scheme>https?):\/\/(?<host>[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::(?<port>[0-9]{1,5}))?(?<path>\/[^?#\s\\]*)?$/u;
const LOOPBACK = /^(?:localhost|\[::1\]|127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3})$/u;

/** Why a client sends no credential to `address`, or null: https, or http to this machine's loopback; no user, query or fragment. */
export function accountAddressProblem(address: unknown): string | null {
    const read = typeof address === 'string' ? ADDRESS.exec(address)?.groups : undefined;
    if (read === undefined || Number(read.port ?? 0) > 65535) return 'an address is https://host[:port][/path], with no user, query or fragment';
    return read.scheme === 'http' && !LOOPBACK.test(read.host!) ? 'http reaches this machine\'s loopback alone' : null;
}

/** The account token a client is made with, held to its form and never quoted; none given is none. */
export function heldAccountToken(token: unknown): AccountToken | null {
    if (givenOff(token, (value) => typeof value === 'string' || value instanceof Secret || isFunction(value))) throw offForm('an account token is a string, a Secret, or a function that gives one');
    return (token ?? null) as AccountToken | null;
}

export interface AccountClient extends AccountGroupsOf<AccountCallOptions> {}

export class AccountClient {
    readonly #host: AccountHost;
    #address: Promise<string> | null = null;

    constructor(host: AccountHost) {
        this.#host = host;
        const groups = new Map<string, Record<string, unknown>>();
        for (const id of Object.keys(ACCOUNT_OPERATIONS) as AccountOperationId[]) {
            const [group, name] = id.split('.') as [string, string];
            const held = groups.get(group) ?? {};
            held[name] = (input: unknown, options?: AccountCallOptions) => this.call(id, (input ?? {}) as never, options);
            groups.set(group, held);
        }
        for (const [group, held] of groups) Object.defineProperty(this, group, { value: Object.freeze(held), enumerable: false });
    }

    /** The address of the installation's account service, which a person's sign-in names as its resource: read once a client, `account_service_none` where there is none. */
    async address(): Promise<string> {
        this.#address ??= this.#readAddress();
        try {
            return await this.#address;
        } catch (error) {
            this.#address = null;
            throw error;
        }
    }

    /** One operation, by its id: its inputs held to their declared forms, then its request, sent again where that is safe. */
    async call<K extends AccountOperationId>(operationId: K, input: AccountInputs[K], options: AccountCallOptions = {}): Promise<AccountOutputs[K]> {
        const operation = operationOf(operationId);
        heldOptions(options, CALL_OPTIONS, "the call's option");
        if (givenOff(options.signal, (signal) => signal instanceof AbortSignal)) throw offForm("a call's signal is an AbortSignal");
        if (givenOff(options.answered, isFunction)) throw offForm("a call's answered is a function");
        const values = inputsOf(operation, input ?? {});
        // A token that is off, or none, is refused before anything is asked of the core; one a function gives is asked for each request.
        if (typeof this.#host.token !== 'function') bearerOf(this.#host.token);
        const url = `${(await this.address()).replace(/\/+$/u, '')}${targetOf(operation, values)}`;
        const body = operation.body ? jsonText(Object.fromEntries(operation.inputs.filter((i) => i.in === 'body' && values.has(i.name)).map((i) => [i.name, values.get(i.name)]))) : undefined;
        for (let attempt = 1; ; attempt += 1) {
            const { token } = this.#host;
            const bearer = bearerOf(typeof token === 'function' ? await token() : token);
            let answer: { readonly status: number; readonly headers: Headers; readonly text: string };
            try {
                const response = await this.#host.fetch(url, {
                    method: operation.method, redirect: 'manual', ...(body === undefined ? {} : { body }), ...(options.signal === undefined ? {} : { signal: options.signal }),
                    headers: { accept: 'application/json', authorization: `Bearer ${bearer}`, [USER_AGENT]: this.#host.self, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
                });
                answer = { status: response.status, headers: response.headers, text: answerUtf8.decode(await response.arrayBuffer()) };
            } catch (error) {
                if (options.signal?.aborted === true) throw error;
                if (operation.method !== 'GET' || attempt > this.#host.retries) throw unanswered(error, attempt > 1);
                await this.#host.sleep(backoffMs(attempt, this.#host.random));
                continue;
            }
            if (answer.status >= 200 && answer.status < 300) {
                const taken = takenOf(operation, answer);
                options.answered?.(answer.status, answer.headers);
                return taken as AccountOutputs[K];
            }
            // A 429 was refused before it did anything; what else failed may have been done, so only a read is asked again.
            const again = answer.status === 429 || (answer.status === 503 && operation.method === 'GET');
            const after = retryAfterMs(answer.headers.get('retry-after'));
            if (!again || attempt > this.#host.retries || (after !== null && after > MAX_RETRY_AFTER_MS)) throw refusalOf(operation, answer, again && attempt > 1);
            await this.#host.sleep(after ?? backoffMs(attempt, this.#host.random));
        }
    }

    /** Every item of an operation that answers a page, page after page, each page one call: no snapshot, each read as it is when asked. */
    async *paginate<K extends AccountPagedOperationId>(operationId: K, input: AccountInputs[K], options: AccountPageOptions<K> = {}): AsyncGenerator<ItemOf<K>> {
        const operation = operationOf(operationId);
        if (!operation.paged) throw refusedHere('invalid_request', 'fix_request', 'No such paged operation', `${operation.operationId} answers no page of items and next`, { nextStep: CLIENT_STEPS.account_no_page });
        heldOptions(options, PAGE_OPTIONS, "the call's option");
        const { page: told, ...call } = options;
        if (givenOff(told, isFunction)) throw offForm("a walk's page is a function");
        let after: string | null = null;
        do {
            const page = await this.call(operationId, { ...input, ...(after === null ? {} : { after }) } as AccountInputs[K], call);
            told?.(page);
            const read = page as unknown as { readonly items: readonly ItemOf<K>[]; readonly next: string | null };
            yield* read.items;
            after = read.next;
        } while (after !== null);
    }

    async #readAddress(): Promise<string> {
        const described = await this.#host.describe() as { readonly 'x-gb-accounts'?: { readonly url?: unknown } | null };
        const accounts = described['x-gb-accounts'];
        if (accounts === undefined || accounts === null) throw refusedHere('account_service_none', 'none', 'The installation has no account service', 'the core\'s description names none');
        const problem = accountAddressProblem(accounts.url);
        if (problem !== null) throw refusedHere('response_invalid', 'none', 'The account service\'s address is none a client calls', problem, { nextStep: CLIENT_STEPS.account_address_off });
        return accounts.url as string;
    }
}

function operationOf(id: unknown): AccountOperation {
    if (typeof id === 'string' && Object.hasOwn(ACCOUNT_OPERATIONS, id)) return ACCOUNT_OPERATIONS[id as AccountOperationId];
    throw refusedHere('invalid_request', 'fix_request', 'No such operation', 'the call\'s first argument names no operation of the account service',
        { nextStep: CLIENT_STEPS.account_no_operation });
}

/** The bearer a request carries, known to the process before anything quotes it; none, or one that is not the service's, refused unsent. */
function bearerOf(token: unknown): string {
    if (token === null || token === undefined) {
        throw refusedHere('credential_missing', 'reauthenticate', 'No account token to call with', 'the account service takes an account token, and the client holds none', { nextStep: CLIENT_STEPS.account_token_missing });
    }
    const bearer = typeof token === 'string' || token instanceof Secret ? reveal(token) : '';
    knowSecret(bearer);
    if (CORES_OWN.test(bearer) || !BEARER.test(bearer)) {
        throw refusedHere('credential_invalid', 'reauthenticate', 'The account token is none the account service takes',
            'a credential of the core\'s, or a value no header carries: it is never printed', { nextStep: CLIENT_STEPS.account_token_off });
    }
    return bearer;
}

/** Every text a secret input holds, known to the process: a cloud's credentials are an object of them. */
function knowTexts(value: unknown): void {
    if (typeof value === 'string') knowSecret(value);
    else if (value !== null && typeof value === 'object') Object.values(value).forEach(knowTexts);
}

/** The inputs given, each as it will be sent, held to its declared schema: refused by its name and its form, never its value. */
function inputsOf(operation: AccountOperation, given: Readonly<Record<string, unknown>>): Map<string, Json> {
    const stray = Object.keys(given).findIndex((name) => !operation.inputs.some((input) => input.name === name));
    if (stray !== -1) {
        throw refusedHere('invalid_request', 'fix_request', 'An input the operation does not take', `the input ${atPlace(stray)}, is none ${operation.operationId} takes`, { nextStep: CLIENT_STEPS.account_input_unknown });
    }
    const values = new Map<string, Json>();
    for (const input of operation.inputs) {
        const value = given[input.name];
        if (value === undefined) {
            if (input.required) throw refusedHere('invalid_request', 'fix_request', 'An input the operation requires is missing', `${operation.operationId} requires ${input.name}`, { nextStep: CLIENT_STEPS.input_missing });
            continue;
        }
        values.set(input.name, heldInput(operation, input, value));
    }
    return values;
}

function heldInput(operation: AccountOperation, input: AccountInput, given: unknown): Json {
    const value = input.secret && given instanceof Secret ? given.reveal() : given;
    if (input.secret) knowTexts(value);
    let sent: Json;
    try {
        sent = JSON.parse(jsonText(value)) as Json;
    } catch {
        throw refusedHere('invalid_request', 'fix_request', 'An input that is not JSON', `${operation.operationId}'s ${input.name}: a JSON value`, { nextStep: CLIENT_STEPS.input_not_json });
    }
    const errors = validate(sent, input.schema as Json, resolveSchema, `$.${input.name}`, 0, false);
    if (errors.length > 0) {
        throw refusedHere('invalid_request', 'fix_request', 'An input off its declared schema', `${operation.operationId}'s ${input.name}: ${errors.slice(0, 3).join('; ')}`, { nextStep: CLIENT_STEPS.account_input_off });
    }
    return sent;
}

function targetOf(operation: AccountOperation, values: ReadonlyMap<string, Json>): string {
    const path = operation.path.replace(/\{([a-z_]+)\}/gu, (_, name: string) => encodeURIComponent(String(values.get(name))));
    const query = operation.inputs.filter((input) => input.in === 'query' && values.has(input.name)).map((input) => `${input.name}=${encodeURIComponent(String(values.get(input.name)))}`);
    return query.length === 0 ? path : `${path}?${query.join('&')}`;
}

const requestIdOf = (headers: Headers): string | null => {
    const id = headers.get('x-request-id');
    return id !== null && REQUEST_ID.test(id) ? id : null;
};

/** An answer's JSON object, or null for any other text. */
function objectOf(text: string): Record<string, unknown> | null {
    try {
        const body = answerJson(text);
        return body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
    } catch {
        return null;
    }
}

/** A success as the caller reads it: null for an operation with no body, its secrets each in a Secret, off what the client reads refused. */
function takenOf(operation: AccountOperation, answer: { readonly status: number; readonly headers: Headers; readonly text: string }): Record<string, unknown> | null {
    if (operation.answer === null) return null;
    const body = objectOf(answer.text);
    const page = body === null || !operation.paged || (Array.isArray(body.items) && (body.next === null || typeof body.next === 'string'));
    if (body === null || !page || operation.secrets.some((name) => typeof body[name] !== 'string')) {
        throw refusedHere('response_invalid', 'none', 'The account service\'s answer is none the client reads', `${operation.operationId} answered ${answer.status} with a body off its form`,
            { nextStep: CLIENT_STEPS.account_answer_off, requestId: requestIdOf(answer.headers) });
    }
    return { ...body, ...Object.fromEntries(operation.secrets.map((name) => [name, new Secret(body[name] as string)])) };
}

/** What a caller does next of a refusal, by its status: the service's codes are its own, and one the core's table holds too means another thing. */
function readingOf(status: number): readonly [ProblemAction, string] {
    if (status === 401) return ['reauthenticate', CLIENT_STEPS.account_refused_token];
    if (status === 403) return ['ask_admin', CLIENT_STEPS.account_refused_role];
    if (status === 404) return ['fix_request', CLIENT_STEPS.account_refused_missing];
    if (status === 409) return ['fix_request', CLIENT_STEPS.account_refused_state];
    if (status === 429) return ['retry', CLIENT_STEPS.account_refused_rate];
    if (status >= 500) return ['retry', CLIENT_STEPS.account_unanswered];
    return ['fix_request', CLIENT_STEPS.account_refused_request];
}

/** The service's refusal, `{ error: { code, message } }`; a body of any other form is read by its status alone. */
function refusalOf(operation: AccountOperation, answer: { readonly status: number; readonly headers: Headers; readonly text: string }, exhausted: boolean): GenesysBrainError {
    const error = objectOf(answer.text)?.error as { readonly code?: unknown; readonly message?: unknown } | null | undefined;
    const requestId = requestIdOf(answer.headers);
    const said = typeof error === 'object' && error !== null && typeof error.code === 'string' && CODE.test(error.code) && typeof error.message === 'string';
    const server = answer.status >= 500;
    if (answer.status < 400 || (!said && !server && answer.status !== 429)) {
        return new GenesysBrainError({
            code: 'unexpected_answer', action: 'none', retryable: false, status: answer.status, title: 'The account service\'s answer is not a refusal of its form',
            detail: `${operation.operationId} answered ${answer.status}`, requestId, nextStep: CLIENT_STEPS.account_answer_off,
        });
    }
    const [action, nextStep] = readingOf(answer.status);
    return new GenesysBrainError({
        code: said ? error.code as string : 'unavailable', action, retryable: action === 'retry', status: answer.status, title: 'The account service refused the call',
        detail: said ? error.message as string : `${operation.operationId} answered ${answer.status}`, requestId, nextStep, exhausted,
    });
}

/** A request that got no answer: named by the error's name and its code alone, since a message may quote the bearer. */
function unanswered(error: unknown, exhausted: boolean): GenesysBrainError {
    const code = platformCodeOf(error) ?? platformCodeOf(error instanceof Error ? error.cause : undefined);
    const name = error instanceof Error ? error.name : typeof error;
    return new GenesysBrainError({
        code: 'transport_failed', action: 'retry', retryable: true, status: null, title: 'The request did not reach the account service, or its answer did not come back',
        detail: code === null ? name : `${name} ${code}`, exhausted, nextStep: CLIENT_STEPS.account_unanswered,
    });
}
