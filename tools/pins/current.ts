// ./tools/current: what the tree pins that is behind, asked today of each thing's own project (sources.ts), for a person to raise. It
// raises nothing: a version rises by a commit of its own, read and tried.
//
// Behind is a thing whose line has a newer release, or whose image its registry has built again under the tag we pin; a line whose
// corrections end within six months is said too. What the masker's two models run on, and their weights, stand apart: they are not raised for
// being behind (docs/architecture/releases.md). A source that could not be read is said with its address, and so is a release by a name of another
// form that may be the newest: nothing is taken for current on either.

import { join } from 'node:path';
import { invokedAsScript } from '../script.ts';
import { at, exceptionOf, findings, nameOf, pinned, pinsOf, treeOf, type At, type Finding, type ImagePlace, type Tree } from './places.ts';
import { actionReleases, asker, digestOf, huggingFaceRevision, NotRead, pypiReleases, versionOf, type Ask, type End, type Ends, type Listed, type Release, type Releases, type Unnamed } from './sources.ts';
import { THINGS } from './things.ts';

/** What one thing is at, and what its project says today. */
export interface Standing {
    readonly key: string;
    readonly name: string;
    readonly use: string;
    readonly line: string | null;
    /** The version pinned; the line, where nothing pins a version. */
    readonly ours: string;
    /** The places a raise changes. */
    readonly places: readonly At[];
    /** The releases of its line that came after ours, the newest first. */
    readonly since: readonly Release[];
    /** The newest one's image, by its digest; null where its registry holds none yet, undefined where the thing has none, or its registry was not read. */
    readonly image: string | null | undefined;
    /** The images pinned whose tag holds another digest today. */
    readonly rebuilt: readonly { readonly image: string; readonly ours: string; readonly today: string }[];
    readonly end: End | null;
    readonly ending: boolean;
    /** Whether it is one of those not raised for being behind. */
    readonly apart: boolean;
    readonly rolling: boolean;
    /** The sources that could not be read, or not whole, each with what it did. */
    readonly unread: readonly string[];
}

interface Subject {
    readonly key: string;
    readonly name: string;
    readonly use: string;
    readonly line: string | null;
    readonly ours: string | null;
    readonly places: readonly At[];
    readonly images: readonly ImagePlace[];
    readonly tag?: ((version: string) => string) | undefined;
    readonly releases?: Releases | undefined;
    readonly end?: Ends | undefined;
    readonly apart: boolean;
    readonly rolling?: boolean;
}

/** Every thing the tree pins: the rows of the table, the workflows' actions, and what the masker's runtimes run on. */
function subjects(tree: Tree): Subject[] {
    const pins = pinsOf(tree);
    const places = pins.places.filter((place) => exceptionOf(tree, place) === undefined);
    const whole = (key: string) => places.filter((place) => place.thing === key && place.whole);
    const rest = [...new Set(places.map((place) => place.thing))].filter((key) => !THINGS.some((thing) => thing.key === key)).sort();
    return [
        ...THINGS.map((thing) => {
            const images = pins.images.filter((image) => image.name === thing.image);
            return { ...thing, ours: pinned(places, thing.key), places: [...whole(thing.key), ...images], images, apart: false };
        }),
        ...rest.map((key): Subject => {
            const [, which, name] = /^(ner|judge):(.+)$/.exec(key) ?? [];
            const about = { key, name: nameOf(key), line: null, ours: pinned(places, key)!.replace(/^v(?=\d)/, ''), places: whole(key), images: [] };
            if (which === undefined) return { ...about, use: 'a step of the workflows, pinned by its major', releases: actionReleases(key), apart: false };
            const use = `what the masker's ${which === 'ner' ? 'first model, which finds names,' : 'second model, which judges them,'} ${name === 'weights' ? 'is' : 'runs on'}`;
            if (name !== 'weights') return { ...about, use, releases: pypiReleases(name!), apart: true };
            const model = /"model": *"([^"]+)"/.exec(tree.get(`services/masker/${which}-runtime/model.json`) ?? '')?.[1] ?? '';
            return { ...about, use, releases: huggingFaceRevision(model), apart: true };
        }),
    ];
}

