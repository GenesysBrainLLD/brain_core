// A route nothing calls is red, on the internal planes, read off the tree's syntax: each call of the masker's channel (packages/masker-wire,
// MASKER_PATHS) served by the masker (services/masker/src/server/server.ts) and made by a method of the core's channel (services/core/src/
// masker/channel.ts) that a module the core's processes run calls; each route of the core's internal listener a path the masker's edge
// calls (EDGE_CORE_PATHS), from a module of the masker's own. The public plane is held by generation: each route of the core is an
// operation the declaration serves (tools/indexer/routes.ts) and each the SDKs' table holds (packages/sdk/src/generated.ts, refused stale by
// tools/clients/generated.test.ts), but the authorization server's, which an MCP host and a browser call from outside the repository.
// @lesson -- a path, a method or a route planted with no caller is red by its name; so are the reply's rendering's callers taken away.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';
import { OPERATIONS } from '../../packages/sdk/src/generated.ts';
import { SDK_EXCLUDED_TAGS } from '../clients/generate.ts';
import { REPO, bySuitesAlone, kindOf, sourceOf, tree } from './tree.ts';

const WIRE = 'packages/masker-wire/src/index.ts';
const EDGE_WIRE = 'packages/masker-wire/src/edge.ts';
const SERVER = 'services/masker/src/server/server.ts';
const CHANNEL = 'services/core/src/masker/channel.ts';
/** The core's two processes, the API's and the worker's: what they import, they run. */
const PROCESSES = ['services/core/src/process/apiMain.ts', 'services/core/src/process/workerMain.ts'];

