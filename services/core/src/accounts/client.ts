// The account port's calls, accounts/1, in which the core is always the caller: an account service -- the operator's own, which knows who
// pays for what -- is asked before a project is created, tells the core of the projects and the people whose standing changed, and is told
// what each project holds. Off while its two settings are empty (services/core/src/process/settings.ts), and then nothing here is built.
// EACH CALL IS BOUNDED: the credential this core is known by, no redirect followed, ACCOUNTS_CALL_MS from its start to its answer's last byte,
// ANSWER_MOST_BYTES of it read. AN ANSWER IS TAKEN WHOLE OR REFUSED WHOLE: a member it does not know is ignored, one malformed refuses it
// all, since a standing skipped would leave a suspended project served. Whatever is not an answer of the contract is AccountsUnavailable, its
// reason a closed code: never the address, the credential, a subject or a word of the service's.

import { Buffer } from 'node:buffer';
import { z } from 'zod/v3';
import { PROJECT_ID } from '../../../../packages/masker-wire/src/index.ts';
import { ACCOUNTS_NAMED_MOST, ACCOUNT_ID_MOST, ACCOUNT_NAME_MOST } from '../../../../packages/surface/src/schemas/common.ts';

/** The account service as the settings give it: its base address, whose path every call keeps, and this core's credential there. */
export type AccountService = { readonly baseUrl: string; readonly key: string };

/** How long a call may last, its answer read. */
export const ACCOUNTS_CALL_MS = 3_000;

/** The most of an answer that is read. */
export const ANSWER_MOST_BYTES = 1024 * 1024;

/** The most changes a page asks for, and the most projects a page of counts names. A page of changes past ANSWER_MOST_BYTES is asked for again half as long, down to one change. */
export const ACCOUNTS_PAGE = 500;

/** Why the service is taken as not answering: no answer, one past the time a call has, a status the contract does not name, an answer that is none of its. */
export const ACCOUNTS_FAILURES = ['no_answer', 'timed_out', 'another_status', 'malformed_answer'] as const;

/** The service did not answer as the contract says: what asked it does as with a service that is away. */
export class AccountsUnavailable extends Error {
    readonly reason: typeof ACCOUNTS_FAILURES[number];
    /** The status answered, where one was. */
    readonly status: number | null;
    constructor(reason: typeof ACCOUNTS_FAILURES[number], status: number | null = null) {
        super(`the account service did not answer: ${reason}`);
        this.name = 'AccountsUnavailable';
        this.reason = reason;
        this.status = status;
    }
}

/** A project as the two sides name it: its id, and the incarnation that tells it from one made anew under the same id. */
export type AccountProject = { readonly project: string; readonly incarnation: string };

const project = z.string().regex(PROJECT_ID);
const incarnation = z.string().uuid().transform((id) => id.toLowerCase());
const subject = z.string().min(1).max(2_000);
/** An instant with its offset, in epoch milliseconds. */
const instant = z.string().datetime({ offset: true }).transform((at) => Date.parse(at)).refine((at) => at >= 0);

const Account = z.object({ id: z.string().min(1).max(ACCOUNT_ID_MOST), name: z.string().max(ACCOUNT_NAME_MOST) });

const Refusal = z.object({
    error: z.object({ code: z.string() }),
    accounts: z.array(Account).max(ACCOUNTS_NAMED_MOST).optional(),
});

const Changes = z.object({
    cursor: z.string().min(1).max(2_000),
    more: z.boolean(),
    projects: z.array(z.object({
        project, incarnation, standing: z.enum(['active', 'read_only', 'suspended', 'gone']),
        /** Who is to own it; none where the service does not say. */
        owner: subject.nullish(),
        /** Who left its account, and when: a state, told on every page that tells the project. */
        leavers: z.array(z.object({ subject, left_at: instant })).optional(),
    })),
    people: z.array(z.object({ subject, state: z.enum(['barred', 'cleared']) })),
});

/** What the creation of a project is told: go on; or refused, by one of the contract's codes, with the accounts to choose from where it must name one. */
export type Registration =
    | { readonly allowed: true }
    | { readonly allowed: false; readonly code: 'not_a_member' | 'plan_limit' | 'account_suspended' }
    | { readonly allowed: false; readonly code: 'account_required'; readonly accounts: ReadonlyArray<{ readonly id: string; readonly name: string }> };

/** The refusals of a registration, each with the status it comes under. */
const REFUSALS = { not_a_member: 403, account_suspended: 403, plan_limit: 409, account_required: 409 } as const;

/** A page of what changed since a cursor, in the service's order; or that it knows the cursor no more, and the whole state is to be read again. */
export type ChangesPage = z.infer<typeof Changes>;

/** What a round of counts says of a project. */
export type ProjectCounts = AccountProject & { readonly spaces: number; readonly documents: number; readonly bytes: number };

