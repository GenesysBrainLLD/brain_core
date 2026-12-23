// What the lessons said of the clients of one release on the server of another, held to what each lesson started and to what a person
// accepted (accepted.json). Pure: the records of the runs are handed in (keeper.ts).
//
// A LESSON COUNTS where it passed and a server of each service was started for it, by the server's own release: in it, above it, in a part of
// it, or by its suite. One that passed without them says nothing of the two, and is said apart. A FAILURE is said whatever it started, and
// refused, but for one the changelog tells, which is accepted by the lesson's name, by what it says and by the changelog's words: the same
// lesson that fails of something else is refused. What a run cannot tell is refused too: a suite that could not run, a lesson that started
// the servers one way and not the other, one that is there one way alone, a count that is not Node's.

import type { Report } from '../../tests/run.ts';
import { entriesIn, holds, type Section } from '../../compare/release.ts';
import type { Told } from './reporter.ts';
import type { Seen } from './witness.ts';

/** The file of what a person accepted, as the report names it. */
export const ACCEPTED_FILE = 'tools/release/clients/accepted.json';

/** A lesson that fails as the changelog says: the line the report prints of it, words of what it says there, and the changelog's own. */
type AcceptedLesson = { readonly lesson: string; readonly says: string; readonly changelog: string };
/** A suite that cannot run on the other release's modules: its line, words of what it says, and why nobody who calls the product meets it. */
type AcceptedSuite = { readonly suite: string; readonly says: string; readonly reason: string };
export type Accepted = AcceptedLesson | AcceptedSuite;

export const acceptedIn = (text: string): readonly Accepted[] => entriesIn(ACCEPTED_FILE, text, ['lesson', 'says', 'changelog'], ['suite', 'says', 'reason']) as unknown as readonly Accepted[];

/** One release's clients on another's server, by the older one's lessons, as their run left it. */
export type Way = {
    /** Whose clients on whose server, as the report says it. */
    readonly name: string;
    /** The tree the lessons ran in, and the one whose server they were to start. */
    readonly tree: string;
    readonly server: string;
    /** The services of the older release's server, each by its folder: those its lessons start. */
    readonly services: readonly string[];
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
    readonly at: string | undefined;
    /** The modules that started a server for it, and whether each service is among theirs. */
    readonly by: readonly string[];
    readonly started: boolean;
};

const under = (path: string, folder: string): string => (path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path);
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Whether a lesson is another, or a part of it, by their names. */
const within = (part: string, whole: string): boolean => part === whole || part.startsWith(`${whole} > `);

/** The kinds of a lesson that did not pass (tools/tests/reporter.ts), and those of a test that Node counts. */
const FAILURES = new Set(['fail', 'cancelled', 'suite-failed']);
const COUNTED = ['pass', 'fail', 'cancelled', 'skipped', 'todo'] as const;
/** The most lines of what a failure says, and the most of each, that a problem prints. */
const SAID = Object.freeze({ lines: 8, width: 240 });

/** What a failure says, cut: its first line, then those that differ where it sets two values side by side. */
function cut(says: string): string {
    const [head = '', ...rest] = says.split('\n').filter((line) => line.trim() !== '');
    const differ = rest.filter((line) => /^[+-](?! actual - expected)/.test(line));
    return [head, ...(differ.length > 0 ? differ : rest)].slice(0, SAID.lines).map((line) => line.slice(0, SAID.width)).join('\n             ');
}

