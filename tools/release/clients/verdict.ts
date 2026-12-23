// What the lessons said of the clients of one release on the server of another, held to what each lesson started and to what a person
// accepted (accepted.json). Pure: the records of the runs are handed in (check.ts).
//
// A LESSON COUNTS where it passed and a server of each service its suite starts one of was started for it, by the server's own release: in
// it, above it, in a part of it, or by its suite. One that passed without them says nothing of the two, and is said apart. A FAILURE is
// said whatever it started, and refused, but for one the changelog tells: that is accepted by the lesson and the line it fails at, which no
// later commit moves in a release that is out, by every thing it says there, each written as the report writes it, and by the changelog's
// words; so that the same lesson that fails of one thing more, or at another line, is refused. What a run cannot tell is refused too: a suite
// that could not run, a lesson that started the servers one way and not the other, one that ran one way alone, a count that is not Node's.

import type { Report } from '../../tests/run.ts';
import { NotComparable, entriesIn, holds, type Section } from '../../compare/release.ts';
import type { Difference } from './differences.ts';
import type { Told } from './reporter.ts';
import type { Seen } from './witness.ts';

/** The file of what a person accepted, as the report names it. */
export const ACCEPTED_FILE = 'tools/release/clients/accepted.json';

/** A lesson that fails as the changelog says: the line the report prints of it; the lines it prints of what it says there, `…` for what is left out of one; and the changelog's own words. */
type AcceptedLesson = { readonly lesson: string; readonly says: readonly string[]; readonly changelog: string };
/** A suite that cannot run on the other release's modules: its line, what it says, written the same way, and why nobody who calls the product meets it. */
type AcceptedSuite = { readonly suite: string; readonly says: string; readonly reason: string };
export type Accepted = AcceptedLesson | AcceptedSuite;

/** The texts an entry says, a suite's one or a lesson's several. */
const wordsOf = ({ says }: Accepted): readonly string[] => (typeof says === 'string' ? [says] : says);

export function acceptedIn(text: string): readonly Accepted[] {
    const entries = entriesIn(ACCEPTED_FILE, text, ['lesson', 'says[]', 'changelog'], ['suite', 'says', 'reason']) as unknown as readonly Accepted[];
    const texts = entries.flatMap((entry) => wordsOf(entry).map((words) => ({ of: 'lesson' in entry ? entry.lesson : entry.suite, words })));
    const empty = texts.find(({ words }) => !/[\p{L}\p{N}]/u.test(words));
    if (empty !== undefined) throw new NotComparable(`${ACCEPTED_FILE}: a text of ${empty.of} holds no word, and would take whatever is said there`);
    const twice = texts.find(({ of, words }, i) => texts.findIndex((one) => one.of === of && one.words === words) < i);
    if (twice !== undefined) throw new NotComparable(`${ACCEPTED_FILE}: a text of ${twice.of} is there twice, and one of the two takes nothing: ${JSON.stringify(twice.words)}`);
    return entries;
}

