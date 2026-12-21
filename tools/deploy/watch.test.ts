// The watch's component (deploy/watch), an installation's choice: one pod that reads each part by the installation's own Services, holding
// the core's role's URL and the channel's public certificates and no key, out to the ports it reads and in to none; the runtimes' sidecar
// beside the masker as its user, their sockets read-only; the fill's beside the database, an empty folder of its volume read-only; and an
// installation that names it not -- the base's, the example's -- running no watch, none of its sidecars and none of the ways it adds.
//
// @lesson -- red where the base or the example runs a watch, where its pod holds a key or a service account's token, reads a part by a name
// the installation does not serve or is taken in on a port it does not read, or a sidecar reaches more than it reads; where the example
// names a bound or the GPUs' switch otherwise than by its setting at its default; where the guide leaves the switch out, or gives the watch
// NVIDIA's runtime class neither pinned to the masker's node, which the base only prefers, nor its GPUs' check off; or where it leaves out
// a reason a certificate is refused by, or gives the watch an authority of the installation's own by lines that do not reach its process.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { documentsOf } from '../copies/yaml.ts';
import { PROBE_FAILURES } from '../watch/probes.ts';
import { BOUND_NAMES, WATCH_NAMES } from '../watch/settings.ts';
import { DEFAULT_BOUNDS } from '../watch/states.ts';
import { guideBlock } from './testing/guide.ts';
import { manifests, patched, type Manifest } from './testing/manifests.ts';

const component = manifests('deploy/watch/kustomization.yaml')[0] as Manifest;
const [service, databasePod, deployment] = manifests('deploy/watch/watch.yaml') as [Manifest, Manifest, Manifest];
const pod = deployment['spec']['template']['spec'];
const watch = pod['containers'][0] as Manifest;
const env = Object.fromEntries((watch['env'] as Manifest[]).filter((e) => 'value' in e).map((e) => [e['name'], e['value']]));
const base = (file: string) => manifests(`deploy/kubernetes/${file}`);
const words = (value: unknown): string => JSON.stringify(value);

test('the base and the example run no watch, and their parts take no one in but whom they did', () => {
    for (const file of ['kustomization.yaml', 'core.yaml', 'masker.yaml', 'database.yaml', 'network.yaml']) assert.equal(words(base(file)).includes('watch'), false, file);
    assert.equal(manifests('deploy/example/kustomization.yaml')[0]?.['components'], undefined);
});

test('the component: its pod and its ways, and the runtimes\' sidecar patched onto the masker\'s StatefulSet', () => {
    assert.deepEqual([component['kind'], component['resources'], component['patches']], ['Component', ['watch.yaml', 'network.yaml'],
        [{ path: 'masker.yaml', target: { group: 'apps', version: 'v1', kind: 'StatefulSet', name: 'masker' } },
            { path: 'database.yaml', target: { group: 'apps', version: 'v1', kind: 'StatefulSet', name: 'database' } }]]);
    assert.deepEqual([deployment['kind'], deployment['spec']['replicas'], pod['automountServiceAccountToken']], ['Deployment', 1, false]);
    assert.deepEqual(deployment['spec']['template']['metadata']['labels'], { 'app.kubernetes.io/name': 'watch', 'genesysbrain/database-client': 'true' });
    assert.deepEqual(watch['command'], ['node', '/opt/genesysbrain/tools/watch/main.ts', 'run']);
    assert.deepEqual(watch['securityContext'], { runAsUser: 999, runAsGroup: 999, runAsNonRoot: true, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } });
    // Every process of the API, a failing one too, by a Service of the component's own.
    assert.deepEqual([service['spec']['clusterIP'], service['spec']['publishNotReadyAddresses'], service['spec']['selector']], ['None', true, { 'app.kubernetes.io/name': 'core-api' }]);
});

