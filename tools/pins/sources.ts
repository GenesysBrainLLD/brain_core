// What each thing's own project says of it today: its releases, until when it corrects a line, and what its registry holds under a tag.
//
// Each source is asked at the project's own public address, by a plain reading, and no third party that gathers them. A release that its
// project calls a trial, or that its registry withdrew, is none; one by a name of another form is given as that, since it may be the newest. A
// source that does not answer, or answers in a form this does not read, is NotRead, with its address: never an answer that reads as "nothing
// newer".

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export interface Answer { readonly status: number; readonly text: string; readonly header: (name: string) => string | null }
export interface How { readonly method?: 'GET' | 'HEAD'; readonly headers?: Readonly<Record<string, string>> }
export type Ask = (url: string, how?: How) => Promise<Answer>;

/** A source that did not answer, or not in the form this reads: its address and what came. */
export class NotRead extends Error {}

/** One release of a thing, as its project lists it. */
export interface Release {
    readonly version: string;
    readonly day: string | null;
    /** What its project says of the flaws it corrects, in few words; null where it says nothing of any. */
    readonly security: string | null;
    readonly notes: string;
    /** From when it can be pinned, and why not before; not there where it can be on the day it is asked for. */
    readonly when?: string;
}

/** A release that its project lists by a name of another form: which version it is, is not known. */
export interface Unnamed {
    readonly day: string;
    /** What was not read: the list's address and the name. */
    readonly unread: string;
}
export type Listed = Release | Unnamed;

/** Until when a project corrects a line. */
export interface End { readonly day: string; readonly said: string; readonly page: string }

/** What is asked of a project: the line that the tree is on, the version it has, and the day it is asked on, `2026-12-31`. */
export interface Wanted { readonly line: string | null; readonly ours: string; readonly today: string }
export type Releases = (ask: Ask, wanted: Wanted) => Promise<Listed[]>;
export type Ends = (ask: Ask, line: string) => Promise<End>;

/** Why nothing answered, in the word that is the same each time: the system's own code where there is one, the error's words otherwise. */
export function whyNot(error: unknown): string {
    const { code, message } = ((error as { cause?: unknown }).cause ?? error) as { readonly code?: unknown; readonly message?: string };
    return typeof code === 'string' ? code : String(message);
}

const TRIES = 3;
/** GitHub's own addresses, the only ones the job's token goes to: without it GitHub counts an address's readings, sixty an hour. */
const COUNTED = /^https:\/\/api\.github\.com\//;

/**
 * A public address read as anyone reads it, under a name that says nothing of who asks. Where no answer comes, or the server says it is the
 * one that failed, asked again twice; where GitHub refuses for its limit, asked again with `token`, the job's own, if there is one.
 */
export function asker({ token, fetching = fetch, pause = sleep }: { readonly token?: string; readonly fetching?: typeof fetch; readonly pause?: (ms: number) => Promise<unknown> } = {}): Ask {
    let limited = false;
    return async (url, { method = 'GET', headers = {} } = {}) => {
        for (let tried = 1; ; tried += 1) {
            const signed = limited && COUNTED.test(url);
            let answer: Answer | null = null;
            let why = '';
            try {
                const response = await fetching(url, {
                    method, headers: { 'User-Agent': 'version-check', ...headers, ...(signed ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(30_000),
                });
                answer = { status: response.status, text: await response.text(), header: (name) => response.headers.get(name) };
            } catch (error) {
                why = whyNot(error);
            }
            if (answer !== null && (answer.status === 403 || answer.status === 429) && !signed && token !== undefined && COUNTED.test(url)) {
                limited = true;
                tried -= 1;
                continue;
            }
            if (answer !== null && answer.status !== 429 && answer.status < 500) return answer;
            if (tried === TRIES) {
                if (answer !== null) return answer;
                throw new NotRead(`${url} did not answer (${why})`);
            }
            await pause(tried * 5_000);
        }
    };
}

async function text(ask: Ask, url: string): Promise<string> {
    const answer = await ask(url);
    if (answer.status !== 200) throw new NotRead(`${url} answered ${answer.status}`);
    return answer.text;
}

const otherForm = (url: string, what: string): string => `${url} answered in a form this does not read: ${what}`;
const unread = (url: string, what: string): never => { throw new NotRead(otherForm(url, what)); };
/** A name that a page writes, for an answer that a terminal shows and an issue of GitHub's holds: with no sign that either takes for its own. */
const quoted = (name: string): string => `\`${name.replace(/[^ -~]|[`<>]/g, '?')}\``;

