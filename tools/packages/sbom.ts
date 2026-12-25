// What a built package is made of, as a CycloneDX 1.6 bill of materials: the package by its name, version and sha256, and each package it
// brings in, itself or through another, at the version this repository's locks hold and its lessons run on: package-lock.json's for npm,
// packages/anchor/python/uv.lock's for Python. A program's own install may take a later one where a range allows it. gate 18
// (check.ts) holds each to what is installed.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..', '..');
const LICENCE = 'brain_core License 1.0';
const SUPPLIER = 'GenesysBrain, LLC';

/** A package brought in: what names it, the references of those it brings in itself, and what its lock says of it. */
type Part = { readonly name: string; readonly version: string; readonly purl: string; readonly brings: readonly string[]; readonly license?: string; readonly sha512?: string };
export type Subject = { readonly ecosystem: 'npm' | 'pypi'; readonly name: string; readonly version: string; readonly description: string; readonly program: boolean; readonly dependencies: readonly string[]; readonly file: string };

/** A package's address, the scope's `@` written as the package URL asks. */
export const purl = (ecosystem: Subject['ecosystem'], name: string, version: string): string => `pkg:${ecosystem}/${name.replace('@', '%40')}@${version}`;

type NpmLock = { readonly packages: Readonly<Record<string, { readonly version?: string; readonly license?: string; readonly integrity?: string; readonly dependencies?: Readonly<Record<string, string>> }>> };

/** Every package of npm's that `names` bring in, each found from its asker's folder up, as Node finds it. */
function npmParts(names: readonly string[]): ReadonlyMap<string, Part> {
    const { packages } = JSON.parse(readFileSync(join(REPO, 'package-lock.json'), 'utf8')) as NpmLock;
    const found = new Map<string, Part>();
    const place = (from: string, name: string): string => {
        for (let at = from; ; at = at.slice(0, Math.max(0, at.lastIndexOf('/node_modules/')))) {
            const here = `${at === '' ? '' : `${at}/`}node_modules/${name}`;
            if (packages[here] !== undefined) return here;
            if (at === '') throw new Error(`${name} is not in package-lock.json`);
        }
    };
    const take = (from: string, name: string): string => {
        const at = place(from, name);
        const { version, license, integrity, dependencies = {} } = packages[at]!;
        const ref = purl('npm', name, version!);
        if (found.has(ref)) return ref;
        const sha512 = /^sha512-(\S+)$/u.exec(integrity ?? '')?.[1];
        const part = { name, version: version!, purl: ref, license, sha512: sha512 === undefined ? undefined : Buffer.from(sha512, 'base64').toString('hex') };
        found.set(ref, { ...part, brings: [] }); // held before what it brings, so that a ring of packages ends
        found.set(ref, { ...part, brings: Object.keys(dependencies).map((next) => take(at, next)) });
        return ref;
    };
    names.forEach((name) => take('', name));
    return found;
}

/** Every package of Python's that `names` bring in, off uv's lock, which holds one version of each. */
function pythonParts(names: readonly string[]): ReadonlyMap<string, Part> {
    const locked = new Map(readFileSync(join(REPO, 'packages/anchor/python/uv.lock'), 'utf8').split('\n[[package]]\n').slice(1).map((block) => {
        const [, name, version] = /^name = "([^"]+)"\nversion = "([^"]+)"/u.exec(block) ?? [];
        if (name === undefined) throw new Error(`a package of uv.lock this does not read: ${block.slice(0, 80)}`);
        const brings = [.../^dependencies = \[\n([\s\S]*?)^\]/mu.exec(block)?.[1]?.matchAll(/\{ name = "([^"]+)"/gu) ?? []].map(([, next]) => next!);
        return [name, { version: version!, brings }] as const;
    }));
    const found = new Map<string, Part>();
    const take = (name: string): string => {
        const held = locked.get(name);
        if (held === undefined) throw new Error(`${name} is not in uv.lock`);
        const ref = purl('pypi', name, held.version);
        if (found.has(ref)) return ref;
        found.set(ref, { name, version: held.version, purl: ref, brings: [] });
        found.set(ref, { name, version: held.version, purl: ref, brings: held.brings.map(take) });
        return ref;
    };
    names.forEach(take);
    return found;
}

/** The bill of a built package, written beside its file under the file's name; its path. */
export function writeSbom({ ecosystem, name, version, description, program, dependencies, file }: Subject, path: string): string {
    const parts = [...(ecosystem === 'npm' ? npmParts : pythonParts)(dependencies).values()].sort((a, b) => (a.purl < b.purl ? -1 : 1));
    const own = purl(ecosystem, name, version);
    const direct = parts.filter((part) => dependencies.includes(part.name)).map((part) => part.purl);
    writeFileSync(path, `${JSON.stringify({
        bomFormat: 'CycloneDX', specVersion: '1.6', version: 1,
        metadata: {
            timestamp: new Date().toISOString(), supplier: { name: SUPPLIER, url: ['https://genesysbrain.com'] },
            component: {
                type: program ? 'application' : 'library', 'bom-ref': own, supplier: { name: SUPPLIER }, name, version, description, purl: own,
                hashes: [{ alg: 'SHA-256', content: createHash('sha256').update(readFileSync(file)).digest('hex') }], licenses: [{ license: { name: LICENCE } }],
            },
        },
        components: parts.map((part) => ({
            type: 'library', 'bom-ref': part.purl, name: part.name, version: part.version, purl: part.purl,
            ...(part.sha512 === undefined ? {} : { hashes: [{ alg: 'SHA-512', content: part.sha512 }] }),
            ...(part.license === undefined ? {} : { licenses: [{ expression: part.license }] }),
        })),
        dependencies: [{ ref: own, dependsOn: direct }, ...parts.map((part) => ({ ref: part.purl, dependsOn: part.brings }))],
    }, null, 2)}\n`);
    return path;
}
