// The rehearsal's counter as an installation puts it on and takes it off (deploy/rehearsal, its overlay deploy/example/rehearsal, the
// guide's section 8): every name and file the two give each other; each process's own address at the counter; who reaches it, and what it
// reaches; what it brings, all of it taken off by its label, and nothing else; and the counter itself, started by its manifest's command in
// a tree that holds what the core's image holds, under the certificate the guide's own lines make, with the guide's check of the three
// addresses, its yes and its no. No cluster and no kustomize: the overlay is put together here from the same files, in the part of
// kustomize's rules they use.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createServer as createTlsServer } from 'node:tls';
import { keyPem, testIdentity } from '../../packages/masker-wire/src/testing/certificates.ts';
import { MODEL_SETTINGS, RELEASE_SETTINGS, surfaceUrl } from '../../packages/model-client/src/index.ts';
import { repoFiles } from '../files.ts';
import { COUNTER_SETTINGS, callOf, type Counts } from '../rehearsal/counter.ts';
import { SETTINGS } from '../rehearsal/environment.ts';
import { leftOf } from './left.ts';
import { guideBlock } from './testing/guide.ts';
import { REPO, letsThrough, manifests, merged, type Manifest } from './testing/manifests.ts';

const LABEL = 'genesysbrain/rehearsal';
const read = (path: string): string => readFileSync(join(REPO, path), 'utf8');
const idOf = (object: Manifest): string => `${String(object.kind).toLowerCase()}/${object.metadata.name}`;
const labelled = (object: Manifest): boolean => object.metadata.labels?.[LABEL] === 'true';

/** A folder's kustomization, and the manifests of the files it names as `resources` or as patches. */
const kustomization = (folder: string): Manifest => manifests(`${folder}/kustomization.yaml`)[0] as Manifest;
const resourcesOf = (folder: string): Manifest[] => (kustomization(folder).resources as string[]).flatMap((file) => manifests(`${folder}/${file}`));

const BASE = resourcesOf('deploy/kubernetes');
const COMPONENT = resourcesOf('deploy/rehearsal');
const PATCHES = (kustomization('deploy/rehearsal').patches as Array<{ readonly path: string }>).flatMap(({ path }) => manifests(`deploy/rehearsal/${path}`));
const CODE = kustomization('tools/rehearsal');
const OVERLAY = kustomization('deploy/example/rehearsal');

/** What a kustomization's generators make, each with the keys of its files. */
const generated = (made: Manifest): Manifest[] => [['ConfigMap', made.configMapGenerator ?? []], ['Secret', made.secretGenerator ?? []]].flatMap(([kind, entries]) => (entries as Manifest[]).map((entry) => ({
    kind, metadata: { name: entry.name, namespace: entry.namespace, labels: entry.options?.labels ?? {} },
    files: Object.fromEntries((entry.files ?? []).map((file: string) => (file.includes('=') ? file.split('=') : [basename(file), file]))), envs: entry.envs ?? [],
})));
const GENERATED = [...generated(CODE), ...generated(OVERLAY)];

const base = (kind: string, name: string): Manifest => BASE.find((o) => o.kind === kind && o.metadata.name === name) as Manifest;
const counter = (kind: string): Manifest => COMPONENT.find((o) => o.kind === kind && o.metadata.name === 'rehearsal-counter') as Manifest;
const COUNTER = counter('Deployment').spec.template.spec;
const container = (spec: Manifest, name: string, kind = 'containers'): Manifest => (spec[kind] as Manifest[]).find((c) => c.name === name) as Manifest;

const patchOf = (object: Manifest): Manifest | undefined => PATCHES.find((p) => p.kind === object.kind && p.metadata.name === object.metadata.name);
/** The base under the overlay, and all that the rehearsal brings beside it. */
const ON: readonly Manifest[] = [...BASE.map((o) => (patchOf(o) === undefined ? o : merged(o, patchOf(o)) as Manifest)), ...COMPONENT, ...GENERATED];

