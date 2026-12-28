// The database's shared memory, where pg_textsearch keeps the words just written of each Space searched: where it ends, a search is refused or
// the server stops. So the base gives the server's container a volume in memory at /dev/shm, and the extension a limit under that size; the
// image ./tools/db-up runs has as much; and the guide's patch raises the volume's size alone, whatever components an installation names, or
// gives the container one, on the base of a release up to 1.0.2, which has none.
//
// @lesson -- red where the volume goes, where it is no volume in memory or has no size, where the server's container mounts it at another path
// or not at all, where the extension has no limit or one that outgrows the volume, where ./tools/db-up's image has another size or limit, or
// where the guide's patch gives no larger size, changes anything else of the pod, looks for the volume by its place among the pod's, or
// leaves an older base with none.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentsOf } from '../copies/yaml.ts';
import { guideBlock } from './testing/guide.ts';
import { built, manifests, merged, type Manifest } from './testing/manifests.ts';

const base = manifests('deploy/kubernetes/database.yaml').find((d) => d['kind'] === 'StatefulSet') as Manifest;
const podOf = (database: Manifest): Manifest => database['spec']['template']['spec'];
const serverOf = (database: Manifest): Manifest => (podOf(database)['containers'] as Manifest[]).find((c) => c['name'] === 'postgres') as Manifest;
const volumeOf = (database: Manifest): Manifest => (podOf(database)['volumes'] as Manifest[]).find((v) => v['name'] === 'shm') as Manifest;

/** A size in bytes, as Kubernetes writes one (`512Mi`), Docker (`512m`) or Postgres (`32MB`), each of 1,024s; NaN where it is none of these. */
function bytesOf(size: unknown): number {
    const [, count, unit] = /^(\d+)(Mi|Gi|m|g|kB|MB|GB)$/.exec(String(size)) ?? [];
    return Number(count) * 1024 ** ({ kB: 1, Mi: 2, m: 2, MB: 2, Gi: 3, g: 3, GB: 3 }[unit as 'Mi'] ?? NaN);
}

/** The extension's limit among a server's arguments: the last given, which Postgres takes. */
const limitIn = (args: readonly string[]): number =>
    bytesOf(args.filter((_, i) => args[i - 1] === '-c').map((arg) => /^pg_textsearch\.memory_limit=(.+)$/.exec(arg)?.[1]).filter((size) => size !== undefined).at(-1));

/** The shared memory a database's pod gives its server, and the extension's limit there, in bytes: NaN for what is not given. */
function sharedMemoryOf(database: Manifest): { readonly size: number; readonly limit: number } {
    const mount = (serverOf(database)['volumeMounts'] as Manifest[]).find((m) => m['mountPath'] === '/dev/shm' && m['readOnly'] !== true);
    const volume = (podOf(database)['volumes'] as Manifest[]).find((v) => mount !== undefined && v['name'] === mount['name']);
    return { size: volume?.['emptyDir']?.['medium'] === 'Memory' ? bytesOf(volume['emptyDir']['sizeLimit']) : NaN, limit: limitIn(serverOf(database)['args']) };
}

