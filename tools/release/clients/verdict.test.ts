// What the lessons of two releases are taken to say, on ways made here of a few lessons each: what counts, what is refused and in which
// words, and what a person may accept. No release is taken out and no server started: check.test.ts runs the ways, on small repositories.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotComparable, type Section } from '../../compare/release.ts';
import type { Report } from '../../tests/run.ts';
import type { Told } from './reporter.ts';
import { acceptedIn, verdictOf, type Accepted, type Verdict, type Way } from './verdict.ts';
import type { Seen } from './witness.ts';

const SUITE = 'tools/clients/a.test.ts';
const [FORTH, BACK] = ['the clients of v1.0.0 on this tree\'s server', 'this tree\'s clients on the server of v1.0.0'];
const SECTIONS: readonly Section[] = [{ name: 'Unreleased', text: '- A job says one\n  thing more.\n' }];
const [CORE, MASKER] = ['services/core/src/server.ts', 'services/masker/src/server.ts'];
/** The suites, each with the services it starts a server of. */
const SUITES: ReadonlyMap<string, readonly string[]> = new Map([[SUITE, ['services/core', 'services/masker']], ['tools/clients/b.test.ts', ['services/core', 'services/masker']], ['tools/clients/core.test.ts', ['services/core']]]);

/** A lesson of a way: its name, passed on both servers unless it says otherwise. */
type Made = Omit<Told, 'suite' | 'kind'> & { readonly suite?: string; readonly kind?: string; readonly opened?: readonly string[] };
const lesson = (name: string | null, more: Omit<Made, 'name'> = {}): Made => ({ name, ...more });
/** Things two values differ in, each by its place and what is there. */
const things = (...each: readonly (readonly [string, string])[]) => ({ things: each.map(([at, what]) => ({ at, what })) });

function way(name: string, lessons: readonly Made[], { report = {}, seen = [], suites = SUITES }: { readonly report?: Partial<Report>; readonly seen?: readonly Seen[]; readonly suites?: Way['suites'] } = {}): Way {
    const [tree, server, newer] = ['/run/tree', '/run/server', '/run/newer'];
    const told = lessons.map(({ suite = SUITE, kind = 'pass', opened, ...rest }): Told => ({ suite: `${tree}/${suite}`, kind, ...rest }));
    const opened = lessons.flatMap(({ suite = SUITE, name: lesson, opened: modules = [CORE, MASKER] }) => modules.map((module): Seen => ({ pid: 1, program: `${tree}/${suite}`, opened: [`${server}/${module}`, `${tree}/${suite}`], lesson })));
    const count = (kind: string): number => told.filter((one) => one.kind === kind).length;
    const totals = { tests: told.length, pass: count('pass'), fail: count('fail'), cancelled: count('cancelled'), skipped: count('skipped'), todo: count('todo') };
    const files = [...new Set(told.map(({ suite }) => suite))];
    return { name, tree, server, newer, suites, told, seen: [...opened, ...seen], report: { files, problems: [], stopped: null, interrupted: [], notRun: [], totals, ...report } as unknown as Report };
}

/** The verdict on two ways, the second of the same lessons where it is not given. */
const verdict = (forth: Way, { back = way(BACK, []), accepted = [] }: { readonly back?: Way; readonly accepted?: readonly Accepted[] } = {}): Verdict => verdictOf([{ ways: [forth, back], sections: SECTIONS }], accepted);
const both = (...lessons: readonly Made[]) => ({ back: way(BACK, lessons.map(({ name, suite, opened }) => ({ name, ...(suite === undefined ? {} : { suite }), ...(opened === undefined ? {} : { opened }) }))) });
/** The problems, each by its first line, the way's name taken out. */
const refused = ({ problems }: Verdict): readonly string[] => problems.map((problem) => (problem.split('\n')[0] as string).replace(`${FORTH}: `, '').replace(/\s+/g, ' '));
const says = ({ said }: Verdict, words: string): void => assert.ok(said.some((line) => line.includes(words)), `${JSON.stringify(words)} in\n${said.join('\n')}`);

