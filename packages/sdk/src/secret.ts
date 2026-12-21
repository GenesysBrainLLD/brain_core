// A secret as the SDK hands one back: a value that does not print. An agent's script prints what it gets -- `console.log(res)`,
// `JSON.stringify(res)`, a template -- and a bearer, an API key or a token printed enters the host's transcript and the model provider's
// logs, where a passive reader holds it. So every member the declaration marks x-gb-secret comes back in this type, which prints
// `[redacted]`, `Secret [redacted]` under Node's inspection, and the value leaves it through reveal() alone, a call a reader of the script
// sees. EVERY VALUE A SECRET WRAPS IS KNOWN TO THE PROCESS FROM THAT MOMENT, and a refusal is redacted of each where it is made -- a
// GenesysBrainError's message, detail, title and problem, before its stack is captured --, as the CLI and the local MCP server redact what
// they print: a peer that quotes a credential back in a problem, or a message of the client's own that quotes one, prints none. So every
// credential the client knows passes through a Secret before an error can quote it: a secret an answer gives (the client's #accepted), a
// bearer the caller hands the client as a string (when it first calls with it), the CLI's stored credential and its client key's text
// (apps/cli/src/context.ts). What it cannot tell is a credential it never held, or one quoted cut in pieces or encoded otherwise.

const INSPECT = Symbol.for('nodejs.util.inspect.custom');

/** What a Secret prints in every form it prints in. */
export const REDACTED = '[redacted]';

/**
 * The shortest value the process redacts: a credential of the core's is three times as long, and a shorter value would cut words out
 * of every text, the redaction's own among them.
 */
export const SECRET_MIN_LENGTH = 16;

/** The values the process knows as secrets, the longest first, so that one holding another is redacted whole. */
const known = new Set<string>();
let longestFirst: readonly string[] = [];

/** A value redacted from every refusal and every text the CLI prints, from now on, for the life of the process. */
export function knowSecret(value: string): void {
    if (typeof value !== 'string' || value.length < SECRET_MIN_LENGTH || known.has(value)) return;
    known.add(value);
    longestFirst = [...known].sort((a, b) => b.length - a.length);
}

/** `text` with each value the process knows as a secret replaced by REDACTED, and the rest of it as it was. */
export function redact(text: string): string {
    let out = text;
    for (const value of longestFirst) if (out.includes(value)) out = out.replaceAll(value, REDACTED);
    return out;
}

/** A JSON value with every string in it redacted, a member's name among them, and a Secret its redaction. */
export function redactJson(value: unknown): unknown {
    if (typeof value === 'string') return redact(value);
    if (value instanceof Secret) return REDACTED;
    if (Array.isArray(value)) return value.map(redactJson);
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, member]) => [redact(name), redactJson(member)]));
    return value;
}

export class Secret {
    readonly #value: string;

    constructor(value: string) {
        if (typeof value !== 'string') throw new TypeError('a secret is a string');
        this.#value = value;
        knowSecret(value);
    }

    /** The value: the one way out. */
    reveal(): string {
        return this.#value;
    }

    toJSON(): string {
        return REDACTED;
    }

    toString(): string {
        return REDACTED;
    }

    [Symbol.toPrimitive](): string {
        return REDACTED;
    }

    [INSPECT](): string {
        return `Secret ${REDACTED}`;
    }
}
