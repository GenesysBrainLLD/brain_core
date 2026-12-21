// What the final check finds of a rehearsal on a cluster (left.ts), on lists as a cluster gives them: the settings that held the counter's
// address under names that say nothing, and each revision that names them; each way an object says the rehearsal's name, and each way one
// names a ConfigMap or a Secret, alone; a revision that names what is gone; and the command, over a `kubectl` of the lesson's own, which
// asks nothing but gets and never a Secret's contents. Every name is the lesson's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testIdentity } from '../../packages/masker-wire/src/testing/certificates.ts';
import { leftOf } from './left.ts';
import { REPO, manifests } from './testing/manifests.ts';

type Json = Record<string, unknown>;

/** A pod's template whose container takes its settings from a ConfigMap, and its file from another where it has one. */
const template = (settings: string, file?: string): Json => ({
    spec: { containers: [{ name: 'c', envFrom: [{ configMapRef: { name: settings } }] }], ...(file === undefined ? {} : { volumes: [{ name: 'file', configMap: { name: file } }] }) },
});
const object = (kind: string, name: string, rest: Json = {}): Json => ({ kind, metadata: { name }, ...rest });
const workload = (kind: string, name: string, ...held: [string, string?]): Json => object(kind, name, { spec: { template: template(...held) } });
const revision = (name: string, settings: string): Json => object('ControllerRevision', name, { data: { spec: { template: { $patch: 'replace', ...template(settings) } } }, revision: 2 });
const settings = (name: string, address: string): Json => object('ConfigMap', name, { data: { OPENAI_BASE_URL: address, MODEL: 'a-model' } });

const PROVIDER = 'https://api.openai.com/v1';
const COUNTER = 'https://rehearsal-counter.genesysbrain.svc.cluster.local:8443/v1';

/** An installation as it runs, each workload with the revision it runs and one from before. */
const INSTALLATION: readonly Json[] = [
    settings('core-aaaaaaaaaa', PROVIDER), settings('masker-aaaaaaaaaa', PROVIDER), object('ConfigMap', 'front-config-aaaaaaaaaa', { data: { 'front.cfg': 'backend api\n' } }),
    workload('Deployment', 'core-api', 'core-aaaaaaaaaa'), workload('Deployment', 'core-worker', 'core-aaaaaaaaaa'), workload('StatefulSet', 'masker', 'masker-aaaaaaaaaa'),
    workload('Deployment', 'front', 'core-aaaaaaaaaa', 'front-config-aaaaaaaaaa'),
    workload('ReplicaSet', 'core-api-1111111111', 'core-aaaaaaaaaa'), workload('ReplicaSet', 'core-worker-1111111111', 'core-aaaaaaaaaa'),
    workload('ReplicaSet', 'front-1111111111', 'core-aaaaaaaaaa', 'front-config-aaaaaaaaaa'), revision('masker-1111111111', 'masker-aaaaaaaaaa'),
];
/** What a rehearsal whose counter's address was written into the installation's own settings leaves under names that say nothing of it. */
const SETTINGS_LEFT: readonly Json[] = [
    settings('core-bbbbbbbbbb', COUNTER), settings('masker-bbbbbbbbbb', COUNTER),
    object('ConfigMap', 'front-config-bbbbbbbbbb', { data: { 'front.cfg': 'backend document\n  server s rehearsal-counter:8080\n' } }),
];
const REVISIONS_LEFT: readonly Json[] = [
    workload('ReplicaSet', 'core-api-2222222222', 'core-bbbbbbbbbb'), workload('ReplicaSet', 'core-worker-2222222222', 'core-bbbbbbbbbb'),
    workload('ReplicaSet', 'front-2222222222', 'core-aaaaaaaaaa', 'front-config-bbbbbbbbbb'), revision('masker-2222222222', 'masker-bbbbbbbbbb'),
];

/** The objects found, by their names alone. */
const names = (objects: readonly Json[], secrets: Parameters<typeof leftOf>[1] = []): string[] => leftOf(objects, secrets).left.map((l) => l.object);