test('@lesson the watch holds the core\'s role\'s URL and the channel\'s public certificates, each for its user alone, and no key', () => {
    const own = pod['initContainers'].find((c: Manifest) => c['name'] === 'own');
    assert.deepEqual(own['command'][2].split(' && '), [
        'gb-own 999 /run/watch/core-given /run/watch/own database-url tls-cert tls-ca', 'gb-own 999 /run/watch/masker-given /run/watch/masker tls-cert']);
    const secrets = (pod['volumes'] as Manifest[]).filter((v) => 'secret' in v).map((v) => [v['secret']['secretName'], v['secret']['items'].map((i: Manifest) => i['key'])]);
    assert.deepEqual(secrets, [['core', ['database-url', 'tls-cert', 'tls-ca']], ['masker', ['tls-cert']]]);
    for (const key of ['tls-key', 'owner-key', 'ticket-key', 'model-key', 'oidc-client-secret', 'installer-url', 'secrets', 'edge-tls-key', 'release-key']) {
        assert.equal(words(pod).includes(`"${key}"`), false, key);
    }
});

test('@lesson each start step copies a Secret\'s files into a volume mounted for that copy alone, under no folder another copy hands to the pod\'s user', () => {
    // The step's root holds CHOWN and FOWNER alone: a folder handed to the pod's user, 0700, it may neither write in nor search again.
    const workloads: [string, Manifest][] = [
        ['the watch, its mail on', patched(deployment, manifests('deploy/alerts/watch.yaml')[0] as unknown as Manifest[])],
        ['the database, its copies on', patched(base('database.yaml').find((d) => d['kind'] === 'StatefulSet') as Manifest, manifests('deploy/copies/database.yaml')[0] as unknown as Manifest[])],
        ...['core.yaml', 'masker.yaml', 'pooler.yaml', 'front.yaml'].flatMap((file) => base(file).filter((d) => d['kind'] === 'Deployment' || d['kind'] === 'StatefulSet')
            .map((d) => [`${file}: ${d['metadata']['name']}`, d] as [string, Manifest])),
    ];
    let seen = 0;
    for (const [name, workload] of workloads) {
        const copies = ((workload['spec']['template']['spec']['initContainers'] ?? []) as Manifest[]).flatMap((step) => {
            const command = (step['command'] ?? []) as string[];
            const lines = command[0] === 'sh' ? String(command[2]).split(' && ') : [command.join(' ')];
            const mounts = ((step['volumeMounts'] ?? []) as Manifest[]).map((m) => m['mountPath'] as string);
            return lines.filter((line) => line.startsWith('gb-own ')).map((line) => ({ to: line.split(' ')[3] as string, mounts }));
        });
        for (const { to, mounts } of copies) {
            assert.ok(mounts.includes(to), `${name}: ${to} is a volume the step mounts`);
            for (const other of copies) assert.equal(to.startsWith(`${other.to}/`), false, `${name}: ${to} under ${other.to}`);
        }
        assert.equal(new Set(copies.map((c) => c.to)).size, copies.length, `${name}: one copy a folder`);
        seen += copies.length;
    }
    assert.ok(seen >= 4, `the copies read: ${seen}`);
});

