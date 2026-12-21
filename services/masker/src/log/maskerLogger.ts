// The masker's logger: the writer (packages/line-writer) over the masker's events, what its process composes and hands its server
// (services/masker/src/server/compose.ts). A suite hands it a sink of its own and reads the lines for the clear text's absence.

import { createLineWriter, type LineSink, type LineWriter } from '../../../../packages/line-writer/src/index.ts';
import { MASKER_EVENTS, type MaskerEvents } from './events.ts';

export type MaskerLogger = LineWriter<MaskerEvents>;

export function createMaskerLogger(options: { readonly sink?: LineSink; readonly now?: () => number } = {}): MaskerLogger {
    return createLineWriter({ events: MASKER_EVENTS, ...options });
}
