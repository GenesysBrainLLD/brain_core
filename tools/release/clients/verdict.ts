// What the lessons said of the clients of one release on the server of another, held to what each lesson started and to what a person
// accepted (accepted.json). Pure: the records of the runs are handed in (keeper.ts).
//
// A LESSON COUNTS where it passed and a server of each service its suite starts one of was started for it, by the server's own release: in
// it, above it, in a part of it, or by its suite. One that passed without them says nothing of the two, and is said apart. A FAILURE is
// said whatever it started, and refused, but for one the changelog tells: that is accepted by the lesson's name, by every thing it says and
// by the changelog's words, so that the same lesson that fails of one thing more is refused by it. What a run cannot tell is refused too: a
// suite that could not run, a lesson that started the servers one way and not the other, one that ran one way alone, a count that is not
// Node's.

import type { Report } from '../../tests/run.ts';
import { entriesIn, holds, type Section } from '../../compare/release.ts';
import type { Difference } from './differences.ts';
import type { Told } from './reporter.ts';
import type { Seen } from './witness.ts';

/** The file of what a person accepted, as the report names it. */
export const ACCEPTED_FILE = 'tools/release/clients/accepted.json';

/** A lesson that fails as the changelog says: the line the report prints of it, words of each thing it says there, `…` for any between two, and the changelog's own. */
type AcceptedLesson = { readonly lesson: string; readonly says: readonly string[]; readonly changelog: string };
/** A suite that cannot run on the other release's modules: its line, words of what it says, and why nobody who calls the product meets it. */
type AcceptedSuite = { readonly suite: string; readonly says: string; readonly reason: string };
export type Accepted = AcceptedLesson | AcceptedSuite;

export const acceptedIn = (text: string): readonly Accepted[] => entriesIn(ACCEPTED_FILE, text, ['lesson', 'says[]', 'changelog'], ['suite', 'says', 'reason']) as unknown as readonly Accepted[];

/** One release's clients on another's server, by the older one's lessons, as their run left it. */
export type Way = {
    /** Whose clients on whose server, as the report says it. */
    readonly name: string;
    /** The tree the lessons ran in, and the one whose server they were to start. */
    readonly tree: string;
    readonly server: string;
    /** The suites, each with the services it starts a server of, by their folders (sides.ts). */
    readonly suites: ReadonlyMap<string, readonly string[]>;
    readonly told: readonly Told[];
    readonly seen: readonly Seen[];
    readonly report: Report;
};

/** Two releases, each one's clients on the other's server, and what the changelog tells of what is between them. */
export type Pair = { readonly ways: readonly [Way, Way]; readonly sections: readonly Section[] };

/** What the ways say: their lines, and what is refused, a problem in several lines. */
export type Verdict = { readonly said: readonly string[]; readonly problems: readonly string[] };

type Lesson = {
    readonly suite: string;
    readonly name: string;
    /** Its suite and its name, the same both ways. */
    readonly key: string;
    readonly kind: string;
    readonly of: Told['of'];
    readonly says: string;
    /** Each thing it says: where it compared two values, what they differ in. */
    readonly things: readonly Difference[];
    readonly at: string | undefined;
    /** The services its suite starts a server of; the modules that started one for it; and whether each service is among theirs. */
    readonly services: readonly string[];
    readonly by: readonly string[];
    readonly started: boolean;
};

const under = (path: string, folder: string): string => (path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path);
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Whether a lesson is another, or a part of it, by their names. */
const within = (part: string, whole: string): boolean => part === whole || part.startsWith(`${whole} > `);

/** The kinds of a lesson that did not pass (tools/tests/reporter.ts), those of one that did not run, and those of a test that Node counts. */
const FAILURES = new Set(['fail', 'cancelled', 'suite-failed']);
const UNRUN = new Set(['skipped', 'todo']);
const COUNTED = ['pass', 'fail', 'cancelled', 'skipped', 'todo'] as const;
/** The most lines of a message that a problem prints, the most of the things a comparison differs in, and the most of each. */
const SAID = Object.freeze({ lines: 12, things: 60, width: 400 });

