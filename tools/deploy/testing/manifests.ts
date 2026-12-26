// The manifests of deploy/, read for their lessons by the copies' YAML reader (tools/copies/yaml.ts): none of the repository's machines has
// kustomize. The part of kustomize their components use, applied as kustomize applies it: a component's resources and its own components,
// its patches on their targets -- a JSON patch, a strategic merge, an object deleted -- and its replacements; anything else is refused.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { documentsOf } from '../../copies/yaml.ts';

export const REPO = join(import.meta.dirname, '..', '..', '..');

/** A map of a manifest's, as JSON holds it; `any` beneath, since a lesson reads members by the names Kubernetes gives them. */
export type Manifest = Record<string, any>;

/** A manifest of the repository's, its documents each a map. */
export const manifests = (path: string): Manifest[] => documentsOf(readFileSync(join(REPO, path), 'utf8')) as Manifest[];

/** A JSON patch's adds, replaces, removes and tests applied to a copy of `target`, as kustomize applies them: `-` the end of a list. */
export function patched(target: Manifest, ops: readonly Manifest[]): Manifest {
    const copy = structuredClone(target);
    for (const op of ops) {
        const path = (op['path'] as string).split('/').slice(1);
        const last = path.pop() as string;
        const parent = path.reduce((at: any, key) => at?.[key], copy);
        if (parent === undefined || parent === null) throw new Error(`${op['path']}: no such parent`);
        if (op['op'] === 'test') {
            if (!isDeepStrictEqual(parent[last], op['value'])) throw new Error(`${op['path']}: the test does not hold`);
        } else if (op['op'] === 'remove') {
            if (!(last in parent)) throw new Error(`${op['path']}: removes nothing`);
            if (Array.isArray(parent)) parent.splice(Number(last), 1);
            else delete parent[last];
        } else if (op['op'] === 'add' && Array.isArray(parent)) parent.splice(last === '-' ? parent.length : Number(last), 0, op['value']);
        else if (op['op'] === 'add' || op['op'] === 'replace') {
            if (op['op'] === 'replace' && !(last in parent)) throw new Error(`${op['path']}: replaces nothing`);
            parent[last] = op['value'];
        } else throw new Error(`an op the lessons do not apply: ${op['op']}`);
    }
    return copy;
}

const isMap = (value: unknown): value is Manifest => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * A strategic merge, as far as the components' patches go: maps merged member by member; a list of maps by each entry's `mountPath`, else
 * its `name`, as Kubernetes keys a container's mounts, a pod's containers and its volumes, an entry new to the list added last; any other
 * value the patch's. A directive (`$patch`) is refused here: an object's deletion is read by `built`, which applies it.
 */
export function merged(held: unknown, patch: unknown): unknown {
    if (isMap(patch) && '$patch' in patch) throw new Error(`a directive the lessons do not apply: ${String(patch['$patch'])}`);
    const keyOf = (entry: unknown): unknown => (isMap(entry) ? entry['mountPath'] ?? entry['name'] : undefined);
    if (Array.isArray(held) && Array.isArray(patch) && [...held, ...patch].every((entry) => keyOf(entry) !== undefined)) {
        const same = (entry: unknown): unknown => patch.find((p) => keyOf(p) === keyOf(entry));
        return [...held.map((entry) => (same(entry) === undefined ? entry : merged(entry, same(entry)))), ...patch.filter((p) => !held.some((entry) => keyOf(entry) === keyOf(p)))];
    }
    if (!isMap(held) || !isMap(patch)) return structuredClone(patch);
    return { ...held, ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, key in held ? merged(held[key], value) : structuredClone(value)])) };
}

/** Whether a policy's or a workload's selector takes a pod of these labels; an expression of another operator than `In` is refused. */
const takes = (selector: Manifest, labels: Manifest): boolean => Object.entries(selector['matchLabels'] ?? {}).every(([key, value]) => labels[key] === value)
    && ((selector['matchExpressions'] ?? []) as Manifest[]).every(({ key, operator, values }) => {
        if (operator !== 'In') throw new Error(`an operator the lessons do not read: ${operator}`);
        return values.includes(labels[key]);
    });

/**
 * Whether the network policies among `objects`, a namespace's, let a pod of it through at a port, out to a peer or in from it: a pod of the
 * same namespace by its labels, or null for an address outside, as a pod of another namespace is to a rule that names an address block.
 */
export function letsThrough(objects: readonly Manifest[], own: Manifest, side: 'egress' | 'ingress', peer: Manifest | null, port: number): boolean {
    const held = objects.filter((o) => o['kind'] === 'NetworkPolicy' && o['spec'].policyTypes.some((type: string) => type.toLowerCase() === side) && takes(o['spec'].podSelector, own));
    const named = (x: Manifest): boolean => (x['ipBlock'] !== undefined ? x['ipBlock'].cidr === '0.0.0.0/0' : peer !== null && x['namespaceSelector'] === undefined && takes(x['podSelector'], peer));
    return held.length === 0 || held.some((policy) => ((policy['spec'][side] ?? []) as Manifest[]).some((rule) => {
        const peers = (rule[side === 'ingress' ? 'from' : 'to'] ?? []) as Manifest[];
        return (rule['ports'] as Manifest[]).some((x) => x['port'] === port) && (peers.length === 0 || peers.some(named));
    }));
}

