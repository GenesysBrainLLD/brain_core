// The one issue of this repository that says what its pins are behind on, kept by the weekly workflow (.github/workflows/pins.yml): made when
// something is behind, written again when that changes, closed when nothing is.
//
// GitHub tells whoever watches of an issue made, closed or opened again and of a comment, and nobody of a text written again: so a thing newly
// behind is said in a comment, and so is a release that corrects flaws of a thing already behind; and a week with nothing new writes nothing.
// The issue is known by a mark in its text and by its author, the workflow's own account, never by its title. The mark holds what the issue
// last said of each thing, which is how the next week knows what is new. Somebody who closes the issue by hand has read it: it stays closed
// until something new is behind. An issue is asked nothing twice: a writing that fails is said, the run is red, and the next one goes on from
// what GitHub holds.

import { join } from 'node:path';
import { invokedAsScript } from '../script.ts';
import { APART, endOf, factsOf, isBehind, later, NEXT, report, securityOf, standings, titleOf, type Fact, type Standing } from './current.ts';
import { at, findings, treeOf, type Tree } from './places.ts';
import { asker, type Ask } from './sources.ts';

/** The account that the workflow's own token writes as. */
export const AUTHOR = 'github-actions[bot]';
export const TITLE = 'What this repository is pinned to that is behind';
const MARK = /<!-- pins-behind: (\{[^\n]*\}) -->/;

/** What the issue last said of each thing behind, its newest release or the digest its image was built again under; and of a line that ends, its day. */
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
        let status: number;
        let text: string;
        try {
            const response = await fetching(`${api}/repos/${repository}/issues${path}`, {
                method, headers: { 'User-Agent': 'version-check', Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
            });
            [status, text] = [response.status, await response.text()];
        } catch (error) {
            const cause = error instanceof Error ? (error.cause ?? error) : error;
            throw new NotDone(`${what} had no answer (${cause instanceof Error ? ((cause as NodeJS.ErrnoException).code ?? cause.message) : String(cause)})`);
        }
        if (status < 200 || status > 299) throw new NotDone(`${what} answered ${status}`);
        try {
            return JSON.parse(text) as unknown;
        } catch {
            throw new NotDone(`${what} answered ${status} and no JSON`);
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
                if (listed.length < 100) return found.sort((a, b) => a.number - b.number);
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
/** What asks for a person: a thing behind that is raised for being behind, and any line that ends soon. */
const asks = (of: Standing): boolean => of.ending || (isBehind(of) && !of.apart);
/** What the issue says of a thing behind, as its mark holds it. */
const saying = (of: Standing): string => of.since[0]?.version ?? of.rebuilt[0]!.today;
/** Whether what the issue said of a thing is still ahead of ours: what was said before a raise is no word on what came after it. */
const stands = (of: Standing, said: string | undefined): said is string => said !== undefined
    && (/^[0-9a-f]{64}$/.test(said) ? of.since.length === 0 && of.rebuilt.every((one) => one.ours !== said) : later(said, of.ours) > 0);

/** What is new since the issue last spoke, a line each. */
function news(all: readonly Standing[], before: Said): string[] {
    return all.filter(asks).flatMap((of) => {
        const lines: string[] = [];
        const said = before[of.key];
        const flawed = of.since.filter((release) => release.security !== null);
        if (isBehind(of) && !of.apart && !stands(of, said)) lines.push(`${titleOf(of)}${flawed.length === 0 ? '' : `. Security: ${securityOf(of, flawed)}`}`);
        else if (isBehind(of) && !of.apart && !of.rolling) {
            const since = flawed.filter((release) => later(release.version, said!) > 0);
            if (since.length > 0) lines.push(`${titleOf(of)}. Security: ${securityOf(of, since)}`);
        }
        if (of.ending && before[lineKey(of)] !== of.end!.day) lines.push(`${endOf(of)}: its line ends within six months`);
        return lines;
    });
}

/** The mark: what the text says now, and, of a thing not read this week, what it said before. */
function mark(all: readonly Standing[], before: Said): string {
    const said: Record<string, string> = {};
    for (const of of all) {
        if (isBehind(of) && !of.apart) said[of.key] = saying(of);
        else if (of.unread.length > 0 && before[of.key] !== undefined) said[of.key] = before[of.key]!;
        if (of.ending) said[lineKey(of)] = of.end!.day;
        else if (of.unread.length > 0 && before[lineKey(of)] !== undefined) said[lineKey(of)] = before[lineKey(of)]!;
    }
    return `<!-- pins-behind: ${JSON.stringify(said)} -->`;
}

/** The issue's text. It names no day of its own, so that it changes only when what it says does. */
export function textOf(all: readonly Standing[], before: Said = {}): string {
    const fact = (of: Fact): string => (typeof of === 'string' ? of : of.map((name) => `\`${name}\``).join(', '));
    const section = (title: string, lines: readonly string[]) => (lines.length === 0 ? [] : [`## ${title}`, '', ...lines, '']);
    const behind = all.filter((of) => isBehind(of) && !of.apart);
    const unread = all.flatMap((of) => of.unread.map((why) => `- ${of.name}: ${why}`));
    return [
        'This repository pins what its product runs on, what its CI uses and what its guides install, each to one version. Every week a workflow asks each project\'s own page for the newest one of the line we follow, '
        + 'and keeps this issue. It raises nothing: a person does. This text is written again whenever it changes: write in a comment, not here.',
        '',
        ...(behind.length > 0 ? [] : [unread.length > 0 ? 'Nothing is behind among what could be read.' : 'Nothing is behind.', '']),
        ...section('Behind', behind.flatMap((of, i) => [...(i === 0 ? [] : ['']), `### ${titleOf(of)}`, '', ...factsOf(of).map(([name, said]) => `- **${name}**: ${fact(said)}`)])),
        ...section('Lines that end within six months', all.filter((of) => of.ending).map((of) => `- ${endOf(of)}`)),
        ...section('Not read this week', unread.length === 0 ? [] : ['Neither behind nor current by this issue: open the page, or run `./tools/current` again.', '', ...unread]),
        ...section('What the two masking models run on', all.some((of) => of.apart && isBehind(of)) ? [APART, '', ...all.filter((of) => of.apart && isBehind(of)).map((of) => `- ${titleOf(of)}`)] : []),
        ...section('What to do', [NEXT, '', '`./tools/current` asks the same again from a clone, at any time.']),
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
        if (!all.some(asks)) return [...done, unread ? 'nothing is behind among what could be read: no issue is made' : 'nothing is behind, and there is no issue'];
        return [...done, `issue #${await issues.make(TITLE, textOf(all))} is made`];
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
        return { code: unread.length > 0 ? 1 : 0, stdout: `${stdout}${done.join('\n')}\n`, stderr: unread.length === 0 ? '' : `Not read: ${unread.map((of) => of.name).join(', ')}. Run this again once their pages answer; a page of another form wants tools/pins/sources.ts changed.\n` };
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
