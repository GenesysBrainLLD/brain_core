// The central logger's writer, as the core's processes and the masker's take it, the id an answer names its request by, which leads to its
// lines, and what each of those processes owns of its end: one copy.

export { createLineWriter, mintTraceId, type LineSink, type LineWriter, type LineWriterOptions, type Refusals } from './writer.ts';
export { REQUEST_ID_HEADER, answerUnread, requestIdOf, type UnreadConnection } from './requestId.ts';
export { OWNED_FAILURES, STOP_SIGNALS, ownTheEnd, type OwnedEnd, type OwnedFailure, type StopSignal } from './process.ts';