// @lesson -- red with the objects' names and labels read alone: three ConfigMaps that hold the counter's address and the four revisions
// that name them say nothing of the rehearsal in either.
test('the settings a rehearsal wrote its counter into, whatever their names, and every revision that names them, are what is left of it; an installation it never touched has nothing', () => {
    assert.deepEqual(leftOf(INSTALLATION, []), { left: [], untold: [] });
    assert.deepEqual(leftOf([...INSTALLATION, ...SETTINGS_LEFT, ...REVISIONS_LEFT], []), {
        left: [
            { object: 'configmap/core-bbbbbbbbbb', why: 'says "rehearsal" at data.OPENAI_BASE_URL' },
            { object: 'configmap/front-config-bbbbbbbbbb', why: 'says "rehearsal" at data.front.cfg' },
            { object: 'configmap/masker-bbbbbbbbbb', why: 'says "rehearsal" at data.OPENAI_BASE_URL' },
            { object: 'controllerrevision/masker-2222222222', why: 'names configmap/masker-bbbbbbbbbb' },
            { object: 'replicaset/core-api-2222222222', why: 'names configmap/core-bbbbbbbbbb' },
            { object: 'replicaset/core-worker-2222222222', why: 'names configmap/core-bbbbbbbbbb' },
            { object: 'replicaset/front-2222222222', why: 'names configmap/front-config-bbbbbbbbbb' },
        ],
        untold: [],
    });
    assert.deepEqual(names([...INSTALLATION, ...SETTINGS_LEFT]), ['configmap/core-bbbbbbbbbb', 'configmap/front-config-bbbbbbbbbb', 'configmap/masker-bbbbbbbbbb'], 'the revisions gone, their settings');
});

test('with the settings gone first, each revision that named them is told apart: what it ran with, nothing says any more; one that may do without what it names is not', () => {
    const { left, untold } = leftOf([...INSTALLATION, ...REVISIONS_LEFT], []);
    assert.deepEqual(left, []);
    assert.deepEqual(untold.map((u) => `${u.object} ${u.names}`).sort(), [
        'controllerrevision/masker-2222222222 configmap/masker-bbbbbbbbbb', 'replicaset/core-api-2222222222 configmap/core-bbbbbbbbbb',
        'replicaset/core-worker-2222222222 configmap/core-bbbbbbbbbb', 'replicaset/front-2222222222 configmap/front-config-bbbbbbbbbb',
    ]);
    const optional = object('ReplicaSet', 'a', { spec: { template: { spec: { containers: [{ envFrom: [{ secretRef: { name: 'none', optional: true } }] }], volumes: [{ secret: { secretName: 'none', optional: true } }] } } } });
    assert.deepEqual(leftOf([optional], []).untold, [], 'optional, and missing');
    assert.deepEqual(leftOf([object('ReplicaSet', 'a', { spec: { template: { spec: { imagePullSecrets: [{ name: 'pull' }] } } } })], [{ name: 'pull', labels: '<none>' }]).untold, [], 'a Secret that is there');
    assert.deepEqual(leftOf([object('Ingress', 'a', { spec: { tls: [{ secretName: 'not-issued-yet' }] } })], []).untold, [], 'an object that is no revision');
});

test('an object is found by any place that says the rehearsal\'s name: its own name, a label, an annotation, a setting\'s name or its value, a file\'s text, bytes or certificate; the place said, never what it holds', () => {
    const says: ReadonlyArray<readonly [Json, string]> = [
        [object('Service', 'rehearsal-counter'), 'metadata.name'],
        [{ kind: 'NetworkPolicy', metadata: { name: 'a', labels: { 'genesysbrain/rehearsal': 'true' } } }, 'metadata.labels.genesysbrain/rehearsal'],
        [{ kind: 'Deployment', metadata: { name: 'a', annotations: { note: 'For a Rehearsal' } } }, 'metadata.annotations.note'],
        [object('Pod', 'a', { spec: { containers: [{ name: 'api', env: [{ name: 'OPENAI_BASE_URL', value: 'https://rehearsal-counter:8443/core' }] }] } }), 'spec.containers[api].env[OPENAI_BASE_URL].value'],
        [object('ConfigMap', 'a', { data: { REHEARSAL: 'x' } }), 'data.REHEARSAL'],
        [object('ConfigMap', 'a', { binaryData: { 'a.bin': Buffer.from('\0rehearsal-counter\0').toString('base64') } }), 'binaryData.a.bin'],
        [object('ConfigMap', 'a', { data: { 'authorities.pem': ['another', 'rehearsal-counter'].map((commonName) => testIdentity({ commonName }).certificate).join('') } }), 'data.authorities.pem'],
    ];
    for (const [found, where] of says) {
        assert.deepEqual(leftOf([...INSTALLATION, found], []).left, [{ object: `${String(found['kind']).toLowerCase()}/${String((found['metadata'] as Json)['name'])}`, why: `says "rehearsal" at ${where}` }], where);
    }
    const three = leftOf([object('ConfigMap', 'a', { data: { a: 'rehearsal', b: 'rehearsal', c: 'rehearsal', d: 'rehearsal', e: 'no' } })], []);
    assert.deepEqual(three.left, [{ object: 'configmap/a', why: 'says "rehearsal" at data.a, data.b, data.c and 1 places more' }]);
});

