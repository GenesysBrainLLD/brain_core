// Which release the tree is held to, what its changelog tells and what a person accepted, on small repositories made here; and the
// policy's verdicts by the number the tree is on its way to. Every refusal of the gate that is no difference of a document is here.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { judged, previewOf, refused } from './gate.ts';
import { NotComparable, acceptedIn, firstRelease, holds, lastRelease, namedVersion, sectionsAfter, sectionsOf, takenOut, takenOutInto, tells, toldIn, treeRead, versionOf, writtenOf, type Release, type Version } from './release.ts';
import { lineOf, type Finding, type RuleId } from './rules.ts';

const version = (text: string): Version => versionOf(text) as Version;

/** A small repository, whose commits each write a number and the changelog's sections, and its git. */
function repository(body: (at: { readonly dir: string; readonly git: (...given: string[]) => string; readonly commit: (number: string, ...sections: string[]) => void }) => void): void {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'releases-')));
    const dir = join(root, 'tree');
    mkdirSync(join(dir, 'packages'), { recursive: true });
    const git = (...given: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=A Person', '-c', 'user.email=person@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...given], { encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '-q', '-b', 'main');
    const commit = (number: string, ...sections: string[]): void => {
        writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'a-tree', version: number }));
        writeFileSync(join(dir, 'packages', 'number.txt'), number);
        writeFileSync(join(dir, 'CHANGELOG.md'), ['# Changelog', ...sections.map((name) => `## [${name}]\n\n- One thing.`)].join('\n\n'));
        git('add', '.');
        git('commit', '-q', '--allow-empty', '-m', `make it ${number}`);
    };
    try { body({ dir, git, commit }); } finally { rmSync(root, { recursive: true, force: true }); }
}