test('@lesson the watch reads each part by a Service the installation serves, at the port that Service gives it', () => {
    const services = new Map<string, number[]>();
    for (const file of ['core.yaml', 'masker.yaml', 'database.yaml', 'pooler.yaml', 'front.yaml']) {
        for (const doc of base(file).filter((d) => d['kind'] === 'Service')) services.set(doc['metadata']['name'], doc['spec']['ports'].map((p: Manifest) => p['port']));
    }
    for (const own of [service, databasePod]) services.set(own['metadata']['name'], own['spec']['ports'].map((p: Manifest) => p['port']));
    const reached = [
        [env['GENESYSBRAIN_WATCH_CORE_PODS'], 8080], ['masker-edge', 9443], ['pooler', 6432], ['front', 443], [env['GENESYSBRAIN_WATCH_DATABASE_HOST'], Number(env['GENESYSBRAIN_WATCH_DATABASE_PORT'])],
    ] as const;
    for (const [name, port] of reached) assert.ok(services.get(name as string)?.includes(port), `${name}:${port}`);
    assert.equal(new URL(env['GENESYSBRAIN_WATCH_MASKER_EDGE']).host, 'masker-edge:9443');
    assert.equal(new URL(env['GENESYSBRAIN_WATCH_FRONT']).host, 'front');
    assert.equal(env['GENESYSBRAIN_WATCH_POOLER'], 'pooler:6432');
    // The runtimes' sidecar on the masker's headless Service, which names its pod whatever its ports.
    const edge = base('masker.yaml').find((d) => d['kind'] === 'Service' && d['metadata']['name'] === 'masker-edge') as Manifest;
    assert.equal(edge['spec']['clusterIP'], 'None');
    assert.equal(new URL(env['GENESYSBRAIN_WATCH_RUNTIMES']).host, 'masker-edge:9188');
    // The database's sidecars on a headless Service of the component's own: the database's own carries 5432 alone.
    assert.deepEqual(services.get('database'), [5432]);
    assert.deepEqual([databasePod['spec']['clusterIP'], databasePod['spec']['publishNotReadyAddresses'], databasePod['spec']['selector']], ['None', true, { 'app.kubernetes.io/name': 'database' }]);
    assert.equal(env['GENESYSBRAIN_WATCH_FILLS'], 'database=http://watch-database:9190/');
    const example = readFileSync('deploy/example/watch.env', 'utf8');
    assert.match(example, /^# GENESYSBRAIN_WATCH_COPIES=database=http:\/\/watch-database:9187\/status$/m, 'the copies\' status by the Service that carries its port');
    for (const port of [9187, 9190]) assert.ok(services.get('watch-database')?.includes(port), String(port));
    const named = (watch['env'] as Manifest[]).filter((e) => 'valueFrom' in e).map((e) => [e['name'], e['valueFrom']['configMapKeyRef']['name'], e['valueFrom']['configMapKeyRef']['key']]);
    assert.deepEqual(named, [['CORE_HOST', 'front', 'CORE_HOST'], ['EDGE_HOST', 'front', 'EDGE_HOST'], ['GENESYSBRAIN_OIDC_ISSUER', 'core', 'GENESYSBRAIN_OIDC_ISSUER']]);
});

test('@lesson the runtimes\' sidecar runs as the masker\'s user, its sockets read-only, the masker\'s own containers as they were', () => {
    const masker = base('masker.yaml').find((d) => d['kind'] === 'StatefulSet') as Manifest;
    const withSidecar = patched(masker, manifests('deploy/watch/masker.yaml')[0] as unknown as Manifest[]);
    const containers = withSidecar['spec']['template']['spec']['containers'] as Manifest[];
    assert.deepEqual(containers.slice(0, -1), masker['spec']['template']['spec']['containers']);
    const sidecar = containers.at(-1) as Manifest;
    assert.deepEqual([sidecar['name'], sidecar['command'], sidecar['ports']], ['runtimes', ['node', '/opt/genesysbrain/tools/watch/main.ts', 'runtimes'], [{ name: 'runtimes', containerPort: 9188 }]]);
    assert.deepEqual([sidecar['securityContext']['runAsUser'], sidecar['securityContext']['readOnlyRootFilesystem']], [10002, true]);
    assert.deepEqual(sidecar['volumeMounts'], [{ name: 'runtimes', mountPath: '/run/masker/runtimes', readOnly: true }]);
    const sockets = Object.fromEntries((sidecar['env'] as Manifest[]).map((e) => [e['name'], e['value']]));
    const maskerEnv = Object.fromEntries((containers.find((c) => c['name'] === 'masker')?.['env'] as Manifest[]).map((e) => [e['name'], e['value']]));
    for (const name of ['GENESYSBRAIN_MASKER_NER_SOCKET', 'GENESYSBRAIN_MASKER_JUDGE_SOCKET']) assert.equal(sockets[name], maskerEnv[name], name);
});

test('@lesson the fill\'s sidecar runs as the database\'s user and reads an empty folder of its volume, the database\'s own containers as they were', () => {
    const database = base('database.yaml').find((d) => d['kind'] === 'StatefulSet') as Manifest;
    const withSidecar = patched(database, manifests('deploy/watch/database.yaml')[0] as unknown as Manifest[]);
    const containers = withSidecar['spec']['template']['spec']['containers'] as Manifest[];
    assert.deepEqual(containers.slice(0, -1), database['spec']['template']['spec']['containers']);
    const sidecar = containers.at(-1) as Manifest;
    assert.deepEqual([sidecar['name'], sidecar['command'], sidecar['ports']], ['fill', ['node', '/opt/genesysbrain/tools/watch/main.ts', 'fill'], [{ name: 'fill', containerPort: 9190 }]]);
    assert.deepEqual(sidecar['securityContext'], { runAsUser: 999, runAsGroup: 999, runAsNonRoot: true, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } });
    assert.deepEqual(sidecar['volumeMounts'], [{ name: 'data', mountPath: '/run/watch/fill', subPath: 'watch-fill', readOnly: true }], 'a folder of its own, none of the data\'s files');
    assert.equal(Object.fromEntries((sidecar['env'] as Manifest[]).map((e) => [e['name'], e['value']]))['GENESYSBRAIN_WATCH_FILL_PATH'], '/run/watch/fill');
    assert.ok(database['spec']['volumeClaimTemplates'].some((v: Manifest) => v['metadata']['name'] === 'data'));
});

