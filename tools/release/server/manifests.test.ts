// What the check of a release brings to its cluster (cluster/), and what it adds to the installation's folder (trust/), read as the deploy's
// lessons read theirs, on a folder `make` made: each file, key and name that one part gives another; each image by its digest; no pod with a
// right it does not need, and who reaches whom; Keycloak started as the CI's live lesson starts it. And the stand-in for the models, started
// by the very command its pod has on the files its manifests give it, laid out as the kubelet lays them out, and asked over https. No
// cluster and no kustomize: the generators are read here, in the part of kustomize's rules they use.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { refusedAddress } from '../../../services/core/src/oauth/addresses.ts';
import { documentsOf } from '../../copies/yaml.ts';
import { REPO, letsThrough, manifests, merged, type Manifest } from '../../deploy/testing/manifests.ts';
import { make } from './make.ts';
import { ADMINISTRATOR, CLIENT_ADDRESS, DNS_CONFIG, HOST_ADDRESS, INSTALLATION, LABEL, NAMES, NAMESPACE, NO_ID_YET, PRIORITY, partsOf } from './names.ts';
import { CLIENT_PATH } from './testing/provider.ts';

const CLUSTER = 'tools/release/server/cluster';
const TRUST = 'tools/release/server/trust';
const ENTRY = 'tools/release/server/testing/provider.ts';
const read = (path: string): string => readFileSync(join(REPO, path), 'utf8');
const idOf = ({ kind, metadata }: Manifest): string => `${kind}/${metadata.name}`;

const [KUSTOMIZATION, COMPONENT] = [CLUSTER, TRUST].map((folder) => manifests(`${folder}/kustomization.yaml`)[0]) as [Manifest, Manifest];
const BROUGHT = (KUSTOMIZATION.resources as string[]).flatMap((file) => manifests(`${CLUSTER}/${file}`));
const BASE = (manifests('deploy/kubernetes/kustomization.yaml')[0]!.resources as string[]).flatMap((file) => manifests(`deploy/kubernetes/${file}`));
const PATCHES = (COMPONENT.patches as Array<{ readonly path: string }>).flatMap(({ path }) => manifests(`${TRUST}/${path}`));
const one = (id: string, among: readonly Manifest[] = BROUGHT): Manifest => among.find((object) => idOf(object) === id) ?? assert.fail(id);

const WORKLOADS = ['Deployment/provider', 'Deployment/issuer', 'StatefulSet/issuer-database'].map((id) => one(id));
const podOf = (workload: Manifest): Manifest => workload.spec.template.spec;
const labelsOf = (workload: Manifest): Manifest => workload.spec.template.metadata.labels;
const containerOf = (workload: Manifest): Manifest => podOf(workload).containers[0];

/** The files a generator of a kustomization's makes its object of, by their keys. */
const filesOf = ({ files }: Manifest): Record<string, string> => Object.fromEntries((files as string[]).map((file) => (file.includes('=') ? file.split('=') as [string, string] : [basename(file), file] as const)));
/** What the kustomization makes of files: each ConfigMap and each Secret, with its keys. */
const MADE = [['ConfigMap', KUSTOMIZATION.configMapGenerator], ['Secret', KUSTOMIZATION.secretGenerator]].flatMap(([kind, entries]) => (entries as Manifest[]).map((entry) => ({ id: `${kind}/${entry.name}`, namespace: entry.namespace as string, files: filesOf(entry) })));

let folder: string;
before(() => { folder = mkdtempSync(join(tmpdir(), 'server-check-')); make(folder, () => {}); });
after(() => { rmSync(folder, { recursive: true, force: true }); });