const REVISION = /^[0-9a-f]{40}$/;
/** Which of two versions is the later: by their numbers, one after the other, what has none before any; of two revisions, which have no order, any other than ours. */
export function later(a: string, b: string): number {
    if (REVISION.test(a)) return a === b ? 0 : 1;
    const [x, y] = [a, b].map((version) => (version.match(/\d+/g) ?? []).map(Number)) as [number[], number[]];
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
        const by = (x[i] ?? 0) - (y[i] ?? 0);
        if (by !== 0) return by;
    }
    return 0;
}

/** The releases of a line after ours, the newest first, each once; and why the list does not say which is the newest, where it does not. */
function after(list: readonly Listed[], line: string | null, ours: string): { readonly since: readonly Release[]; readonly why: string | null } {
    const ofLine = list.filter((of): of is Release => 'version' in of && (line === null || `${of.version}.`.startsWith(`${line}.`)))
        .sort((a, b) => later(b.version, a.version) || (b.day ?? '').localeCompare(a.day ?? ''));
    const [newest] = ofLine;
    // One of the newest's own day is told too: a day does not say which came first, and a look at the page costs less than a release missed.
    const [unnamed, ...more] = list.filter((of): of is Unnamed => 'unread' in of && of.day >= (newest?.day ?? '')).sort((a, b) => b.day.localeCompare(a.day));
    const why = unnamed !== undefined ? `${unnamed.unread}${more.length === 0 ? '' : `, and ${more.length} more`}`
        : newest === undefined ? `its project lists no release of the line ${line ?? 'it follows'}`
            : later(newest.version, ours) < 0 ? `the newest its project lists, ${newest.version}, is older than ours, ${ours}: ours was withdrawn, or the list is not whole` : null;
    return { why, since: ofLine.filter((release, i) => later(release.version, ours) > 0 && release.version !== ofLine[i - 1]?.version) };
}

const sixMonthsBefore = (day: string): string => {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() - 6);
    return date.toISOString().slice(0, 10);
};

async function standing(subject: Subject, ask: Ask, today: string): Promise<Standing> {
    const unread: string[] = [];
    /** One reading, and nothing where its source was not read, which is said. */
    const read = async <T>(reading: () => Promise<T>): Promise<T | null> => {
        try {
            return await reading();
        } catch (error) {
            if (!(error instanceof NotRead)) throw error;
            unread.push(error.message);
            return null;
        }
    };
    const { line, releases, end, images } = subject;
    const [image] = images;
    // An image pinned by its digest alone says its version itself.
    const ours = subject.ours ?? (image !== undefined && image.tag === null ? await read(() => versionOf(ask, image.name, image.digest)) : null);
    const list = releases === undefined || ours === null ? null : await read(() => releases(ask, { line, ours, today }));
    const { since, why } = list === null ? { since: [], why: null } : after(list, line, ours!);
    if (why !== null) unread.push(why);
    const rebuilt = [];
    for (const [tag, digest] of new Map(images.map((of) => [of.tag ?? ours, of.digest]))) {
        if (tag === null) continue;
        const now = await read(async () => (await digestOf(ask, image!.name, tag)) ?? (() => { throw new NotRead(`the registry of ${image!.name} holds ${tag} no more`); })());
        if (now !== null && now !== digest) rebuilt.push({ image: `${image!.name}:${tag}`, ours: digest, today: now });
    }
    let newestImage: string | null | undefined;
    if (image !== undefined && since.length > 0) {
        const { version } = since[0]!;
        const tag = subject.tag?.(version) ?? image.tag?.replace(ours!, version) ?? version;
        // Only a registry that answers can say that it holds none: of one that was not read, nothing is known.
        const held = await read(async () => ({ digest: await digestOf(ask, image.name, tag) }));
        if (held !== null) newestImage = held.digest === null ? null : `${image.name}:${tag}@sha256:${held.digest}`;
    }
    const ends = end === undefined ? null : await read(() => end(ask, line!));
    return {
        key: subject.key, name: subject.name, use: subject.use, line, ours: ours ?? line ?? '?', places: subject.places, since,
        image: newestImage, rebuilt, end: ends, ending: ends !== null && sixMonthsBefore(ends.day) <= today, apart: subject.apart, rolling: subject.rolling ?? false, unread: [...new Set(unread)],
    };
}

