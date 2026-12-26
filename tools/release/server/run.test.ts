// The commands that prepare the check of a release on a server and take it away (run.ts), over a `kubectl` of the lesson's own, which keeps
// a cluster's objects in a file and every call made of it; Keycloak's double; and a file in the place of the host's /etc/hosts. What `make`
// leaves, held to who reads it: the names' certificates, the guide's example of an installation's folder, the program's and the rehearsal's
// settings. No command changes what is somebody's or another check's, each says what comes next, and where it stops, why and what to do;
// none says a secret.
// What they ask of the host itself is asked here of a server on 127.0.0.1, but for a name of a DNS server's: no lesson asks one. A wait of
// theirs is held to what ends it, or to a clock of the lesson's own: none to how fast the machine is.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { chmodSync, closeSync, cpSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as plainServer } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { keyPem, testIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';
import { getMaskerCertificates } from '../../../packages/surface/src/operations/administration.ts';
import { getProtectedResourceMetadata } from '../../../packages/surface/src/operations/oauth.ts';
import { EDGE_LIMITS } from '../../../services/masker/src/edge/limits.ts';
import { manifests, REPO, type Manifest } from '../../deploy/testing/manifests.ts';
import { APP_CLIENT, applyRealm } from '../../idp/keycloak.ts';
import { testInstance } from '../../idp/testing/instance.ts';
import { settingsOf } from '../../rehearsal/environment.ts';
import { installationSettingsOf } from '../installation/settings.ts';
import { CLONES, modulesOf } from './make.ts';
import { ADMINISTRATOR, DNS_CONFIG, HOST_ADDRESS, ID, INSTALLATION, LABEL, NAMES, NAMESPACE, NO_ID_YET, PRIORITY, REALM, REHEARSAL_CLIENT, clientDocument, CLIENT_ADDRESS, partsOf } from './names.ts';
import { ASKED, askedOnce, outage, whyNot } from './outside.ts';
import { HOST, run } from './run.ts';
import { named, type Host } from './up.ts';

const temporary = (t: TestContext, prefix: string): string => {
    const folder = mkdtempSync(join(tmpdir(), prefix));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    return folder;
};
/** A command run in this process: its exit status, and what it said. */
async function ran(host: Host | undefined, ...argv: readonly string[]): Promise<{ readonly status: number; readonly said: readonly string[] }> {
    const said: string[] = [];
    return { status: await run(argv, (line) => said.push(line), host), said };
}
/** A folder `make` was given, one for every lesson that only reads what it left, and its check's id; another a lesson may change, holding the same; and the id of another check. */
let [made, own] = ['', ''];
before(async () => { made = mkdtempSync(join(tmpdir(), 'server-check-')); await ran(undefined, 'make', made); own = readFileSync(partsOf(made).id, 'utf8').trim(); });
const ANOTHER = 'c0badc0de';
after(() => { rmSync(made, { recursive: true, force: true }); });
/** The files beneath a folder, by their paths in it. */
const filesIn = (folder: string): string[] => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1)).sort();

/** `kubectl` as the commands call it, on a cluster kept in a file: what is not one of these calls ends 1. */
const KUBECTL = `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const [, , file, ...args] = process.argv;
appendFileSync(file + '.calls', args.join(' ') + '\\n');
const cluster = JSON.parse(readFileSync(file, 'utf8'));
const end = (why) => { process.stderr.write('a line before\\n' + why + '\\n'); process.exit(1); };
if (args.join(' ').startsWith(cluster.fails ?? 'nothing')) end('error: TEST the reason');
const last = args.join(' ') === cluster.last;
const keep = (objects, more) => writeFileSync(file, JSON.stringify({ ...cluster, ...more, objects }));
const namespace = args[0] === '--namespace' ? args.splice(0, 2)[1] : undefined;
const [verb, kind, name] = args;
const is = (object) => object.kind.toLowerCase() === kind && object.metadata.name === name && object.metadata.namespace === namespace;
const within = (object, space) => object.metadata.namespace === space || (object.kind === 'Namespace' && object.metadata.name === space);
if (verb === 'get' && args.includes('--watch')) {
    // Who reads its last line may end it at once: it can say so before it says a line. One that nobody ends is over by itself after a while.
    const over = (why) => { appendFileSync(file + '.calls', 'the watch ' + why + '\\n'); process.exit(0); };
    if (cluster.watchEnds === null) process.once('SIGTERM', () => over('is ended')), setTimeout(over, 20_000, 'was ended by nobody');
    for (const line of cluster.watch ?? []) process.stdout.write(line + '\\n');
    if (cluster.watchEnds) end(cluster.watchEnds);
}
else if (verb === 'get' && args.includes('--ignore-not-found')) { const held = cluster.objects.find(is); if (held) process.stdout.write(JSON.stringify(held, null, 4) + '\\n'); }
else if (verb === 'get') process.stdout.write(JSON.stringify({ kind: 'List', items: cluster.objects.filter((object) => kind.split(',').some((asked) => [asked, asked.replace(/s$/, ''), asked.replace(/es$/, '')].includes(object.kind.toLowerCase()))) }, null, 4) + '\\n');
else if (verb === 'apply' && kind === '--kustomize') keep([...cluster.objects, ...cluster.applied]);
else if (verb === 'rollout') { if (args.join(' ') === 'rollout restart deployment/coredns') keep(cluster.objects, { dns: cluster.objects.find((object) => object.metadata.name === 'coredns-custom')?.data }); process.stdout.write('done\\n'); }
else if (verb === 'patch' && args.slice(3).join(' ') === '--type=merge --patch={"data":null}' && cluster.objects.some(is)) keep(cluster.objects.map((object) => (is(object) ? { ...object, data: undefined } : object)));
else if (verb === 'delete' && kind === 'namespace') keep(cluster.objects.filter((object) => !within(object, name) && object.spec?.claimRef?.namespace !== name));
else if (verb === 'delete' && (cluster.objects.some(is) || args.includes('--ignore-not-found'))) keep(cluster.objects.filter((object) => !is(object)));
else end('error: TEST a call the lesson does not know: ' + args.join(' '));
if (last) end('error: TEST the reason');
`;

/**
 * What the double holds: `fails` how a call begins that fails, and `last` one that does what it is asked and is the command's last; `dns` what
 * the cluster's DNS read as it was last started; `watch` what a watch says, and `watchEnds` why it ends then, null where it goes on until it
 * is ended, as kubectl's own does.
 */
type Cluster = { objects: Manifest[]; applied?: Manifest[]; fails?: string; last?: string; dns?: Manifest; watch?: readonly string[]; watchEnds?: string | null };
const object = (kind: string, name: string, namespace?: string, rest: Manifest = {}, labels: Manifest = {}): Manifest => ({ kind, metadata: { name, ...(namespace === undefined ? {} : { namespace }), labels }, ...rest });
const service = (name: string, namespace: string, clusterIP: string): Manifest => object('Service', name, namespace, { spec: { clusterIP } });
const of = (check: string): Manifest => ({ [LABEL]: check });
/** A host's cluster as sections 1 and 2 of the guide leave it, and what applying the check's manifests adds to it. */
const HOST_OF_ITS_OWN: readonly Manifest[] = [
    object('Node', 'a-host', undefined, { status: { addresses: [{ type: 'Hostname', address: 'a-host' }, { type: 'InternalIP', address: '198.51.100.7' }] } }), service('kube-dns', 'kube-system', '10.43.0.10'),
];
const applied = (check = own): Manifest[] => [
    object('Namespace', NAMESPACE, undefined, {}, of(check)), object('ConfigMap', DNS_CONFIG, 'kube-system', { data: { names: `of ${check}` } }, of(check)),
    service('issuer', NAMESPACE, '10.43.1.1'), service('models', NAMESPACE, '10.43.1.2'),
];

/** A cluster of the lesson's, its `kubectl` first on this process's PATH until the lesson ends: what it holds, and the calls made of it since they were last asked for. */
function clusterOf(t: TestContext, cluster: Cluster): { held(): Cluster; calls(): string[]; set(change: Partial<Cluster>): void } {
    const [folder, path] = [temporary(t, 'server-check-kubectl-'), process.env['PATH']];
    const file = join(folder, 'cluster.json');
    writeFileSync(join(folder, 'kubectl.mjs'), KUBECTL);
    writeFileSync(join(folder, 'kubectl'), `#!/bin/sh\nexec '${process.execPath}' '${folder}/kubectl.mjs' '${file}' "$@"\n`, { mode: 0o755 });
    writeFileSync(`${file}.calls`, '');
    const held = (): Cluster => JSON.parse(readFileSync(file, 'utf8')) as Cluster;
    const set = (change: Partial<Cluster>): void => writeFileSync(file, JSON.stringify({ ...held(), ...change }));
    writeFileSync(file, JSON.stringify(cluster));
    process.env['PATH'] = `${folder}:${path}`;
    t.after(() => { process.env['PATH'] = path; });
    let told = 0;
    return { held, set, calls: () => { const calls = readFileSync(`${file}.calls`, 'utf8').split('\n').slice(told, -1); told += calls.length; return calls; } };
}

