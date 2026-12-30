// The gate's rules on what the declaration emits beside itself: a plane's document against the plane's operations
// (rule i), the CLI's view (rules j and k: its commands the operations', a secret's output a projection that prints no
// secret) and MCP's (rule k: its tools the operations', each one operation of its server, no secret in an output).

import {
    checkSchema, deref, has, isObject, jeq, own, pointerGet, pyRepr, pyStr, pyTruthy, resolverOf, saysSomething, sortedByStr, sortedJson, type Json, type JsonObject, type Report,
} from './jsonSchema.ts';
import { ADMIN_LOCAL, LOCAL_COMMANDS, PLANE_SCHEMES, SAFE_OPS } from './roles.ts';
import { deepSecretNames, isEncryptedReply, payloadSchemas, propertyNames, replyOf, schemaNodes, secretWalk, secretsOf, topProperties, Source } from './rules.ts';

const DECLARATION = 'declaration';
const sorted = (values: Iterable<string>): string[] => [...values].sort();
const serverUrls = (servers: Json | undefined): Json[] => (Array.isArray(servers) ? servers.filter(isObject).map((s) => s.url) : []);

function operations(decl: JsonObject): JsonObject[] {
    return (Array.isArray(decl.operations) ? decl.operations : []).filter(isObject);
}

/** An operation of the declaration where a message names it, in Python's spelling: METHOD path, an absent member None. */
const routeOf = (o: JsonObject): string => `${pyStr(o.method).toUpperCase()} ${pyStr(o.path)}`;

/** An operationId as a key: absent and null are one, None, and 5 is not '5'. */
const idKey = (oid: Json | undefined): string => JSON.stringify(oid ?? null);

/** i, a: a document of one plane, against the declaration's operations of that plane. */
export function checkDocument(src: Source, decl: JsonObject, plane: string, expected: readonly JsonObject[], problem: Report): void {
    const spec = ((decl.planes as JsonObject)[plane] ?? {}) as JsonObject;
    const want = [(spec.server as JsonObject | undefined)?.url];
    if (src.root['x-gb-plane'] !== plane) problem(src.name, '', `x-gb-plane ${pyRepr(src.root['x-gb-plane'])} in the ${plane} document`);
    if (!jeq(serverUrls(src.root.servers), want as Json[])) problem(src.name, '', `servers ${pyRepr(serverUrls(src.root.servers))} are not the plane's ${pyRepr(want as Json[])}`);
    if (src.root['x-gb-public'] !== spec.public) problem(src.name, '', `x-gb-public ${pyRepr(src.root['x-gb-public'])}, not ${pyRepr(spec.public)}`);
    for (const name of Object.keys(isObject(src.components.securitySchemes) ? src.components.securitySchemes : {})) {
        if (!own(PLANE_SCHEMES, plane)?.has(name)) problem(src.name, '', `declares security scheme ${name}, not of plane ${plane}`);
    }
    const have = new Set<string>();
    for (const [method, path, o] of src.ops) {
        const op = isObject(o) ? o : {};
        const w = `${method.toUpperCase()} ${path}`;
        if (op['x-gb-plane'] !== plane) problem(src.name, w, `x-gb-plane ${pyStr(op['x-gb-plane'])} in the ${plane} document`);
        if (spec.public === true && (op['x-gb-plane'] === 'internal' || op['x-gb-stability'] === 'internal')) problem(src.name, w, 'internal operation in a public document');
        if (!jeq(serverUrls(op.servers), want as Json[])) problem(src.name, w, `operation servers ${pyRepr(serverUrls(op.servers))} are not its plane's ${pyRepr(want as Json[])}`);
        have.add(`${method}\0${path}\0${pyStr(op.operationId)}`);
    }
    const declared = new Set(expected.filter((o) => o['x-gb-plane'] === plane).map((o) => `${pyStr(o.method)}\0${pyStr(o.path)}\0${pyStr(o.operationId)}`));
    for (const key of sorted([...declared].filter((k) => !have.has(k)))) {
        const [m, p, oid] = key.split('\0');
        problem(src.name, '', `lacks ${m.toUpperCase()} ${p} (${oid}), declared on plane ${plane}`);
    }
    for (const key of sorted([...have].filter((k) => !declared.has(k)))) {
        const [m, p, oid] = key.split('\0');
        problem(src.name, '', `holds ${m.toUpperCase()} ${p} (${oid}), not declared on plane ${plane}`);
    }
}