test('@lesson the watch goes out to each port it reads and 443 alone; the core\'s API and the masker take it in on those ports alone', () => {
    const policies = manifests('deploy/watch/network.yaml');
    const out = policies.find((p) => p['metadata']['name'] === 'watch-out') as Manifest;
    assert.deepEqual(out['spec']['egress'].map((e: Manifest) => [e['to'][0]['podSelector']?.['matchLabels']['app.kubernetes.io/name'] ?? e['to'].map((t: Manifest) => t['ipBlock']['cidr']).join(' '),
        e['ports'].map((p: Manifest) => p['port'])]), [['core-api', [8080]], ['masker', [9443, 9188]], ['database', [5432, 9187, 9190]], ['pooler', [6432]], ['front', [8443]], ['0.0.0.0/0 ::/0', [443]]]);
    const into = policies.filter((p) => p['spec']['policyTypes'][0] === 'Ingress').map((p) => [p['spec']['podSelector']['matchLabels']['app.kubernetes.io/name'],
        p['spec']['ingress'].map((i: Manifest) => [i['from'][0]['podSelector']['matchLabels']['app.kubernetes.io/name'], i['ports'].map((q: Manifest) => q['port'])])]);
    assert.deepEqual(into, [['core-api', [['watch', [8080]]]], ['masker', [['watch', [9443, 9188]]]], ['database', [['watch', [9190]]]]]);
});

test('@lesson the example names each bound and the GPUs\' switch by its setting at its default, left out, in runs of at most five lines past its head; the guide says the switch', () => {
    const example = readFileSync('deploy/example/watch.env', 'utf8');
    for (const [bound, name] of Object.entries(BOUND_NAMES)) assert.match(example, new RegExp(`^# ${name}=${DEFAULT_BOUNDS[bound as keyof typeof BOUND_NAMES]}$`, 'm'), name);
    assert.match(example, new RegExp(`^# ${WATCH_NAMES.gpu}=on$`, 'm'), 'the GPUs read, as the settings read them where none is given');
    assert.match(readFileSync('deploy/README.md', 'utf8'), new RegExp(`\`${WATCH_NAMES.gpu}\` \`on\`, the default; \`off\` where`), 'its values in the guide');
    const lines = example.split('\n');
    let run = 0;
    for (const line of lines.slice(lines.findIndex((l) => !l.startsWith('#')))) {
        run = line.startsWith('#') ? run + 1 : 0;
        assert.ok(run <= 5, line);
    }
});

