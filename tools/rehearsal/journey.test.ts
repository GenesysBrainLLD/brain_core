// The journey (journey.ts) whole, on an installation in memory (testing/world.ts), whose every answer is made by the product's rules: it
// passes, reaches all that is declared and leaves nothing of itself; what it makes is in its ledger before it is asked for; and a step
// that cannot go on says why. What turns each of its conditions red is in testing/table.ts.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI_VERSION } from '../../apps/cli/src/main.ts';
import { redact } from '../../packages/sdk/src/index.ts';
import { brokenOf, type Behind } from './checks.ts';
import { asJson, type Json } from './contracts.ts';
import { SERVED_CORE, SERVED_EDGE } from './coverage.ts';
import { LEDGER_FILE } from './environment.ts';
import { JOURNEY } from './journey.ts';
import { Ledger } from './ledger.ts';
import { AMOUNT, ENGLISH, ERASED } from './material.ts';
import type { Step } from './rehearsal.ts';
import { rehearse } from './run.ts';
import { askedOf, restsHolds } from './steps/answers.ts';
import { maskedIn, saidAlike } from './steps/documents.ts';
import { hersAmong } from './steps/erasures.ts';
import { edgeAuthorization } from './steps/identities.ts';
import { counted } from './testing/counted.ts';
import { namesOf, type Wrong } from './testing/fault.ts';
import { Stage, leftIn, type Played, type Walked } from './testing/stage.ts';
import { nothingInstalled, type Manner } from './testing/state.ts';
import { World } from './testing/world.ts';

const stage = new Stage();
const walked: Walked[] = [];
before(async () => { walked.push(...await stage.walked(JOURNEY)); });
after(() => stage.close());

/** The journey's step of a number, counted from 1, run alone with an answer of it wrong. */
async function stepped(nth: number, wrong: Wrong): Promise<Played> {
    const { from, healthy } = walked[nth - 1] as Walked;
    return stage.played(JOURNEY[nth - 1] as Step, from, { wrong, names: { ...namesOf(from.made), ...namesOf(healthy.after.made) } });
}

test('the whole run passes on an installation that answers as the product does: all that is declared reached, its calls counted, nothing of it left', async () => {
    const world = new World(nothingInstalled());
    const counter = counted();
    const steps = JOURNEY.map(({ name, run }) => ({ name, run: (...of: Parameters<typeof run>) => { counter.spend(2, 1, 1); return run(...of); } }));
    const report = await rehearse(stage.settings, { installed: async () => world, control: counter.control, log: () => {} }, steps);
    const red = [...report.steps.flatMap((s) => s.checks), ...report.coverage, report.budget, ...report.cleanup].filter((c) => !c.ok);
    assert.deepEqual([report.steps.filter((s) => s.outcome !== 'passed').map((s) => `${s.name}: ${String(s.error)}`), red.map((c) => `${c.what}: ${brokenOf(c).join(', ')}`), report.outcome], [[], [], 'passed']);
    assert.deepEqual([report.left, Ledger.read(`${stage.settings.out}/${LEDGER_FILE}`).left], [[], []]);
    assert.deepEqual(report.coverage.map((c) => c.what.split(' ').slice(0, 3).join(' ')), ['every command of', 'every operation this', 'every tool of', 'every door used', 'a refusal of'], 'what it reached, told');
    const { core, edge, cli } = asJson(report.installation.versions);
    assert.deepEqual([core, edge, cli], [...[SERVED_CORE, SERVED_EDGE].map((surface) => asJson(surface.info).version), CLI_VERSION], 'the versions it ran on, named in its report');
    const { people, projects, sessions } = world.state;
    assert.deepEqual([Object.keys(people), projects.map((p) => p.projectId), Object.values(sessions).filter((s) => !s.ended).length], [[], [], 0], 'no person, project or live session of the run stays');
});