/** j, k: the CLI's view against the declaration. */
export function checkCli(cli: JsonObject, decl: JsonObject, docs: Readonly<Record<string, Json>>, problem: Report): void {
    const name = 'cli.json';
    const ops = new Map(operations(decl).map((o) => [idKey(o.operationId), o]));
    const expected = new Map<string, Json>();
    for (const o of operations(decl)) {
        if (typeof o['x-gb-cli'] === 'string') {
            const command = o['x-gb-cli'];
            if (expected.has(command) && !jeq(expected.get(command), o.operationId ?? null)) problem(DECLARATION, routeOf(o), `CLI command ${command} names two operations`);
            expected.set(command, o.operationId ?? null);
        }
    }
    const cliDecl = isObject(decl.cli) ? decl.cli : {};
    const localCommands = (Array.isArray(cliDecl.localCommands) ? cliDecl.localCommands : []).filter(isObject);
    // the local commands' names as a Python set of them, an absent one None
    const localNames: Json[] = [];
    for (const c of localCommands) if (!localNames.some((x) => jeq(x, c.command ?? null))) localNames.push(c.command ?? null);
    const local = new Set(localNames.filter((x): x is string => typeof x === 'string'));
    for (const c of sorted([...local].filter((x) => expected.has(x)))) problem(DECLARATION, 'cli.localCommands', `local command ${c} is also an operation's command`);
    if (localNames.length !== LOCAL_COMMANDS.size || !localNames.every((c) => typeof c === 'string' && LOCAL_COMMANDS.has(c))) {
        problem(DECLARATION, 'cli.localCommands', `local commands ${pyRepr(sortedByStr(localNames))}, not the closed set ${pyRepr(sorted(LOCAL_COMMANDS))}`);
    }
    for (const c of localCommands) {
        // What a local command's help says, as an operation's: the line it reads, and what its user does once it ran.
        for (const k of ['usage', 'nextStep'] as const) if (!saysSomething(c[k])) problem(DECLARATION, 'cli.localCommands', `local command ${pyStr(c.command)} says no ${k}`);
        if (c.command === ADMIN_LOCAL.command) {
            for (const k of ['calls', 'use', 'store'] as const) {
                if (!jeq(c[k], ADMIN_LOCAL[k] as unknown as Json)) {
                    problem(DECLARATION, 'cli.localCommands', `gb --admin ${k} ${pyRepr(c[k])}, not ${pyRepr(ADMIN_LOCAL[k] as unknown as Json)}: the administrator's session in the keychain, or in memory alone`);
                }
            }
        } else if (['calls', 'use', 'store'].some((k) => k in c)) {
            problem(DECLARATION, 'cli.localCommands', `local command ${pyStr(c.command)} calls the surface or stores a secret: only gb --admin does`);
        }
    }
    const have = new Set<string>();
    const dres = resolverOf(decl);
    for (const c of (Array.isArray(cli.commands) ? cli.commands : []).filter(isObject)) {
        // A command and its operation as pyStr prints them; a command it cannot name leaves the line without its
        // where (an absent command is None, and None no where).
        const command = pyStr(c.command);
        const at = pyTruthy(c.command) ? command : '';
        if (typeof c.command === 'string') have.add(c.command);
        if (!(typeof c.command === 'string' && expected.has(c.command)) || !jeq(expected.get(c.command as string), c.operationId ?? null)) {
            problem(name, at, `command ${command} (${pyStr(c.operationId)}) maps to no declared operation`);
            continue;
        }
        const o = ops.get(idKey(c.operationId)) as JsonObject;
        for (const k of ['method', 'path']) if (c[k] !== o[k]) problem(name, at, `${k} ${pyRepr(c[k])} is not the operation's ${pyRepr(o[k])}`);
        const planeSpec = (own(decl.planes as JsonObject, String(o['x-gb-plane'])) ?? {}) as JsonObject;
        if (c.plane !== o['x-gb-plane'] || c.document !== planeSpec.document) problem(name, at, "plane or document is not the operation's");
        if ((c.session ?? null) !== (o['x-gb-session-use'] ?? null)) {
            problem(name, at, `session ${pyRepr(c.session)} is not the operation's use ${pyRepr(o['x-gb-session-use'])}: the administration writes run under gb --admin`);
        }
        const doc = own(docs, String(c.document));
        const statuses = sorted(Object.keys(isObject(o.responses) ? o.responses : {}).filter((s) => s.startsWith('2')));
        const outs = (Array.isArray(c.outputs) ? c.outputs : []).filter(isObject);
        const outStatuses = sortedByStr(outs.map((x) => x.status ?? null));
        if (!jeq(outStatuses, statuses)) problem(name, at, `outputs ${pyRepr(outStatuses)} are not the 2xx responses ${pyRepr(statuses)}`);
        const pointsAt = (ptr: Json | undefined, want: Json | undefined): boolean => {
            const local = typeof ptr === 'string' && ptr.includes('#') ? ptr.slice(ptr.indexOf('#') + 1) : null;
            const target = local !== null && isObject(doc) ? pointerGet(doc, `#${local}`) : undefined;
            return target !== undefined && jeq(target, want);
        };
        for (const x of outs) {
            const status = pyStr(x.status);
            const resolved = deref(typeof x.status === 'string' ? own(isObject(o.responses) ? o.responses : {}, x.status) : undefined, dres);
            const response = isObject(resolved) ? resolved : {};
            const reply = replyOf(response);
            const media = String(x.mediaType);
            const secrets = new Set<string>();
            const deep = new Set<string>();
            const nested = new Set<string>();
            for (const [, , s] of payloadSchemas(response)) {
                const [m, u] = secretsOf(s, dres);
                for (const v of [...m, ...u]) secrets.add(v);
                const [markers, unnamed] = secretWalk(s, dres);
                for (const [label, level] of [...markers, ...unnamed]) {
                    deep.add(label);
                    if (level !== 'top') nested.add(label);
                }
            }
            const carried = sorted(new Set([...secrets, ...deep]));
            const kind = x.kind;
            const mediaSchema = ((isObject(response.content) ? response.content : {})[media] as JsonObject | undefined)?.schema;
            if (reply !== null && kind === 'response') {
                problem(name, at, `output ${status} is the encrypted reply itself, not its plaintext: the CLI decrypts it with the private key it holds in memory, and its view is on the plaintext (decrypted, or a projection of the plaintext)`);
            }
            if (reply === null && kind === 'decrypted') problem(name, at, `output ${status} decrypted, but the response is not an encrypted reply (x-gb-reply)`);
            if ((kind === 'decrypted' || kind === 'projection') && reply !== null && !jeq(x.reply, { profile: reply.profile ?? null, replyKey: reply.replyKey ?? null })) {
                problem(name, at, `output ${status} does not say how the CLI opens the reply (profile and reply key of x-gb-reply)`);
            }
            if (kind === 'response') {
                if (carried.length > 0) problem(name, at, `output ${status} is the HTTP response, which carries the secret(s) ${pyRepr(carried)}`);
                if (!pointsAt(x.schema, mediaSchema)) problem(name, at, `output ${status} does not point at the operation's response schema`);
            } else if (kind === 'decrypted') {
                if (carried.length > 0) problem(name, at, `output ${status} prints the decrypted plaintext, which carries the secret(s) ${pyRepr(carried)}: the view of a secret is a projection`);
                if (!pointsAt(x.schema, (reply ?? {}).plaintext)) problem(name, at, `output ${status} does not point at the plaintext of the encrypted reply (x-gb-reply)`);
                if (!pointsAt(x.from, mediaSchema)) problem(name, at, `output ${status} does not point at the response it decrypts`);
            } else if (kind === 'projection') {
                const stdout = x.stdout;
                if (reply !== null && !pointsAt(x.from, reply.plaintext)) problem(name, at, `projection ${status} of an encrypted reply does not take from its plaintext (x-gb-reply)`);
                if (nested.size > 0) problem(name, at, `projection ${status} cannot represent the secret(s) at ${pyRepr(sorted(nested))}: it omits by top-level name`);
                if (!isObject(x.store)) problem(name, at, `projection ${status} declares no store`);
                if (!isObject(stdout)) {
                    problem(name, at, `projection ${status} has no stdout schema`);
                    continue;
                }
                const bundled = resolverOf(stdout);
                checkSchema(stdout, `${command} ${status} stdout`, bundled, name, problem);
                const names = propertyNames(stdout, bundled);
                const omit = Array.isArray(x.omit) ? x.omit.map(String) : [];
                for (const s of sorted(new Set([...secrets, ...omit]))) if (has(topProperties(stdout, bundled), s)) problem(name, at, `CLI stdout of ${status} exposes the secret ${s}`);
                if (JSON.stringify(stdout).includes('"x-gb-secret"')) problem(name, at, `CLI stdout of ${status} holds a schema marked x-gb-secret`);
                for (const label of sorted(deepSecretNames(stdout, bundled))) problem(name, at, `CLI stdout of ${status} holds a property named like a secret at ${label}`);
                if (!names.has('stored')) problem(name, at, `CLI stdout of ${status} does not say where the secret went (stored)`);
            } else if (kind === 'empty') {
                if (isObject(response.content) && Object.keys(response.content).length > 0) problem(name, at, `output ${status} empty, but the response has content`);
            } else {
                problem(name, at, `output ${status} of kind ${pyRepr(kind)}`);
            }
        }
    }
    for (const [command, oid] of [...expected].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) if (!have.has(command)) problem(name, '', `lacks command ${command} of operation ${pyStr(oid)}`);
    const emittedLocal = (Array.isArray(cli.localCommands) ? cli.localCommands : []).filter(isObject);
    if (!jeq(sortedByStr(emittedLocal.map((c) => c.command ?? null)), sortedByStr(localNames))
        || !jeq(emittedLocal.map(sortedJson).sort(), localCommands.map(sortedJson).sort())) {
        problem(name, '', "localCommands are not the declaration's");
    }
}