/** Lines cut to the most of them and of each, and how many more there are. */
const cut = (lines: readonly string[], most: number): readonly string[] => [...lines.slice(0, most).map((line) => line.slice(0, SAID.width)), ...(lines.length > most ? [`and ${lines.length - most} more`] : [])];
const linesOf = (text: string): readonly string[] => text.split('\n').filter((line) => line.trim() !== '');

/** A thing as a line of the report writes it, and as an entry's words name it: words with `…` between them, each after the other. */
const textOf = ({ at, what }: Difference): string => (at === '' ? what : `${at}: ${what}`);
function names(words: string, thing: Difference): boolean {
    let from = 0;
    return words.split('…').every((part) => {
        const found = textOf(thing).indexOf(part, from);
        from = found + part.length;
        return found >= 0;
    });
}

/** What a failure says of these things: its message, or the first line of it over each thing that differs, told once, with the first of its places and how many more it is at. */
function sayingOf(says: string, things: readonly Difference[]): readonly string[] {
    const places = new Map<string, Difference[]>();
    for (const thing of things) if (thing.what !== says) places.set(thing.what, [...(places.get(thing.what) ?? []), thing]);
    const each = [...places.values()].map(([first, ...more]) => `${textOf(first!)}${more.length === 0 ? '' : `, and at ${more.length} more`}`);
    return each.length === 0 ? cut(linesOf(says), SAID.lines) : [...cut(linesOf(says).slice(0, 1), 1), ...cut(each, SAID.things)];
}

/** The module of the server's that opened a listener, of those on its way there: a package opens one for whoever calls it, and a module of the lessons' a double's. */
function openedBy(modules: readonly string[], server: string): string | undefined {
    const [module = ''] = modules.map((file) => under(file, server)).filter((path) => !path.startsWith('packages/'));
    return module.startsWith('services/') && !/\/testing\/|\.test\.ts$/.test(module) ? module : undefined;
}

function lessonsOf({ tree, server, suites, told, seen }: Way): readonly Lesson[] {
    const opened = seen.flatMap(({ program, opened: modules, lesson = null }) => {
        const module = modules === undefined ? undefined : openedBy(modules, server);
        return module === undefined ? [] : [{ program, module, lesson }];
    });
    return told.flatMap(({ suite, name, kind, of, says = '', things = [{ at: '', what: says }], at }) => {
        if (name === null) return [];
        const file = under(suite, tree);
        const services = suites.get(file) ?? [];
        const its = opened.filter(({ program, lesson }) => program === suite && (lesson === null || within(name, lesson) || within(lesson, name))).map(({ module }) => module);
        return [{
            suite: file, name, key: `${file}: ${name}`, kind, of, says, things, at: at === undefined ? undefined : under(at, tree),
            services, by: [...new Set(its)], started: services.every((folder) => its.some((module) => module.startsWith(`${folder}/`))),
        }];
    });
}

/** How many of each, the most first. */
function counts(names: readonly string[]): string {
    const by = new Map<string, number>();
    for (const name of names) by.set(name, (by.get(name) ?? 0) + 1);
    return [...by].sort(([a, one], [b, other]) => other - one || (a < b ? -1 : 1)).map(([name, n]) => `${name} ${n}`).join(', ');
}

type Held = { readonly sections: readonly Section[]; readonly accepted: readonly Accepted[]; readonly answered: Map<Accepted, Set<string>> };

/** The words an entry says, a suite's one or a lesson's several. */
const wordsOf = ({ says }: Accepted): readonly string[] => (typeof says === 'string' ? [says] : says);

