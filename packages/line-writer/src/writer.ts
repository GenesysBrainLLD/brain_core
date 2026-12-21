// The central logger's writer, one for each process of the core (services/core/src/process/own.ts) and of the masker
// (services/masker/src/server/main.ts): a line an event, JSON on process.stdout unless a sink is given, each field held to its kind by the
// contract (packages/kernel-contract/src/logger.ts) and every refusal counted, never thrown. ONE WRITER FOR BOTH SERVICES, here because the
// masker reaches no module of the core (.dependency-cruiser.cjs, masker-reaches-no-core) and a contract decides nothing: it imports the
// contract and node:crypto alone. THE TRACE ID is minted here, at a request's arrival in the core's listener, never read from a header of the
// public listener, whose value is the request's text, and never sent back. The masker reads the core's from the internal channel, held to
// it by this writer. THE TIME of a line is the epoch clock it is given, Date.now unless a suite gives its own; a duration is the caller's,
// on a clock that only goes forward.

import { randomBytes } from 'node:crypto';
import {
    LINE_KEYS, LOG_SEVERITIES, TRACE_ID, UNLISTED, held, record, type EventTable, type FieldsOf, type LineLogger, type LineValue, type LogSeverity,
} from '../../kernel-contract/src/index.ts';

/** Where the lines go: process.stdout, unless given. What `write` throws is counted, and the line is lost. */
export type LineSink = { write(text: string): unknown };

export type LineWriterOptions<T extends EventTable> = {
    readonly events: T;
    /** process.stdout unless given. */
    readonly sink?: LineSink;
    /** Epoch milliseconds, each line's timestamp: `Date.now` unless given. */
    readonly now?: () => number;
};

/** The refusals so far: how many, and by path -- `<event>.<field>`, the line's own `<event>.severity` and the like. */
export type Refusals = { readonly total: number; readonly byPath: ReadonlyMap<string, number> };

export type LineWriter<T extends EventTable> = LineLogger<T> & {
    /** Every refusal so far, by its path, never by a value or a name a caller gave. */
    refusals(): Refusals;
    /** The lines the sink threw on, which were written nowhere. */
    unwritten(): number;
};

/** A request's trace id: 16 bytes of a CSPRNG, in lowercase hex. */
export function mintTraceId(): string {
    return randomBytes(16).toString('hex');
}

const EVENT_NAME = /^[a-z][a-z0-9_]*$/;

/** A table this writer can hold lines to: events named in lower case, none UNLISTED, no field named as a line's own key. */
function checkedTable(events: EventTable): void {
    for (const [event, fields] of Object.entries(events)) {
        if (!EVENT_NAME.test(event) || event === UNLISTED) throw new TypeError(`an event is a code in lower case, and not ${UNLISTED}: ${event}`);
        for (const name of Object.keys(fields)) {
            if ((LINE_KEYS as readonly string[]).includes(name)) throw new TypeError(`${event}: a field may not be named ${name}, the line's own`);
        }
    }
}

/** A timestamp as Cloud Logging reads one: whole seconds and nanoseconds, from epoch milliseconds; null for no instant. */
function timestampOf(ms: unknown): { seconds: number; nanos: number } | null {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0 || ms > 8.64e15) return null;
    let seconds = Math.floor(ms / 1000);
    let nanos = Math.round((ms - seconds * 1000) * 1e6);
    if (nanos >= 1e9) {
        seconds += 1;
        nanos -= 1e9;
    }
    return { seconds, nanos };
}

export function createLineWriter<T extends EventTable>(options: LineWriterOptions<T>): LineWriter<T> {
    const { events } = options;
    checkedTable(events);
    const kinds = new Map(Object.entries(events).map(([event, fields]) => [event, record(fields)]));
    const sink = options.sink ?? process.stdout;
    const now = options.now ?? Date.now;
    const byPath = new Map<string, number>();
    let total = 0;
    let unwritten = 0;

    const refuse = (paths: readonly string[]) => {
        for (const path of paths) {
            byPath.set(path, (byPath.get(path) ?? 0) + 1);
            total += 1;
        }
    };

    function write(traceId: unknown, severity: unknown, event: unknown, fields: unknown): void {
        const kind = typeof event === 'string' ? kinds.get(event) : undefined;
        const message = kind === undefined ? UNLISTED : event as string;
        let text: string;
        try {
            const refused: string[] = kind === undefined ? [UNLISTED] : [];
            const listed = typeof severity === 'string' && Object.hasOwn(LOG_SEVERITIES, severity);
            if (!listed) refused.push(`${message}.severity`);
            const line: Record<string, LineValue> = { severity: listed ? severity : 'DEFAULT', message };
            if (traceId !== undefined) {
                if (typeof traceId === 'string' && TRACE_ID.test(traceId)) line['logging.googleapis.com/trace'] = traceId;
                else refused.push(`${message}.trace`);
            }
            const timestamp = timestampOf(now());
            if (timestamp === null) refused.push(`${message}.timestamp`);
            else line.timestamp = timestamp;
            if (kind !== undefined) {
                const own = held(kind, fields, message);
                refused.push(...own.refused);
                if (own.value !== undefined) Object.assign(line, own.value);
            }
            if (refused.length > 0) line.refused = refused.length;
            refuse(refused);
            text = `${JSON.stringify(line)}\n`;
        } catch {
            // Fields that could not be read -- a getter or a proxy that throws --, or a clock that threw: no line.
            refuse([`${message}.unreadable`]);
            unwritten += 1;
            return;
        }
        try {
            sink.write(text);
        } catch {
            unwritten += 1;
        }
    }

    return Object.freeze({
        request<E extends keyof T & string>(traceId: string, severity: LogSeverity, event: E, fields: FieldsOf<T[E]>): void {
            write(traceId, severity, event, fields);
        },
        process<E extends keyof T & string>(severity: LogSeverity, event: E, fields: FieldsOf<T[E]>): void {
            write(undefined, severity, event, fields);
        },
        refusals: (): Refusals => ({ total, byPath: new Map(byPath) }),
        unwritten: () => unwritten,
    });
}
