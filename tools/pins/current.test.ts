// ./tools/current on the projects' pages as they stood on one day, with no network (testing/projects.ts): what is behind and what is not, and
// each source in turn with a newer patch, a newer major, a trial, a release withdrawn, a name, a day and a page of another form, a refusal and
// no answer.
//
// @lesson -- a source that has moved, or refuses for the hour's limit, answers something, and a program that read "nothing newer" in it would
// call a thing current for as long as nobody looks: what is not read is said, with its address, and the exit says it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APART, exitOf, factsOf, isBehind, later, nextOf, report, run, standings, type Standing } from './current.ts';
import { findings } from './places.ts';
import { asker, NotRead, type Release } from './sources.ts';
import { ADDRESSES, DAY, EXCEPTED, page, PINNED, ranAlone, repositoryWith, world, type Change } from './testing/projects.ts';
import { THINGS } from './things.ts';

type Row = Record<string, unknown>;
/** One source: the thing it tells of, a version of ours from some releases before, those that came after it, and its page as its project
 * would write it with a release more and with one less. */
interface Source {
    readonly key: string;
    readonly address: string;
    readonly earlier: string;
    /** After the earlier one: version, day and what is said of its flaws, the newest first. */
    readonly after: readonly (readonly [version: string, day: string | null, security: string | null])[];
    /** Where its project writes what the newest changed. */
    readonly notes: string;
    /** The page with another release beside, one of all the lines' newest; a trial of it where `trial`. Absent where a project has none. */
    readonly with?: (text: string, version: string, trial: boolean) => string;
    /** Where its project keeps a list of its releases by their names: the page with a row more, by any name and of any day; how it names a version;
     * and names of another form, that say no trial. */
    readonly list?: { readonly row: (text: string, name: string, day: string) => string; readonly name: (version: string) => string; readonly others: readonly string[] };
    readonly without?: (text: string, version: string) => string;
    /** The next major. */
    readonly major?: string;
}

const inJson = (change: (value: Row[]) => unknown) => (text: string): string => JSON.stringify(change(JSON.parse(text) as Row[]));
const github = (repository: string) => `https://api.github.com/repos/${repository}/releases?per_page=30&page=1`;
/** A source on GitHub: `tag` writes a version's tag. A trial is marked as one, a draft, or a tag that says so with no mark. */
const onGitHub = (repository: string, tag: (version: string) => string, ...others: readonly string[]): Pick<Source, 'address' | 'with' | 'without' | 'list'> => {
    const row = (of: string, marks: Row = {}): Row => ({ tag_name: of, draft: false, prerelease: false, published_at: '2026-12-25T01:00:00Z', html_url: `https://github.com/${repository}/releases/tag/${of}`, body: null, ...marks });
    return {
        address: github(repository),
        list: { others, name: tag, row: (text, name, day) => inJson((rows) => [row(name, { published_at: `${day}T01:00:00Z` }), ...rows])(text) },
        with: (text, version, trial) => inJson((rows) => [...(trial ? [row(tag(version), { prerelease: true }), row(tag(version), { draft: true }), row(`${tag(version)}-rc.1`)] : [row(tag(version))]), ...rows])(text),
        without: (text, version) => inJson((rows) => rows.filter((of) => of.tag_name !== tag(version)))(text),
    };
};
const v = (version: string): string => `v${version}`;
/** A source on PyPI, where a release withdrawn keeps its place and its files say it. */
const onPyPI = (name: string, ...others: readonly string[]): Pick<Source, 'address' | 'with' | 'without' | 'list'> => {
    const row = (text: string, version: string, day: string, yanked = false) => JSON.stringify({ releases: { ...(JSON.parse(text) as { releases: Row }).releases, [version]: [{ upload_time_iso_8601: `${day}T01:00:00.123456Z`, yanked }] } });
    return {
        address: `https://pypi.org/pypi/${name}/json`,
        list: { others, name: (version) => version, row },
        with: (text, version, trial) => row(text, trial ? `${version}rc1` : version, '2026-12-25'),
        without: (text, version) => row(text, version, '2026-12-25', true),
    };
};

const POSTGRES = 'https://www.postgresql.org/versions.json';
const SOURCES: readonly Source[] = [
    {
        key: 'node', notes: 'https://nodejs.org/en/blog/release/v24.24.0', address: 'https://nodejs.org/dist/index.json', earlier: '24.22.0', after: [['24.24.0', '2026-12-07', 'Node.js calls it a security release'], ['24.23.0', '2026-11-30', null]], major: '28.24.1',
        list: { others: ['v24.25', '24.25.0', 'v24.25.0-1'], name: v, row: (text, name, day) => inJson((rows) => [{ version: name, date: day, lts: false, security: false }, ...rows])(text) },
        with: (text, version, trial) => inJson((rows) => [{ version: v(trial ? `${version}-rc.1` : version), date: '2026-12-25', lts: false, security: false }, ...rows])(text),
        without: (text, version) => inJson((rows) => rows.filter((row) => row.version !== v(version)))(text),
    },
    {
        key: 'postgres', notes: 'https://www.postgresql.org/docs/release/17.12/', address: POSTGRES, earlier: '17.10', major: '20.1',
        after: [['17.12', '2026-11-12', 'PostgreSQL says it corrects CVE-2026-120154, CVE-2026-120153'], ['17.11', null, 'PostgreSQL says it corrects CVE-2026-19385']],
        with: (text, version, trial) => inJson((rows) => [...rows, { major: '20', latestMinor: trial ? 'beta1' : version.split('.')[1], relDate: '2026-12-25', eolDate: '2031-11-01', supported: !trial }])(text),
        without: (text) => inJson((rows) => rows.map((row) => (row.major === '17' ? { ...row, latestMinor: '11' } : row)))(text),
    },
    {
        key: 'pgvector', notes: 'https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md', address: 'https://raw.githubusercontent.com/pgvector/pgvector/master/CHANGELOG.md', earlier: '0.8.6', after: [['1.0.0', '2026-12-08', null], ['0.8.7', '2026-10-01', null]], major: '2.0.0',
        list: { others: ['1.1', 'v1.1.0', 'Version 1.1.0'], name: (version) => version, row: (text, name, day) => `## ${name} (${day})\n\n- A change\n\n${text}` },
        with: (text, version, trial) => `## ${version} (${trial ? 'unreleased' : '2026-12-25'})\n\n- A change\n\n${text}`,
        without: (text, version) => text.replace(new RegExp(String.raw`^## ${version} [\s\S]*?(?=^## )`, 'm'), ''),
    },
    { key: 'pg_textsearch', notes: 'https://github.com/timescale/pg_textsearch/releases/tag/v1.7.0', ...onGitHub('timescale/pg_textsearch', v, 'v1.8', 'pg_textsearch-1.8.0'), earlier: '1.6.0', after: [['1.7.0', '2026-12-24', null], ['1.6.1', '2026-12-05', null]], major: '2.0.0' },
    { key: 'pgbouncer', notes: 'https://github.com/pgbouncer/pgbouncer/releases/tag/pgbouncer_1_26_2', ...onGitHub('pgbouncer/pgbouncer', (version) => `pgbouncer_${version.replaceAll('.', '_')}`, 'pgbouncer_1_27', 'pgbouncer-1.27.0'), earlier: '1.26.1', after: [['1.26.2', '2026-12-15', 'its notes name CVE-2026-145678, CVE-2025-2291, CVE-2026-145679 and 2 more']], major: '2.0.0' },
    {
        key: 'haproxy', notes: 'https://www.haproxy.org/download/3.4/src/CHANGELOG', address: 'https://www.haproxy.org/', earlier: '3.4.10', after: [['3.4.11', '2026-12-23', null]], major: '4.0.1',
        with: (text, version, trial) => text.replace('<table>', `<table>\n<tr align=center>\n<td>${version.slice(0, 3)}${trial ? '-dev' : ''}</td><td>2026-12-25</td><td>2032-Q2 (LTS)</td><td>${trial ? `${version.slice(0, 3)}-dev1` : version}</td><td>2026-12-25</td>\n</tr>`),
        without: (text, version) => text.replaceAll(version, '3.4.10'),
    },
    {
        key: 'debian-archive', notes: 'https://www.debian.org/lts/security/', address: 'https://www.debian.org/lts/security/', earlier: '20261220T000000Z',
        after: [['20261224T235959Z', '2026-12-24', '5 security updates since ours: c-ares, ruby-rack, sssd, bubblewrap, davical']],
    },
    {
        key: 'python', notes: 'https://www.python.org/downloads/release/python-31118/', address: 'https://www.python.org/api/v2/downloads/release/?is_published=true&pre_release=false', earlier: '3.11.17', major: '4.0.0',
        after: [['3.11.18', '2026-10-25', 'Python 3.11 takes security corrections alone']],
        list: {
            others: ['Python 3.12', 'Python 3.11.19 (again)', 'Python release 3.11.19', 'CPython 3.11.19', '3.11.19'], name: (version) => `Python ${version}`,
            row: (text, name, day) => inJson((rows) => [{ name, pre_release: false, release_date: `${day}T01:00:00Z` }, ...rows])(text),
        },
        with: (text, version, trial) => inJson((rows) => [...(trial ? [{ name: `Python ${version}rc1`, pre_release: true }, { name: `Python ${version}rc1`, pre_release: false }, { name: `Python ${version}`, pre_release: true }] : [{ name: `Python ${version}`, pre_release: false }]).map((row) => ({ ...row, release_date: '2026-12-25T01:00:00Z' })), ...rows])(text),
        without: (text, version) => inJson((rows) => rows.filter((row) => row.name !== `Python ${version}`))(text),
    },
    { key: 'uv', notes: 'https://github.com/astral-sh/uv/releases/tag/0.14.0', ...onGitHub('astral-sh/uv', (version) => version, '0.15', 'uv-0.15.0'), earlier: '0.13.5', after: [['0.14.0', '2026-12-17', null], ['0.13.17', '2026-12-16', null], ['0.13.10', '2026-11-24', 'its notes name GHSA-vjvj-3m3f-fgmm']], major: '1.0.0' },
    { key: 'k3s', notes: 'https://github.com/k3s-io/k3s/releases/tag/v1.37.4%2Bk3s1', ...onGitHub('k3s-io/k3s', v, 'v1.37.5', 'v1.37.5+rke2r1'), earlier: '1.37.3+k3s1', after: [['1.37.4+k3s1', '2026-12-16', null]], major: '1.38.1+k3s1' },
    { key: 'container-toolkit', notes: 'https://github.com/NVIDIA/nvidia-container-toolkit/releases/tag/v1.20.3', ...onGitHub('NVIDIA/nvidia-container-toolkit', v, 'v1.21', 'libnvidia-container-1.20.4'), earlier: '1.20.2', after: [['1.20.3', '2026-12-14', null]], major: '2.0.0' },
    { key: 'device-plugin', notes: 'https://github.com/NVIDIA/k8s-device-plugin/releases/tag/v0.20.2', ...onGitHub('NVIDIA/k8s-device-plugin', v, 'v0.21', 'nvidia-device-plugin-0.20.3'), earlier: '0.20.1', after: [['0.20.2', '2026-11-17', null]], major: '1.0.0' },
    {
        key: 'keycloak', notes: 'https://github.com/keycloak/keycloak/releases/tag/26.8.4', ...onGitHub('keycloak/keycloak', (version) => version, '27.0', 'keycloak-26.8.5'), earlier: '26.8.2', major: '27.0.0',
        after: [['26.8.4', '2026-12-21', 'its notes name CVE-2026-118425, CVE-2026-28367, CVE-2026-28368 and 2 more'], ['26.8.3', '2026-12-15', 'its notes name CVE-2026-18967, CVE-2026-97176, CVE-2026-105302 and 2 more']],
    },
    {
        key: 'actions/checkout', notes: 'https://github.com/actions/checkout/releases/tag/v7.0.1', ...onGitHub('actions/checkout', (version) => `v${version}.0.1`, '8.0.0', 'release-8'), earlier: '5', after: [['7', '2026-07-20', null], ['6', '2026-07-20', null]], major: '8',
        without: (text, version) => inJson((rows) => rows.filter((row) => !String(row.tag_name).startsWith(`v${version}.`)))(text),
    },
    { key: 'judge:tokenizers', notes: 'https://pypi.org/project/tokenizers/1.0.1/', ...onPyPI('tokenizers', '1!0.1.0', '1.1.0-final'), earlier: '0.23.3', after: [['1.0.1', '2026-12-24', null]], major: '2.0.0' },
    { key: 'ner:weights', notes: 'https://huggingface.co/fastino/gliner2-privacy-filter-PII-multi/commits/main', address: 'https://huggingface.co/api/models/fastino/gliner2-privacy-filter-PII-multi', earlier: PINNED['ner:weights']!, after: [['bb79244e189b0b5ae62b0abe00922b5931800864', '2026-12-08', null]] },
];
const lineOf = (key: string): string | null => THINGS.find((thing) => thing.key === key)?.line ?? null;
const told = (releases: readonly Release[]) => releases.map((release) => [release.version, release.day, release.security]);

