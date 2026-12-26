// Every place of the tree that pins a thing of things.ts, and what is wrong among them: one thing, one version, wherever it is written.
//
// A version is a place where it stands beside its thing's name, as an image's tag, an address, a file's name, a setting, a package's pin or a
// sentence writes it. The places are read off the tree, so a new file is held the day it is written. What tells a pin from a sentence on what
// was seen: a program's source pins only as a machine reads it (an image's tag, a package's `==`), its sentences telling what somebody
// measured; a document and a configuration pin in a sentence too, and one there that pins nothing is named in EXCEPTIONS with its reason.
// Not read: the lessons, whose versions are inputs; the changelog, which says what each release ran on; the index and the locks, which
// programs write -- but for the runtimes' locks, which are what is installed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoFiles } from '../files.ts';
import { scrub } from '../text.ts';
import { EXCEPTIONS, THINGS, type Exception, type Thing } from './things.ts';

export interface At { readonly path: string; readonly line: number }

/** One version in one place. */
export interface Place extends At {
    /** The thing's key; an action's is its repository, a runtime's package `ner:torch`, its weights `ner:weights`. */
    readonly thing: string;
    /** The version as the thing's project writes it, whole or, where `whole` is false, its line alone: `24`. */
    readonly says: string;
    readonly whole: boolean;
}

/** An image by its digest, in one place. */
export interface ImagePlace extends At { readonly name: string; readonly tag: string | null; readonly digest: string }

/** A file's sha256, in one place. */
export interface SumPlace extends At { readonly file: string; readonly sha256: string }

export interface Pins { readonly places: readonly Place[]; readonly images: readonly ImagePlace[]; readonly sums: readonly SumPlace[] }

/** What is wrong, where it stands. */
export interface Finding extends At { readonly what: string }

/** The files read, by path. */
export type Tree = ReadonlyMap<string, string>;

const TABLE = 'tools/pins/things.ts';
const LOCK = /^services\/masker\/(?:ner|judge)-runtime\/(?:.*\/)?uv\.lock$/;
const LEFT_OUT = /^(?:index\/|CHANGELOG\.md$)|(?:^|\/)(?:uv\.lock|package-lock\.json)$|\.jsonl$|\.test\.ts$|_test\.py$|(?:^|\/)(?:testing|testdata)\//;
const SOURCE = /\.(?:[cm]?[jt]s|py|sql)$/;
/** The files of one of the masker's two runtimes: its projects, its manifest, and what the masker holds of it. */
const RUNTIME = /^services\/masker\/(?:src\/)?(ner|judge)(?:-runtime)?\//;

export function treeOf(repo: string): Tree {
    return new Map(repoFiles(repo).filter((path) => LOCK.test(path) || !LEFT_OUT.test(path)).map((path) => [path, scrub(readFileSync(join(repo, path), 'utf8'))]));
}

// What may stand between a thing's name and its version: an address's path, a setting's sign, a file name's dash; in a sentence, a space, a
// line's end and the mark the next one opens with. A project's extras stand before its pin: `gliner2[local]==…`.
const ADDRESS = String.raw`(?:\.org)?(?:/(?:dist|releases|download|downloads|files|archive|refs|tags?|pub|source|ftp|python))*/`;
const SETTING = String.raw`(?:[-_]version)?["'\x60]?[ \t]*[:=]{1,2}[ \t]*["'\x60]?(?:[<>=~^]=?[ \t]*)?`;
const JOINED = String.raw`[-_@]?`;
const SENTENCE = String.raw`["'\x60*]*\s+(?:[#*>|]+\s+)?(?:(?:at|version|release|since)\s+)?(?:[<>]=?\s*)?["'\x60*(]*`;
const EXTRAS = String.raw`(?:\[[\w,-]+\])?`;
const PRERELEASE = String.raw`(?:-?(?:alpha|beta|rc|pre|dev)[.\d]*)?`;

const lineAt = (text: string, index: number): number => text.slice(0, index).split('\n').length;
const literal = (text: string): string => text.replace(/[.+]/g, '\\$&');
const wholeOf = (thing: Thing): string => thing.version ?? String.raw`\d+\.\d+\.\d+`;