test('a lesson counts where it passed on a server of each service, the other release\'s own', () => {
    const lessons = [
        lesson('on both'), lesson('on none', { opened: [] }), lesson('on the core alone', { opened: [CORE] }),
        lesson('on a double', { opened: [CORE, 'services/masker/src/testing/double.ts'] }), lesson('on what a suite opens', { opened: [CORE, 'services/masker/src/server.test.ts'] }),
    ];
    const found = verdict(way(FORTH, lessons), both(...lessons));
    assert.deepEqual(refused(found), []);
    says(found, `${FORTH}: 5 lessons ran in 1 suite, 5 passed, 0 did not`);
    says(found, `  1 passed on its servers, by the module that started each: ${CORE} 1, ${MASKER} 1`);
    says(found, `  4 passed with no such server seen, and count for nothing: ${SUITE} 4`);
    // The services are those its own suite starts one of: one that starts the core alone is put before it.
    const alone = [lesson('on the core', { suite: 'tools/clients/core.test.ts', opened: [CORE] }), lesson('on the masker', { suite: 'tools/clients/core.test.ts', opened: [MASKER] })];
    const other = verdict(way(FORTH, alone), both(...alone));
    says(other, `  1 passed on its servers, by the module that started each: ${CORE} 1`);
    says(other, '  1 passed with no such server seen');
});

test('a server is of the module that opened it, by a package or by itself', () => {
    const by = (...modules: readonly string[]): readonly string[] => {
        // Beside a double of the lessons' own, which is nobody's.
        const seen = [modules, [MASKER], ['/run/tree/tools/clients/double.ts']].map((opened): Seen => ({ pid: 1, program: `/run/tree/${SUITE}`, opened: opened.map((file) => (file.startsWith('/') ? file : `/run/server/${file}`)), lesson: 'one' }));
        const [line = ''] = verdict(way(FORTH, [lesson('one', { opened: [] })], { seen }), both(lesson('one'))).said.filter((one) => one.includes('passed on its servers'));
        return line.replace(/^.*each: /, '').split(', ').filter(Boolean);
    };
    const listen = 'packages/listen/src/index.ts';
    assert.deepEqual(by(CORE), [`${CORE} 1`, `${MASKER} 1`]);
    assert.deepEqual(by(listen, CORE, 'services/masker/src/main.ts'), [`${CORE} 1`, `${MASKER} 1`], 'the first that is no package');
    for (const double of [[listen, 'services/core/src/testing/double.ts', CORE], [listen], ['/run/tree/tools/clients/world.ts', CORE], [`/run/tree/${CORE}`]]) assert.deepEqual(by(...double), [], double.join());
});

test('a server is a lesson\'s where it, a lesson above it, a part of it or its suite started it, and nobody else\'s', () => {
    const opened: readonly string[] = [];
    const seen = [[SUITE, 'whole'], [SUITE, 'above > a part'], ['tools/clients/b.test.ts', null]].flatMap(([suite, name]) => [CORE, MASKER].map((module): Seen => ({ pid: 2, program: `/run/tree/${suite}`, opened: [`/run/server/${module}`], lesson: name as string | null })));
    const lessons = [
        lesson('whole > a part', { opened }), lesson('whole', { opened }), lesson('above > a part', { opened }), lesson('above', { opened }), lesson('of its suite', { opened, suite: 'tools/clients/b.test.ts' }),
        lesson('whole again', { opened }), lesson('above > another part', { opened }), lesson('a part', { opened }),
    ];
    says(verdict(way(FORTH, lessons, { seen }), both(...lessons)), '  5 passed on its servers');
});

