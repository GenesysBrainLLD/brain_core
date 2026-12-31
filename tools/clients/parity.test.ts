// The views of the clients held to the declaration: the CLI's commands
// are the view's commands over the operations the core serves -- each resolved to its operation, its session's use the operation's, its
// outputs the view's, an encrypted answer's reply among them -- and its own commands the view's closed set; the SDK has a method for
// every operation the core serves for the SDKs -- every one but the authorization server's, which their declared rule leaves out
// (tools/clients/generate.ts, SDK_EXCLUDED_TAGS) -- and for nothing else; the local MCP server lists the view's tools as the view
// declares them, field by field. Read against the emissions themselves (packages/surface/emitted/), not the generated table alone, so
// that a table and a client that drifted together are red too. The client's package and the SDK export each function of
// docs/architecture/formats/client.md's table of each function in both clients, whose Python side packages/anchor/python/client_vectors_test.py holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as client from '../../packages/client/src/index.ts';
import { functionsTable } from '../../packages/client/src/testing/functionsTable.ts';
import { OPENED_TOOL_NAMES } from '../../packages/masker-wire/src/tools.ts';
import * as sdk from '../../packages/sdk/src/index.ts';
import { GenesysBrain, LOCAL_COMMANDS, MCP_PROTOCOL_VERSION, MCP_TOOLS, OPERATIONS } from '../../packages/sdk/src/index.ts';
import { commandOf, PATTERNS } from '../../apps/cli/src/context.ts';
import { ownFlags } from '../../apps/cli/src/main.ts';
import { toolDefinition } from '../../apps/cli/src/mcp/server.ts';
import { systemKeychain } from '../../apps/cli/src/store.ts';
import { MCP_REVISIONS } from '../../packages/surface/src/mcp.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { forTheSdks } from './generate.ts';
import { REPO } from './testing/world.ts';

const emitted = (name: string) => JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', name), 'utf8')) as Record<string, any>;
const served = emitted('openapi-served.json');
const servedOperations = Object.values(served.paths as Record<string, Record<string, { operationId: string; tags?: string[] }>>).flatMap((item) => Object.values(item));
/** The operations the core serves that the SDKs call: all but those of the declared rule's tags. */
const servedIds = new Set(servedOperations.filter(forTheSdks).map((o) => o.operationId));
/** The operations the core serves that the declared rule leaves out of the SDKs: the authorization server's. */
const excludedIds = servedOperations.filter((o) => !forTheSdks(o)).map((o) => o.operationId);

test('the CLI\'s commands are the view\'s over the operations the core serves: each resolved to its operation, its session\'s use and outputs the declaration\'s', () => {
    const view = emitted('cli.json');
    const built = (view.commands as Array<Record<string, any>>).filter((c) => servedIds.has(c.operationId));
    assert.equal(built.length, 68 + OPENED_TOOL_NAMES.length, 'the control: the view\'s commands over built operations, the catalog\'s three and one an opened tool among them');
    assert.deepEqual(PATTERNS.map((p) => p.view.command).sort(), built.map((c) => c.command).sort(), 'the CLI\'s commands, no more and no fewer');
    for (const command of built) {
        const words = (command.command as string).split(' ').slice(1);
        const resolved = commandOf(words.filter((w) => !w.startsWith('<') && !w.startsWith('--')), words.filter((w) => w.startsWith('--')));
        assert.ok(resolved !== null, command.command);
        assert.equal(resolved.view.operationId, command.operationId, `${command.command} resolves to its operation`);
        assert.equal(resolved.view.session, command.session ?? null, `${command.command}: the session's use is the view's`);
        assert.equal(OPERATIONS[command.operationId as keyof typeof OPERATIONS].sessionUse, command.session ?? null, `${command.command}: the view's use is the operation's`);
        const declared = (command.outputs as Array<Record<string, unknown>>).map(({ status, kind, omit, store, stdout, reply }) => ({
            status, kind, ...(omit === undefined ? {} : { omit }), ...(store === undefined ? {} : { store }), ...(stdout === undefined ? {} : { stdout }), ...(reply === undefined ? {} : { reply }),
        }));
        assert.deepEqual(resolved.view.outputs, declared, `${command.command}: its outputs are the view's`);
        for (const flag of Object.keys(ownFlags(resolved))) assert.ok(!flag.startsWith('-'), `${command.command}: --${flag}`);
    }
    assert.deepEqual(LOCAL_COMMANDS.map((c) => c.command).sort(), (view.localCommands as Array<{ command: string }>).map((c) => c.command).sort(), 'the CLI\'s own commands, the view\'s closed set');
    const admin = LOCAL_COMMANDS.find((c) => c.command === 'gb --admin');
    assert.deepEqual({ calls: admin?.calls, use: admin?.use, stores: admin?.stores }, { calls: 'createSession', use: 'admin', stores: ['keychain', 'memory'] });
});