const HOSTS = '127.0.0.1 localhost\n10.0.0.9 another.example # of somebody\'s\n';
/** The host as a command asks it, everything `up` brings answering; `wrong` what is asked in vain, and why, for as many times as it says. */
function hostOf(t: TestContext, wrong: Record<string, { why: unknown; times: number }> = {}): Host & { waits: number } {
    const names = join(temporary(t, 'server-check-hosts-'), 'hosts');
    writeFileSync(names, HOSTS);
    const inVain = (what: string): unknown => { const held = wrong[what]; return held === undefined || held.times-- <= 0 ? undefined : held.why; };
    const addresses: Record<string, string> = { [NAMES.issuer]: '10.43.1.1', [NAMES.models]: '10.43.1.2', [NAMES.host]: HOST_ADDRESS };
    return {
        names, waits: 0,
        async pause() { this.waits += 1; },
        ask: () => assert.fail('no command but `outage` asks so'),
        async get(url) {
            const why = inVain(url);
            if (why instanceof Error) throw why;
            if (why !== undefined) return why as { status: number; body: unknown };
            return { status: 200, body: url.endsWith('/client.json') ? JSON.parse(clientDocument(CLIENT_ADDRESS)) as unknown : { issuer: url.replace('/.well-known/openid-configuration', '') } };
        },
        async resolve(server, name) { assert.equal(server, '10.43.0.10'); return inVain(name) as string[] | undefined ?? [addresses[name]!]; },
    };
}

test('a line the program does not take says every command of it, each with what it is given, and is not one that ran', async () => {
    const [{ status, said }] = [await ran(undefined)];
    assert.equal(status, 2);
    const commands = [...said.join('\n').matchAll(/^ {2}(\w+) <(\w+)>/gm)].map(([, name]) => name!);
    assert.deepEqual(commands, ['make', 'up', 'client', 'outage', 'ends', 'away']);
    for (const argv of [['another'], ['another', 'a-folder'], ['toString', 'a-folder'], ...commands.flatMap((name) => [[name], [name, ''], [name, 'a-folder', 'more']])]) assert.deepEqual(await ran(undefined, ...argv), { status, said }, argv.join(' '));
    const { status: stopped, said: why } = await ran(undefined, 'make', '/a folder');
    assert.deepEqual([stopped, why.length], [1, 2]);
    assert.match(why[0]!, /^stopped: \/a folder: letters, digits/);
});

test('./tools/server-check hands its line to the program, and to its process the trust of the check\'s names where the folder it is given holds it', (t) => {
    const folder = temporary(t, 'server-check-wrapper-');
    writeFileSync(join(folder, 'node'), '#!/bin/sh\necho "$NODE_EXTRA_CA_CERTS"\nfor word in "$@"; do echo "$word"; done\n', { mode: 0o755 });
    const lines = (...argv: readonly string[]): string[] => spawnSync(join(REPO, 'tools/server-check'), argv, { encoding: 'utf8', env: { PATH: process.env['PATH'], GENESYSBRAIN_NODE_BIN: join(folder, 'node') } }).stdout.split('\n').slice(0, -1);
    assert.deepEqual(lines('up', folder), ['', join(REPO, 'tools/release/server/run.ts'), 'up', folder]);
    mkdirSync(dirname(partsOf(folder).authority), { recursive: true });
    writeFileSync(partsOf(folder).authority, '');
    assert.deepEqual(lines('up', folder)[0], partsOf(folder).authority);
    // The program itself, on Node's own: what it says on its standard output, and its exit.
    const itself = (...argv: readonly string[]): unknown[] => { const { status, stdout, stderr } = spawnSync(join(REPO, 'tools/server-check'), argv, { encoding: 'utf8', env: { PATH: process.env['PATH'], GENESYSBRAIN_NODE_BIN: process.execPath } }); return [status, stdout.split('\n')[0], stderr]; };
    assert.deepEqual([itself(), itself('make', join(folder, 'none'))], [[2, 'usage: ./tools/server-check <command>', ''], [1, `stopped: ${join(folder, 'none')} is not a folder`, '']]);
});

test('the host is asked for an address as any program of it would: its status and its JSON, none where it is no JSON', async (t) => {
    const server = plainServer((request, response) => { response.writeHead(request.url === '/json' ? 200 : 502).end(request.url === '/json' ? '{"a":1}' : '<html>'); });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => { server.closeAllConnections(); server.close(); });
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    assert.deepEqual([await HOST.get(`${at}/json`), await HOST.get(`${at}/page`)], [{ status: 200, body: { a: 1 } }, { status: 502, body: null }]);
    await assert.rejects(HOST.get('http://127.0.0.1:1/'), TypeError);
    const from = performance.now();
    await HOST.pause(20);
    assert.ok(performance.now() - from >= 15);
    const told = new AbortController();
    const [never, already] = [HOST.pause(2 ** 30, told.signal), HOST.pause(2 ** 30, AbortSignal.abort())];
    told.abort();
    await Promise.all([never, already]);
    assert.equal(HOST.names, '/etc/hosts');
});

test('make: an authority whose key is kept nowhere, and a certificate of its own for each name, valid for that name alone; the manifests with the check\'s id, the stand-in\'s files and their secrets; each file its user\'s alone; no secret said, and neither one nor the id the same twice', async (t) => {
    const folder = temporary(t, 'server-check-made-');
    const { status, said } = await ran(undefined, 'make', folder);
    assert.deepEqual([status, said.length], [0, 2]);
    const server = (path: string, of = folder): string => readFileSync(join(partsOf(of).server, path), 'utf8');
    const id = server('id').trim();
    assert.match(id, ID);
    assert.match(said[0]!, new RegExp(`^made ${partsOf(folder).server}: the check's authority and its certificates, .*; ${id} is the check's id$`));
    assert.match(said[1]!, new RegExp(`^next: \\./tools/server-check up ${folder}, as root on the host`));

    const authority = new X509Certificate(server('authority/ca.pem'));
    const day = 24 * 3600 * 1000;
    for (const [certificate, key, ...names] of [
        ['given/secrets/front/core.pem', 'given/secrets/front/core.pem', NAMES.core], ['given/secrets/edge/edge.pem', 'given/secrets/edge/edge.key', NAMES.mcp],
        ['cluster/secrets/issuer.pem', 'cluster/secrets/issuer.key', NAMES.issuer], ['cluster/secrets/provider.pem', 'cluster/secrets/provider.key', NAMES.models, NAMES.host],
    ] as const) {
        const leaf = new X509Certificate(server(certificate));
        assert.deepEqual([leaf.verify(authority.publicKey), leaf.checkIssued(authority), leaf.ca, leaf.checkPrivateKey(createPrivateKey(server(key)))], [true, true, false, true], certificate);
        assert.deepEqual(Object.values(NAMES).filter((name) => leaf.checkHost(name) !== undefined), names, certificate);
        assert.ok(Date.parse(leaf.validTo) - Date.now() > 80 * day, `${certificate}: its days`);
    }
    for (const copy of ['trust/authority.pem', 'given/authorities.pem']) assert.equal(server(copy), server('authority/ca.pem'), copy);
    const files = filesIn(partsOf(folder).server);
    assert.deepEqual(files.filter((path) => server(path).includes('PRIVATE KEY')).sort(), ['cluster/secrets/issuer.key', 'cluster/secrets/provider.key', 'given/secrets/edge/edge.key', 'given/secrets/front/core.pem'], 'the authority\'s key among none');

    for (const part of ['cluster', 'trust']) for (const file of readdirSync(join(REPO, 'tools/release/server', part))) assert.equal(server(`${part}/${file}`), readFileSync(join(REPO, 'tools/release/server', part, file), 'utf8').replaceAll(NO_ID_YET, id), `${part}/${file}`);
    const modules = modulesOf(server('cluster/kustomization.yaml'));
    assert.deepEqual(files.filter((path) => path.startsWith('cluster/code/')), modules.map((path) => `cluster/code/${path}`).sort());
    for (const path of modules) assert.equal(server(`cluster/code/${path}`), readFileSync(join(REPO, path), 'utf8'), path);
    assert.equal(server('cluster/client.json'), clientDocument(CLIENT_ADDRESS));

    for (const entry of readdirSync(partsOf(folder).server, { recursive: true, withFileTypes: true })) {
        assert.equal(statSync(join(entry.parentPath, entry.name)).mode & 0o777, entry.isDirectory() ? 0o700 : 0o600, entry.name);
    }
    assert.deepEqual([statSync(partsOf(folder).server).mode & 0o777, readdirSync(folder)], [0o700, ['server']], 'nothing beside it');
    assert.notEqual(id, own, 'a check\'s own');
    for (const path of ['cluster/secrets/database-password', 'cluster/secrets/admin-password', 'rehearsal-client-secret', 'cluster/secrets/issuer.key', 'authority/ca.pem']) {
        assert.notEqual(server(path), server(path, made), path);
        assert.ok(!said.join('\n').includes(server(path).trim().split('\n').at(1) ?? server(path).trim()), `${path}: not said`);
    }
    assert.equal(new Set([...['database-password', 'admin-password'].map((name) => server(`cluster/secrets/${name}`)), server('rehearsal-client-secret').trim()]).size, 3);
});

