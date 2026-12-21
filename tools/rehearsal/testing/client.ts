// A client of the installation in memory, as an SDK's is one of an installation's: its own refusals made before anything is asked, by the
// credential an operation takes; a refusal of the installation's thrown as the error the SDK throws; a secret of an answer handed back in
// its wrapper; a document's pages sent each as a memory of its own. The CLI's commands, the TypeScript SDK's door and the Python one all ask
// through it.

import { GenesysBrainError, OPERATIONS, Secret, refusedHere, type ClientOperation, type Credential } from '../../../packages/sdk/src/index.ts';
import { problemOf as declared } from '../../../packages/surface/src/problems.ts';
import { asJson, type Json } from '../contracts.ts';
import { Refused, type Presented } from './core.ts';
import { minted, type State } from './state.ts';

export type CallOptions = { readonly signal?: AbortSignal; readonly answered?: (status: number, headers: Headers) => void; readonly credential?: Credential };

/** What carries a client's call to the installation: who asks, what, with what. */
export type Ask = (presented: Presented | null, operation: string, input: Json) => Promise<unknown>;

export const operationOf = (id: string): ClientOperation => (OPERATIONS as unknown as Readonly<Record<string, ClientOperation>>)[id] as ClientOperation;

/** A refusal's problem, as the installation writes it. */
export const problemOf = ({ code, more }: Refused): Json => ({ ...declared(code), ...more });

/** The SDK's error of a problem the installation answered. */
export function errorOf(problem: Json): GenesysBrainError {
    return new GenesysBrainError({
        code: String(problem.code), action: problem.action as never, retryable: problem.retryable === true, title: String(problem.title), status: (problem.status ?? null) as number | null, nextStep: problem.nextStep as string, problem,
    });
}

/** The credential an operation is asked with, or the client's own refusal of one it does not take. */
function credentialFor({ operationId, credentials, sessionUse }: ClientOperation, credential: Credential | null): Credential | null {
    if (credentials.length === 0) return null;
    if (credential === null) throw refusedHere('credential_missing', 'reauthenticate', 'No credential to call with', `${operationId} wants one`);
    if (credential.kind === 'apiKey' && !credentials.includes('apiKey')) {
        throw refusedHere('key_not_accepted', sessionUse === 'admin' ? 'use_admin_session' : 'reauthenticate', 'An API key does not call this operation', `${operationId} takes a session alone`);
    }
    if (credential.kind === 'session' && !credentials.includes('session')) throw refusedHere('api_key_required', 'fix_request', "The operation is an app's: its API key alone asks it", `${operationId} takes an API key alone`);
    if (credential.kind === 'session' && credential.use !== undefined) {
        if (sessionUse === 'admin' && credential.use !== 'admin') throw refusedHere('admin_session_required', 'use_admin_session', "An administrator's session is required", `${operationId} is a write of the administration`);
        if (sessionUse === 'data' && credential.use !== 'data') throw refusedHere('data_session_required', 'use_data_session', 'A session of the data plane is required', `${operationId} is of the data plane`);
    }
    return credential;
}

/** What a call is given, held to what its operation takes, as the SDK holds it before it sends: no input it takes none of, none it requires missing. */
function inputsHeld({ operationId, inputs }: ClientOperation, given: Json): void {
    const unknown = Object.keys(given).find((name) => !inputs.some((input) => input.name === name));
    const missing = inputs.find((input) => input.required && input.in !== 'reply' && given[input.name] === undefined);
    if (unknown !== undefined) throw refusedHere('invalid_request', 'fix_request', 'An input the operation does not take', `${unknown} is none ${operationId} takes`);
    if (missing !== undefined) throw refusedHere('invalid_request', 'fix_request', 'An input the operation requires is missing', `${operationId} requires ${missing.name}`);
}

const revealed = (bearer: Credential['bearer']): string => (typeof bearer === 'string' ? bearer : bearer.reveal());

const presentedOf = (credential: Credential): Presented => ({ bearer: revealed(credential.bearer), thumbprint: credential.clientKey.thumbprint });

/** An answer with each secret its operation declares in the wrapper that does not print it. */
function wrapped(operation: ClientOperation, answer: unknown): unknown {
    const secrets = operation.responses.flatMap((response) => response.secrets ?? []);
    const held = asJson(answer);
    return secrets.length === 0 ? answer : { ...held, ...Object.fromEntries(secrets.filter((name) => typeof held[name] === 'string').map((name) => [name, new Secret(String(held[name]))])) };
}

/** A client on `credential`, none for a caller that holds none; the ids it mints are the state's next, so that a call made again is the same. */
export function clientOver(state: State, ask: Ask, credential: Credential | null) {
    const call = async (id: string, input: Json, options: CallOptions = {}): Promise<unknown> => {
        const operation = operationOf(id);
        const held = credentialFor(operation, options.credential ?? credential);
        inputsHeld(operation, input);
        try {
            const answer = await ask(held === null ? null : presentedOf(held), id, input);
            options.answered?.(Number(operation.responses.at(-1)?.status), new Headers());
            return wrapped(operation, answer);
        } catch (error) {
            throw error instanceof Refused ? errorOf(problemOf(error)) : error;
        }
    };
    const methods = Object.fromEntries(Object.keys(OPERATIONS).map((id) => [id, (input: Json, options?: CallOptions) => call(id, input, options)]));
    return {
        ...methods, call, credential,
        certificates: (options?: CallOptions) => call('getMaskerCertificates', {}, options),
        /** Each page a memory of the document's, under a key and an id of its own. */
        async ingestDocument({ pages, sourceDoc = `pdf_${minted(state, '', 16)}`, resume: _resume, maxAttempts: _most, ...shared }: Json, options?: CallOptions): Promise<Json> {
            const sent = [];
            for (const [i, page] of (pages as readonly unknown[]).entries()) {
                const given = typeof page === 'string' ? { content: page } : asJson(page);
                const input = {
                    ...shared, content: given.content, memoryId: given.memoryId ?? `${state.count % 8}${minted(state, '', 31)}`, idempotencyKey: given.idempotencyKey ?? `page ${minted(state, '', 32)}`,
                    provenance: { sourceDoc, pageNumber: String(i + 1), docType: 'pdf' },
                };
                const accepted = asJson(await call('ingestMemory', input, options));
                sent.push({ number: i + 1, memoryId: input.memoryId, idempotencyKey: input.idempotencyKey, jobId: accepted.jobId, repeated: accepted.repeated, attempts: 1, documentId: accepted.documentId, version: accepted.version });
            }
            return { sourceDoc, version: null, pages: sent };
        },
    };
}

export type Client = ReturnType<typeof clientOver>;