test('the record of who wrote which member of an object says nothing of what it holds now: a workload the rehearsal changed and the installation took back is the installation\'s', () => {
    const managed = { managedFields: [{ manager: 'kubectl', fieldsV1: { 'f:spec': { 'f:volumes': { 'k:{"name":"rehearsal-trust"}': {} } } } }] };
    assert.deepEqual(names([{ kind: 'Deployment', metadata: { name: 'core-api', ...managed } }]), []);
});

test('an object is found by any way it names a ConfigMap or a Secret of the rehearsal\'s, in any kind that runs pods, kept ones among them; by none that names another', () => {
    const ways: ReadonlyArray<readonly [string, (name: string) => Json]> = [
        ['its environment whole', (name) => ({ containers: [{ envFrom: [{ configMapRef: { name } }] }] })],
        ['one setting', (name) => ({ containers: [{ env: [{ name: 'A', valueFrom: { configMapKeyRef: { name, key: 'a' } } }] }] })],
        ['a volume', (name) => ({ volumes: [{ name: 'v', configMap: { name } }] })],
        ['a projected volume', (name) => ({ volumes: [{ name: 'v', projected: { sources: [{ downwardAPI: {} }, { configMap: { name } }] } }] })],
        ['a step of its start', (name) => ({ initContainers: [{ envFrom: [{ configMapRef: { name } }] }] })],
    ];
    const secretWays: ReadonlyArray<readonly [string, (name: string) => Json]> = [
        ['its environment whole', (name) => ({ containers: [{ envFrom: [{ secretRef: { name } }] }] })],
        ['one setting', (name) => ({ containers: [{ env: [{ name: 'A', valueFrom: { secretKeyRef: { name, key: 'a' } } }] }] })],
        ['a volume', (secretName) => ({ volumes: [{ name: 'v', secret: { secretName } }] })],
        ['a projected volume', (name) => ({ volumes: [{ name: 'v', projected: { sources: [{ secret: { name } }] } }] })],
        ['a registry\'s key', (name) => ({ imagePullSecrets: [{ name }] })],
    ];
    const kinds: ReadonlyArray<readonly [string, (spec: Json) => Json]> = [
        ...['Deployment', 'ReplicaSet', 'StatefulSet', 'DaemonSet', 'Job'].map((kind) => [kind, (spec: Json) => object(kind, 'a', { spec: { template: { spec } } })] as const),
        ['Pod', (spec) => object('Pod', 'a', { spec })], ['CronJob', (spec) => object('CronJob', 'a', { spec: { jobTemplate: { spec: { template: { spec } } } } })],
        ['ControllerRevision', (spec) => object('ControllerRevision', 'a', { data: { spec: { template: { spec } } } })],
    ];
    const whyOf = (found: ReturnType<typeof leftOf>, kind: string) => found.left.find((l) => l.object === `${kind.toLowerCase()}/a`)?.why;
    const counter = settings('core-bbbbbbbbbb', COUNTER);
    const secrets = [{ name: 'core-bbbbbbbbbb', labels: 'genesysbrain/rehearsal=true' }, { name: 'core-cccccccccc', labels: '<none>' }];
    for (const [kind, of] of kinds) {
        for (const [way, spec] of ways) {
            assert.equal(whyOf(leftOf([settings('core-aaaaaaaaaa', PROVIDER), counter, of(spec('core-bbbbbbbbbb'))], []), kind), 'names configmap/core-bbbbbbbbbb', `${kind}, ${way}`);
            assert.deepEqual(names([settings('core-aaaaaaaaaa', PROVIDER), counter, of(spec('core-aaaaaaaaaa'))]), ['configmap/core-bbbbbbbbbb'], `${kind}, ${way}: another`);
        }
        for (const [way, spec] of secretWays) {
            assert.equal(whyOf(leftOf([of(spec('core-bbbbbbbbbb'))], secrets), kind), 'names secret/core-bbbbbbbbbb', `${kind}, ${way}`);
            assert.deepEqual(names([of(spec('core-cccccccccc'))], secrets), ['secret/core-bbbbbbbbbb'], `${kind}, ${way}: another`);
        }
    }
    assert.deepEqual(names([counter, object('Pod', 'a', { spec: { volumes: [{ secret: { secretName: 'core-bbbbbbbbbb' } }] } })], [{ name: 'core-bbbbbbbbbb', labels: '<none>' }]), ['configmap/core-bbbbbbbbbb'], 'a Secret of a found ConfigMap\'s name is another object');
});