test('make is not made over what is there, nor in a folder that is not, nor beside anything but the clones that the page has there; where openssl fails nothing is left', async (t) => {
    const folder = temporary(t, 'server-check-refused-');
    const missing = await ran(undefined, 'make', join(folder, 'none'));
    assert.deepEqual([missing.status, missing.said[1]], [1, `what to do: make it, for the check alone: install -d -m 0700 ${join(folder, 'none')}`]);
    const [bin, path] = [temporary(t, 'server-check-openssl-'), process.env['PATH']];
    try {
        process.env['PATH'] = bin;
        const absent = await ran(undefined, 'make', folder);
        assert.equal(absent.status, 1);
        assert.match(absent.said[0]!, /^stopped: openssl genpkey: .*ENOENT/);
        writeFileSync(join(bin, 'openssl'), '#!/bin/sh\necho "a line before" >&2; echo "TEST the reason" >&2; exit 1\n', { mode: 0o755 });
        assert.deepEqual(await ran(undefined, 'make', join(bin, 'openssl')), { status: 1, said: [`stopped: ${bin}/openssl is not a folder`, `what to do: make it, for the check alone: install -d -m 0700 ${bin}/openssl`] });
        assert.equal((await ran(undefined, 'make', folder)).said[0], 'stopped: openssl genpkey: TEST the reason');
        assert.deepEqual(readdirSync(folder), []);
    } finally {
        process.env['PATH'] = path;
    }
    // The page's end removes the folder whole: what is in it beside the clones stops the command, a `server` among it, and what a `make` cut
    // short had left, which its name alone does not tell from somebody's.
    const [what, half] = ['name a folder that is the check\'s alone, or take that out of this one; then run this again', join(folder, '.server-a1B2c3')];
    for (const [held, next] of [
        ['letter.txt', what], ['server', what], ['.server-theirs-own', what], ['my.server-theirs', what],
        ['.server-a1B2c3', `${what}. A \`make\` cut short leaves such a folder as ${half}, the key of its authority in it: once you have seen that it is one, rm -rf ${half}`],
    ] as const) {
        mkdirSync(join(folder, held));
        writeFileSync(join(folder, held, 'a-document'), 'TEST');
        assert.deepEqual(await ran(undefined, 'make', folder), { status: 1, said: [`stopped: ${folder} holds ${held} beside the releases' clones, and the end of the check removes the folder whole`, `what to do: ${next}`] });
        assert.equal(readFileSync(join(folder, held, 'a-document'), 'utf8'), 'TEST');
        rmSync(join(folder, held), { recursive: true });
    }
    const page = readFileSync(join(REPO, 'docs/architecture/releases.md'), 'utf8');
    const before = page.slice(page.indexOf('**Made ready**'), page.indexOf('./tools/server-check make "$CHECK"'));
    assert.deepEqual([...new Set([...before.matchAll(/\$CHECK\/([\w-]+)|git clone \S+ ([\w-]+)|cp -R [\w-]+ ([\w-]+)/g)].map(([, ...names]) => names.find((name) => name !== undefined)))].sort(), [...CLONES].sort(), 'what the page has there before it');
    for (const clone of CLONES) mkdirSync(join(folder, clone));
    assert.equal((await ran(undefined, 'make', folder)).status, 0);
    assert.deepEqual(readdirSync(folder).sort(), [...CLONES, 'server'].sort());
    const settings = readFileSync(partsOf(folder).settings, 'utf8');
    const again = await ran(undefined, 'make', folder);
    assert.deepEqual([again.status, again.said[0]], [1, `stopped: ${partsOf(folder).server} is there already, and is not made again over itself`]);
    assert.match(again.said[1]!, new RegExp(`^what to do: go on with it: \\./tools/server-check up ${folder}; or, to begin again, \\./tools/server-check away ${folder}, `));
    assert.equal(readFileSync(partsOf(folder).settings, 'utf8'), settings);
});

test('what make gives the installation\'s folder is what the guide\'s example of one names and no command of the guide makes', () => {
    const example = (manifests('deploy/example/kustomization.yaml')[0]!.secretGenerator as Manifest[]).flatMap(({ files }) => (files as string[]).map((file) => file.split('=')[1]!));
    const given = filesIn(join(partsOf(made).server, 'given'));
    assert.deepEqual(given.filter((path) => !example.includes(path)), ['authorities.pem'], 'the watch\'s, section 11\'s, alone');
    const guide = readFileSync(join(REPO, 'deploy/README.md'), 'utf8');
    const madeByTheGuide = (path: string): boolean => /secrets\/(channel|masker)\//.test(path) || new RegExp(`\\b${path.replace('secrets/', '')}\\b[^\\n]*(?:; do| > )|> ${path.replace('secrets/', '')}$`, 'm').test(guide);
    assert.deepEqual([...new Set(example)].filter((path) => !madeByTheGuide(path)).sort(), given.filter((path) => path !== 'authorities.pem').sort());
});

test('program.env, read into a shell, is taken whole by the program and by the rehearsal, once the folder holds what the page puts there', async (t) => {
    const folder = temporary(t, 'server-check-settings-');
    await ran(undefined, 'make', folder);
    for (const [path, text, mode] of [['installation/secrets/masker/test-anchor.json', '{}', 0o644], ['next/deploy/example/rehearsal/audits.sh', '#!/bin/sh\n', 0o755], ['next/packages/anchor/python/.venv/bin/python', '', 0o755]] as const) {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), text, { mode });
    }
    const shell = spawnSync('sh', ['-euc', `. ${partsOf(folder).settings}\nenv`], { encoding: 'utf8', env: { PATH: process.env['PATH'] } });
    assert.deepEqual([shell.status, shell.stderr], [0, '']);
    const env = Object.fromEntries(shell.stdout.split('\n').filter((line) => /^\w+=/.test(line)).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    assert.equal(env['NODE_EXTRA_CA_CERTS'], partsOf(folder).authority);
    const [program, rehearsal] = [installationSettingsOf(env, true), settingsOf(env)];
    for (const settings of [program, rehearsal]) {
        assert.deepEqual([settings.core, settings.edge, settings.issuer, settings.mcpClient], [`https://${NAMES.core}`, `https://${NAMES.mcp}`, `https://${NAMES.issuer}/realms/${REALM}`, CLIENT_ADDRESS]);
        assert.deepEqual([settings.caFile, settings.appClient, settings.issuerClient, settings.issuerSecretFile], [partsOf(folder).authority, APP_CLIENT, REHEARSAL_CLIENT, partsOf(folder).rehearsalSecret]);
    }
    assert.deepEqual([program.kept, program.clients, rehearsal.out], [join(folder, 'kept'), REPO, join(folder, 'report')], 'the clients are this clone\'s until the page names another\'s');
});

