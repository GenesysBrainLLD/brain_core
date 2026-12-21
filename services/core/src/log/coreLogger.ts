// The core's logger: the writer (writer.ts) over the core's events (events.ts), what a process composes and hands to its
// listeners and its worker (services/core/src/http/application.ts, services/core/src/worker/ingestWorker.ts); and the
// lines of one request, its trace id bound, what the listener hands that request's route (services/core/src/http/server.ts).

import type { FieldsOf, LineLogger, LogSeverity } from '../../../../packages/kernel-contract/src/index.ts';
import { CORE_EVENTS, type CoreEvents } from './events.ts';
import { createLineWriter, type LineSink, type LineWriter } from '../../../../packages/line-writer/src/index.ts';

/** What the boundary and the worker write through. */
export type CoreLogger = LineLogger<CoreEvents>;

/** The core's writer, with its refusals: what a process composes, and a suite reads. */
export type CoreLineWriter = LineWriter<CoreEvents>;

export function createCoreLogger(options: { readonly sink?: LineSink; readonly now?: () => number } = {}): CoreLineWriter {
    return createLineWriter({ events: CORE_EVENTS, ...options });
}

/**
 * The lines of one request, beside its answer's: each written with that request's trace id, which its holder never
 * reads, so a line it writes is that request's and no other's.
 */
export type RequestLines = {
    line<E extends keyof CoreEvents & string>(severity: LogSeverity, event: E, fields: FieldsOf<CoreEvents[E]>): void;
};

/** The lines of the request whose trace id is `traceId`, written through `logger`. */
export function requestLines(logger: CoreLogger, traceId: string): RequestLines {
    return Object.freeze({
        line<E extends keyof CoreEvents & string>(severity: LogSeverity, event: E, fields: FieldsOf<CoreEvents[E]>): void {
            logger.request(traceId, severity, event, fields);
        },
    });
}
