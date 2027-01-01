// The SDK's client of a command whose session was kept from another command's sign-in: where the core takes that session no more, a call is
// made again with the credential its command finds instead -- another session kept, or one signed in for --, under one Idempotency-Key, and the
// command goes on -- a walk of pages from the page refused, never from its first. Whoever makes the client says when there is none: the refusal
// is then the command's answer (commands/auth.ts, signsInAgain). Whatever ends the command after a try whose answer was lost -- the session
// that could not be signed in for, or a signal, among it -- says that the write may have been made, and under what it was sent (afterCall).

import {
    GenesysBrain, GenesysBrainError, OPERATIONS, type CallOptions, type ClientOperation, type ClientOptions, type Credential, type Inputs, type OperationId, type Outputs,
} from '../../../packages/sdk/src/index.ts';
import { afterCall } from '../../../packages/sdk/src/client.ts';
import { failedHere } from './output.ts';

/** What a call `refused` is made again with: a credential, another at each call of it, or null where there is none, or the refusal is none of the session's. */
export type Again = (refused: GenesysBrainError) => Promise<Credential | null>;

export class AgainClient extends GenesysBrain {
    readonly #again: Again;

    constructor(options: ClientOptions, again: Again) {
        super(options);
        this.#again = again;
    }

    override async call<K extends OperationId>(operationId: K, input: Inputs[K], options: CallOptions = {}): Promise<Outputs[K]> {
        // The key a creation is known by, made here where its caller gives none: a try whose answer was lost before the refusal may have
        // written, and the call made again is then answered what that one made.
        const keyed = (OPERATIONS[operationId] as ClientOperation).idempotency === 'required' && (input as { readonly idempotencyKey?: string }).idempotencyKey === undefined;
        const given = keyed ? { ...input, idempotencyKey: globalThis.crypto.randomUUID() } : input;
        let before: GenesysBrainError | null = null;
        const ended = (thrown: unknown): unknown => (before === null ? thrown : afterCall(thrown instanceof GenesysBrainError ? thrown : failedHere(thrown), before));
        for (;;) {
            try {
                return await super.call(operationId, given, options);
            } catch (thrown) {
                const error = ended(thrown);
                if (options.credential !== undefined || !(error instanceof GenesysBrainError)) throw error;
                before = error;
                const credential = await this.#again(error).catch((failed: unknown) => { throw ended(failed); });
                if (credential === null) throw error;
                this.credential = credential;
            }
        }
    }
}