export type AccountsClient = {
    /** Asks for a place for the project before it is created; the same project asked again is answered the same. */
    askPlace(asked: AccountProject & { readonly subject: string; readonly name: string; readonly account?: string }, signal?: AbortSignal): Promise<Registration>;
    /** What changed after `after`, '' for the whole state; null where the service knows the cursor no more. */
    changes(after: string, signal?: AbortSignal): Promise<ChangesPage | null>;
    /** Tells what each project holds, and which are gone: ACCOUNTS_PAGE of each at most. */
    counts(told: { readonly at: Date; readonly projects: readonly ProjectCounts[]; readonly gone: readonly AccountProject[] }, signal?: AbortSignal): Promise<void>;
};

/** An answer's body up to ANSWER_MOST_BYTES, or null past it. */
async function bounded(body: ReadableStream<Uint8Array> | null): Promise<Buffer | null> {
    if (body === null) return Buffer.alloc(0);
    const chunks: Uint8Array[] = [];
    let size = 0;
    // Leaving the loop cancels the stream, and with it the rest of the answer.
    for await (const chunk of body) {
        size += chunk.byteLength;
        if (size > ANSWER_MOST_BYTES) return null;
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

function parsed<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, bytes: Buffer | null, status: number): T {
    if (bytes === null) throw new AccountsUnavailable('malformed_answer', status);
    let value: unknown;
    try {
        value = JSON.parse(bytes.toString('utf8'));
    } catch {
        throw new AccountsUnavailable('malformed_answer', status);
    }
    const read = schema.safeParse(value);
    if (!read.success) throw new AccountsUnavailable('malformed_answer', status);
    return read.data;
}

export type AccountsClientOptions = {
    readonly service: AccountService;
    /** ACCOUNTS_CALL_MS unless a lesson gives its own. */
    readonly callMs?: number;
};

export function createAccountsClient(options: AccountsClientOptions): AccountsClient {
    const { baseUrl, key } = options.service;
    const callMs = options.callMs ?? ACCOUNTS_CALL_MS;
    // Appended, never resolved against the address: the path it was given stays in front of every call's.
    const base = baseUrl.replace(/\/+$/, '');
    // How many changes the next page asks for: fewer from a page past the bound to the last of its reading, whose pages are as heavy.
    let asksFor = ACCOUNTS_PAGE;

    async function call(method: 'GET' | 'PUT' | 'POST', path: string, body: unknown, signal: AbortSignal | undefined): Promise<{ readonly status: number; readonly bytes: Buffer | null }> {
        const deadline = AbortSignal.timeout(callMs);
        try {
            const response = await fetch(`${base}/core/v1/${path}`, {
                method,
                redirect: 'manual',
                headers: { accept: 'application/json', authorization: `Bearer ${key}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
                signal: signal === undefined ? deadline : AbortSignal.any([deadline, signal]),
            });
            return { status: response.status, bytes: await bounded(response.body) };
        } catch (error) {
            if (error instanceof AccountsUnavailable) throw error;
            // The caller's own end is the caller's, told as it was given; whatever else fetch threw may hold the address.
            signal?.throwIfAborted();
            throw new AccountsUnavailable(deadline.aborted ? 'timed_out' : 'no_answer');
        }
    }

    return Object.freeze({
        async askPlace(asked, signal) {
            const { project: id, ...rest } = asked;
            const { status, bytes } = await call('PUT', `projects/${encodeURIComponent(id)}`, rest, signal);
            if (status === 200 || status === 201) {
                // Its account is the service's to know: the core keeps none, and holds the answer to being one.
                parsed(z.object({ account: z.string().min(1) }), bytes, status);
                return { allowed: true };
            }
            if (status !== 403 && status !== 409) throw new AccountsUnavailable('another_status', status);
            const { error: { code }, accounts } = parsed(Refusal, bytes, status);
            if (!Object.hasOwn(REFUSALS, code) || REFUSALS[code as keyof typeof REFUSALS] !== status) throw new AccountsUnavailable('another_status', status);
            if (code !== 'account_required') return { allowed: false, code: code as 'not_a_member' | 'plan_limit' | 'account_suspended' };
            if (accounts === undefined) throw new AccountsUnavailable('malformed_answer', status);
            return { allowed: false, code, accounts };
        },
        async changes(after, signal) {
            const ask = () => call('GET', `changes?after=${encodeURIComponent(after)}&limit=${asksFor}`, undefined, signal);
            let { status, bytes } = await ask();
            // A page is as long as what it tells of each project, the people who left its account among them: refused for its length, it would be
            // asked for again without end, and every later change with it.
            while (status === 200 && bytes === null && asksFor > 1) {
                asksFor = Math.ceil(asksFor / 2);
                ({ status, bytes } = await ask());
            }
            // The whole state has no cursor to forget: a 410 to it is no answer, or the reading would start again without end.
            if (status === 410 && after !== '') return null;
            if (status !== 200) throw new AccountsUnavailable('another_status', status);
            const page = parsed(Changes, bytes, status);
            // A page that says there is more and leads nowhere would be read for ever.
            if (page.more && page.cursor === after) throw new AccountsUnavailable('malformed_answer', status);
            if (!page.more) asksFor = ACCOUNTS_PAGE;
            return page;
        },
        async counts(told, signal) {
            const { status } = await call('POST', 'counts', { at: told.at.toISOString(), projects: told.projects, gone: told.gone }, signal);
            if (status !== 204 && status !== 200) throw new AccountsUnavailable('another_status', status);
        },
    });
}