test('what a run makes outside itself stands in its ledger before it is asked for, by its id once that is known, and no more once it is gone', async () => {
    const of = (kind: string, left: readonly Json[]) => left.filter((entry) => entry.kind === kind);
    const people = ['owner', 'member', 'outsider'].map((label) => ({ kind: 'person', name: `rehearsal-in-memory-${label}`, label, file: join(stage.folder, 'run', `${label}.person.json`) }));
    assert.deepEqual(leftIn((await stepped(2, { call: 'issuer make#3', answer: null })).after), people, 'a person whose making was not answered');
    const [unanswered] = of('project', leftIn((await stepped(3, { call: 'cli gb projects create', refuse: 'unavailable' })).after));
    assert.deepEqual([unanswered?.name, unanswered?.id, /^[0-9a-f-]{36}$/.test(String(unanswered?.key))], ['rehearsal-in-memory', undefined, true], 'a project whose creation was not answered: its key gives it again');
    const [made, deleted] = [walked[2], walked.at(-1)].map((step) => of('project', leftIn((step as Walked).healthy.after)).map(({ name, id }) => [name, id]));
    const { project, control } = (walked.at(-1) as Walked).healthy.after.made.ids;
    assert.deepEqual([made, deleted], [[['rehearsal-in-memory', project], ['rehearsal-in-memory-control', control]], [['rehearsal-in-memory-control', control]]]);
    assert.deepEqual(of('keychain', leftIn((await stepped(15, { call: 'cli gb profile add', refuse: 'unavailable' })).after)), [{ kind: 'keychain', name: join(stage.folder, 'run', 'rehearsal.keychain-db'), profile: 'rehearsal-keychain' }]);
});

type Given = ReadonlyArray<readonly [step: number, answer: Wrong]>;
/** What each of some answers turns red in its step, run alone with it: why it stopped, if it did, and each condition broken. */
async function brokenBy(given: Given): Promise<readonly unknown[]> {
    const red: unknown[] = [];
    for (const [nth, answer] of given) {
        const { checks, stopped, heard } = await stepped(nth, answer);
        assert.notDeepEqual(heard, (walked[nth - 1] as Walked).healthy.heard, 'the step is given another answer');
        red.push([stopped, ...checks.flatMap(brokenOf)]);
    }
    return red;
}

/**
 * What is not done yet when it is first asked: a document's last stage, before a fact is kept beside it; a fact not in the feed, or short of
 * its third stage, and one still there once it is forgotten; a person not among the identities; and classes published again between two pages
 * or two lists.
 */
const LATE: Given = [
    [6, { call: 'cli gb changes#4', set: { '/items/0/stage': 2 } }],
    [6, { call: 'cli gb changes#5', gone: ['/items/4'] }], [6, { call: 'cli gb changes#5', set: { '/items/4/stage': 1 } }], [6, { call: 'cli gb changes#7', set: { '/items/4/change': 'stage' } }],
    [10, { call: 'cli gb identities list', gone: ['/data/2'] }], [10, { call: 'cli gb identities list#3', set: { '/generation': 1 }, gone: ['/data/0'] }],
    [10, { call: [2, 3, 4, 5].map((nth) => `cli gb identities list#${nth}`), set: { '/generation': 1 }, gone: ['/data/0'] }], [10, { call: 'edge_rest edgeListIdentities', set: { '/generation': 1 }, gone: ['/data/0'] }],
];

test('what the installation has not done yet is asked again, and found done', async () => {
    assert.deepEqual(await brokenBy(LATE), LATE.map(() => [null]));
});

/** The fact a turn keeps, said to take the place of the English document, which its write bound or not, and the feed's row of it that names that document. */
const REPLACING = (replacement: string): Wrong => ({
    call: ['cli gb chat send#2', 'cli gb changes#5', 'cli gb changes#6'],
    onward: true, set: { '/memory/remembered/0/replaces': { document: '$en', because: 'changed' }, '/memory/remembered/0/replacement': replacement, '/items/4/replaces': '$en' },
});
/** One a model's reading finds near her, which the run confirms of none but her: an organization, a person it did not link, and the one who stands beside her. */
const NEAR = (identity: string, type: string, relation: string) => ({ identity, type, relation, passage: null });
/**
 * Right answers: in other words, of more steps, or resting on their document by its id alone; a turn that proposes nothing to forget at first;
 * whom a reading finds near a person, and the veto an unmerge names; the line of a search that read more than its rows; and a list in more
 * than one page, or a feed told again.
 */