test('the overlay names every file the component is made of, its folder and the guide\'s beside the installation\'s; each ConfigMap and each Secret the component reads is made, with the keys it reads', () => {
    const own = kustomization('deploy/rehearsal');
    assert.deepEqual([own.kind, CODE.kind, OVERLAY.kind], ['Component', 'Component', 'Kustomization']);
    assert.deepEqual([...own.resources, ...own.patches.map((p: Manifest) => p.path), 'kustomization.yaml'].sort(), readdirSync(join(REPO, 'deploy/rehearsal')).filter((f) => f.endsWith('.yaml')).sort());
    assert.deepEqual(own.components.map((c: string) => join('deploy/rehearsal', c)), ['tools/rehearsal']);
    // The example stands in a folder beside the source's, as the installation's own does, and names it so.
    const source = (kustomization('deploy/example').resources as string[])[0]?.replace(/deploy\/kubernetes$/, '');
    assert.deepEqual([OVERLAY.components, OVERLAY.resources], [[`${source}deploy/rehearsal`], ['../<installation>']]);
    assert.ok(existsSync(join(REPO, 'tools/rehearsal', CODE.configMapGenerator[0].files[0])));

    const made = (kind: string, name: string) => GENERATED.find((g) => g.kind === kind && g.metadata.name === name) as Manifest;
    const volume = (name: string) => COUNTER.volumes.find((v: Manifest) => v.name === name) as Manifest;
    const [, uid, given, to, ...copied] = container(COUNTER, 'own', 'initContainers').command as string[];
    assert.deepEqual(copied.sort(), Object.keys(made('Secret', volume('given').secret.secretName).files).sort(), 'the files the first step copies, the Secret\'s');
    assert.deepEqual([uid, given, to], [String(container(COUNTER, 'counter').securityContext.runAsUser), ...['given', 'own'].map((name) => container(COUNTER, 'own', 'initContainers').volumeMounts.find((m: Manifest) => m.name === name).mountPath)], 'for the counter\'s own user, from the mount to its volume');
    const code = container(COUNTER, 'counter').volumeMounts.find((m: Manifest) => m.name === 'code') as Manifest;
    assert.equal(made('ConfigMap', volume('code').configMap.name).files[code.subPath], 'counter.ts');
    assert.deepEqual(container(COUNTER, 'counter').envFrom.map((e: Manifest) => made('ConfigMap', e.configMapRef.name).envs), [['counter.env']]);
    // The counter too: the provider it calls in their place may have a certificate of the installation's own authority.
    for (const pod of [...PATCHES, counter('Deployment')]) {
        const { containers: [own], volumes } = pod.spec.template.spec;
        const trust = own.env.find((e: Manifest) => e.name === 'NODE_EXTRA_CA_CERTS')?.value as string | undefined;
        const mount = own.volumeMounts.find((m: Manifest) => m.name === 'rehearsal-trust') as Manifest | undefined;
        assert.ok(trust !== undefined && dirname(trust) === mount?.mountPath, `${idOf(pod)}: its trust where it is mounted`);
        const { configMap } = volumes.find((v: Manifest) => v.name === mount?.name) as Manifest;
        assert.ok(basename(trust) in made('ConfigMap', configMap.name).files, `${idOf(pod)}: its trust`);
    }
});

