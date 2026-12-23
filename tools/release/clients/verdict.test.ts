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
    const [tree, server] = ['/run/tree', '/run/server'];
    const told = lessons.map(({ suite = SUITE, kind = 'pass', opened, ...rest }): Told => ({ suite: `${tree}/${suite}`, kind, ...rest }));
    const opened = lessons.flatMap(({ suite = SUITE, name: lesson, opened: modules = [CORE, MASKER] }) => modules.map((module): Seen => ({ pid: 1, program: `${tree}/${suite}`, opened: [`${server}/${module}`, `${tree}/${suite}`], lesson })));
    const count = (kind: string): number => told.filter((one) => one.kind === kind).length;
    const totals = { tests: told.length, pass: count('pass'), fail: count('fail'), cancelled: count('cancelled'), skipped: count('skipped'), todo: count('todo') };
    const files = [...new Set(told.map(({ suite }) => suite))];
    return { name, tree, server, suites, told, seen: [...opened, ...seen], report: { files, problems: [], stopped: null, interrupted: [], notRun: [], totals, ...report } as unknown as Report };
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

test('a lesson that fails is refused, with what it said and where', () => {
    const failed = lesson('a job read', { kind: 'fail', says: 'not the same:\n\n  {\n+   more: 1\n  }', ...things(['', '+ more: 1'], ['a[0]', '- state: 2'], ['a[1]', '- state: 2'], ['b', '- state: 2']), at: `/run/tree/${SUITE}:12` });
    const found = verdict(way(FORTH, [lesson('on both'), failed]), both(lesson('on both'), failed));
    assert.deepEqual(refused(found), [`REFUSED ${SUITE}: a job read`]);
    assert.match(found.problems.join(), new RegExp(`says {5}not the same:\\n +\\+ more: 1\\n +a\\[0\\]: - state: 2, and at 2 more\\n {4}at {7}${SUITE}:12\\n {4}instead {2}whoever has these clients and this server meets it: `));
    // One that compared nothing says its own lines, and a long one the first of them and how many there are.
    const long = verdict(way(FORTH, [lesson('on both'), lesson('a job read', { kind: 'fail', says: Array.from({ length: 20 }, (_, i) => `line ${i}\n`).join('\n') })]), both(lesson('on both'), failed));
    assert.match(long.problems.join(), /says {5}line 0\n +line 1\n[\s\S]* {13}line 11\n {13}and 8 more\n {4}instead/);
    const many = lesson('a job read', { kind: 'fail', says: 'its own words', ...things(['', 'its own words'], ...Array.from({ length: 70 }, (_, i) => ['', `+ m${i}: 1`] as const)) });
    assert.match(verdict(way(FORTH, [lesson('on both'), many]), both(lesson('on both'), many)).problems.join(), /says {5}its own words\n {13}\+ m0: 1\n[\s\S]* {13}\+ m59: 1\n {13}and 10 more\n {4}instead/);
    for (const kind of ['cancelled', 'suite-failed']) assert.deepEqual(refused(verdict(way(FORTH, [lesson('on both'), lesson('cut', { kind })]), both(lesson('on both'), lesson('cut')))), [`REFUSED ${SUITE}: cut`], kind);
});

test('one that failed of its parts alone is told by them, and one of the release\'s number alone is no difference', () => {
    const lessons = [lesson('on both'), lesson('above > a part', { kind: 'fail', says: 'x' }), lesson('above', { kind: 'fail', of: 'parts' }), lesson('its version', { kind: 'fail', of: 'number', says: '1.0.1-dev' })];
    const found = verdict(way(FORTH, lessons), both(...lessons));
    assert.deepEqual(refused(found), [`REFUSED ${SUITE}: above > a part`]);
    says(found, '1 passed, 3 did not');
    says(found, '  1 did not pass for the release\'s number alone');
    says(found, `      ${SUITE}: its version`);
});

