// The issue the weekly workflow keeps, on a double of GitHub's API: made when something is behind, left as it is when nothing changes, written
// again with a comment for what is newly behind, closed when nothing is, open again after; somebody else's never touched, never two of ours;
// a source not read said in it, or in the run's log alone where none is open, and red; GitHub refusing or away said and red, and the next run
// going on from there.
//
// @lesson -- GitHub tells nobody of a text written again: an issue whose text alone changed would say a new flaw to nobody.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { workflowEvents, workflowJobs, WORKFLOWS } from '../tests/testing/workflow.ts';
import { AUTHOR, issuesOf, TITLE, week } from './issue.ts';
import { DAY, page, ranAlone, world, type Change } from './testing/projects.ts';
import { gitHub, REPOSITORY, TOKEN, type Held } from './testing/gitHub.ts';

const GITHUB = await gitHub();
after(() => GITHUB.close());
beforeEach(() => { GITHUB.issues.length = 0; GITHUB.written(); GITHUB.refuse(null); });
const issues = () => issuesOf({ api: GITHUB.url, repository: REPOSITORY, token: TOKEN });

/** One week's run in a world changed so, and what it wrote. */
async function run(change: Change = {}, today = DAY): Promise<{ code: number; stdout: string; stderr: string; written: string[]; done: string }> {
    const { tree, ask } = world(change);
    const told = await week(tree, ask, issues(), today, []);
    return { ...told, written: GITHUB.written(), done: told.stdout.slice(told.stdout.lastIndexOf('\n\n') + 2).trimEnd() };
}

/** Everything raised to what the pages list, but what the models run on. */
const RAISED = { pgvector: '1.0.0', pg_textsearch: '1.7.0', haproxy: '3.4.11', 'debian-archive': '20261225T000000Z', uv: '0.14.0', k3s: '1.37.4+k3s1', keycloak: '26.8.4', 'actions/checkout': '7', 'actions/upload-artifact': '7' };
const UV = 'https://api.github.com/repos/astral-sh/uv/releases?per_page=30&page=1';
const NODE = 'https://nodejs.org/dist/index.json';
const KEYCLOAK = 'https://api.github.com/repos/keycloak/keycloak/releases?per_page=30&page=1';
const PYTHON_END = 'https://peps.python.org/api/release-cycle.json';
/** uv's page with a release more. */
const uv = (version: string, body = '') => ({ [UV]: JSON.stringify([{ tag_name: version, draft: false, prerelease: false, published_at: '2027-01-02T01:00:00Z', html_url: `https://github.com/astral-sh/uv/releases/tag/${version}`, body }, ...JSON.parse(page(UV)) as object[]]) });
const nodeWith = (version: string, security: boolean) => ({ [NODE]: JSON.stringify([{ version: `v${version}`, date: '2027-01-03', lts: 'Krypton', security }, ...JSON.parse(page(NODE)) as object[]]) });
/** What the mark at the end of the text says was said of each thing. */
const markOf = (body: string): unknown => JSON.parse(/<!-- pins-behind: (.*) -->$/.exec(body)![1]!);
const only = (): Held => { assert.equal(GITHUB.issues.length, 1, 'one issue, and never a second'); return GITHUB.issues[0]!; };