test('a Secret is the rehearsal\'s by its name or by a label', () => {
    const secrets = [{ name: 'rehearsal-counter-aaaaaaaaaa', labels: '<none>' }, { name: 'b', labels: 'a=b,genesysbrain/rehearsal=true' }, { name: 'core-aaaaaaaaaa', labels: '<none>' }];
    assert.deepEqual(leftOf([], secrets).left, ['b', 'rehearsal-counter-aaaaaaaaaa'].map((name) => ({ object: `secret/${name}`, why: 'says "rehearsal" in its name or its labels' })));
});

test('nothing of the base\'s own manifests, its generated files or an installation\'s example settings says the rehearsal\'s name: what the check finds is never the installation\'s', () => {
    const base = readdirSync(join(REPO, 'deploy/kubernetes')).filter((f) => f.endsWith('.yaml') && f !== 'kustomization.yaml').flatMap((f) => manifests(`deploy/kubernetes/${f}`));
    const files = ['deploy/kubernetes/pooler.ini', 'deploy/kubernetes/front.cfg', ...['core', 'masker', 'front'].map((f) => `deploy/example/${f}.env`)];
    assert.ok(base.length > 20, 'the base\'s objects, read');
    assert.deepEqual(names([...base, ...files.map((f) => object('ConfigMap', f, { data: { file: readFileSync(join(REPO, f), 'utf8') } }))]), []);
});

