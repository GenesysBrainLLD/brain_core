// What of a rehearsal is left on an installation's cluster once its counter is taken off (tools/rehearsal-left): each object of a
// namespace that says the rehearsal's name anywhere in it -- its own name, a label, the counter's address among its
// settings, a certificate's name -- and each that names a ConfigMap or a Secret so found, as a ReplicaSet or a ControllerRevision kept for
// a rollback names the settings it ran with and says nothing more. Every kind the cluster lists there is read, by kubectl's gets alone; of
// a Secret its name and its labels, as the cluster's own table gives them, never what it holds. It exits 0 where nothing is left; 1 where
// anything is, each by its kind and its name with why, or where a kept revision names what is no longer there, so that nothing tells what
// it ran with; 2 where it could not read.

import { spawnSync } from 'node:child_process';
import { invokedAsScript } from '../script.ts';

type Json = Readonly<Record<string, unknown>>;

/** The rehearsal's name: its label, its objects' names and its counter's address all hold it (deploy/rehearsal). */
const REHEARSAL = /rehearsal/i;

/** The kinds a cluster keeps for a rollback, which alone outlive the ConfigMaps and the Secrets they name. */
const KEPT: ReadonlySet<string> = new Set(['ReplicaSet', 'ControllerRevision']);

/** What is listed and not read: a Secret, whose name and labels are read apart; an event, an hour's record of what was; a measure. */
const UNREAD = /^secrets$|^events(\.|$)|\.metrics\.k8s\.io$/;

const objectOf = (value: unknown): Json => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A text and, beside it, the bytes of each PEM block it holds: a certificate says its names there alone. */
const opened = (text: string): string => [text, ...[...text.matchAll(/-----BEGIN [A-Z0-9 ]+-----([A-Za-z0-9+/=\s]+)/g)].map(([, held = '']) => Buffer.from(held, 'base64').toString('latin1'))].join('\n');

/** Each place in `value` that says the rehearsal's name, by its path: the place alone, never what stands there. */
function saidIn(value: unknown, path: string): string[] {
    if (typeof value === 'string') return REHEARSAL.test(opened(value)) ? [path] : [];
    if (Array.isArray(value)) return value.flatMap((entry, i) => saidIn(entry, `${path}[${textOf(objectOf(entry).name) || i}]`));
    return Object.entries(objectOf(value)).flatMap(([member, held]) => (REHEARSAL.test(member) ? [`${path}.${member}`] : saidIn(held, `${path}.${member}`)));
}

/** An object as it is searched: without its record of who wrote which member, and a ConfigMap's bytes as their text. */
function searched(object: Json): Json {
    const { managedFields: _, ...metadata } = objectOf(object.metadata);
    const binary = Object.entries(objectOf(object.binaryData)).map(([key, held]) => [key, Buffer.from(textOf(held), 'base64').toString('latin1')]);
    return { ...object, metadata, ...(binary.length === 0 ? {} : { binaryData: Object.fromEntries(binary) }) };
}

/**
 * The ConfigMaps and the Secrets `value` names, as `kind/name`, wherever a pod's template or another object names one: a member of the
 * kind's name -- `configMapRef`, `configMap`, `secretKeyRef`, `imagePullSecrets` -- holding its `name`, or a `secretName`. One that is
 * named as optional may be missing, and is not `needed`.
 */
function namedIn(value: unknown): Array<{ readonly name: string; readonly needed: boolean }> {
    if (Array.isArray(value)) return value.flatMap(namedIn);
    return Object.entries(objectOf(value)).flatMap(([member, held]) => {
        if (member === 'secretName' && typeof held === 'string') return [{ name: `secret/${held}`, needed: objectOf(value).optional !== true }];
        const kind = /configmap/i.test(member) ? 'configmap' : /secret/i.test(member) ? 'secret' : null;
        const named = kind === null ? [] : (Array.isArray(held) ? held : [held]).map(objectOf).filter((each) => textOf(each.name) !== '')
            .map((each) => ({ name: `${kind}/${textOf(each.name)}`, needed: each.optional !== true }));
        return [...named, ...namedIn(held)];
    });
}

export type Found = {
    /** Each object that is the rehearsal's, or runs or ran with what is: `kind/name`, and why. */
    readonly left: ReadonlyArray<{ readonly object: string; readonly why: string }>;
    /** Each kept revision that names one that is not there: `kind/name`, and the one it names. */
    readonly untold: ReadonlyArray<{ readonly object: string; readonly names: string }>;
};