test('a lesson that fails is refused at its line of the suite, with what it said and where', () => {
    const at = (file: string): Pick<Told, 'at'> => ({ at: `/run/${file}` });
    const failed = lesson('a job read', { kind: 'fail', says: 'not the same:', ...things(['', '+ more: 1'], ['a[0]', '- state: 2'], ['a[1]', '- state: 2'], ['b', '- state: 2']), ...at(`tree/${SUITE}:12`) });
    const found = verdict(way(FORTH, [lesson('on both'), failed]), both(lesson('on both'), failed));
    assert.deepEqual(refused(found), [`REFUSED ${SUITE}:12: a job read`]);
    assert.match(found.problems.join(), /says {5}not the same:\n {13}\+ more: 1\n {13}a\[0\]: - state: 2\n {15}and at 2 places more: a\[1\]; b\n {4}instead {2}whoever has these clients and this server meets it: /);
    const words = (more: Omit<Made, 'name'>): string => verdict(way(FORTH, [lesson('on both'), lesson('a job read', { kind: 'fail', ...more })]), both(lesson('on both'), failed)).problems.join();
    // Of the places of one difference three are named, and there may be more.
    const each = ['a', 'b', 'c', 'd', 'e'].map((place) => [place, '- state: 2'] as const);
    assert.match(words({ says: 'x', ...things(...each) }), / {13}a: - state: 2\n {15}and at 4 places more: b; c; d; …\n {4}instead/);
    assert.match(words({ says: 'x', ...things(...each.slice(0, 2)) }), / {15}and at 1 place more: b\n {4}instead/);
    // Where it is no line of its suite's, it is said by its place in the tree, or in the newer release's, where a client of its own is.
    for (const [place, said] of [['tree/apps/cli/src/main.ts:1', 'apps/cli/src/main.ts:1'], ['newer/packages/sdk/src/index.ts:9', 'packages/sdk/src/index.ts:9'], ['elsewhere.ts:3', '/run/elsewhere.ts:3']] as const) {
        assert.match(words({ says: 'x', ...at(place) }), new RegExp(`^REFUSED {2}${FORTH.replaceAll('.', '\\.')}: ${SUITE}: a job read\n {4}says {5}x\n {4}at {7}${said}\n {4}instead`));
    }
    // One that compared nothing says its own lines, and a long one the first of them and how many there are; so does what a lesson calls a comparison.
    const long = Array.from({ length: 20 }, (_, i) => `line ${i}\n`).join('\n');
    assert.match(words({ says: long }), /says {5}line 0\n +line 1\n[^]* {13}line 11\n {13}and 8 more\n {4}instead/);
    assert.match(words({ says: 'its own words\nin two lines', ...things(['', 'its own words\nin two lines'], ['', '+ m: 1']) }), /says {5}its own words\n {13}in two lines\n {13}\+ m: 1\n {4}instead/);
    // Each thing two values differ in is there, however many they are, and of a line of more than a thousand signs those.
    const many = Array.from({ length: 1_002 }, (_, i) => ['', `+ m${i}: 1`] as const);
    assert.match(words({ says: 'x', ...things(...many) }), /says {5}x\n {13}\+ m0: 1\n[^]* {13}\+ m999: 1\n {13}and 2 more\n {4}instead/);
    assert.match(words({ says: 'x', ...things(['', `+ ${'m'.repeat(1_100)}`], ['', `+ ${'n'.repeat(998)}`]) }), / {13}\+ m{998}…\n {13}\+ n{998}\n {4}instead/);
    for (const kind of ['cancelled', 'suite-failed']) assert.deepEqual(refused(verdict(way(FORTH, [lesson('on both'), lesson('cut', { kind })]), both(lesson('on both'), lesson('cut')))), [`REFUSED ${SUITE}: cut`], kind);
});

test('one that failed of its parts alone is told by them, and one of the release\'s number alone is no difference', () => {
    const lessons = [lesson('on both'), lesson('above > a part', { kind: 'fail', says: 'x' }), lesson('above', { kind: 'fail', of: 'parts' }), lesson('its version', { kind: 'fail', of: 'number', says: '1.0.1-dev', at: `/run/tree/${SUITE}:7` }), lesson('a group', { kind: 'suite-failed', of: 'parts' })];
    const found = verdict(way(FORTH, lessons), both(...lessons));
    assert.deepEqual(refused(found), [`REFUSED ${SUITE}: above > a part`]);
    // Those that did not pass are each in one of the lines below, and a group is no lesson.
    says(found, `${FORTH}: 4 lessons ran in 1 suite, 1 passed, 3 did not`);
    says(found, '  1 did not pass for the release\'s number alone');
    says(found, `      ${SUITE}:7: its version`);
    says(found, '  1 did not pass for a part of theirs alone, told by itself');
    says(found, `      ${SUITE}: above`);
    says(found, '  1 did not pass and are refused, below');
    assert.equal(found.said.some((line) => line.includes('a group')), false);
});