test('what a person accepts is held to the lesson, to every thing it says and to the changelog\'s words', () => {
    const failed = lesson('a job read', { kind: 'fail', says: 'not the same', ...things(['jobs[1]', '+ more: 1'], ['jobs[2]', '+ more: 2']) });
    const entry = { lesson: `${FORTH}: ${SUITE}: a job read`, says: ['+ more: '], changelog: 'A job says one thing more.' };
    const found = (accepted: readonly Accepted[], lessons: readonly Made[] = [lesson('on both'), failed]): Verdict => verdict(way(FORTH, lessons), { ...both(...lessons), accepted });
    assert.deepEqual(refused(found([entry])), []);
    says(found([entry]), '  1 did not pass as CHANGELOG.md says');
    // What an entry names may come after what is refused, where nothing is read: it is not called idle.
    assert.deepEqual(refused(found([{ ...entry, says: ['no answer'] }])), [`REFUSED ${SUITE}: a job read`]);
    assert.deepEqual(refused(found([{ ...entry, changelog: 'A job says nothing more.' }])), [`UNTOLD ${SUITE}: a job read`]);
    assert.deepEqual(refused(found([{ ...entry, lesson: entry.lesson.replace(FORTH, BACK) }])), [`REFUSED ${SUITE}: a job read`, `ACCEPTED ${BACK}: ${SUITE}: a job read`]);
    assert.deepEqual(refused(found([entry], [lesson('on both'), lesson('a job read')])), [`ACCEPTED ${SUITE}: a job read`], 'nothing fails so any more');
    // A thing more in the same comparison, which no words of the entry are in: refused by it alone.
    const lost = [lesson('on both'), { ...failed, things: [...failed.things!, { at: 'jobs[3]', what: '- state: 2' }] }];
    const more = found([entry], lost);
    assert.deepEqual(refused(more), [`REFUSED ${SUITE}: a job read`]);
    assert.match(more.problems.join(), /says {5}not the same\n +jobs\[3\]: - state: 2\n {4}instead {2}\S+accepted\.json takes other things of this lesson, and not these/);
    // Two entries take a lesson together, each by its own words of the changelog; and words that nothing says are taken out.
    const second = { ...entry, says: ['- state: 2'], changelog: 'A job says one thing' };
    assert.deepEqual(refused(found([entry, second], lost)), []);
    assert.deepEqual(refused(found([entry, { ...second, changelog: 'nowhere' }], lost)), [`UNTOLD ${SUITE}: a job read`]);
    const idle = found([{ ...entry, says: ['+ more: ', '- state: 2', 'no answer'] }], lost);
    assert.deepEqual(refused(idle), [`ACCEPTED ${SUITE}: a job read`]);
    assert.match(idle.problems.join(), /says {5}no answer\n {4}instead {2}take these words out of /);
    // Words with any others between them, in their order, name a thing by its place and by what is there.
    assert.deepEqual(refused(found([{ ...entry, says: ['jobs[…]: + more: '] }])), []);
    for (const words of ['+ more: …jobs', 'jobs[1]…+ more: ', 'jobs[…]: - more: ']) assert.deepEqual(refused(found([{ ...entry, says: [words] }])), [`REFUSED ${SUITE}: a job read`], words);
    // What a lesson calls its comparison is one of the things it says: another case of it that differs in the same is not taken.
    const called = (words: string) => [lesson('on both'), lesson('a job read', { kind: 'fail', says: words, ...things(['', words], ['', '1 -> 0']) })];
    const cases = [{ ...entry, says: ['a state of none: ', '1 -> 0'] }];
    assert.deepEqual(refused(found(cases, called('a state of none: {}'))), []);
    assert.deepEqual(refused(found(cases, called('a state of its own: {}'))), [`REFUSED ${SUITE}: a job read`]);
    // What compares nothing says one thing, its message.
    const said = [lesson('on both'), lesson('a job read', { kind: 'fail', says: 'response_invalid:\nstate' })];
    assert.deepEqual(refused(found([{ ...entry, says: ['response_invalid'] }], said)), []);
});