/** What one way says, `back` the other way of the same two releases. */
function wayOf(way: Way, lessons: readonly Lesson[], back: Way, theirs: readonly Lesson[], { sections, accepted, answered }: Held): Verdict {
    const problems: string[] = [];
    const refuse = (word: string, what: string, { says = [], at, instead }: { readonly says?: readonly string[]; readonly at?: string | undefined; readonly instead: string }): void => {
        problems.push([`${word} ${way.name}: ${what}`, ...(says.length === 0 ? [] : [`    says     ${says.join('\n             ')}`]), ...(at === undefined ? [] : [`    at       ${at}`]), `    instead  ${instead}`].join('\n'));
    };
    /** The words of an entry that name one of these things: it needs them. */
    const needed = (entry: Accepted, things: readonly Difference[]): readonly string[] => {
        const found = wordsOf(entry).filter((words) => things.some((thing) => names(words, thing)));
        answered.set(entry, new Set([...(answered.get(entry) ?? []), ...found]));
        return found;
    };
    /** Entries of a lesson, or of a suite, that is refused: what they name may come after in it, where nothing is read. */
    const unread = (entries: readonly Accepted[]): void => { for (const entry of entries) answered.set(entry, new Set(wordsOf(entry))); };

    const told: string[] = [];
    /** A lesson that is not as its release left it, by each thing that says so: taken where the entries of its name take them all, else refused by those they leave. */
    const judge = (word: string, key: string, { things, says = '', at, instead }: { readonly things: readonly Difference[]; readonly says?: string; readonly at?: string | undefined; readonly instead: string }): void => {
        const its = accepted.filter((entry): entry is AcceptedLesson => 'lesson' in entry && entry.lesson === `${way.name}: ${key}`);
        const named = its.map((entry) => ({ entry, words: needed(entry, things) })).filter(({ words }) => words.length > 0);
        const left = things.filter((thing) => !named.some(({ words }) => words.some((one) => names(one, thing))));
        if (left.length > 0) {
            unread(its);
            refuse(word, key, { says: sayingOf(says, left), at, instead: named.length > 0 ? `${ACCEPTED_FILE} takes other things of this lesson, and not these: each is to be undone, or named as well` : instead });
            return;
        }
        told.push(key);
        for (const { entry: { changelog } } of named) {
            if (!sections.some((section) => holds(section, changelog))) refuse('UNTOLD  ', key, { instead: `${ACCEPTED_FILE} says that CHANGELOG.md tells it, after the older of the two, in words that are not there: ${JSON.stringify(changelog)}` });
        }
    };

    const numbered: string[] = [];
    const ownFailures = lessons.filter(({ kind, of }) => FAILURES.has(kind) && of !== 'parts');
    for (const { key, of, says, things, at } of ownFailures) {
        if (of === 'number') numbered.push(key);
        else judge('REFUSED ', key, { things, says, at, instead: `whoever has these clients and this server meets it: undo it, or, where it was changed on purpose and CHANGELOG.md tells it, name each thing it says in ${ACCEPTED_FILE}` });
    }

    const here = new Set(lessons.map(({ key }) => key));
    const absent = theirs.filter(({ key }) => !here.has(key));
    const holes: string[] = [];
    const whole = new Set<string>();
    for (const { suite, says = '' } of way.told.filter(({ name }) => name === null)) {
        const file = under(suite, way.tree);
        whole.add(file);
        const missed = absent.filter((lesson) => lesson.suite === file).length;
        // Where it ran on neither way, nothing tells how many it has.
        const its = missed === 0 ? 'whose lessons did not run the other way either' : `${plural(missed, 'lesson')} not run`;
        const named = accepted.filter((one): one is AcceptedSuite => 'suite' in one && one.suite === `${way.name}: ${file}`);
        const entry = named.find((one) => needed(one, [{ at: '', what: says }]).length > 0);
        if (entry !== undefined) {
            holes.push(`${file}, ${its}: ${entry.reason}`);
            continue;
        }
        unread(named);
        refuse('NOT RUN ', `${file}, ${its}`, { says: cut(linesOf(says), SAID.lines), instead: `its lessons say nothing of the two: give back what the suite asks of the newer release's modules, or, where nobody who calls the product meets it, name the suite in ${ACCEPTED_FILE} with the reason` });
    }
    const cutShort: string[] = [];
    const once = `a lesson is the same both ways: look at what it is of that one of the two has not, and, where CHANGELOG.md tells it, name it in ${ACCEPTED_FILE}`;
    for (const { suite, name, key } of absent) {
        if (whole.has(suite)) continue;
        if (ownFailures.some((lesson) => lesson.suite === suite && within(name, lesson.name))) cutShort.push(key);
        else judge('NOT RUN ', key, { things: [{ at: '', what: `it is there on the way of ${back.name}, and not here, where nothing above it failed` }], instead: once });
    }
    const unrun = lessons.filter(({ kind }) => UNRUN.has(kind));
    const ranThere = new Set(theirs.filter(({ kind }) => !UNRUN.has(kind)).map(({ key }) => key));
    for (const { key, kind } of unrun) if (ranThere.has(key)) judge('NOT RUN ', key, { things: [{ at: '', what: `it is ${kind} here, and runs on the way of ${back.name}` }], instead: once });

    const { report } = way;
    for (const problem of report.problems) refuse('BROKEN  ', problem, { instead: 'the run cannot be read: run it again, and look at that suite where it stays so' });
    if (report.stopped !== null) refuse('BROKEN  ', `stopped on ${report.stopped.file}`, { instead: `${plural(report.interrupted.length + report.notRun.length, 'suite')} did not end: run it again, and look at that suite where it stays so` });
    const off = COUNTED.filter((kind) => report.totals?.[kind] !== way.told.filter((one) => one.kind === kind).length);
    if (off.length > 0) refuse('BROKEN  ', `Node counts otherwise what is ${off.join(', ')}: ${JSON.stringify(report.totals)}`, { instead: 'the lessons told are not those that ran (tools/release/clients/reporter.ts)' });

    const passed = lessons.filter(({ kind }) => kind === 'pass');
    const on = passed.filter(({ started }) => started);
    const beside = passed.filter(({ started }) => !started);
    const startedThere = new Set(theirs.filter(({ started }) => started).map(({ key }) => key));
    for (const { key, services } of beside) {
        if (startedThere.has(key)) refuse('EMPTY   ', key, { instead: `it passed without a server of each of ${services.join(' and ')}, which it starts on the way of ${back.name}: it says nothing of the two, and what it started in their place is to be looked at` });
    }
    if (on.length === 0) refuse('BROKEN  ', `no lesson passed on ${[...new Set([...way.suites.values()].flat())].join(' and ')}`, { instead: 'it says nothing of the two' });

    const failed = lessons.filter(({ kind }) => FAILURES.has(kind));
    const list = (n: number, what: string, lines: readonly string[]): readonly string[] => (n === 0 ? [] : [`  ${n} ${what}`, ...lines.map((line) => `      ${line}`)]);
    return { problems, said: [
        `${way.name}: ${plural(passed.length + failed.length, 'lesson')} ran in ${plural(report.files.length, 'suite')}, ${passed.length} passed, ${failed.length} did not`,
        `  ${on.length} passed on its servers, by the module that started each: ${counts(on.flatMap(({ by }) => by))}`,
        `  ${beside.length} passed with no such server seen, and count for nothing: ${counts(beside.map(({ suite }) => suite))}`,
        ...list(told.length, `did not pass as CHANGELOG.md says (${ACCEPTED_FILE}); what comes after in each is not read`, told),
        ...list(numbered.length, 'did not pass for the release\'s number alone, which each release has its own of; what comes after in each is not read', numbered),
        ...list(holes.length, 'could not run, and count for nothing', holes),
        ...list(cutShort.length, 'did not run, the lesson above them having failed, and count for nothing', cutShort),
        ...list(unrun.length, 'were skipped or put off, and count for nothing', unrun.map(({ key, kind }) => `${key} (${kind})`)),
    ] };
}

/** The ways held to one another and to what was accepted. */
export function verdictOf(pairs: readonly Pair[], accepted: readonly Accepted[]): Verdict {
    const answered = new Map<Accepted, Set<string>>();
    const verdicts = pairs.flatMap(({ ways: [one, other], sections }) => {
        const [ones, others] = [lessonsOf(one), lessonsOf(other)];
        const held = { sections, accepted, answered };
        return [wayOf(one, ones, other, others, held), wayOf(other, others, one, ones, held)];
    });
    const unused = accepted.flatMap((entry) => {
        const idle = wordsOf(entry).filter((words) => answered.get(entry)?.has(words) !== true);
        return idle.length === 0 ? [] : [`ACCEPTED ${'lesson' in entry ? entry.lesson : entry.suite}\n    says     ${idle.join('\n             ')}\n    instead  take ${idle.length === wordsOf(entry).length ? 'it' : 'these words'} out of ${ACCEPTED_FILE}: nothing says so any more`];
    });
    return { said: verdicts.flatMap(({ said }) => said), problems: [...verdicts.flatMap(({ problems }) => problems), ...unused] };
}