/** What each thing the tree pins is at today, asked of its own project; `today` is a day, `2026-12-31`. */
export const standings = (tree: Tree, ask: Ask, today: string): Promise<Standing[]> => Promise.all(subjects(tree).map((subject) => standing(subject, ask, today)));

export const isBehind = (of: Standing): boolean => of.since.length > 0 || of.rebuilt.length > 0;
/** Whether a thing asks to be raised: behind, and one of those raised for being behind. */
export const toRaise = (of: Standing): boolean => isBehind(of) && !of.apart;

/** A version as it is read: an action's by its major's tag, a revision by its first characters, an instant by its day. */
export const shown = (key: string, version: string): string => (REVISION.test(version) ? version.slice(0, 8) : /^\d{8}T/.test(version) ? `${version.slice(0, 4)}-${version.slice(4, 6)}-${version.slice(6, 8)}` : /^[\w-]+\/[\w-]+$/.test(key) ? `v${version}` : version);

/** A thing's name with where it stands: `Node.js 24.24.0`, and what it could be at. */
export function titleOf(of: Standing): string {
    const [newest] = of.since;
    const ours = `${of.name} ${shown(of.key, of.ours)}`;
    if (newest !== undefined) return `${ours}: ${shown(of.key, newest.version)} is out${shown(of.key, newest.version) === newest.day ? '' : `, of ${newest.day}`}`;
    return of.rebuilt.length > 0 ? `${ours}: its image was built again` : ours;
}

/** The end of a thing's line, for one whose line ends soon. */
export const endOf = (of: Standing): string => `${of.name} ${of.line}, corrected until ${of.end!.said} (${of.end!.page})`;

/** What its project says of the flaws that these releases of it correct. */
export const securityOf = (of: Standing, releases: readonly Release[]): string => releases.map((release) => (releases.length === 1 && release === of.since[0] ? release.security! : `${shown(of.key, release.version)}, ${release.security!}`)).join('; ');

/** A fact in words, or the names it is made of, which are read as they are written. */
export type Fact = string | readonly string[];

/** What a person needs of a thing to raise it, each fact under its name. */
export function factsOf(of: Standing): [name: string, fact: Fact][] {
    const [newest] = of.since;
    const flawed = of.since.filter((release) => release.security !== null);
    const files = new Map<string, number[]>();
    for (const place of of.places) files.set(place.path, [...new Set([...(files.get(place.path) ?? []), place.line])]);
    return [
        ['what it is for', of.use],
        ...(flawed.length === 0 ? [] : [['security', securityOf(of, flawed)] as [string, Fact]]),
        ...(newest?.when === undefined ? [] : [['when', newest.when] as [string, Fact]]),
        ...of.rebuilt.map((one): [string, Fact] => ['built again', `its image ${one.image} is sha256:${one.today} today, and ours is sha256:${one.ours}`]),
        ...(of.image === undefined ? [] : [['its image', of.image === null ? 'its registry holds none yet: it can be pinned once it does' : [of.image]] as [string, Fact]]),
        ...(of.end === null ? [] : [['its line', `${of.line}, corrected until ${of.end.said} (${of.end.page})`] as [string, Fact]]),
        ...(newest === undefined ? [] : [['notes', newest.notes] as [string, Fact]]),
        ['to change', [...files].map(([path, lines]) => `${path}:${lines.join(',')}`)],
    ];
}

export const APART = 'What the masker\'s two models run on, and their weights, are not raised for being behind: another one changes what is masked, or has every '
    + 'project\'s identities judged again. They rise only when they have to, with the masking measured again.';