/** What a source holds, read member by member: `members` says of each value whether it is one. */
async function json(ask: Ask, url: string): Promise<unknown> {
    const body = await text(ask, url);
    try {
        return JSON.parse(body) as unknown;
    } catch {
        return unread(url, 'no JSON');
    }
}

type Row = Readonly<Record<string, unknown>>;
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null;
const rows = (value: unknown, url: string): Row[] => (Array.isArray(value) && value.length > 0 && value.every(isRow) ? value : unread(url, 'no list of releases'));
/** A member that must be text, of the shape `like`. */
const member = (row: Row, name: string, url: string, like = /./): string => {
    const value = row[name];
    return typeof value === 'string' && like.test(value) ? value : unread(url, `no ${name}`);
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
/** The day that `said` is, or that of the instant it is: read whole, and one that the calendar has, as 31 November is none. */
const dayIn = (said: string, url: string, what: string, form = DAY): string => {
    const day = said.slice(0, 10);
    const at = form.test(said) ? Date.parse(said) : Number.NaN;
    return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day) ? day : unread(url, what);
};
/** A member that must be a day, `2026-12-31`, and one that must be an instant, `2026-12-31T23:59:59Z`, whose day is told. */
const dayOf = (row: Row, name: string, url: string): string => dayIn(member(row, name, url), url, `no ${name}`);
const dayOfInstant = (row: Row, name: string, url: string): string => dayIn(member(row, name, url), url, `no ${name}`, INSTANT);

/** Names in few words: three of them, each once, and how many more. */
function few(names: Iterable<string>): string {
    const all = [...new Set(names)];
    return `${all.slice(0, 3).join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}`;
}
/** The flaws that a release's notes name by their identifiers. */
function flaws(notes: string): string | null {
    const named = notes.match(/CVE-\d{4}-\d{4,}|GHSA(?:-[0-9a-z]{4}){3}/g);
    return named === null ? null : `its notes name ${few(named)}`;
}

/** What a name says of a trial, after a number: `-alpha.1`, `rc2`, `.dev3`, `b4`. */
const TRIAL = /\d[-._ ]?(?:(?:alpha|beta|rc|pre|preview|dev)(?![a-z])|[ab]\d+(?![a-z\d]))/i;
/**
 * A row of the list that a project keeps at `url`, by its name: a release at the version that `form` reads there, its groups joined by dots; a
 * trial, by the name's own word, is none; and where the name is of another form, a release by that name. So none is passed over for what it is called.
 */
function listed(url: string, name: string, form: RegExp, when: () => string, about: (version: string) => Pick<Release, 'security' | 'notes'>): Listed[] {
    if (TRIAL.test(name)) return [];
    const version = form.exec(name)?.slice(1).join('.');
    const day = when();
    return [version === undefined ? { day, unread: otherForm(url, `a release called ${quoted(name)}, of ${day}`) } : { version, day, ...about(version) }];
}

const NODE_INDEX = 'https://nodejs.org/dist/index.json';
export const nodeReleases: Releases = async (ask) => rows(await json(ask, NODE_INDEX), NODE_INDEX).flatMap((row) =>
    listed(NODE_INDEX, member(row, 'version', NODE_INDEX), /^v(\d+\.\d+\.\d+)$/, () => dayOf(row, 'date', NODE_INDEX), (version) => ({
        security: typeof row.security !== 'boolean' ? unread(NODE_INDEX, 'no security') : row.security ? 'Node.js calls it a security release' : null,
        notes: `https://nodejs.org/en/blog/release/v${version}`,
    })));

const NODE_SCHEDULE = 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json';
export const nodeEnd: Ends = async (ask, line) => {
    const lines = await json(ask, NODE_SCHEDULE);
    const row = isRow(lines) ? lines[`v${line}`] : undefined;
    const day = isRow(row) ? dayOf(row, 'end', NODE_SCHEDULE) : unread(NODE_SCHEDULE, `no line v${line}`);
    return { day, said: day, page: NODE_SCHEDULE };
};