test('two lessons of one name in a suite are two, and one that is gone is refused', () => {
    const twice = [lesson('a job read'), lesson('a job read')];
    const found = verdict(way(FORTH, twice.slice(1)), both(...twice));
    assert.deepEqual(refused(found), [`NOT RUN ${SUITE}: a job read (2)`]);
    const whole = verdict(way(FORTH, twice), both(...twice));
    assert.deepEqual(refused(whole), []);
    says(whole, '  2 passed on its servers');
    // Of one name in two suites they are each its suite's.
    const apart = [lesson('a job read'), lesson('a job read', { suite: 'tools/clients/b.test.ts' })];
    assert.deepEqual(refused(verdict(way(FORTH, apart.slice(0, 1)), both(...apart))), ['NOT RUN tools/clients/b.test.ts: a job read']);
});

test('what a person accepts is held to the lesson, to the line it fails at, to every thing it says and to the changelog\'s words', () => {
    const at = { at: `/run/tree/${SUITE}:12` };
    const failed = lesson('a job read', { kind: 'fail', says: 'not the same', ...things(['jobs[1]', '+ more: 1'], ['jobs[2]', '+ more: 2']), ...at });
    const entry = { lesson: `${FORTH}: ${SUITE}:12: a job read`, says: ['jobs[1]: + more: 1', 'jobs[2]: + more: 2'], changelog: 'A job says one thing more.' };
    const found = (accepted: readonly Accepted[], lessons: readonly Made[] = [lesson('on both'), failed]): Verdict => verdict(way(FORTH, lessons), { ...both(...lessons), accepted });
    const its = `REFUSED ${SUITE}:12: a job read`;
    assert.deepEqual(refused(found([entry])), []);
    says(found([entry]), '  1 did not pass as CHANGELOG.md says');
    says(found([entry]), `      ${SUITE}:12: a job read`);
    assert.deepEqual(refused(found([{ ...entry, changelog: 'A job says nothing more.' }])), [`UNTOLD ${SUITE}:12: a job read`]);
    assert.deepEqual(refused(found([{ ...entry, lesson: entry.lesson.replace(FORTH, BACK) }])), [its, `ACCEPTED ${BACK}: ${SUITE}:12: a job read`]);
    assert.deepEqual(refused(found([entry], [lesson('on both'), lesson('a job read')])), [`ACCEPTED ${SUITE}:12: a job read`], 'nothing fails so any more');
    // What an entry names may come after what is refused, where nothing is read: it is not called idle. The refusal says that the entry is there.
    const other = found([{ ...entry, says: ['no answer'] }]);
    assert.deepEqual(refused(other), [its]);
    assert.match(other.problems.join(), /instead {2}\S+accepted\.json holds this lesson, and none of its texts is one of these lines, or none at this line of the suite: /);
    assert.match(found([]).problems.join(), /instead {2}whoever has these clients and this server meets it: /);
    // The same two values that differ the same at another line of the suite are another comparison, which nobody accepted.
    for (const line of [`${SUITE}:9`, SUITE]) {
        const elsewhere = found([{ ...entry, lesson: entry.lesson.replace(`${SUITE}:12`, line) }]);
        assert.deepEqual(refused(elsewhere), [its], line);
        assert.match(elsewhere.problems.join(), /accepted\.json holds this lesson, /);
    }
    // A thing more in the same comparison, which no text of the entry is: refused by it alone.
    const lost = [lesson('on both'), { ...failed, things: [...failed.things!, { at: 'jobs[3]', what: '- state: 2' }] }];
    const more = found([entry], lost);
    assert.deepEqual(refused(more), [its]);
    assert.match(more.problems.join(), /says {5}not the same\n +jobs\[3\]: - state: 2\n {4}instead/);
    // Two entries take a lesson together, each by its own words of the changelog; and a text that nothing says is taken out.
    const second = { ...entry, says: ['jobs[3]: - state: 2'], changelog: 'A job says one thing' };
    assert.deepEqual(refused(found([entry, second], lost)), []);
    assert.deepEqual(refused(found([entry, { ...second, changelog: 'nowhere' }], lost)), [`UNTOLD ${SUITE}:12: a job read`]);
    const idle = found([{ ...entry, says: [...entry.says, ...second.says, 'no answer'] }], lost);
    assert.deepEqual(refused(idle), [`ACCEPTED ${SUITE}:12: a job read`]);
    assert.match(idle.problems.join(), /says {5}no answer\n {4}instead {2}take these words out of /);
    // What a lesson calls its comparison is one of the things it says: another case of it that differs in the same is not taken.
    const called = (words: string) => [lesson('on both'), lesson('a job read', { kind: 'fail', says: words, ...things(['', words], ['', '1 -> 0']), ...at })];
    const cases = [{ ...entry, says: ['a state of none: {}', '1 -> 0'] }];
    assert.deepEqual(refused(found(cases, called('a state of none: {}'))), []);
    assert.deepEqual(refused(found(cases, called('a state of its own: {}'))), [its]);
    // What compares nothing says one thing, its message, of however many lines.
    const said = [lesson('on both'), lesson('a job read', { kind: 'fail', says: 'response_invalid:\nstate', ...at })];
    for (const words of ['response_invalid:\nstate', 'response_invalid…', 'response_invalid:…state']) assert.deepEqual(refused(found([{ ...entry, says: [words] }], said)), [], words);
    assert.deepEqual(refused(found([{ ...entry, says: ['response_invalid:'] }], said)), [its]);
});