test('every file of the two folders is named by its kustomization, and each file a kustomization makes an object of is one that `make` leaves beside it; each ConfigMap and each Secret a pod reads is made, with the keys it reads, in its namespace', () => {
    const yaml = (path: string): string[] => readdirSync(join(REPO, path)).filter((file) => file !== 'kustomization.yaml').sort();
    assert.deepEqual([[...KUSTOMIZATION.resources].sort(), COMPONENT.patches.map((patch: Manifest) => patch.path)], [yaml(CLUSTER), yaml(TRUST)]);
    for (const [path, of] of [['cluster', KUSTOMIZATION], ['trust', COMPONENT]] as const) {
        for (const generator of [...of.configMapGenerator ?? [], ...of.secretGenerator ?? []]) for (const file of Object.values(filesOf(generator))) assert.ok(existsSync(join(partsOf(folder).server, path, file)), `${path}/${file}`);
    }
    for (const workload of WORKLOADS) {
        const reads = [
            ...(podOf(workload).volumes ?? []).flatMap((volume: Manifest) => (volume.configMap !== undefined ? [[`ConfigMap/${volume.configMap.name}`, volume.configMap.items] as const] : volume.secret !== undefined ? [[`Secret/${volume.secret.secretName}`, volume.secret.items] as const] : [])),
            ...(containerOf(workload).env as Manifest[] ?? []).flatMap(({ valueFrom }) => (valueFrom === undefined ? [] : [[`Secret/${valueFrom.secretKeyRef.name}`, [valueFrom.secretKeyRef]] as const])),
        ];
        for (const [id, items] of reads) {
            const made = MADE.find((object) => object.id === id);
            assert.equal(made?.namespace, workload.metadata.namespace, `${idOf(workload)} reads ${id}`);
            for (const { key } of items ?? []) assert.ok(key in made!.files, `${idOf(workload)} reads ${key} of ${id}`);
        }
    }
});

/** What a module of the repository's loads as it starts, itself among it: its own relative imports and theirs, the types' aside. */
function loadedBy(entry: string): Set<string> {
    const loaded = new Set([entry]);
    for (const path of loaded) for (const [, from] of read(path).matchAll(/^(?:import|export) (?!type )[^;]*? from '(\.[^']+)';$/gm)) loaded.add(join(dirname(path), from!));
    return loaded;
}