test('none yet: the issue is made, in words for whoever has never seen the repository; the same week again writes nothing', async () => {
    const first = await run();
    assert.deepEqual([first.code, first.stderr, first.written, first.done], [0, '', ['POST issues'], 'issue #1 is made']);
    const { title, body, user, comments } = only();
    assert.deepEqual([title, user.login, comments], [TITLE, AUTHOR, []]);
    assert.match(body, /^This repository pins what its product runs on, .* It raises nothing: a person does\. .*\n\n## Behind\n\n### pgvector 0\.8\.7: 1\.0\.0 is out, of 2026-12-08\n\n- \*\*what it is for\*\*: the database's vectors; /);
    assert.match(body, /^### uv 0\.13\.5: 0\.14\.0 is out, of 2026-12-17\n\n- \*\*what it is for\*\*: installs the Python environments, each from its lock\n- \*\*security\*\*: 0\.13\.10, its notes name GHSA-vjvj-3m3f-fgmm\n- \*\*its image\*\*: `ghcr\.io\/astral-sh\/uv:0\.14\.0@sha256:[0-9a-f]{64}`\n- \*\*notes\*\*: https:\/\/github\.com\/astral-sh\/uv\/releases\/tag\/0\.14\.0\n- \*\*to change\*\*: `images\/Dockerfile:3`$/m);
    assert.match(body, /\n## What the two masking models run on\n\nWhat the masker's two models run on, .*\n\n- the judge's mlx 0\.32\.4: 0\.33\.0 is out, of 2026-12-18\n/);
    assert.match(body, /\n## What to do\n\nRaise each in a commit of its own, .*\n\n`\.\/tools\/current` asks the same again from a clone, at any time\.\n\n<!-- pins-behind: .* -->$/);
    assert.deepEqual(markOf(body), { pgvector: '1.0.0', pg_textsearch: '1.7.0', haproxy: '3.4.11', 'debian-archive': '20261224T235959Z', uv: '0.14.0', k3s: '1.37.4+k3s1', keycloak: '26.8.4', 'actions/checkout': '7', 'actions/upload-artifact': '7' });
    assert.match(body, /\n- \*\*to change\*\*: `images\/Dockerfile:3`\n\n### k3s 1\.37\.3\+k3s1: .*\n\n(?:- .*\n)*- \*\*to change\*\*: `guide\.md:1`, `cluster\/README\.md:1,3`\n\n### Keycloak /);
    assert.deepEqual([...body.slice(body.indexOf('## What the two masking models'), body.indexOf('## What to do')).matchAll(/^- (.+?) [^ ]+: /gm)].map((m) => m[1]),
        ['the judge\'s mlx', 'the judge\'s tokenizers', 'the judge\'s transformers', 'the NER\'s gliner2', 'the NER\'s torch', 'the NER\'s transformers', 'the NER\'s weights']);
    assert.doesNotMatch(body, /\n\n\n|[^\n]\n#/, 'a blank line, and one alone, before each heading');
    assert.doesNotMatch(body, new RegExp(`Not read|Nothing is behind|${DAY}`), 'nor the day it was asked, which would write it again every week');
    assert.doesNotMatch(body.split('<!--')[0]!, /(?<![\w`:.-])@\w/, 'nobody is named by an @');
    for (const today of [DAY, '2027-01-02', '2027-01-09']) {
        const again = await run({}, today);
        assert.deepEqual([again.code, again.written, again.done], [0, [], 'issue #1 says it already: nothing is written']);
    }
});

test('a thing newly behind: its comment, then the text; a newer release of one already behind, the text alone, but a comment where it corrects flaws', async () => {
    await run();
    const newly = await run({ pages: nodeWith('24.25.0', true) });
    assert.deepEqual([newly.code, newly.written, newly.done], [0, ['POST issues/1/comments', 'PATCH issues/1 body'], 'issue #1: a comment says 1 newly behind\nissue #1 is written again']);
    assert.deepEqual(only().comments, ['Newly behind:\n\n- Node.js 24.24.0: 24.25.0 is out, of 2027-01-03. Security: Node.js calls it a security release\n\nThe text at the top says what each is for and what to change.']);
    assert.match(only().body, /^### Node\.js 24\.24\.0: 24\.25\.0 is out, of 2027-01-03$/m);
    // The week after, with Node as it was said and uv one release on: nothing for anybody's mail.
    const plain = await run({ pages: { ...nodeWith('24.25.0', true), ...uv('0.14.1') } });
    assert.deepEqual([plain.written, only().comments.length], [['PATCH issues/1 body'], 1]);
    const flawed = await run({ pages: { ...nodeWith('24.25.0', true), ...uv('0.14.2', 'Corrects CVE-2027-10001.') } });
    assert.deepEqual([flawed.written, only().comments.length], [['POST issues/1/comments', 'PATCH issues/1 body'], 2]);
    assert.match(only().comments[1]!, /^Newly behind:\n\n- uv 0\.13\.5: 0\.14\.2 is out, of 2027-01-02\. Security: its notes name CVE-2027-10001\n\n/, 'the new one alone, and not what was said before');
    assert.deepEqual((await run({ pages: { ...nodeWith('24.25.0', true), ...uv('0.14.2', 'Corrects CVE-2027-10001.') } })).written, []);
});

test('several things newly behind at once are said in one comment, a line each', async () => {
    await run({ pinned: { ...RAISED, uv: '0.13.5' } });
    assert.doesNotMatch(only().body, /Nothing is behind/, 'one thing is');
    const many = await run();
    assert.equal(many.done, 'issue #1: a comment says 8 newly behind\nissue #1 is written again');
    assert.match(only().comments[0]!, /^Newly behind:\n\n(?:- [^\n]+ is out[^\n]*\n){8}\nThe text at the top says what each is for and what to change\.$/);
});

test('an image built again under its tag: said once; another build, the text alone; another one pinned, and built again since, said anew; and a release after it too', async () => {
    const node = 'node:24.24.0-bookworm-slim';
    const [first, second] = ['ab'.repeat(32), 'cd'.repeat(32)];
    const built = (digest: string): Change => ({ pinned: RAISED, images: { [node]: `sha256:${digest}` } });
    const ours = /node:24\.24\.0-bookworm-slim@sha256:([0-9a-f]{64})/.exec([...world().tree.values()].join('\n'))![1]!;
    await run({ pinned: { ...RAISED, uv: '0.13.5' } });
    assert.deepEqual([(await run(built(first))).written, only().comments], [['POST issues/1/comments', 'PATCH issues/1 body'], ['Newly behind:\n\n- Node.js 24.24.0: its image was built again\n\nThe text at the top says what each is for and what to change.']]);
    assert.deepEqual([markOf(only().body), (await run(built(first))).written, (await run(built(second))).written, markOf(only().body)], [{ node: ours }, [], ['PATCH issues/1 body'], { node: ours }]);
    // The tree pins the second build now, and its registry holds a third; then one that came and went between two weeks, which the issue never said.
    for (const [pinned, comments] of [[second, 2], ['56'.repeat(32), 3]] as const) {
        const { tree, ask } = world(built('ef'.repeat(32)));
        const raised = new Map([...tree].map(([path, text]) => [path, text.replace(/(node:24\.24\.0-bookworm-slim@sha256:)[0-9a-f]{64}/, `$1${pinned}`)]));
        await week(raised, ask, issues(), DAY, []);
        assert.deepEqual([GITHUB.written(), only().comments.length, markOf(only().body)], [['POST issues/1/comments', 'PATCH issues/1 body'], comments, { node: pinned }]);
    }
    await run({ ...built('ef'.repeat(32)), pages: nodeWith('24.25.0', false) });
    assert.match(only().comments[3]!, /^Newly behind:\n\n- Node\.js 24\.24\.0: 24\.25\.0 is out, of 2027-01-03\n\n/);
});

test('two images of one thing: each is said once, a week when the other alone is read among them; the one said, raised and built again since, is said anew, though the other stands where it was', async () => {
    const [slim, whole] = ['node:24.24.0-bookworm-slim', 'node:24.24.0-bookworm'];
    const [mine, other, first, second] = ['56', '34', 'ab', 'cd'].map((of) => of.repeat(32)) as [string, string, string, string];
    /** A week with the slim one pinned at `ours`, and what the registry holds of each: a number where it refuses, null where the whole one is as it was pinned. */
    const weekOf = async (ours: string, today: string | number, beside: string | null = '12'.repeat(32)): Promise<string[]> => {
        const { tree, ask } = world({ pinned: RAISED, images: { [slim]: typeof today === 'number' ? today : `sha256:${today}`, [whole]: `sha256:${beside ?? other}` } });
        const held = new Map([...tree].map(([path, text]) => [path, text.replace(/(node:24\.24\.0-bookworm-slim@sha256:)[0-9a-f]{64}/, `$1${ours}`)])).set('other/Dockerfile', `FROM ${whole}@sha256:${other}\n`);
        await week(held, ask, issues(), DAY, []);
        return GITHUB.written();
    };
    const [told, text] = [['POST issues/1/comments', 'PATCH issues/1 body'], ['PATCH issues/1 body']];
    // The whole one is built again in a week when the slim one's registry refuses: news, and the slim one is none once it is read again.
    assert.deepEqual([await weekOf(mine, first, null), await weekOf(mine, 403), markOf(only().body)], [['POST issues'], told, { node: `${mine} ${other}` }]);
    assert.deepEqual([await weekOf(mine, first), await weekOf(mine, first), await weekOf(mine, 403), markOf(only().body), await weekOf(mine, first)], [text, [], text, { node: `${mine} ${other}` }, text]);
    assert.deepEqual([await weekOf(first, second), markOf(only().body), only().comments.length], [told, { node: `${first} ${other}` }, 2]);
});

test('a mark that somebody wrote over, whole or in one of its members, is no word on what was said: it is said again; a text sent back in another system\'s lines is the same one', async () => {
    await run({ pinned: { ...RAISED, uv: '0.13.5' } });
    const { body } = only();
    for (const over of ['{"uv":3}', '{"uv":"the newest"}', '{uv}', '{}']) {
        only().body = body.replace(/pins-behind: .* -->/, `pins-behind: ${over} -->`);
        only().comments.length = 0;
        assert.deepEqual([(await run({ pinned: { ...RAISED, uv: '0.13.5' } })).written, only().comments.length, only().body === body], [['POST issues/1/comments', 'PATCH issues/1 body'], 1, true], over);
    }
    only().body = body.replaceAll('\n', '\r\n');
    assert.deepEqual((await run({ pinned: { ...RAISED, uv: '0.13.5' } })).written, []);
});

test('a release that was withdrawn is said no more, and the one after it is new', async () => {
    const before = { ...RAISED, uv: '0.13.17' };
    const without = { [UV]: JSON.stringify((JSON.parse(page(UV)) as { tag_name: string }[]).filter((row) => row.tag_name !== '0.14.0')) };
    await run({ pinned: before });
    assert.deepEqual([(await run({ pinned: before, pages: without })).done, markOf(only().body)], ['issue #1 is closed: nothing is behind', {}]);
    assert.deepEqual((await run({ pinned: before, pages: uv('0.14.1') })).written, ['POST issues/1/comments', 'PATCH issues/1 body state state_reason']);
});

test('Debian\'s archive, which some package\'s correction moves nearly every week: said when it is newly behind, the text alone after', async () => {
    const updates = 'https://www.debian.org/lts/security/';
    const more = (day: string) => ({ [updates]: page(updates).replace('<p>', `<p>\n<code>[${day}]</code> <strong><a href="https://security-tracker.debian.org/tracker/DLA-5020-1"> T</a> <a href="https://lists.debian.org/a">DLA-5020-1 openssl</a></strong> security update<br>`) });
    await run({ pinned: { ...RAISED, 'debian-archive': '20261221T000000Z' } });
    const moved = await run({ pinned: { ...RAISED, 'debian-archive': '20261221T000000Z' }, pages: more('02 Jan 2027') });
    assert.deepEqual([moved.written, only().comments], [['PATCH issues/1 body'], []]);
    assert.match(only().body, /5 security updates since ours: openssl, c-ares, .*\n- \*\*when\*\*: from 2027-01-03 on: /);
    // Raised past all that was said, and a package corrected after it: newly behind.
    const again = await run({ pinned: { ...RAISED, 'debian-archive': '20270103T000000Z' }, pages: more('10 Jan 2027') });
    assert.deepEqual([again.written, only().comments], [['POST issues/1/comments', 'PATCH issues/1 body'], ['Newly behind:\n\n- Debian\'s archive 2027-01-03: 2027-01-10 is out. Security: 1 security update since ours: openssl\n\nThe text at the top says what each is for and what to change.']]);
});

test('nothing behind: closed, whatever the models\' runtimes are at; behind again: the same one open again, with its comment', async () => {
    await run();
    const raised = await run({ pinned: RAISED });
    assert.deepEqual([raised.code, raised.written, raised.done], [0, ['PATCH issues/1 body state state_reason'], 'issue #1 is closed: nothing is behind']);
    assert.deepEqual([only().state, only().state_reason, only().comments], ['closed', 'completed', []]);
    assert.match(only().body, /\n\nNothing is behind\.\n\n## What the two masking models run on\n/);
    assert.deepEqual((await run({ pinned: RAISED })).written, []);
    // Raised too, what the models run on is said no more.
    const models = { 'judge:mlx': '0.33.0', 'judge:tokenizers': '1.0.1', 'judge:transformers': '5.27.1', 'ner:gliner2': '2.2.2', 'ner:torch': '2.16.0', 'ner:transformers': '5.27.1', 'ner:weights': 'bb79244e189b0b5ae62b0abe00922b5931800864' };
    only().state = 'open';
    await run({ pinned: { ...RAISED, ...models } });
    assert.match(only().body, /\n\nNothing is behind\.\n\n## What to do\n\nNothing: all that is raised for being behind is the newest of its line\.\n\n`\.\/tools\/current` asks the same again from a clone, at any time\.\n\n<!-- /);
    await run({ pinned: RAISED });
    const again = await run({ pinned: RAISED, pages: uv('0.14.1') });
    assert.deepEqual([again.written, again.done], [['POST issues/1/comments', 'PATCH issues/1 body state state_reason'], 'issue #1: a comment says 1 newly behind\nissue #1 is open again']);
    assert.deepEqual([only().state, only().state_reason], ['open', 'reopened']);
    // With no issue and nothing behind, none is made.
    GITHUB.issues.length = 0;
    const none = await run({ pinned: RAISED });
    assert.deepEqual([none.code, none.written, none.done], [0, [], 'nothing is behind, and there is no issue']);
});

test('closed by hand: it stays closed until something new is behind, a thing raised and behind again among it', async () => {
    await run();
    only().state = 'closed';
    const read = await run({ pages: uv('0.14.1') });
    assert.deepEqual([read.written, read.done], [[], 'issue #1 is closed, and nothing is newly behind']);
    const { uv: raised } = RAISED;
    assert.deepEqual((await run({ pinned: { uv: raised } })).written, [], 'raised: still nothing new');
    const again = await run({ pinned: { uv: raised }, pages: uv('0.14.1') });
    assert.deepEqual([again.written, only().state], [['POST issues/1/comments', 'PATCH issues/1 body state state_reason'], 'open'], 'what was said before the raise is no word on what came after it');
    assert.match(only().comments[0]!, /^Newly behind:\n\n- uv 0\.14\.0: 0\.14\.1 is out, of 2027-01-02\n\n/);
});

test('somebody else\'s issue is never touched, whatever its title or its text; ours is known past the first hundred', async () => {
    await run();
    const { body } = only();
    GITHUB.issues.length = 0;
    const others = [GITHUB.put('a-person', { title: TITLE, body: 'Mine.' }), GITHUB.put('a-person', { title: TITLE, body }), GITHUB.put('another-app[bot]', { title: TITLE, body }), GITHUB.put(AUTHOR, { title: TITLE, body: 'Another workflow\'s.' }),
        GITHUB.put(AUTHOR, { title: TITLE, body, pull: true })];
    for (let i = 0; i < 100; i += 1) GITHUB.put('a-person', { title: `Issue ${i}`, body: '' });
    const before = JSON.stringify(GITHUB.issues);
    const made = await run();
    assert.deepEqual([made.written, made.done, GITHUB.issues.length], [['POST issues'], 'issue #106 is made', 106]);
    assert.equal(JSON.stringify(GITHUB.issues.slice(0, 105)), before);
    assert.equal(others.length, 5);
    assert.deepEqual((await run()).written, [], 'found again on the second page');
});

test('two of ours: the oldest is kept, the other closed, once', async () => {
    await run();
    GITHUB.put(AUTHOR, { title: TITLE, body: only().body });
    const two = await run();
    assert.deepEqual([two.code, two.written, two.done], [0, ['PATCH issues/2 state state_reason'], 'issue #2 is a second one of ours, and closed: #1 is the one\nissue #1 says it already: nothing is written']);
    assert.deepEqual(GITHUB.issues.map((issue) => [issue.state, issue.state_reason]), [['open', null], ['closed', 'not_planned']]);
    assert.deepEqual((await run()).written, []);
    // The one closed by hand, and a second one open.
    [GITHUB.issues[0]!.state, GITHUB.issues[1]!.state] = ['closed', 'open'];
    assert.equal((await run()).done, 'issue #2 is a second one of ours, and closed: #1 is the one\nissue #1 is closed, and nothing is newly behind');
});

test('a source not read is said in the issue, which is not closed on it, and the run is red; read again, what was said is not said twice', async () => {
    await run({ pinned: { ...RAISED, uv: '0.13.5' } });
    const away = await run({ pinned: { ...RAISED, uv: '0.13.5' }, pages: { [UV]: 'away' } });
    assert.deepEqual([away.code, away.written, away.stderr], [1, ['PATCH issues/1 body'], 'Not read: uv. The answer says why, and what to do next; then run this again.\n']);
    assert.match(only().body, /\n\nNothing is behind among what could be read\.\n\n## Not read this week\n\nWhat each would have said is not known\.\n\n- uv: https:\/\/api\.github\.com\/repos\/astral-sh\/uv\/releases\?per_page=30&page=1 did not answer \(ECONNRESET\)\n/);
    assert.equal(only().state, 'open');
    const back = await run({ pinned: { ...RAISED, uv: '0.13.5' } });
    assert.deepEqual([back.code, back.written, only().comments], [0, ['PATCH issues/1 body'], []]);
    // A later release that corrects flaws, read in a week when its image's registry refuses: said then, and not again once the registry answers.
    const flawed = { pinned: { ...RAISED, uv: '0.13.5' }, pages: uv('0.14.2', 'Corrects CVE-2027-10001.') };
    const half = await run({ ...flawed, images: { 'ghcr.io/astral-sh/uv:0.13.5': 403 } });
    assert.deepEqual([half.code, half.written, markOf(only().body)], [1, ['POST issues/1/comments', 'PATCH issues/1 body'], { uv: '0.14.2' }]);
    assert.deepEqual([(await run(flawed)).written, only().comments.length], [['PATCH issues/1 body'], 1]);
    // A release by a name of another form: what was read stands as it did, that name among what was not, and once it is read it is news.
    const named = await run({ ...flawed, pages: uv('0.15') });
    assert.deepEqual([named.code, named.written, markOf(only().body)], [1, ['PATCH issues/1 body'], { uv: '0.14.0' }]);
    assert.match(only().body, /\n### uv 0\.13\.5: 0\.14\.0 is out, of 2026-12-17\n[\s\S]*\n## Not read this week\n\nWhat each would have said is not known\.\n\n- uv: https:\/\/api\.github\.com\/\S+ answered in a form this does not read: a release called `0\.15`, of 2027-01-02\n/);
    assert.deepEqual([(await run({ ...flawed, pages: uv('0.15.0', 'Corrects CVE-2027-10002.') })).written, only().comments.length], [['POST issues/1/comments', 'PATCH issues/1 body'], 2]);
    // Where none is open, a source not read opens none again and makes none: the run's log alone says it, and the run is red.
    only().state = 'closed';
    const closed = await run({ pinned: RAISED, pages: { [UV]: 403, [NODE]: 403 } });
    GITHUB.issues.length = 0;
    const none = await run({ pinned: RAISED, pages: { [UV]: 403, [NODE]: 403 } });
    assert.deepEqual([closed.done, none.done], ['issue #1 is closed, and nothing is newly behind', 'nothing is behind among what could be read: no issue is made']);
    for (const { code, written, stdout, stderr } of [closed, none]) {
        assert.deepEqual([code, written], [1, []]);
        assert.match(stderr, /^Not read: Node\.js, uv\. /);
        assert.match(stdout, /^ {2}uv 0\.14\.0: https:\/\/api\.github\.com\/\S+ answered 403/m, 'with what it did');
    }
});

test('a release said before is what was said still, in a week when its page is not read and its image was built again: it is not said twice', async () => {
    const away = { [KEYCLOAK]: 'away' } as const;
    const said = (): unknown => (markOf(only().body) as Record<string, string>)['keycloak'];
    await run();
    assert.deepEqual([(await run({ pages: away })).written, said()], [['PATCH issues/1 body'], '26.8.4']);
    assert.match(only().body, /^### Keycloak 26\.8\.1: its image was built again$/m, 'the control: that week its image is all there is to say');
    assert.deepEqual([(await run()).written, only().comments], [['PATCH issues/1 body'], []]);
    // One whose release was never said: its image is said, another build of it changes the text alone, and its release is new once its page answers.
    GITHUB.issues.length = 0;
    const built = (digest: string): Change => ({ pages: away, images: Object.fromEntries(['26.8.1', '26.8.3', '26.8.4'].map((version) => [`quay.io/keycloak/keycloak:${version}`, `sha256:${digest}`])) });
    const ours = (version?: string): string => /keycloak:[\d.]+@sha256:([0-9a-f]{64})/.exec([...world(version === undefined ? {} : { pinned: { keycloak: version } }).tree.values()].join('\n'))![1]!;
    await run(built('ab'.repeat(32)));
    assert.deepEqual([(await run(built('ab'.repeat(32)))).written, said()], [[], ours()]);
    assert.deepEqual([(await run(built('cd'.repeat(32)))).written, said()], [['PATCH issues/1 body'], ours()]);
    // Raised to another release, whose own image was built again since: news, though an image is all that was said and all there is to say.
    const between = { pinned: { keycloak: '26.8.3' }, ...built('ef'.repeat(32)) };
    assert.deepEqual([(await run(between)).written, only().comments[0]!.split('\n')[2]], [['POST issues/1/comments', 'PATCH issues/1 body'], '- Keycloak 26.8.3: its image was built again']);
    await run();
    assert.match(only().comments[1]!, /^Newly behind:\n\n- Keycloak 26\.8\.1: 26\.8\.4 is out, /);
    // Raised to what was said: an image built again since is news, once.
    const raised = { pinned: { keycloak: '26.8.4' }, ...built('ef'.repeat(32)) };
    assert.deepEqual([(await run(raised)).written, only().comments[2]!.split('\n')[2], said()], [['POST issues/1/comments', 'PATCH issues/1 body'], '- Keycloak 26.8.4: its image was built again', ours('26.8.4')]);
    assert.deepEqual((await run(raised)).written, []);
});

test('a line that ends within six months is said in a comment, once, and holds the issue open; its end moved, said again', async () => {
    await run({ pinned: { ...RAISED, uv: '0.13.5' } });
    await run({ pinned: RAISED });
    const ends = await run({ pinned: RAISED }, '2027-04-01');
    assert.deepEqual([ends.written, only().state], [['POST issues/1/comments', 'PATCH issues/1 body state state_reason'], 'open']);
    assert.match(only().comments[0]!, /^Newly behind:\n\n- Python 3\.11, corrected until October 2027 \(https:\/\/devguide\.python\.org\/versions\/\): its line ends within six months\n\n/);
    assert.match(only().body, /\n## Lines that end within six months\n\n- Python 3\.11, corrected until October 2027 /);
    assert.deepEqual((await run({ pinned: RAISED }, '2027-04-08')).written, []);
    // The end's page away for a week, and back: said once all the same.
    assert.deepEqual((await run({ pinned: RAISED, pages: { [PYTHON_END]: 'away' } }, '2027-04-15')).written, ['PATCH issues/1 body']);
    assert.deepEqual([(await run({ pinned: RAISED }, '2027-04-22')).written, only().comments.length], [['PATCH issues/1 body'], 1]);
    const sooner = { pinned: RAISED, pages: { [PYTHON_END]: page(PYTHON_END).replace('"2027-10"', '"2027-08"') } };
    assert.deepEqual([(await run(sooner, '2027-04-29')).written, (await run(sooner, '2027-05-06')).written], [['POST issues/1/comments', 'PATCH issues/1 body'], []]);
    assert.match(only().comments[1]!, /^Newly behind:\n\n- Python 3\.11, corrected until August 2027 /);
});

test('GitHub refusing, or away: said, with what was asked, and red; the next run goes on from what it holds', async () => {
    for (const [which, status, said] of [[/^GET/, 403, /^The issue is not kept: GET .*\/repos\/an-owner\/a-repository\/issues\?state=all.* answered 403\. Run this again/], [/^GET/, undefined, /^The issue is not kept: GET .* had no answer \(.+\)\. Run this again/],
        [/^POST issues$/, 410, /^The issue is not kept: POST .* answered 410\. /]] as const) {
        GITHUB.refuse(which, status);
        const refused = await run();
        assert.deepEqual([refused.code, refused.written, GITHUB.issues.length], [1, [], 0]);
        assert.match(refused.stderr, said);
        assert.match(refused.stdout, /^Behind:$/m, 'what is behind is in the run\'s log all the same');
    }
    GITHUB.refuse(null);
    await run();
    // The comment refused: no text either, so that the news is not taken for said.
    GITHUB.refuse(/comments$/, 403);
    const silent = await run({ pages: nodeWith('24.25.0', true) });
    assert.deepEqual([silent.code, silent.written], [1, []]);
    GITHUB.refuse(null);
    assert.deepEqual((await run({ pages: nodeWith('24.25.0', true) })).written, ['POST issues/1/comments', 'PATCH issues/1 body']);
    // A token that is no longer good.
    const { tree, ask } = world();
    const stale = await week(tree, ask, issuesOf({ api: GITHUB.url, repository: REPOSITORY, token: 'another' }), DAY, []);
    assert.deepEqual([stale.code, /answered 401\. Run this again/.test(stale.stderr)], [1, true]);
    // An answer that is none, of another form, or that never ends; and a flaw of the program's own, which is no refusal.
    const answering = (answer: () => Response) => issuesOf({ api: GITHUB.url, repository: REPOSITORY, token: TOKEN, fetching: (async (_: string, init: RequestInit) => { assert.ok(init.signal instanceof AbortSignal); return answer(); }) as typeof fetch });
    for (const [answer, said] of [[() => new Response('<html>'), ' answered 200 and no JSON.'], [() => new Response('{}'), 'the issues of an-owner/a-repository came in a form this does not read.'], [() => new Response('[]', { status: 302 }), ' answered 302.'],
        [() => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); }, ' had no answer (The operation was aborted due to timeout).']] as const) {
        const { code, stderr } = await week(tree, ask, answering(answer), DAY, []);
        assert.deepEqual([code, stderr.startsWith('The issue is not kept: '), stderr.includes(said)], [1, true, true], stderr);
    }
    await assert.rejects(week(tree, ask, { ...issues(), ours: async () => { throw new TypeError('a flaw of this program'); } }, DAY, []), TypeError);
});

test('the program as the workflow runs it, on this tree where no page is there to read: it keeps the issue of the repository it is told, by the token it is given, and is red', async () => {
    GITHUB.put(AUTHOR, { title: TITLE, body: '<!-- pins-behind: {} -->' });
    const { status, stdout, stderr } = await ranAlone('tools/node', ['tools/pins/issue.ts'], { GITHUB_API_URL: GITHUB.url, GITHUB_REPOSITORY: REPOSITORY, GITHUB_TOKEN: TOKEN });
    assert.deepEqual([status, GITHUB.written(), stdout.slice(stdout.lastIndexOf('\n\n'))], [1, ['PATCH issues/1 body'], '\n\nissue #1 is written again\n'], stderr);
    assert.match(stdout, /^What the tree pins, asked of each thing's own project on \d{4}-\d{2}-\d{2}\.\n/);
    assert.match(stderr, /^Not read: Node\.js, .*\. The answer says why, and what to do next; then run this again\.\n$/);
    assert.match(only().body, /\n\nNothing is behind among what could be read\.\n\n## Not read this week\n\n/);
});

test('where the tree\'s own places do not agree, nothing is asked and the issue is left as it is', async () => {
    const { tree, ask, asked } = world();
    const wrong = [{ path: 'a.md', line: 3, what: 'Node.js 24.1.0, where …' }, { path: 'b.md', line: 1, what: 'Node.js 24.2.0, where …' }];
    for (const some of [wrong, wrong.slice(1)]) {
        const split = await week(tree, ask, issues(), DAY, some);
        assert.deepEqual([split.code, split.stdout, asked, GITHUB.written()], [1, '', [], []]);
        assert.match(split.stderr, /^The tree's own places do not agree, .*\n/);
        assert.ok(split.stderr.endsWith(`.\n${some.map(({ path, line, what }) => `  ${path}:${line}: ${what}\n`).join('')}`), split.stderr);
    }
    // By hand, with one of its three settings missing.
    const set = { GITHUB_API_URL: GITHUB.url, GITHUB_REPOSITORY: REPOSITORY, GITHUB_TOKEN: TOKEN };
    for (const missing of Object.keys(set)) {
        const typed = spawnSync(process.execPath, [join(import.meta.dirname, 'issue.ts')], { encoding: 'utf8', env: { ...process.env, ...set, [missing]: undefined } });
        assert.deepEqual([typed.status, typed.stdout], [2, ''], missing);
        assert.match(typed.stderr, /to ask what is behind, run \.\/tools\/current\n$/);
    }
});

/** What is wrong with the weekly workflow: nothing where it starts once a week and by hand, on this repository's `main` alone, one run at a
 * time, reads the contents and writes issues and nothing else, and does no more than run the program with the job's own token. */
function weeklyFindings(text: string): string[] {
    const findings: string[] = [];
    const events = workflowEvents(text);
    if ([...events.keys()].join(' ') !== 'schedule workflow_dispatch') findings.push(`it starts on ${[...events.keys()].join(', ')}`);
    const [cron, ...more] = events.get('schedule') ?? [];
    const [, minute] = /^- cron: '([1-5]?\d) \d+ \* \* [0-6]'$/.exec(cron ?? '') ?? [];
    if (minute === undefined || more.length > 0) findings.push(`its schedule is not once a week: ${[cron, ...more].join(' ')}`);
    else if (minute === '0') findings.push('it starts at the hour, when GitHub delays runs');
    const block = (name: string) => new RegExp(String.raw`^( *)${name}:\n((?:\1 {2}.*\n)*)`, 'gm');
    const blocks = (name: string) => [...text.matchAll(block(name))].map((m) => m[2]!.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#')).join(', '));
    if (blocks('permissions').join(' | ') !== 'contents: read, issues: write' || /^ *permissions: *\S/m.test(text)) findings.push(`its permissions are ${blocks('permissions').join(' | ')}`);
    if (blocks('concurrency').join(' | ') !== 'group: pins, cancel-in-progress: false') findings.push(`two runs may write at once: ${blocks('concurrency').join(' | ')}`);
    for (const [name, lines] of workflowJobs(text)) {
        if (!lines.includes("    if: github.repository == 'GenesysBrainLLD/brain_core' && github.ref == 'refs/heads/main'")) findings.push(`${name} runs elsewhere than on this repository's main`);
        if (!lines.some((line) => /^ {4}timeout-minutes: \d+$/.test(line))) findings.push(`${name} has no bound`);
        const runs = lines.flatMap((line) => /^ {6}(?:- | {2})run: (.*)$/.exec(line)?.[1] ?? []);
        if (runs.join(' | ') !== './tools/node tools/pins/issue.ts') findings.push(`${name} runs ${runs.join(' | ')}`);
        if (!lines.includes('          persist-credentials: false')) findings.push(`${name} leaves its token in the clone`);
    }
    const given = [...text.matchAll(/\$\{\{(.*?)\}\}/g)].map((m) => m[1]!.trim());
    if (given.join(' ') !== 'github.token') findings.push(`its expressions are ${given.join(', ')}`);
    return findings;
}

test('the weekly workflow: once a week and by hand, on this repository\'s main alone, one at a time; it reads the contents, writes issues, and nothing else; no secret, no package', () => {
    const text = WORKFLOWS.get('pins.yml')!;
    assert.deepEqual(weeklyFindings(text), []);
    for (const [was, put, said] of [
        ["    - cron: '23 5 * * 1'\n", "    - cron: '23 5 * * *'\n", "its schedule is not once a week: - cron: '23 5 * * *'"],
        ["    - cron: '23 5 * * 1'\n", "    - cron: '23 5 * * 1'\n    - cron: '23 5 * * 4'\n", "its schedule is not once a week: - cron: '23 5 * * 1' - cron: '23 5 * * 4'"],
        ["'23 5 * * 1'", "'0 5 * * 1'", 'it starts at the hour, when GitHub delays runs'],
        ['  workflow_dispatch:\n', '', 'it starts on schedule'],
        ['  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n', 'it starts on schedule, workflow_dispatch, push'],
        ['  contents: read\n', '  contents: write\n', 'its permissions are contents: write, issues: write'],
        ['  issues: write\n', '  issues: write\n  pull-requests: write\n', 'its permissions are contents: read, issues: write, pull-requests: write'],
        ['    runs-on: ubuntu-24.04\n', '    runs-on: ubuntu-24.04\n    permissions: write-all\n', 'its permissions are contents: read, issues: write'],
        ['cancel-in-progress: false', 'cancel-in-progress: true', 'two runs may write at once: group: pins, cancel-in-progress: true'],
        [" && github.ref == 'refs/heads/main'", '', "behind runs elsewhere than on this repository's main"],
        ["github.repository == 'GenesysBrainLLD/brain_core' && ", '', "behind runs elsewhere than on this repository's main"],
        ['    timeout-minutes: 10\n', '', 'behind has no bound'],
        ['          persist-credentials: false\n', '          fetch-depth: 0\n', 'behind leaves its token in the clone'],
        ['        run: ./tools/node tools/pins/issue.ts\n', '        run: npm ci && ./tools/node tools/pins/issue.ts\n', 'behind runs npm ci && ./tools/node tools/pins/issue.ts'],
        ['${{ github.token }}', '${{ secrets.ISSUES }}', 'its expressions are secrets.ISSUES'],
    ] as const) {
        assert.ok(text.includes(was), `the control: ${was}`);
        assert.deepEqual(weeklyFindings(text.replace(was, put)), [said], put);
    }
});
