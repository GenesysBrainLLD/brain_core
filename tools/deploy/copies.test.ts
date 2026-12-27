// The copies' component (deploy/copies), an installation's choice: the database's archive and its sidecar patched onto the base's
// StatefulSet as written, the recipient in its pod and never the key, the sidecar's state folder its own, in memory; to a folder the
// host mounts, the same with it at the place's path, the restore's Job too (deploy/copies-to-folder, deploy/restore-from-folder); its one
// way out 443, to a bucket's store, none to a folder, its sidecar's status reached by the watch alone. An installation that names it not
// -- the example's -- has a database that archives nothing and reaches nothing outside.
//
// @lesson -- red where the base or the example turns the copies on, where a pod of the copies holds the key that reads them, where the
// archive's settings replace the base's own instead of following them, where a folder's copies find no folder at the place's path, where
// the sidecar's state folder is not its own, where the image does not say its build's tag, or where a bucket's installation, or one of
// none, mounts a folder of the host's.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NAMES, placeOf } from '../copies/settings.ts';
import { REPO, built, manifests, patched, type Manifest } from './testing/manifests.ts';

const kinds = (docs: readonly Manifest[]): string[] => docs.map((d) => `${d['kind']}/${d['metadata']?.['name']}`);
const base = manifests('deploy/kubernetes/database.yaml').find((d) => d['kind'] === 'StatefulSet') as Manifest;
const copiesPatch = manifests('deploy/copies/database.yaml')[0] as unknown as Manifest[];
const withCopies = patched(base, copiesPatch);
const containers = (spec: Manifest): Manifest[] => spec['spec']['template']['spec']['containers'];
const container = (spec: Manifest, name: string): Manifest => containers(spec).find((c) => c['name'] === name) as Manifest;
const words = (value: unknown): string => JSON.stringify(value);

test('the base and the example make no copy: the database archives nothing, has no sidecar, and no way out', () => {
    assert.deepEqual(container(base, 'postgres')['args'], ['-c', 'shared_preload_libraries=pg_textsearch', '-c', 'max_connections=200', '-c', 'max_locks_per_transaction=256',
        '-c', 'pg_textsearch.memory_limit=32MB']);
    assert.deepEqual(containers(base).map((c) => c['name']), ['postgres']);
    const example = manifests('deploy/example/kustomization.yaml')[0] as Manifest;
    assert.equal(example['components'], undefined, 'the example names no component');
    assert.equal(words(example).includes('copies'), false);
    const base_ = manifests('deploy/kubernetes/kustomization.yaml')[0] as Manifest;
    assert.equal(base_['components'], undefined);
    assert.equal(manifests('deploy/kubernetes/network.yaml').some((p) => p['metadata']['name'].includes('copies')), false);
});

test('the copies\' component: the archive after the base\'s own settings, every 4 minutes at most, by the copies\' command', () => {
    const component = manifests('deploy/copies/kustomization.yaml')[0] as Manifest;
    assert.deepEqual([component['apiVersion'], component['kind']], ['kustomize.config.k8s.io/v1alpha1', 'Component']);
    assert.deepEqual(component['patches'], [{ path: 'database.yaml', target: { group: 'apps', version: 'v1', kind: 'StatefulSet', name: 'database' } }]);
    const args = container(withCopies, 'postgres')['args'] as string[];
    const own = container(base, 'postgres')['args'] as string[];
    assert.deepEqual(args.slice(0, own.length), own, 'the base\'s settings kept, first');
    assert.deepEqual(args.slice(own.length), ['-c', 'archive_mode=on', '-c', 'archive_command=node /opt/genesysbrain/tools/copies/main.ts archive %p %f', '-c', 'archive_timeout=240']);
    assert.deepEqual(container(withCopies, 'postgres')['envFrom'], [{ configMapRef: { name: 'copies' } }]);
});

