// A loopback front the CLI's profile connects to in place of the harness, for the suites that act between the CLI and the core
// (tools/clients/keys.test.ts, keysStore.test.ts, printed.test.ts): every request forwarded as it came, its answer handed back as the
// core gave it -- but for the next request an armed predicate names, which the front sends twice and hands back the second answer of
// (the core's own answer to the same request asked again, as the CLI meets it when the first was lost on its way); or drops, never sent
// on and its socket destroyed, as a transport that fails; or holds for a step of the suite's, before it goes on or once the core
// answered and before the answer goes back -- the suite's barrier, an event, never a clock; or answers in the core's place with an
// answer of the suite's made from the core's, as a hostile peer between the CLI and the core would.

import type { TestContext } from 'node:test';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ClientsWorld } from './world.ts';

/** The headers of one hop, which a front does not forward. */
const HOP = new Set(['host', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer', 'expect']);

const bodyOf = (request: IncomingMessage): Promise<Buffer> => new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
});

/** What the front does with the request an armed predicate names. */
export type FrontStep = {
    /** Sent twice, the second answer handed back and the first dropped. */
    readonly replay?: boolean;
    /** Run when the request reached the front, before it goes on: what the suite looks at then, or waits for. */
    readonly before?: () => void | Promise<void>;
    /** Never sent on: the client's socket destroyed once `before` ran, as a transport that fails. */
    readonly drop?: boolean;
    /** Run once the core answered, before the answer goes back: its status and its body. */
    readonly after?: (status: number, body: Buffer) => void | Promise<void>;
    /**
     * The answer handed back in the core's place, made from the core's own (once `after` ran): its status, its body, its media type; none,
     * the core's as it came.
     */
    readonly rewrite?: (status: number, body: Buffer) => { readonly status: number; readonly body: string; readonly type?: string } | undefined;
};

export type Front = {
    readonly url: string;
    /** The next request `matched` names is given `step`; every other goes through as it came. */
    arm(matched: (method: string, path: string) => boolean, step: FrontStep): void;
    /** How many armed steps the front has met. */
    readonly met: () => number;
};

/** The front, on a port of 127.0.0.1, closed at the test's end. */
export async function loopbackFront(t: TestContext, target: string): Promise<Front> {
    let armed: { readonly matched: (method: string, path: string) => boolean; readonly step: FrontStep } | null = null;
    let met = 0;
    const server = createServer((request, response) => {
        void (async () => {
            const body = await bodyOf(request);
            const headers: Record<string, string> = {};
            for (const [name, value] of Object.entries(request.headers)) {
                if (value !== undefined && !HOP.has(name)) headers[name] = Array.isArray(value) ? value.join(', ') : value;
            }
            const step = armed !== null && armed.matched(request.method ?? '', request.url ?? '') ? armed.step : null;
            if (step !== null) {
                armed = null;
                met += 1;
                await step.before?.();
                if (step.drop === true) {
                    request.socket.destroy();
                    return;
                }
            }
            const send = () => fetch(`${target}${request.url ?? '/'}`, { method: request.method, headers, redirect: 'manual', ...(body.length === 0 ? {} : { body }) });
            let answer = await send();
            if (step?.replay === true) {
                await answer.arrayBuffer();
                answer = await send();
            }
            const bytes = Buffer.from(await answer.arrayBuffer());
            await step?.after?.(answer.status, bytes);
            const kept: Record<string, string> = {};
            answer.headers.forEach((value, name) => { if (!HOP.has(name)) kept[name] = value; });
            const given = step?.rewrite?.(answer.status, bytes);
            if (given !== undefined) {
                response.writeHead(given.status, { ...kept, 'content-type': given.type ?? kept['content-type'] ?? 'application/json' });
                response.end(given.body);
                return;
            }
            response.writeHead(answer.status, kept);
            response.end(bytes);
        })().catch((error: unknown) => {
            if (!response.headersSent) response.writeHead(502, { 'content-type': 'text/plain' });
            response.end(String(error));
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, arm: (matched, step) => { armed = { matched, step }; }, met: () => met };
}

/** The world's profile once more, named `name`, its bytes going through `connect`. */
export function profileThrough(world: ClientsWorld, name: string, connect: string): string[] {
    const args = world.profileArgs(name);
    args[args.indexOf('--connect') + 1] = connect;
    return args;
}
