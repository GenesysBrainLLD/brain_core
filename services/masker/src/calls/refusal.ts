// What a call of the internal channel refuses with: a code of the closed set the channel declares
// (packages/masker-wire, MASKER_REFUSALS), answered at 422 and never a word of content. The refusal is thrown where it is met,
// through the order of the checks, and the server turns it into its answer. An error of a module below that holds its own code
// -- the custody's WrapRefused, the codec's CodecRefused, the NER's three, the chat model's outcomes (model/chat.ts) -- is read into
// this one at the call that met it, so that a code of the wrong family never reaches the wire.

import type { MaskerRefusal, RecordRefusal } from '../../../../packages/masker-wire/src/index.ts';

export class MaskerRefused extends Error {
    readonly code: MaskerRefusal;
    /** Of a completion refused by its model's outcome, the requests the model was sent first; none of any other refusal. */
    readonly asks: number | null;
    /** Of a typed write's records refused, each refused value's path and why (RecordRefusal), never the value; none of any other refusal. */
    readonly issues: ReadonlyArray<RecordRefusal> | null;
    constructor(code: MaskerRefusal, asks: number | null = null, issues: ReadonlyArray<RecordRefusal> | null = null) {
        super(code);
        this.name = 'MaskerRefused';
        this.code = code;
        this.asks = asks;
        this.issues = issues;
    }
}

export function refused(code: MaskerRefusal): never {
    throw new MaskerRefused(code);
}

/** A call whose body is none the channel declares: no refusal of the set, the core's defect, and a failure of the channel to it. */
export class MalformedCall extends Error {
    constructor() {
        super('malformed_call');
        this.name = 'MalformedCall';
    }
}