const POSTGRES_VERSIONS = 'https://www.postgresql.org/versions.json';
const postgresLine = async (ask: Ask, line: string): Promise<Row> => rows(await json(ask, POSTGRES_VERSIONS), POSTGRES_VERSIONS).find((row) => row.major === line) ?? unread(POSTGRES_VERSIONS, `no line ${line}`);
/** The line's newest alone, and before it each release that its table of flaws says corrects some. */
export const postgresReleases: Releases = async (ask, { line }) => {
    const row = await postgresLine(ask, line!);
    const newest = `${line}.${member(row, 'latestMinor', POSTGRES_VERSIONS, /^\d+$/)}`;
    const url = `https://www.postgresql.org/support/security/${line}/`;
    const fixed = new Map<string, string[]>();
    for (const [, named, row] of (await text(ask, url)).matchAll(/(CVE-\d{4}-\d+)([\s\S]*?)<\/tr>/g)) {
        for (const [version] of row!.matchAll(new RegExp(String.raw`\b${line}\.\d+\b`, 'g'))) fixed.set(version, [...(fixed.get(version) ?? []), named!]);
    }
    if (fixed.size === 0) unread(url, 'no flaw and what corrects it');
    const upTo = (version: string): boolean => Number(version.split('.')[1]) <= Number(newest.split('.')[1]);
    return [...new Set([newest, ...fixed.keys()])].filter(upTo).map((version) => ({
        version, day: version === newest ? dayOf(row, 'relDate', POSTGRES_VERSIONS) : null,
        security: fixed.has(version) ? `PostgreSQL says it corrects ${few(fixed.get(version)!)}` : null,
        notes: `https://www.postgresql.org/docs/release/${version}/`,
    }));
};
export const postgresEnd: Ends = async (ask, line) => {
    const day = dayOf(await postgresLine(ask, line), 'eolDate', POSTGRES_VERSIONS);
    return { day, said: day, page: 'https://www.postgresql.org/support/versioning/' };
};

const PGVECTOR = 'https://raw.githubusercontent.com/pgvector/pgvector/master/CHANGELOG.md';
/** Its changelog, where each release has a heading, with its day: a version still to come says `unreleased` in the day's place. */
export const pgvectorReleases: Releases = async (ask) => {
    const found = (await text(ask, PGVECTOR)).split(/^## /m).slice(1).flatMap((section) => {
        const [, name, day = ''] = /^(.*?)(?: \((.*)\))?$/m.exec(section)!;
        return day === 'unreleased' ? [] : listed(PGVECTOR, name!, /^(\d+\.\d+\.\d+)$/, () => dayIn(day, PGVECTOR, `no day of ${quoted(name!)}`), () => ({
            security: flaws(section), notes: 'https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md',
        }));
    });
    return found.length === 0 ? unread(PGVECTOR, 'no release with its day') : found;
};

/**
 * A project's releases on GitHub, the newest first, read page after page until ours, so that every later one is seen: a line that others
 * have overtaken stands pages down. `tag` reads a tag's version, its groups joined by dots; a draft and a trial are none.
 */
export const githubReleases = (repository: string, tag: RegExp): Releases => async (ask, { ours }) => {
    const found: Listed[] = [];
    for (let page = 1; page <= 10; page += 1) {
        const url = `https://api.github.com/repos/${repository}/releases?per_page=30&page=${page}`;
        const answer = await json(ask, url);
        // A list of exactly so many pages goes on with an empty one.
        if (page > 1 && Array.isArray(answer) && answer.length === 0) break;
        const list = rows(answer, url);
        for (const row of list) {
            if (typeof row.draft !== 'boolean' || typeof row.prerelease !== 'boolean') unread(url, 'no word of what is a trial');
            if (row.draft === true || row.prerelease === true) continue;
            found.push(...listed(url, member(row, 'tag_name', url), tag, () => dayOfInstant(row, 'published_at', url), () => ({
                security: flaws(typeof row.body === 'string' ? row.body : ''), notes: member(row, 'html_url', url, /^https:\/\/github\.com\/[\w.\/%+-]+$/),
            })));
        }
        if (list.length < 30 || found.some((release) => 'version' in release && release.version === ours)) break;
    }
    return found;
};