test('each patch changes a container the base has, by entries that win over its settings and stand beside its own, and nothing else of it', () => {
    assert.deepEqual(PATCHES.map(idOf).sort(), ['deployment/core-api', 'deployment/core-worker', 'statefulset/masker']);
    for (const patch of PATCHES) {
        const held = base(patch.kind, patch.metadata.name).spec.template.spec;
        const { containers: [own, ...others], volumes, ...rest } = patch.spec.template.spec;
        assert.deepEqual([patch.metadata.namespace, Object.keys(patch.spec), Object.keys(patch.spec.template), others, rest], ['genesysbrain', ['template'], ['metadata', 'spec'], [], {}], idOf(patch));
        const runs = container(held, own.name);
        assert.ok(runs !== undefined && Object.keys(own).sort().join() === 'env,name,volumeMounts', `${idOf(patch)}: its container`);
        assert.ok(volumes.every((v: Manifest) => !held.volumes.some((h: Manifest) => h.name === v.name)) && own.volumeMounts.every((m: Manifest) => !runs.volumeMounts.some((h: Manifest) => h.mountPath === m.mountPath)), `${idOf(patch)}: a volume and a mount of its own`);
    }
    // The image is the core's, under whatever name and tag the installation gives it: read where its API's is, written in both of the counter's.
    const [{ source, targets }] = kustomization('deploy/rehearsal').replacements;
    assert.deepEqual([source.kind, source.name, source.fieldPath], ['Deployment', 'core-api', 'spec.template.spec.containers.[name=api].image']);
    assert.equal(container(base('Deployment', 'core-api').spec.template.spec, 'api').image, container(COUNTER, 'counter').image);
    assert.deepEqual(targets.flatMap((t: Manifest) => [t.select.kind, t.select.name, ...t.fieldPaths]), ['Deployment', 'rehearsal-counter', 'spec.template.spec.initContainers.[name=own].image', 'spec.template.spec.containers.[name=counter].image']);
    assert.deepEqual([COUNTER.initContainers.map((c: Manifest) => c.name), COUNTER.containers.map((c: Manifest) => c.name)], [['own'], ['counter']], 'and it has no other container');
});

// @lesson -- red with a process given another's path: the counter would count its calls as the other's, and a run hold that all three were
// seen to pass.
test('each of the product\'s processes that calls a model is given each of its addresses at the counter\'s Service, each under its own path, and no other address of a model\'s is left out', () => {
    const service = counter('Service').spec.ports[0] as Manifest;
    const port = container(COUNTER, 'counter').ports.find((p: Manifest) => p.name === service.targetPort) as Manifest;
    const settings = Object.fromEntries(container(COUNTER, 'counter').env.map((e: Manifest) => [e.name, e.value]));
    assert.equal(String(port.containerPort), settings[COUNTER_SETTINGS.port], 'the port the counter listens on');
    const of: Record<string, Record<string, string>> = {
        'deployment/core-api': { [MODEL_SETTINGS.baseUrl]: 'core' }, 'deployment/core-worker': { [MODEL_SETTINGS.baseUrl]: 'core' },
        'statefulset/masker': { [MODEL_SETTINGS.baseUrl]: 'masker', [RELEASE_SETTINGS.baseUrl]: 'release' },
    };
    for (const patch of PATCHES) {
        const given = patch.spec.template.spec.containers[0].env.filter((e: Manifest) => e.name !== 'NODE_EXTRA_CA_CERTS') as Array<{ name: string; value: string }>;
        assert.deepEqual(Object.fromEntries(given.map(({ name, value }) => {
            const url = new URL(value);
            assert.deepEqual([url.protocol, url.hostname, url.port], ['https:', counter('Service').metadata.name, String(service.port)], `${idOf(patch)} ${name}`);
            return [name, callOf(surfaceUrl(value, 'v1/chat/completions').pathname)?.caller];
        })), of[idOf(patch)], idOf(patch));
    }
});

/** Whether the policies let a pod through at a port, the overlay's unless others are given. */
const lets = (own: Manifest, side: 'egress' | 'ingress', peer: Manifest | null, port: number, objects: readonly Manifest[] = ON): boolean => letsThrough(objects, own, side, peer, port);
/** Whether one pod reaches another at a port: out of the one, into the other. */
const reaches = (from: Manifest, to: Manifest, port: number): boolean => lets(from, 'egress', to, port) && lets(to, 'ingress', from, port);
const podOf = (workload: Manifest): Manifest => workload.spec.template.metadata.labels;

