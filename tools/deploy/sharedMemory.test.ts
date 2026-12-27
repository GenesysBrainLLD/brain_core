// The database's shared memory, where pg_textsearch keeps the words just written of each Space searched: where it ends, a search is refused or
// the server stops. So the base gives the server's container a volume in memory at /dev/shm, and the extension a limit under that size; the
// image ./tools/db-up runs has as much; and the example's component gives twice the two together, whatever components an installation names.
//
// @lesson -- red where the volume goes, where it is no volume in memory or has no size, where the server's container mounts it at another path
// or not at all, where the extension has no limit or one that outgrows the volume, where ./tools/db-up's image has another size or limit, or
// where the example's component leaves one of the two as it was, gives a limit past the volume it gives, or names that volume by its place
// among the pod's, which another component changes, and where the guide names no such component.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { documentsOf } from '../copies/yaml.ts';
import { REPO, built, manifests, merged, patched, type Manifest } from './testing/manifests.ts';

const base = manifests('deploy/kubernetes/database.yaml').find((d) => d['kind'] === 'StatefulSet') as Manifest;
const podOf = (database: Manifest): Manifest => database['spec']['template']['spec'];
const serverOf = (database: Manifest): Manifest => (podOf(database)['containers'] as Manifest[]).find((c) => c['name'] === 'postgres') as Manifest;

/** A size in bytes, as Kubernetes writes one (`256Mi`), Docker (`256m`) or Postgres (`32MB`), each of 1,024s; NaN where it is none of these. */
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

/** Whether the server has room for all that the limit lets the extension keep: it counts less than it takes, and 40 searches at once took six times the limit. */
const roomy = ({ size, limit }: { readonly size: number; readonly limit: number }): boolean => limit > 0 && size >= 8 * limit;

test('the base gives the database\'s server a volume in memory at /dev/shm, and the extension a limit an eighth of it; without either, elsewhere, or with a limit that outgrows it, it is not so', () => {
    assert.deepEqual(sharedMemoryOf(base), { size: 256 * 1024 ** 2, limit: 32 * 1024 ** 2 });
    assert.equal(roomy(sharedMemoryOf(base)), true);
    const changed = (change: (database: Manifest) => void): boolean => { const copy = structuredClone(base); change(copy); return roomy(sharedMemoryOf(copy)); };
    const volume = (database: Manifest): Manifest => (podOf(database)['volumes'] as Manifest[]).find((v) => v['name'] === 'shm') as Manifest;
    const mount = (database: Manifest): Manifest => (serverOf(database)['volumeMounts'] as Manifest[]).find((m) => m['name'] === 'shm') as Manifest;
    const limited = (database: Manifest, limit: string): void => { serverOf(database)['args'] = [...serverOf(database)['args'], '-c', `pg_textsearch.memory_limit=${limit}`]; };
    assert.deepEqual([
        changed((d) => { podOf(d)['volumes'] = (podOf(d)['volumes'] as Manifest[]).filter((v) => v['name'] !== 'shm'); }),
        changed((d) => { volume(d)['emptyDir'] = {}; }),
        changed((d) => { volume(d)['emptyDir'] = { medium: 'Memory' }; }),
        changed((d) => { mount(d)['mountPath'] = '/run/shm'; }),
        changed((d) => { serverOf(d)['volumeMounts'] = (serverOf(d)['volumeMounts'] as Manifest[]).filter((m) => m['name'] !== 'shm'); }),
        changed((d) => { serverOf(d)['args'] = (serverOf(d)['args'] as string[]).slice(0, -2); }),
        changed((d) => { limited(d, '512MB'); }),
        changed((d) => { limited(d, '64MB'); }),
    ], Array.from({ length: 8 }, () => false), 'the controls');
});

test('the image ./tools/db-up runs has the shared memory the deploy gives, and the same limit', () => {
    const [compose] = manifests('tools/db/compose.yml') as [Manifest];
    const postgres = compose['services']['postgres'] as Manifest;
    assert.deepEqual({ size: bytesOf(postgres['shm_size']), limit: limitIn(postgres['command']) }, sharedMemoryOf(base));
});

/** A database's StatefulSet under a component's patches, in turn, as kustomize applies each: a JSON patch's list, a strategic merge's map. */
const under = (database: Manifest, patches: readonly Manifest[]): Manifest => patches.reduce((held, { target, patch }) => {
    assert.deepEqual(target, { group: 'apps', version: 'v1', kind: 'StatefulSet', name: 'database' });
    const [document] = documentsOf(patch) as unknown as [Manifest | Manifest[]];
    return Array.isArray(document) ? patched(held, document) : merged(held, document) as Manifest;
}, database);

// A JSON patch finds a volume by its place alone, which moves with the components that an installation names: so the patches are held under two orders.
test('the example\'s component gives the server twice the shared memory and the extension twice its limit, on the base and with every component of the database\'s, in whatever order the pod\'s volumes and mounts stand; the guide names it', () => {
    const [component] = manifests('deploy/example/shared-memory/kustomization.yaml') as [Manifest];
    assert.equal(component['kind'], 'Component');
    const namespace = 'genesysbrain';
    const database = { ...base, metadata: { ...base['metadata'], namespace } };
    const copies = { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'copies', namespace }, data: { GENESYSBRAIN_COPIES_PLACE: '/test/copies-place', GENESYSBRAIN_COPIES_HOST_FOLDER: '/test/host/copies' } };
    const own = sharedMemoryOf(base);
    const turned = (made: Manifest): Manifest => { const copy = structuredClone(made); podOf(copy)['volumes'].reverse(); serverOf(copy)['volumeMounts'].reverse(); return copy; };
    const counted = (made: Manifest): readonly number[] => [podOf(made)['volumes'].length, serverOf(made)['volumeMounts'].length];
    for (const components of [[], ['deploy/watch'], ['deploy/copies'], ['deploy/copies-to-folder'], ['deploy/watch', 'deploy/copies-to-folder']]) {
        const made = components.reduce((objects: Manifest[], folder) => built(objects, folder), [database, copies]).find((o) => o['kind'] === 'StatefulSet' && o['metadata']['name'] === 'database') as Manifest;
        for (const [order, pod] of [['as built', made], ['the other way round', turned(made)]] as const) {
            const larger = under(pod, component['patches']);
            const said = `${components.join(', ') || 'the base alone'}, ${order}`;
            assert.deepEqual(sharedMemoryOf(larger), { size: 2 * own.size, limit: 2 * own.limit }, said);
            assert.deepEqual(counted(larger), counted(pod), `${said}: no volume and no mount beside those there`);
        }
    }
    assert.match(readFileSync(join(REPO, 'deploy/README.md'), 'utf8'), /`example\/shared-memory\/` is a component to copy/);
});