type RouteRow = { readonly method: string; readonly path: string; readonly plane: string };
const ROWS = readFileSync(join(REPO, 'index/route.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as RouteRow);
const TREE = tree().files;

const product = (file: string, root: string) => file.startsWith(root) && kindOf(file) === 'module' && !bySuitesAlone(file);

/** The members of a frozen object a module declares, `export const NAME = Object.freeze({ key: '/path', ... })`, by key. */
function pathsOf(text: string, name: string): Map<string, string> {
    const out = new Map<string, string>();
    const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer !== undefined) {
            let object: ts.Expression | undefined = ts.isCallExpression(node.initializer) ? node.initializer.arguments[0] : node.initializer;
            while (object !== undefined && (ts.isAsExpression(object) || ts.isParenthesizedExpression(object) || ts.isSatisfiesExpression(object))) object = object.expression;
            for (const member of object !== undefined && ts.isObjectLiteralExpression(object) ? object.properties : []) {
                if (ts.isPropertyAssignment(member) && ts.isStringLiteral(member.initializer)) out.set(member.name.getText(), member.initializer.text);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceOf('paths.ts', text));
    return out;
}

/** Each `<object>.<key>` a node holds, by key. */
function keysUnder(node: ts.Node, object: string): string[] {
    const out: string[] = [];
    const visit = (n: ts.Node): void => {
        if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === object) out.push(n.name.text);
        ts.forEachChild(n, visit);
    };
    visit(node);
    return out;
}

/** The modules `roots` reach by the imports a run takes, a type's alone none, under `within`. */
function reached(files: ReadonlyMap<string, string>, roots: readonly string[], within: string): Set<string> {
    const seen = new Set<string>();
    const queue = [...roots];
    while (queue.length > 0) {
        const file = queue.pop()!;
        if (seen.has(file) || !files.has(file)) continue;
        seen.add(file);
        const visit = (node: ts.Node): void => {
            const from = (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly !== true) || (ts.isExportDeclaration(node) && !node.isTypeOnly) ? node.moduleSpecifier
                : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
            if (from !== undefined && ts.isStringLiteral(from) && from.text.startsWith('.')) {
                const path = posix.normalize(posix.join(posix.dirname(file), from.text));
                if (path.startsWith(within)) queue.push(path);
            }
            ts.forEachChild(node, visit);
        };
        visit(sourceOf(file, files.get(file)!));
    }
    return seen;
}

/** The names the core's modules give its channel: each declared of a type that names MaskerChannel, or a type of theirs that does. */
function channelNames(files: ReadonlyMap<string, string>, modules: readonly string[]): Set<string> {
    const types = new Set(['MaskerChannel']);
    const names = new Set<string>();
    const sources = modules.map((file) => sourceOf(file, files.get(file)!));
    const naming = (text: string) => [...types].some((type) => new RegExp(`\\b${type}\\b`).test(text));
    for (let grew = true; grew;) {
        grew = false;
        for (const source of sources) {
            const visit = (node: ts.Node): void => {
                if (ts.isTypeAliasDeclaration(node) && !types.has(node.name.text) && naming(node.type.getText(source))) { types.add(node.name.text); grew = true; }
                if ((ts.isParameter(node) || ts.isPropertySignature(node) || ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.type !== undefined
                    && ts.isIdentifier(node.name) && naming(node.type.getText(source))) names.add(node.name.text);
                ts.forEachChild(node, visit);
            };
            visit(source);
        }
    }
    return names;
}

/** The internal planes' faults of `files`: a path, a method or a route nothing calls, each by its name. */
function uncalled(files: ReadonlyMap<string, string>, rows: readonly RouteRow[] = ROWS): string[] {
    const faults: string[] = [];
    const maskerPaths = pathsOf(files.get(WIRE)!, 'MASKER_PATHS');
    // The masker's routes: each `[MASKER_PATHS.<key>, ...]` of its route table.
    const served = new Set<string>();
    const visit = (node: ts.Node): void => {
        if (ts.isArrayLiteralExpression(node) && node.elements[0] !== undefined) served.add(keysUnder(node.elements[0], 'MASKER_PATHS')[0] ?? '');
        ts.forEachChild(node, visit);
    };
    visit(sourceOf(SERVER, files.get(SERVER)!));
    // The channel's methods, each by the path it calls.
    const methods = new Map<string, string>();
    const channel = sourceOf(CHANNEL, files.get(CHANNEL)!);
    const members = (node: ts.Node): void => {
        if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) for (const key of keysUnder(node.initializer, 'MASKER_PATHS')) methods.set(node.name.text, key);
        ts.forEachChild(node, members);
    };
    members(channel);
    const called = new Set(methods.values());
    for (const [key, path] of maskerPaths) {
        if (!served.has(key)) faults.push(`masker path ${key} (${path}): no route of the masker serves it`);
        if (!called.has(key)) faults.push(`masker path ${key} (${path}): served, and no method of the core's channel calls it`);
    }
    // Each method called by a module the core's processes run, on a name its modules give the channel.
    const run = [...reached(files, PROCESSES, 'services/core/src/')].filter((file) => product(file, 'services/core/src/') && file !== CHANNEL);
    const names = channelNames(files, run);
    const calls = new Set<string>();
    for (const file of run) {
        const source = sourceOf(file, files.get(file)!);
        const visit = (node: ts.Node): void => {
            if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && methods.has(node.expression.name.text)) {
                const on = node.expression.expression;
                if ((ts.isIdentifier(on) && names.has(on.text)) || (ts.isPropertyAccessExpression(on) && names.has(on.name.text))) calls.add(node.expression.name.text);
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    for (const [method, key] of methods) if (!calls.has(method)) faults.push(`channel ${method} (${maskerPaths.get(key)}): no module the core's processes run calls it`);
    // The core's internal routes and the edge's calls of them: each route a path the edge names, each path called by a module of the masker.
    const edgePaths = pathsOf(files.get(EDGE_WIRE)!, 'EDGE_CORE_PATHS');
    const internal = new Set(rows.filter((row) => row.plane === 'internal').map((row) => row.path));
    const byMasker = new Set([...files].filter(([file]) => product(file, 'services/masker/src/')).flatMap(([file, text]) => (text.includes('EDGE_CORE_PATHS')
        ? keysUnder(sourceOf(file, text), 'EDGE_CORE_PATHS') : [])));
    for (const path of internal) if (![...edgePaths.values()].includes(path)) faults.push(`internal route ${path}: no path of the edge's names it`);
    for (const [key, path] of edgePaths) {
        if (!internal.has(path)) faults.push(`edge path ${key} (${path}): no internal route of the core serves it`);
        if (!byMasker.has(key)) faults.push(`edge path ${key} (${path}): no module of the masker calls it`);
    }
    return faults.sort();
}

const plantedTree = (texts: Readonly<Record<string, string>>) => new Map([...TREE, ...Object.entries(texts)]);

test('every call of the masker\'s channel is served by the masker and made by a method of the core\'s channel that the core\'s processes call; every internal route of the core, by the edge', () => {
    assert.deepEqual(uncalled(TREE), []);
    // Not vacuous: the reply's rendering, the reply signer's first path, and the edge's search, each found with its callers.
    const paths = pathsOf(TREE.get(WIRE)!, 'MASKER_PATHS');
    assert.ok(paths.size >= 28 && paths.get('replyRender') === '/internal/v1/reply/render');
    assert.ok(ROWS.some((row) => row.plane === 'internal' && row.path === pathsOf(TREE.get(EDGE_WIRE)!, 'EDGE_CORE_PATHS').get('search')));
});

test('@lesson a path of the masker\'s channel planted, served and called by no method, is red by its name; one called and not served too', () => {
    const wire = TREE.get(WIRE)!.replace("    identityRuntime: '/internal/v1/identity/runtime',\n", "    identityRuntime: '/internal/v1/identity/runtime',\n    strayCall: '/internal/v1/stray/call',\n");
    assert.notEqual(wire, TREE.get(WIRE));
    const anchor = '        [MASKER_PATHS.identityList, ';
    assert.ok(TREE.get(SERVER)!.includes(anchor));
    const server = TREE.get(SERVER)!.replace(anchor, `        [MASKER_PATHS.strayCall, { call: 'identity_list', run: () => ({ answer: {} }) }],\n${anchor}`);
    assert.deepEqual(uncalled(plantedTree({ [WIRE]: wire, [SERVER]: server })), ['masker path strayCall (/internal/v1/stray/call): served, and no method of the core\'s channel calls it']);
    const channel = TREE.get(CHANNEL)!.replace('        places: () => declared,', '        strayCall: (request, signal) => call(MASKER_PATHS.strayCall, request, isReplyRenderAnswer, signal, undefined, undefined),\n        places: () => declared,');
    assert.deepEqual(uncalled(plantedTree({ [WIRE]: wire, [CHANNEL]: channel })), [
        'channel strayCall (/internal/v1/stray/call): no module the core\'s processes run calls it', 'masker path strayCall (/internal/v1/stray/call): no route of the masker serves it',
    ]);
});

test('@lesson the reply\'s rendering with no caller of the core\'s is red, the reply signer\'s path: its routes\' calls gone, a suite\'s or a module no process runs left alone', () => {
    const away = Object.fromEntries(['services/core/src/http/searchRoute.ts', 'services/core/src/http/toolRoute.ts', 'services/core/src/http/turnRoute.ts'].map((file) => {
        assert.ok(TREE.get(file)!.includes('masker.replyRender('), file);
        return [file, TREE.get(file)!.replaceAll('masker.replyRender(', 'masker.strayRender(')];
    }));
    const red = ['channel replyRender (/internal/v1/reply/render): no module the core\'s processes run calls it'];
    assert.deepEqual(uncalled(plantedTree(away)), red);
    const call = "import type { MaskerChannel } from '../masker/channel.ts';\nexport const render = (masker: MaskerChannel) => masker.replyRender({} as never, AbortSignal.timeout(1));\n";
    assert.deepEqual(uncalled(plantedTree({ ...away, 'services/core/src/http/strayRender.test.ts': call, 'services/core/src/http/testing/strayRender.ts': call,
        'services/core/src/http/strayRender.ts': call })), red, 'a suite\'s, a testing/ module\'s, a module no process imports');
    assert.deepEqual(uncalled(plantedTree({ ...away, 'services/core/src/http/strayRender.ts': call,
        'services/core/src/process/apiMain.ts': `${TREE.get('services/core/src/process/apiMain.ts')}import './../http/strayRender.ts';\n` })), [], 'the control: imported by a process');
    assert.deepEqual(uncalled(plantedTree({ ...away, 'services/core/src/http/strayRender.ts': call,
        'services/core/src/process/apiMain.ts': `${TREE.get('services/core/src/process/apiMain.ts')}import type {} from './../http/strayRender.ts';\n` })), red, 'a type\'s import runs nothing');
    // A method of another name off the channel's name is none; the channel's own name off another object is none.
    assert.deepEqual(uncalled(plantedTree({ ...away, 'services/core/src/http/strayRender.ts': 'export const render = (other: { replyRender(): void }) => other.replyRender();\n',
        'services/core/src/process/apiMain.ts': `${TREE.get('services/core/src/process/apiMain.ts')}import './../http/strayRender.ts';\n` })), red);
});

test('@lesson an internal route of the core no path of the edge names is red, and so is a path of the edge no module of the masker calls or no route serves', () => {
    assert.deepEqual(uncalled(TREE, [...ROWS, { method: 'POST', path: '/v1/edge/stray', plane: 'internal' }]), ['internal route /v1/edge/stray: no path of the edge\'s names it']);
    const edge = TREE.get(EDGE_WIRE)!.replace("    identityList: '/v1/edge/identity-list',\n", "    identityList: '/v1/edge/identity-list',\n    stray: '/v1/edge/stray',\n");
    assert.notEqual(edge, TREE.get(EDGE_WIRE));
    assert.deepEqual(uncalled(plantedTree({ [EDGE_WIRE]: edge }), [...ROWS, { method: 'POST', path: '/v1/edge/stray', plane: 'internal' }]),
        ['edge path stray (/v1/edge/stray): no module of the masker calls it']);
    assert.deepEqual(uncalled(plantedTree({ [EDGE_WIRE]: edge, 'services/masker/src/edge/stray.test.ts': 'export const p = EDGE_CORE_PATHS.stray;\n' })), [
        'edge path stray (/v1/edge/stray): no internal route of the core serves it', 'edge path stray (/v1/edge/stray): no module of the masker calls it']);
});

test('the public plane is held by generation: each route of the core\'s is an operation the SDKs\' table holds, but the authorization server\'s, which the SDKs leave out', () => {
    const served = JSON.parse(readFileSync(join(REPO, 'packages/surface/emitted/openapi-served.json'), 'utf8')) as { paths: Record<string, Record<string, { tags?: string[] }>> };
    const left = new Set(Object.entries(served.paths).flatMap(([path, methods]) => Object.entries(methods)
        .filter(([, operation]) => (operation.tags ?? []).some((tag) => SDK_EXCLUDED_TAGS.includes(tag))).map(([method]) => `${method.toUpperCase()} ${path}`)));
    const held = new Set(Object.values(OPERATIONS).map((operation) => `${operation.method} ${operation.path}`));
    const core = ROWS.filter((row) => row.plane === 'core').map((row) => `${row.method} ${row.path}`);
    assert.deepEqual(core.filter((route) => !held.has(route) && !left.has(route)), []);
    assert.ok(left.size > 0 && [...left].every((route) => core.includes(route) && !held.has(route)), 'the authorization server\'s, served and the SDKs\' none');
});