/** What a person does next, by what was found: a step for a thing to raise, one for a line that ends, one for a source not read, and one where there is none of them. */
export function nextOf(all: readonly Standing[]): string[] {
    const steps = [
        ...(all.some(toRaise) ? ['Raise each in a commit of its own, a security release before the rest, in every place named, its digests and its sha256 taken from its own project; '
            + 'tools/pins/places.test.ts is red until the places agree, and ./tools/ci says whether anything moved. docs/architecture/building-and-checking.md says what else moves with each.'] : []),
        ...(all.some((of) => of.ending) ? ['Before a line ends, move to one that its project goes on correcting: write it in tools/pins/things.ts; tools/pins/places.test.ts is then red until every place has moved with it.'] : []),
        ...(all.some((of) => of.unread.length > 0) ? ['Where a page did not answer, run ./tools/current again once it does. Where one answered in a form that is not read, open it and look, then have the form '
            + 'read where that project\'s stands: in tools/pins/sources.ts or in tools/pins/things.ts.'] : []),
    ];
    return steps.length > 0 ? steps : ['Nothing: all that is raised for being behind is the newest of its line.'];
}

/** The whole answer, as the program prints it. */
export function report(all: readonly Standing[], today: string): string {
    const lined = (of: Standing) => `  ${titleOf(of)}${of.end === null ? '' : `; its line, ${of.line}, is corrected until ${of.end.said}`}`;
    const told = (of: Standing) => [`  ${titleOf(of)}`, ...factsOf(of).map(([name, fact]) => `      ${name}: ${typeof fact === 'string' ? fact : fact.join('  ')}`)];
    const section = (title: string, lines: readonly string[]) => (lines.length === 0 ? [] : ['', title, ...lines]);
    const looked = all.filter((of) => !of.apart);
    const apart = all.filter((of) => of.apart);
    return [
        `What the tree pins, asked of each thing's own project on ${today}.`,
        ...section('Behind:', all.filter(toRaise).flatMap(told)),
        ...section('Its line ends within six months:', all.filter((of) => of.ending).map((of) => `  ${endOf(of)}`)),
        ...section('Not behind:', looked.filter((of) => !isBehind(of) && of.unread.length === 0).map(lined)),
        ...section(APART, apart.filter((of) => isBehind(of) || of.unread.length === 0).map(lined)),
        ...section('NOT READ, and what each would have said is not known:', all.flatMap((of) => of.unread.map((why) => `  ${of.name} ${shown(of.key, of.ours)}: ${why}`))),
        '', `What to do next. ${nextOf(all).join('\n')}`,
    ].join('\n');
}

/** 0 where every source was read and nothing asks for a person; 1 where something does; 3 where a source was not read, whatever the rest say. */
export const exitOf = (all: readonly Standing[]): number => (all.some((of) => of.unread.length > 0) ? 3 : all.some((of) => of.ending || toRaise(of)) ? 1 : 0);

export interface Told { readonly code: number; readonly stdout: string; readonly stderr: string }

/** One run: the answer on `tree` and its exit; 2, with nothing asked, where something is `wrong` with the tree's own places. */
export async function run(tree: Tree, ask: Ask, today: string, wrong: readonly Finding[] = findings(tree)): Promise<Told> {
    if (wrong.length > 0) {
        return { code: 2, stdout: '', stderr: `The tree's own places do not agree, so nothing was asked: put these right first (tools/pins/places.test.ts).\n${wrong.map((finding) => `  ${at(finding)}: ${finding.what}`).join('\n')}\n` };
    }
    const all = await standings(tree, ask, today);
    return { code: exitOf(all), stdout: `${report(all, today)}\n`, stderr: '' };
}

if (invokedAsScript(import.meta.filename)) {
    const { code, stdout, stderr } = await run(treeOf(join(import.meta.dirname, '../..')), asker({ token: process.env.GITHUB_TOKEN }), new Date().toISOString().slice(0, 10));
    process.stdout.write(stdout);
    process.stderr.write(stderr);
    process.exitCode = code;
}