// @lesson -- red with a keychain that the declaration names on a system where the CLI has none, or none named where it has one
// (packages/surface/src/declaration.ts, the CLI's stores; apps/cli/src/store.ts, systemKeychain).
test('@lesson the keychains the declaration names are those of the CLI, each on its own system', () => {
    const { keychain } = emitted('cli.json').stores as { readonly keychain: string };
    for (const [platform, named] of Object.entries({ darwin: /\bmacOS\b/, linux: /\bLinux\b/, win32: /\bWindows\b/, freebsd: /\bFreeBSD\b/ })) {
        assert.equal(named.test(keychain), systemKeychain(platform, null) !== null, `${platform}: ${keychain}`);
    }
});

// @lesson -- red with a page of the guide that has a person name a project or a Space and does not say how short its name may be: the first a
// person gives is refused, `400 invalid_request`.
test('@lesson the guide says where a project and a Space are named how many characters a name takes, as the declaration bounds them', () => {
    const bounds = (component: string) => { const { minLength, maxLength } = served.components.schemas[component].properties.name; return [minLength, maxLength]; };
    assert.deepEqual([bounds('ProjectCreate'), bounds('SpaceCreate')], [[3, 200], [3, 200]]);
    const page = (name: string) => readFileSync(join(REPO, 'docs', 'guide', name), 'utf8').replace(/\s+/g, ' ');
    assert.match(page('start-here.md'), /A project's name and a Space's have three characters at the least/);
    assert.match(page('spaces-and-keys.md'), /A project's name and a Space's name have three characters at the least and 200 at the most/);
});

// @lesson -- red with a method of the SDK's for an operation the core does not serve for the SDKs (packages/sdk/src/client.ts, the methods
// its constructor defines; tools/clients/generate.ts): its whole surface held to the served operations, a planned one's or another's none.
test('@lesson the SDK has a method for every operation the core serves for the SDKs, and for no other: its own methods those alone, none of its prototype\'s an operation the core declares -- planned, the authorization server\'s or any', () => {
    const client = new GenesysBrain({ endpoint: ORIGIN }) as unknown as Record<string, unknown>;
    assert.deepEqual(Object.keys(OPERATIONS).sort(), [...servedIds].sort());
    for (const id of servedIds) assert.equal(typeof client[id], 'function', `the SDK calls ${id}`);
    const own = Object.getOwnPropertyNames(client).filter((name) => typeof client[name] === 'function').sort();
    assert.deepEqual(own, [...servedIds].sort(), 'its own methods, the operations the core serves for the SDKs, no more');
    const declared = new Set([...servedOperations.map((o) => o.operationId),
        ...Object.values(emitted('openapi-core.json').paths as Record<string, Record<string, { operationId: string }>>).flatMap((item) => Object.values(item).map((o) => o.operationId))]);
    const inherited = new Set<string>();
    for (let proto = Object.getPrototypeOf(client) as object | null; proto !== null && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        for (const name of Object.getOwnPropertyNames(proto)) inherited.add(name);
    }
    assert.ok(inherited.has('call') && inherited.size > 1, 'the control: its prototype\'s own methods read');
    assert.deepEqual([...inherited].filter((name) => declared.has(name)), [], 'no method of its prototype an operation the core declares');
    assert.ok(excludedIds.length > 0, 'the control: the core serves operations the SDKs do not call');
    for (const id of excludedIds) assert.equal(client[id], undefined, `the SDK does not call ${id}, the authorization server's`);
});

test('the local MCP server lists the view\'s tools over the operations the core serves, field by field, and speaks the view\'s revisions, the clients\' the newest', () => {
    const view = emitted('mcp.json');
    assert.deepEqual([view.protocolVersion, MCP_PROTOCOL_VERSION], [MCP_REVISIONS, MCP_REVISIONS[0]]);
    const local = (view.tools as Array<Record<string, any>>).filter((tool) => tool.server === 'local' && (tool.operations as Array<{ operationId: string }>).every((o) => servedIds.has(o.operationId)));
    assert.deepEqual(local.map((tool) => tool.name).sort(), ['genesysbrain_changes', 'genesysbrain_get_job', 'genesysbrain_ingest', 'genesysbrain_search', 'genesysbrain_spaces', 'genesysbrain_types',
        ...OPENED_TOOL_NAMES.map((name) => `genesysbrain_${name}`)].sort());
    assert.deepEqual(MCP_TOOLS.map(toolDefinition), local.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema, annotations: tool.annotations })));
});