/** A thing's mentions in a file: each version beside its name, whole or its line alone; and a version manager's file, which holds nothing else. */
function mentions(thing: Thing, path: string, text: string): Place[] {
    const whole = `${wholeOf(thing)}${PRERELEASE}`;
    const between = SOURCE.test(path) ? `${ADDRESS}|${SETTING}|${JOINED}` : `${ADDRESS}|${SETTING}|${SENTENCE}|${JOINED}`;
    const alone = thing.file !== undefined && new RegExp(`(?:^|/)${thing.file}$`).test(path);
    const before = alone ? String.raw`^\s*` : String.raw`(?<![A-Za-z0-9_])(?:${thing.written})(?:${between})`;
    const short = thing.alias === undefined ? String.raw`\d+(?:\.\d+)?` : String.raw`\d+(?:\.\d+)?|[a-z]+(?=-slim)`;
    const places: Place[] = [];
    for (const m of text.matchAll(new RegExp(String.raw`${before}v?(${whole}|${short})(?![\w%]|\.\d|\+k3s)`, 'gi'))) {
        const says = m[1]!.replace('%2B', '+');
        const isWhole = new RegExp(`^(?:${whole})$`, 'i').test(m[1]!);
        // A program's source names whole versions alone: a bare number there is a value, `node = 0`, or a module, `node:v8`.
        if (!isWhole && (thing.line === null || SOURCE.test(path) || says.split('.').length < thing.line.split('.').length)) continue;
        places.push({ thing: thing.key, path, line: lineAt(text, m.index + m[0].length - 1), says: says === thing.alias ? thing.line! : says, whole: isWhole });
    }
    return places;
}

const USES = /^\s*(?:-\s+)?uses:\s+["']?([\w-]+\/[\w-]+)(?:\/[\w./-]+)?@([^\s"'#]+).*$/gm;

/** A workflow's actions, each by its repository, at the tag it names. */
const actions = (path: string, text: string): Place[] => (!path.startsWith('.github/') ? [] : [...text.matchAll(USES)]
    .map((m) => ({ thing: m[1]!, path, line: lineAt(text, m.index + m[0].length - 1), says: m[2]!, whole: true })));

/** The packages each runtime's projects pin. */
function runtimePackages(tree: Tree): Map<string, Set<string>> {
    const packages = new Map<string, Set<string>>();
    for (const [path, text] of tree) {
        const which = RUNTIME.exec(path)?.[1];
        if (which === undefined || !path.endsWith('/pyproject.toml')) continue;
        const named = packages.get(which) ?? new Set<string>();
        for (const m of text.matchAll(new RegExp(String.raw`"([\w.-]+)${EXTRAS}==\d`, 'g'))) named.add(m[1]!);
        packages.set(which, named);
    }
    return packages;
}

/** What a runtime of the masker is pinned to: its packages, in its projects, its locks, its manifest and the masker's own copy of that, and its
 * weights, at one revision. */
function runtime(path: string, text: string, packages: ReadonlyMap<string, ReadonlySet<string>>): Place[] {
    const which = RUNTIME.exec(path)?.[1];
    if (which === undefined) return [];
    const at = (thing: string, says: string, index: number): Place => ({ thing: `${which}:${thing}`, path, line: lineAt(text, index), says, whole: true });
    const pins = LOCK.test(path) ? /^name = "([\w.-]+)"\nversion = "([^"+]+)/gm : new RegExp(String.raw`["']([\w.-]+)${EXTRAS}==(\d[\w.]*)["']`, 'g');
    return [
        ...[...text.matchAll(pins)].filter((m) => packages.get(which)?.has(m[1]!) === true).map((m) => at(m[1]!, m[2]!, m.index + m[0].length - 1)),
        ...[...text.matchAll(/\brevision["']?\s*:\s*["']([0-9a-f]{40})["']/g)].map((m) => at('weights', m[1]!, m.index)),
    ];
}