/** k: MCP's view against the declaration. */
export function checkMcp(mcp: JsonObject, decl: JsonObject, problem: Report): void {
    const name = 'mcp.json';
    const m = isObject(decl.mcp) ? decl.mcp : {};
    const ops = new Map(operations(decl).map((o) => [idKey(o.operationId), o]));
    const serverOfPlane = new Map(Object.entries(isObject(m.servers) ? m.servers : {}).filter(([, s]) => isObject(s)).map(([k, s]) => [String((s as JsonObject).plane), k]));
    // each tool's operations as a Python set of their operationIds: the values, an absent one None
    const expected = new Map<string, Json[]>();
    for (const o of operations(decl)) {
        if (typeof o['x-gb-mcp'] === 'string') {
            const server = serverOfPlane.get(String(o['x-gb-plane']));
            if (server === undefined) {
                problem(DECLARATION, routeOf(o), `MCP tool ${o['x-gb-mcp']} on plane ${pyStr(o['x-gb-plane'])}, which no MCP server serves`);
                continue;
            }
            const key = `${server}\0${o['x-gb-mcp']}`;
            const oids = expected.get(key) ?? [];
            if (!oids.some((x) => jeq(x, o.operationId ?? null))) oids.push(o.operationId ?? null);
            expected.set(key, oids);
        }
    }
    const sameIds = (a: readonly Json[], b: readonly Json[]): boolean => a.length === b.length && a.every((x) => b.some((y) => jeq(x, y)));
    const tools = isObject(m.tools) ? m.tools : {};
    const used = new Set([...expected.keys()].map((k) => k.split('\0')[1]));
    for (const t of sorted([...used].filter((x) => !has(tools, x)))) problem(DECLARATION, 'mcp.tools', `MCP tool ${t} has no definition in mcp.tools`);
    for (const t of sorted(Object.keys(tools).filter((x) => !used.has(x)))) problem(DECLARATION, 'mcp.tools', `mcp.tools defines ${t}, which no operation declares`);
    for (const [key, oids] of [...expected].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const [server, t] = key.split('\0');
        if (oids.length > 1) problem(DECLARATION, 'mcp.tools', `MCP tool ${t} maps to ${pyRepr(sortedByStr(oids))} on server ${server}: a tool is one operation of its server`);
    }
    const have = new Set<string>();
    for (const tool of (Array.isArray(mcp.tools) ? mcp.tools : []).filter(isObject)) {
        // a tool, its server and its operations as Python prints them: an absent member None
        const key = `${pyStr(tool.server)}\0${pyStr(tool.name)}`;
        const where = `${pyStr(tool.server)}/${pyStr(tool.name)}`;
        const oids: Json[] = [];
        for (const x of (Array.isArray(tool.operations) ? tool.operations : []).filter(isObject)) if (!oids.some((y) => jeq(y, x.operationId ?? null))) oids.push(x.operationId ?? null);
        have.add(key);
        const declared = expected.get(key);
        if (declared === undefined) problem(name, where, `tool ${pyStr(tool.name)} on server ${pyStr(tool.server)} maps to no declared operation`);
        else if (!sameIds(oids, declared)) problem(name, where, `operations ${pyRepr(sortedByStr(oids))} are not the declared ${pyRepr(sortedByStr(declared))}`);
        for (const x of (Array.isArray(tool.operations) ? tool.operations : []).filter(isObject)) {
            const o = ops.get(idKey(x.operationId));
            if (o !== undefined && (x.method !== o.method || x.path !== o.path)) problem(name, where, `operation ${pyStr(x.operationId)} with another method or path`);
        }
        if (JSON.stringify(tool.outputSchema ?? null).includes('"x-gb-secret"')) problem(name, where, "the tool's outputSchema holds a secret: an MCP tool's result goes to the host and the model");
        const outSchema = tool.outputSchema;
        if (isObject(outSchema)) {
            for (const label of sorted(deepSecretNames(outSchema, resolverOf(outSchema)))) problem(name, where, `the tool's outputSchema holds a property named like a secret at ${label}, without the marker: at every depth`);
            if (schemaNodes(outSchema).some((n) => isEncryptedReply(n, resolverOf(outSchema)))) {
                problem(name, where, "the tool's outputSchema is an encrypted reply, not its plaintext: the local MCP server opens the reply and the tool answers the plaintext");
            }
        }
        const group = (Array.isArray(tool.operations) ? tool.operations : []).filter(isObject).map((x) => ops.get(idKey(x.operationId)));
        if (group.length > 0 && group.every((g) => g !== undefined)) {
            const wantRo = group.every((g) => (g as JsonObject).method === 'get' || ((g as JsonObject)['x-gb-safe'] === true && SAFE_OPS.has(String((g as JsonObject).operationId))));
            const annotations = isObject(tool.annotations) ? tool.annotations : {};
            if (annotations.readOnlyHint !== wantRo) problem(name, where, `readOnlyHint ${pyRepr(annotations.readOnlyHint)}, not ${pyRepr(wantRo)}: only a GET or a declared safe POST reads only (F)`);
        }
        for (const k of ['inputSchema', 'outputSchema']) {
            const s = tool[k];
            if (s === undefined) {
                if (k === 'inputSchema') problem(name, where, 'no inputSchema');
                continue;
            }
            checkSchema(s, `${where} ${k}`, resolverOf(s), name, problem);
            if (!isObject(s) || s.type !== 'object') problem(name, where, `${k} is not of type object`);
        }
    }
    for (const key of sorted([...expected.keys()].filter((k) => !have.has(k)))) {
        const [server, t] = key.split('\0');
        problem(name, '', `lacks tool ${t} on server ${server}`);
    }
    const servers = isObject(mcp.servers) ? mcp.servers : {};
    for (const [k, s] of Object.entries(isObject(m.servers) ? m.servers : {})) {
        const server = own(servers, k);
        if ((isObject(server) ? server.plane : undefined) !== (isObject(s) ? s.plane : undefined)) problem(name, k, "server plane is not the declaration's");
    }
    const hosted = isObject(servers.hosted) ? servers.hosted : {};
    const auth = isObject(hosted.authorization) ? hosted.authorization : {};
    for (const [field, plane] of [['protectedResourceMetadataOperation', 'edge'], ['authorizationServerMetadataOperation', 'core'], ['authorizeOperation', 'core'], ['tokenOperation', 'core']] as const) {
        const o = ops.get(idKey(auth[field]));
        if (o === undefined || o['x-gb-plane'] !== plane) problem(name, 'hosted', `authorization ${field} names ${pyRepr(auth[field])}, which is not a ${plane} operation`);
    }
}