const RIGHT: Given = [
    [6, { call: 'cli gb search', words: { '/answer/text': ['It is', 'Not [PERSON_00000000000000aa], it seems: the renewal was signed by'] }, set: { '/answer/reasoned': true, '/answer/steps': 3, '/answer/complete': true } }],
    [7, { call: 'audits rows#5', onward: true, set: { '/3/after_state': 'rows 24 writings 41 results 0' } }],
    [9, { call: 'local_mcp genesysbrain_types', set: { '/nextCursor': '$/data/0/typeId' }, gone: ['/data/2', '/data/1'] }],
    [10, { call: 'cli gb identities unmerge#2', set: { '/refused/-': { identity: '$the identity of Jonas Weber', other: '$the identity of Ilse Morgenthal', version: 14, reason: 'veto' } } }],
    [11, { call: 'audits rows', onward: true, set: { '/10/after_state': 'rows 24 writings 41 results 0' } }],
    [13, { call: 'audits rows#2', onward: true, set: { '/12/after_state': 'rows 24 writings 41 results 0' } }],
    [13, { call: 'ts_sdk readMaskedHistory', set: { '/data/7/text': 'An answer of the thread that stood until her erasure.' } }],
    ...[NEAR('00000000000000aa', 'ORGANIZATION', 'step'), NEAR('00000000000000aa', 'PERSON', 'unlinked'), NEAR(`$the identity of ${ENGLISH.people[1]}`, 'PERSON', 'step')]
        .map((near) => [13, { call: 'cli gb erasures propose <identity>', set: { '/candidates/-': near } }] as const),
    [9, { call: 'cli gb changes', set: { '/nextPollMs': 0 } }], [9, { call: 'cli gb changes#6', again: 5 }], [9, { call: 'cli gb changes#6', set: { '/nextPollMs': 1500 } }],
    [6, { call: 'cli gb search', set: { '/answer/restsOn': [{ documentId: '$en' }] } }],
    [6, { call: 'cli gb chat send#3', gone: ['/memory/forget'] }],
    [6, REPLACING('bound')],
    [6, { call: 'cli gb tools entity', set: { '/data/complete': false, '/data/next_cursor': ['$en', 2] }, gone: ['/data/passages/2'] }],
    [7, { call: 'cli gb search#4', words: { '/answer/text': [ERASED.name, `Ms ${ERASED.writings[1]}`] } }], [7, { call: 'cli gb search#4', set: { '/answer/reasoned': true, '/answer/steps': 2 } }],
];

test('an answer that is right in other words, of more steps, in more pages, told twice, beside a name the run has not met, or retired by the erasure and not before it, turns nothing red', async () => {
    assert.deepEqual(await brokenBy(RIGHT), RIGHT.map(() => [null]));
    assert.deepEqual(await brokenBy([[6, REPLACING('unbound')]]), [[null, 'displaced by what took its place alone']], 'what its write did not bind it does not replace');
});

/** What a step turns red, and each call it made, where the installation answers in a manner of its own, and one of its answers is `wrong` beside. */
async function inManner(nth: number, manner: Partial<Manner>, wrong: Wrong | null = null): Promise<{ readonly red: readonly unknown[]; readonly calls: readonly string[] }> {
    const { from, healthy } = walked[nth - 1] as Walked;
    const { checks, stopped, heard } = await stage.played(JOURNEY[nth - 1] as Step, { ...from, state: { ...from.state, manner: { ...from.state.manner, ...manner } } },
        wrong === null ? null : { wrong, names: namesOf(healthy.after.made) });
    return { red: [stopped, ...checks.flatMap(brokenOf)], calls: heard.map(({ call }) => call) };
}

/** The questions the sixth step asks for an answer: five searches, a turn of three clients each, a fact to keep and the same to forget. */
const QUESTIONS = Array.from({ length: 10 }, (_, i) => i + 1);

test('a thread that comes in more pages, and a question its model comes to no answer of, asked again as its reply says, turn nothing red; one that none of three askings answers does, and one its model declines, asked once', async () => {
    const manners: ReadonlyArray<readonly [number, Partial<Manner>]> = [
        [6, { threadPage: 1 }], ...QUESTIONS.map((place) => [6, { unanswered: [place] }] as const), [6, { unanswered: [1, 2] }], [7, { threadPage: 1 }], [7, { unanswered: [1] }],
    ];
    const red: unknown[] = [];
    for (const [nth, manner] of manners) red.push((await inManner(nth, manner)).red);
    assert.deepEqual(red, manners.map(() => [null]));
    const asked = ({ calls }: { readonly calls: readonly string[] }): number => calls.filter((call) => call === 'cli gb search').length;
    const never = await inManner(6, { unanswered: [1, 2, 3] });
    const declined = await inManner(6, {}, { call: 'cli gb search', set: { '/answer/stated': false, '/answer/noAnswer': { cause: 'model_declined', action: 'fix_request' } } });
    assert.deepEqual([never.red[0], never.red.length > 1, asked(never), declined.red, asked(declined)], [null, true, 3, [null, 'from the memory, as it says'], 1]);
});

