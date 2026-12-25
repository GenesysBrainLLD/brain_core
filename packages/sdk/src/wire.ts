// What the two clients of the SDK share, the core's (client.ts) and the account service's (account.ts): an answer's text read as JSON within
// its bound, a value written as JSON, the wait before a retry, the options a caller hands held to their forms, and a failure named by its
// code alone. Nothing here knows an operation.

import { ANSWER_MOST_DEPTH } from '../../seal/src/formats.ts';
import { atPlace } from '../../surface/src/jsonSchema.ts';
import { withinDepth } from '../../client/src/anchor.ts';
import { refusedHere, type GenesysBrainError } from './errors.ts';
import { CLIENT_STEPS } from './generated.ts';
import { Secret } from './secret.ts';

/** The title of an answer nested past what a client reads. */
export const NESTED_TITLE = 'The core\'s answer is nested deeper than a client reads';

/** A JSON text of the core's nested past ANSWER_MOST_DEPTH, read as one that does not parse. */
export class NestedPastBound extends Error {
    constructor() {
        super(`nested past ${ANSWER_MOST_DEPTH} lists and objects`);
        this.name = 'NestedPastBound';
    }
}

/**
 * A JSON text of the core's as a client reads one: at most ANSWER_MOST_DEPTH lists and objects deep, its own the first, held to it before it
 * is parsed (withinDepth), as the Python SDK reads the same text -- a member written twice counted where each is written; deeper, NestedPastBound.
 */
export function answerJson(text: string): unknown {
    if (!withinDepth(text, ANSWER_MOST_DEPTH)) throw new NestedPastBound();
    return JSON.parse(text);
}

/** The longest wait a Retry-After is honoured for: a longer one ends the call, the refusal its caller's. */
export const MAX_RETRY_AFTER_MS = 60_000;
/**
 * The backoff's bounds: retry n waits from half to the whole of a ceiling of 1 s doubled n - 1 times and
 * stopped at 10 s, the jitter placing it, so that no wait is below 0.5 s nor above 10 s.
 */
const BACKOFF_FIRST_MS = 500;
const BACKOFF_LAST_MS = 10_000;

const UTF8 = new TextDecoder();
/** An answer's text as UTF-8's decoder reads it, one byte-order mark dropped as the Python SDK drops one: Response.text drops two. */
export const answerUtf8 = (bytes: ArrayBuffer): string => UTF8.decode(bytes);

/** A bearer a header carries: visible ASCII and nothing else, no white space. */
export const BEARER = /^[\x21-\x7e]+$/;

/** An error's code a failure is named by: a system call's, EACCES; a resolver's, ENOTFOUND; Node's own, ERR_FS_FILE_TOO_LARGE. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

/** The code `error` carries where it is of the platform's form (ERROR_CODE), or null: never a text a library or a peer put in its place. */
export function platformCodeOf(error: unknown): string | null {
    const code = error !== null && typeof error === 'object' ? (error as { readonly code?: unknown }).code : undefined;
    return typeof code === 'string' && ERROR_CODE.test(code) ? code : null;
}

export const reveal = (secret: Secret | string): string => (typeof secret === 'string' ? secret : secret.reveal());

/** The first of an object's own members a set does not hold, by its place among them, never its name; null where it holds each. */
export function strayPlace(given: object, takes: ReadonlySet<string>): string | null {
    const place = Object.keys(given).findIndex((name) => !takes.has(name));
    return place === -1 ? null : atPlace(place);
}

/** A value the client is made with, or a call's own, of another form than its help says: refused by what it is and its form, never the value. */
export function offForm(detail: string): GenesysBrainError {
    return refusedHere('invalid_request', 'fix_request', 'A client made of a value of another form', detail, { nextStep: CLIENT_STEPS.option_off_form });
}

/** Whether a value given -- neither undefined nor null, which the client takes as none -- is of another form than `holds` takes. */
export function givenOff(value: unknown, holds: (given: unknown) => boolean): boolean {
    return value !== undefined && value !== null && !holds(value);
}

/** The form of each option the client calls: its clock, its wait, its randomness, its fetch, a call's listener and a walk's page. */
export const isFunction = (value: unknown): boolean => typeof value === 'function';

/** Options as an object of the members `takes` alone, or refused: of another form, or a member it does not take by its place, never its name. */
export function heldOptions(options: unknown, takes: ReadonlySet<string>, named: string): void {
    if (options === null || typeof options !== 'object') throw offForm(`${named}s are an object of the members its help lists`);
    const stray = strayPlace(options, takes);
    if (stray !== null) throw refusedHere('invalid_request', 'fix_request', 'An option it does not take', `${named} ${stray}, is none it takes`, { nextStep: CLIENT_STEPS.keyword_unknown });
}

/** A Retry-After in whole seconds, as the core sends it, in milliseconds; null for none or another form. */
export function retryAfterMs(value: string | null): number | null {
    if (value === null || !/^\d{1,6}$/.test(value)) return null;
    return Number(value) * 1000;
}

/**
 * A value's JSON as JSON writes it as itself, each member read once, as the Python SDK's json: a text, a finite number, a truth value, null,
 * a list or an object (an object's, or of no prototype) of them, an object's member undefined no member; any other a TypeError, a toJSON read
 * nowhere. Each input is written by it once (asJson), a body or a payload of what it wrote by the platform's writer: none checked twice.
 */
export function jsonText(value: unknown): string {
    const write = (item: unknown, member: boolean): string | undefined => {
        if (typeof item === 'string' || typeof item === 'boolean' || item === null || (typeof item === 'number' && Number.isFinite(item))) return JSON.stringify(item);
        if (item === undefined && member) return undefined;
        if (Array.isArray(item)) {
            const items: string[] = [];
            for (let at = 0, length = item.length; at < length; at++) items.push(write(item[at], false) as string);
            return `[${items.join(',')}]`;
        }
        if (![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new TypeError('a value JSON does not write as itself');
        const members: string[] = [];
        for (const name of Object.keys(item as object)) {
            const written = write((item as Readonly<Record<string, unknown>>)[name], true);
            if (written !== undefined) members.push(`${JSON.stringify(name)}:${written}`);
        }
        return `{${members.join(',')}}`;
    };
    return write(value, false) as string;
}

/** The wait before retry `attempt`, its jitter placed by `random` in [0, 1). */
export function backoffMs(attempt: number, random: () => number): number {
    const ceiling = Math.min(BACKOFF_LAST_MS, 2 * BACKOFF_FIRST_MS * 2 ** (attempt - 1));
    return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}