test('the copies\' pods hold the recipient, the place\'s credentials and a store\'s authority, each for the database\'s user alone, never the key', () => {
    const spec = withCopies['spec']['template']['spec'];
    const own = spec['initContainers'].find((c: Manifest) => c['name'] === 'copies-own');
    assert.deepEqual(own['command'], ['gb-own', '999', '/run/copies/given', '/run/copies/own', 'recipient', 'credentials?', 'ca?']);
    assert.equal(spec['volumes'].find((v: Manifest) => v['name'] === 'copies-given')['secret']['secretName'], 'copies');
    assert.deepEqual(spec['volumes'].find((v: Manifest) => v['name'] === 'copies-own')['emptyDir'], { medium: 'Memory', sizeLimit: '1Mi' });
    const sidecar = container(withCopies, 'copies');
    assert.deepEqual(sidecar['command'], ['node', '/opt/genesysbrain/tools/copies/main.ts', 'run']);
    assert.deepEqual([sidecar['securityContext']['runAsUser'], sidecar['securityContext']['readOnlyRootFilesystem'], sidecar['securityContext']['allowPrivilegeEscalation']], [999, true, false]);
    assert.deepEqual(sidecar['volumeMounts'].map((m: Manifest) => [m['name'], m['readOnly']]), [['copies-own', true], ['data', true], ['copies-state', undefined]]);
    assert.equal(spec['automountServiceAccountToken'], false);
    // The sidecar's state folder, the one it writes: in memory, where its setting names it, mounted in no other container.
    assert.deepEqual(spec['volumes'].find((v: Manifest) => v['name'] === 'copies-state')['emptyDir'], { medium: 'Memory', sizeLimit: '1Mi' });
    const state = sidecar['volumeMounts'].find((m: Manifest) => m['name'] === 'copies-state');
    assert.deepEqual(sidecar['env'].filter((e: Manifest) => e['name'] === 'GENESYSBRAIN_COPIES_STATE_FOLDER'), [{ name: 'GENESYSBRAIN_COPIES_STATE_FOLDER', value: '/run/copies/state' }]);
    assert.equal(state['mountPath'], '/run/copies/state');
    for (const other of [...containers(withCopies).filter((c) => c['name'] !== 'copies'), ...spec['initContainers']]) assert.doesNotMatch(words(other), /copies-state|STATE_FOLDER/, other['name']);
    for (const text of [words(copiesPatch), words(manifests('deploy/copies/network.yaml'))]) assert.doesNotMatch(text, /KEY_FILE|"key"|copies-restore/);
});

// @lesson -- red with nothing run between the tag's declaration and the version it gives: buildah takes a layer it has by an `ENV`'s words as the
// recipe writes them, and by a `RUN`'s with the arguments' values, so that an image of the same files under another tag would say the first one's.
test('@lesson the database\'s image says its own version, the tag its build gives, empty where it gives none: declared after every layer a tag must not change, and before a step that is run, by which each tag has a layer of its own', () => {
    const instructions = readFileSync(join(REPO, 'tools/db/postgres.Dockerfile'), 'utf8').split('\n').filter((line) => /^[A-Z]+ /.test(line));
    const [declared, run, given] = instructions.slice(-3) as [string, string, string];
    assert.deepEqual([declared, run.split(' ')[0], given], ['ARG GENESYSBRAIN_VERSION=', 'RUN', 'ENV GENESYSBRAIN_VERSION=${GENESYSBRAIN_VERSION}']);
    assert.equal(instructions.filter((line) => line.includes('GENESYSBRAIN_VERSION')).length, 2);
});

test('the copies\' ways: the database out to 443 alone, and its sidecar\'s status reached by the watch alone', () => {
    const policies = manifests('deploy/copies/network.yaml');
    assert.deepEqual(kinds(policies), ['NetworkPolicy/database-copies-out', 'NetworkPolicy/database-copies-status']);
    assert.deepEqual(policies[0]?.['spec']['egress'], [{ to: [{ ipBlock: { cidr: '0.0.0.0/0' } }, { ipBlock: { cidr: '::/0' } }], ports: [{ port: 443 }] }]);
    assert.deepEqual(policies[1]?.['spec']['ingress'], [{ from: [{ podSelector: { matchLabels: { 'app.kubernetes.io/name': 'watch' } } }], ports: [{ port: 9187 }] }]);
});