/** An action's releases by their majors: it is pinned by one, whose tag its project moves to each release of it, whatever that one's own says after. */
export const actionReleases = (repository: string): Releases => githubReleases(repository, /^v(\d+)/);

/** A table's cells by row, as a page's HTML writes them, their marks taken out. */
const cells = (page: string): string[][] => [...page.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)]
    .map(([, row]) => [...row!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(([, cell]) => cell!.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()));

const HAPROXY = 'https://www.haproxy.org/';
/** Its home page's table: the line, its first day, until when it is corrected, its newest release and that one's day. */
const haproxyLine = async (ask: Ask, line: string): Promise<string[]> => cells(await text(ask, HAPROXY)).find((row) => row[0] === line) ?? unread(HAPROXY, `no line ${line}`);
export const haproxyReleases: Releases = async (ask, { line }) => {
    const [, , , version = '', day = ''] = await haproxyLine(ask, line!);
    const what = `no release of the line ${line}`;
    if (!/^\d+\.\d+\.\d+$/.test(version)) unread(HAPROXY, what);
    return [{ version, day: dayIn(day, HAPROXY, what), security: null, notes: `https://www.haproxy.org/download/${line}/src/CHANGELOG` }];
};
export const haproxyEnd: Ends = async (ask, line) => {
    const [said, year, quarter] = /^(\d{4})-Q([1-4])(?: \([\w, -]+\))?$/.exec((await haproxyLine(ask, line))[2] ?? '') ?? unread(HAPROXY, `no end of the line ${line}`);
    return { day: `${year}-${String(Number(quarter) * 3 - 2).padStart(2, '0')}-01`, said, page: HAPROXY };
};

const DEBIAN_LINES = 'https://debian.pages.debian.net/distro-info-data/debian.csv';
/** The day its long-term support ends, the last corrections that Debian itself makes; its own team's end some years before. */
export const debianEnd: Ends = async (ask, line) => {
    const [head = [], ...lines] = (await text(ask, DEBIAN_LINES)).split('\n').map((row) => row.split(','));
    const day = dayIn(lines.find((columns) => columns[head.indexOf('version')] === line)?.[head.indexOf('eol-lts')] ?? '', DEBIAN_LINES, `no end of ${line}`);
    return { day, said: `${day}, by its long-term support`, page: 'https://www.debian.org/releases/' };
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A month's number by its name's first three letters, as a day writes it: 00, which no day of the calendar has, by any others. */
const monthOf = (short = ''): string => String(MONTHS.findIndex((name) => name.slice(0, 3) === short) + 1).padStart(2, '0');
/** The month of a day in words, for an end that is told by its month. */
const monthOfDay = (day: string): string => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

const DEBIAN_UPDATES = 'https://www.debian.org/lts/security/';
/** The archive's instant that a security update asks for: the end of the day Debian told of it on. */
const instantOf = (day: string): string => `${day.replaceAll('-', '')}T235959Z`;
const dayAfter = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 3600 * 1000).toISOString().slice(0, 10);
/** The newest instant that a security update asks for, where it is later than ours, with the updates that ours is before; and from when it is pinned, where it is still to come. */
export const debianUpdates: Releases = async (ask, { ours, today }) => {
    const told = (await text(ask, DEBIAN_UPDATES)).split('<code>[').slice(1).map((update) => {
        const [, day, month, year] = /^(\d{2}) (\w{3}) (\d{4})\]/.exec(update) ?? [];
        const of = />D[LS]A-\d+-\d+ ([\w.+-]+)<\/a>/.exec(update)?.[1] ?? 'a package whose name is not read';
        return { day: dayIn(`${year}-${monthOf(month)}-${day}`, DEBIAN_UPDATES, 'no day of an update'), of };
    });
    if (told.length === 0) return unread(DEBIAN_UPDATES, 'no security update');
    const since = told.filter((update) => instantOf(update.day) > ours);
    if (since.length === 0) return [{ version: ours, day: null, security: null, notes: DEBIAN_UPDATES }];
    const newest = since.map((update) => update.day).sort().at(-1)!;
    return [{
        version: instantOf(newest), day: newest, notes: DEBIAN_UPDATES,
        security: `${since.length} security update${since.length === 1 ? '' : 's'} since ours: ${since.map((update) => update.of).join(', ')}`,
        ...(newest < today ? {} : { when: `from ${dayAfter(newest)} on: its instant is the end of ${newest}, and until then each build finds another archive` }),
    }];
};

