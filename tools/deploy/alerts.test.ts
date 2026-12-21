// The alerts' component (deploy/alerts), an installation's choice beside the watch's: the mail's settings and its credentials patched onto
// the watch's pod as written, the credentials for its user alone, out to a mail server's two ports and nothing else; and an installation that
// names neither the copies nor a mail server -- the base's, the example's -- needing no credential of either, a store's or a mail server's,
// making no copy and sending no mail; and each component's own objects in the product's namespace, as the base's kustomization puts its own.
//
// @lesson -- red where the base or the example mails anything, makes a copy or asks a credential of either, where the credentials reach the
// pod but for its user, where the watch may reach outside on a port but the mail's, or where a component's own object names no namespace: an
// installation's kustomization would build it outside the product's, its policy guarding nothing and its pod finding none of its settings.

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { manifests, patched, REPO, type Manifest } from './testing/manifests.ts';

const component = manifests('deploy/alerts/kustomization.yaml')[0] as Manifest;
const watch = manifests('deploy/watch/watch.yaml').find((d) => d['kind'] === 'Deployment') as Manifest;
const withMail = patched(watch, manifests('deploy/alerts/watch.yaml')[0] as unknown as Manifest[]);
const words = (value: unknown): string => JSON.stringify(value);

test('@lesson an installation with neither copies nor a mail server: its base and its example name no component, ask no credential of either, archive nothing, mail nothing, reach nothing new', () => {
    const example = manifests('deploy/example/kustomization.yaml')[0] as Manifest;
    const base = manifests('deploy/kubernetes/kustomization.yaml')[0] as Manifest;
    assert.deepEqual([example['components'], base['components']], [undefined, undefined]);
    // Their Secrets, the components' own names: no store's credentials, no mail server's.
    assert.deepEqual([...example['secretGenerator'], ...(base['secretGenerator'] ?? [])].filter((s: Manifest) => s['name'] === 'copies' || s['name'] === 'alerts'), []);
    for (const file of readdirSync(join(REPO, 'deploy/kubernetes')).filter((f) => f.endsWith('.yaml'))) {
        const text = words(manifests(`deploy/kubernetes/${file}`));
        for (const word of ['archive_mode', 'copies', 'watch', 'alerts', 'SMTP', '587', '465', '9187', '9188', '9189']) assert.equal(text.includes(word), false, `${file}: ${word}`);
    }
    // The example's settings files that turn them on stand beside it, named by no kustomization of its own.
    assert.equal(words(example).includes('alerts.env') || words(example).includes('watch.env') || words(example).includes('copies.env'), false);
});

test('the component: the mail\'s settings and the credentials\' step patched onto the watch, its way out to the mail', () => {
    assert.deepEqual([component['kind'], component['resources'], component['patches']], ['Component', ['network.yaml'],
        [{ path: 'watch.yaml', target: { group: 'apps', version: 'v1', kind: 'Deployment', name: 'watch' } }]]);
    const container = withMail['spec']['template']['spec']['containers'][0] as Manifest;
    assert.deepEqual(container['envFrom'], [{ configMapRef: { name: 'watch', optional: true } }, { configMapRef: { name: 'alerts' } }]);
    assert.deepEqual(container['volumeMounts'].at(-1), { name: 'alerts-own', mountPath: '/run/watch/alerts', readOnly: true });
});

test('@lesson the mail\'s credentials, and an authority, reach the watch for its user alone; the pod holds no other file of the Secret', () => {
    const spec = withMail['spec']['template']['spec'];
    const step = spec['initContainers'].find((c: Manifest) => c['name'] === 'alerts-own') as Manifest;
    assert.deepEqual(step['command'], ['gb-own', '999', '/run/watch/alerts-given', '/run/watch/alerts', 'credentials?', 'ca?']);
    assert.deepEqual(spec['volumes'].filter((v: Manifest) => v['name'].startsWith('alerts')), [
        { name: 'alerts-given', secret: { secretName: 'alerts', defaultMode: 0o400 } }, { name: 'alerts-own', emptyDir: { medium: 'Memory', sizeLimit: '1Mi' } }]);
    const watchContainer = spec['containers'][0] as Manifest;
    assert.equal(watchContainer['volumeMounts'].some((m: Manifest) => m['name'] === 'alerts-given'), false, 'the Secret\'s own folder reaches the step alone');
    assert.equal(watchContainer['securityContext']['runAsUser'], 999);
});

test('@lesson the watch goes out to a mail server on 587 and 465 alone', () => {
    const [policy] = manifests('deploy/alerts/network.yaml') as [Manifest];
    assert.deepEqual([policy['spec']['podSelector'], policy['spec']['policyTypes']], [{ matchLabels: { 'app.kubernetes.io/name': 'watch' } }, ['Egress']]);
    assert.deepEqual(policy['spec']['egress'], [{ to: [{ ipBlock: { cidr: '0.0.0.0/0' } }, { ipBlock: { cidr: '::/0' } }], ports: [{ port: 587 }, { port: 465 }] }]);
});

test('@lesson each component\'s own objects are in the product\'s namespace, as the base\'s kustomization puts its own', () => {
    const namespace = (manifests('deploy/kubernetes/kustomization.yaml')[0] as Manifest)['namespace'];
    assert.equal(namespace, 'genesysbrain');
    for (const name of ['copies', 'watch', 'alerts', 'restore']) {
        const own = manifests(`deploy/${name}/kustomization.yaml`)[0] as Manifest;
        for (const file of own['resources'] as string[]) {
            for (const object of manifests(`deploy/${name}/${file}`)) {
                assert.equal(object['metadata']['namespace'], namespace, `deploy/${name}/${file}: ${object['kind']} ${object['metadata']['name']}`);
            }
        }
    }
});