/** A world's answer on one source, and that of every other thing beside the same tree's on the day's own pages. */
async function answerOf(source: Pick<Source, 'key'>, change: Change): Promise<Standing> {
    const [of, before] = await Promise.all([world(change).standings(), world({ pinned: change.pinned }).standings()]);
    for (const [key, standing] of of) if (key !== source.key) assert.deepEqual(standing, before.get(key), `${key}, beside ${source.key}`);
    return of.get(source.key)!;
}

test('what is behind on the day the pages were read, each thing asked of its own project and of nobody else', async () => {
    const { standings: ask, asked, tree } = world();
    const all = await ask();
    assert.deepEqual([...all.values()].filter(isBehind).map((of) => `${of.key} ${of.ours} -> ${of.since[0]!.version}`), [
        'pgvector 0.8.7 -> 1.0.0', 'pg_textsearch 1.5.1 -> 1.7.0', 'haproxy 3.4.10 -> 3.4.11', 'debian-archive 20261221T000000Z -> 20261224T235959Z', 'uv 0.13.5 -> 0.14.0', 'k3s 1.37.3+k3s1 -> 1.37.4+k3s1',
        'keycloak 26.8.1 -> 26.8.4', 'actions/checkout 5 -> 7', 'actions/upload-artifact 6 -> 7', 'judge:mlx 0.32.4 -> 0.33.0', 'judge:tokenizers 0.23.3 -> 1.0.1', 'judge:transformers 5.24.0 -> 5.27.1', 'ner:gliner2 2.1.0 -> 2.2.2',
        'ner:torch 2.14.1 -> 2.16.0', 'ner:transformers 5.16.1 -> 5.27.1', `ner:weights ${PINNED['ner:weights']} -> bb79244e189b0b5ae62b0abe00922b5931800864`,
    ]);
    assert.deepEqual([...all.values()].flatMap((of) => of.unread), []);
    assert.deepEqual([...all.values()].flatMap((of) => (of.end === null ? [] : [[of.key, of.line, of.end.day, of.end.said, of.end.page]])), [
        ['node', '24', '2028-04-30', '2028-04-30', 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json'],
        ['postgres', '17', '2029-11-08', '2029-11-08', 'https://www.postgresql.org/support/versioning/'],
        ['haproxy', '3.4', '2031-04-01', '2031-Q2 (LTS)', 'https://www.haproxy.org/'],
        ['debian', '12', '2028-06-30', '2028-06-30, by its long-term support', 'https://www.debian.org/releases/'],
        ['python', '3.11', '2027-10-01', 'October 2027', 'https://devguide.python.org/versions/'],
        ['k3s', '1.37', '2027-10-28', '2027-10-28, Kubernetes 1.37\'s own', 'https://kubernetes.io/releases/'],
        ['ubuntu', '24.04', '2029-05-01', 'May 2029', 'https://ubuntu.com/about/release-cycle'],
    ], 'an end told by its month or its quarter alone is taken for its first day');
    assert.deepEqual([...all.values()].filter((of) => of.apart).map((of) => of.key), ['judge:mlx', 'judge:mlx-lm', 'judge:tokenizers', 'judge:transformers', 'judge:weights', 'ner:gliner2', 'ner:torch', 'ner:transformers', 'ner:weights']);
    assert.deepEqual(['actions/checkout', 'ner:torch', 'ner:weights', 'judge:mlx', 'judge:weights'].map((key) => all.get(key)!.use), ['a step of the workflows, pinned by its major', 'what the masker\'s first model, which finds names, runs on',
        'what the masker\'s first model, which finds names, is', 'what the masker\'s second model, which judges them, runs on', 'what the masker\'s second model, which judges them, is']);
    const keycloak = all.get('keycloak')!;
    assert.deepEqual(['node', 'k3s'].map((key) => all.get(key)!.places.map((place) => `${place.path}:${place.line}`)), [['images/Dockerfile:1', 'images/Dockerfile:1'], ['guide.md:1', 'cluster/README.md:1', 'cluster/README.md:3']],
        'neither the line alone, which a raise leaves, nor what EXCEPTIONS names');
    assert.deepEqual(keycloak.places.map((place) => `${place.path}:${place.line}`), ['.github/workflows/ci.yml:3', '.github/workflows/ci.yml:3'], 'the places a raise changes: its version, its digest');
    assert.deepEqual([keycloak.image, all.get('haproxy')!.image, all.get('k3s')!.image], ['quay.io/keycloak/keycloak:26.8.4@sha256:d6fa62cdbf02f731d58ecc23d26dc90d3696a7bd839d6452189ad19b454bb165', null, undefined], 'the newest\'s image: by its digest, not there yet, none');
    assert.equal(all.get('pgvector')!.image, 'pgvector/pgvector:1.0.0-pg17-bookworm@sha256:0a878d7e36210c23fc5a08d526a399a0c27726ac33e739e3dbfc78f5dea106ba', 'on Debian 12, which its tag names');
    // Every thing of the table is pinned here, every address recorded is read, and no host but the projects' own is.
    assert.deepEqual(THINGS.filter((thing) => !all.get(thing.key)?.places.length && thing.key !== 'ubuntu').map((thing) => thing.key), [], 'the control: every row of the table');
    assert.equal(tree.get('guide.md')?.includes('Ubuntu 24.04'), true);
    assert.deepEqual(ADDRESSES.filter((address) => !asked.includes(address)), [], 'the control: every page recorded is asked');
    const hosts = [...new Set(asked.map((address) => new URL(address).host))].sort();
    assert.match(hosts.join(' '), /^api\.github\.com auth\.docker\.io debian\.pages\.debian\.net ghcr\.io huggingface\.co nodejs\.org nvcr\.io peps\.python\.org pypi\.org quay\.io raw\.githubusercontent\.com registry-1\.docker\.io ubuntu\.com www\.debian\.org www\.haproxy\.org www\.postgresql\.org www\.python\.org$/);
    assert.ok(asked.every((address) => address.startsWith('https://')));
    assert.deepEqual(asked.filter((address) => /&page=(?!1$)/.test(address)), [], 'a list that ends on its first page is asked no second one');
});

test('every thing that has releases has its source here', () => {
    const here = new Set(SOURCES.map((source) => source.key));
    assert.deepEqual(THINGS.filter((thing) => thing.releases !== undefined && !here.has(thing.key)).map((thing) => thing.key), []);
});

test('ours the newest of its line is not behind; a newer major is behind only where a thing follows no line, and a trial never', async () => {
    for (const source of SOURCES) {
        const newest = source.after[0]![0];
        const pinned = { [source.key]: newest };
        assert.deepEqual(told((await answerOf(source, { pinned })).since), [], source.key);
        if (source.with === undefined || source.major === undefined) continue;
        const text = page(source.address);
        for (const version of [newest.replace(/\d+$/, (last) => String(Number(last) + 1)), source.major]) {
            const trial = await answerOf(source, { pinned, pages: { [source.address]: source.with(text, version, true) } });
            assert.deepEqual([told(trial.since), trial.unread], [[], []], `${source.key}: a trial of ${version}`);
        }
        const major = await answerOf(source, { pinned, pages: { [source.address]: source.with(text, source.major, false) } });
        assert.deepEqual([major.since.map((release) => release.version), major.unread], [lineOf(source.key) === null ? [source.major] : [], []], `${source.key}: ${source.major}`);
    }
});

test('a newer patch is behind, with each release since ours, its day and what its project says of its flaws', async () => {
    for (const source of SOURCES) {
        const of = await answerOf(source, { pinned: { [source.key]: source.earlier } });
        assert.deepEqual([told(of.since), of.unread], [source.after, []], source.key);
        assert.equal(of.since[0]!.notes, source.notes, source.key);
    }
});

test('a release withdrawn is not the newest; and where it is ours, the source is not read rather than ours called current', async () => {
    for (const source of SOURCES) {
        if (source.without === undefined) continue;
        const [[newest], ...rest] = source.after as [Source['after'][number], ...Source['after']];
        const pages = { [source.address]: source.without(page(source.address), newest) };
        assert.notEqual(pages[source.address], page(source.address), `the control: ${source.key}'s page without ${newest}`);
        if (source.key !== 'postgres' && source.key !== 'haproxy') assert.deepEqual(told((await answerOf(source, { pinned: { [source.key]: source.earlier }, pages })).since), rest, source.key);
        else assert.ok(!(await answerOf(source, { pinned: { [source.key]: source.earlier }, pages })).since.some((release) => release.version === newest), source.key);
        const ours = await answerOf(source, { pinned: { [source.key]: newest }, pages });
        assert.deepEqual(ours.since, [], source.key);
        assert.deepEqual(ours.unread, [`the newest its project lists, ${rest[0]?.[0] ?? source.earlier}, is older than ours, ${newest}: ours was withdrawn, or the list is not whole`], source.key);
    }
    const none = (await world({ pages: { 'https://pypi.org/pypi/tokenizers/json': '{"releases":{}}' } }).standings()).get('judge:tokenizers')!;
    assert.deepEqual(none.unread, ['its project lists no release of the line it follows']);
});

test('releases are told the newest first in whatever order their project lists them; and what no source is known to do is no source not read', async () => {
    const keycloak = SOURCES.find((source) => source.key === 'keycloak')!;
    const of = await answerOf(keycloak, { pinned: { keycloak: keycloak.earlier }, pages: { [keycloak.address]: inJson((rows) => rows.reverse())(page(keycloak.address)) } });
    assert.deepEqual(told(of.since), keycloak.after);
    await assert.rejects(standings(world().tree, async () => { throw new TypeError('a flaw of this program'); }, DAY), TypeError);
});

test('a page of another form, a refusal and no answer are each not read, by their address; every other thing is told as before', async () => {
    const moved = '<!doctype html><title>This page has moved</title><table><tr><td>24</td></tr></table>';
    for (const source of SOURCES) {
        const form = 'answered in a form this does not read: ';
        for (const [put, said] of [[moved, form], ['{"moved":true}', form], ['[]', form], ['[{"moved":true}]', form], ['[null]', form], ['null', form],
            [403, 'answered 403'], [404, 'answered 404'], [500, 'answered 500'], ['away', 'did not answer (ECONNRESET)']] as const) {
            const of = await answerOf(source, { pages: { [source.address]: put } });
            assert.deepEqual([of.since, of.unread.filter((why) => why.startsWith(`${source.address} ${said}`)).length], [[], 1], `${source.key}, ${put}: ${JSON.stringify(of.unread)}`);
        }
    }
});

test('one member of a page that is not as its project writes it is not read either, and says which', async () => {
    const [node, uv] = ['https://nodejs.org/dist/index.json', github('astral-sh/uv')];
    const first = (change: Row, n = 0) => inJson((rows) => rows.map((row, i) => (i === n ? { ...row, ...change } : row)));
    const ofLine = (change: Row) => inJson((rows) => rows.map((row) => (row.major === '17' ? { ...row, ...change } : row)));
    const model = SOURCES.find((source) => source.key === 'ner:weights')!.address;
    const python = SOURCES.find((source) => source.key === 'python')!.address;
    const cases: readonly (readonly [key: string, address: string, change: (text: string) => string, said: string])[] = [
        // Node's first row is a trial of its next major, which is passed over.
        ['node', node, first({ security: undefined }, 1), 'no security'], ['node', node, first({ date: 'soon' }, 1), 'no date'], ['node', node, first({ version: 25 }), 'no version'], ['node', node, inJson((rows) => [...rows, null]), 'no list of releases'],
        ['uv', uv, first({ draft: undefined }), 'no word of what is a trial'], ['uv', uv, first({ prerelease: undefined }), 'no word of what is a trial'], ['uv', uv, first({ published_at: 'on 2026-12-17' }), 'no published_at'],
        ['uv', uv, first({ html_url: 'https://github.com/astral-sh/uv/releases) and [more](https://thing.example' }), 'no html_url'], ['uv', uv, first({ html_url: 'http://thing.example/?https://github.com/astral-sh/uv' }), 'no html_url'],
        ['postgres', POSTGRES, ofLine({ latestMinor: '13rc1' }), 'no latestMinor'], ['postgres', POSTGRES, ofLine({ latestMinor: 'rc1' }), 'no latestMinor'], ['postgres', POSTGRES, ofLine({ relDate: null }), 'no relDate'],
        ['postgres', 'https://www.postgresql.org/support/security/17/', () => '<table><tr><td>17.12</td></tr></table>', 'no flaw and what corrects it'],
        ['haproxy', 'https://www.haproxy.org/', (text) => text.replace('>3.4.11<', '>3.4-dev3<'), 'no release of the line 3.4'], ['haproxy', 'https://www.haproxy.org/', (text) => text.replaceAll('2026-12-23', 'soon'), 'no release of the line 3.4'],
        ['pgvector', 'https://raw.githubusercontent.com/pgvector/pgvector/master/CHANGELOG.md', (text) => text.replace(/\d{4}-\d{2}-\d{2}/g, 'soon'), 'no day of `1.0.0`'],
        ['pgvector', 'https://raw.githubusercontent.com/pgvector/pgvector/master/CHANGELOG.md', (text) => text.replace('## 1.0.1 (unreleased)', '## 1.0.1'), 'no day of `1.0.1`'],
        ['debian-archive', 'https://www.debian.org/lts/security/', (text) => text.replaceAll('<code>', ''), 'no security update'],
        ['python', python, first({ release_date: 20261225 }), 'no release_date'], ['python', python, first({ pre_release: undefined }), 'no word of what is a trial'], ['python', 'https://peps.python.org/api/release-cycle.json', (text) => text.replaceAll('"status"', '"state"'), 'no status'],
        // A release with no word of its files, or with a file that does not say whether it was withdrawn, may be one to have.
        ...['null', '[null]', '[{}]', '[{"yanked":"no"}]'].map((files) => ['judge:tokenizers', 'https://pypi.org/pypi/tokenizers/json', (text: string) => text.replace('{"releases":{', `{"releases":{"1.0.2":${files},`), 'no word of what was withdrawn'] as const),
        ['judge:tokenizers', 'https://pypi.org/pypi/tokenizers/json', () => '{"releases":null}', 'no releases'], ['judge:tokenizers', 'https://pypi.org/pypi/tokenizers/json', (text) => text.replaceAll('upload_time_iso_8601', 'uploaded'), 'no upload_time_iso_8601'],
        ['ner:weights', model, () => JSON.stringify({ sha: `a${'a'.repeat(40)}`, lastModified: '2026-12-25T01:00:00.000Z' }), 'no sha'], ['ner:weights', model, () => JSON.stringify({ sha: 'a'.repeat(40), lastModified: 'today' }), 'no lastModified'],
    ];
    for (const [key, address, change, said] of cases) {
        const text = change(page(address));
        assert.notEqual(text, page(address), `the control: ${key}, ${said}`);
        const of = (await world({ pages: { [address]: text } }).standings()).get(key)!;
        assert.deepEqual([of.since, of.unread], [[], [`${address} answered in a form this does not read: ${said}`]], key);
    }
});

/** Where each project writes a day: whether it is a line's end or a release's, the words that hold it on the day's own page, and that day. */
const DAYS: readonly (readonly [key: string, what: 'end' | 'release', address: string, words: string, day: string])[] = [
    ['node', 'release', 'https://nodejs.org/dist/index.json', '"version":"v24.24.0","date":"2026-12-07"', '2026-12-07'],
    ['node', 'end', 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json', '"end":"2028-04-30"', '2028-04-30'],
    ['postgres', 'release', POSTGRES, '"major":"17","relDate":"2026-11-12"', '2026-11-12'],
    ['postgres', 'end', POSTGRES, '"eolDate":"2029-11-08"', '2029-11-08'],
    ['pgvector', 'release', 'https://raw.githubusercontent.com/pgvector/pgvector/master/CHANGELOG.md', '## 1.0.0 (2026-12-08)', '2026-12-08'],
    ['haproxy', 'release', 'https://www.haproxy.org/', '/download/3.4/src/CHANGELOG">2026-12-23<', '2026-12-23'],
    ['haproxy', 'end', 'https://www.haproxy.org/', '>2031-Q2 (LTS)<', '2031-Q2 (LTS)'],
    ['debian', 'end', 'https://debian.pages.debian.net/distro-info-data/debian.csv', ',2026-07-11,2028-06-30,', '2028-06-30'],
    ['debian-archive', 'release', 'https://www.debian.org/lts/security/', '<code>[23 Dec 2026]</code>', '23 Dec 2026'],
    ['python', 'release', 'https://www.python.org/api/v2/downloads/release/?is_published=true&pre_release=false', '"release_date":"2026-10-25T21:02:29Z"', '2026-10-25T21:02:29Z'],
    ['python', 'end', 'https://peps.python.org/api/release-cycle.json', '"end_of_life":"2027-10"', '2027-10'],
    ['k3s', 'end', 'https://raw.githubusercontent.com/kubernetes/website/main/data/releases/schedule.yaml', 'endOfLifeDate: "2027-10-28"', '2027-10-28'],
    ['ubuntu', 'end', 'https://ubuntu.com/about/release-cycle', 'May 2029', 'May 2029'],
    ['uv', 'release', github('astral-sh/uv'), '"published_at":"2026-12-17T22:59:47Z"', '2026-12-17T22:59:47Z'],
    ['judge:tokenizers', 'release', 'https://pypi.org/pypi/tokenizers/json', '"upload_time_iso_8601":"2026-12-24T14:45:15.211386Z"', '2026-12-24T14:45:15.211386Z'],
    ['ner:weights', 'release', 'https://huggingface.co/api/models/fastino/gliner2-privacy-filter-PII-multi', '"lastModified":"2026-12-08T21:48:52.000Z"', '2026-12-08T21:48:52.000Z'],
];
/** The same day as no project writes it: more than the day or less, and one that the calendar has not, or no clock. */
function otherwise(day: string): string[] {
    const more = [`${day} at the least`, `${day} (UTC)`, `from ${day}`, 'soon'];
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return [...more, `${day}T00:00:00Z`, day.slice(0, 7), day.replace(/-\d{2}-/, '-13-'), day.replace(/-\d{2}-/, '-00-'), day.replace(/-\d{2}-\d{2}$/, '-02-30'), day.replace(/\d{2}$/, '00')];
    if (/\dT\d/.test(day)) return [...more, day.slice(0, 10), day.replace('Z', ''), day.replace('Z', '+02:00'), day.replace(/-\d{2}-/, '-13-'), day.replace(/-\d{2}-\d{2}T/, '-02-30T'), day.replace(/T\d{2}/, 'T25'), day.replace(/:\d{2}/, ':61')];
    if (/^\d{4}-\d{2}$/.test(day)) return [...more, `${day}-32`, `${day}-24T00:00:00Z`, day.replace(/\d{2}$/, '13'), day.replace(/\d{2}$/, '00'), day.replace(/\d{2}$/, '02-30')];
    // A remark on it stands in the answer, and in the issue, as the page writes it: words alone, that call nobody and lead nowhere.
    if (/Q/.test(day)) return [...more, day.replace('Q2', 'Q5'), day.replace('Q2', 'Q22'), day.replace('Q2', 'Q'), day.replace('LTS', '@somebody'), day.replace('LTS', 'www.thing.example')];
    return [...more, day.replace(/[A-Z]\w+/, 'Foo'), day.replace(/[A-Z]\w+/, 'December'), day.replace(/[A-Z]\w+/, '12'), ...(/^\d/.test(day) ? [day.replace(/^\d+/, '32'), day.replace(/^\d+ \w+/, '31 Nov'), day.replace(/^\d+/, '3')] : [])];
}

test('a day is read whole, and is one that the calendar has: of another form, or none of any month, it leaves its own thing not read, by its address, and every other told as before', async () => {
    const read = new Set(DAYS.map(([, , address]) => address));
    const one = (address: string): string => (/^https:\/\/(?:api\.github\.com|pypi\.org|huggingface\.co)\//.exec(address)?.[0] ?? address);
    assert.deepEqual(ADDRESSES.filter((address) => ![...read].some((of) => one(of) === one(address))), ['https://www.postgresql.org/support/security/17/'], 'the control: every page, and one for those read alike; the table of flaws says no day');
    const before = await world().standings();
    for (const [key, what, address, words, day] of DAYS) {
        for (const other of otherwise(day)) {
            const text = page(address).replaceAll(words, words.replace(day, other));
            assert.notEqual(text, page(address), `the control: ${key}'s ${what}, ${other}`);
            const { since, end, unread } = await answerOf({ key }, { pages: { [address]: text } });
            assert.deepEqual([since, end], what === 'end' ? [before.get(key)!.since, null] : [[], before.get(key)!.end], `${key}'s ${what}, ${other}`);
            assert.ok(unread.length === 1 && unread[0]!.startsWith(`${address} answered in a form this does not read: `), `${key}'s ${what}, ${other}: ${JSON.stringify(unread)}`);
        }
    }
});

/** A day some days after another, or before it. */
const daysFrom = (day: string, days: number): string => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
/** What is said of a list with a release by a name of another form. */
const unnamed = (address: string, name: string, day: string): string => `${address} answered in a form this does not read: a release called \`${name}\`, of ${day}`;

test('a stable release by a name of another form, of the newest one\'s day or later, is told as not read, by that name and its day, beside what was read; an earlier one is passed over', async () => {
    assert.deepEqual(SOURCES.filter((source) => source.list === undefined).map((source) => source.key), ['postgres', 'haproxy', 'debian-archive', 'ner:weights'], 'the control: the four that keep no list of names');
    for (const source of SOURCES) {
        if (source.list === undefined) continue;
        const pinned = { [source.key]: source.earlier };
        const newest = source.after[0]![1]!;
        for (const name of source.list.others) {
            for (const [day, isTold] of [[daysFrom(newest, 3), true], [newest, true], [daysFrom(newest, -1), false]] as const) {
                const of = await answerOf(source, { pinned, pages: { [source.address]: source.list.row(page(source.address), name, day) } });
                assert.deepEqual([told(of.since), of.unread], [source.after, isTold ? [unnamed(source.address, name, day)] : []], `${source.key}: ${name}, of ${day}`);
            }
        }
    }
});

test('a trial is known by its name\'s own mark, whichever its project writes; and what only looks like one is told as not read', async () => {
    for (const source of SOURCES) {
        if (source.list === undefined) continue;
        const { row, name } = source.list;
        const [[newest]] = source.after as [Source['after'][number]];
        const read = async (tail: string, day = '2026-12-27') => answerOf(source, { pinned: { [source.key]: newest }, pages: { [source.address]: row(page(source.address), `${name(source.major!)}${tail}`, day) } });
        for (const mark of ['-alpha.1', '-beta.2', '-rc.3', '-pre.4', '-preview', '-dev', '-RC1', 'a1', 'b2', 'rc3', '.dev4', '_beta5', ' beta 6']) {
            const of = await read(mark, 'soon');
            assert.deepEqual([of.since, of.unread], [[], []], `${source.key}: ${mark}, of which nothing else is read`);
        }
        // An action is read by its major, whatever follows it.
        if (source.key.startsWith('actions/')) continue;
        for (const tail of ['-a1b2c3d', '-develop', '-bare', '-3b', '-prefix', '-src']) {
            const of = await read(tail);
            assert.deepEqual([of.since, of.unread], [[], [unnamed(source.address, `${name(source.major!)}${tail}`, '2026-12-27')]], `${source.key}: ${tail}`);
        }
    }
});

test('a name is held against the newest release read of the thing\'s own line, in whatever order they are listed; and what else a list holds is no release of the thing', async () => {
    const of = (key: string) => SOURCES.find((source) => source.key === key)!;
    const read = async (key: string, rows: readonly (readonly [name: string, day: string])[], pinned?: string) => {
        const { address, list } = of(key);
        const text = rows.reduce((so, [name, day]) => list!.row(so, name, day), page(address));
        const [one, other] = await Promise.all([text, inJson((listed) => listed.toReversed())(text)].map((put) => answerOf({ key }, { pinned: pinned === undefined ? undefined : { [key]: pinned }, pages: { [address]: put } }))) as [Standing, Standing];
        assert.deepEqual(one, other, `${key}, read from its end`);
        return [one.since.map((release) => `${release.version} ${release.day}`), one.unread];
    };
    // Its line's newest is of 16 December: another line's, of the 24th, says nothing of what came to ours on the 20th.
    assert.deepEqual(await read('k3s', [['v1.38.1+k3s1', '2026-12-24'], ['v1.37.5', '2026-12-20']]), [['1.37.4+k3s1 2026-12-16'], [unnamed(of('k3s').address, 'v1.37.5', '2026-12-20')]]);
    // The newest is the highest: a correction of an older one, of the 26th, does not put away what came after it on the 20th.
    assert.deepEqual(await read('uv', [['0.13.18', '2026-12-26'], ['0.15', '2026-12-20']], '0.13.17'), [['0.14.0 2026-12-17', '0.13.18 2026-12-26'], [unnamed(of('uv').address, '0.15', '2026-12-20')]]);
    // Of the two releases of an action's newest major, the later one's day: of 20 July, and not of 18 June.
    assert.deepEqual(await read('actions/checkout', [['release-8', '2026-07-01']], '6'), [['7 2026-07-20'], []]);
    assert.deepEqual(await read('actions/checkout', [['v8.0.0-node26', '2026-12-20'], ['v3.9.9-node20', '2026-12-26']], '7'), [['8 2026-12-20'], []], 'an action by its major, whatever follows');
    assert.deepEqual(await read('python', [['Python install manager 26.5', '2026-12-20']]), [[], []], 'another program of python.org\'s');
    // The latest is told, and how many more there are; and where no other is read, each is one that may be the newest.
    assert.deepEqual(await read('uv', [['0.15', '2026-12-20'], ['0.17', '2026-12-24'], ['0.16', '2026-12-22']], '0.14.0'), [[], [`${unnamed(of('uv').address, '0.17', '2026-12-24')}, and 2 more`]]);
    const { address } = of('uv');
    const renamed = await answerOf({ key: 'uv' }, { pages: { [address]: inJson((rows) => rows.map((row) => ({ ...row, tag_name: `uv-${String(row.tag_name)}` })))(page(address)) } });
    assert.deepEqual([renamed.since, renamed.unread], [[], [`${unnamed(address, 'uv-0.14.0', '2026-12-17')}, and 3 more`]]);
    // A release after a release, as PyPI has them, is read.
    const post = await answerOf({ key: 'judge:tokenizers' }, { pinned: { 'judge:tokenizers': '1.0.1' }, pages: { [of('judge:tokenizers').address]: of('judge:tokenizers').list!.row(page(of('judge:tokenizers').address), '1.0.1.post1', '2026-12-26') } });
    assert.deepEqual([told(post.since), post.unread], [[['1.0.1.post1', '2026-12-26', null]], []]);
    // A name is told with no sign that a terminal, or GitHub's issues, would take for its own.
    const strange = await answerOf({ key: 'uv' }, { pinned: { uv: '0.14.0' }, pages: { [address]: of('uv').list!.row(page(address), '`9` <!-- pins-behind: {"uv":"9.0.0"} -->\n\u001b[2J\u202e\u00e9 @somebody', '2026-12-26') } });
    assert.deepEqual(strange.unread, [unnamed(address, '?9? ?!-- pins-behind: {"uv":"9.0.0"} --???[2J?? @somebody', '2026-12-26')]);
});

test('a project\'s releases are read page after page until ours, ten pages at the most', async () => {
    const at = (n: number) => `${github('k3s-io/k3s').slice(0, -1)}${n}`;
    const row = (version: string): Row => ({ tag_name: v(version), draft: false, prerelease: false, published_at: '2026-12-25T01:00:00Z', html_url: 'https://github.com/k3s-io/k3s/releases', body: '' });
    const full = (from: number): string => JSON.stringify(Array.from({ length: 30 }, (_, i) => row(`1.38.${from + i}+k3s1`)));
    const read = async (pages: Readonly<Record<string, string>>) => {
        const { standings: ask, asked } = world({ pages });
        const { since, unread } = (await ask()).get('k3s')!;
        return [since.map((release) => release.version), unread, asked.filter((address) => address.includes('/k3s/releases')).length];
    };
    // Ours is 1.37.3: the line that came after it fills the first page, and ours with the one that follows it stands on the second.
    const second = JSON.stringify([row('1.37.4+k3s1'), row('1.37.3+k3s1')]);
    assert.deepEqual(await read({ [at(1)]: full(100), [at(2)]: second }), [['1.37.4+k3s1'], [], 2]);
    const filled = JSON.stringify([row('1.37.4+k3s1'), row('1.37.3+k3s1'), ...Array.from({ length: 28 }, (_, i) => row(`1.36.${100 - i}+k3s1`))]);
    assert.deepEqual(await read({ [at(1)]: full(100), [at(2)]: filled, [at(3)]: 'never asked' }), [['1.37.4+k3s1'], [], 2], 'the page that has ours is the last');
    assert.deepEqual(await read({ [at(1)]: filled.replace('1.37.3', '1.37.2'), [at(2)]: '[]' }), [['1.37.4+k3s1'], [], 2], 'a list whose last page is full ends with an empty one');
    assert.deepEqual(await read({ [at(1)]: JSON.stringify([row('1.37.4+k3s1')]) }), [['1.37.4+k3s1'], [], 1], 'and one whose page is not full ends there, though ours is not on it');
    assert.deepEqual(await read({ [at(1)]: full(100), [at(2)]: 'null' }), [[], [`${at(2)} answered in a form this does not read: no list of releases`], 2]);
    assert.deepEqual(await read(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [at(i + 1), full(100 + 30 * i)]))), [[], ['its project lists no release of the line 1.37'], 10]);
});

test('what a project says of flaws: those its notes name, three of them and how many more; that a line takes such corrections alone; and nothing, where it says nothing', async () => {
    const uv = github('astral-sh/uv');
    for (const [names, said] of [[3, 'its notes name CVE-2026-10001, CVE-2026-10002, CVE-2026-10003'], [4, 'its notes name CVE-2026-10001, CVE-2026-10002, CVE-2026-10003 and 1 more']] as const) {
        const body = Array.from({ length: names }, (_, i) => `CVE-2026-1000${i + 1}, that is CVE-2026-1000${i + 1}`).join('\n');
        const of = (await world({ pages: { [uv]: inJson((rows) => rows.map((row, i) => (i === 0 ? { ...row, body } : row)))(page(uv)) } }).standings()).get('uv')!;
        assert.equal(of.since[0]!.security, said);
    }
    const plain = inJson((rows) => rows.map((row) => (row.major === '17' ? { ...row, latestMinor: '13', relDate: '2027-02-11' } : row)))(page(POSTGRES));
    assert.deepEqual(told((await world({ pages: { [POSTGRES]: plain } }).standings()).get('postgres')!.since), [['17.13', '2027-02-11', null]]);
    // PostgreSQL's table names each flaw itself, and a name is told as it stands there, however long its number is; once, where two rows hold it.
    const table = 'https://www.postgresql.org/support/security/17/';
    for (const name of ['CVE-2026-193', 'CVE-2026-1938512']) {
        const flawed = await world({ pinned: { postgres: '17.10' }, pages: { [table]: page(table).replaceAll('CVE-2026-19385', name).replaceAll('CVE-2026-120153', 'CVE-2026-120154') } }).standings();
        assert.deepEqual(told(flawed.get('postgres')!.since), [['17.12', '2026-11-12', 'PostgreSQL says it corrects CVE-2026-120154'], ['17.11', null, `PostgreSQL says it corrects ${name}`]]);
    }
    // An update of Debian's whose package is not read asks for its day all the same, and takes no name from the next one.
    const updates = 'https://www.debian.org/lts/security/';
    const unnamed = await world({ pages: { [updates]: page(updates).replaceAll('>DLA-5010-1 c-ares<', '>DLA-5010-1<').replaceAll('24 Dec 2026', '25 Dec 2026').replace('25 Dec 2026', '26 Dec 2026') } }).standings();
    assert.deepEqual(told(unnamed.get('debian-archive')!.since), [['20261226T235959Z', '2026-12-26', '4 security updates since ours: a package whose name is not read, ruby-rack, sssd, bubblewrap']]);
    // An archive pinned at the end of a day holds what that day brought, and one pinned within it may not.
    const next = { [updates]: page(updates).replace('24 Dec 2026', '26 Dec 2026') };
    for (const [ours, said] of [['20261224T235959Z', '1 security update since ours: c-ares'], ['20261224T120000Z', '2 security updates since ours: c-ares, ruby-rack']] as const) {
        const raised = await world({ pinned: { 'debian-archive': ours }, pages: next }).standings();
        assert.deepEqual(told(raised.get('debian-archive')!.since), [['20261226T235959Z', '2026-12-26', said]], ours);
    }
    // Of the very day it is asked on, or of the next one where Debian's clock is ahead, its instant is still to come: it is told with the day from which it can be pinned.
    for (const [today, when] of [['2026-12-25', 1], ['2026-12-26', 1], ['2026-12-27', 0]] as const) {
        const of = (await world({ pinned: { 'debian-archive': '20261224T235959Z' }, pages: next }).standings(today)).get('debian-archive')!;
        assert.deepEqual([isBehind(of), factsOf(of).filter(([name]) => name === 'when')], [true, Array.from({ length: when }, () => ['when', 'from 2026-12-27 on: its instant is the end of 2026-12-26, and until then each build finds another archive'])], today);
    }
    const cycle = 'https://peps.python.org/api/release-cycle.json';
    const python = await world({ pinned: { python: '3.11.17' }, pages: { [cycle]: page(cycle).replaceAll('"security"', '"bugfix"') } }).standings();
    assert.deepEqual(told(python.get('python')!.since), [['3.11.18', '2026-10-25', null]]);
    const tokenizers = 'https://pypi.org/pypi/tokenizers/json';
    for (const files of ['[]', '[{"yanked":true}]', '[{"yanked":true},{"yanked":true}]']) {
        const of = (await world({ pages: { [tokenizers]: `{"releases":{"1.0.2":${files},"1.0.1":[{"yanked":true},{"upload_time_iso_8601":"2026-12-24T01:00:00Z","yanked":false}]}}` } }).standings()).get('judge:tokenizers')!;
        assert.deepEqual([told(of.since), of.unread], [[['1.0.1', '2026-12-24', null]], []], `a release with no file to install is none: ${files}`);
    }
});

test('a month is read by its name, whichever it is', async () => {
    const [updates, cycle] = ['https://www.debian.org/lts/security/', 'https://peps.python.org/api/release-cycle.json'];
    for (let month = 1; month <= 12; month += 1) {
        const name = new Date(Date.UTC(2027, month - 1, 5)).toLocaleString('en', { month: 'long', timeZone: 'UTC' });
        const number = String(month).padStart(2, '0');
        const of = await world({ pages: {
            [updates]: `<code>[05 ${name.slice(0, 3)} 2027]</code> <a href="#">DSA-1-1 thing</a>`, [cycle]: page(cycle).replace(/("3\.11":[\s\S]*?"end_of_life":\s*")[^"]+/, `$12028-${number}`),
        } }).standings();
        assert.deepEqual(told(of.get('debian-archive')!.since), [[`2027${number}05T235959Z`, `2027-${number}-05`, '1 security update since ours: thing']]);
        assert.deepEqual([of.get('python')!.end!.day, of.get('python')!.end!.said], [`2028-${number}-01`, `${name} 2028`]);
    }
    const day = (await world({ pages: { [cycle]: page(cycle).replace(/("3\.11":[\s\S]*?"end_of_life":\s*")[^"]+/, '$12027-10-24') } }).standings()).get('python')!.end!;
    assert.deepEqual([day.day, day.said], ['2027-10-24', '2027-10-24'], 'an end told by its day');
});

test('the end of a line that is not read is said, and its releases are told all the same', async () => {
    const ends: readonly (readonly [key: string, address: string, text: (page: string) => string])[] = [
        ['node', 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json', (text) => text.replace('"v24"', '"24"')],
        ['postgres', POSTGRES, (text) => text.replaceAll('eolDate', 'eol')],
        ['haproxy', 'https://www.haproxy.org/', (text) => text.replace('2031-Q2', 'in five years')],
        ['debian', 'https://debian.pages.debian.net/distro-info-data/debian.csv', (text) => text.replace('eol-lts', 'lts')],
        ['python', 'https://peps.python.org/api/release-cycle.json', (text) => text.replaceAll('end_of_life', 'ends')],
        ['k3s', 'https://raw.githubusercontent.com/kubernetes/website/main/data/releases/schedule.yaml', (text) => text.replaceAll('endOfLifeDate', 'eol')],
        ['ubuntu', 'https://ubuntu.com/about/release-cycle', (text) => text.replaceAll('May 2029', 'until May 2029')],
        ['ubuntu', 'https://ubuntu.com/about/release-cycle', (text) => text.replaceAll('May 2029', 'May 2029 at the least')],
    ];
    assert.deepEqual([...new Set(ends.map(([key]) => key))].sort(), THINGS.filter((thing) => thing.end !== undefined).map((thing) => thing.key).sort(), 'the control: every thing whose line ends');
    for (const [key, address, write] of ends) {
        const text = write(page(address));
        assert.notEqual(text, page(address), `the control: ${key}`);
        const before = (await world().standings()).get(key)!;
        const of = (await world({ pages: { [address]: text } }).standings()).get(key)!;
        assert.deepEqual([of.end, of.since, of.unread.length], [null, before.since, 1], `${key}: ${JSON.stringify(of.unread)}`);
        assert.ok(of.unread[0]!.startsWith(`${address} answered in a form this does not read: `), of.unread[0]);
        for (const put of ['null', '{}', 'moved']) {
            const other = (await world({ pages: { [address]: put } }).standings()).get(key)!;
            assert.deepEqual([other.end, other.unread.every((why) => why.startsWith(`${address} answered in a form this does not read: `)), other.unread.length > 0], [null, true, true], `${key}, ${put}`);
        }
    }
    // An end told in other blanks, with another remark or with none, is the same one.
    for (const [written, said] of [['2031-Q2\n   (LTS)', '2031-Q2 (LTS)'], ['2031-Q2 (critical fixes alone)', '2031-Q2 (critical fixes alone)'], ['2031-Q2', '2031-Q2']] as const) {
        const haproxy = 'https://www.haproxy.org/';
        assert.equal((await world({ pages: { [haproxy]: page(haproxy).replace('2031-Q2 (LTS)', written) } }).standings()).get('haproxy')!.end?.said, said);
    }
});

test('an image built again under its tag is behind, told as that; a tag gone, a registry that refuses and one that gives no digest are not read', async () => {
    const tag = 'node:24.24.0-bookworm-slim';
    const node = async (now: string | null | number) => (await world({ images: { [tag]: now } }).standings()).get('node')!;
    const again = await node(`sha256:${'ab'.repeat(32)}`);
    assert.deepEqual([again.since, again.rebuilt.map((one) => [one.image, one.today]), isBehind(again)], [[], [[tag, 'ab'.repeat(32)]], true]);
    assert.match(report([again], DAY), /^ {2}Node\.js 24\.24\.0: its image was built again\n[\s\S]*^ {6}built again: its image node:24\.24\.0-bookworm-slim is sha256:(?:ab){32} today, and ours is sha256:[0-9a-f]{64}$/m, 'and not on what: a digest does not say it');
    for (const [now, why] of [[null, /^the registry of node holds 24\.24\.0-bookworm-slim no more$/], [403, /^https:\/\/registry-1\.docker\.io\/v2\/library\/node\/manifests\/24\.24\.0-bookworm-slim answered 403$/],
        ['', /^the registry of node:24\.24\.0-bookworm-slim answered in a form this does not read: no digest$/]] as const) {
        const of = await node(now);
        assert.deepEqual([of.rebuilt, isBehind(of), of.unread.length], [[], false, 1]);
        assert.match(of.unread[0]!, why);
    }
    // The newest one's image, where its registry has it; and the image of one pinned by its digest alone, by the version written on it.
    const next = (await world({ images: { 'haproxy:3.4.11': `sha256:${'cd'.repeat(32)}`, 'haproxy:3.4.10': `sha256:${'ef'.repeat(32)}` } }).standings()).get('haproxy')!;
    assert.deepEqual([next.image, next.rebuilt.map((one) => [one.image, one.today])], [`haproxy:3.4.11@sha256:${'cd'.repeat(32)}`, [['haproxy:3.4.10', 'ef'.repeat(32)]]]);
    const index = SOURCES.find((source) => source.key === 'node')!;
    const newer = (await world({ pages: { [index.address]: index.with!(page(index.address), '24.25.0', false) }, images: { 'node:24.25.0-bookworm-slim': `sha256:${'cd'.repeat(32)}` } }).standings()).get('node')!;
    assert.equal(newer.image, `node:24.25.0-bookworm-slim@sha256:${'cd'.repeat(32)}`, 'the tag pinned, with the newer version in it');
    // A registry that was not read is not one that holds none: the newest one's image is not spoken of, and why stands with what was not read.
    for (const status of [403, 503]) {
        const silent = (await world({ images: { 'quay.io/keycloak/keycloak:26.8.4': status } }).standings()).get('keycloak')!;
        assert.deepEqual([silent.since[0]!.version, silent.image, silent.unread], ['26.8.4', undefined, [`https://quay.io/v2/keycloak/keycloak/manifests/26.8.4 answered ${status}`]]);
        assert.doesNotMatch(report([silent], DAY), /its image: |holds none yet/);
    }
    const refused = (await world({ images: { 'quay.io/keycloak/keycloak:26.8.1': 401 } }).standings()).get('keycloak')!;
    assert.deepEqual(refused.unread, ['https://quay.io/v2/keycloak/keycloak/manifests/26.8.1 answered in a form this does not read: a refusal with no realm'], 'one that wants a token and does not say where it is had');
    // The front is pinned by its digest alone, and its version is what whoever built the image wrote on it.
    const { asked, standings } = world();
    await standings();
    const token = asked.find((address) => /^https:\/\/auth\.docker\.io\/token\?service=registry-1\.docker\.io&scope=repository%3Alibrary%2Fhaproxy%3Apull$/.test(address))!;
    for (const [change, why] of [[{ pages: { [token]: '{}' } }, `${token} answered in a form this does not read: no token`], [{ pages: { [token]: 'null' } }, `${token} answered in a form this does not read: no token`],
        [{ front: null }, /^the registry of haproxy holds sha256:[0-9a-f]{64} no more$/], [{ front: '{"annotations":{}}' }, 'the registry of haproxy answered in a form this does not read: no version on the image']] as const) {
        const front = (await world(change).standings()).get('haproxy')!;
        assert.deepEqual([front.ours, front.since, front.unread.length], ['3.4', [], 1], 'ours is not known, and nothing is said of it');
        if (typeof why === 'string') assert.equal(front.unread[0], why);
        else assert.match(front.unread[0]!, why);
    }
});

test('a line is told from six months before its end, not a day sooner', async () => {
    const at = async (today: string) => (await world().standings(today)).get('python')!;
    assert.deepEqual([(await at('2027-03-31')).ending, (await at('2027-04-01')).ending], [false, true]);
    const text = report([await at('2027-04-01')], '2027-04-01');
    assert.match(text, /^Its line ends within six months:\n {2}Python 3\.11, corrected until October 2027 \(https:\/\/devguide\.python\.org\/versions\/\)$/m);
    assert.doesNotMatch(report([await at('2027-03-31')], '2027-03-31'), /Its line ends/);
});

test('a line is its numbers whole: a release of another whose number only begins the same is none of it', async () => {
    const releases = github('k3s-io/k3s');
    const rows = JSON.parse(page(releases)) as Row[];
    const since = async (version: string): Promise<string[]> => {
        const listed = JSON.stringify([{ ...rows.find((row) => row['tag_name'] === 'v1.37.4+k3s1')!, tag_name: `v${version}` }, ...rows]);
        return (await world({ pages: { [releases]: listed } }).standings()).get('k3s')!.since.map((release) => release.version);
    };
    assert.deepEqual([await since('1.37.5+k3s1'), await since('1.370.0+k3s1')], [['1.37.5+k3s1', '1.37.4+k3s1'], ['1.37.4+k3s1']]);
});

test('versions by their numbers, a revision by whether it is another', () => {
    assert.ok(later('1.10.0', '1.9.9') > 0 && later('1.9.9', '1.10.0') < 0 && later('1.37.4+k3s2', '1.37.4+k3s1') > 0 && later('17.2', '17.12') < 0 && later('1.0.1', '1.0') > 0 && later('1.0', '1.0.1') < 0 && later('1.0', '?') > 0 && later('the newest', '1.0') < 0);
    assert.deepEqual([later('7', '7'), later('1.0', '1.0.0'), later('a'.repeat(40), 'a'.repeat(40)), later('a'.repeat(40), 'b'.repeat(40))], [0, 0, 0, 1]);
});

test('the answer: what is behind with what a person needs, the rest with its line, what the models run on apart, what was not read, and what to do next', async () => {
    const { tree, ask } = world();
    const { code, stdout, stderr } = await run(tree, ask, DAY, findings(tree, EXCEPTED));
    assert.deepEqual([code, stderr], [1, '']);
    const uv = stdout.slice(stdout.indexOf('  uv 0.13.5'), stdout.indexOf('  k3s '));
    assert.deepEqual(uv.trimEnd().split('\n'), [
        '  uv 0.13.5: 0.14.0 is out, of 2026-12-17',
        '      what it is for: installs the Python environments, each from its lock',
        '      security: 0.13.10, its notes name GHSA-vjvj-3m3f-fgmm',
        '      its image: ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f',
        '      notes: https://github.com/astral-sh/uv/releases/tag/0.14.0',
        '      to change: images/Dockerfile:3',
    ]);
    assert.deepEqual(stdout.slice(stdout.indexOf('  k3s 1.37.3'), stdout.indexOf('  Keycloak ')).trimEnd().split('\n'), [
        '  k3s 1.37.3+k3s1: 1.37.4+k3s1 is out, of 2026-12-16',
        '      what it is for: the Kubernetes of an installation on a single host',
        '      its line: 1.37, corrected until 2027-10-28, Kubernetes 1.37\'s own (https://kubernetes.io/releases/)',
        '      notes: https://github.com/k3s-io/k3s/releases/tag/v1.37.4%2Bk3s1',
        '      to change: guide.md:1  cluster/README.md:1,3',
    ]);
    assert.match(stdout, /^ {6}security: 26\.8\.4, its notes name CVE-2026-118425, .* more; 26\.8\.3, its notes name CVE-2026-18967, .* more; 26\.8\.2, its notes name /m);
    assert.match(stdout, /^ {2}the NER's weights e40819b1: bb79244e is out, of 2026-12-08$/m);
    assert.match(stdout, /^ {2}HAProxy 3\.4\.10: 3\.4\.11 is out, of 2026-12-23\n.*\n {6}its image: its registry holds none yet: it can be pinned once it does\n {6}its line: 3\.4, corrected until 2031-Q2 \(LTS\) \(https:\/\/www\.haproxy\.org\/\)$/m);
    assert.match(stdout, /^ {2}Debian's archive 2026-12-21: 2026-12-24 is out$/m);
    assert.match(stdout, /^ {2}actions\/checkout v5: v7 is out, of 2026-07-20$/m);
    assert.match(stdout, /^Not behind:\n {2}Node\.js 24\.24\.0; its line, 24, is corrected until 2028-04-30\n/m);
    const apart = stdout.slice(stdout.indexOf('What the masker\'s two models run on'));
    assert.match(apart, /^.* are not raised for being behind: .*\n {2}the judge's mlx 0\.32\.4: 0\.33\.0 is out, of 2026-12-18\n/);
    assert.doesNotMatch(stdout.slice(0, stdout.indexOf(apart)), /the NER's|the judge's/, 'what the models run on, in its own section alone');
    assert.doesNotMatch(stdout, /NOT READ/);
    assert.match(stdout, /\nWhat to do next\. Raise each in a commit of its own, a security release before the rest, .*\n$/);
});

test('the answer whole, on one thing of each sort; one behind with something not read stands in both places', async () => {
    const [uv, tokenizers] = ['uv', 'judge:tokenizers'].map((key) => SOURCES.find((source) => source.key === key)!) as [Source, Source];
    const all = await world({ pages: {
        'https://pypi.org/pypi/mlx/json': 404, [github('actions/checkout')]: 404,
        [uv.address]: uv.list!.row(page(uv.address), '0.15', '2026-12-20'), [tokenizers.address]: tokenizers.list!.row(page(tokenizers.address), '1!0.1.0', '2026-12-26'),
    } }).standings();
    assert.equal(report(['python', 'uv', 'debian-archive', 'judge:mlx', 'judge:tokenizers', 'actions/checkout'].map((key) => all.get(key)!), DAY), [
        `What the tree pins, asked of each thing's own project on ${DAY}.`,
        '', 'Behind:',
        '  uv 0.13.5: 0.14.0 is out, of 2026-12-17', '      what it is for: installs the Python environments, each from its lock', '      security: 0.13.10, its notes name GHSA-vjvj-3m3f-fgmm',
        '      its image: ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f', '      notes: https://github.com/astral-sh/uv/releases/tag/0.14.0', '      to change: images/Dockerfile:3',
        '  Debian\'s archive 2026-12-21: 2026-12-24 is out', '      what it is for: the packages the images install, as Debian held them at one instant',
        '      security: 4 security updates since ours: c-ares, ruby-rack, sssd, bubblewrap', '      notes: https://www.debian.org/lts/security/', '      to change: images/debian.sources:1',
        '', 'Not behind:', '  Python 3.11.18; its line, 3.11, is corrected until October 2027',
        '', APART, '  the judge\'s tokenizers 0.23.3: 1.0.1 is out, of 2026-12-24',
        '', 'NOT READ, and what each would have said is not known:', `  uv 0.13.5: ${unnamed(uv.address, '0.15', '2026-12-20')}`, '  the judge\'s mlx 0.32.4: https://pypi.org/pypi/mlx/json answered 404',
        `  the judge's tokenizers 0.23.3: ${unnamed(tokenizers.address, '1!0.1.0', '2026-12-26')}`, `  actions/checkout v5: ${github('actions/checkout')} answered 404`,
        '', 'What to do next. Raise each in a commit of its own, a security release before the rest, in every place named, its digests and its sha256 taken from its own project; tools/pins/places.test.ts is red until the places agree, '
            + 'and ./tools/ci says whether anything moved. docs/architecture/building-and-checking.md says what else moves with each.',
        'Where a page did not answer, run ./tools/current again once it does. Where one answered in a form that is not read, open it and look, then have the form read where that project\'s stands: in tools/pins/sources.ts or in tools/pins/things.ts.',
    ].join('\n'));
});

test('what to do next is of what was found, and of nothing else', async () => {
    const all = await world().standings('2027-04-01');
    const of = (key: string): Standing => all.get(key)!;
    const current = { ...of('python'), ending: false };
    const [raise, move, read, nothing] = [/^Raise each in a commit of its own, /, /^Before a line ends, move to one that its project goes on correcting: write it in tools\/pins\/things\.ts; .* red until every place has moved with it\.$/, /^Where a page did not answer, run \.\/tools\/current again once it does\. Where one answered in a form that is not read, /, /^Nothing: /];
    for (const [found, steps] of [[[current], [nothing]], [[current, of('judge:mlx')], [nothing]], [[current, of('uv')], [raise]], [[of('python')], [move]], [[{ ...current, unread: ['away'] }], [read]],
        [[of('uv'), of('python'), { ...current, unread: ['away'] }], [raise, move, read]]] as const) {
        const said = nextOf(found);
        assert.equal(said.length, steps.length, said.join('\n'));
        for (const [i, step] of steps.entries()) assert.match(said[i]!, step);
        assert.ok(report(found, DAY).endsWith(`\n\nWhat to do next. ${said.join('\n')}`));
    }
    assert.ok(isBehind(of('judge:mlx')) && of('python').ending, 'the control: behind and not raised for it; a line that ends');
});

test('the exit: 0 with nothing behind, whatever the models\' runtimes are at; 1 with something; 3 with a source not read; 2, and nothing asked, where the tree\'s own places do not agree', async () => {
    const of = [...(await world().standings()).values()];
    const current = of.filter((standing) => !isBehind(standing));
    const [behind] = of.filter((standing) => isBehind(standing) && !standing.apart);
    const apart = of.filter((standing) => isBehind(standing) && standing.apart);
    assert.deepEqual([exitOf(current), exitOf([...current, ...apart]), exitOf([...current, behind!]), exitOf([...current, { ...current[0]!, ending: true }]), exitOf([behind!, { ...current[0]!, unread: ['away'] }])], [0, 0, 1, 1, 3]);
    const away = world({ pages: { 'https://nodejs.org/dist/index.json': 'away' } });
    const unread = await run(away.tree, away.ask, DAY, findings(away.tree, EXCEPTED));
    assert.equal(unread.code, 3);
    assert.match(unread.stdout, /^NOT READ, and what each would have said is not known:\n {2}Node\.js 24\.24\.0: https:\/\/nodejs\.org\/dist\/index\.json did not answer \(ECONNRESET\)$/m);
    assert.doesNotMatch(unread.stdout.slice(unread.stdout.indexOf('Not behind:'), unread.stdout.indexOf('NOT READ')), /Node\.js/, 'what was not read is not called current');
    assert.match(unread.stdout, /^ {2}uv 0\.13\.5: 0\.14\.0 is out/m, 'the others all the same');
    const { ask, asked, tree } = world();
    const two = new Map(tree).set('another.md', 'Node.js 24.1.0\n');
    const wrong = findings(two, EXCEPTED);
    assert.equal(wrong.length, 2, 'the control: each place told what the other says');
    for (const some of [wrong, wrong.slice(1)]) {
        const split = await run(two, ask, DAY, some);
        assert.deepEqual([split.code, split.stdout, asked], [2, '', []]);
        assert.equal(split.stderr, `The tree's own places do not agree, so nothing was asked: put these right first (tools/pins/places.test.ts).\n${some.map(({ path, line, what }) => `  ${path}:${line}: ${what}\n`).join('')}`);
    }
    const typed = spawnSync(join(import.meta.dirname, '../current'), ['--raise'], { encoding: 'utf8' });
    assert.deepEqual([typed.status, typed.stdout, typed.stderr], [2, '', 'usage: tools/current\n']);
});

test('./tools/current itself, on this tree where no page is there to read: every thing that has a source is named as not read, with its address, and none is called current; the job\'s token is given to GitHub', async () => {
    const [signed, bare] = await Promise.all([{ GITHUB_TOKEN: 'a-token-of-a-test' }, { GITHUB_TOKEN: undefined }].map((env) => ranAlone('tools/current', [], env))) as [Awaited<ReturnType<typeof ranAlone>>, Awaited<ReturnType<typeof ranAlone>>];
    assert.deepEqual([signed.status, signed.stderr, bare.status], [3, '', 3]);
    assert.match(signed.stdout, /^What the tree pins, asked of each thing's own project on \d{4}-\d{2}-\d{2}\.\n/);
    const uv = (status: number) => new RegExp(`^  uv [\\d.]+: https://api\\.github\\.com/repos/astral-sh/uv/releases\\S+ answered ${status}$`, 'm');
    assert.match(signed.stdout, uv(404));
    assert.match(bare.stdout, uv(403));
    const read = signed.stdout.slice(0, signed.stdout.indexOf('NOT READ'));
    for (const thing of THINGS.filter(({ releases }) => releases !== undefined)) assert.ok(!read.includes(`  ${thing.name} `) && signed.stdout.includes(`\n  ${thing.name} `), thing.name);
    assert.match(signed.stdout, /\n\nWhat to do next\. Where a page did not answer, [^\n]*\n$/, 'and nothing else to do');
});

test('./tools/current itself, where two places of its tree do not agree: exit 2, nothing on standard output, and on standard error why, with each file and its line; nothing is asked', async (t) => {
    const repo = repositoryWith({ 'guide.md': 'It runs on\nNode.js 24.24.0.\n', 'images/Dockerfile': 'FROM node:24.1.0-bookworm-slim\n' });
    t.after(() => rmSync(repo, { recursive: true, force: true }));
    const split = await ranAlone('tools/current', [], {}, repo);
    assert.deepEqual([split.status, split.stdout, split.asked], [2, '', []]);
    const [why, ...places] = split.stderr.trimEnd().split('\n');
    assert.equal(why, 'The tree\'s own places do not agree, so nothing was asked: put these right first (tools/pins/places.test.ts).');
    assert.deepEqual(places.map((place) => /^ {2}(\S+: Node\.js [\d.]+, where \S+ says [\d.]*\d)/.exec(place)?.[1]), ['guide.md:2: Node.js 24.24.0, where images/Dockerfile:1 says 24.1.0', 'images/Dockerfile:1: Node.js 24.1.0, where guide.md:2 says 24.24.0']);
    writeFileSync(join(repo, 'guide.md'), 'It runs on\nNode.js 24.1.0.\n');
    const agreed = await ranAlone('tools/current', [], {}, repo);
    assert.deepEqual([agreed.status, agreed.stderr, agreed.asked.includes('https://nodejs.org/dist/index.json')], [3, '', true], 'the control: once the two agree, it goes on to ask');
    assert.match(agreed.stdout, /^ {2}Node\.js 24\.1\.0: https:\/\/nodejs\.org\/dist\/index\.json answered 404$/m);
});

/** What was asked, by which header, and how long was waited, of a network that answers `answers` in turn. */
function network(answers: readonly (number | string)[]) {
    const asked: { url: string; method: string | undefined; agent: string | null; authorization: string | null; names: string[] }[] = [];
    const waited: number[] = [];
    const fetching = (async (url: string, init: RequestInit) => {
        const headers = new Headers(init.headers);
        asked.push({ url, method: init.method, agent: headers.get('user-agent'), authorization: headers.get('authorization'), names: [...headers.keys()] });
        assert.ok(init.signal instanceof AbortSignal && !init.signal.aborted, 'an asking that ends');
        const next = answers[Math.min(asked.length, answers.length) - 1]!;
        if (next === 'late') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        if (typeof next === 'string') throw new TypeError('fetch failed', { cause: Object.assign(new Error('a socket'), { code: next }) });
        return new Response(`answer ${asked.length}`, { status: next, headers: { 'x-of-a-test': 'said' } });
    }) as typeof fetch;
    return { asked, waited, fetching, pause: async (ms: number) => { waited.push(ms); } };
}

test('an address that does not answer, or whose server fails, is asked three times over fifteen seconds; any other answer is taken as it is', async () => {
    for (const [answers, status, times, waited] of [[[200], 200, 1, []], [[404], 404, 1, []], [['ECONNRESET', 200], 200, 2, [5_000]], [[503, 'ECONNREFUSED', 200], 200, 3, [5_000, 10_000]], [[500], 500, 3, [5_000, 10_000]], [[429], 429, 3, [5_000, 10_000]]] as const) {
        const net = network(answers);
        const answer = await asker(net)('https://nodejs.org/dist/index.json');
        assert.deepEqual([answer.status, answer.text, net.asked.length, net.waited], [status, `answer ${times}`, times, waited], JSON.stringify(answers));
    }
    for (const [never, why] of [['ENOTFOUND', 'ENOTFOUND'], ['late', 'The operation was aborted due to timeout']] as const) {
        const gone = network([never]);
        await assert.rejects(asker(gone)('https://nodejs.org/dist/index.json'), (error) => error instanceof NotRead && error.message === `https://nodejs.org/dist/index.json did not answer (${why})`);
        assert.equal(gone.asked.length, 3);
    }
    const net = network([200]);
    const { header } = await asker(net)('https://nodejs.org/dist/index.json', { method: 'HEAD', headers: { Accept: 'application/json' } });
    await asker(net)('https://nodejs.org/dist/index.json');
    assert.deepEqual([header('X-Of-A-Test'), header('x-none'), net.asked.map(({ method, names }) => [method, names])], ['said', null, [['HEAD', ['accept', 'user-agent']], ['GET', ['user-agent']]]]);
});

test('an address is asked under a name that says nothing of who asks; the job\'s token goes to GitHub\'s addresses alone, and only once their limit refuses', async () => {
    const [node, git] = ['https://nodejs.org/dist/index.json', github('astral-sh/uv')];
    const token = 'a-token-of-a-test';
    const net = network([200, 200, 403, 200, 200, 200]);
    const ask = asker({ ...net, token });
    assert.deepEqual([(await ask(node)).status, (await ask(git)).status, (await ask(git)).status, (await ask(git)).status, (await ask(node)).status], [200, 200, 200, 200, 200]);
    assert.deepEqual(net.asked.map(({ url, authorization }) => [url, authorization]), [[node, null], [git, null], [git, null], [git, `Bearer ${token}`], [git, `Bearer ${token}`], [node, null]], 'the third is refused and asked again, signed; those after it signed from the first');
    assert.deepEqual([net.waited, [...new Set(net.asked.map(({ agent }) => agent))], [...new Set(net.asked.flatMap(({ names }) => names))].sort()], [[], ['version-check'], ['authorization', 'user-agent']]);
    for (const other of [node, 'https://thing.example/https://api.github.com/', 'https://api.github.com.thing.example/']) {
        const elsewhere = network([403]);
        assert.equal((await asker({ ...elsewhere, token })(other)).status, 403);
        assert.deepEqual(elsewhere.asked.map(({ authorization }) => authorization), [null], `another host's refusal brings no token: ${other}`);
    }
    const slow = network([429, 503, 503, 200]);
    assert.deepEqual([(await asker({ ...slow, token })(git)).status, slow.asked.map(({ authorization }) => authorization !== null)], [200, [false, true, true, true]], 'the asking that the limit refused is none of the three');
    const refused = network([403]);
    assert.equal((await asker({ ...refused, token })(git)).status, 403);
    assert.deepEqual(refused.asked.map(({ authorization }) => authorization), [null, `Bearer ${token}`], 'refused with it too: asked no more');
    const none = network([403]);
    assert.equal((await asker(none)(git)).status, 403);
    assert.equal(none.asked.length, 1, 'with no token, a refusal is the answer');
});
