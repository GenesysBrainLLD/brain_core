// The central logger's contract: what a line may hold, as a closed set of kinds,
// and the interface a writer of lines meets. Nothing here writes a line, reads a clock or mints an id: the writer is
// packages/line-writer/src/writer.ts, and each service's events its own (services/core/src/log/events.ts, services/masker/src/log/events.ts).
// A line is one JSON object in the shape Cloud Logging reads: `severity`, `message` (the event's code, never free text), the request's
// trace id, bare, under `logging.googleapis.com/trace` on its lines alone, `timestamp`, the event's fields, and `refused` if any was.
// A field is one of six kinds, never a string: a code of a closed set, an id that passes its grammar, a count, a duration, a flag, or a
// record of such fields; its names are its table's, never the caller's, and which ids a line holds is its table's to say (LINE_IDS).
// What a line holds of a value is decided by its kind alone (`held`): a value that fails its kind is refused -- left out, or UNLISTED
// for a code -- and the refusal is the writer's to count, since a writer that threw would be swallowed by the hook that called it.

/** Cloud Logging's LogSeverity, each name with its number, as LogEntry's documentation lists them. */
export const LOG_SEVERITIES = Object.freeze({
    DEFAULT: 0, DEBUG: 100, INFO: 200, NOTICE: 300, WARNING: 400, ERROR: 500, CRITICAL: 600, ALERT: 700, EMERGENCY: 800,
} as const);
export type LogSeverity = keyof typeof LOG_SEVERITIES;

/** A request's trace id: 16 bytes in lowercase hex, the shape of Cloud Trace's. */
export const TRACE_ID = /^[0-9a-f]{32}$/;

/** The names a line holds beside its event's fields, which no event may name: `refused` counts the refusals made on it. */
export const LINE_KEYS = Object.freeze(['severity', 'message', 'logging.googleapis.com/trace', 'timestamp', 'refused'] as const);

/** What a code outside its set is written as, and the event a line of no listed event is written as. */
export const UNLISTED = 'unlisted';

/** A code of a closed set: UNLISTED belongs to every one. */
export type CodeKind<C extends string = string> = { readonly kind: 'code'; readonly codes: readonly C[] };
/** An id that passes its grammar, anchored at both ends, with no flag that makes a test stateful. */
export type IdKind = { readonly kind: 'id'; readonly grammar: RegExp };
/** A whole number, from zero. */
export type CountKind = { readonly kind: 'count' };
/** Milliseconds, a finite number from zero. */
export type DurationKind = { readonly kind: 'duration' };
export type FlagKind = { readonly kind: 'flag' };
/** Fields of their own, a record nested in the line. */
export type RecordKind<F extends FieldTable = FieldTable> = { readonly kind: 'record'; readonly fields: F };

export type FieldKind = CodeKind | IdKind | CountKind | DurationKind | FlagKind | RecordKind;
export type FieldTable = { readonly [name: string]: FieldKind };

export function code<const C extends string>(codes: readonly C[]): CodeKind<C | typeof UNLISTED> {
    return Object.freeze({ kind: 'code', codes: Object.freeze([...new Set<C | typeof UNLISTED>([...codes, UNLISTED])]) });
}
export function id(grammar: RegExp): IdKind {
    // Anchored at both ends -- a `$` its backslash escapes anchors nothing --, and with no flag but `i` and `u`: `m` lets
    // `^` and `$` match at a line's ends, so a grammar with it passes a value whose second line is free text, and `g`
    // and `y` keep a state between two tests.
    const { source, flags } = grammar;
    if (!source.startsWith('^') || !source.endsWith('$') || /(^|[^\\])(\\\\)*\\\$$/.test(source) || /[^iu]/.test(flags)) {
        throw new TypeError(`an id's grammar is anchored at both ends, single-line and stateless: /${source}/${flags}`);
    }
    // And held to the whole value whatever the source's shape: `^a|b$` anchors each alternative at one end only.
    return Object.freeze({ kind: 'id', grammar: new RegExp(`^(?:${source})$`, flags) });
}
export const COUNT: CountKind = Object.freeze({ kind: 'count' });
export const DURATION: DurationKind = Object.freeze({ kind: 'duration' });
export const FLAG: FlagKind = Object.freeze({ kind: 'flag' });
export function record<const F extends FieldTable>(fields: F): RecordKind<F> {
    return Object.freeze({ kind: 'record', fields: Object.freeze(fields) });
}