test('the base gives the database\'s server 512 MiB of shared memory, a volume in memory at /dev/shm, and the extension a limit of 32 MB; without either, elsewhere, or with a limit that outgrows it, the limit holds nothing', () => {
    const holds = ({ size, limit }: ReturnType<typeof sharedMemoryOf>): boolean => limit > 0 && limit < size;
    assert.deepEqual(sharedMemoryOf(base), { size: 512 * 1024 ** 2, limit: 32 * 1024 ** 2 });
    assert.equal(holds(sharedMemoryOf(base)), true);
    const changed = (change: (database: Manifest) => void): boolean => { const copy = structuredClone(base); change(copy); return holds(sharedMemoryOf(copy)); };
    const mountOf = (database: Manifest): Manifest => (serverOf(database)['volumeMounts'] as Manifest[]).find((m) => m['name'] === 'shm') as Manifest;
    assert.deepEqual([
        changed((d) => { podOf(d)['volumes'] = (podOf(d)['volumes'] as Manifest[]).filter((v) => v['name'] !== 'shm'); }),
        changed((d) => { volumeOf(d)['emptyDir'] = {}; }),
        changed((d) => { volumeOf(d)['emptyDir'] = { medium: 'Memory' }; }),
        changed((d) => { mountOf(d)['mountPath'] = '/run/shm'; }),
        changed((d) => { serverOf(d)['volumeMounts'] = (serverOf(d)['volumeMounts'] as Manifest[]).filter((m) => m['name'] !== 'shm'); }),
        changed((d) => { serverOf(d)['args'] = (serverOf(d)['args'] as string[]).slice(0, -2); }),
        changed((d) => { serverOf(d)['args'] = [...serverOf(d)['args'], '-c', 'pg_textsearch.memory_limit=1GB']; }),
    ], Array.from({ length: 7 }, () => false), 'the controls');
});

test('the image ./tools/db-up runs has the shared memory the deploy gives, and the same limit', () => {
    const [compose] = manifests('tools/db/compose.yml') as [Manifest];
    const postgres = compose['services']['postgres'] as Manifest;
    assert.deepEqual({ size: bytesOf(postgres['shm_size']), limit: limitIn(postgres['command']) }, sharedMemoryOf(base));
});

// A volume's place among the pod's moves with the components that an installation names: the patch is held under two orders of them.
test('the guide\'s patch gives the server more shared memory and changes nothing else of its pod, on the base and with every component of the database\'s, in whatever order the pod\'s volumes stand; and on a base with no such volume, one', () => {
    const [{ patches }] = documentsOf(guideBlock('name: shm', 'yaml')) as [Manifest];
    assert.equal(patches.length, 1);
    const [{ target, patch }] = patches as [Manifest];
    assert.deepEqual(target, { group: 'apps', version: 'v1', kind: 'StatefulSet', name: 'database' });
    const [change] = documentsOf(patch) as [Manifest];
    assert.equal(Array.isArray(change), false, 'the volume by its name, never by its place, as a JSON patch finds it');
    const namespace = 'genesysbrain';
    const database = { ...base, metadata: { ...base['metadata'], namespace } };
    const copies = { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'copies', namespace }, data: { GENESYSBRAIN_COPIES_PLACE: '/test/copies-place', GENESYSBRAIN_COPIES_HOST_FOLDER: '/test/host/copies' } };
    const turned = (made: Manifest): Manifest => { const copy = structuredClone(made); podOf(copy)['volumes'].reverse(); return copy; };
    for (const components of [[], ['deploy/watch'], ['deploy/copies'], ['deploy/copies-to-folder'], ['deploy/watch', 'deploy/copies-to-folder']]) {
        const made = components.reduce((objects: Manifest[], folder) => built(objects, folder), [database, copies]).find((o) => o['kind'] === 'StatefulSet' && o['metadata']['name'] === 'database') as Manifest;
        for (const [order, pod] of [['as built', made], ['the other way round', turned(made)]] as const) {
            const said = `${components.join(', ') || 'the base alone'}, ${order}`;
            const larger = structuredClone(merged(pod, change)) as Manifest;
            assert.ok(sharedMemoryOf(larger).size > sharedMemoryOf(pod).size, said);
            volumeOf(larger)['emptyDir']['sizeLimit'] = volumeOf(pod)['emptyDir']['sizeLimit'];
            assert.deepEqual(larger, pod, `${said}: its size alone`);
        }
    }
    const older = structuredClone(base);
    podOf(older)['volumes'] = (podOf(older)['volumes'] as Manifest[]).filter((v) => v['name'] !== 'shm');
    serverOf(older)['volumeMounts'] = (serverOf(older)['volumeMounts'] as Manifest[]).filter((m) => m['name'] !== 'shm');
    assert.deepEqual([sharedMemoryOf(older).size, sharedMemoryOf(merged(older, change) as Manifest).size], [NaN, 2 ** 30]);
});