test('a text of an entry is the whole line, with … for what is left out of it', () => {
    const takes = (words: string, at: string, what: string): boolean => {
        const failed = lesson('one', { kind: 'fail', says: 'not the same', ...things([at, what]) });
        const accepted = [{ lesson: `${FORTH}: ${SUITE}: one`, says: [words], changelog: 'A job' }];
        const problems = refused(verdict(way(FORTH, [lesson('on both'), failed]), { ...both(lesson('on both'), failed), accepted }));
        assert.ok(problems.length <= 1 && (problems[0] ?? its) === its, problems.join('\n'));
        return problems.length === 0;
    };
    const its = `REFUSED ${SUITE}: one`;
    for (const words of ['jobs[2]: more: 1 -> 2', 'jobs[…]: more: 1 -> 2', '…more: 1 -> 2', 'jobs[2]: more: …', 'jobs…: more: 1 -> …', 'jobs[2]: more: 1 -> 2…']) assert.equal(takes(words, 'jobs[2]', 'more: 1 -> 2'), true, words);
    for (const words of ['more: 1 -> 2', 'jobs[2]: more: 1 -> ', 'jobs[2]: more: 1', '…1 -> 2…jobs', 'jobs[3]…: more: 1 -> 2', 'jobs.2.: more: 1 -> 2']) assert.equal(takes(words, 'jobs[2]', 'more: 1 -> 2'), false, words);
    // A number is that number, and not the beginning of another; and a value of several lines is one.
    assert.equal(takes('1 -> 2', '', '1 -> 25'), false);
    assert.equal(takes('a…z', '', 'a\nz'), true);
});