/** One release's clients on another's server, by the older one's lessons, as their run left it. */
export type Way = {
    /** Whose clients on whose server, as the report says it. */
    readonly name: string;
    /** The tree the lessons ran in; the one whose server they were to start; and the newer release's, where the folders of one side lead. */
    readonly tree: string;
    readonly server: string;
    readonly newer: string;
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
    /** The same with the line of the suite it failed at, where it failed at one: what the report prints of it, and an entry names. */
    readonly line: string;
    readonly kind: string;
    readonly of: Told['of'];
    readonly says: string;
    /** Each thing it says: where it compared two values, what they differ in. */
    readonly things: readonly Difference[];
    /** Where it failed, if that is no line of its suite. */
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

/** The kinds of a lesson that did not pass (tools/tests/reporter.ts), those of one that did not run, a group's among them, and those of a test that Node counts. */
const FAILURES = new Set(['fail', 'cancelled', 'suite-failed']);
const UNRUN = new Set(['skipped', 'todo']);
const PUT_OFF = new Set([...UNRUN, 'suite-skipped', 'suite-todo']);
const COUNTED = ['pass', 'fail', 'cancelled', 'skipped', 'todo'] as const;
/** The most lines of a message that a problem prints, the most of the things a comparison differs in, the most places of one, and the most of each line. */
const SAID = Object.freeze({ lines: 12, things: 1_000, places: 3, width: 1_000 });

/** Lines cut to the most of them, and how many more there are; and each to its most, `…` for the rest, as an entry writes it. */
const cut = (lines: readonly string[], most: number): readonly string[] => [...lines.slice(0, most).map((line) => (line.length > SAID.width ? `${line.slice(0, SAID.width)}…` : line)), ...(lines.length > most ? [`and ${lines.length - most} more`] : [])];
const linesOf = (text: string): readonly string[] => text.split('\n').filter((line) => line.trim() !== '');

/** A thing as a line of the report writes it; and whether an entry's words are that line, `…` in them for whatever is left out. */
const textOf = ({ at, what }: Difference): string => (at === '' ? what : `${at}: ${what}`);
const names = (words: string, thing: Difference): boolean => new RegExp(`^${words.split('…').map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^]*')}$`).test(textOf(thing));

/** What a failure says of these things: its message, and each thing that differs, told once, the other places it is at below it. */
function sayingOf(says: string, things: readonly Difference[]): readonly string[] {
    const places = new Map<string, Difference[]>();
    for (const thing of things) if (thing.what !== says) places.set(thing.what, [...(places.get(thing.what) ?? []), thing]);
    const more = [...places.values()].map(([, ...others]) => (others.length === 0 ? [] : [`  and at ${plural(others.length, 'place')} more: ${others.slice(0, SAID.places).map(({ at }) => at).join('; ')}${others.length > SAID.places ? '; …' : ''}`]));
    return [...cut(linesOf(says), SAID.lines), ...cut([...places.values()].map(([first]) => textOf(first!)), SAID.things).flatMap((line, i) => [line, ...(more[i] ?? [])])];
}

/** The module of the server's that opened a listener, of those on its way there: a package opens one for whoever calls it, and a module of the lessons' a double's. */
function openedBy(modules: readonly string[], server: string): string | undefined {
    const [module = ''] = modules.map((file) => under(file, server)).filter((path) => !path.startsWith('packages/'));
    return module.startsWith('services/') && !/\/testing\/|\.test\.ts$/.test(module) ? module : undefined;
}

function lessonsOf({ tree, server, newer, suites, told, seen }: Way): readonly Lesson[] {
    const opened = seen.flatMap(({ program, opened: modules, lesson = null }) => {
        const module = modules === undefined ? undefined : openedBy(modules, server);
        return module === undefined ? [] : [{ program, module, lesson }];
    });
    const times = new Map<string, number>();
    return told.flatMap(({ suite, name: called, kind, of, says = '', things = [{ at: '', what: says }], at }) => {
        if (called === null) return [];
        const file = under(suite, tree);
        // Two of one name are two, each its own on the other way too.
        const time = (times.get(`${file}: ${called}`) ?? 0) + 1;
        times.set(`${file}: ${called}`, time);
        const name = time === 1 ? called : `${called} (${time})`;
        const services = suites.get(file) ?? [];
        const its = opened.filter(({ program, lesson }) => program === suite && (lesson === null || within(called, lesson) || within(lesson, called))).map(({ module }) => module);
        const own = at?.startsWith(`${suite}:`) === true;
        return [{
            suite: file, name, key: `${file}: ${name}`, line: `${own ? under(at, tree) : file}: ${name}`, kind, of, says, things, at: at === undefined || own ? undefined : under(under(at, tree), newer),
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
/** Why a lesson is not as its release left it: each thing that says so, the message whole, where, and what to do. */
type Why = { readonly things: readonly Difference[]; readonly says?: string; readonly at?: string | undefined; readonly instead: string };

/** What one way says, `back` the other way of the same two releases. */
function wayOf(way: Way, lessons: readonly Lesson[], back: Way, theirs: readonly Lesson[], { sections, accepted, answered }: Held): Verdict {
    const problems: string[] = [];
    const refuse = (word: string, what: string, { says = [], at, instead }: { readonly says?: readonly string[]; readonly at?: string | undefined; readonly instead: string }): void => {
        problems.push([`${word} ${way.name}: ${what}`, ...(says.length === 0 ? [] : [`    says     ${says.join('\n             ')}`]), ...(at === undefined ? [] : [`    at       ${at}`]), `    instead  ${instead}`].join('\n'));
    };
    /** The texts of an entry that name one of these things: it needs them. */
    const needed = (entry: Accepted, things: readonly Difference[]): readonly string[] => {
        const found = wordsOf(entry).filter((words) => things.some((thing) => names(words, thing)));
        answered.set(entry, new Set([...(answered.get(entry) ?? []), ...found]));
        return found;
    };
    /** Entries of what was not read, or of what is refused: nothing says that they are needed no more. */
    const unread = (entries: readonly Accepted[]): void => { for (const entry of entries) answered.set(entry, new Set(wordsOf(entry))); };
    /** This way's entries of lessons, each with the line it names, and with the lesson that is, where it fails left out. */
    const listed = accepted.flatMap((entry) => {
        if (!('lesson' in entry) || !entry.lesson.startsWith(`${way.name}: `)) return [];
        const line = entry.lesson.slice(way.name.length + 2);
        return [{ entry, line, key: line.replace(/^([^:]+):\d+: /, '$1: ') }];
    });

    /** Whether a lesson that is not as its release left it is accepted: by the entries of its line, which take each thing it says between them; else it is refused by those they leave. */
    const taken = (word: string, { key, line }: Pick<Lesson, 'key' | 'line'>, { things, says = '', at, instead }: Why): boolean => {
        const its = listed.filter((one) => one.line === line).map(({ entry }) => entry);
        const named = its.map((entry) => ({ entry, words: needed(entry, things) })).filter(({ words }) => words.length > 0);
        const left = things.filter((thing) => !named.some(({ words }) => words.some((one) => names(one, thing))));
        if (left.length > 0) {
            unread(its);
            refuse(word, line, { says: sayingOf(says, left), at, instead: listed.some((one) => one.key === key) ? `${ACCEPTED_FILE} holds this lesson, and none of its texts is one of these lines, or none at this line of the suite: undo each, or name it as it is written here, … for what is left out of it` : instead });
            return false;
        }
        for (const { entry: { changelog } } of named) {
            if (!sections.some((section) => holds(section, changelog))) refuse('UNTOLD  ', line, { instead: `${ACCEPTED_FILE} says that CHANGELOG.md tells it, after the older of the two, in words that are not there: ${JSON.stringify(changelog)}` });
        }
        return true;
    };

    const ownFailures = lessons.filter(({ kind, of }) => FAILURES.has(kind) && of !== 'parts');
    const parts = lessons.filter(({ kind, of }) => FAILURES.has(kind) && kind !== 'suite-failed' && of === 'parts').map(({ key }) => key);
    const [told, numbered, refused]: [string[], string[], string[]] = [[], [], []];
    for (const lesson of ownFailures) {
        const { of, says, things, at, line } = lesson;
        const instead = `whoever has these clients and this server meets it: undo it, or, where it was changed on purpose and CHANGELOG.md tells it, name each thing it says in ${ACCEPTED_FILE}`;
        (of === 'number' ? numbered : taken('REFUSED ', lesson, { things, says, at, instead }) ? told : refused).push(line);
    }

    const { report } = way;
    const here = new Set(lessons.map(({ key }) => key));
    const absent = theirs.filter(({ key }) => !here.has(key));
    // Those the run ended before, or in: that is said of the run.
    const unended = new Set([...report.interrupted, ...report.notRun].map((file) => under(file, way.tree)));
    const holes: string[] = [];
    const whole = new Set(unended);
    for (const { suite, says = '' } of way.told.filter(({ name }) => name === null)) {
        const file = under(suite, way.tree);
        const missed = absent.filter((lesson) => lesson.suite === file).length;
        if (missed === 0 && lessons.some((lesson) => lesson.suite === file)) {
            refuse('REFUSED ', `${file}, beside its lessons, which all ran`, { says: cut(linesOf(says), SAID.lines), instead: 'its process failed once they had, or before: whoever has these clients and this server meets it, and nothing accepts it' });
            continue;
        }
        whole.add(file);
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
    const [cutShort, gone]: [string[], string[]] = [[], []];
    const instead = `a lesson is the same both ways: look at what it is of that one of the two has not, and, where CHANGELOG.md tells it, name it in ${ACCEPTED_FILE}`;
    for (const { suite, name, key } of absent) {
        if (whole.has(suite)) continue;
        if (ownFailures.some((lesson) => lesson.suite === suite && within(name, lesson.name))) cutShort.push(key);
        else if (taken('NOT RUN ', { key, line: key }, { things: [{ at: '', what: `it is there on the way of ${back.name}, and not here, where nothing above it failed` }], instead })) gone.push(key);
    }
    const ranThere = new Set(theirs.filter(({ kind }) => !UNRUN.has(kind)).map(({ key }) => key));
    const unrun = lessons.filter(({ kind }) => PUT_OFF.has(kind));
    for (const { key, kind } of unrun) {
        if (UNRUN.has(kind) && ranThere.has(key)) taken('NOT RUN ', { key, line: key }, { things: [{ at: '', what: `it is ${kind} here, and runs on the way of ${back.name}` }], instead });
    }
    // An entry of a lesson that this run never came to, or not to its line, is no idle one.
    unread(listed.filter(({ line, key }) => {
        const [suite = ''] = key.split(': ', 1);
        return whole.has(suite) || ownFailures.some((lesson) => within(key, lesson.key) && line !== lesson.line);
    }).map(({ entry }) => entry));

    for (const problem of report.problems) refuse('BROKEN  ', problem, { instead: 'the run cannot be read: run it again, and look at that suite where it stays so' });
    if (report.stopped !== null) refuse('BROKEN  ', `stopped on ${report.stopped.file}`, { instead: `${plural(unended.size, 'suite')} did not end: run it again, and look at that suite where it stays so` });
    const off = COUNTED.filter((kind) => report.totals?.[kind] !== way.told.filter((one) => one.kind === kind).length);
    if (off.length > 0) refuse('BROKEN  ', `Node counts otherwise what is ${off.join(', ')}: ${JSON.stringify(report.totals)}`, { instead: 'the lessons told are not those that ran (tools/release/clients/reporter.ts)' });

    const passed = lessons.filter(({ kind }) => kind === 'pass');
    const on = passed.filter(({ started }) => started);
    const beside = passed.filter(({ started }) => !started);
    const startedThere = new Set(theirs.filter(({ started }) => started).map(({ key }) => key));
    for (const { key, services } of beside) {
        if (startedThere.has(key)) refuse('EMPTY   ', key, { instead: `it passed, and no server of each of ${services.join(' and ')} was seen to start for it, as on the way of ${back.name}: it says nothing of the two, and what it started in their place, or what opened them, is to be looked at` });
    }
    if (on.length === 0) refuse('BROKEN  ', `no lesson passed on ${[...new Set([...way.suites.values()].flat())].join(' and ')}`, { instead: 'it says nothing of the two' });

    const failed = told.length + numbered.length + parts.length + refused.length;
    const list = (n: number, what: string, lines: readonly string[]): readonly string[] => (n === 0 ? [] : [`  ${n} ${what}`, ...lines.map((line) => `      ${line}`)]);
    return { problems, said: [
        `${way.name}: ${plural(passed.length + failed, 'lesson')} ran in ${plural(report.files.length, 'suite')}, ${passed.length} passed, ${failed} did not`,
        `  ${on.length} passed on its servers, by the module that started each: ${counts(on.flatMap(({ by }) => by))}`,
        `  ${beside.length} passed with no such server seen, and count for nothing: ${counts(beside.map(({ suite }) => suite))}`,
        ...list(told.length, `did not pass as CHANGELOG.md says (${ACCEPTED_FILE}); what comes after in each is not read`, told),
        ...list(numbered.length, 'did not pass for the release\'s number alone, which each release has its own of; what comes after in each is not read', numbered),
        ...list(parts.length, 'did not pass for a part of theirs alone, told by itself', parts),
        ...list(refused.length, 'did not pass and are refused, below', []),
        ...list(holes.length, 'could not run, and count for nothing', holes),
        ...list(gone.length, `are not there, as CHANGELOG.md says (${ACCEPTED_FILE}), and count for nothing`, gone),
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
