// The restore's component (deploy/restore), named while an installation restores: the core's two stopped, so that nothing writes before
// the data's one transaction; one Job that awaits the database it starts with, makes the schema by the core's own step, then loads the
// data; the copies' key in it alone.
//
// @lesson -- red where the restore lets the core write before its transaction, where its schema is made otherwise than by the core's own
// step or before the database answers, where the database is awaited past ten minutes on the clock or a try past what remains of them,
// or where the key reaches another pod than the restore's.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { manifests, type Manifest } from './testing/manifests.ts';

test('the restore: the core stopped, then one Job that awaits the database, makes the schema by the core\'s step and loads the data; the key in it alone', () => {
    const component = manifests('deploy/restore/kustomization.yaml')[0] as Manifest;
    assert.equal(component['kind'], 'Component');
    assert.deepEqual(manifests('deploy/restore/core-stopped.yaml')[0], [{ op: 'replace', path: '/spec/replicas', value: 0 }]);
    assert.equal(component['patches'][0]['target']['labelSelector'], 'app.kubernetes.io/name in (core-api,core-worker)');
    const job = manifests('deploy/restore/job.yaml')[0] as Manifest;
    const pod = job['spec']['template']['spec'];
    assert.deepEqual([job['spec']['backoffLimit'], pod['restartPolicy'], pod['automountServiceAccountToken']], [0, 'Never', false]);
    assert.deepEqual(pod['initContainers'].map((c: Manifest) => c['name']), ['own', 'database', 'schema']);
    const awaited = pod['initContainers'][1];
    assert.equal(awaited['image'], 'genesysbrain/database');
    assert.deepEqual([awaited['command'].slice(0, 2), awaited['command'][2].match(/pg_isready [^;]+/g)],
        [['sh', '-c'], ['pg_isready --quiet --host=database --port=5432 --timeout=$((left < 3 ? left : 3)) && break']], 'the database awaited');
    assert.deepEqual([awaited['securityContext']['runAsUser'], awaited['securityContext']['runAsNonRoot']], [999, true]);
    const schemaStep = (manifests('deploy/kubernetes/schema-step.yaml')[0] as unknown as Manifest[])[0]?.['value'];
    assert.deepEqual(pod['initContainers'][2]['command'], schemaStep['command'], 'the core\'s own schema step');
    assert.deepEqual(pod['initContainers'][2]['env'], schemaStep['env']);
    const data = pod['containers'][0];
    assert.deepEqual(data['command'].slice(0, 6), ['node', '/opt/genesysbrain/tools/copies/main.ts', 'restore', 'data', '--scratch', '/scratch/data']);
    assert.equal(data['securityContext']['runAsUser'], 999);
    assert.ok(data['env'].some((e: Manifest) => e['name'] === 'GENESYSBRAIN_COPIES_KEY_FILE' && e['value'] === '/run/copies/own/key'));
    const fromRestore = (name: string): Manifest | undefined => data['env'].find((e: Manifest) => e['name'] === name)?.['valueFrom']?.['configMapKeyRef'];
    assert.deepEqual(fromRestore('GENESYSBRAIN_RESTORE_POINT'), { name: 'restore', key: 'GENESYSBRAIN_RESTORE_POINT' });
    assert.deepEqual(fromRestore('GENESYSBRAIN_RESTORE_SERIES'), { name: 'restore', key: 'GENESYSBRAIN_RESTORE_SERIES', optional: true });
    assert.equal(pod['volumes'].find((v: Manifest) => v['name'] === 'copies-given')['secret']['secretName'], 'copies-restore');
    assert.deepEqual(job['spec']['template']['metadata']['labels'], { 'app.kubernetes.io/name': 'restore', 'genesysbrain/database-client': 'true' });
    assert.deepEqual(manifests('deploy/restore/network.yaml')[0]?.['spec']['egress'].map((e: Manifest) => e['ports']), [[{ port: 5432 }], [{ port: 443 }]]);
});

test('@lesson the restore\'s Job awaits the database ten minutes on the clock, each try bounded by what remains of them, then ends saying so', () => {
    const pod = (manifests('deploy/restore/job.yaml')[0] as Manifest)['spec']['template']['spec'];
    const wait = pod['initContainers'][1]['command'] as string[];
    const root = mkdtempSync(join(tmpdir(), 'gb-restore-job-'));
    try {
        // The clock a file, which date reads, and sleep and pg_isready move on by what they take: the first try its own seconds, as a
        // closed port refuses at once or a name's lookup lingers past the bound, each other one silent to its bound.
        writeFileSync(join(root, 'date'), '#!/bin/sh\nread now < "$CLOCK"; echo "$now"\n', { mode: 0o700 });
        writeFileSync(join(root, 'sleep'), '#!/bin/sh\nread now < "$CLOCK"; echo $((now + $1)) > "$CLOCK"; echo "$now $1" >> "$SLEPT"\n', { mode: 0o700 });
        writeFileSync(join(root, 'pg_isready'), `#!/bin/sh
read now < "$CLOCK"
for a in "$@"; do case $a in --timeout=*) t=\${a#--timeout=} ;; esac; done
[ -s "$ASKS" ] && first=no
echo "$now $t" >> "$ASKS"
[ "$now" -ge "$READY_AT" ] && exit 0
if [ "$first" = no ]; then echo $((now + t)) > "$CLOCK"; else echo $((now + FIRST)) > "$CLOCK"; fi
exit 2
`, { mode: 0o700 });
        type Pairs = Array<[number, number]>;
        const pairs = (name: string): Pairs => readFileSync(join(root, name), 'utf8').trim().split('\n').map((l) => l.split(' ').map(Number) as [number, number]);
        const awaited = (readyAt: number, first = 1): { status: number | null; stderr: string; asks: Pairs; slept: Pairs; ended: number } => {
            writeFileSync(join(root, 'clock'), '1000\n');
            for (const name of ['asks', 'slept']) writeFileSync(join(root, name), '');
            const ran = spawnSync('/bin/sh', wait.slice(1), { encoding: 'utf8', env: { PATH: root, CLOCK: join(root, 'clock'), ASKS: join(root, 'asks'),
                SLEPT: join(root, 'slept'), READY_AT: String(readyAt), FIRST: String(first) } });
            return { status: ran.status, stderr: ran.stderr, asks: pairs('asks'), slept: pairs('slept'), ended: Number(readFileSync(join(root, 'clock'), 'utf8')) };
        };
        for (const first of [1, 4]) {
            const never = awaited(Number.MAX_SAFE_INTEGER, first);
            assert.deepEqual([never.status, never.stderr], [1, 'the database did not answer within ten minutes\n']);
            assert.equal(never.ended, 1600, 'ten minutes on the clock, no more');
            assert.ok(never.asks.every(([at, timeout]) => timeout >= 1 && timeout <= Math.min(3, 1600 - at)), JSON.stringify(never.asks));
            assert.ok(never.slept.every(([at, seconds]) => seconds >= 1 && seconds <= Math.min(2, 1600 - at)), JSON.stringify(never.slept));
            assert.deepEqual(first === 1 ? never.asks.at(-1) : never.slept.at(-1), first === 1 ? [1598, 2] : [1599, 1], 'its last wait bounded by what is left');
        }
        const answered = awaited(1030);
        assert.deepEqual([answered.status, answered.stderr, answered.asks.at(-1)?.[0]], [0, '', 1033], 'done at the first try once it answers');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