test('a suite that could not run is refused with its lessons\' number, but for one whose reason a person wrote', () => {
    const suite = 'tools/clients/b.test.ts';
    const [whole, unrun] = [['one', 'two'].map((name) => lesson(name, { suite })), lesson(null, { suite, kind: 'fail', says: 'Error: Cannot find module\nNode.js v24' })];
    const entry = { suite: `${FORTH}: ${suite}`, says: '…Cannot find module…', reason: 'it reads a module of the server\'s that moved' };
    const found = (...accepted: readonly Accepted[]): Verdict => verdict(way(FORTH, [lesson('on both'), unrun]), { ...both(lesson('on both'), ...whole), accepted });
    assert.deepEqual(refused(found()), [`NOT RUN ${suite}, 2 lessons not run`]);
    says(found(), '1 lesson ran in 2 suites, 1 passed, 0 did not');
    assert.deepEqual(refused(found(entry)), []);
    says(found(entry), `      ${suite}, 2 lessons not run: it reads a module of the server's that moved`);
    const neither = verdict(way(FORTH, [lesson('on both'), unrun]), { back: way(BACK, [lesson('on both'), unrun]) });
    assert.deepEqual(refused(neither), ['', `${BACK}: `].map((name) => `NOT RUN ${name}${suite}, whose lessons did not run the other way either`));
    for (const words of ['no answer', 'Cannot find module']) assert.deepEqual(refused(found({ ...entry, says: words })), [`NOT RUN ${suite}, 2 lessons not run`], words);
    for (const other of [{ ...entry, suite: `${FORTH}: tools/clients/c.test.ts` }, { ...entry, suite: `${BACK}: ${suite}` }]) assert.deepEqual(refused(found(other)), [`NOT RUN ${suite}, 2 lessons not run`, `ACCEPTED ${other.suite.replace(`${FORTH}: `, '')}`]);
    // An entry of one of its lessons, which nothing came to, is not called idle.
    const its = { lesson: `${FORTH}: ${suite}:3: one`, says: ['x'], changelog: 'A job' };
    assert.deepEqual(refused(found(entry, its)), []);
    assert.deepEqual(refused(found(its)), [`NOT RUN ${suite}, 2 lessons not run`]);
});

test('a suite that fails once its lessons all ran is refused as it is, whatever is accepted', () => {
    const lessons = [lesson('on both'), lesson(null, { kind: 'fail', says: 'its process ended with 3' })];
    const found = verdict(way(FORTH, lessons), { ...both(lesson('on both')), accepted: [{ suite: `${FORTH}: ${SUITE}`, says: '…ended…', reason: 'x' }] });
    assert.deepEqual(refused(found), [`REFUSED ${SUITE}, beside its lessons, which all ran`, `ACCEPTED ${SUITE}`]);
    assert.match(found.problems.join(), /says {5}its process ended with 3\n {4}instead {2}its process failed once they had, or before: /);
    // One that ended before some of them did not run them, whichever did.
    assert.deepEqual(refused(verdict(way(FORTH, lessons), both(lesson('on both'), lesson('after')))), [`NOT RUN ${SUITE}, 1 lesson not run`]);
});

test('a lesson that is there one way alone is said where one above it failed, and refused where nothing did', () => {
    const [above, part] = [lesson('above', { kind: 'fail', says: 'x' }), lesson('above > a part')];
    const entry = { lesson: `${FORTH}: ${SUITE}: above`, says: ['x'], changelog: 'A job says one thing more.' };
    // An entry of the part, which nothing came to, is not called idle; nor is one of the lesson's at a line after.
    const [ofPart, after] = [{ ...entry, lesson: `${entry.lesson} > a part` }, { ...entry, lesson: `${FORTH}: ${SUITE}:90: above` }];
    const cut = verdict(way(FORTH, [lesson('on both'), above]), { ...both(lesson('on both'), above, part), accepted: [entry, ofPart, after] });
    assert.deepEqual(refused(cut), []);
    says(cut, '  1 did not run, the lesson above them having failed');
    says(cut, `      ${SUITE}: above > a part`);
    for (const there of [lesson('above'), lesson('above', { kind: 'fail', of: 'parts' })]) assert.deepEqual(refused(verdict(way(FORTH, [lesson('on both'), there]), both(lesson('on both'), there, part))), [`NOT RUN ${SUITE}: above > a part`]);
    // One that failed beside it, in its suite or under its name in another's, is not above it.
    const beside = ['abov', 'above > a par', 'above'].map((name, i) => lesson(name, { kind: 'fail', of: 'number', ...(i === 2 ? { suite: 'tools/clients/b.test.ts' } : {}) }));
    assert.deepEqual(refused(verdict(way(FORTH, [lesson('on both'), lesson('above'), ...beside]), both(lesson('on both'), lesson('above'), ...beside, part))), [`NOT RUN ${SUITE}: above > a part`]);
    // One named after what a client has more, which the changelog tells: taken by the way it is not on, and none of those that ran.
    const lessons = { back: way(BACK, [lesson('on both'), lesson('the command more')]), accepted: [{ lesson: `${FORTH}: ${SUITE}: the command more`, says: ['it is there on the way of …, and not here, …'], changelog: 'A job says one thing more.' }] };
    const gone = verdict(way(FORTH, [lesson('on both')]), lessons);
    assert.deepEqual(refused(gone), []);
    says(gone, `${FORTH}: 1 lesson ran in 1 suite, 1 passed, 0 did not`);
    says(gone, '  1 are not there, as CHANGELOG.md says');
    says(gone, `      ${SUITE}: the command more`);
});