test('policies are read as Kubernetes takes them: a side that no policy of a pod\'s names is open, and on one that is named a pod gets through where a rule names its port, and its peer or none', () => {
    const [own, other] = [{ of: 'one' }, { of: 'two' }];
    const out = (selector: Manifest, ...to: Manifest[]): Manifest => ({ kind: 'NetworkPolicy', spec: { podSelector: selector, policyTypes: ['Egress'], egress: [{ to, ports: [{ port: 443 }, { port: 5432 }] }] } });
    const among = (operator: string): Manifest => ({ matchExpressions: [{ key: 'of', operator, values: ['one', 'three'] }] });
    const asked = (objects: readonly Manifest[], side: 'egress' | 'ingress' = 'egress'): boolean[] => [443, 5432, 80].map((port) => lets(own, side, other, port, objects));
    const [open, shut, named] = [[true, true, true], [false, false, false], [true, true, false]];
    const there = { podSelector: { matchLabels: other } };
    assert.deepEqual([asked([]), asked([out({ matchLabels: other })]), asked([out(among('In'), there)], 'ingress')], [open, open, open], 'none, another pod\'s, and one of the other side');
    assert.deepEqual([asked([out({})]), asked([out(among('In'), there)]), asked([out({}, { podSelector: { matchLabels: own } })])], [named, named, shut]);
    assert.deepEqual([asked([out({}, { namespaceSelector: {}, ...there })]), asked([{ kind: 'NetworkPolicy', spec: { podSelector: {}, policyTypes: ['Egress'] } }])], [shut, shut], 'a pod of another namespace, and no rule');
    assert.deepEqual(['0.0.0.0/0', '198.51.100.0/24'].map((cidr) => asked([out({}, { ipBlock: { cidr } })])), [named, shut], 'every address, and a block of them');
    assert.throws(() => asked([out(among('NotIn'), there)]), /an operator the lessons do not read: NotIn/);
});

test('the counter\'s relay is reached by the core\'s two processes and the masker alone, its control by no pod; it reaches 443 outside the cluster, as they do, and none of the installation\'s pods', () => {
    const workloads = ON.filter((o) => o.spec?.template !== undefined);
    const own = podOf(counter('Deployment'));
    const others = workloads.filter((w) => w.metadata.name !== 'rehearsal-counter');
    const three = ['core-api', 'core-worker', 'masker'];
    assert.deepEqual(others.filter((w) => reaches(podOf(w), own, 8443)).map((w) => w.metadata.name).sort(), three);
    assert.deepEqual(others.filter((w) => lets(own, 'ingress', podOf(w), 8443)).map((w) => w.metadata.name).sort(), three, 'by its own rule alone too');
    assert.deepEqual([lets(own, 'ingress', { 'app.kubernetes.io/name': 'a-pod-of-the-installation\'s-own' }, 8443), lets(own, 'ingress', null, 8443)], [false, false], 'a pod the installation adds, and an address outside');
    const settings = Object.fromEntries(container(COUNTER, 'counter').env.map((e: Manifest) => [e.name, e.value]));
    const control = Number(settings[COUNTER_SETTINGS.controlPort]);
    assert.deepEqual(workloads.filter((w) => reaches(podOf(w), own, control)), [], 'the control');
    assert.ok(!JSON.stringify(COMPONENT.filter((o) => o.kind !== 'Deployment')).includes(String(control)) && !JSON.stringify(container(COUNTER, 'counter').ports).includes(String(control)), 'named by no Service, no policy and no port');
    const ports = others.flatMap((w) => (w.spec.template.spec.containers as Manifest[]).flatMap((c) => (c.ports ?? []) as Manifest[]).map((p) => [podOf(w), p.containerPort as number] as const));
    assert.ok(ports.length >= 7);
    const between = (objects: readonly Manifest[]) => others.flatMap((w) => ports.flatMap(([pod, port]) => (['egress', 'ingress'] as const).map((side) => lets(side === 'egress' ? podOf(w) : pod, side, side === 'egress' ? pod : podOf(w), port, objects))));
    assert.deepEqual(between(ON), between(BASE), 'between the installation\'s own pods, nothing more and nothing less');
    assert.deepEqual(ports.filter(([pod, port]) => reaches(own, pod, port)), [], 'no pod of the installation\'s');
    assert.deepEqual([443, 80, 5432].map((port) => lets(own, 'egress', null, port)), [true, false, false], 'outside');
    const outside = (name: string): Manifest | undefined => (ON.find((o) => o.kind === 'NetworkPolicy' && o.metadata.name === name)?.spec.egress as Manifest[]).find((rule) => rule.to[0].ipBlock !== undefined);
    assert.deepEqual(outside('rehearsal-counter'), outside('core-out'), 'the same way out as the core\'s');
});