const last = (dir: string): string => lastRelease(dir, namedVersion(dir), sectionsOf(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'))).tag;
const refuses = (dir: string, words: RegExp): void => { assert.throws(() => last(dir), (error: unknown) => error instanceof NotComparable && words.test(error.message)); };

test('the last release, from its own commit to the next one', () => {
    repository(({ dir, git, commit }) => {
        commit('1.0.0', '1.0.0');
        refuses(dir, /no release's tag is behind the head, in this clone: git fetch https:/);
        git('tag', 'v1.0.0');
        commit('1.0.1-dev', 'Unreleased', '1.0.0');
        assert.equal(last(dir), 'v1.0.0', 'on the way to it');
        commit('1.0.1-dev', 'Unreleased', '1.0.1', '1.0.0');
        refuses(dir, /CHANGELOG\.md tells 1\.0\.1, and package\.json is still on its way there, 1\.0\.1-dev: the commit that makes a release takes -dev off, .*; where it is out, this clone lacks its tag: git fetch https:\S+ 'refs\/tags\/v\*:refs\/tags\/v\*', and package\.json names the number after it/);
        commit('1.0.1', 'Unreleased', '1.0.1', '1.0.0');
        assert.equal(last(dir), 'v1.0.0', 'the commit that makes it');
        git('tag', '-a', '-m', 'the next', 'v1.0.1');
        assert.equal(last(dir), 'v1.0.0', 'and once it is tagged');
        commit('1.0.1', 'Unreleased', '1.0.1', '1.0.0');
        refuses(dir, /v1\.0\.1 is released, and package\.json still names 1\.0\.1/);
        commit('1.0.1-dev', 'Unreleased', '1.0.1', '1.0.0');
        refuses(dir, /name the number after it, with -dev/);
        commit('1.0.2-dev', 'Unreleased', '1.0.1', '1.0.0');
        assert.equal(last(dir), 'v1.0.1', 'the first commit after it');
        commit('1.0.0-dev', 'Unreleased', '1.0.1');
        refuses(dir, /v1\.0\.0 is released/);
        commit('0.9.0', 'Unreleased', '1.0.1');
        refuses(dir, /package\.json names 0\.9\.0, and v1\.0\.1 is behind the head/);
        // A tag of whoever cloned it, written as a release's: which are ours is said, by the command that lists them.
        commit('1.0.2-dev', 'Unreleased', '1.0.1', '1.0.0');
        const OURS = String.raw`: name the number after it, with -dev; if v\d\.0\.\d is a tag of your own, which git ls-remote --tags https://\S+ 'v\*' does not list, give it a name that is not a release's`;
        git('tag', 'v3.0.0');
        refuses(dir, new RegExp(`package\\.json names 1\\.0\\.2, and v3\\.0\\.0 is behind the head${OURS}`));
        git('tag', '-d', 'v3.0.0');
        git('tag', 'v1.0.2');
        refuses(dir, new RegExp(`v1\\.0\\.2 is released, and package\\.json still names 1\\.0\\.2${OURS}`));
        git('tag', '-d', 'v1.0.2');
        // A tag that is no release's, and one of another line, are none of its own.
        commit('1.1.0-dev', 'Unreleased', '1.0.1');
        for (const tag of ['v1.1.0-dev', 'vector', 'x9.0.0']) git('tag', tag);
        git('checkout', '-q', '-b', 'release/1.0', 'v1.0.1');
        commit('1.0.2', 'Unreleased', '1.0.2', '1.0.1');
        git('tag', 'v1.0.2');
        assert.equal(last(dir), 'v1.0.1');
        git('checkout', '-q', 'main');
        assert.equal(last(dir), 'v1.0.1');
    });
});

test('the release that began the major is the lowest of its number behind the head, and none where the tree begins it', () => {
    repository(({ dir, git, commit }) => {
        const first = (): string | undefined => firstRelease(dir, namedVersion(dir))?.tag;
        for (const number of ['0.9.0', '1.0.0', '1.0.1', '1.1.0', '2.0.0']) {
            commit(number, number);
            git('tag', `v${number}`);
            assert.equal(first(), number.startsWith('1.') && number !== '1.0.0' ? 'v1.0.0' : undefined, number);
            commit(number.replace(/\d$/, '9-dev'), 'Unreleased', number);
            assert.equal(first(), { 0: 'v0.9.0', 1: 'v1.0.0', 2: 'v2.0.0' }[number[0] as string], `after ${number}`);
        }
        commit('3.0.0-dev', 'Unreleased');
        assert.equal(first(), undefined, 'on the way to a new one');
        const head = git('rev-parse', 'HEAD').trim();
        commit('3.0.0', '3.0.0');
        git('tag', 'v3.0.0');
        git('checkout', '-q', head);
        commit('3.1.0-dev', 'Unreleased');
        assert.equal(first(), undefined, 'what is not behind the head is none of its own');
    });
});

test('a clone that cannot tell which release is the last is refused, with the command that brings it', () => {
    repository(({ dir, git, commit }) => {
        commit('1.0.0', '1.0.0');
        git('tag', 'v1.0.0');
        commit('1.0.1', 'Unreleased', '1.0.1', '1.0.0');
        commit('1.0.2-dev', 'Unreleased', '1.0.1', '1.0.0');
        refuses(dir, /CHANGELOG\.md tells 1\.0\.1, and this clone lacks its tag: git fetch https:\S+ 'refs\/tags\/v\*:refs\/tags\/v\*'/);
        const shallow = join(dir, '..', 'shallow');
        execFileSync('git', ['clone', '-q', '--depth', '1', `file://${dir}`, shallow], { stdio: 'ignore', timeout: 60_000 });
        refuses(shallow, /git fetch --unshallow --tags/);
        rmSync(join(shallow, '.git'), { recursive: true });
        refuses(shallow, /is no clone/);
        writeFileSync(join(dir, 'package.json'), '{}');
        refuses(dir, /package\.json names no release/);
        writeFileSync(join(dir, 'package.json'), '{"version":"1.0.2-rc.1"}');
        refuses(dir, /it is "1\.0\.2-rc\.1"/);
    });
});

test('the last release is the highest number behind the head, however near another is', () => {
    repository(({ dir, git, commit }) => {
        commit('1.0.1', 'Unreleased', '1.0.1');
        git('tag', 'v1.0.1');
        // A fix released from a commit of its own, which main took as another: what it holds is not behind the head.
        git('checkout', '-q', '-b', 'fix');
        commit('1.0.2', 'Unreleased', '1.0.2', '1.0.1');
        git('tag', 'v1.0.2');
        git('checkout', '-q', 'main');
        commit('1.0.2-dev', 'Unreleased', '1.0.1');
        commit('1.0.2', 'Unreleased', '1.0.2', '1.0.1');
        assert.equal(last(dir), 'v1.0.1', 'the commit that makes it, on main');
        commit('1.1.0-dev', 'Unreleased', '1.0.2', '1.0.1');
        refuses(dir, /tells 1\.0\.2, and v1\.0\.2 is not behind the head: merge the commit it is on/);
        git('merge', '-q', '-s', 'ours', '-m', 'the release', 'v1.0.2');
        assert.equal(last(dir), 'v1.0.2');
        // One released later from an older commit, and merged: nearer than the release of a higher number it does not hold.
        commit('1.1.0', 'Unreleased', '1.1.0', '1.0.2', '1.0.1');
        git('tag', 'v1.1.0');
        git('checkout', '-q', 'fix');
        for (const number of ['1.0.3-dev', '1.0.3-dev', '1.0.3']) commit(number, 'Unreleased', '1.0.3', '1.0.2', '1.0.1');
        git('tag', 'v1.0.3');
        git('checkout', '-q', 'main');
        git('merge', '-q', '-s', 'ours', '-m', 'the fix', 'v1.0.3');
        commit('1.2.0-dev', 'Unreleased', '1.0.3', '1.1.0', '1.0.2', '1.0.1');
        assert.equal(last(dir), 'v1.1.0');
    });
});

test('the tags are read alike whatever the settings of who runs it, and beside a branch of the same name', () => {
    repository(({ dir, git, commit }) => {
        commit('1.0.0', '1.0.0');
        git('tag', '-a', '-m', 'the first', 'v1.0.0');
        const first = git('rev-parse', 'HEAD');
        commit('1.0.1', 'Unreleased', '1.0.1', '1.0.0');
        git('tag', 'v1.0.1');
        commit('1.0.2-dev', 'Unreleased', '1.0.1', '1.0.0');
        for (const [name, value] of [['column.tag', 'always'], ['column.ui', 'always'], ['color.ui', 'always'], ['tag.sort', '-refname'], ['core.warnAmbiguousRefs', 'true']] as const) git('config', name, value);
        git('branch', 'v1.0.1', 'v1.0.0^{commit}');
        const found = (number: string) => lastRelease(dir, version(number), []);
        assert.deepEqual(found('1.0.2-dev'), { tag: 'v1.0.1', commit: git('rev-parse', 'HEAD~1'), version: version('1.0.1') });
        git('checkout', '-q', '--detach', 'HEAD~1');
        assert.deepEqual(found('1.0.1'), { tag: 'v1.0.0', commit: first, version: version('1.0.0') }, 'the commit an annotated tag is on, and no other');
    });
});

test("a release's packages are taken from its commit, not from the tree", () => {
    repository(({ dir, git, commit }) => {
        commit('1.0.0', '1.0.0');
        git('tag', 'v1.0.0');
        commit('1.0.1-dev', 'Unreleased', '1.0.0');
        const folder = takenOut(dir, lastRelease(dir, namedVersion(dir), []));
        try {
            assert.equal(readFileSync(join(folder, 'packages', 'number.txt'), 'utf8'), '1.0.0');
            assert.equal(existsSync(join(folder, 'CHANGELOG.md')), false);
        } finally { rmSync(folder, { recursive: true, force: true }); }
    });
});

test("a release is taken out whole, each byte as it was committed whatever the clone says of its files, and the clone stays as it was", () => {
    repository(({ dir, git, commit }) => {
        writeFileSync(join(dir, '.gitattributes'), '*.md export-ignore\npackages/number.txt export-ignore\n*.sh ident\n');
        symlinkSync('number.txt', join(dir, 'packages', 'link.txt'));
        const files = { 'é name, two.sh': '# $Id$\none\n\ntwo\n', 'a\ttab.txt': 'one', 'bytes.bin': Buffer.from([0, 10, 13, 10, 255, 10]), 'empty.txt': '' };
        for (const [name, holds] of Object.entries(files)) writeFileSync(join(dir, 'packages', name), holds, { mode: name.endsWith('.sh') ? 0o755 : 0o644 });
        commit('1.0.0', '1.0.0');
        const release = { tag: 'v1.0.0', commit: git('rev-parse', 'HEAD'), version: version('1.0.0') };
        git('rm', '-q', '-r', 'packages/link.txt');
        writeFileSync(join(dir, '.gitattributes'), '* text eol=crlf\n');
        git('config', 'core.autocrlf', 'true');
        commit('1.0.1-dev', 'Unreleased', '1.0.0');
        writeFileSync(join(dir, 'staged.txt'), '');
        git('add', 'staged.txt');
        git('sparse-checkout', 'set', 'none');
        assert.equal(existsSync(join(dir, 'packages')), false, 'the clone holds a part of its files');
        const folder = join(dir, '..', 'taken');
        mkdirSync(folder);
        takenOutInto(folder, dir, release, []);
        assert.deepEqual(readdirSync(folder).sort(), ['.gitattributes', 'CHANGELOG.md', 'package.json', 'packages']);
        assert.deepEqual(readdirSync(join(folder, 'packages')).sort(), ['a\ttab.txt', 'bytes.bin', 'empty.txt', 'link.txt', 'number.txt', 'é name, two.sh']);
        for (const [name, holds] of Object.entries(files)) assert.deepEqual(readFileSync(join(folder, 'packages', name)), Buffer.from(holds), name);
        assert.deepEqual([readlinkSync(join(folder, 'packages', 'link.txt')), readFileSync(join(folder, 'packages', 'link.txt'), 'utf8'), statSync(join(folder, 'packages', 'é name, two.sh')).mode & 0o111, statSync(join(folder, 'packages', 'empty.txt')).mode & 0o111], ['number.txt', '1.0.0', 0o111, 0]);
        assert.equal(git('status', '--porcelain'), 'A  staged.txt');
        // Another repository's commit: what it holds is not here, and is not passed over.
        git('update-index', '--add', '--cacheinfo', `160000,${release.commit},packages/theirs`);
        git('commit', '-q', '-m', 'name another repository');
        assert.throws(() => takenOutInto(folder, dir, { ...release, commit: git('rev-parse', 'HEAD') }, []), (error: unknown) => error instanceof NotComparable && /^packages\/theirs in v1\.0\.0 is a commit of another repository, whose files this one does not hold/.test(error.message));
    });
});

test('the tree a command reads is told by its number and its commit, and by what is in none', () => {
    repository(({ dir, git, commit }) => {
        commit('1.0.1-dev', 'Unreleased');
        const at = `1.0.1-dev, at ${git('rev-parse', 'HEAD').slice(0, 12)}`;
        assert.equal(treeRead(dir), at);
        writeFileSync(join(dir, 'more.txt'), '');
        const changed = `${at} with changes that are in no commit: what is released is a commit`;
        assert.equal(treeRead(dir), changed);
        git('config', 'status.showUntrackedFiles', 'no');
        assert.equal(treeRead(dir), changed, 'whatever the settings of whoever runs it leave unsaid');
    });
});

test('a change is told by a name of its own, whole and in a code span, under the section of the release being made', () => {
    const sections = sectionsOf('# Changelog\n\n## [Unreleased]\n\n- `since` on `gb search --from <date>`, and\n  `a name\n  over two lines`. Not label.\n\n## [1.0.0] - 2026-12-22\n\n- `label`\n\n[1.0.0]: https://example.invalid\n');
    assert.deepEqual(sections.map(({ name }) => name), ['Unreleased', '1.0.0']);
    const unreleased = toldIn(sections, version('1.0.1-dev'));
    const TOLD: ReadonlyArray<readonly [string, boolean]> = [['since', true], ['gb search', true], ['--from', true], ['from', false], ['search', true], ['sin', false], ['label', false], ['a name over two lines', true], ['', false]];
    assert.deepEqual(TOLD.map(([name]) => [name, tells(unreleased, [name])]), TOLD);
    assert.ok(tells(unreleased, ['label', 'since']), 'any of its names');
    assert.equal(toldIn(sections, version('1.0.0')).text.includes('`label`'), true);
    assert.throws(() => toldIn(sections, version('1.0.1')), /no section \[1\.0\.1\]/);
});

const finding = (rule: RuleId, more: Partial<Finding> = {}): Finding => ({ rule, place: 'Thing.colour', detail: '', names: ['colour'], operations: ['readThing'], marks: [], ...more });
const RELEASE: Release = { tag: 'v1.0.2', commit: 'f'.repeat(40), version: version('1.0.2') };

test('what came after a release is told by the later ones\' sections and by Unreleased; its words are found wherever their lines break', () => {
    const sections = sectionsOf('# Changelog\n\n## [Unreleased]\n\n- A thing has\n  a weight.\n\n## [1.10.0]\n\n- b\n\n## [1.2.0]\n\n- c\n\n## [1.0.0]\n\n- d\n');
    const after = (number: string): readonly string[] => sectionsAfter(sections, { tag: `v${number}`, commit: '', version: version(number) }).map(({ name }) => name);
    assert.deepEqual([after('1.0.0'), after('1.2.0'), after('1.10.0'), after('0.9.0')], [['Unreleased', '1.10.0', '1.2.0'], ['Unreleased', '1.10.0'], ['Unreleased'], ['Unreleased', '1.10.0', '1.2.0', '1.0.0']]);
    const [unreleased] = sections;
    assert.deepEqual(['A thing has a weight.', 'has\n a  weight', 'a weigh.', 'c'].map((words) => holds(unreleased!, words)), [true, true, false, false]);
    assert.deepEqual(['1.0.1-dev', '1.0.1'].map((text) => writtenOf(version(text))), ['1.0.1-dev', '1.0.1']);
});

test('what is refused, by the number the tree is on its way to', () => {
    const none = new Set<string>();
    const preview = new Set(['readThing']);
    const NEXT = ['1.0.3-dev', '1.1.0-dev', '2.0.0-dev'];
    const table: ReadonlyArray<readonly [RuleId, ReadonlySet<string>, ...boolean[]]> = [
        ['answer.member.less', none, true, true, false], ['answer.text', none, true, true, false], ['answer.member.more', none, true, false, false], ['answer.envelope', none, true, true, false],
        // An answer that grows where its schema left room for it, or where no SDK reads it, is no other.
        ['answer.member.more.open', none, true, false, false], ['answer.value.more.open', none, true, false, false], ['answer.form.more.open', none, true, false, false], ['output.more', none, true, false, false],
        // What was served as preview promised less: it may change in a minor, and in no patch.
        ['answer.member.less', preview, true, false, false], ['answer.text', preview, true, false, false], ['answer.member.more', preview, true, false, false],
        ['operation.more', none, false, false, false], ['command.more', none, false, false, false], ['command.flag.more', none, false, false, false], ['request.member.more', none, false, false, false], ['answer.closed', none, false, false, false], ['unpromised.less', none, false, false, false], ['words', none, false, false, false], ['number', none, false, false, false],
    ];
    for (const [rule, served, ...expected] of table) assert.deepEqual(NEXT.map((next) => refused(finding(rule), RELEASE.version, version(next), served)), expected, rule);
    assert.equal(refused(finding('answer.member.less', { operations: ['readThing', 'another'] }), RELEASE.version, version('1.1.0'), preview), true, 'one operation of the two was promised');
    assert.equal(refused(finding('command.less'), RELEASE.version, version('1.1.0'), preview), false, 'a command goes with its operation');
    assert.equal(refused(finding('command.less', { operations: [] }), RELEASE.version, version('1.1.0'), preview), true, 'one of no operation is promised');
    const document: JsonObject = { paths: { '/v1/thing': { get: { operationId: 'readThing', 'x-gb-stability': 'preview' }, put: { operationId: 'writeThing', 'x-gb-stability': 'stable' } } } };
    assert.deepEqual([...previewOf(version('1.0.1'), [document])], ['readThing']);
    assert.deepEqual([...previewOf(version('1.0.0'), [document])], [], '1.0.0 called so what it promised');
});

test('a change is told, accepted, or refused with whom it breaks and what to do instead', () => {
    const section = { name: 'Unreleased', text: '- A thing has a `colour`.\n- **Breaking**: a thing no longer says its\n  weight, which `gb` printed to anyone.' };
    const less = finding('answer.member.less', { place: 'Thing.weight', names: ['weight'] });
    const of = (findings: readonly Finding[], accepted: Parameters<typeof judged>[1]['accepted'] = [], next = '1.1.0-dev') => judged(findings, { last: RELEASE, next: version(next), preview: new Set(), section, accepted });
    const [told, untold] = [finding('answer.member.more'), finding('operation.more', { place: 'paintThing', names: ['paintThing', 'gb paint'], operations: [] })];
    assert.deepEqual(of([told]).problems, []);
    assert.deepEqual(of([told]).passed, [told]);
    assert.match(of([told], [], '1.0.3-dev').problems.join(), /^REFUSED {2}Thing\.colour: a member more in an answer.*\n {4}met by {3}readThing\n {4}breaks {3}an SDK, a CLI or an MCP server of 1\.0\.0 that reads it, .*\n {4}instead {2}send it only to who asks/);
    // One that no SDK of 1.0.0 refuses says so, and what none reads says who does.
    const open = of([{ ...told, rule: 'answer.member.more.open' }], [], '1.0.3-dev').problems.join();
    assert.match(open, /^REFUSED {2}Thing\.colour: a member more in an answer, its object declared open\n {4}met by {3}readThing\n {4}breaks {3}a client of somebody's own that refuses what it does not know; no SDK of 1\.0\.0 refuses it\n {4}instead {2}send it only to who asks/);
    assert.match(of([{ ...told, rule: 'output.more' }], [], '1.0.3-dev').problems.join(), /\n {4}breaks {3}a script, or an agent's host, that refuses what it does not know\n {4}instead {2}send it only to who asks/);
    assert.deepEqual(of([{ ...told, rule: 'answer.member.more.open' }], [{ change: lineOf({ ...told, rule: 'answer.member.more.open' }), reason: 'It is asked for.', changelog: 'A thing has a `colour`' }], '1.0.3-dev').problems, [], 'a person accepts it');
    assert.match(of([untold]).problems.join(), /^UNTOLD {3}paintThing: an operation more\n {4}instead {2}say it in CHANGELOG\.md under \[Unreleased\].*naming `paintThing` or `gb paint`/);
    assert.deepEqual(of([finding('words', { names: [] }), finding('answer.closed', { names: [] })]).problems, [], 'words are told to nobody');
    // Two of a kind, what they ask said once.
    const both = of([untold, { ...untold, place: 'another' }, less, { ...less, place: 'Thing.height' }]).problems;
    assert.deepEqual(both.map((problem) => [problem.split(' ')[0], problem.includes('instead')]), [['UNTOLD', false], ['UNTOLD', true], ['REFUSED', false], ['REFUSED', true]]);

    const entry = { change: lineOf(less), reason: 'It told a secret.', changelog: 'a thing no longer says its weight' };
    assert.deepEqual(of([less], [entry]), { problems: [], passed: [], accepted: [less] });
    assert.match(of([less], [{ ...entry, changelog: 'a thing has no weight' }]).problems.join(), /^UNTOLD.*in words that are not there: "a thing has no weight"/s);
    assert.match(of([], [entry]).problems.join(), /^ACCEPTED Thing\.weight: a member less in an answer\n {4}instead {2}take it out/);
    assert.match(of([less], [{ ...entry, change: `${entry.change}.` }]).problems.join('\n'), /REFUSED[\s\S]*ACCEPTED/);
    assert.deepEqual(of([told], [{ ...entry, change: lineOf(told) }]).problems.map((problem) => problem.split(' ')[0]), ['ACCEPTED'], 'what needs no leave is not accepted');
});

test('the list of what a person accepted is read whole, or not at all', () => {
    assert.deepEqual(acceptedIn('[]'), []);
    const entry = { change: 'a', reason: 'b', changelog: 'c' };
    assert.deepEqual(acceptedIn(JSON.stringify([entry])), [entry]);
    for (const wrong of [{}, [1], [{ change: 'a', reason: 'b' }], [{ ...entry, reason: ' ' }], [{ ...entry, more: 'd' }], [{ ...entry, change: 1 }]]) assert.throws(() => acceptedIn(JSON.stringify(wrong)), NotComparable);
});
