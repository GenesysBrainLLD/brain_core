// The SDK's client of a command whose session was kept from another command's sign-in: where the core takes that session no more, a call signs
// in again and is made once more, under one Idempotency-Key, and the command goes on -- a walk of pages from the page refused, never from its
// first. ONCE A COMMAND, a client being one command's: a session refused a second time is the refusal the command answers.

import {
    GenesysBrain, GenesysBrainError, OPERATIONS, type CallOptions, type ClientOperation, type ClientOptions, type Credential, type Inputs, type OperationId, type Outputs,
} from '../../../packages/sdk/src/index.ts';

/** What signs in again for a call `refused`: the credential it is made with again, or null where the refusal is none of the session's. */
export type Again = (refused: GenesysBrainError) => Promise<Credential | null>;

export class AgainClient extends GenesysBrain {
    #again: Again | null;

    constructor(options: ClientOptions, again: Again) {
        super(options);
        this.#again = again;
    }

    override async call<K extends OperationId>(operationId: K, input: Inputs[K], options: CallOptions = {}): Promise<Outputs[K]> {
        // The key a creation is known by, made here where its caller gives none: a try whose answer was lost before the refusal may have
        // written, and the call made again is then answered what that one made.
        const keyed = (OPERATIONS[operationId] as ClientOperation).idempotency === 'required' && (input as { readonly idempotencyKey?: string }).idempotencyKey === undefined;
        const given = keyed ? { ...input, idempotencyKey: globalThis.crypto.randomUUID() } : input;
        try {
            return await super.call(operationId, given, options);
        } catch (error) {
            const again = this.#again;
            if (again === null || options.credential !== undefined || !(error instanceof GenesysBrainError)) throw error;
            const credential = await again(error);
            if (credential === null) throw error;
            this.#again = null;
            this.credential = credential;
            return super.call(operationId, given, options);
        }
    }
}