test('the counter runs as narrowly as the core\'s processes, once at a time, and nothing starts it again but an end of its own', () => {
    const { spec } = counter('Deployment');
    const api = base('Deployment', 'core-api').spec.template.spec as Manifest;
    assert.deepEqual([spec.replicas, spec.strategy, COUNTER.automountServiceAccountToken], [1, { type: 'Recreate' }, false]);
    assert.deepEqual(container(COUNTER, 'counter').securityContext, container(api, 'api').securityContext);
    assert.deepEqual(container(COUNTER, 'own', 'initContainers').securityContext, container(api, 'own', 'initContainers').securityContext);
    assert.deepEqual(Object.keys(container(COUNTER, 'counter')).filter((k) => k.endsWith('Probe')), ['readinessProbe'], 'a probe that only says it is ready');
    assert.deepEqual([counter('Service').spec.selector, spec.selector.matchLabels], [{ 'app.kubernetes.io/name': 'rehearsal-counter' }, { 'app.kubernetes.io/name': 'rehearsal-counter' }]);
});

/** A workload's kept revision, as its controller makes one: under its template's labels, a Deployment's a ReplicaSet, a StatefulSet's a ControllerRevision. */
function revisionsOf(objects: readonly Manifest[], mark: string): Manifest[] {
    return objects.filter((o) => ['Deployment', 'StatefulSet'].includes(o.kind)).map((o) => {
        const metadata = { name: `${o.metadata.name}-${mark}`, namespace: 'genesysbrain', labels: o.spec.template.metadata.labels };
        return o.kind === 'Deployment' ? { kind: 'ReplicaSet', metadata, spec: { template: o.spec.template } } : { kind: 'ControllerRevision', metadata, data: { spec: { template: { $patch: 'replace', ...o.spec.template } } } };
    });
}

// @lesson -- red with the label on no pod's template: the revisions of the three processes it changed stay, each naming the rehearsal's
// trust, for a rollback to start.
test('all that the rehearsal brings, the revisions kept of the three processes it changed among it, has its label, and the guide\'s removal takes every kind of it; nothing else has it, and with it gone the final check finds nothing', () => {
    const before = [...BASE, ...revisionsOf(BASE, 'before')];
    const find = (objects: readonly Manifest[]): string[] => leftOf(objects.filter((o) => o.kind !== 'Secret'), objects.filter((o) => o.kind === 'Secret')
        .map((o) => ({ name: o.metadata.name, labels: Object.entries(o.metadata.labels).map((l) => l.join('=')).join(',') }))).left.map((l) => l.object).sort();
    assert.deepEqual(find(before), [], 'the installation alone');
    // Put on, then the installation's own folder applied again: its workloads as they were, and all else as the rehearsal left it.
    const brought = [...COMPONENT, ...GENERATED, ...revisionsOf(ON.filter((o) => patchOf(o) !== undefined || COMPONENT.includes(o)), 'meanwhile')];
    const after = [...before, ...brought];
    assert.equal(brought.length, 12, 'the Service, the Deployment and the two policies; the four made of files; the revisions of the counter and of the three');
    assert.deepEqual(after.filter(labelled).map(idOf).sort(), brought.map(idOf).sort(), 'the label');
    assert.deepEqual(find(after), brought.map(idOf).sort(), 'the final check');
    const [, kinds = ''] = /delete (\S+) \\\n\s+-l genesysbrain\/rehearsal=true /.exec(guideBlock('genesysbrain/rehearsal=true')) ?? [];
    assert.deepEqual([...new Set(brought.map((o) => String(o.kind).toLowerCase()))].filter((kind) => !kinds.split(',').includes(kind)), [], 'the removal\'s kinds');
    assert.ok(!kinds.split(',').some((kind) => ['pod', 'statefulset', 'daemonset'].includes(kind)), 'the installation\'s own are never deleted by it');
    assert.deepEqual(find(after.filter((o) => !labelled(o))), []);
});

