// What both MCP servers read of a message the same way (mcp.ts): the id an answer says back, its text held to what the engine itself says each
// number stands as, on messages written at random as no serializer would; and what a request of today's carries in its _meta.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MCP_REVISION, idWritten, readMessage, revisionCarried } from './mcp.ts';

/** mulberry32, a small seeded generator of full period: the messages the same at each run. */
function mulberry32(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
    };
}

/** What a member at `path` stands as by the engine, whose reviver is handed each number's own text: the oracle, a call at every value. */
function engineSays(text: string, path: readonly string[]): string | undefined {
    const written = new WeakMap<object, Map<string, string>>();
    const message: unknown = JSON.parse(text, function keep(this: object, name: string, value: unknown, context?: { readonly source?: string }) {
        if (typeof value === 'number') written.set(this, (written.get(this) ?? new Map<string, string>()).set(name, context!.source!));
        return value;
    });
    let holder: unknown = message;
    for (const name of path.slice(0, -1)) holder = holder !== null && typeof holder === 'object' && !Array.isArray(holder) ? (holder as Record<string, unknown>)[name] : undefined;
    if (holder === null || typeof holder !== 'object' || Array.isArray(holder)) return undefined;
    const id = (holder as Record<string, unknown>)[path.at(-1)!];
    return typeof id === 'string' ? JSON.stringify(id) : typeof id === 'number' && Number.isFinite(id) ? written.get(holder)!.get(path.at(-1)!) : undefined;
}

// @lesson -- red with an id read off a double (mcp.ts, idWritten), which both servers would answer another request's; or with a walk of the text that
// loses its place (memberText): at a string that holds a bracket, a quote or a member's name, at a name written with an escape or twice, at an id
// inside another value.
test('@lesson a message\'s id, its own or the one a cancellation names, is the text its host wrote, as the engine says each number stands: in messages of numbers spelt every way, names escaped and written twice, white space anywhere, strings of brackets and quotes, ids at every depth; no finite number, no id', () => {
    const random = mulberry32(20261224);
    const one = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)]!;
    const gap = () => one(['', '', '', ' ', '\n', '\t ', '\r\n']);
    const NAMES = ['"id"', '"\\u0069d"', '"i\\u0064"', '"requestId"', '"request\\u0049d"', '"params"', '"\\u0070arams"', '"method"', '"i"', '""', '"id "', '"\\"id\\""', '"\\\\id"'];
    const SCALARS = ['0', '-0', '7', '-9007199254740993', '1234567890123456789', '1.0', '1E2', '1e-400', '1e400', '-0.5e+1', '""', '"id"', '"\\""', '"\\\\"', '"},{\\"id\\":1"', '":[,"', '"\\u0022"', 'null', 'true'];
    const value = (depth: number): string => {
        const kind = depth > 3 ? 0 : random();
        if (kind < 0.55) return one(SCALARS);
        const parts = Array.from({ length: Math.floor(random() * 4) }, () => (kind < 0.85 ? `${gap()}${one(NAMES)}${gap()}:${gap()}${value(depth + 1)}${gap()}` : `${gap()}${value(depth + 1)}${gap()}`));
        return kind < 0.85 ? `{${parts.join(',') || gap()}}` : `[${parts.join(',') || gap()}]`;
    };
    const seen = new Set<string>();
    const read = { text: 0, number: 0, none: 0 };
    for (let n = 0; n < 20_000; n += 1) {
        const members = Array.from({ length: 1 + Math.floor(random() * 5) }, () => `${gap()}${one(NAMES)}${gap()}:${gap()}${value(1)}${gap()}`);
        const text = `${gap()}{${members.join(',')}}${gap()}`;
        seen.add(text);
        for (const path of [['id'], ['params', 'requestId'], ['params', 'id']]) {
            const id = idWritten(readMessage(text), ...path);
            const says = engineSays(text, path);
            assert.equal(id === undefined ? undefined : JSON.stringify(id), says, `${path.join('.')} of ${text}`);
            read[says === undefined ? 'none' : says.startsWith('"') ? 'text' : 'number'] += 1;
        }
    }
    assert.ok(seen.size > 19_000 && read.number > 2_500 && read.text > 2_000 && read.none > 5_000, `the control, messages apart and ids of each kind: ${JSON.stringify([seen.size, read])}`);
    // As a host writes one: what a double does not keep, and what it does.
    for (const id of ['9007199254740993', '1234567890123456789', '-9007199254740993', '1e-400', '-0', '1.0', '1E2', '0', '-7', '0.5', '""', '"TEST-id"']) {
        assert.equal(JSON.stringify({ id: idWritten(readMessage(`{"jsonrpc":"2.0","id":${id},"method":"ping"}`), 'id') }), `{"id":${id}}`, id);
    }
    for (const id of ['1e400', '-1e400', 'null', 'true', '{}', '[1]']) assert.equal(idWritten(readMessage(`{"id":${id}}`), 'id'), undefined, id);
    for (const text of ['[{"id":1}]', '7', 'null', '"id"']) assert.equal(idWritten(readMessage(text), 'id'), undefined, text);
});

// @lesson -- red with a condition of revisionCarried taken out (mcp.ts): a request of today's that says nothing of its client taken for whole, or one
// whose revision is no text.
test('@lesson a request of today\'s carries its revision and its client\'s capabilities, both: the revision it names, or none where one is not there, is null or is of another type, whatever holds its _meta', () => {
    const meta = (revision: unknown, capabilities: unknown) => ({ _meta: { 'io.modelcontextprotocol/protocolVersion': revision, 'io.modelcontextprotocol/clientCapabilities': capabilities } });
    assert.deepEqual([revisionCarried(meta(MCP_REVISION, {})), revisionCarried(meta('2027-01-01', { roots: {} })), revisionCarried(meta('', {}))], [MCP_REVISION, '2027-01-01', '']);
    for (const params of [
        meta(undefined, {}), meta(20260728, {}), meta([MCP_REVISION], {}), meta(null, {}), meta(MCP_REVISION, undefined), meta(MCP_REVISION, null), meta(MCP_REVISION, 'TEST'), meta(MCP_REVISION, true),
        {}, { _meta: null }, { _meta: MCP_REVISION }, { _meta: [] }, null, undefined, 'TEST', [meta(MCP_REVISION, {})],
    ]) assert.equal(revisionCarried(params), null, JSON.stringify(params));
});
