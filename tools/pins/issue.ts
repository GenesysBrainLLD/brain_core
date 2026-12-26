// The one issue of this repository that says what its pins are behind on, kept by the weekly workflow (.github/workflows/pins.yml): made when
// something is behind, written again when that changes, closed when nothing is.
//
// GitHub tells whoever watches of an issue made, closed or opened again and of a comment, and nobody of a text written again: so a thing newly
// behind is said in a comment, and so is a release that corrects flaws of a thing already behind; and a week with nothing new writes nothing.
// The issue is known by a mark in its text and by its author, the workflow's own account, never by its title. The mark holds what the issue
// last said of each thing, which is how the next week knows what is new. Somebody who closes the issue by hand has read it: it stays closed
// until something new is behind. A source that was not read makes no issue, and opens none again: it is said in the issue where one is open,
// and otherwise in the run's log alone, and the run is red both times. An issue is asked nothing twice: a writing that fails is said, the run
// is red, and the next one goes on from what GitHub holds.

import { join } from 'node:path';
import { invokedAsScript } from '../script.ts';
import { APART, endOf, factsOf, isBehind, later, nextOf, report, securityOf, standings, titleOf, toRaise, type Fact, type Standing } from './current.ts';
import { at, findings, treeOf, type Tree } from './places.ts';
import { asker, whyNot, type Ask } from './sources.ts';

/** The account that the workflow's own token writes as. */
export const AUTHOR = 'github-actions[bot]';
export const TITLE = 'What this repository is pinned to that is behind';
const MARK = /<!-- pins-behind: (\{[^\n]*\}) -->/;

/** What the issue last said of each thing behind: its newest release, or, where all there was to say was an image built again, the digest that we
 * pinned of each such image; and of a line that ends, its day. */
type Said = Readonly<Record<string, string>>;

export interface Issue { readonly number: number; readonly open: boolean; readonly body: string }

/** The repository's issues, as far as this needs them. */
export interface Issues {
    /** Those that carry the mark and that AUTHOR wrote, the oldest first. */
    readonly ours: () => Promise<Issue[]>;
    readonly make: (title: string, body: string) => Promise<number>;
    readonly write: (number: number, change: { readonly body?: string; readonly state?: 'open' | 'closed'; readonly state_reason?: 'completed' | 'not_planned' | 'reopened' }) => Promise<void>;
    readonly comment: (number: number, body: string) => Promise<void>;
}

/** GitHub refused, or did not answer: what was asked and what came. */
export class NotDone extends Error {}