// @lesson -- red with the paged predicate read off an encrypted answer's envelope (packages/sdk/src/client.ts, answersPage), or `--all`
// granted by a list of the CLI's own (apps/cli/src/main.ts, ownFlags): a list the core answers encrypted held no page, or a command over a
// page without `--all`, or one over no page given it.
test('@lesson an operation answers a page exactly where the emitted schema its success is read against -- an encrypted reply\'s plaintext, another\'s body -- has data and nextCursor, and a command takes --all exactly then', () => {
    type Schema = { readonly $ref?: string; readonly properties?: Record<string, unknown> } | undefined;
    const resolved = (schema: Schema): Schema => (schema?.$ref === undefined ? schema : resolved(served.components.schemas[schema.$ref.split('/').at(-1) as string] as Schema));
    const readOf = (operation: Record<string, any>): Schema => {
        const success = operation.responses?.['200'] as Record<string, any> | undefined;
        return resolved(success?.['x-gb-reply']?.plaintext ?? success?.content?.['application/json']?.schema);
    };
    const pages = servedOperations.filter(forTheSdks).filter((o) => {
        const properties = readOf(o)?.properties;
        return properties !== undefined && 'data' in properties && 'nextCursor' in properties;
    }).map((o) => o.operationId).sort();
    assert.ok(pages.includes('listIdentities') && pages.includes('listApps'), 'the control: a list the core answers encrypted among them, and one in clear');
    for (const pattern of PATTERNS) {
        assert.equal(Object.hasOwn(ownFlags(pattern), 'all'), pages.includes(pattern.view.operationId), `${pattern.view.command}: --all exactly where its operation answers a page`);
    }
    assert.deepEqual(Object.values(OPERATIONS).filter((o) => sdk.answersPage(o)).map((o) => o.operationId).sort(), pages, 'the SDK\'s predicate, the emitted read schema\'s');
});

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

// @lesson -- red with shownText off the client's entry, a function of it on the SDK's not in bold, a group of the vectors no row names,
// or a row's path the file does not hold (packages/client/src/index.ts, packages/sdk/src/index.ts; docs/architecture/formats/client.md, its table
// of each function in both clients): a function one client lacks, or vectors no row stands behind, passed.
test('@lesson each function of the client format\'s table, in both clients: each TypeScript name a function of the client\'s entry, in bold of the SDK\'s too, as its Python twin; each path of the vectors a group the file holds, each group of the file a row\'s', () => {
    const rows = functionsTable();
    assert.ok(rows.length >= 20, 'the control: the table read');
    const entries = { client: client as Record<string, unknown>, sdk: sdk as Record<string, unknown> };
    const vectors = JSON.parse(readFileSync(join(REPO, 'packages', 'client', 'vectors.json'), 'utf8')) as Record<string, unknown>;
    for (const { what, typescript, python, vectors: paths } of rows) {
        assert.ok(typescript.length > 0 && typescript.length === python.length, `${what}: a name on each side, as many`);
        typescript.forEach(([name, bold], at) => {
            const [twin, twinBold] = python[at] as readonly [string, boolean];
            assert.equal(bold, twinBold, `${what}: ${name} and ${twin} in bold alike`);
            for (const entry of bold ? (['client', 'sdk'] as const) : (['client'] as const)) assert.equal(typeof entries[entry][name], 'function', `${what}: ${name}, a function of the ${entry}'s entry`);
        });
        for (const path of paths) {
            const held = path.split('.').reduce<unknown>((at, member) => (isObject(at) ? at[member] : undefined), vectors);
            assert.ok((Array.isArray(held) || isObject(held)) && Object.keys(held).length > 0, `${what}: ${path}, a group of the file, not empty`);
        }
    }
    const bold = new Set(rows.flatMap((row) => row.typescript.filter(([, inBold]) => inBold).map(([name]) => name)));
    const shared = Object.keys(entries.sdk).filter((name) => typeof entries.sdk[name] === 'function' && entries.client[name] === entries.sdk[name]);
    assert.deepEqual(shared.filter((name) => !bold.has(name)), [], 'a function the SDK\'s entry shares with the client\'s, in bold');
    const named = rows.flatMap((row) => row.vectors);
    const groups = Object.entries(vectors).filter(([name]) => name !== 'keys' && name !== 'warning').flatMap(([name, value]) => {
        const inner = isObject(value) ? Object.keys(value).filter((member) => typeof value[member] === 'object' && value[member] !== null).map((member) => `${name}.${member}`) : [];
        return inner.length > 0 ? inner : [name];
    });
    for (const group of groups) assert.ok(named.some((path) => group === path || group.startsWith(`${path}.`)), `${group}: a row names it`);
});