test('a suite that could not run is refused with its lessons\' number, but for one whose reason a person wrote', () => {
    const [whole, unrun] = [['one', 'two'].map((name) => lesson(name, { suite: 'tools/clients/b.test.ts' })), lesson(null, { suite: 'tools/clients/b.test.ts', kind: 'fail', says: 'Cannot find module' })];
    const entry = { suite: `${FORTH}: tools/clients/b.test.ts`, says: 'Cannot find module', reason: 'it reads a module of the server\'s that moved' };
    const found = (...accepted: readonly Accepted[]): Verdict => verdict(way(FORTH, [lesson('on both'), unrun]), { ...both(lesson('on both'), ...whole), accepted });
    assert.deepEqual(refused(found()), ['NOT RUN tools/clients/b.test.ts, 2 lessons not run']);
    says(found(), '1 lesson ran in 2 suites, 1 passed, 0 did not');
    assert.deepEqual(refused(found(entry)), []);
    says(found(entry), '      tools/clients/b.test.ts, 2 lessons not run: it reads a module of the server\'s that moved');
    const neither = verdict(way(FORTH, [lesson('on both'), unrun]), { back: way(BACK, [lesson('on both'), unrun]) });
    assert.deepEqual(refused(neither), ['', `${BACK}: `].map((name) => `NOT RUN ${name}tools/clients/b.test.ts, whose lessons did not run the other way either`));
    assert.deepEqual(refused(found({ ...entry, says: 'no answer' })), ['NOT RUN tools/clients/b.test.ts, 2 lessons not run']);
    for (const other of [{ ...entry, suite: `${FORTH}: tools/clients/c.test.ts` }, { ...entry, suite: `${BACK}: tools/clients/b.test.ts` }]) assert.deepEqual(refused(found(other)), ['NOT RUN tools/clients/b.test.ts, 2 lessons not run', `ACCEPTED ${other.suite.replace(`${FORTH}: `, '')}`]);
});

test('a lesson that is there one way alone is said where one above it failed, and refused where nothing did', () => {
    const [above, part] = [lesson('above', { kind: 'fail', says: 'x' }), lesson('above > a part')];
    const entry = { lesson: `${FORTH}: ${SUITE}: above`, says: ['x'], changelog: 'A job says one thing more.' };
    const cut = verdict(way(FORTH, [lesson('on both'), above]), { ...both(lesson('on both'), above, part), accepted: [entry] });
    assert.deepEqual(refused(cut), []);
    says(cut, '  1 did not run, the lesson above them having failed');
    says(cut, `      ${SUITE}: above > a part`);
    for (const there of [lesson('above'), lesson('above', { kind: 'fail', of: 'parts' })]) assert.deepEqual(refused(verdict(way(FORTH, [lesson('on both'), there]), both(lesson('on both'), there, part))), [`NOT RUN ${SUITE}: above > a part`]);
    // One that failed beside it, in its suite or under its name in another's, is not above it.
    const beside = ['abov', 'above > a par', 'above'].map((name, i) => lesson(name, { kind: 'fail', of: 'number', ...(i === 2 ? { suite: 'tools/clients/b.test.ts' } : {}) }));
    assert.deepEqual(refused(verdict(way(FORTH, [lesson('on both'), lesson('above'), ...beside]), both(lesson('on both'), lesson('above'), ...beside, part))), [`NOT RUN ${SUITE}: above > a part`]);
    // One named after what a client has more, which the changelog tells: taken by the way it is not on.
    const lessons = { back: way(BACK, [lesson('on both'), lesson('the command more')]), accepted: [{ lesson: `${FORTH}: ${SUITE}: the command more`, says: ['and not here'], changelog: 'A job says one thing more.' }] };
    assert.deepEqual(refused(verdict(way(FORTH, [lesson('on both')]), lessons)), []);
});