/** What of a rehearsal is left among a namespace's objects, as the cluster lists them, and its Secrets, each by its name and its labels. */
export function leftOf(objects: readonly Json[], secrets: ReadonlyArray<{ readonly name: string; readonly labels: string }>): Found {
    const read = objects.map((object) => ({
        id: `${textOf(object.kind).toLowerCase()}/${textOf(objectOf(object.metadata).name)}`, kept: KEPT.has(textOf(object.kind)),
        said: saidIn(searched(object), '').map((path) => path.slice(1)), named: namedIn(object),
    }));
    const own = secrets.filter((s) => REHEARSAL.test(`${s.name} ${s.labels}`)).map((s) => `secret/${s.name}`);
    const found = new Set([...read.filter((o) => o.said.length > 0).map((o) => o.id), ...own]);
    const there = new Set([...read.map((o) => o.id), ...secrets.map((s) => `secret/${s.name}`)]);
    const left = read.flatMap((o) => {
        const names = [...new Set(o.named.map((n) => n.name).filter((name) => found.has(name)))];
        const why = [
            ...(o.said.length === 0 ? [] : [`says "rehearsal" at ${o.said.slice(0, 3).join(', ')}${o.said.length > 3 ? ` and ${o.said.length - 3} places more` : ''}`]),
            ...(names.length === 0 ? [] : [`names ${names.join(', ')}`]),
        ];
        return why.length === 0 ? [] : [{ object: o.id, why: why.join('; ') }];
    });
    return {
        left: [...left, ...own.map((object) => ({ object, why: 'says "rehearsal" in its name or its labels' }))].sort((a, b) => (a.object < b.object ? -1 : 1)),
        untold: read.filter((o) => o.kept).flatMap((o) => [...new Set(o.named.filter((n) => n.needed && !there.has(n.name)).map((n) => n.name))].map((names) => ({ object: o.id, names }))),
    };
}

/** What could not be read, and why: the check then says nothing of what is left. */
class Unread extends Error {}

function kubectl(args: readonly string[]): string {
    const got = spawnSync('kubectl', args, { encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
    if (got.error !== undefined) throw new Unread(`kubectl did not run: ${(got.error as NodeJS.ErrnoException).code ?? 'failed'}`);
    if (got.status !== 0) throw new Unread(`kubectl ended with ${got.status ?? got.signal}: ${got.stderr.trim().split('\n').at(-1) ?? ''}`);
    return got.stdout;
}

/** A namespace's objects of every kind the cluster lists in one, and its Secrets' names and labels, read through `context`. */
function read(context: string, namespace: string): Found & { readonly objects: number; readonly secrets: number } {
    const at = [`--context=${context}`, `--namespace=${namespace}`];
    const lines = (text: string) => text.split('\n').filter((line) => line.trim() !== '');
    const kinds = lines(kubectl([`--context=${context}`, 'api-resources', '--namespaced', '--verbs=list', '--output=name'])).filter((kind) => !UNREAD.test(kind));
    const objects = JSON.parse(kubectl([...at, 'get', kinds.join(','), '--output=json'])).items as unknown;
    if (!Array.isArray(objects) || objects.length === 0) throw new Unread(`no object was listed in ${namespace}`);
    const secrets = lines(kubectl([...at, 'get', 'secrets', '--no-headers', '--show-labels'])).map((line) => line.trim().split(/\s+/)).map((cells) => ({ name: cells[0] ?? '', labels: cells.at(-1) ?? '' }));
    return { ...leftOf(objects.map(objectOf), secrets), objects: objects.length, secrets: secrets.length };
}

if (invokedAsScript(import.meta.filename)) {
    const [context = '', namespace = 'genesysbrain', ...more] = process.argv.slice(2);
    try {
        if (context === '' || more.length > 0) throw new Unread('usage: tools/rehearsal-left <kubectl context> [<namespace>]');
        const { left, untold, objects, secrets } = read(context, namespace);
        for (const { object, why } of left) console.log(`left: ${object} ${why}`);
        for (const { object, names } of untold) console.log(`not told: ${object} names ${names}, which is not there`);
        const clean = left.length === 0 && untold.length === 0;
        console.log(`${clean ? 'nothing of a rehearsal is left' : `${left.length} objects of a rehearsal's are left, and ${untold.length} revisions' names not told,`} in ${namespace}: ${objects} objects read, and ${secrets} Secrets by their names and labels`);
        process.exitCode = clean ? 0 : 1;
    } catch (error) {
        console.error(error instanceof Unread ? error.message : `the cluster's answer could not be read: ${error instanceof Error ? error.name : 'failed'}`);
        process.exitCode = 2;
    }
}