test('a call the edge puts off, having done nothing of it, is asked again: it turns nothing red until it was put off three times', async () => {
    const calls = [[6, 'hosted_mcp genesysbrain_search'], [7, 'hosted_mcp genesysbrain_search'], [9, 'hosted_mcp genesysbrain_ingest'], [10, 'edge_rest edgeListIdentities'], [15, 'edge_rest edgeListSpaces']] as const;
    for (const [nth, call] of calls) {
        assert.deepEqual([(await inManner(nth, { busy: [call] })).red, (await inManner(nth, { busy: [call, call] })).red], [[null], [null]], call);
        assert.notDeepEqual((await inManner(nth, { busy: [call, call, call] })).red, [null], `${call}, three times`);
    }
});

test('an agent that reads on from the model shown a marked name names her by her tag, her name beside it, and leaves a line of its own beside that model\'s', async () => {
    const [named, line, rows] = ['her name in its words, or her tag beside it where the agent read on', 'as many lines as readings, no other', 'as many rows as it gave'];
    const played = (wrong: Wrong | null) => inManner(7, { readsOn: true }, wrong).then(({ red }) => red);
    assert.deepEqual([
        await played(null), await played({ call: 'cli gb search#4', words: { '/answer/text': [`$${ERASED.name}`, 'the operations director'] } }),
        await played({ call: 'cli gb search#4', set: { '/answer/values': [{ tag: `$${ERASED.name}`, reason: 'not_held' }, { tag: '$Meridale Foods', value: 'Meridale Foods' }] } }),
        await played({ call: 'audits rows#5', onward: true, gone: ['/5'] }),
        await played({ call: 'audits rows#5', onward: true, set: { '/5/after_state': 'rows 0 writings 8 results 0' } }),
    ], [[null], [null, named], [null, 'each tag it shows beside what it stands for', named], [null, line], [null, rows]]);
    assert.match(String((walked[6] as Walked).healthy.checks.find(({ what }) => what.startsWith('the search with her name marked leaves'))?.seen), /:answer rows 10 writings \d+ results 0.*released to /, 'what it left, said');
});

test('each page of a thread read in clear is presented so, and leaves its line', async () => {
    const played = (wrong: Wrong) => inManner(7, { threadPage: 1 }, wrong).then(({ red }) => red);
    assert.deepEqual([
        await played({ call: 'cli gb chat history --clear#2', set: { '/presentation': { requested: 'masked', effective: 'masked' } } }), await played({ call: 'audits rows#8', onward: true, set: { '/7/after_state': 'rows 2 writings 1 results 0' } }),
    ], [[null, 'presented in clear, as asked'], [null, 'as many rows as it gave']]);
});

test('an answer rests on the passage that says its words, whatever writing the masker took behind their tag, on a record of its document that names it, or on that document by its id where its page says them; on nothing else', async () => {
    const { from } = walked[5] as Walked;
    const { ids, documents } = from.made;
    const records = (documentId: string | undefined) =>
        (from.state.projects.flatMap((p) => p.documents).find((d) => d.documentId === documentId)?.records ?? []).map(({ recordId }) => [{ spaceId: ids.alpha, recordId }]);
    const [[agreement, review], [theirs], passage] = [records(documents.en?.documentId), records(documents.de?.documentId), [{ documentId: documents.en?.documentId, ordinal: 2 }]];
    const [hers, amount] = [askedOf('en', ENGLISH), { language: 'en', fact: AMOUNT.fact, answer: AMOUNT.writing } as const];
    /** What lacks of an answer that rests on `restsOn`; `read` is what her tag stood for in a reading before the others. */
    const lacks = async (restsOn: unknown, asked: Parameters<typeof restsHolds>[2], read: string = ENGLISH.answer) => {
        const broken: string[] = [];
        const { stopped } = await stage.played({ name: 'what an answer rests on', async run(r) {
            r.made.own[r.document('en').documentId]?.pages.unshift({ page: 1, passages: [], text: read, behind: [{ tag: r.tagOf(ENGLISH.answer), writing: read }] });
            const { conditions } = await restsHolds(r, { answer: { from: 'memory', stated: true, restsOn } }, asked);
            broken.push(...Object.entries(conditions).filter(([, ok]) => !ok).map(([name]) => name));
        } }, from);
        return [stopped, ...broken];
    };
    const [unsaid, elsewhere] = [[null, 'the very words that state it'], [null, 'the document that states it, a passage or a record of it', 'the very words that state it']];
    assert.deepEqual([await lacks(passage, hers), await lacks(passage, hers, 'Ms. Maren Holtby'), await lacks(passage, { ...hers, answer: 'Holtby' }), await lacks(agreement, hers), await lacks(review, hers)], Array(5).fill([null]));
    assert.deepEqual([await lacks(review, amount), await lacks(theirs, hers), await lacks([{ spaceId: ids.alpha, recordId: '0'.repeat(32) }], hers), await lacks([{ step: 1 }], hers)], [unsaid, elsewhere, elsewhere, elsewhere]);
    const byItsId = [{ documentId: documents.en?.documentId }];
    assert.deepEqual([await lacks(byItsId, hers), await lacks(byItsId, { ...hers, fact: 'Maren Holtby declined the renewal' }), await lacks([{ documentId: documents.de?.documentId }], hers)], [[null], unsaid, elsewhere]);
});

