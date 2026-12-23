// Which release the tree is on its way to, the one it is compared with, and what is told of the difference: `version` in package.json,
// the tags behind the head, CHANGELOG.md, and the changes a person accepted (accepted.json).
//
// THE LAST RELEASE IS THE HIGHEST NUMBER TAGGED BEHIND THE HEAD, vX.Y.Z, but the tree's own: the commit that makes 1.0.1 is compared with
// 1.0.0 before it is tagged and after, and the commit after it, which names the next number, with 1.0.1. By the number and not by the
// distance: a fix released from an older commit and merged after is nearer than the release it does not hold. Where the clone cannot tell,
// or the last release the changelog tells is not behind the head, the gate refuses and says what to do: a comparison with an older
// release than the last passes what the last one's readers refuse.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What stops the gate before it compares anything, in the words of what to do. */
export class NotComparable extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'NotComparable';
    }
}

/** Where the tags are, whatever a clone calls it: a fork may hold none. */
const PUBLIC = 'https://github.com/GenesysBrainLLD/brain_core';
const FETCH = `git fetch ${PUBLIC} 'refs/tags/v*:refs/tags/v*'`;
/** What to do about a release's tag behind the head. One that whoever cloned it wrote so looks like ours: only the public list tells them apart. */
const passed = (tag: string): string => `name the number after it, with -dev; if ${tag} is a tag of your own, which git ls-remote --tags ${PUBLIC} 'v*' does not list, give it a name that is not a release's`;

/** A release's number, and whether the tree is still on its way to it. */
export type Version = { readonly major: number; readonly minor: number; readonly patch: number; readonly dev: boolean };

export function versionOf(text: string): Version | null {
    const [, major, minor, patch, dev] = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-dev)?$/.exec(text) ?? [];
    return patch === undefined ? null : { major: Number(major), minor: Number(minor), patch: Number(patch), dev: dev !== undefined };
}

export const numberOf = ({ major, minor, patch }: Version): string => `${major}.${minor}.${patch}`;

const order = (one: Version, other: Version): number => one.major - other.major || one.minor - other.minor || one.patch - other.patch;

/** The last release: its tag, its commit and its number. */
export type Release = { readonly tag: string; readonly commit: string; readonly version: Version };