/** The issues of `repository` through GitHub's API at `api`, as the account of `token`. */
export function issuesOf({ api, repository, token, fetching = fetch }: { readonly api: string; readonly repository: string; readonly token: string; readonly fetching?: typeof fetch }): Issues {
    const call = async (method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<unknown> => {
        const what = `${method} ${api}/repos/${repository}/issues${path}`;
        let answered: Response;
        let text: string;
        try {
            answered = await fetching(`${api}/repos/${repository}/issues${path}`, {
                method, headers: { 'User-Agent': 'version-check', Authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
            });
            text = await answered.text();
        } catch (error) {
            throw new NotDone(`${what} had no answer (${whyNot(error)})`);
        }
        if (!answered.ok) throw new NotDone(`${what} answered ${answered.status}`);
        try {
            return JSON.parse(text) as unknown;
        } catch {
            throw new NotDone(`${what} answered ${answered.status} and no JSON`);
        }
    };
    return {
        ours: async () => {
            const found: Issue[] = [];
            // Every issue is read, not those GitHub gives as an author's: an answer that left ours out would make a second one.
            for (let page = 1; ; page += 1) {
                const listed = await call('GET', `?state=all&sort=created&direction=asc&per_page=100&page=${page}`);
                if (!Array.isArray(listed)) throw new NotDone(`the issues of ${repository} came in a form this does not read`);
                for (const row of listed as { number: number; state: string; body: string | null; user: { login: string } | null; pull_request?: unknown }[]) {
                    if (row.pull_request === undefined && row.user?.login === AUTHOR && MARK.test(row.body ?? '')) found.push({ number: row.number, open: row.state === 'open', body: row.body! });
                }
                if (listed.length < 100) return found;
            }
        },
        make: async (title, body) => ((await call('POST', '', { title, body })) as { number: number }).number,
        write: async (number, change) => void await call('PATCH', `/${number}`, change),
        comment: async (number, body) => void await call('POST', `/${number}/comments`, { body }),
    };
}

/** What stands in the mark of an issue's text: nothing where somebody wrote over it. */
function saidIn(body: string): Said {
    try {
        return Object.fromEntries(Object.entries(JSON.parse(MARK.exec(body)![1]!) as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    } catch {
        return {};
    }
}

const lineKey = (of: Standing): string => `the line of ${of.key}`;
/** What asks for a person: a thing to raise, and any line that ends soon. */
const asks = (of: Standing): boolean => of.ending || toRaise(of);
/** The digests in what was said of a thing, each of an image of ours that was built again; none where a release was said. */
const imagesIn = (said = ''): string[] => said.split(' ').filter((one) => /^[0-9a-f]{64}$/.test(one));
/** Whether what the issue said of a thing holds of the pin as it is: the release it said is still ahead of ours, or the images built again are
 * those it said, pinned as they were. What was said before a raise is no word on what came after it. */
const stands = (of: Standing, said: string | undefined): said is string => said !== undefined
    && (imagesIn(said).length > 0 ? of.since.length === 0 && of.rebuilt.every((one) => imagesIn(said).includes(one.ours)) : later(said, of.ours) > 0);

/** What is new since the issue last spoke, a line each. */
function news(all: readonly Standing[], before: Said): string[] {
    return all.flatMap((of) => {
        const lines: string[] = [];
        const said = before[of.key];
        const known = stands(of, said);
        // Of a thing that was said, a release that corrects flaws and came after; of one that moves nearly every week, none.
        const flawed = of.since.filter((release) => release.security !== null && (!known || (!of.rolling && later(release.version, said) > 0)));
        if (toRaise(of) && (!known || flawed.length > 0)) lines.push(`${titleOf(of)}${flawed.length === 0 ? '' : `. Security: ${securityOf(of, flawed)}`}`);
        if (of.ending && before[lineKey(of)] !== of.end!.day) lines.push(`${endOf(of)}: its line ends within six months`);
        return lines;
    });
}

/**
 * The mark: what the text says now, and, of a thing not read whole this week, what it said before too: a release, where the project's page was
 * not read, though the image was built again since; an image, where its registry was not read, though that of another image of the thing was.
 * Left out, it would be new again the week after.
 */
function mark(all: readonly Standing[], before: Said): string {
    const said: Record<string, string | undefined> = {};
    for (const of of all) {
        const kept = of.unread.length > 0 ? before : {};
        const last = kept[of.key];
        const holds = !toRaise(of) || (of.since.length === 0 && stands(of, last));
        said[of.key] = holds ? last : of.since[0]?.version ?? [...new Set([...imagesIn(last), ...of.rebuilt.map((one) => one.ours)])].join(' ');
        said[lineKey(of)] = of.ending ? of.end!.day : kept[lineKey(of)];
    }
    return `<!-- pins-behind: ${JSON.stringify(said)} -->`;
}

/** The issue's text. It names no day of its own, so that it changes only when what it says does. */
export function textOf(all: readonly Standing[], before: Said = {}): string {
    const fact = (of: Fact): string => (typeof of === 'string' ? of : of.map((name) => `\`${name}\``).join(', '));
    const section = (title: string, lines: readonly string[]) => (lines.length === 0 ? [] : [`## ${title}`, '', ...lines, '']);
    const behind = all.filter(toRaise);
    const apart = all.filter((of) => of.apart && isBehind(of));
    const unread = all.flatMap((of) => of.unread.map((why) => `- ${of.name}: ${why}`));
    return [
        'This repository pins what its product runs on, what its CI uses and what its guides install, each to one version. Every week a workflow asks each project\'s own page for the newest one of the line we follow, '
        + 'and keeps this issue. It raises nothing: a person does. This text is written again whenever it changes: write in a comment, not here.',
        '',
        ...(behind.length > 0 ? [] : [unread.length > 0 ? 'Nothing is behind among what could be read.' : 'Nothing is behind.', '']),
        ...section('Behind', behind.flatMap((of, i) => [...(i === 0 ? [] : ['']), `### ${titleOf(of)}`, '', ...factsOf(of).map(([name, said]) => `- **${name}**: ${fact(said)}`)])),
        ...section('Lines that end within six months', all.filter((of) => of.ending).map((of) => `- ${endOf(of)}`)),
        ...section('Not read this week', unread.length === 0 ? [] : ['What each would have said is not known.', '', ...unread]),
        ...section('What the two masking models run on', apart.length === 0 ? [] : [APART, '', ...apart.map((of) => `- ${titleOf(of)}`)]),
        ...section('What to do', [...nextOf(all).flatMap((step) => [step, '']), '`./tools/current` asks the same again from a clone, at any time.']),
        mark(all, before),
    ].join('\n');
}

const listed = (lines: readonly string[]): string => lines.map((line) => `- ${line}`).join('\n');

/** The issue brought to what `all` says; what was done, a line each. */
export async function keep(issues: Issues, all: readonly Standing[]): Promise<string[]> {
    const [issue, ...others] = await issues.ours();
    const done: string[] = [];
    // Two of ours, from two runs at once or a text copied by hand: the oldest is the one.
    for (const other of others.filter((of) => of.open)) {
        await issues.write(other.number, { state: 'closed', state_reason: 'not_planned' });
        done.push(`issue #${other.number} is a second one of ours, and closed: #${issue!.number} is the one`);
    }
    const unread = all.some((of) => of.unread.length > 0);
    if (issue === undefined) {
        if (!all.some(asks)) return [unread ? 'nothing is behind among what could be read: no issue is made' : 'nothing is behind, and there is no issue'];
        return [`issue #${await issues.make(TITLE, textOf(all))} is made`];
    }
    const before = saidIn(issue.body);
    const fresh = news(all, before);
    if (!issue.open && fresh.length === 0) return [...done, `issue #${issue.number} is closed, and nothing is newly behind`];
    const ended = !unread && !all.some(asks);
    const body = textOf(all, before);
    // The comment goes first: were the text written and the comment refused, the next week would find the news already said.
    if (fresh.length > 0) {
        await issues.comment(issue.number, `Newly behind:\n\n${listed(fresh)}\n\nThe text at the top says what each is for and what to change.`);
        done.push(`issue #${issue.number}: a comment says ${fresh.length} newly behind`);
    }
    const change = {
        ...(issue.body.replaceAll('\r\n', '\n') === body ? {} : { body }),
        ...(ended ? { state: 'closed', state_reason: 'completed' } as const : issue.open ? {} : { state: 'open', state_reason: 'reopened' } as const),
    };
    if (Object.keys(change).length === 0) return [...done, `issue #${issue.number} says it already: nothing is written`];
    await issues.write(issue.number, change);
    return [...done, `issue #${issue.number} is ${ended ? 'closed: nothing is behind' : issue.open ? 'written again' : 'open again'}`];
}

/** One week's run: the answer, what was done of the issue, and red where a source was not read, or GitHub refused. */
export async function week(tree: Tree, ask: Ask, issues: Issues, today: string, wrong = findings(tree)): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> {
    if (wrong.length > 0) return { code: 1, stdout: '', stderr: `The tree's own places do not agree, so nothing was asked and the issue is as it was (tools/pins/places.test.ts).\n${wrong.map((finding) => `  ${at(finding)}: ${finding.what}`).join('\n')}\n` };
    const all = await standings(tree, ask, today);
    const stdout = `${report(all, today)}\n\n`;
    try {
        const done = await keep(issues, all);
        const unread = all.filter((of) => of.unread.length > 0);
        return { code: unread.length > 0 ? 1 : 0, stdout: `${stdout}${done.join('\n')}\n`, stderr: unread.length === 0 ? '' : `Not read: ${unread.map((of) => of.name).join(', ')}. The answer says why, and what to do next; then run this again.\n` };
    } catch (error) {
        if (!(error instanceof NotDone)) throw error;
        return { code: 1, stdout, stderr: `The issue is not kept: ${error.message}. Run this again: it goes on from what GitHub holds.\n` };
    }
}

if (invokedAsScript(import.meta.filename)) {
    const { GITHUB_API_URL: api, GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env;
    if (api === undefined || repository === undefined || token === undefined) {
        console.error('tools/pins/issue.ts keeps the issue from the weekly workflow, which sets GITHUB_API_URL, GITHUB_REPOSITORY and GITHUB_TOKEN; to ask what is behind, run ./tools/current');
        process.exitCode = 2;
    } else {
        const { code, stdout, stderr } = await week(treeOf(join(import.meta.dirname, '../..')), asker({ token }), issuesOf({ api, repository, token }), new Date().toISOString().slice(0, 10));
        process.stdout.write(stdout);
        process.stderr.write(stderr);
        process.exitCode = code;
    }
}