test('a lesson that passed on no server, where the other way starts them, is refused', () => {
    const [on, empty] = [lesson('on both'), lesson('a job read', { opened: [CORE] })];
    assert.deepEqual(refused(verdict(way(FORTH, [on, empty]), both(on, lesson('a job read')))), [`EMPTY ${SUITE}: a job read`]);
    assert.match(verdict(way(FORTH, [on, empty]), both(on, lesson('a job read'))).problems.join(), /instead {2}it passed, and no server of each of services\/core and services\/masker was seen to start for it, as on the way of this tree's clients on the server of v1\.0\.0: /);
    // Whether it passes there or not: what it starts is what is asked.
    assert.deepEqual(refused(verdict(way(FORTH, [on, empty]), { back: way(BACK, [on, lesson('a job read', { kind: 'fail', says: 'x' })]) })), [`EMPTY ${SUITE}: a job read`, `REFUSED ${BACK}: ${SUITE}: a job read`]);
});

test('a way that says nothing, and a run that cannot be read, are refused', () => {
    const on = lesson('on both');
    assert.deepEqual(refused(verdict(way(FORTH, [lesson('on none', { opened: [] })]), both(lesson('on none', { opened: [] })))), ['BROKEN no lesson passed on services/core and services/masker', `BROKEN ${BACK}: no lesson passed on services/core and services/masker`]);
    const broken = (report: Partial<Report>): readonly string[] => refused(verdict(way(FORTH, [on], { report }), both(on)));
    assert.deepEqual(broken({ problems: ['a process outlived the run'] }), ['BROKEN a process outlived the run']);
    // Stopped, it is said once, and not for each lesson that it did not come to; nor are their entries called idle.
    const report: Partial<Report> = { stopped: { file: SUITE, why: 'bound', boundS: 360 }, interrupted: [SUITE], notRun: ['tools/clients/b.test.ts'] };
    const lessons = [on, lesson('never told'), lesson('never begun', { suite: 'tools/clients/b.test.ts' })];
    const stopped = (more: readonly Made[] = []): Verdict => verdict(way(FORTH, [on], { report }), { ...both(...lessons, ...more), accepted: [{ lesson: `${FORTH}: tools/clients/b.test.ts:3: never begun`, says: ['x'], changelog: 'A job' }] });
    assert.deepEqual(refused(stopped()), [`BROKEN stopped on ${SUITE}`]);
    assert.match(stopped().problems.join(), /instead {2}2 suites did not end: run it again, /);
    assert.deepEqual(refused(stopped([lesson('of another', { suite: 'tools/clients/core.test.ts' })])), ['NOT RUN tools/clients/core.test.ts: of another', `BROKEN stopped on ${SUITE}`]);
    assert.deepEqual(broken({ totals: { tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0 } as Report['totals'] }), ['BROKEN Node counts otherwise what is pass: {"tests":2,"pass":2,"fail":0,"cancelled":0,"skipped":0,"todo":0}']);
    assert.deepEqual(broken({ totals: null }).length, 1);
});

test('a lesson skipped or put off is said by its name, and counts for nothing; one that ran the other way is refused', () => {
    const lessons = [lesson('on both'), lesson('of another system', { kind: 'skipped' }), lesson('to write', { kind: 'todo' }), lesson('a group', { kind: 'suite-skipped' }), lesson('another', { kind: 'suite-todo' })];
    const found = verdict(way(FORTH, lessons), { back: way(BACK, lessons) });
    assert.deepEqual(refused(found), []);
    says(found, '1 lesson ran in 1 suite, 1 passed, 0 did not');
    says(found, '  4 were skipped or put off, and count for nothing');
    for (const line of ['of another system (skipped)', 'to write (todo)', 'a group (suite-skipped)', 'another (suite-todo)']) says(found, `      ${SUITE}: ${line}`);
    // A group is told by the lessons it has, which are there one way alone.
    const ran = verdict(way(FORTH, lessons), both(...lessons, lesson('a group > one')));
    assert.deepEqual(refused(ran), ['a group > one', 'of another system', 'to write'].map((name) => `NOT RUN ${SUITE}: ${name}`));
    assert.match(ran.problems.join(), /says {5}it is skipped here, and runs on the way of this tree's clients on the server of v1\.0\.0\n/);
    // One that is accepted is one of those skipped, and none of those that did not pass.
    const accepted = [{ lesson: `${FORTH}: ${SUITE}: of another system`, says: ['it is skipped here, …'], changelog: 'A job' }];
    const one = verdict(way(FORTH, lessons.slice(0, 2)), { ...both(...lessons.slice(0, 2)), accepted });
    assert.deepEqual(refused(one), []);
    says(one, '1 lesson ran in 1 suite, 1 passed, 0 did not');
    assert.equal(one.said.filter((line) => line.includes('of another system')).length, 1);
});

test('accepted.json holds entries of its two forms alone', () => {
    const [one, other] = [{ lesson: 'a', says: ['b', 'd'], changelog: 'c' }, { suite: 'e', says: 'b', reason: 'c' }];
    assert.deepEqual(acceptedIn(JSON.stringify([one, other])), [one, other]);
    for (const wrong of [{}, [{ ...one, reason: 'd' }], [{ ...one, says: [' '] }], [{ ...one, says: [] }], [{ ...one, says: 'b' }], [{ ...other, says: ['b'] }], [{ lesson: 'a', says: ['b'], reason: 'c' }]]) {
        assert.throws(() => acceptedIn(JSON.stringify(wrong)), (error: unknown) => error instanceof NotComparable && /accepted\.json is a list of \{ lesson, says\[\], changelog \} or \{ suite, says, reason \}, each a text, or a list of them where \[\] is written$/.test(error.message), JSON.stringify(wrong));
    }
    // A text of no word would take whatever a lesson says.
    for (const wrong of [{ ...one, says: ['b', '…'] }, { ...one, says: ['…: …'] }, { ...other, says: '…' }]) assert.throws(() => acceptedIn(JSON.stringify([wrong])), /accepted\.json: a text of [ae] holds no word, and would take whatever is said there$/, JSON.stringify(wrong));
    assert.equal(acceptedIn(JSON.stringify([{ ...one, says: ['…1…', 'λ…'] }])).length, 1);
    // One text of a lesson, or of a suite, in two entries: the second takes nothing that the first does not, whatever else it says.
    for (const more of [one, other, { ...one, says: ['e', 'd'], changelog: 'e' }]) assert.throws(() => acceptedIn(JSON.stringify([one, other, more])), /accepted\.json: a text of [ae] is there twice, and one of the two takes nothing: "[bd]"$/, JSON.stringify(more));
    assert.equal(acceptedIn(JSON.stringify([one, other, { ...one, says: ['e'] }, { ...one, lesson: 'f' }, { ...other, suite: 'g' }])).length, 5);
});