/** A `kubectl` first on the command's PATH, which answers its gets from files, or ends with `fails`, and keeps each line it was given. */
function cluster(t: TestContext, objects: readonly Json[], secretsTable: string, fails = ''): { run(...args: string[]): { status: number | null; stdout: string; stderr: string }; asked(): string[] } {
    const dir = mkdtempSync(join(tmpdir(), 'rehearsal-left-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'kinds'), ['configmaps', 'secrets', 'events', 'pods', 'deployments.apps', 'controllerrevisions.apps', 'events.events.k8s.io', 'pods.metrics.k8s.io'].join('\n'));
    writeFileSync(join(dir, 'objects'), JSON.stringify({ kind: 'List', items: objects }));
    writeFileSync(join(dir, 'secrets'), secretsTable);
    writeFileSync(join(dir, 'kubectl'), `#!/bin/sh
printf '%s\\n' "$*" >> '${dir}/asked'
case "$*" in ${fails === '' ? '' : `*' ${fails}'*) echo 'The connection was refused' >&2; exit 1 ;;`}
  *' api-resources '*) cat '${dir}/kinds' ;;
  *' get secrets '*) cat '${dir}/secrets' ;;
  *' get '*' --output=json') cat '${dir}/objects' ;;
esac
`, { mode: 0o755 });
    return {
        run: (...args) => spawnSync(join(REPO, 'tools/rehearsal-left'), args, { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env['PATH'] ?? ''}` } }),
        asked: () => readFileSync(join(dir, 'asked'), 'utf8').trim().split('\n'),
    };
}

// @lesson -- red with the Secrets listed as every other kind is: their contents would leave the cluster to be searched, and stand in a
// process of the operator's.
test('the command asks the cluster nothing but what it lists, a Secret by the table of its name and its labels alone, and exits 0 where nothing is left', (t) => {
    const at = cluster(t, INSTALLATION, 'core-dddddddddd   Opaque   9   3d   <none>\nmasker-dddddddddd   Opaque   8   3d   app.kubernetes.io/name=masker\n');
    const run = at.run('a-context');
    assert.deepEqual([run.status, run.stderr], [0, '']);
    assert.equal(run.stdout, `nothing of a rehearsal is left in genesysbrain: ${INSTALLATION.length} objects read, and 2 Secrets by their names and labels\n`);
    assert.deepEqual(at.asked(), [
        '--context=a-context api-resources --namespaced --verbs=list --output=name',
        '--context=a-context --namespace=genesysbrain get configmaps,pods,deployments.apps,controllerrevisions.apps --output=json',
        '--context=a-context --namespace=genesysbrain get secrets --no-headers --show-labels',
    ]);
});

test('the command exits 1 where anything is left, each on a line with why, or where a revision names what is gone; in the namespace it is given', (t) => {
    const at = cluster(t, [...INSTALLATION, ...SETTINGS_LEFT, ...REVISIONS_LEFT, workload('ReplicaSet', 'core-api-3333333333', 'core-cccccccccc')], 'rehearsal-counter-dddddddddd   Opaque   2   1h   genesysbrain/rehearsal=true\n');
    const run = at.run('a-context', 'another');
    assert.deepEqual([run.status, run.stderr], [1, '']);
    const lines = run.stdout.trim().split('\n');
    assert.deepEqual(lines.map((line) => line.split(' ').slice(0, 3).join(' ').replace(/^(left: \S+).*/, '$1')), [
        'left: configmap/core-bbbbbbbbbb', 'left: configmap/front-config-bbbbbbbbbb', 'left: configmap/masker-bbbbbbbbbb', 'left: controllerrevision/masker-2222222222', 'left: replicaset/core-api-2222222222',
        'left: replicaset/core-worker-2222222222', 'left: replicaset/front-2222222222', 'left: secret/rehearsal-counter-dddddddddd', 'not told: replicaset/core-api-3333333333', '8 objects of',
    ]);
    assert.equal(lines.at(-2), 'not told: replicaset/core-api-3333333333 names configmap/core-cccccccccc, which is not there');
    assert.match(String(lines.at(-1)), /^8 objects of a rehearsal's are left, and 1 revisions' names not told, in another: /);
    assert.match(at.asked()[1] ?? '', / --namespace=another get /);
    const untold = cluster(t, [...INSTALLATION, ...REVISIONS_LEFT], '');
    assert.equal(untold.run('a-context').status, 1, 'the settings gone, their revisions kept: nothing is found, and nothing says they are clean');
    for (const [objects, secrets, said] of [
        [[...INSTALLATION, settings('core-bbbbbbbbbb', COUNTER)], '', 'left: configmap/core-bbbbbbbbbb says "rehearsal" at data.OPENAI_BASE_URL'],
        [INSTALLATION, 'core-dddddddddd   Opaque   9   3d   <none>\ntls-dddddddddd   Opaque   2   1h   a=b,genesysbrain/rehearsal=true\n', 'left: secret/tls-dddddddddd says "rehearsal" in its name or its labels'],
    ] as const) {
        const { status, stdout } = cluster(t, objects, secrets).run('a-context');
        const [first, last] = stdout.trim().split('\n');
        assert.deepEqual([status, first, last?.split(' in ')[0]], [1, said, "1 objects of a rehearsal's are left, and 0 revisions' names not told,"], 'one thing left, by one thing it says, and every revision told');
    }
});

test('the command exits 2, and says nothing is clean, where the cluster did not answer, where the namespace holds nothing, and on a line it does not take', (t) => {
    for (const fails of ['api-resources', 'get configmaps', 'get secrets']) {
        const run = cluster(t, INSTALLATION, '', fails).run('a-context');
        assert.deepEqual([run.status, run.stdout, run.stderr], [2, '', 'kubectl ended with 1: The connection was refused\n'], fails);
    }
    const empty = cluster(t, [], '').run('a-context', 'a-name-mistaken');
    assert.deepEqual([empty.status, empty.stdout, empty.stderr], [2, '', 'no object was listed in a-name-mistaken\n']);
    for (const args of [[], ['a', 'b', 'c']]) {
        const run = cluster(t, INSTALLATION, '').run(...args);
        assert.deepEqual([run.status, run.stdout, run.stderr], [2, '', 'usage: tools/rehearsal-left <kubectl context> [<namespace>]\n']);
    }
});
