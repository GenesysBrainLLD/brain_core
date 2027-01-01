// THE ID AN ANSWER NAMES ITS REQUEST BY, GB-Request-Id: `req_` and the first 24 digits of the trace id that the request's lines are written
// under (writer.ts). Whoever runs the installation goes from what a client reports to the line by those digits alone, and the id says nothing
// else of the request. Minted with the trace at the request's arrival, when a listener writes it on the answer to come, and read from no header
// of anyone's. And WHAT NODE'S SERVER ANSWERS BY ITSELF, before any listener has the request -- a head that does not parse, one past its bound,
// one not whole in its time --: the same answer, with the same id. Node writes it on the bare socket, so this does too.

import { STATUS_CODES, type ServerResponse } from 'node:http';
import { mintTraceId } from './writer.ts';

/** The header of every answer that names its request, set on it as the request arrives: what an answer of Node's own to that request reads it from. */
export const REQUEST_ID_HEADER = 'gb-request-id';

/** The id of the request whose lines are under `traceId`. */
export const requestIdOf = (traceId: string): string => `req_${traceId.slice(0, 24)}`;

/** A connection as Node hands it with an error of its parser's: what writes to it and ends it. */
export type UnreadConnection = { readonly writable: boolean; write(bytes: string): unknown; destroy(error?: Error): unknown };

/** The status Node gives a request it cannot read, by the error's code; 400 any other of its parser's. */
const UNREAD: Readonly<Record<string, number>> = { HPE_HEADER_OVERFLOW: 431, HPE_CHUNK_EXTENSIONS_OVERFLOW: 413, ERR_HTTP_REQUEST_TIMEOUT: 408 };

/**
 * Answers a `clientError` of Node's server as Node does where nobody listens for it, its request's id beside. Nothing for a handshake or a
 * connection that failed, which are no request, nor behind an answer on its way already, which a second would garble; the connection ends
 * either way. A request a listener has, whose body broke off or that one of no form followed, is answered under the id its answer names
 * already, and has its line by it; of any other, `unheard` is told the trace its line is to be written under, and the status.
 */
export function answerUnread(error: Error & { readonly code?: string }, socket: UnreadConnection, unheard: (traceId: string, status: number) => void): void {
    const code = error.code ?? '';
    const answering = (socket as { readonly _httpMessage?: ServerResponse | null })._httpMessage ?? null;
    const status = UNREAD[code] ?? (code.startsWith('HPE_') ? 400 : null);
    if (status !== null && socket.writable && answering?.headersSent !== true) {
        const heard = answering?.getHeader(REQUEST_ID_HEADER);
        const traceId = mintTraceId();
        socket.write(`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}\r\nGB-Request-Id: ${heard ?? requestIdOf(traceId)}\r\nConnection: close\r\n\r\n`);
        if (heard === undefined) unheard(traceId, status);
    }
    socket.destroy(error);
}