test('@lesson where a patch gives the watch NVIDIA\'s runtime class, the guide pins it to the masker\'s node, which the base only prefers, or turns its GPUs\' check off', () => {
    // The base: the masker's node preferred, at Kubernetes's highest weight, and no node required.
    assert.deepEqual([pod['affinity'], pod['nodeSelector'], pod['runtimeClassName']], [{ podAffinity: { preferredDuringSchedulingIgnoredDuringExecution: [{ weight: 100,
        podAffinityTerm: { labelSelector: { matchLabels: { 'app.kubernetes.io/name': 'masker' } }, topologyKey: 'kubernetes.io/hostname' } }] } }, undefined, undefined]);
    // The guide's managed cluster: its item that gives the runtime class, read as one line.
    const guide = readFileSync('deploy/README.md', 'utf8');
    const item = guide.slice(guide.indexOf('\n## 1. '), guide.indexOf('\n## 2. ')).split('\n- ').find((i) => i.includes('`runtimeClassName`'))?.replace(/\s+/g, ' ') ?? '';
    for (const [what, words] of [
        ['the runtime class given to the watch', /`runtimeClassName` to the masker's pod and to the watch's/],
        ['the watch pinned there by the same patch', /the same patch pins the watch to the masker's node, by a required node affinity or a `nodeSelector`/],
        ['the base, which pins it nowhere', /\(the base only prefers that node\)/],
        ['or none given and its GPUs\' check off', new RegExp(`or else the watch is given no runtime class and its \`${WATCH_NAMES.gpu}\` is \`off\``)],
    ] as const) assert.match(item, words, what);
});

test('@lesson the guide says each failure the watch says, and of each reason a certificate is refused by what it is and what to do, the certificates\' line of its table naming each', () => {
    const guide = readFileSync('deploy/README.md', 'utf8');
    const section = guide.slice(guide.indexOf('\n## 11. '));
    for (const why of PROBE_FAILURES) assert.ok(section.includes(`\`${why}\``) || section.includes(`\`${why} <n>\``), why);
    const refusals = PROBE_FAILURES.filter((why) => why.startsWith('certificate_'));
    const told = [...section.matchAll(/^\| `(certificate_[a-z_]+)` \| ([^|]+) \| ([^|]+) \|$/gm)];
    assert.deepEqual([told.length > 0, told.map(([, why]) => why).sort()], [true, [...refusals].sort()]);
    const line = section.split('\n').find((l) => l.startsWith('| `front.certificate`')) ?? '';
    assert.deepEqual(refusals.filter((why) => !line.includes(`\`${why}\``)), []);
});

test('@lesson the guide\'s lines for an authority of the installation\'s own give its file to the watch\'s process, its mail on or not, and change nothing else of its pod', () => {
    const kustomization = documentsOf(guideBlock('NODE_EXTRA_CA_CERTS', 'yaml'))[0] as Manifest;
    const [generated, more] = kustomization['configMapGenerator'] as Manifest[];
    const [entry, another] = kustomization['patches'] as Manifest[];
    assert.deepEqual([generated?.['namespace'], generated?.['files'], more, another], ['genesysbrain', ['authorities.pem'], undefined, undefined]);
    assert.deepEqual(entry?.['target'], { group: 'apps', version: 'v1', kind: deployment['kind'], name: deployment['metadata']['name'] });
    const lines = documentsOf(entry?.['patch'])[0] as unknown as Manifest[];
    for (const given of [deployment, patched(deployment, manifests('deploy/alerts/watch.yaml')[0] as unknown as Manifest[])]) {
        const spec = patched(given, lines)['spec']['template']['spec'] as Manifest;
        const process = spec['containers'][0] as Manifest;
        const [env, mount, volume] = [process['env'].pop(), process['volumeMounts'].pop(), spec['volumes'].pop()] as [Manifest, Manifest, Manifest];
        assert.deepEqual([process['name'], env], ['watch', { name: 'NODE_EXTRA_CA_CERTS', value: `${mount['mountPath']}/authorities.pem` }]);
        assert.deepEqual([mount['readOnly'], volume], [true, { name: mount['name'], configMap: { name: generated?.['name'] } }]);
        assert.deepEqual(spec, given['spec']['template']['spec'], 'the rest as it was');
        assert.equal(process['volumeMounts'].some((m: Manifest) => m['mountPath'] === mount['mountPath']) || spec['volumes'].some((v: Manifest) => v['name'] === volume['name']), false);
    }
});