test('the stand-in\'s pod is given each module it loads and no other, each put back at its path in the repository', () => {
    const given = MADE.find(({ id }) => id === 'ConfigMap/provider-code')!.files;
    const put = Object.fromEntries((podOf(one('Deployment/provider')).volumes.find(({ name }: Manifest) => name === 'code').configMap.items as Manifest[]).map(({ key, path }) => [key, path]));
    assert.deepEqual(Object.fromEntries(Object.entries(given).map(([key, file]) => [key, file.replace(/^code\//, '')])), put);
    assert.deepEqual(Object.values(put).sort(), [...loadedBy(ENTRY)].sort());
});

test('the commands start in a clone of the source alone, with no package installed, as the page has whoever ends a check whose folder is gone', () => {
    // However a module is asked for: by a name, for what it does alone, or as the program runs.
    const asked = (text: string): string[] => [...text.matchAll(/^import '([^']+)'|^(?:import|export) (?!type )[^;]*? from '([^']+)'|\bimport\(\s*'([^']+)'/gm)].map(([, ...names]) => names.find((name) => name !== undefined)!);
    assert.deepEqual(asked("import a, { b } from 'a';\nimport type { C } from 'c';\nimport 'd';\nexport * from './e.ts';\nconst f = await import('f');\n"), ['a', 'd', './e.ts', 'f'], 'the control');
    for (const path of loadedBy('tools/release/server/run.ts')) assert.deepEqual(asked(read(path)).filter((from) => !/^(?:node:|\.)/.test(from)), [], path);
});

// @lesson -- red with the MCP host's address a Service's own: the core refuses it, `cimd_address_refused`, since a cluster's are private.
test('each name, address, label and namespace is the one the commands and the page give; each name of the cluster\'s DNS leads to a Service that is there, on the port its pod listens on; the MCP host\'s address is one the core takes, and a Service\'s own is not', () => {
    const text = [...readdirSync(join(REPO, CLUSTER)).map((file) => read(`${CLUSTER}/${file}`)), ...readdirSync(join(REPO, TRUST)).map((file) => read(`${TRUST}/${file}`))].join('\n');
    assert.deepEqual([...new Set(text.match(/[\w.-]+\.test\b/g))].filter((name) => !(Object.values(NAMES) as string[]).includes(name)), [], 'no other name');
    assert.deepEqual([one(`Namespace/${NAMESPACE}`).metadata.labels, one(`ConfigMap/${DNS_CONFIG}`).metadata.labels], [{ [LABEL]: NO_ID_YET }, { [LABEL]: NO_ID_YET }]);
    for (const object of [...BROUGHT, ...KUSTOMIZATION.configMapGenerator.map((made: Manifest) => ({ kind: 'ConfigMap', metadata: made })), ...KUSTOMIZATION.secretGenerator.map((made: Manifest) => ({ kind: 'Secret', metadata: made }))]) {
        if (object.kind !== 'Namespace') assert.equal(object.metadata.namespace, object.metadata.name === DNS_CONFIG ? 'kube-system' : NAMESPACE, idOf(object));
    }

    const { 'server-check.override': override, 'server-check.server': server } = one(`ConfigMap/${DNS_CONFIG}`).data as Record<string, string>;
    const led = Object.fromEntries([...override!.matchAll(/^rewrite name exact (\S+) (\S+)$/gm)].map(([, name, to]) => [name, to]));
    assert.deepEqual(led, { [NAMES.issuer]: `issuer.${NAMESPACE}.svc.cluster.local`, [NAMES.models]: `models.${NAMESPACE}.svc.cluster.local` });
    assert.match(server!, new RegExp(`^${NAMES.host}:53 \\{\\n    hosts \\{\\n        ${HOST_ADDRESS} ${NAMES.host}\\n    \\}\\n\\}\\n$`));
    assert.deepEqual([one('Service/mcp-host').spec.externalIPs, refusedAddress(HOST_ADDRESS)], [[HOST_ADDRESS], null]);
    for (const own of ['10.43.0.1', '192.168.1.1', '192.0.2.1']) assert.notEqual(refusedAddress(own), null, own);
    for (const [service, workload] of [['issuer', 'Deployment/issuer'], ['models', 'Deployment/provider'], ['mcp-host', 'Deployment/provider'], ['issuer-database', 'StatefulSet/issuer-database']] as const) {
        const { selector, ports: [port, ...others] } = one(`Service/${service}`).spec;
        const listens = (containerOf(one(workload)).ports as Manifest[]).find(({ name }) => name === port.targetPort);
        assert.deepEqual([selector, one(workload).spec.selector.matchLabels, listens?.containerPort, others], [labelsOf(one(workload)), labelsOf(one(workload)), port.port, []], service);
    }
});

test('the issuer comes to its database by the name, the user and the password this one is made with, finds its certificate and its key where they are put, and has the administrator whose password `make` left; every workload says when it is ready, which `up` waits for', () => {
    const [issuer, database] = ['Deployment/issuer', 'StatefulSet/issuer-database'].map((id) => containerOf(one(id))) as [Manifest, Manifest];
    const [given, made] = [issuer, database].map(({ env }) => Object.fromEntries((env as Manifest[]).map(({ name, value, valueFrom }) => [name, value ?? valueFrom.secretKeyRef]))) as [Manifest, Manifest];
    const { files } = MADE.find(({ id }) => id === 'Secret/issuer')!;
    const [folderOfIts, args] = [issuer.volumeMounts[0].mountPath as string, issuer.args as string[]];
    for (const word of [`--db-url=jdbc:postgresql://${one('Service/issuer-database').metadata.name}:5432/${made.POSTGRES_DB}`, `--db-username=${made.POSTGRES_USER}`, `--https-certificate-file=${folderOfIts}/tls.pem`, `--https-certificate-key-file=${folderOfIts}/tls.key`]) assert.ok(args.includes(word), word);
    assert.deepEqual([given.KC_DB_PASSWORD, given.KC_BOOTSTRAP_ADMIN_USERNAME, given.KC_BOOTSTRAP_ADMIN_PASSWORD], [made.POSTGRES_PASSWORD, ADMINISTRATOR, { name: 'issuer', key: 'admin-password' }]);
    assert.deepEqual(podOf(one('Deployment/issuer')).volumes, [{ name: issuer.volumeMounts[0].name, secret: { secretName: 'issuer' } }]);
    assert.deepEqual([files['tls.pem'], files['tls.key'], join(partsOf(folder).cluster, files['admin-password']!)], ['secrets/issuer.pem', 'secrets/issuer.key', partsOf(folder).administrator]);
    const { serviceName, volumeClaimTemplates: [claim] } = one('StatefulSet/issuer-database').spec;
    assert.equal(dirname(made.PGDATA), database.volumeMounts[0].mountPath, 'a folder of the volume, which its user can make its own as it cannot the volume');
    assert.deepEqual([claim.metadata.name, claim.spec.accessModes, serviceName], [database.volumeMounts[0].name, ['ReadWriteOnce'], one('Service/issuer-database').metadata.name]);
    assert.match(claim.spec.resources.requests.storage, /^\d+Gi$/);
    for (const workload of WORKLOADS) {
        const { readinessProbe, ports: [port] } = containerOf(workload);
        assert.ok(readinessProbe?.tcpSocket?.port === port.name || readinessProbe?.exec?.command[0] === 'pg_isready', idOf(workload));
    }
    const folders = ['deploy/kubernetes', 'deploy/watch'].map((path) => manifests(`${path}/kustomization.yaml`)[0]!);
    assert.deepEqual([KUSTOMIZATION, COMPONENT].map(({ apiVersion, kind }) => [apiVersion, kind]), folders.map(({ apiVersion, kind }) => [apiVersion, kind]));
    const written = new Map(BASE.map(({ kind, apiVersion }) => [kind, apiVersion as string]));
    for (const object of [...BROUGHT, ...PATCHES]) assert.equal(object.apiVersion, written.get(object.kind) ?? 'v1', `${idOf(object)}, as the installation's manifests write its kind`);
});

test('each image is named by its digest; no pod holds a right it does not need: no account of the cluster\'s, no user of the machine\'s, no capability, nothing of the host\'s, a root it cannot write but where its program writes it', () => {
    assert.deepEqual(BROUGHT.filter(({ spec }) => spec?.template !== undefined).map(idOf).sort(), WORKLOADS.map(idOf).sort(), 'every workload');
    assert.deepEqual([...new Set(BROUGHT.map(({ kind }) => kind))].sort(), ['ConfigMap', 'Deployment', 'Namespace', 'NetworkPolicy', 'Service', 'StatefulSet'], 'no role, no account, nothing else of the cluster\'s');
    for (const workload of WORKLOADS) {
        const pod = podOf(workload);
        const { image, securityContext, command, args } = containerOf(workload);
        assert.match(image, /^[\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/, idOf(workload));
        assert.deepEqual([pod.containers.length, pod.initContainers, pod.automountServiceAccountToken, pod.serviceAccountName], [1, undefined, false, undefined], idOf(workload));
        assert.deepEqual(['hostNetwork', 'hostPID', 'hostIPC', 'hostUsers'].filter((of) => of in pod), [], idOf(workload));
        assert.ok((pod.volumes ?? []).every((volume: Manifest) => volume.hostPath === undefined) && (containerOf(workload).ports as Manifest[]).every((port) => port.hostPort === undefined), idOf(workload));
        const { runAsUser, runAsGroup, readOnlyRootFilesystem, ...rest } = securityContext;
        assert.deepEqual(rest, { runAsNonRoot: true, allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } }, idOf(workload));
        assert.ok(runAsUser > 0, idOf(workload));
        assert.equal(runAsGroup, idOf(workload) === 'Deployment/issuer' ? undefined : runAsUser, `${idOf(workload)}: Keycloak's folders are its image's own group's`);
        assert.equal(readOnlyRootFilesystem, idOf(workload) === 'Deployment/provider' ? true : undefined, `${idOf(workload)}: Keycloak builds itself in its folders, and Postgres writes its socket's`);
        // The one thing asked of the kernel, by the two that listen on 443 as a user of their own: that such a port needs no capability.
        const listens = (containerOf(workload).ports as Manifest[])[0]!.containerPort;
        assert.deepEqual(pod.securityContext.sysctls, listens < 1024 ? [{ name: 'net.ipv4.ip_unprivileged_port_start', value: String(listens) }] : undefined, idOf(workload));
        assert.ok(![...command ?? [], ...args ?? []].some((word: string) => word.includes('password')), `${idOf(workload)}: no secret among its words`);
    }
});

test('the installation\'s three processes that call out reach the stand-in and the issuer by the one port their policies let them out at, and nothing else of the check\'s; the stand-in reaches nothing, the issuer its database and the cluster\'s DNS alone', () => {
    const [provider, issuer, database] = WORKLOADS.map(labelsOf) as [Manifest, Manifest, Manifest];
    for (const id of ['Deployment/core-api', 'Deployment/core-worker', 'StatefulSet/masker']) {
        const out = (port: number): boolean => letsThrough(BASE, labelsOf(one(id, BASE)), 'egress', null, port);
        assert.deepEqual([out(443), out(8443), out(5432)], [true, false, false], `${id}, out of its namespace`);
    }
    const from = (own: Manifest, peer: Manifest | null, port: number): boolean => letsThrough(BROUGHT, own, 'ingress', peer, port);
    assert.deepEqual([provider, issuer, database].map((own) => from(own, null, 443)), [true, true, false], 'from another namespace');
    assert.deepEqual([from(database, issuer, 5432), from(database, provider, 5432), from(database, null, 5432), from(issuer, null, 9000)], [true, false, false, false]);
    const to = (own: Manifest, peer: Manifest | null, port: number): boolean => letsThrough(BROUGHT, own, 'egress', peer, port);
    assert.deepEqual([to(issuer, database, 5432), to(issuer, provider, 443), to(issuer, null, 443)], [true, false, false], 'the issuer');
    for (const own of [provider, database]) assert.deepEqual([issuer, provider, database, null].flatMap((peer) => [443, 5432, 53].map((port) => to(own, peer, port))).filter(Boolean), []);
    assert.deepEqual((one('NetworkPolicy/issuer-out').spec.egress as Manifest[])[0]!.to, [{ namespaceSelector: {}, podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } } }]);
});

test('Keycloak starts by the options the CI\'s live lesson starts it by, at the same values but where it stands and what its files are called: a version proved there is proved with these', () => {
    const [, ...words] = /"\$IDP_IMAGE" (start [\s\S]*?)\n\s+#/.exec(read('.github/workflows/ci.yml'))![1]!.split(/[\s\\]+/).filter((word) => word !== '');
    const [first, ...args] = containerOf(one('Deployment/issuer')).args as string[];
    const options = (list: readonly string[]) => Object.fromEntries(list.map((word) => [word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)]));
    const [live, ours] = [options(words), options(args)];
    assert.deepEqual([first, Object.keys(ours)], ['start', Object.keys(live)]);
    assert.deepEqual(Object.keys(ours).filter((name) => ours[name] !== live[name]), ['--db-url', '--https-port', '--hostname', '--https-certificate-file', '--https-certificate-key-file']);
    assert.equal(ours['--hostname'], `https://${NAMES.issuer}`);
});

test('the installation\'s folder gains the check\'s authority in the three processes that call a name of the check\'s, where each finds it, and the label its end looks for; nothing else of it changes', () => {
    assert.deepEqual([COMPONENT.kind, COMPONENT.configMapGenerator], ['Component', [{ name: 'server-check-authority', namespace: INSTALLATION, files: ['authority.pem'] }]]);
    const [namespace, priority, ...processes] = PATCHES as [Manifest, Manifest, ...Manifest[]];
    for (const [patch, id] of [[namespace, `Namespace/${INSTALLATION}`], [priority, `PriorityClass/${PRIORITY}`]] as const) {
        assert.deepEqual([idOf(patch), patch.metadata.labels, Object.keys(patch).sort(), BASE.some((object) => idOf(object) === id)], [id, { [LABEL]: NO_ID_YET }, ['apiVersion', 'kind', 'metadata'], true]);
    }
    assert.deepEqual(processes.map(idOf), ['Deployment/core-api', 'Deployment/core-worker', 'StatefulSet/masker']);
    // The rehearsal's overlay takes this setting's place in the same three containers, its own file holding both authorities.
    const rehearsal = manifests('deploy/rehearsal/addresses.yaml');
    for (const patch of processes) {
        const [held, after] = [one(idOf(patch), BASE), merged(one(idOf(patch), BASE), patch) as Manifest];
        const [own] = podOf(patch).containers as [Manifest];
        const [was, is] = [held, after].map((of) => (podOf(of).containers as Manifest[]).find(({ name }) => name === own.name)) as [Manifest, Manifest];
        assert.ok(was !== undefined && podOf(after).containers.length === podOf(held).containers.length, `${idOf(patch)}: a container of its own`);
        const [trust] = (is.env as Manifest[]).filter(({ name }) => name === 'NODE_EXTRA_CA_CERTS');
        const mount = (is.volumeMounts as Manifest[]).find(({ mountPath }) => mountPath === dirname(trust!.value))!;
        const volume = (podOf(after).volumes as Manifest[]).find(({ name }) => name === mount.name)!;
        assert.deepEqual([basename(trust!.value), volume.configMap, mount.readOnly], ['authority.pem', { name: 'server-check-authority' }, true], idOf(patch));
        assert.deepEqual([is.env.length - (was.env ?? []).length, is.volumeMounts.length - was.volumeMounts.length, podOf(after).volumes.length - podOf(held).volumes.length], [1, 1, 1], `${idOf(patch)}: one setting, one mount and one volume more`);
        assert.ok((podOf(one(idOf(patch), rehearsal)).containers as Manifest[]).some(({ name, env }) => name === own.name && (env as Manifest[]).some((setting) => setting.name === trust!.name)), `${idOf(patch)}: the rehearsal's`);
    }
    assert.deepEqual(BASE.flatMap((object) => (object.spec?.template === undefined ? [] : (podOf(object).containers as Manifest[]).flatMap(({ env = [] }) => (env as Manifest[]).filter(({ name }) => name === 'NODE_EXTRA_CA_CERTS')))), [], 'none of the base\'s has one');
});

// @lesson -- `away` takes an installation's namespace and its priority class, which the component gives the check's id: whatever else the guide's manifests put outside would stay.
test('all that the guide\'s manifests make an installation of is in its namespace, but that namespace and the priority class that `away` takes', () => {
    const { namespace: base } = manifests('deploy/kubernetes/kustomization.yaml')[0]!;
    // deploy/cluster is the cluster's own, which stays (the guide's section 2); a file with no kind is a program's settings.
    const files = readdirSync(join(REPO, 'deploy'), { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.yaml') && !path.startsWith('cluster/'));
    const objects = files.flatMap((path) => manifests(`deploy/${path}`).filter(({ kind }) => ![undefined, 'Kustomization', 'Component'].includes(kind)).map((object) => ({ id: idOf(object), kind: object.kind, namespace: object.metadata.namespace ?? (path.startsWith('kubernetes/') ? base : undefined) })));
    const outside = objects.filter(({ kind, namespace }) => !['Deployment', 'Job', 'NetworkPolicy', 'Service', 'StatefulSet'].includes(kind) || namespace !== INSTALLATION);
    assert.deepEqual([objects.length > 40, outside.map(({ id }) => id).sort()], [true, [`Namespace/${INSTALLATION}`, `PriorityClass/${PRIORITY}`]]);
});

test('what tells one check from another is its id, the value of the label on each object that has it, in the manifests that `make` leaves; as they stand in the tree a cluster refuses them, since no label may hold what is in its place', () => {
    const server = partsOf(folder).server;
    const id = readFileSync(partsOf(folder).id, 'utf8').trim();
    const held = [...KUSTOMIZATION.resources.map((file: string) => `cluster/${file}`), ...COMPONENT.patches.map(({ path }: Manifest) => `trust/${path}`)]
        .flatMap((path: string) => documentsOf(readFileSync(join(server, path), 'utf8')) as Manifest[]).filter(({ metadata }) => metadata.labels !== undefined);
    assert.deepEqual(held.map((object) => [idOf(object), object.metadata.labels]), [`Namespace/${NAMESPACE}`, `ConfigMap/${DNS_CONFIG}`, `Namespace/${INSTALLATION}`, `PriorityClass/${PRIORITY}`].map((object) => [object, { [LABEL]: id }]));
    // What Kubernetes takes as a label's value: https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/
    const VALUE = /^([A-Za-z0-9]([\w.-]{0,61}[A-Za-z0-9])?)?$/;
    assert.deepEqual([VALUE.test(id), VALUE.test(NO_ID_YET)], [true, false]);
});

/** A volume as the kubelet lays one out: its files in a folder of their moment, `..data` leading there, and the first step of each path a link through it. */
function mounted(at: string, files: Readonly<Record<string, string>>): void {
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(at, '..a-moment', path)), { recursive: true });
        writeFileSync(join(at, '..a-moment', path), text);
    }
    symlinkSync('..a-moment', join(at, '..data'));
    for (const first of new Set(Object.keys(files).map((path) => path.split('/')[0]!))) symlinkSync(`..data/${first}`, join(at, first));
}

type Asked = { readonly status: number; readonly body: unknown; readonly took: number };

test('the stand-in starts by its pod\'s own command on what its pod is given alone: it answers every form, the vectors and the client document under the check\'s names, waits before an answer about a document while it is told to, says no text of a call\'s, and ends at the first signal', async (t) => {
    const pod = mkdtempSync(join(tmpdir(), 'server-check-pod-'));
    t.after(() => rmSync(pod, { recursive: true, force: true }));
    const [workload, made] = [one('Deployment/provider'), partsOf(folder).cluster];
    const { command, volumeMounts } = containerOf(workload) as { command: string[]; volumeMounts: Manifest[] };
    for (const { name, mountPath } of volumeMounts) {
        const { configMap, secret, emptyDir } = (podOf(workload).volumes as Manifest[]).find((volume) => volume.name === name)!;
        if (emptyDir !== undefined) { mkdirSync(join(pod, mountPath), { recursive: true }); continue; }
        const { files } = MADE.find(({ id }) => id === (configMap === undefined ? `Secret/${secret.secretName}` : `ConfigMap/${configMap.name}`))!;
        mounted(join(pod, mountPath), Object.fromEntries(((configMap ?? secret).items ?? Object.keys(files).map((key) => ({ key, path: key }))).map(({ key, path }: Manifest) => [path, readFileSync(join(made, files[key]!), 'utf8')])));
    }
    // Its port is a free one of this machine's: 443 may be another's here.
    const words = command.slice(1).map((word) => (word.startsWith('/') ? join(pod, word) : word)).with(-1, '0');
    assert.deepEqual([command[0], command.at(-1)], ['node', '443']);
    const child = spawn(process.execPath, words, { env: { PATH: process.env['PATH'], TMPDIR: join(pod, 'tmp') }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => { child.kill('SIGKILL'); });
    let failed = '';
    child.stderr.on('data', (chunk: Buffer) => { failed += chunk.toString('utf8'); });
    const said: string[] = [];
    const lines = createInterface({ input: child.stdout }).on('line', (line) => said.push(line));
    await new Promise((resolve) => { lines.once('line', resolve); child.once('exit', resolve); });
    assert.equal(failed, '');
    const { message, port } = JSON.parse(said[0]!) as { message: string; port: number };
    assert.equal(message, 'provider_started');

    const ca = readFileSync(partsOf(folder).authority, 'utf8');
    const asked = (name: string, path: string, body?: unknown): Promise<Asked> => new Promise((resolve, reject) => {
        const from = performance.now();
        const sent = request({ host: '127.0.0.1', port, path, servername: name, ca, method: body === undefined ? 'GET' : 'POST', agent: false }, (answer) => {
            const chunks: Buffer[] = [];
            answer.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => resolve({ status: answer.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown, took: performance.now() - from }));
        });
        sent.on('error', reject);
        sent.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
    });
    const chat = (format: string) => asked(NAMES.models, '/v1/chat/completions', { model: 'any-model', messages: [{ role: 'user', content: 'The question: TEST-a-text-of-a-call' }], response_format: { type: 'json_schema', json_schema: { name: format } } });

    assert.deepEqual((await asked(NAMES.host, CLIENT_PATH)).body, JSON.parse(readFileSync(join(made, 'client.json'), 'utf8')));
    assert.equal(new URL(CLIENT_ADDRESS).pathname, CLIENT_PATH);
    await assert.rejects(asked('another.server-check.test', CLIENT_PATH), /does not match certificate's altnames/, 'no other name');
    const forms = ['document_brief', 'document_types', 'document_records', 'search_answer', 'chat_answer', 'search_agent_step', 'chat_agent_step', 'search_release_answer', 'chat_release_answer', 'chat_release_last_answer'];
    for (const format of forms) {
        const { status, body } = await chat(format);
        assert.deepEqual([status, typeof JSON.parse((body as { choices: [{ message: { content: string } }] }).choices[0].message.content)], [200, 'object'], format);
    }
    const vectors = await asked(NAMES.models, '/v1/embeddings', { model: 'any-model', input: ['TEST-one', 'TEST-another'], dimensions: 8 });
    assert.deepEqual([vectors.status, (vectors.body as { data: unknown[] }).data.length], [200, 2]);
    const others = [await asked(NAMES.models, '/v1/models'), await asked(NAMES.models, '/v1/chat/completions'), await asked(NAMES.models, CLIENT_PATH, {}), await asked(NAMES.models, '/v1/chat/completions', 'TEST-no-json'), await chat('a_form_of_no_call')];
    assert.deepEqual(others.map(({ status }) => status), [404, 404, 404, 404, 404], 'another path, a method that is not its own, a body that is no JSON, a form no call asks for');

    const wait = join(pod, 'tmp', 'wait');
    writeFileSync(wait, '1\n');
    const [document, question] = await Promise.all([chat('document_records'), chat('search_answer')]);
    assert.ok(document.took >= 1000 && question.took < 1000, `told to wait a second: ${document.took} ms, and ${question.took} ms`);
    rmSync(wait);
    assert.ok((await chat('document_records')).took < 1000, 'let go');

    child.kill('SIGTERM');
    const [status] = await Promise.all([new Promise((resolve) => { child.once('exit', resolve); }), new Promise((resolve) => { lines.once('close', resolve); })]);
    assert.equal(status, 0);
    const told = said.slice(1).map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.deepEqual([told.length, told[1]], [1 + forms.length + 1 + others.length + 3, { at: told[1]!['at'], method: 'POST', path: '/v1/chat/completions', format: 'document_brief', waited: 0, status: 200 }]);
    assert.deepEqual(told.filter(({ waited }) => waited !== 0).map(({ format, waited }) => [format, waited]), [['document_records', 1]]);
    assert.ok(!said.join('\n').includes('TEST-'), 'no text of a call');
});