test('the guide\'s table holds each setting the rehearsal reads, and no other', () => {
    const named = [...read('deploy/README.md').matchAll(/^\| (`GENESYSBRAIN_REHEARSAL_[^|]+) \|/gm)].flatMap(([, cell = '']) => [...cell.matchAll(/`([A-Z_]+)`/g)].map(([, name]) => name as string));
    assert.deepEqual(named.sort(), Object.values(SETTINGS).sort());
});

/** A folder of the lesson's own, and the overlay the guide's lines make in it, the counter's name there `name`. */
function overlayOf(t: TestContext, name = 'rehearsal-counter'): string {
    const dir = mkdtempSync(join(tmpdir(), 'rehearsal-overlay-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const made = spawnSync('sh', ['-eu'], {
        input: guideBlock('/deploy/example/rehearsal"').replaceAll('rehearsal-counter', name), encoding: 'utf8', env: { PATH: process.env['PATH'], SOURCE: REPO, INSTALLATION: join(dir, 'installation') },
    });
    assert.equal(made.status, 0, made.stderr);
    return join(dir, 'installation-rehearsal');
}

type Ended = { readonly status: number | null; readonly out: string; readonly err: string };
/** A process of Node's started with `args`, under `env` alone: its first line or its end, and its end. */
function started(t: TestContext, args: readonly string[], env: Record<string, string>, input = ''): { readonly first: Promise<string>; readonly ended: Promise<Ended>; stop(): void } {
    const child = spawn(process.execPath, args, { env: { PATH: process.env['PATH'], ...env } });
    t.after(() => { child.kill('SIGKILL'); });
    let [out, err] = ['', ''];
    child.stdin.end(input);
    child.stderr.setEncoding('utf8').on('data', (text: string) => { err += text; });
    const ended = new Promise<Ended>((resolve) => { child.on('close', (status) => resolve({ status, out, err })); });
    const first = new Promise<string>((resolve) => { child.stdout.setEncoding('utf8').on('data', (text: string) => { out += text; if (out.includes('\n')) resolve(out.slice(0, out.indexOf('\n'))); }); void ended.then(() => resolve('')); });
    return { first, ended, stop: () => { child.kill('SIGTERM'); } };
}

/** A port no one listens on, as the system gave it a moment ago. */
const freePort = (): Promise<number> => new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address() as AddressInfo; server.close(() => resolve(port)); });
});

/**
 * The counter as its pod starts it: the manifest's own command, in a tree of what the core's image holds and the one file mounted there,
 * under the settings the manifest and the example give it, the example's two caps filled, its ports free ones of this machine.
 */
async function counterOf(t: TestContext, overlay: string): Promise<{ readonly port: number; readonly control: number; readonly process: ReturnType<typeof started> }> {
    const image = [...read('deploy/images/core/Dockerfile').matchAll(/^COPY ((?:\S+ )+)(\S+)$/gm)]
        .flatMap(([, from, to]) => from.split(' ').filter((one) => one !== '' && !one.startsWith('--')).map((one) => `${one} ${to}`));
    for (const held of ['package.json ./', 'packages packages']) assert.ok(image.includes(held), held);
    const tree = join(overlay, '..', 'opt');
    for (const file of [...repoFiles(REPO).filter((f) => f.startsWith('packages/')), 'package.json', 'tools/rehearsal/counter.ts']) {
        mkdirSync(dirname(join(tree, file)), { recursive: true });
        cpSync(join(REPO, file), join(tree, file));
    }
    const { command, env } = container(COUNTER, 'counter') as { command: string[]; env: Array<{ name: string; value: string }> };
    const files = GENERATED.find((g) => g.kind === 'Secret' && g.metadata.name === 'rehearsal-counter')?.files as Record<string, string>;
    const given = Object.fromEntries(readFileSync(join(overlay, 'counter.env'), 'utf8').split('\n').filter((line) => /^[A-Z]/.test(line)).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).replace(/^<.*>$/, '7')]));
    for (let tries = 1; ; tries += 1) {
        const [port, control] = [await freePort(), await freePort()];
        const settings = { ...given, ...Object.fromEntries(env.map(({ name, value }) => [name, value.replace(/^\/run\/counter\/own\/(.+)$/, (_, key: string) => join(overlay, files[key] ?? 'none'))
            .replace(/^\/etc\/genesysbrain\/rehearsal\//, `${overlay}/`)])) };
        assert.deepEqual(Object.keys(settings).filter((name) => !['TZ', 'NODE_EXTRA_CA_CERTS'].includes(name)).sort(), Object.values(COUNTER_SETTINGS).sort(), 'every setting the counter reads, and no other');
        const process = started(t, command.slice(1).map((word) => word.replaceAll('/opt/genesysbrain/', `${tree}/`)), { ...settings, [COUNTER_SETTINGS.port]: String(port), [COUNTER_SETTINGS.controlPort]: String(control) });
        const line = await process.first;
        if (line !== '') {
            assert.equal(JSON.parse(line).state, 'closed');
            return { port, control, process };
        }
        const { err } = await process.ended;
        assert.ok(err.includes('EADDRINUSE') && tries < 5, err);
    }
}

/** The guide's check, run as the guide runs it in a pod, under its process's addresses and trust. */
const through = (t: TestContext, env: Record<string, string>): Promise<Ended> => {
    assert.match(guideBlock('through.mjs'), /-- node --input-type=module < "\$SOURCE\/deploy\/rehearsal\/through\.mjs" \|\| break$/m);
    return started(t, ['--input-type=module'], env, read('deploy/rehearsal/through.mjs')).ended;
};

test('the guide\'s asking goes from process to process, and stops at the first whose calls would go elsewhere', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'rehearsal-asking-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const asked = (no: string): string[] => {
        writeFileSync(join(dir, 'asked'), '');
        writeFileSync(join(dir, 'kubectl'), `#!/bin/sh\ncase "$*" in *' exec -i '*) cat > /dev/null; echo "$5" >> '${dir}/asked'; [ "$5" != '${no}' ] ;; esac\n`, { mode: 0o755 });
        const run = spawnSync('sh', ['-eu'], { input: guideBlock('through.mjs'), encoding: 'utf8', env: { PATH: `${dir}:${process.env['PATH'] ?? ''}`, SOURCE: REPO, REHEARSAL: dir } });
        assert.deepEqual([run.status, run.stderr], [0, '']);
        return readFileSync(join(dir, 'asked'), 'utf8').trim().split('\n');
    };
    const three = ['deployment/core-api', 'deployment/core-worker', 'statefulset/masker'];
    assert.deepEqual([asked('none'), asked('deployment/core-worker')], [three, three.slice(0, 2)]);
});

/** Each of the masker's addresses, the counter at `host`. */
const addressesAt = (host: string): Record<string, string> => Object.fromEntries((PATCHES.find((p) => p.kind === 'StatefulSet') as Manifest).spec.template.spec.containers[0].env
    .filter((e: Manifest) => e.name !== 'NODE_EXTRA_CA_CERTS').map((e: Manifest) => [e.name, e.value.replace('rehearsal-counter:8443', host)]));

test('the counter starts by its manifest\'s command on what the core\'s image holds, under the overlay the guide makes: closed, each address seen to be its own with no call made and nothing counted, and it ends at the first signal', async (t) => {
    const named = overlayOf(t);
    const { subjectAltName, ca } = new X509Certificate(readFileSync(join(named, 'secrets/tls.pem')));
    assert.deepEqual([subjectAltName, ca], [`DNS:${String(counter('Service').metadata.name)}`, false], 'its certificate is of the Service\'s name, and no authority\'s');
    for (const file of [...GENERATED.filter((g) => g.metadata.name !== 'rehearsal-counter-code').flatMap((g) => [...Object.values(g.files), ...g.envs] as string[])]) assert.ok(existsSync(join(named, file)), file);

    const overlay = overlayOf(t, 'localhost');
    const { port, control, process } = await counterOf(t, overlay);
    const addresses = addressesAt(`localhost:${port}`);
    const seen = await through(t, { ...addresses, NODE_EXTRA_CA_CERTS: join(overlay, 'authorities.pem') });
    assert.deepEqual([seen.status, seen.err, seen.out.trim().split('\n')], [0, '', Object.entries(addresses).map(([name, address]) => `${name} ${address}: the counter`)]);
    const { state, model, vectors, pending, refused, failed } = (await (await fetch(`http://127.0.0.1:${control}/counts`)).json()) as Counts;
    assert.deepEqual([state, model, vectors, pending, failed, Object.values(refused)], ['closed', 0, 0, 0, [], Object.values(refused).map(() => 0)]);
    process.stop();
    assert.equal((await process.ended).status, 0);
});

test('the guide\'s check says no where an address is another\'s, though it is trusted, where nothing answers, where the process does not trust the counter, and where it was given no address', async (t) => {
    const overlay = overlayOf(t, 'localhost');
    const another = testIdentity({ commonName: 'another', dnsName: 'localhost', authority: false, usage: 'serverAuth' });
    const server = createTlsServer({ cert: another.certificate, key: keyPem(another) }, (socket) => { socket.on('error', () => {}); socket.end(); });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { server.close(() => resolve()); }));
    const trust = join(overlay, 'authorities.pem');
    writeFileSync(trust, another.certificate, { flag: 'a' });
    const at = `localhost:${(server.address() as AddressInfo).port}`;
    const lines = ({ status, out }: Ended) => [status, ...out.trim().split('\n').map((line) => line.replace(/^(\S+) \S+: /, '$1 '))];
    assert.deepEqual(lines(await through(t, { ...addressesAt(at), NODE_EXTRA_CA_CERTS: trust })), [1, 'OPENAI_BASE_URL NOT COUNTED, another answers', 'GENESYSBRAIN_RELEASE_BASE_URL NOT COUNTED, another answers']);
    assert.deepEqual(lines(await through(t, { OPENAI_BASE_URL: addressesAt(at)['OPENAI_BASE_URL'] as string, NODE_EXTRA_CA_CERTS: join(overlay, 'secrets/tls.pem') })), [1, 'OPENAI_BASE_URL NOT COUNTED, DEPTH_ZERO_SELF_SIGNED_CERT']);
    assert.deepEqual(lines(await through(t, { OPENAI_BASE_URL: `https://localhost:${await freePort()}/core`, NODE_EXTRA_CA_CERTS: trust })), [1, 'OPENAI_BASE_URL NOT COUNTED, ECONNREFUSED']);
    assert.deepEqual(lines(await through(t, { OPENAI_BASE_URL: addressesAt(at)['OPENAI_BASE_URL'] as string })), [1, 'OPENAI_BASE_URL NOT COUNTED, ENOENT']);
    assert.deepEqual(lines(await through(t, { NODE_EXTRA_CA_CERTS: trust })), [1, 'OPENAI_BASE_URL: not set']);
});