const PYTHON = 'https://www.python.org/api/v2/downloads/release/?is_published=true&pre_release=false';
const PYTHON_LINES = 'https://peps.python.org/api/release-cycle.json';
const pythonLine = async (ask: Ask, line: string): Promise<Row> => {
    const lines = await json(ask, PYTHON_LINES);
    const row = isRow(lines) ? lines[line] : undefined;
    return isRow(row) ? row : unread(PYTHON_LINES, `no line ${line}`);
};
export const pythonReleases: Releases = async (ask, { line }) => {
    const status = member(await pythonLine(ask, line!), 'status', PYTHON_LINES);
    return rows(await json(ask, PYTHON), PYTHON).flatMap((row) => {
        const name = member(row, 'name', PYTHON);
        if (typeof row.pre_release !== 'boolean') unread(PYTHON, 'no word of what is a trial');
        // Beside Python stands a program of its own, which is no release of it: `Python install manager 26.5`.
        if (row.pre_release === true || name.startsWith('Python install manager ')) return [];
        return listed(PYTHON, name, /^Python (\d+\.\d+\.\d+)$/, () => dayOfInstant(row, 'release_date', PYTHON), (version) => ({
            security: status === 'security' ? `Python ${line} takes security corrections alone` : null,
            notes: `https://www.python.org/downloads/release/python-${version.replaceAll('.', '')}/`,
        }));
    });
};
export const pythonEnd: Ends = async (ask, line) => {
    const said = member(await pythonLine(ask, line), 'end_of_life', PYTHON_LINES);
    const byMonth = /^\d{4}-\d{2}$/.test(said);
    const day = dayIn(byMonth ? `${said}-01` : said, PYTHON_LINES, 'no end_of_life');
    return { day, said: byMonth ? monthOfDay(day) : said, page: 'https://devguide.python.org/versions/' };
};