/** An image's name as THINGS writes it: Docker Hub's with neither its address nor `library/`. */
const imageName = (name: string): string => name.replace(/^docker\.io\//, '').replace(/^library\//, '');

/** The images by their digests: as a reference writes one, and as a kustomization does, its digest on a line of its own under its name. */
function images(path: string, text: string): ImagePlace[] {
    const found: ImagePlace[] = [];
    for (const m of text.matchAll(/@sha256:([0-9a-f]{64})/g)) {
        const reference = /[\w./:-]*$/.exec(text.slice(text.lastIndexOf('\n', m.index) + 1, m.index))![0];
        const [, name = '', tag = null] = /^(.*?)(?::([\w.-]+))?$/.exec(reference)!;
        if (name !== '') found.push({ name: imageName(name), tag, digest: m[1]!, path, line: lineAt(text, m.index) });
    }
    for (const m of text.matchAll(/^ *digest: *["']?sha256:([0-9a-f]{64})/gm)) {
        const entry = text.slice(text.lastIndexOf('- name:', m.index), m.index) + text.slice(m.index).split(/\n *- /, 1)[0]!;
        const name = /\bnewName: *["']?([\w./:-]+)/.exec(entry)?.[1] ?? /- name: *["']?([\w./:-]+)/.exec(entry)?.[1] ?? '';
        found.push({ name: imageName(name), tag: /\bnewTag: *["']?([\w.-]+)/.exec(entry)?.[1] ?? null, digest: m[1]!, path, line: lineAt(text, m.index) });
    }
    return found;
}

/** The files held to a sha256, as `sha256sum` writes the pair and as a list writes it, the file first. */
function sums(path: string, text: string): SumPlace[] {
    if (SOURCE.test(path)) return [];
    return [...text.matchAll(/(?<![0-9a-f:])[0-9a-f]{64}(?![0-9a-f])/g)].flatMap((m) => {
        const before = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
        const file = /^[ \t]+\*?([^\s"'|\\]+)/.exec(text.slice(m.index + 64, m.index + 464))?.[1] ?? /([^\s"'|=]+\.[a-z]+) $/.exec(before.slice(-400))?.[1];
        return file === undefined ? [] : [{ file: file.split('/').pop()!, sha256: m[0], path, line: lineAt(text, m.index) }];
    });
}

export function pinsOf(tree: Tree): Pins {
    const packages = runtimePackages(tree);
    const read = [...tree].filter(([path]) => !LOCK.test(path));
    // An action's name may hold a thing's, `actions/setup-node`, and its tag is the action's own.
    const said = read.map(([path, text]) => [path, path.startsWith('.github/') ? text.replace(USES, '') : text] as const);
    return {
        places: [
            ...THINGS.flatMap((thing) => said.flatMap(([path, text]) => mentions(thing, path, text))),
            ...read.flatMap(([path, text]) => actions(path, text)),
            ...[...tree].flatMap(([path, text]) => runtime(path, text, packages)),
        ],
        images: read.flatMap(([path, text]) => images(path, text)),
        sums: read.flatMap(([path, text]) => sums(path, text)),
    };
}

/** What a thing is called: an action by its repository, what a runtime runs by its own name and the runtime's. */
export function nameOf(key: string): string {
    const [, which, name] = /^(ner|judge):(.+)$/.exec(key) ?? [];
    if (which === undefined) return THINGS.find((thing) => thing.key === key)?.name ?? key;
    const runtimeOf = which === 'ner' ? 'the NER' : 'the judge';
    return name === 'weights' ? `${runtimeOf}'s weights` : `${runtimeOf}'s ${name!}`;
}

/** The places by what they say, or by what they are of. */
function grouped<P>(places: readonly P[], by: (place: P) => string): [said: string, group: P[]][] {
    const groups = new Map<string, P[]>();
    for (const place of places) groups.set(by(place), [...(groups.get(by(place)) ?? []), place]);
    return [...groups];
}

/** The version most places name whole: the one the tree is pinned to. */
export function pinned(places: readonly Place[], key: string): string | null {
    const groups = grouped(places.filter((place) => place.thing === key && place.whole), (place) => place.says);
    return groups.sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? null;
}

export const at = (place: At): string => `${place.path}:${place.line}`;

/** The places that say another thing than most do, each with what the others say; where no saying has more places than another, all of them. */
function differing<P extends At>(places: readonly P[], says: (place: P) => string, called: (place: P) => string): Finding[] {
    const groups = grouped(places, says);
    const most = Math.max(0, ...groups.map(([, group]) => group.length));
    const agreed = groups.filter(([, group]) => group.length === most);
    return places.filter((place) => agreed.length > 1 || agreed[0]![0] !== says(place)).map((place) => {
        const others = (agreed.length > 1 ? groups : agreed).filter(([said]) => said !== says(place))
            .map(([said, group]) => `${group.length === 1 ? `${at(group[0]!)} says` : `${group.length} other places, ${at(group[0]!)} the first, say`} ${said}`);
        return { path: place.path, line: place.line, what: `${called(place)} ${says(place)}, where ${others.join('; ')}` };
    });
}

/** The versions of a thing's line -- of the pin itself, where it follows none -- that stand by its name in words this reads no pin in. */
function unread(thing: Thing, version: string | null, tree: Tree, read: ReadonlySet<string>): Finding[] {
    const looked = thing.line !== null ? String.raw`(?=${literal(thing.line)}\.)${wholeOf(thing)}` : version === null ? null : literal(version);
    if (looked === null) return [];
    const stands = new RegExp(String.raw`(?<![\w.])v?(${looked})(?!\w|\.\d)`, 'g');
    const named = new RegExp(String.raw`(?<![A-Za-z0-9])(?:${thing.written})(?![a-z])`, 'i');
    return [...tree].filter(([path, text]) => !LOCK.test(path) && !SOURCE.test(path) && named.test(text)).flatMap(([path, text]) => {
        const lines = text.split('\n');
        return lines.flatMap((line, i) => [...line.matchAll(stands)].filter((m) => (named.test(line) || named.test(lines[i - 1] ?? '')) && !read.has(`${thing.key} ${m[1]!.replace('%2B', '+')} ${path}:${i + 1}`))
            .map((m) => ({ path, line: i + 1, what: `${thing.name} ${m[1]!}, in words this reads no pin in: write the name right before the version, or name the sentence in EXCEPTIONS (${TABLE})` })));
    });
}

/** What the tree pins and THINGS does not name: an image by its digest, a version set by its name, a release of a project of GitHub's. */
function unknown(tree: Tree, pins: Pins): Finding[] {
    const images = new Set(THINGS.map((thing) => thing.image));
    const written = new RegExp(String.raw`(?<![A-Za-z0-9])(?:${THINGS.map((thing) => thing.written).join('|')})(?![a-z])`, 'i');
    const add = `which ${TABLE} does not name: add it there`;
    return [
        ...pins.images.filter((image) => !images.has(image.name)).map((image) => ({ path: image.path, line: image.line, what: `the image ${image.name}, ${add}` })),
        ...[...tree].filter(([path]) => !LOCK.test(path)).flatMap(([path, text]) => [
            ...[...text.matchAll(/(?<![\w-])((?:[A-Z][A-Z0-9]*_)*)VERSION=["']?v?\d+\.\d/g)].map((m) => ({ m, of: m[1]!, what: `a version set as ${m[1]!}VERSION, of a thing ${add}` })),
            ...[...text.matchAll(/github\.com\/([\w-]+\/[\w.-]+)\/(?:releases\/download|archive\/refs\/tags)\//g)].filter((m) => m[1] !== 'GenesysBrainLLD/brain_core')
                .map((m) => ({ m, of: m[1]!, what: `a release of github.com/${m[1]!}, ${add}` })),
        ].filter(({ of }) => !written.test(of)).map(({ m, what }) => ({ path, line: lineAt(text, m.index), what }))),
    ];
}

/** The exception that a place's line stands under, if one does. */
export function exceptionOf(tree: Tree, place: At, exceptions: readonly Exception[] = EXCEPTIONS): Exception | undefined {
    const line = tree.get(place.path)!.split('\n')[place.line - 1]!;
    return exceptions.find((exception) => exception.path === place.path && line.includes(exception.words));
}

/** What is wrong with the tree's pins: nothing where each thing is at one version everywhere, on the line THINGS keeps it on. */
export function findings(tree: Tree, exceptions: readonly Exception[] = EXCEPTIONS): Finding[] {
    const pins = pinsOf(tree);
    const used = new Set<Exception>();
    const excused = (place: At): boolean => {
        const exception = exceptionOf(tree, place, exceptions);
        if (exception !== undefined) used.add(exception);
        return exception !== undefined;
    };
    const places = pins.places.filter((place) => !excused(place));
    const read = new Set(pins.places.map((place) => `${place.thing} ${place.says} ${at(place)}`));
    const bare = new Set(pins.images.filter((image) => image.tag === null).map((image) => image.name));
    const wrong = [
        ...grouped(places.filter((place) => place.whole), (place) => place.thing).flatMap(([thing, of]) => differing(of, (place) => place.says, () => nameOf(thing))),
        ...THINGS.flatMap((thing) => {
            const version = pinned(places, thing.key);
            const first = places.find((place) => place.thing === thing.key && place.says === version);
            const off = thing.line !== null && version !== null && !`${version}.`.startsWith(`${thing.line}.`);
            return [
                ...(off ? [{ path: first!.path, line: first!.line, what: `${thing.name} ${version}, where ${TABLE} keeps it on ${thing.line}: the two move together` }] : []),
                ...places.filter((place) => place.thing === thing.key && !place.whole && place.says !== thing.line)
                    .map((place) => ({ path: place.path, line: place.line, what: `${thing.name} ${place.says}, where ${TABLE} keeps it on ${thing.line}` })),
                ...unread(thing, version, tree, read).filter((finding) => !excused(finding)),
            ];
        }),
        // One digest a tag; and where a place names an image by its digest alone, one for every tag of it.
        ...grouped(pins.images, (image) => (bare.has(image.name) || image.tag === null ? image.name : `${image.name}:${image.tag}`))
            .flatMap(([name, of]) => differing(of, (image) => `sha256:${image.digest}`, () => `the image ${name} by its digest`)),
        ...grouped(pins.sums, (sum) => sum.file).flatMap(([file, of]) => differing(of, (sum) => sum.sha256, () => `the file ${file} by its sha256`)),
        ...unknown(tree, pins),
    ];
    const table = tree.get(TABLE)?.split('\n') ?? [];
    return [
        ...wrong,
        ...exceptions.filter((e) => !used.has(e)).map((e) => ({
            path: TABLE, line: table.findIndex((line) => line.includes(e.path) && line.includes(e.words)) + 1, what: `the exception for ${e.path}, "${e.words}", which nothing needs any more: take it out`,
        })),
    ];
}