test('up: applied, the DNS started again, each workload waited for, the names written in the host\'s file beside the lines that are there; it ends once the issuer, the stand-in and the MCP host answer by their names from the host and stand in the cluster\'s DNS, and run again it changes nothing', async (t) => {
    const folder = temporary(t, 'server-check-up-');
    const cluster = clusterOf(t, { objects: [...HOST_OF_ITS_OWN], applied: applied() });
    const host = hostOf(t);
    const unmade = await ran(host, 'up', folder);
    assert.deepEqual([unmade.status, unmade.said[1], cluster.calls()], [1, `what to do: make it: ./tools/server-check make ${folder}`, []]);
    cpSync(made, folder, { recursive: true });
    const first = await ran(host, 'up', folder);
    assert.deepEqual([first.status, first.said.slice(1, 4)], [0, ['ready: deployment/provider', 'ready: statefulset/issuer-database', 'ready: deployment/issuer']], first.said.join('\n'));
    assert.equal(first.said.at(-2), `up: ${NAMES.issuer}, ${NAMES.models} and ${NAMES.host} answer from the host, and the cluster's DNS has each`);
    assert.match(first.said.at(-1)!, new RegExp(`^next: \\. ${partsOf(folder).settings}; .*\\./tools/server-check client ${folder}$`));
    const [looked, done] = [cluster.calls(), ['apply', 'rollout']];
    const changes = looked.filter((call) => done.some((verb) => call.split(' ').includes(verb)));
    assert.deepEqual(looked.slice(0, 4).filter((call) => !call.includes(' --ignore-not-found ')), [], 'whose what stands there is, before anything');
    assert.deepEqual(changes, [
        `apply --kustomize ${partsOf(folder).cluster}`, '--namespace kube-system rollout restart deployment/coredns', '--namespace kube-system rollout status deployment/coredns --timeout=300s',
        ...['deployment/provider', 'statefulset/issuer-database', 'deployment/issuer'].map((workload) => `--namespace ${NAMESPACE} rollout status ${workload} --timeout=600s`),
    ]);
    const names = readFileSync(host.names, 'utf8');
    assert.equal(names, `${HOSTS}${[['198.51.100.7', NAMES.core], ['198.51.100.7', NAMES.mcp], ['10.43.1.1', NAMES.issuer], ['10.43.1.2', NAMES.models], [HOST_ADDRESS, NAMES.host]].map(([address, name]) => `${address} ${name} # server-check ${own}\n`).join('')}`);
    assert.equal((await ran(host, 'up', folder)).status, 0);
    assert.equal(readFileSync(host.names, 'utf8'), names, 'no line twice');
});

test('up stops before it applies anything where another check stands or somebody\'s installation, or where a line that is not its own gives one of its names in the host\'s file: it says which, whose and what to do', async (t) => {
    const stopped = async (objects: readonly Manifest[], names = HOSTS): Promise<readonly string[]> => {
        const [cluster, host] = [clusterOf(t, { objects: [...HOST_OF_ITS_OWN, ...objects], applied: applied() }), hostOf(t)];
        writeFileSync(host.names, names);
        const { status, said } = await ran(host, 'up', made);
        assert.deepEqual([status, said.length, cluster.calls().filter((call) => !call.includes('get ')), readFileSync(host.names, 'utf8')], [1, 2, [], names]);
        return said;
    };
    for (const [what, held] of [
        [`the namespace ${INSTALLATION}`, (labels: Manifest) => object('Namespace', INSTALLATION, undefined, {}, labels)], [`the namespace ${NAMESPACE}`, (labels: Manifest) => object('Namespace', NAMESPACE, undefined, {}, labels)],
        [`the priority class ${PRIORITY}`, (labels: Manifest) => object('PriorityClass', PRIORITY, undefined, {}, labels)],
        [`the ConfigMap ${DNS_CONFIG} of the cluster's DNS`, (labels: Manifest) => object('ConfigMap', DNS_CONFIG, 'kube-system', {}, labels)],
    ] as const) {
        assert.deepEqual(await stopped([held({})]), [`stopped: ${what} stands on this cluster already, and is somebody's`, 'what to do: take a host that is the check\'s alone']);
        const [why, next] = await stopped([held(of(ANOTHER))]);
        assert.equal(why, `stopped: ${what} stands on this cluster already, and is another check's, ${ANOTHER}`);
        assert.match(next!, new RegExp(`^what to do: end that check first, by \\./tools/server-check away <its folder>; where its folder is gone, see what stands, .*; then \\./tools/server-check up ${made} again$`));
    }
    const [why, next] = await stopped([], `${HOSTS}10.0.0.9\t${NAMES.issuer} a.example # server-check\n10.0.0.8 a.example ${NAMES.core.toUpperCase()}`);
    assert.deepEqual([why!.split(' gives ')[1], next], [`${NAMES.issuer}, ${NAMES.core} already, in lines that are somebody's`, `what to do: take those names out of it, where nothing needs them; then ./tools/server-check up ${made} again`]);
    const [others, then] = await stopped([], `${HOSTS}10.0.0.9 ${NAMES.host} # server-check ${ANOTHER}\n`);
    assert.deepEqual([others!.split(' gives ')[1], then!.startsWith('what to do: end that check first, ')], [`${NAMES.host} already, in lines that are another check's, ${ANOTHER}`, true]);
    // What is the check's own is no reason to stop, nor a line that gives none of its names: `up` goes on from what stands.
    clusterOf(t, { objects: [...HOST_OF_ITS_OWN, ...installation(of(own)), ...applied()], applied: [] });
    const host = hostOf(t);
    writeFileSync(host.names, `10.0.0.9 a.example # ${NAMES.issuer} # server-check ${ANOTHER}\n`);
    assert.deepEqual([(await ran(host, 'up', made)).status, readFileSync(host.names, 'utf8').split('\n')[0]], [0, `10.0.0.9 a.example # ${NAMES.issuer} # server-check ${ANOTHER}`]);
});

test('up asks each name again until it answers as it must, a minute at the most, and then says what it last answered; a call that fails is said in kubectl\'s own last line', async (t) => {
    const up = async (host: Host, change: Partial<Cluster> = {}) => { clusterOf(t, { objects: [...HOST_OF_ITS_OWN], applied: applied(), ...change }); return ran(host, 'up', made); };
    const issuer = `https://${NAMES.issuer}/realms/master/.well-known/openid-configuration`;
    const refused = Object.assign(new TypeError('fetch failed'), { cause: new Error('connect ECONNREFUSED 10.43.1.1:443') });

    const late = hostOf(t, { [issuer]: { why: refused, times: 3 }, [NAMES.host]: { why: [], times: 2 } });
    assert.deepEqual([(await up(late)).status, late.waits], [0, 5]);
    for (const [what, why, last] of [
        [issuer, refused, `stopped: https://${NAMES.issuer} from the host: connect ECONNREFUSED 10.43.1.1:443`],
        [issuer, { status: 200, body: { issuer: 'https://another' } }, `stopped: https://${NAMES.issuer} from the host: it answers 200, its issuer "https://another"`],
        [issuer, { status: 503, body: { issuer: `https://${NAMES.issuer}/realms/master` } }, `stopped: https://${NAMES.issuer} from the host: it answers 503, its issuer "https://${NAMES.issuer}/realms/master"`],
        [`https://${NAMES.host}/client.json`, { status: 404, body: null }, `stopped: https://${NAMES.host} from the host: it answers 404, its client_id undefined`],
        [NAMES.host, ['203.0.113.9'], `stopped: ${NAMES.host} in the cluster's DNS: it says 203.0.113.9, not ${HOST_ADDRESS}`],
        [NAMES.models, [], `stopped: ${NAMES.models} in the cluster's DNS: it says nothing, not 10.43.1.2`],
    ] as const) {
        const host = hostOf(t, { [what]: { why, times: Number.POSITIVE_INFINITY } });
        const { status, said } = await up(host);
        const next = what.startsWith('https:') ? `see the lines of ${host.names} that end in "# server-check ${own}", and kubectl -n ${NAMESPACE} get pods,services` : 'read why: kubectl -n kube-system logs deployment/coredns';
        assert.deepEqual([status, said.at(-2), host.waits, said.at(-1)], [1, last, 60, `what to do: ${next}; then ./tools/server-check up ${made} again`], what);
    }
    const failing = await up(hostOf(t), { fails: `--namespace ${NAMESPACE} rollout status deployment/issuer` });
    assert.deepEqual([failing.status, failing.said.at(-2)], [1, `stopped: kubectl --namespace ${NAMESPACE} rollout status deployment/issuer --timeout=600s: error: TEST the reason`]);
    assert.match(failing.said.at(-1)!, /logs deployment\/issuer; then \.\/tools\/server-check up /);
    const undone = await up(hostOf(t), { fails: '--namespace kube-system rollout status' });
    assert.deepEqual([undone.status, undone.said.at(-1)], [1, `what to do: read why: kubectl -n kube-system logs deployment/coredns; then ./tools/server-check up ${made} again`]);
    // The MCP host's name leads to somebody's address until the stand-in's pod is ready: no name is in the host's file before.
    const early = hostOf(t);
    assert.deepEqual([(await up(early, { fails: `--namespace ${NAMESPACE} rollout status deployment/provider` })).status, readFileSync(early.names, 'utf8')], [1, HOSTS]);
    // The folder shut, no file is made beside this one, nor put in its place: it stays as it was.
    const shut = hostOf(t);
    chmodSync(dirname(shut.names), 0o500);
    const { said: why } = await up(shut);
    chmodSync(dirname(shut.names), 0o700);
    if (process.getuid?.() !== 0) assert.deepEqual([why.at(-2)!.startsWith(`stopped: ${shut.names} cannot be written: EACCES`), why.at(-1), readFileSync(shut.names, 'utf8')], [true, 'what to do: run this as root, on the host of the cluster, with room on its disk', HOSTS]);
    await assert.rejects(up({ ...hostOf(t), names: join(made, 'none') }), { code: 'ENOENT' }, 'what no command foresees is not said as a stop of its own');
    const path = process.env['PATH'];
    process.env['PATH'] = made;
    try {
        assert.match((await ran(hostOf(t), 'up', made)).said.join('\n'), /kubectl does not start: .*\n.*deploy\/README\.md, section 2/);
    } finally {
        process.env['PATH'] = path;
    }
});

test('the host\'s file of names keeps every line that is not the check\'s, another check\'s among them, whether its last one ends or not', () => {
    for (const text of ['', HOSTS, HOSTS.trimEnd(), `${HOSTS}\n\n`, `${HOSTS}10.0.0.8 a.example # server-check\n10.0.0.7 b.example # server-check ${ANOTHER}\n`]) {
        const written = named(text, own, { 'a.server-check.test': '10.0.0.1' });
        assert.equal(written, `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}10.0.0.1 a.server-check.test # server-check ${own}\n`);
        assert.equal(named(written, own, { 'a.server-check.test': '10.0.0.2' }), written.replace('10.0.0.1', '10.0.0.2'));
        assert.equal(named(written, own, {}).trimEnd(), text.trimEnd());
        assert.equal(named(text, own, {}), text, 'one that holds none of the check\'s');
        assert.equal(named(`${written}10.0.0.3 c.example`, own, {}), `${named(written, own, {})}10.0.0.3 c.example`, 'what comes after the check\'s lines');
        assert.equal(named(written.slice(0, -1), own, {}), named(written, own, {}), 'the check\'s last line without its end');
    }
});

// @lesson -- red with the file read as UTF-8: a byte that is none came back as three others, in a line of somebody's.
test('up and away write back every byte of what is somebody\'s in the host\'s file of names, whatever it is written in, and away says that it took lines only where there were some', async (t) => {
    const host = hostOf(t);
    const theirs = Buffer.from(`${HOSTS}10.0.0.8 a.example # \xf6\xc3\xa9\r\n`, 'latin1');
    writeFileSync(host.names, theirs);
    clusterOf(t, { objects: [...HOST_OF_ITS_OWN], applied: applied() });
    assert.equal((await ran(host, 'up', made)).status, 0);
    const held = readFileSync(host.names);
    assert.ok(held.subarray(0, theirs.length).equals(theirs) && held.length > theirs.length, held.toString('latin1'));
    assert.ok((await ran(host, 'away', made)).said.includes(`taken away: the check's lines of ${host.names}`));
    assert.ok(readFileSync(host.names).equals(theirs), readFileSync(host.names, 'latin1'));
    for (const text of [theirs, theirs.subarray(0, -2)]) {
        writeFileSync(host.names, text);
        assert.deepEqual([(await ran(host, 'away', made)).said.length, readFileSync(host.names).equals(text)], [1, true]);
    }
});

// @lesson -- red with the file written where it stands: emptied first, it lost the lines of somebody's that a full disk, or a stop, kept from
// being written again. Who had it open sees what it was changed into only where it is changed in its place.
test('the host\'s file of names is changed whole or not at all, by a file that takes its place: who has it open reads what it held, its mode stays, a link to it stays one, and nothing is left beside it, nor what a stop had left', async (t) => {
    const host = hostOf(t);
    const [folder, file] = [dirname(host.names), join(dirname(host.names), 'the-file')];
    renameSync(host.names, file);
    symlinkSync(file, host.names);
    chmodSync(file, 0o664);
    const stray = `${file}.server-check-${own}`;
    clusterOf(t, { objects: [...HOST_OF_ITS_OWN], applied: applied() });
    let before = readFileSync(file, 'utf8');
    for (const [command, changes] of [['up', true], ['up', false], ['away', true], ['away', false]] as const) {
        writeFileSync(stray, 'TEST a stop left this');
        const opened = openSync(file, 'r');
        const { status, said } = await ran(host, command, made);
        const [held, now] = [readFileSync(opened, 'utf8'), readFileSync(file, 'utf8')];
        closeSync(opened);
        assert.deepEqual([status, held, now !== before], [0, before, changes], `${command}: ${said.join('\n')}`);
        assert.deepEqual([lstatSync(host.names).isSymbolicLink(), statSync(file).mode & 0o777, readdirSync(folder).sort()], [true, 0o664, ['hosts', 'the-file']], command);
        before = now;
    }
    assert.equal(before, HOSTS);
});

test('client: the rehearsal\'s client in the guide\'s realm, by the administrator and with the secret that `make` made; before the realm is there it stops, and says so', async (t) => {
    const folder = temporary(t, 'server-check-client-');
    const early = await ran(undefined, 'client', folder);
    assert.deepEqual([early.status, early.said.length], [1, 2]);
    cpSync(made, folder, { recursive: true });
    // The administrator's password is every byte of the file, as the pod is given it: what the guide's command sends, and what `client` does, is that.
    const adminPassword = readFileSync(partsOf(folder).administrator, 'utf8');
    assert.match(readFileSync(join(REPO, 'deploy/README.md'), 'utf8'), /GENESYSBRAIN_IDP_ADMIN_PASSWORD="\$\(cat <its password's file>\)"/);
    const typed = spawnSync('sh', ['-c', 'printf %s "$(cat "$0")"', partsOf(folder).administrator], { encoding: 'utf8' }).stdout;
    assert.ok(typed === adminPassword && /^[\w-]{43}$/.test(adminPassword), 'the guide\'s command sends other bytes than the pod is given');
    const provider = testInstance({ url: `https://${NAMES.issuer}`, realm: REALM, adminUsername: ADMINISTRATOR, adminPassword });
    const { gave: none } = await provider.asked(() => ran(undefined, 'client', folder));
    assert.equal(none.status, 1);
    assert.match(none.said.join('\n'), /reading the realm genesysbrain: the instance answered 404\n.*the guide's command for Keycloak/);
    await provider.asked(() => applyRealm(provider.at, { coreSecret: 'TEST-core', coreOrigin: `https://${NAMES.core}`, testSecret: null }));
    const { gave: { status, said } } = await provider.asked(() => ran(undefined, 'client', folder));
    const secret = readFileSync(partsOf(folder).rehearsalSecret, 'utf8').trim();
    assert.deepEqual([status, provider.clients.get(REHEARSAL_CLIENT)?.secret], [0, secret]);
    assert.deepEqual(said.slice(0, -1), [`created client ${REHEARSAL_CLIENT}`, `created client scope ${REHEARSAL_CLIENT}/kc-admin-api`, `created role ${REHEARSAL_CLIENT}/manage-users`, `updated no other role: ${REHEARSAL_CLIENT} (taken away: the realm's default-roles-test)`]);
    assert.match(said.at(-1)!, /^what the check needs is there; next: /);
    assert.ok(![secret, adminPassword].some((held) => said.join('\n').includes(held)));
});

test('outage is asked of the core and of the hosted MCP until the first signal, which ends its wait at once and has it say its sums; without the check\'s authority it does not start', async (t) => {
    const folder = temporary(t, 'server-check-outage-');
    assert.deepEqual(await ran({ ...HOST, ask: () => assert.fail('nothing is asked without it') }, 'outage', folder), { status: 1, said: [`stopped: ${partsOf(folder).authority} is not there, and no name of the check is trusted without it`, 'what to do: name the folder that `make` was given'] });
    const [asked, waits]: [string[], number[]] = [[], []];
    let watching!: ReturnType<typeof ran>;
    // Each address is asked once, and then waits a time that the signal alone ends.
    await new Promise<void>((resolve) => {
        const pause = (ms: number, told?: AbortSignal): Promise<void> => new Promise((over) => {
            told!.addEventListener('abort', () => over(), { once: true });
            if (waits.push(ms) === ASKED.length) resolve();
        });
        watching = ran({ ...HOST, pause, async ask(url) { asked.push(url); return null; } }, 'outage', made);
    });
    process.emit('SIGINT');
    const { status, said } = await watching;
    assert.deepEqual([status, asked, waits], [0, ASKED.map(({ url }) => url), ASKED.map(({ every }) => every)]);
    for (const [at, name] of [[-3, 'the core'], [-2, 'the hosted MCP']] as const) assert.match(said.at(at)!, new RegExp(`^${name}: answered every time; asked 1 time in `));
    assert.match(said.at(-1)!, /^next: hold these to what the guide says of how long an upgrade takes \(deploy\/README\.md, section 6\); /);
});

/** What `outage` says of an address, on a clock of the lesson's own: `answers` what an asking gets that reaches it at a moment, and how long after; `every` the wait between two askings; `until` its end. */
async function watched(answers: (clock: number) => readonly [wrong: string | null, after: number], until: number, every = 250): Promise<string[]> {
    let clock = 0;
    const said: string[] = [];
    await outage({
        asked: [{ name: 'the core', url: 'https://a', every }], now: () => clock, pause: async (ms) => { clock += ms; }, over: { get aborted() { return clock >= until; } },
        ask: async () => { clock += 20; const [wrong, after] = answers(clock); clock += after; return wrong; },
    }, (line) => said.push(line));
    return said.slice(1, -1);
}
/** An address that does not answer in some spans of time: it refuses at once, or takes the asking and says nothing for its two seconds. */
const silent = (spans: ReadonlyArray<readonly [from: number, to: number]>, waits = false) => (clock: number): readonly [string | null, number] => (!spans.some(([from, to]) => clock >= from && clock < to) ? [null, 30] : waits ? ['no answer in 2 s', 1980] : ['refused', 30]);

test('outage: a line when an address stops answering and when it answers again, with how long that was by its bounds; at the end the silences, their sum and the longest, and one that lasts still, or that was there first, told at its least', async () => {
    assert.deepEqual(await watched(silent([]), 900, 240), ['00:00:00.000 the core answers', 'the core: answered every time; asked 4 times in 1.2 s: a silence of up to 0.4 s may have been missed']);
    assert.deepEqual(await watched(silent([[500, 1400], [2900, 3200]]), 6000), [
        '00:00:00.000 the core answers', '00:00:00.600 the core does not answer: refused', '00:00:01.500 the core answers again, after 0.5 to 1.3 s',
        '00:00:03.000 the core does not answer: refused', '00:00:03.300 the core answers again, after 0.0 to 0.7 s',
        'the core: 2 times without an answer, 0.5 to 1.9 s in all, the longest 0.5 to 1.3 s; asked 20 times in 6.0 s: a silence of up to 0.4 s may have been missed',
    ]);
    assert.deepEqual(await watched(silent([[0, 100]]), 500), ['00:00:00.000 the core does not answer: refused', '00:00:00.300 the core answers again, after at least 0.0 s', 'the core: 1 time without an answer, at least 0.0 s in all, the longest at least 0.0 s; asked 2 times in 0.6 s: a silence of up to 0.3 s may have been missed']);
    assert.deepEqual(await watched(silent([[600, 9000]]), 3000), ['00:00:00.000 the core answers', '00:00:00.600 the core does not answer: refused', 'the core: 1 time without an answer, at least 2.0 s in all, the longest at least 2.0 s, and does not answer now; asked 10 times in 3.0 s: a silence of up to 0.4 s may have been missed']);
    // What is asked is public, on the names' two origins, and within the requests a minute the hosted MCP's edge gives an address.
    assert.deepEqual(ASKED.map(({ url }) => url), [`https://${NAMES.core}${getMaskerCertificates.path}`, `https://${NAMES.mcp}${getProtectedResourceMetadata.path}`]);
    assert.ok(60_000 / ASKED[1]!.every <= EDGE_LIMITS.perAddress.perMinute / 2);
});

// @lesson -- red with a silence told as the time from the first asking in vain to the first answered: 1.2 s of one were none, and 2.1 s were 4.
test('outage says no more than its askings tell: however long a silence is and wherever between them it falls, it is within the bounds told, or shorter than what is said to have been missed', async () => {
    for (const every of [250, 2000]) for (const waits of [false, true]) for (let from = 1000; from < 5400; from += 170) for (const lasted of [40, 180, 240, 700, 1180, 2080, 3300, 7000]) {
        const last = (await watched(silent([[from, from + lasted]], waits), 20_000, every)).at(-1)!;
        const [, least, most] = /, ([\d.]+) to ([\d.]+) s in all, the longest \1 to \2 s; /.exec(last) ?? [];
        const [, missed] = /a silence of up to ([\d.]+) s may have been missed$/.exec(last)!;
        const holds = least === undefined ? last.startsWith('the core: answered every time; ') && lasted <= Number(missed) * 1000 : Number(least) * 1000 <= lasted && lasted <= Number(most) * 1000;
        assert.ok(holds, `${lasted} ms from ${from}, asked every ${every} ms, ${waits ? 'left to wait' : 'refused'}: ${last}`);
    }
});

test('outage: an edge that says it is asked too often is no silence: it is told once as it comes, and counted apart; a silence ends at it as at any answer', async () => {
    const [often, ANSWERS] = [['it answers 429', 30], [null, 30]] as const;
    assert.deepEqual(await watched((clock) => (clock > 600 && clock < 1300 ? often : ANSWERS), 2000), [
        '00:00:00.000 the core answers', '00:00:00.600 the core answers that it is asked too often (429), which is no silence and is counted apart',
        'the core: answered every time; asked 7 times in 2.1 s, 3 of them too often (429): a silence of up to 0.4 s may have been missed',
    ]);
    const mixed = await watched((clock) => (clock > 600 && clock < 1000 ? ['refused', 30] : clock < 1300 ? often : ANSWERS), 2000);
    assert.deepEqual(mixed.filter((line) => /again|every time|1 time/.test(line)).map((line) => line.replace(/;.*/, '')), ['00:00:01.200 the core answers again, after 0.2 to 1.0 s', 'the core: 1 time without an answer, 0.2 to 1.0 s in all, the longest 0.2 to 1.0 s']);
});

test('an address is asked on a connection of its own each time: an answer of 200 is one, and any other, one cut before its end, a connection refused and two seconds of silence are not', async (t) => {
    const authority = testIdentity({ commonName: 'TEST authority' });
    const leaf = testIdentity({ commonName: 'localhost', issuer: authority, dnsName: 'localhost' });
    let connections = 0;
    const server: Server = createServer({ cert: leaf.certificate, key: keyPem(leaf) }, (request, response) => {
        if (request.url === '/silent') return;
        if (request.url === '/cut') { response.writeHead(200, { 'content-length': '9' }).write('{'); setTimeout(() => request.socket.destroy(), 50); return; }
        response.writeHead(request.url === '/well' ? 200 : 503);
        response.end('{}');
    }).on('connection', () => { connections += 1; });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => { server.closeAllConnections(); server.close(); });
    const { port } = server.address() as AddressInfo;
    const ask = (path: string): Promise<string | null> => askedOnce(`https://localhost:${port}${path}`, { ca: authority.certificate });
    assert.deepEqual([await ask('/well'), await ask('/well'), await ask('/busy'), await ask('/cut'), connections], [null, null, 'it answers 503', 'aborted', 4]);
    const from = performance.now();
    assert.equal(await ask('/silent'), 'no answer in 2 s');
    assert.ok(performance.now() - from >= 1900);
    assert.match(String(await askedOnce(`https://localhost:${port}/well`)), /unable to verify the first certificate/, 'by an authority the process does not trust');
    server.closeAllConnections();
    await new Promise<void>((resolve) => { server.close(() => resolve()); });
    assert.match(String(await ask('/well')), /ECONNREFUSED/);
    // What refused it is said in words whatever form it is thrown in: a cause, a code alone, neither.
    assert.deepEqual([new TypeError('fetch failed', { cause: new Error('the cause') }), Object.assign(new Error(''), { code: 'ECONNREFUSED' }), new RangeError('')].map(whyNot), ['the cause', 'ECONNREFUSED', 'RangeError']);
});

test('ends: each container of a pod, those that start before the others among them, with the seconds from when the pod was asked to end, its exit code and why; what ended before is not told, what ran and was not seen to end is; and a pod that is not there stops it', async (t) => {
    const NEXT = 'next: hold these to what the guide says of how a pod ends (deploy/README.md, section 7); where they say otherwise, the guide is corrected';
    const at = (second: number): string => new Date(Date.UTC(2026, 11, 26, 10, 0, second)).toISOString().replace('.000Z', 'Z');
    const ended = (second: number, exitCode: number, reason?: string) => ({ terminated: { finishedAt: at(second), exitCode, ...(reason === undefined ? {} : { reason }) } });
    const [RUNNING, asked] = [{ running: { startedAt: at(0) } }, { deletionTimestamp: at(130), deletionGracePeriodSeconds: 120 }];
    const event = (type: string, metadata: Manifest, states: Record<string, Manifest>): string => JSON.stringify({
        type, object: {
            kind: 'Pod', metadata: { name: 'masker-0', ...metadata },
            status: { initContainerStatuses: ['own', 'ner', 'judge'].map((name) => ({ name, state: states[name] })), containerStatuses: [{ name: 'masker', state: states['masker'] }] },
        },
    });
    const start = { own: ended(1, 0, 'Completed'), ner: RUNNING, judge: RUNNING, masker: RUNNING };
    const watch = [
        event('ADDED', {}, start), event('MODIFIED', {}, start), event('MODIFIED', asked, start), event('MODIFIED', asked, { ...start, masker: ended(13, 0, 'Completed') }),
        event('MODIFIED', asked, { ...start, masker: ended(13, 0, 'Completed'), ner: ended(15, 143, 'Error') }),
    ];
    const last = { ...start, masker: ended(13, 0, 'Completed'), ner: ended(15, 143, 'Error'), judge: ended(130, 137) };
    const cluster = clusterOf(t, { objects: [], watch: [...watch, event('DELETED', asked, last)], watchEnds: null });
    assert.deepEqual(await ran(undefined, 'ends', 'masker-0'), {
        status: 0, said: [
            `masker-0 is watched, asked nothing yet: end it in another shell, by the upgrade or by kubectl -n ${INSTALLATION} delete pod masker-0`, '10:00:10 masker-0 asked to end, with 120 s of grace',
            'masker ended 3 s after, exit code 0, Completed', 'ner ended 5 s after, exit code 143, Error', 'judge ended 120 s after, exit code 137', 'masker-0 is gone, every container of it that ran ended', NEXT,
        ],
    });
    const calls = cluster.calls();
    for (; calls.length < 2; calls.push(...cluster.calls())) await new Promise((resolve) => { setTimeout(resolve, 20); });
    assert.deepEqual(calls, [`--namespace ${INSTALLATION} get pod masker-0 --watch --output-watch-events --output=json`, 'the watch is ended']);
    cluster.set({ watch: [event('ADDED', asked, start), event('DELETED', asked, { ...last, masker: ended(10, 1), judge: RUNNING })], watchEnds: undefined });
    assert.deepEqual((await ran(undefined, 'ends', 'masker-0')).said, [
        '10:00:10 masker-0 asked to end, with 120 s of grace', 'ner ended 5 s after, exit code 143, Error', 'masker ended 0 s after, exit code 1',
        'masker-0 is gone; no end was told of judge: see the kubelet\'s log, journalctl -u k3s', NEXT,
    ]);
    // One that no node took has no container's state, and one whose image is not there has a state that is no run.
    const waiting = { waiting: { reason: 'ImagePullBackOff' } };
    const untaken = JSON.stringify({ type: 'ADDED', object: { kind: 'Pod', metadata: { name: 'masker-0', ...asked }, status: {} } });
    cluster.set({ watch: [untaken, event('DELETED', asked, { own: waiting, ner: waiting, judge: waiting, masker: waiting })] });
    assert.deepEqual((await ran(undefined, 'ends', 'masker-0')).said, ['10:00:10 masker-0 asked to end, with 120 s of grace', 'masker-0 is gone, every container of it that ran ended', NEXT]);
    cluster.set({ watch: [], watchEnds: 'Error from server (NotFound): pods "masker-0" not found' });
    const none = await ran(undefined, 'ends', 'masker-0');
    assert.deepEqual([none.status, none.said[0]], [1, 'stopped: the pod masker-0: Error from server (NotFound): pods "masker-0" not found']);
    cluster.set({ watch: watch.slice(0, 1), watchEnds: undefined });
    const { said: cut } = await ran(undefined, 'ends', 'masker-0');
    assert.match(cut[0]!, /^masker-0 is watched, asked nothing yet/);
    assert.deepEqual(cut.slice(1), ['stopped: the pod masker-0: its watch ended', `what to do: see its name and its state: kubectl -n ${INSTALLATION} get pods; then run this again`]);
    const path = process.env['PATH'];
    process.env['PATH'] = made;
    try {
        assert.equal((await ran(undefined, 'ends', 'masker-0')).said[0], 'stopped: the pod masker-0: spawn kubectl ENOENT');
    } finally {
        process.env['PATH'] = path;
    }
});

/** What stands beside a check on its cluster, somebody's and the cluster's own; an installation, its namespace as `labels` say; and a volume that a claim of a namespace's holds. */
const volume = (name: string, namespace: string): Manifest => object('PersistentVolume', name, undefined, { spec: { claimRef: { namespace } } });
const THEIRS = [object('PriorityClass', `of-${INSTALLATION}-of-somebody`), object('Namespace', 'of-somebody'), object('Service', 'a', 'of-somebody'), volume('pv-of-somebody', 'of-somebody'), object('PriorityClass', 'system-node-critical')];
const installation = (labels: Manifest): Manifest[] => [object('Namespace', INSTALLATION, undefined, {}, labels), object('StatefulSet', 'database', INSTALLATION), object('PriorityClass', PRIORITY, undefined, {}, labels)];
/** A folder that `make` was given, and the host's file with its check's lines and `more`. */
function brought(t: TestContext, more = ''): { readonly folder: string; readonly host: ReturnType<typeof hostOf> } {
    const [folder, host] = [temporary(t, 'server-check-away-'), hostOf(t)];
    cpSync(made, folder, { recursive: true });
    writeFileSync(host.names, `${named(HOSTS, own, { [NAMES.core]: '198.51.100.7' })}${more}`);
    return { folder, host };
}
const leftOf = (said: readonly string[]): string[] => said.filter((line) => line.startsWith('left: '));

test('away: the installation under check, its names in the host\'s file and in the DNS, then what `up` brought, and nothing else; typed again it takes nothing, and says so', async (t) => {
    const { folder, host } = brought(t);
    const cluster = clusterOf(t, { objects: [...HOST_OF_ITS_OWN, ...THEIRS, ...installation(of(own)), ...applied()] });
    const { status, said } = await ran(host, 'away', folder);
    assert.equal(status, 0);
    assert.deepEqual(cluster.held().objects, [...HOST_OF_ITS_OWN, ...THEIRS]);
    assert.deepEqual(cluster.calls().filter((call) => !call.includes('get ')), [
        `delete namespace ${INSTALLATION} --ignore-not-found --timeout=600s`, `delete priorityclass ${PRIORITY} --ignore-not-found`,
        `--namespace kube-system patch configmap ${DNS_CONFIG} --type=merge --patch={"data":null}`, '--namespace kube-system rollout restart deployment/coredns', '--namespace kube-system rollout status deployment/coredns --timeout=300s',
        `--namespace kube-system delete configmap ${DNS_CONFIG}`, `delete namespace ${NAMESPACE} --ignore-not-found --timeout=600s`,
    ], 'the stand-in goes after the names that lead to it');
    assert.equal(readFileSync(host.names, 'utf8'), HOSTS);
    assert.deepEqual(said.slice(0, -1), [
        `taken away: the namespace ${INSTALLATION}, its volumes with it`, `taken away: the priority class ${PRIORITY}`, `taken away: the check's lines of ${host.names}`, 'taken away: the check\'s names in the cluster\'s DNS',
        `taken away: the namespace ${NAMESPACE}, its volumes with it`,
    ]);
    assert.ok(said.at(-1)!.startsWith(`next: keep elsewhere what you want of ${folder}, such as the rehearsal's report; then rm -rf ${folder}: the installation's secrets, `), said.at(-1));
    assert.equal(host.waits, 0, 'nothing is waited for where no volume is left');
    // Another file takes the place of one that is written.
    const { ino } = statSync(host.names);
    assert.deepEqual([await ran(host, 'away', folder), cluster.calls().filter((call) => call.includes('delete')), statSync(host.names).ino], [{ status: 0, said: said.slice(-1) }, [], ino], 'again: nothing is there to take, nothing is said to have been, and no file is written');
});

test('away stopped after any call that changes something, and typed again, ends as one that was not: nothing of the check\'s left, and no name of it in the cluster\'s DNS', async (t) => {
    const { folder, host } = brought(t);
    const [names, objects] = [readFileSync(host.names, 'utf8'), [...HOST_OF_ITS_OWN, ...installation(of(own)), ...applied()]];
    const cluster = clusterOf(t, { objects, dns: { names: `of ${own}` } });
    assert.equal((await ran(host, 'away', folder)).status, 0);
    const [changes, whole] = [cluster.calls().filter((call) => !call.includes('get ')), cluster.held()];
    assert.deepEqual([changes.length, whole.objects, whole.dns], [7, HOST_OF_ITS_OWN, undefined]);
    for (const last of changes) {
        cluster.set({ objects, dns: { names: `of ${own}` }, last });
        writeFileSync(host.names, names);
        const cut = await ran(host, 'away', folder);
        assert.deepEqual([cut.status, cut.said.at(-2)], [1, `stopped: kubectl ${last}: error: TEST the reason`]);
        cluster.set({ last: undefined });
        assert.deepEqual([(await ran(host, 'away', folder)).status, cluster.held(), readFileSync(host.names, 'utf8')], [0, whole, HOSTS], last);
    }
});

test('away leaves what is another check\'s or somebody\'s on the cluster and in the host\'s file, says whose each is, and still takes its own', async (t) => {
    const line = (name: string, end: string): string => `198.51.100.7 ${name} # server-check${end}\n`;
    for (const [labels, end, whose] of [[{}, '', 'somebody\'s'], [of(ANOTHER), ` ${ANOTHER}`, `another check's, ${ANOTHER}`]] as const) {
        const more = `${line(NAMES.issuer, end)}${line(NAMES.host, end)}${line('a.example', end)}`;
        const { folder, host } = brought(t, more);
        const held = [...HOST_OF_ITS_OWN, ...THEIRS, ...installation(labels), volume('pv-of-theirs', INSTALLATION), object('Namespace', NAMESPACE, undefined, {}, labels), object('ConfigMap', DNS_CONFIG, 'kube-system', { data: {} }, labels)];
        const cluster = clusterOf(t, { objects: held });
        const { status, said } = await ran(host, 'away', folder);
        assert.deepEqual([status, cluster.held().objects, cluster.calls().filter((call) => !call.includes('get ')), readFileSync(host.names, 'utf8')], [0, held, [], `${HOSTS}${more}`]);
        assert.deepEqual(said.slice(0, -1), [
            `taken away: the check's lines of ${host.names}`, `left: the namespace ${INSTALLATION}, ${whose}`, `left: the priority class ${PRIORITY}, ${whose}`, `left: ${NAMES.issuer}, ${NAMES.host} in ${host.names}, in lines that are ${whose}`,
            `left: the ConfigMap ${DNS_CONFIG} of the cluster's DNS, ${whose}`, `left: the namespace ${NAMESPACE}, ${whose}`,
        ], 'an installation of theirs with all that is its own');
        assert.match(said.at(-1)!, /^next: look at what is left; keep elsewhere what you want of /);
        assert.equal(host.waits, 0, 'nor is a volume of theirs waited for');
    }
    // A priority class of theirs beside the check's own installation: it is left as theirs, once, and no command that removes it is given.
    const { folder, host } = brought(t);
    const theirs = object('PriorityClass', PRIORITY);
    const cluster = clusterOf(t, { objects: [...HOST_OF_ITS_OWN, object('Namespace', INSTALLATION, undefined, {}, of(own)), theirs] });
    const { said } = await ran(host, 'away', folder);
    assert.deepEqual([leftOf(said), cluster.held().objects, said.at(-1)!.startsWith('next: look at what is left; keep elsewhere ')], [[`left: the priority class ${PRIORITY}, somebody's`], [...HOST_OF_ITS_OWN, theirs], true]);
});

test('away by the check\'s id, where its folder is gone, takes all that that check has; a folder that `make` was not given stops it, and what to do is that', async (t) => {
    const folder = temporary(t, 'server-check-gone-');
    const cluster = clusterOf(t, { objects: [...HOST_OF_ITS_OWN, ...installation(of(ANOTHER)), ...applied(ANOTHER)] });
    for (const text of [null, 'an id\n']) {
        if (text !== null) { mkdirSync(partsOf(folder).server); writeFileSync(partsOf(folder).id, text); }
        const { status, said } = await ran(hostOf(t), 'away', folder);
        assert.deepEqual([status, said, cluster.calls()], [1, [
            `stopped: ${partsOf(folder).id} has no check's id: ${folder} is no folder that \`make\` was given`,
            `what to do: name that one; where its folder is gone, see what stands, by kubectl get namespaces,configmaps,priorityclasses --all-namespaces --selector ${LABEL} --label-columns ${LABEL}, and once you know that nobody needs it name its id, the last column, in the folder's place`,
        ], []], 'whose end would say to remove what is somebody\'s');
    }
    const page = readFileSync(join(REPO, 'docs/architecture/releases.md'), 'utf8');
    assert.ok(page.includes(`\nkubectl get namespaces,configmaps,priorityclasses --all-namespaces --selector ${LABEL} --label-columns ${LABEL}\n`), 'the page\'s command is this one');
    const host = hostOf(t);
    writeFileSync(host.names, named(HOSTS, ANOTHER, { [NAMES.core]: '198.51.100.7' }));
    const { status, said } = await ran(host, 'away', ANOTHER);
    assert.deepEqual([status, cluster.held().objects, readFileSync(host.names, 'utf8')], [0, HOST_OF_ITS_OWN, HOSTS]);
    assert.deepEqual([leftOf(said), said.at(-1)], [[], 'next: the cluster, the image builder and the images\' layers stay for another check']);
    // Where a call fails, what to do is that call's: a namespace may be held by what is in it, and nothing holds the rest.
    const [holds, refuses] = ['see what holds it: kubectl get all --all-namespaces', 'read what it refuses'];
    for (const [fails, next, stays] of [
        [`delete namespace ${INSTALLATION}`, holds, 7], ['delete priorityclass', refuses, 5], ['--namespace kube-system patch', refuses, 4],
        ['--namespace kube-system rollout', 'read why: kubectl -n kube-system logs deployment/coredns', 4], ['--namespace kube-system delete', refuses, 4], [`delete namespace ${NAMESPACE}`, holds, 3], ['get priorityclasses,persistentvolumes', refuses, 0],
    ] as const) {
        const failing = clusterOf(t, { objects: [...HOST_OF_ITS_OWN, ...installation(of(ANOTHER)), ...applied(ANOTHER)], fails });
        assert.equal((await ran(hostOf(t), 'away', ANOTHER)).said.at(-1), `what to do: ${next}; then ./tools/server-check away ${ANOTHER} again`, fails);
        assert.equal(failing.held().objects.length, HOST_OF_ITS_OWN.length + stays, fails);
    }
});

test('away tells what is left that has no id and no namespace holds, and the command that removes it: a priority class that this release does not know at once, a volume once the cluster has had a minute to take it away', async (t) => {
    const { folder, host } = brought(t, `10.0.0.8 ${NAMES.host}\n`);
    const another = object('PriorityClass', `${INSTALLATION}-another`);
    clusterOf(t, { objects: [...HOST_OF_ITS_OWN, ...installation(of(own)), another, volume('pv-kept', NAMESPACE)] });
    const { said } = await ran(host, 'away', folder);
    assert.deepEqual([leftOf(said), host.waits], [[`left: ${NAMES.host} in ${host.names}, in lines that are somebody's`, `left: PriorityClass/${INSTALLATION}-another`, 'left: PersistentVolume/pv-kept'], 60]);
    assert.ok(said.at(-1)!.startsWith(`next: look at what is left, and once you know that nobody needs it: kubectl delete PriorityClass/${INSTALLATION}-another PersistentVolume/pv-kept; keep elsewhere what you want of `), said.at(-1));
    // Nothing of the cluster's takes a priority class away.
    const atOnce = hostOf(t);
    clusterOf(t, { objects: [...HOST_OF_ITS_OWN, ...installation(of(own)), another] });
    assert.deepEqual([leftOf((await ran(atOnce, 'away', folder)).said), atOnce.waits], [[`left: PriorityClass/${INSTALLATION}-another`], 0]);
    // One that goes some seconds after its claim, as k3s's own do, is not told as left.
    const slow = clusterOf(t, { objects: [...HOST_OF_ITS_OWN, volume('pv-going', INSTALLATION)] });
    const patient = { ...hostOf(t), async pause() { this.waits += 1; if (this.waits === 3) slow.set({ objects: [...HOST_OF_ITS_OWN] }); } };
    assert.deepEqual([(await ran(patient, 'away', folder)).said.length, patient.waits], [1, 3]);
});