test('the copies to a folder: the host\'s folder at the place\'s path in the archive\'s container and the sidecar, and read-only in the restore\'s Job, none of them going out to a store; a bucket\'s installation, or one of none, mounts no folder', () => {
    const [place, host] = ['/test/copies-place', '/test/host/copies'];
    const settings = (data: Manifest): Manifest => ({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'copies', namespace: 'genesysbrain' }, data });
    const folder = settings({ [NAMES.place]: place, GENESYSBRAIN_COPIES_HOST_FOLDER: host, [NAMES.recipient]: '/run/copies/own/recipient' });
    const bucket = settings({ [NAMES.place]: 's3://test-bucket/copies/', [NAMES.endpoint]: 'https://s3.test.example/', [NAMES.region]: 'test-1' });
    // The base's StatefulSet as the base's kustomization builds it, in the product's namespace, under the installation's components.
    const database = { ...base, metadata: { ...base['metadata'], namespace: (manifests('deploy/kubernetes/kustomization.yaml')[0] as Manifest)['namespace'] } };
    const statefulSet = (objects: readonly Manifest[]): Manifest => objects.find((o) => o['kind'] === 'StatefulSet') as Manifest;
    const policies = (objects: readonly Manifest[]): string[] => kinds(objects.filter((o) => o['kind'] === 'NetworkPolicy'));
    const withBucket = built([database, bucket], 'deploy/copies');
    assert.deepEqual(statefulSet(withBucket), { ...withCopies, metadata: database['metadata'] }, 'the bucket\'s, as the lessons above read it');

    const withFolder = built([database, folder], 'deploy/copies-to-folder');
    const mounted = statefulSet(withFolder);
    assert.equal(placeOf({ [NAMES.place]: place }).where, place, 'the folder the copies read the setting as');
    for (const name of ['postgres', 'copies']) {
        const mounts = container(mounted, name)['volumeMounts'] as Manifest[];
        assert.deepEqual([mounts.slice(0, -1), mounts.at(-1)], [container(withCopies, name)['volumeMounts'], { name: 'copies-place', mountPath: place }], `${name}: written there`);
    }
    const volumes = mounted['spec']['template']['spec']['volumes'] as Manifest[];
    assert.deepEqual(volumes.at(-1), { name: 'copies-place', hostPath: { path: host, type: 'Directory' } }, 'the host\'s folder, never made');
    const unmounted = structuredClone(mounted);
    for (const name of ['postgres', 'copies']) container(unmounted, name)['volumeMounts'].pop();
    unmounted['spec']['template']['spec']['volumes'].pop();
    assert.deepEqual(unmounted, statefulSet(withBucket), 'all else as the bucket\'s');
    assert.deepEqual([policies(withBucket), policies(withFolder)], [['NetworkPolicy/database-copies-out', 'NetworkPolicy/database-copies-status'], ['NetworkPolicy/database-copies-status']]);
    // Named after the watch, its sidecar beside the database before the copies' own: each container takes the folder by its name.
    const watched = statefulSet(built(built([database, folder], 'deploy/watch'), 'deploy/copies-to-folder'));
    assert.deepEqual(containers(watched).filter((c) => words(c).includes('copies-place')).map((c) => c['name']), ['postgres', 'copies']);

    const job = (objects: readonly Manifest[]): Manifest => objects.find((o) => o['kind'] === 'Job') as Manifest;
    const restoreOut = (objects: readonly Manifest[]): Manifest[][] => objects.find((o) => o['metadata']['name'] === 'restore-out')?.['spec']['egress'].map((e: Manifest) => e['ports']);
    const restoring = built([bucket], 'deploy/restore');
    const fromFolder = built([folder], 'deploy/restore-from-folder');
    const pod = job(fromFolder)['spec']['template']['spec'];
    assert.deepEqual(pod['containers'][0]['volumeMounts'].at(-1), { name: 'copies-place', mountPath: place, readOnly: true }, 'the restore writes nothing there');
    assert.deepEqual(pod['volumes'].at(-1), { name: 'copies-place', hostPath: { path: host, type: 'Directory' } });
    const asWritten = structuredClone(job(fromFolder));
    asWritten['spec']['template']['spec']['containers'][0]['volumeMounts'].pop();
    asWritten['spec']['template']['spec']['volumes'].pop();
    assert.deepEqual(asWritten, job(restoring), 'all else as the bucket\'s restore');
    assert.deepEqual([restoreOut(restoring), restoreOut(fromFolder)], [[[{ port: 5432 }], [{ port: 443 }]], [[{ port: 5432 }]]], 'the database\'s way alone');
    const otherRule = manifests('deploy/restore/network.yaml')[0] as Manifest;
    otherRule['spec']['egress'][1]['ports'] = [{ port: 9000 }];
    assert.throws(() => patched(otherRule, manifests('deploy/restore-from-folder/network.yaml')[0] as unknown as Manifest[]), /the test does not hold/, 'a rule but the store\'s, kept');

    for (const [name, objects] of [['the base', [database]], ['the bucket\'s', withBucket], ['the bucket\'s restore', restoring]] as const) {
        assert.doesNotMatch(words(objects), /hostPath|copies-place/, name);
    }
});