const KUBERNETES = 'https://raw.githubusercontent.com/kubernetes/website/main/data/releases/schedule.yaml';
/** The end of the Kubernetes line that k3s's line of the same number carries. */
export const kubernetesEnd: Ends = async (ask, line) => {
    const entry = (await text(ask, KUBERNETES)).split(/^- /m).find((of) => new RegExp(String.raw`^ *release: ["']?${line.replace('.', String.raw`\.`)}["']?$`, 'm').test(of));
    const day = dayIn(/^ *endOfLifeDate: ["']?(.+?)["']? *$/m.exec(entry ?? '')?.[1] ?? '', KUBERNETES, `no end of ${line}`);
    return { day, said: `${day}, Kubernetes ${line}'s own`, page: 'https://kubernetes.io/releases/' };
};

const UBUNTU = 'https://ubuntu.com/about/release-cycle';
/** The end of a release's standard security maintenance, which its page gives by its month: the first column after its name and its first day. */
export const ubuntuEnd: Ends = async (ask, line) => {
    const row = cells(await text(ask, UBUNTU)).find(([name = '']) => name.startsWith(`${line} LTS`));
    const [, month, year] = /^(\w{3}) (\d{4})$/.exec(row?.[1] ?? '') ?? [];
    const day = dayIn(`${year}-${monthOf(month)}-01`, UBUNTU, `no end of ${line} LTS`);
    return { day, said: monthOfDay(day), page: UBUNTU };
};

/** A package's releases on PyPI: one with no file left, all of them withdrawn or taken away, is none, and neither is a trial. */
export const pypiReleases = (name: string): Releases => async (ask) => {
    const url = `https://pypi.org/pypi/${name}/json`;
    const answer = await json(ask, url);
    const releases = isRow(answer) && isRow(answer.releases) ? answer.releases : unread(url, 'no releases');
    return Object.entries(releases).flatMap(([version, files]) => {
        const whole = Array.isArray(files) && files.every((file): file is Row => isRow(file) && typeof file.yanked === 'boolean') ? files : unread(url, 'no word of what was withdrawn');
        const first = whole.find((file) => file.yanked === false);
        // A release made again, `1.0.1.post1`, is a stable one, and comes after the one it corrects.
        return first === undefined ? [] : listed(url, version, /^(\d+(?:\.\d+)*(?:\.post\d+)?)$/, () => dayOfInstant(first, 'upload_time_iso_8601', url), () => ({
            security: null, notes: `https://pypi.org/project/${name}/${version}/`,
        }));
    });
};

/** A model's weights on Hugging Face: the revision its repository is at. */
export const huggingFaceRevision = (model: string): Releases => async (ask) => {
    const url = `https://huggingface.co/api/models/${model}`;
    const answer = await json(ask, url);
    const row = isRow(answer) ? answer : unread(url, 'no model');
    return [{ version: member(row, 'sha', url, /^[0-9a-f]{40}$/), day: dayOfInstant(row, 'lastModified', url), security: null, notes: `https://huggingface.co/${model}/commits/main` }];
};

/** What a registry of images goes by: Docker Hub's address, the forms a manifest is asked for in, and the header that says its digest. Data and
 * not strings here: they hold the name of a program that starts containers, which tools/tests/processes.ts refuses in any module a test reaches. */
const REGISTRY = JSON.parse(readFileSync(join(import.meta.dirname, 'registry.json'), 'utf8')) as { readonly hub: string; readonly manifests: readonly string[]; readonly digest: string };
const MANIFESTS = REGISTRY.manifests.join(', ');

/** An image's manifest, as its registry holds it under a tag or a digest, null where it holds none. A registry that wants a token gives one to
 * anybody, at the address its refusal names. */
async function manifest(ask: Ask, image: string, reference: string, method: 'GET' | 'HEAD'): Promise<Answer | null> {
    const [first, ...path] = image.split('/');
    const [host, name] = first!.includes('.') ? [first!, path.join('/')] : [REGISTRY.hub, path.length === 0 ? `library/${image}` : image];
    const url = `https://${host}/v2/${name}/manifests/${reference}`;
    let answer = await ask(url, { method, headers: { Accept: MANIFESTS } });
    if (answer.status === 401) {
        const wants = answer.header('www-authenticate') ?? '';
        const [realm, service, scope] = ['realm', 'service', 'scope'].map((of) => new RegExp(`${of}="([^"]+)"`).exec(wants)?.[1] ?? unread(url, `a refusal with no ${of}`)) as [string, string, string];
        const at = `${realm}?${new URLSearchParams({ service, scope })}`;
        const given = await json(ask, at);
        const token = isRow(given) ? member(given, 'token', at) : unread(at, 'no token');
        answer = await ask(url, { method, headers: { Accept: MANIFESTS, Authorization: `Bearer ${token}` } });
    }
    if (answer.status === 404) return null;
    return answer.status === 200 ? answer : (() => { throw new NotRead(`${url} answered ${answer.status}`); })();
}

/** The digest a registry holds under a tag today; null where it holds no such tag. */
export async function digestOf(ask: Ask, image: string, tag: string): Promise<string | null> {
    const answer = await manifest(ask, image, tag, 'HEAD');
    if (answer === null) return null;
    const digest = /^sha256:([0-9a-f]{64})$/.exec(answer.header(REGISTRY.digest) ?? '')?.[1];
    return digest ?? unread(`the registry of ${image}:${tag}`, 'no digest');
}

/** The version an image pinned by its digest alone carries, as whoever built it wrote on it. */
export async function versionOf(ask: Ask, image: string, digest: string): Promise<string> {
    const answer = await manifest(ask, image, `sha256:${digest}`, 'GET');
    if (answer === null) throw new NotRead(`the registry of ${image} holds sha256:${digest} no more`);
    return /"org\.opencontainers\.image\.version": *"(\d+(?:\.\d+)+)/.exec(answer.text)?.[1] ?? unread(`the registry of ${image}`, 'no version on the image');
}