/** Whether a selector's labels, `<key> in (<value>,...)` or `<key>=<value>`, are an object's; a selector of another form is refused. */
function labelled(selector: string, labels: Manifest): boolean {
    const among = /^(\S+) in \(([^)]*)\)$/.exec(selector);
    if (among !== null) return (among[2] as string).split(',').includes(labels[among[1] as string]);
    const one = /^([^=\s]+)=([^=\s]+)$/.exec(selector);
    if (one === null) throw new Error(`a selector the lessons do not read: ${selector}`);
    return labels[one[1] as string] === one[2];
}

/** A map of a kustomization's that holds no member but those named: one the lessons do not apply is refused, never passed over. */
function only(map: unknown, members: readonly string[], what: string): Manifest {
    if (!isMap(map)) throw new Error(`${what}: no map`);
    const others = Object.keys(map).filter((member) => !members.includes(member));
    if (others.length > 0) throw new Error(`${what}: ${others.join(', ')}, which the lessons do not apply`);
    return map;
}

/** Whether a patch's target, or a replacement's source or target, takes an object: its group, version, kind, name, namespace and labels where it names them. */
function selects(selector: Manifest, object: Manifest): boolean {
    only(selector, ['group', 'version', 'kind', 'name', 'namespace', 'labelSelector'], 'a selector');
    const apiVersion = String(object['apiVersion']);
    const [group, version] = apiVersion.includes('/') ? apiVersion.split('/') : ['', apiVersion];
    const own: Manifest = { group, version, kind: object['kind'], name: object['metadata']?.['name'], namespace: object['metadata']?.['namespace'] };
    return ['group', 'version', 'kind', 'name', 'namespace'].every((key) => selector[key] === undefined || selector[key] === own[key])
        && (selector['labelSelector'] === undefined || labelled(selector['labelSelector'], object['metadata']?.['labels'] ?? {}));
}

/** A replacement's path, its steps split at each dot outside a `[key=value]`, which names the entry of a list that holds that value. */
const stepsOf = (path: string): string[] => path.match(/\[[^\]]*\]|[^.[\]]+/g) ?? [];

/** What stands at a replacement's steps in `value`: undefined where nothing does. */
function valueAt(value: unknown, steps: readonly string[]): any {
    return steps.reduce((held: any, step) => {
        const keyed = /^\[([^=\]]+)=([^\]]*)\]$/.exec(step);
        if (keyed === null) return isMap(held) ? held[step] : undefined;
        return Array.isArray(held) ? held.find((entry) => isMap(entry) && String(entry[keyed[1] as string]) === keyed[2]) : undefined;
    }, value);
}

/** A replacement: its source's one value written at each path of each object its targets take, a path that is not there refused, never made. */
function replaced(objects: readonly Manifest[], replacement: Manifest): Manifest[] {
    const { fieldPath, ...selector } = only(only(replacement, ['source', 'targets'], 'a replacement')['source'], ['group', 'version', 'kind', 'name', 'namespace', 'fieldPath'], 'a source');
    const sources = objects.filter((object) => selects(selector, object));
    const value = sources.length === 1 ? valueAt(sources[0], stepsOf(fieldPath)) : undefined;
    if (value === undefined) throw new Error(`${JSON.stringify(replacement['source'])}: ${sources.length} sources, or no value there`);
    return objects.map((object) => {
        const copy = structuredClone(object);
        for (const target of replacement['targets'] as Manifest[]) {
            if (!selects(only(target, ['select', 'fieldPaths'], 'a target')['select'], copy)) continue;
            for (const path of target['fieldPaths'] as string[]) {
                const steps = stepsOf(path);
                const parent = valueAt(copy, steps.slice(0, -1));
                const last = steps.at(-1) as string;
                if (!isMap(parent) || !(last in parent)) throw new Error(`${path}: not there in ${copy['kind']}/${copy['metadata']['name']}`);
                parent[last] = structuredClone(value);
            }
        }
        return copy;
    });
}

/**
 * What a component of deploy/ makes of the objects it is given, as kustomize builds it: its resources added, then its own components, each
 * in turn; then its patches, each on the objects its target takes -- a JSON patch's ops, a strategic merge, or the object deleted
 * (`$patch: delete`) --; then its replacements, in their order.
 */
export function built(objects: readonly Manifest[], folder: string): Manifest[] {
    const own = only(manifests(`${folder}/kustomization.yaml`)[0], ['apiVersion', 'kind', 'resources', 'components', 'patches', 'replacements'], folder);
    let made: Manifest[] = [...objects, ...((own['resources'] ?? []) as string[]).flatMap((file) => manifests(`${folder}/${file}`))];
    for (const component of (own['components'] ?? []) as string[]) made = built(made, join(folder, component));
    for (const entry of (own['patches'] ?? []) as Manifest[]) {
        const { path, target } = only(entry, ['path', 'target'], `${folder}: a patch`);
        if (path === undefined || target === undefined) throw new Error(`${folder}: a patch the lessons do not apply, of no file or no target`);
        const documents = manifests(`${folder}/${path}`) as unknown[];
        if (documents.length !== 1) throw new Error(`${folder}/${path}: a patch on a target is one document`);
        const patch = documents[0];
        made = made.flatMap((object) => {
            if (!selects(target, object)) return [object];
            if (Array.isArray(patch)) return [patched(object, patch)];
            return isMap(patch) && patch['$patch'] === 'delete' ? [] : [merged(object, patch) as Manifest];
        });
    }
    return ((own['replacements'] ?? []) as Manifest[]).reduce((held: Manifest[], replacement) => replaced(held, replacement), made);
}