test('what a page names is masked where no place of it is in clear, behind a tag of its kind, and one tag wherever it stands but for an amount', () => {
    const [firm, sum] = [{ tag: '[ORGANIZATION_00000000000000aa]', writing: 'Corvane Logistics' }, { tag: '[AMOUNT_00000000000000bb_1]', writing: '£48,250 a month' }];
    const text = `${firm.tag} pays ${sum.tag}.`;
    const holds = (behind: readonly Behind[], more = '') => Object.values(maskedIn(`${text}${more}`, behind, { ORGANIZATION: ['Corvane Logistics'], LOCATION: [], AMOUNT: ['£48,250'] }));
    assert.deepEqual([holds([firm, sum]), holds([firm, sum, { tag: '[AMOUNT_00000000000000bb_2]', writing: '£48,250' }, { ...sum, writing: '£48,250' }])], [[true, true], [true, true]]);
    assert.deepEqual([holds([firm, sum], ' Corvane Logistics signed.'), holds([sum]), holds([{ ...firm, tag: '[LOCATION_00000000000000aa]' }, sum]), holds([firm, { ...firm, tag: '[ORGANIZATION_00000000000000cc]' }, sum])],
        [[false, true], [false, true], [false, true], [true, false]]);
});

test('a record is said by its unit as it states itself: each value in front that names it, and, alone in its unit, the words of its key and its own fields', () => {
    const id = ['space', 'record'];
    const by = (value: string, record = id) => [{ value, said_by: [{ id: record }] }];
    const fields = { name: ' The review ', parties: ['b', 'a', 'b'], month: 'March 2027', place: 'Antwerp', guests: ['c', 'd'] };
    const KEYED = { name: 'The review', parties: ['a', 'b'], month: 'March 2027' };
    const front = { place: by('Antwerp'), guests: by('["c", "d"]') };
    type Of = { readonly type?: Json; readonly record?: Json; readonly row?: Json; readonly history?: readonly Json[] };
    const holds = ({ type, record, row, history = [{}] }: Of): boolean => saidAlike({ id, fields, standing: 'front', ...record },
        { type: { unitKey: ['name', 'parties', 'month'], period: { within: 'month' }, succession: 'state', ...type }, row: { unit: { name: 'The review', parties: ['a', 'b'], month: '[2027-03-01,2027-04-01)' }, front, ...row }, history });
    const two = [{}, {}];
    const right: readonly Of[] = [
        {}, { row: { front: { place: by('Rotterdam', ['space', 'another']) } }, history: two }, { record: { fields: { ...fields, name: 'A review' } }, history: two },
        { type: { period: { from: 'since', to: 'until', within: 'month' } }, record: { fields: { ...fields, since: '2027-03-01', until: '2027-03-31' } } }, { type: { period: { at: 'day', within: 'month' } }, record: { fields: { ...fields, day: '2027-03-01' } } },
        { type: { succession: 'each' }, row: { front: {} } }, { record: { standing: 'displaced' }, row: { front: {} } }, { row: { front: {}, ended: '2027-04-01' } },
        { record: { fields: KEYED }, row: { front: { _state: by('') } } }, { record: { fields: KEYED }, row: { front: { _state: by('') } }, history: two },
    ];
    const wrong: readonly Of[] = [
        { row: { front: { ...front, place: by('Rotterdam') } } }, { row: { front: { ...front, place: by('Rotterdam') } }, history: two }, { row: { front: { ...front, guests: by('["d", "c"]') } } },
        { record: { fields: KEYED }, row: { front: { _state: by('The review') } } }, { row: { front: { _state: by('') } } },
        { record: { fields: { ...fields, name: 'A review' } } }, { record: { fields: { ...fields, name: 'review The' } } }, { record: { fields: { ...fields, parties: ['a'] } } }, { row: { front: {} } },
    ];
    assert.deepEqual([right.map(holds), wrong.map(holds)], [right.map(() => true), wrong.map(() => false)]);
});