/** What a field of `kind` takes, as a caller writes it. */
export type FieldValue<K extends FieldKind> =
    K extends CodeKind<infer C> ? C
        : K extends IdKind ? string
            : K extends CountKind | DurationKind ? number
                : K extends FlagKind ? boolean
                    : K extends RecordKind<infer F> ? FieldsOf<F>
                        : never;

/** The fields of a table, each optional, as a caller writes them. */
export type FieldsOf<F extends FieldTable> = { readonly [N in keyof F]?: FieldValue<F[N]> };

/** The events of a writer, each a code with its fields. */
export type EventTable = { readonly [event: string]: FieldTable };

/** What a line holds: JSON with no free string. */
export type LineValue = string | number | boolean | { readonly [name: string]: LineValue };

/** What a line holds of a value of `kind`, and the paths below `path` of every refusal made on the way. */
export type Held = { readonly value: LineValue | undefined; readonly refused: readonly string[] };

const isPlainRecord = (value: unknown): value is Readonly<Record<string, unknown>> => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
};

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Each set's codes by themselves, made once a set: a line's codes are looked up, never searched. */
const INDEXES = new WeakMap<readonly string[], ReadonlyMap<string, string>>();
const indexOf = (codes: readonly string[]): ReadonlyMap<string, string> => {
    let index = INDEXES.get(codes);
    if (index === undefined) {
        index = new Map(codes.map((one) => [one, one]));
        INDEXES.set(codes, index);
    }
    return index;
};

/**
 * What a line holds of `value` as a field of `kind`: the value itself when its kind takes it, the set's own string for a
 * code, UNLISTED for a code outside the set, nothing otherwise; and each refusal, by its path under `path`. A name of a
 * record that the table does not hold is refused as `<path>.<unlisted name>`, never by the name given.
 */
export function held(kind: FieldKind, value: unknown, path: string): Held {
    switch (kind.kind) {
        case 'code': {
            const listed = typeof value === 'string' ? indexOf(kind.codes).get(value) : undefined;
            return listed === undefined ? { value: UNLISTED, refused: [path] } : { value: listed, refused: [] };
        }
        case 'id':
            return typeof value === 'string' && kind.grammar.test(value) ? { value, refused: [] } : { value: undefined, refused: [path] };
        case 'count':
            return isCount(value) ? { value, refused: [] } : { value: undefined, refused: [path] };
        case 'duration':
            return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? { value, refused: [] } : { value: undefined, refused: [path] };
        case 'flag':
            return typeof value === 'boolean' ? { value, refused: [] } : { value: undefined, refused: [path] };
        case 'record': {
            if (!isPlainRecord(value)) return { value: undefined, refused: [path] };
            const out: Record<string, LineValue> = {};
            const refused: string[] = [];
            for (const name of Object.keys(value)) if (!Object.hasOwn(kind.fields, name)) refused.push(`${path}.${UNLISTED}`);
            for (const [name, inner] of Object.entries(kind.fields)) {
                if (!Object.hasOwn(value, name) || value[name] === undefined) continue;
                const one = held(inner, value[name], `${path}.${name}`);
                refused.push(...one.refused);
                if (one.value !== undefined) out[name] = one.value;
            }
            return { value: out, refused };
        }
    }
}

/**
 * Lines, as the core's processes write them: one a request's, with its trace id, or one of the process, with none. Never
 * throws: what it cannot write, it refuses.
 */
export type LineLogger<T extends EventTable> = {
    /** A line of one request, its trace id on it. */
    request<E extends keyof T & string>(traceId: string, severity: LogSeverity, event: E, fields: FieldsOf<T[E]>): void;
    /** A line of the process, of no request: no trace id. */
    process<E extends keyof T & string>(severity: LogSeverity, event: E, fields: FieldsOf<T[E]>): void;
};