function lessonsOf({ tree, server, services, told, seen }: Way): readonly Lesson[] {
    const opened = seen.flatMap(({ program, opened: url = '', lesson = null }) => {
        const module = under(url.replace(/^file:\/\//, ''), server);
        const service = services.find((folder) => module.startsWith(`${folder}/`));
        return service === undefined || /\/testing\/|\.test\.ts$/.test(module) ? [] : [{ program, module, service, lesson }];
    });
    return told.flatMap(({ suite, name, kind, of, says = '', at }) => {
        if (name === null) return [];
        const its = opened.filter(({ program, lesson }) => program === suite && (lesson === null || within(name, lesson) || within(lesson, name)));
        const file = under(suite, tree);
        return [{ suite: file, name, key: `${file}: ${name}`, kind, of, says, at: at === undefined ? undefined : under(at, tree), by: [...new Set(its.map(({ module }) => module))], started: services.every((folder) => its.some(({ service }) => service === folder)) }];
    });
}

/** How many of each, the most first. */
function counts(names: readonly string[]): string {
    const by = new Map<string, number>();
    for (const name of names) by.set(name, (by.get(name) ?? 0) + 1);
    return [...by].sort(([a, one], [b, other]) => other - one || (a < b ? -1 : 1)).map(([name, n]) => `${name} ${n}`).join(', ');
}

type Held = { readonly sections: readonly Section[]; readonly accepted: readonly Accepted[]; readonly answered: Set<Accepted> };

/** What one way says, `back` the other way of the same two releases. */
function wayOf(way: Way, lessons: readonly Lesson[], back: Way, theirs: readonly Lesson[], { sections, accepted, answered }: Held): Verdict {
    const problems: string[] = [];
    const servers = way.services.join(' and ');
    const refuse = (word: string, what: string, { says = '', at, instead }: { readonly says?: string; readonly at?: string; readonly instead: string }): void => {
        problems.push([`${word} ${way.name}: ${what}`, ...(says === '' ? [] : [`    says     ${cut(says)}`]), ...(at === undefined ? [] : [`    at       ${at}`]), `    instead  ${instead}`].join('\n'));
    };

    const told: string[] = [];
    const numbered: string[] = [];
    const ownFailures = lessons.filter(({ kind, of }) => FAILURES.has(kind) && of !== 'parts');
    for (const { key, of, says, at } of ownFailures) {
        if (of === 'number') {
            numbered.push(key);
            continue;
        }
        const named = accepted.filter((entry): entry is AcceptedLesson => 'lesson' in entry && entry.lesson === `${way.name}: ${key}`);
        const entry = named.find((one) => says.includes(one.says));
        if (entry !== undefined) {
            answered.add(entry);
            told.push(key);
            if (!sections.some((section) => holds(section, entry.changelog))) refuse('UNTOLD  ', key, { instead: `${ACCEPTED_FILE} says that CHANGELOG.md tells it, after the older of the two, in words that are not there: ${JSON.stringify(entry.changelog)}` });
        } else {
            refuse('REFUSED ', key, { says, at, instead: named.length > 0 ? `${ACCEPTED_FILE} takes this lesson for another thing that it said: this one is to be undone, or named as well`
                : `whoever has these clients and this server meets it: undo it, or, where it was changed on purpose and CHANGELOG.md tells it, name it in ${ACCEPTED_FILE}` });
        }
    }

    const here = new Set(lessons.map(({ key }) => key));
    const absent = theirs.filter(({ key }) => !here.has(key));
    const holes: string[] = [];
    for (const { suite, says = '' } of way.told.filter(({ name }) => name === null)) {
        const file = under(suite, way.tree);
        const missed = absent.filter((lesson) => lesson.suite === file).length;
        const entry = accepted.find((one): one is AcceptedSuite => 'suite' in one && one.suite === `${way.name}: ${file}` && says.includes(one.says));
        if (entry !== undefined) {
            answered.add(entry);
            holes.push(`${file}, ${plural(missed, 'lesson')}: ${entry.reason}`);
        } else {
            refuse('NOT RUN ', `${file}, ${plural(missed, 'lesson')} not run`, { says, instead: `its lessons say nothing of the two: give back what the suite asks of the newer release's modules, or, where nobody who calls the product meets it, name the suite in ${ACCEPTED_FILE} with the reason` });
        }
    }
    const whole = new Set(way.told.filter(({ name }) => name === null).map(({ suite }) => under(suite, way.tree)));
    const cutShort: string[] = [];
    for (const { suite, name, key } of absent) {
        if (whole.has(suite)) continue;
        if (ownFailures.some((lesson) => lesson.suite === suite && within(name, lesson.name))) cutShort.push(key);
        else refuse('BROKEN  ', key, { instead: `it is there on the way of ${back.name}, and not here, where nothing above it failed: a lesson is the same both ways` });
    }

    const { report } = way;
    for (const problem of report.problems) refuse('BROKEN  ', problem, { instead: 'the run cannot be read: run it again, and look at that suite where it stays so' });
    if (report.stopped !== null) refuse('BROKEN  ', `stopped on ${report.stopped.file}`, { instead: `${plural(report.interrupted.length + report.notRun.length, 'suite')} did not end: run it again, and look at that suite where it stays so` });
    const off = COUNTED.filter((kind) => report.totals?.[kind] !== way.told.filter((one) => one.kind === kind).length);
    if (off.length > 0) refuse('BROKEN  ', `Node counts otherwise what is ${off.join(', ')}: ${JSON.stringify(report.totals)}`, { instead: 'the lessons told are not those that ran (tools/release/clients/reporter.ts)' });

    const passed = lessons.filter(({ kind }) => kind === 'pass');
    const on = passed.filter(({ started }) => started);
    const beside = passed.filter(({ started }) => !started);
    const startedThere = new Set(theirs.filter(({ started }) => started).map(({ key }) => key));
    for (const { key } of beside) {
        if (startedThere.has(key)) refuse('EMPTY   ', key, { instead: `it passed, and started no server of ${servers} of its own, as it does on the way of ${back.name}: it says nothing of the two, and what it started in their place is to be looked at` });
    }
    if (on.length === 0) refuse('BROKEN  ', `no lesson passed on ${servers}`, { instead: 'it says nothing of the two' });

    const unrun = lessons.filter(({ kind }) => kind === 'skipped' || kind === 'todo');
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
        ...list(unrun.length, 'were not run on this machine, and count for nothing', unrun.map(({ key, kind }) => `${key} (${kind})`)),
    ] };
}

/** The ways held to one another and to what was accepted. */
export function verdictOf(pairs: readonly Pair[], accepted: readonly Accepted[]): Verdict {
    const answered = new Set<Accepted>();
    const verdicts = pairs.flatMap(({ ways: [one, other], sections }) => {
        const [ones, others] = [lessonsOf(one), lessonsOf(other)];
        const held = { sections, accepted, answered };
        return [wayOf(one, ones, other, others, held), wayOf(other, others, one, ones, held)];
    });
    const unused = accepted.filter((entry) => !answered.has(entry)).map((entry) => `ACCEPTED ${'lesson' in entry ? entry.lesson : entry.suite}\n    says     ${cut(entry.says)}\n    instead  take it out of ${ACCEPTED_FILE}: nothing fails so`);
    return { said: verdicts.flatMap(({ said }) => said), problems: [...verdicts.flatMap(({ problems }) => problems), ...unused] };
}