const git = (repo: string, ...given: readonly string[]): string => execFileSync('git', ['-C', repo, ...given], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The releases tagged in the clone, each by its tag's own commit, or those alone behind the head: read by a command no setting of git moves. */
const taggedIn = (repo: string, ...given: readonly string[]): readonly Release[] => git(repo, 'for-each-ref', '--format=%(refname) %(objectname) %(*objectname)', ...given, 'refs/tags/v*').split('\n').flatMap((line) => {
    const [name = '', object = '', peeled = ''] = line.split(' ');
    const tag = name.slice('refs/tags/'.length);
    const version = versionOf(tag.slice(1));
    return version === null || version.dev ? [] : [{ tag, commit: peeled === '' ? object : peeled, version }];
});

/** The number package.json names. */
export function namedVersion(repo: string): Version {
    const { version } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { readonly version?: unknown };
    const named = typeof version === 'string' ? versionOf(version) : null;
    if (named === null) throw new NotComparable(`package.json names no release the tree is on its way to: \`version\` is the number after the last, with -dev, and without it in the commit that makes the release; it is ${JSON.stringify(version ?? null)}`);
    return named;
}

/** The release the tree is compared with: `named` is the number package.json names, `changelog` the sections of CHANGELOG.md. */
export function lastRelease(repo: string, named: Version, changelog: readonly Section[]): Release {
    if (!existsSync(join(repo, '.git'))) throw new NotComparable(`this folder is no clone, and the last release is read from git: git clone ${PUBLIC}`);
    if (git(repo, 'rev-parse', '--is-shallow-repository') === 'true') throw new NotComparable('this clone holds a part of the history, and the last release may be behind it: git fetch --unshallow --tags');
    const head = git(repo, 'rev-parse', 'HEAD');
    const own = `v${numberOf(named)}`;
    const behind = taggedIn(repo, '--merged=HEAD');
    const made = behind.find(({ tag }) => tag === own);
    if (made !== undefined && (named.dev || made.commit !== head)) throw new NotComparable(`${own} is released, and package.json still names ${numberOf(named)}: ${passed(own)}`);
    // The commit that makes a release tells it before it is tagged, and names it without -dev: any other tells what is tagged behind it alone.
    const [told] = changelog.flatMap(({ name }) => versionOf(name) ?? []).filter((version) => named.dev || numberOf(version) !== numberOf(named)).sort((one, other) => order(other, one));
    if (told !== undefined && !behind.some(({ tag }) => tag === `v${numberOf(told)}`)) {
        const here = taggedIn(repo).some(({ tag }) => tag === `v${numberOf(told)}`);
        throw new NotComparable(`CHANGELOG.md tells ${numberOf(told)}, and ${here ? `v${numberOf(told)} is not behind the head: merge the commit it is on, which is what that release holds`
            : numberOf(told) !== numberOf(named) ? `this clone lacks its tag: ${FETCH}`
            : `package.json is still on its way there, ${numberOf(named)}-dev: the commit that makes a release takes -dev off, as it gives the section its number; where it is out, this clone lacks its tag: ${FETCH}, and package.json names the number after it`}`);
    }
    const [highest] = behind.filter(({ tag }) => tag !== own).sort((one, other) => order(other.version, one.version));
    if (highest === undefined) throw new NotComparable(`no release's tag is behind the head, in this clone: ${FETCH}`);
    if (order(named, highest.version) <= 0) throw new NotComparable(`package.json names ${numberOf(named)}, and ${highest.tag} is behind the head: ${passed(highest.tag)}`);
    return highest;
}

/** The release's package.json and packages, taken out of git into a new folder, which whoever asks for it removes. */
export function takenOut(repo: string, { commit }: Release): string {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'genesysbrain-release-')));
    const archive = execFileSync('git', ['-C', repo, 'archive', '--format=tar', commit, 'package.json', 'packages'], { maxBuffer: 1 << 30 });
    execFileSync('tar', ['-xf', '-', '-C', folder], { input: archive });
    return folder;
}

/** A section of the changelog: Unreleased, or a release's number, with all it says. */
export type Section = { readonly name: string; readonly text: string };

export function sectionsOf(changelog: string): readonly Section[] {
    const [, ...parts] = changelog.split(/^## \[/m);
    return parts.map((part) => ({ name: part.slice(0, part.indexOf(']')), text: part.slice(part.indexOf('\n') + 1) }));
}

/** The section the tree's changes are told in: Unreleased, or the release's own in the commit that makes it. */
export function toldIn(sections: readonly Section[], named: Version): Section {
    const name = named.dev ? 'Unreleased' : numberOf(named);
    const section = sections.find((one) => one.name === name);
    if (section === undefined) throw new NotComparable(`CHANGELOG.md has no section [${name}], where the changes since the last release are told`);
    return section;
}

/** Whether a section names one of these in a code span, whole: a member, a value, a command, a path. */
export function tells({ text }: Section, names: readonly string[]): boolean {
    const spans = [...text.matchAll(/(`+)([^`][\s\S]*?)\1/g)].map(([, , span]) => (span as string).replaceAll(/\s+/g, ' ').trim());
    return names.filter((name) => name.trim() !== '').some((name) => {
        const whole = new RegExp(`(?<![\\w/-])${name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/-])`, 'u');
        return spans.some((span) => whole.test(span));
    });
}

/** A change the gate refuses, taken all the same: the line the gate prints of it, why it goes out, and the changelog's words for it. */
export type Accepted = { readonly change: string; readonly reason: string; readonly changelog: string };

const MEMBERS = ['change', 'changelog', 'reason'];

export function acceptedIn(text: string): readonly Accepted[] {
    const list = JSON.parse(text) as unknown;
    const whole = (entry: unknown): entry is Accepted => typeof entry === 'object' && entry !== null && Object.keys(entry).sort().join() === MEMBERS.join() && Object.values(entry).every((value) => typeof value === 'string' && value.trim() !== '');
    if (!Array.isArray(list) || !list.every(whole)) throw new NotComparable('tools/compare/accepted.json is a list of { change, reason, changelog }, each a text');
    return list;
}