test('a lesson that passed on no server, where the other way starts them, is refused', () => {
    const [on, empty] = [lesson('on both'), lesson('a job read', { opened: [CORE] })];
    assert.deepEqual(refused(verdict(way(FORTH, [on, empty]), both(on, lesson('a job read')))), [`EMPTY ${SUITE}: a job read`]);
    // Whether it passes there or not: what it starts is what is asked.
    assert.deepEqual(refused(verdict(way(FORTH, [on, empty]), { back: way(BACK, [on, lesson('a job read', { kind: 'fail', says: 'x' })]) })), [`EMPTY ${SUITE}: a job read`, `REFUSED ${BACK}: ${SUITE}: a job read`]);
});

test('a way that says nothing, and a run that cannot be read, are refused', () => {
    const on = lesson('on both');
    assert.deepEqual(refused(verdict(way(FORTH, [lesson('on none', { opened: [] })]), both(lesson('on none', { opened: [] })))), ['BROKEN no lesson passed on services/core and services/masker', `BROKEN ${BACK}: no lesson passed on services/core and services/masker`]);
    const broken = (report: Partial<Report>): readonly string[] => refused(verdict(way(FORTH, [on], { report }), both(on)));
    assert.deepEqual(broken({ problems: ['a process outlived the run'] }), ['BROKEN a process outlived the run']);
    assert.deepEqual(broken({ stopped: { file: SUITE, why: 'bound', boundS: 360 }, interrupted: [SUITE], notRun: ['tools/clients/b.test.ts'] }), [`BROKEN stopped on ${SUITE}`]);
    assert.deepEqual(broken({ totals: { tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0 } as Report['totals'] }), ['BROKEN Node counts otherwise what is pass: {"tests":2,"pass":2,"fail":0,"cancelled":0,"skipped":0,"todo":0}']);
    assert.deepEqual(broken({ totals: null }).length, 1);
});

test('a lesson skipped or put off is said by its name, and counts for nothing; one that ran the other way is refused', () => {
    const lessons = [lesson('on both'), lesson('of another system', { kind: 'skipped' }), lesson('to write', { kind: 'todo' })];
    const found = verdict(way(FORTH, lessons), { back: way(BACK, lessons) });
    assert.deepEqual(refused(found), []);
    says(found, '1 lesson ran in 1 suite, 1 passed, 0 did not');
    says(found, '  2 were skipped or put off, and count for nothing');
    says(found, `      ${SUITE}: of another system (skipped)`);
    const ran = verdict(way(FORTH, lessons), both(...lessons));
    assert.deepEqual(refused(ran), ['of another system', 'to write'].map((name) => `NOT RUN ${SUITE}: ${name}`));
    assert.match(ran.problems.join(), /says {5}it is skipped here, and runs on the way of this tree's clients on the server of v1\.0\.0\n/);
});

test('accepted.json holds entries of its two forms alone', () => {
    const [one, other] = [{ lesson: 'a', says: ['b', 'd'], changelog: 'c' }, { suite: 'a', says: 'b', reason: 'c' }];
    assert.deepEqual(acceptedIn(JSON.stringify([one, other])), [one, other]);
    for (const wrong of [{}, [{ ...one, reason: 'd' }], [{ ...one, says: [' '] }], [{ ...one, says: [] }], [{ ...one, says: 'b' }], [{ ...other, says: ['b'] }], [{ lesson: 'a', says: ['b'], reason: 'c' }]]) {
        assert.throws(() => acceptedIn(JSON.stringify(wrong)), (error: unknown) => error instanceof NotComparable && /accepted\.json is a list of \{ lesson, says\[\], changelog \} or \{ suite, says, reason \}, each a text, or a list of them where \[\] is written$/.test(error.message), JSON.stringify(wrong));
    }
});