test("an erasure is confirmed of her own identity and of those the installation's step found hers: of no other kind, nearness or person the run knows", () => {
    const [hers, found, petra] = ['00000000000000aa', '00000000000000bb', '00000000000000cc'];
    const candidates = [NEAR(hers, 'PERSON', 'class'), NEAR(found, 'PERSON', 'step'), NEAR('00000000000000dd', 'PERSON', 'unlinked'), NEAR('00000000000000ee', 'ORGANIZATION', 'step'), NEAR(petra, 'PERSON', 'step'), NEAR(petra, 'PERSON', 'class')];
    assert.deepEqual(hersAmong(candidates, [petra]), [hers, found]);
});

test("where the system makes the run no keychain of its own, the session is kept in the person's: nothing turns red, nothing of it is left, and her keychain is not taken away", async () => {
    const { checks, stopped, heard, after: then } = await stepped(15, { call: 'keychain made', answer: false });
    assert.deepEqual([stopped, checks.flatMap(brokenOf), leftIn(then).filter(({ kind }) => kind === 'keychain')], [null, [], []]);
    assert.deepEqual(heard.map(({ call }) => call).filter((call) => call.startsWith('keychain')), ['keychain made', 'keychain session', 'keychain session', 'keychain session']);
});

test("a program sends the edge the header the CLI wrote, whose token no report or error prints from then on", () => {
    const [file, token] = [join(stage.folder, 'TEST.header'), 'gbe_TEST_of_the_edge_header'];
    writeFileSync(file, `Authorization: Bearer ${token}\n`);
    assert.deepEqual([edgeAuthorization({ file: () => file }), redact(token)], [`Bearer ${token}`, '[redacted]']);
});

/** What no check says, for the step cannot go on from it: the answer it meets, and why it stops. */
const STOPS: ReadonlyArray<readonly [step: number, wrong: Wrong, why: string]> = [
    [2, { call: 'issuer found', answer: '$owner' }, 'the issuer has a rehearsal-in-memory-owner already, whom this run did not make'],
    [2, { call: 'ts_sdk createSession', refuse: 'unavailable' }, "the owner's session through the SDK: unavailable"],
    [10, { call: 'cli gb identities list', onward: true, set: { '/nextCursor': '0a0b0c0d0e0f1a1b' } }, 'the identities: their pages do not end'],
    [10, { call: 'cli gb identities list#6', set: { '/nextCursor': '0a0b0c0d0e0f1a1b' } }, 'the identities in clear: one page does not hold them'],
    [11, { call: 'ts_sdk createSession#2', refuse: 'unavailable' }, 'signing in again: unavailable'],
    [11, { call: 'ts_sdk createSession#3', refuse: 'unavailable' }, "the administrator's session: unavailable"],
    [11, { call: 'ts_sdk getMaskerCertificates', refuse: 'unavailable' }, "the masker's certificates, read again: unavailable"],
    [12, { call: 'ts_sdk readMaskedHistory', onward: true, set: { '/nextCursor': '1' } }, 'the thread conversation: its pages do not end'],
    [15, { call: 'keychain session', answer: null }, 'the keychain keeps no session of the profile after its sign-in'],
    [15, { call: 'keychain session#2', answer: null }, 'the keychain keeps no session of the profile after its sign-in'],
];

test('a step that cannot go on stops, and says why', async () => {
    const said: unknown[] = [];
    for (const [nth, wrong] of STOPS) said.push((await stepped(nth, wrong)).stopped);
    assert.deepEqual(said, STOPS.map(([, , why]) => why));
    const { from } = walked[5] as Walked;
    const unread = await stage.played(JOURNEY[5] as Step, { ...from, made: { ...from.made, own: {} } });
    assert.match(String(unread.stopped), /^the journey has no tag of .+ yet: a step before it did not read it$/);
});

test('a turn that kept a fact is not said again, though its answer asks for that: the fact is kept once', async () => {
    const { checks, stopped, heard } = await stepped(6, { call: 'cli gb chat send#2', set: { '/answer/noAnswer': { cause: 'no_supported_answer', action: 'retry' } } });
    assert.deepEqual([stopped, checks.flatMap(brokenOf), heard.filter(({ call }) => call === 'cli gb chat send').length], [null, [], 4]);
});
