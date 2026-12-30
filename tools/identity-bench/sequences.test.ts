// The invented sequences through the product, on the masker's model double and the judge's scores cached (cachedJudge.ts), scored
// by the bench's own scorer and judged against their recorded base by its own verdict, in both orders, the step replayed after each
// document: what the product does with each kind of identity, held line by line. Each test also says that kind's defining numbers, so
// a reader sees what the product does without opening the base. Then a person's erasure across a step in flight. GB_JUDGE_SOCKET and
// GB_JUDGE_FINGERPRINT name the real runtime the answers are recorded on again, as with-judge.sh starts one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createJudge } from '../../services/masker/src/judge/adapter.ts';
import { confirmedErasure } from '../sealed/testing/erasures.ts';
import { archivesOf, classesOf, heldJudge, naming } from '../sealed/testing/steps.ts';
import { sealedWorld } from '../sealed/testing/world.ts';
import { cachedJudge, recordingJudge } from './cachedJudge.ts';
import { driveProject, sourceDocOf, type Order } from './drive.ts';
import { baseOf, baseText, orderReport, type OrderReport } from './report.ts';
import { ERASURE, SEQUENCES, sequenceProject } from './sequences.ts';
import { thresholds, verdictOf, verdictText } from './verdict.ts';

// GB_IDENTITY_RECORD names a file the sequences' reports are written to, as their new base, in place of being judged.
const RECORD = process.env.GB_IDENTITY_RECORD;
const base = JSON.parse(readFileSync(join(import.meta.dirname, 'sequences.base.json'), 'utf8')) as Record<string, Record<Order, OrderReport>>;
const recorded: Record<string, Record<string, OrderReport>> = {};
const SOCKET = process.env.GB_JUDGE_SOCKET;
const recording = SOCKET === undefined ? null
    : recordingJudge(createJudge({ endpoint: { socketPath: SOCKET }, fingerprint: process.env.GB_JUDGE_FINGERPRINT ?? '', timeoutMs: 600_000 }));
const judge = recording ?? cachedJudge();

type Expect = (o: Record<Order, OrderReport>) => void;
const project = (o: OrderReport) => o.measures.project;

const EXPECT: Record<string, Expect> = {
    // Two persons who share a surname keep two identities; one name for two persons is one identity, a merge the base holds; a first name
    // no common one, read as a surname, keeps its own, which the judge reads apart from the full name here, both persons' first names.
    homonyms: (o) => {
        assert.equal(project(o.forward).entities_split, 2);
        assert.deepEqual([project(o.forward).tags_merged, project(o.forward).persons_in_merged_class], [1, 2]);
    },
    // One person across three documents keeps one identity forward, its inverted form typed by the project's known names; reversed,
    // that form comes first, typed by its own reading, and the person is written under two identities.
    chains: (o) => {
        assert.deepEqual([project(o.forward).entities_2plus, project(o.forward).entities_split], [3, 0]);
        assert.equal(o.reversed.measures.by_kind.PERSON.entities_split, 1);
        assert.equal(o.forward.questions.reaches_entity, 2);
    },
    // A surname after the full name on its page takes its identity; a first name no common one keeps its own, which the judge reads apart
    // from the full name here; a surname alone in a question keeps its own, and reaches the full name's class by its key (names.ts).
    'partial names': (o) => {
        assert.deepEqual([project(o.forward).entities_split, project(o.forward).mentions], [1, 5]);
        assert.deepEqual([o.forward.questions.names, o.forward.questions.reaches_entity], [2, 2]);
    },
    // A title before a full name leaves its identity, and a titled surname takes the full name's.
    titles: (o) => {
        assert.deepEqual([o.forward.measures.by_kind.PERSON.entities_2plus, o.forward.measures.by_kind.PERSON.entities_split], [1, 0]);
    },
    // A surname written before its full name on the page keeps its own identity, a person named by a part before anyone in full not known
    // to be that one; the judge reads the two apart here.
    order: (o) => {
        assert.deepEqual([project(o.forward).entities_2plus, project(o.forward).entities_split], [1, 1]);
    },
    // A surname alone on a page that names two full names of it keeps its own identity there, and the judge reads it in a passage that
    // names both apart from either: no person under one identity with another, at the last step or at any, in either order, its own left apart.
    'a third person of one surname': (o) => {
        for (const order of ['forward', 'reversed'] as const) {
            assert.deepEqual([project(o[order]).persons_in_merged_class, o[order].replay.persons.any_step, project(o[order]).entities_split], [0, 0, 1], order);
        }
    },
    // A company with the full stops of its legal form, without them and without the form is one class, which a question by one writing reaches whole;
    // two persons whose names have the same letters stay two, and so do a harbour and its trust.
    'one name in two writings': (o) => {
        for (const order of ['forward', 'reversed'] as const) {
            assert.deepEqual([project(o[order]).entities_2plus, project(o[order]).entities_split, project(o[order]).persons_in_merged_class], [1, 0, 0], order);
            assert.equal(o[order].questions.reaches_entity, 1, order);
        }
    },
};

for (const s of SEQUENCES) {
    test(`${s.kind}: the sequence through the product in both orders, held against its base line by line`, async (t) => {
        const { project: p, truth, questionTruth } = sequenceProject(s);
        const orders = {} as Record<Order, OrderReport>;
        for (const order of ['forward', 'reversed'] as const) {
            const run = await driveProject(t, p, order, { double: { names: s.names }, judge, truth });
            assert.deepEqual([run.replay.persons.passing, run.replay.pairsWithPerson.passing, run.replay.fromScratch?.moved], [0, 0, 0],
                'no person merged at a step and apart at the last, and the last step the whole project\'s');
            orders[order] = orderReport([p.id], truth, questionTruth, [run]);
            assert.deepEqual([orders[order].read['pages read'], orders[order].read['questions read']], [s.documents.reduce((n, d) => n + d.pages.length, 0), s.questions.length]);
        }
        recorded[s.kind] = orders;
        if (RECORD === undefined) {
            const verdict = verdictOf({ orders: base[s.kind]! }, { orders }, thresholds());
            assert.ok(verdict.green, verdictText(verdict));
        }
        EXPECT[s.kind]!(orders);
    });
}

// Her identity confirmed for erasure, the step of the second document held at its first pass and the erasure run on its own connection,
// then the slice let go: its write, on inputs read before the erasure, is fenced, and the step computed again without her.
/** The lesson's own bound, and the core's of the slice's call it holds, past the hold. */
const WAITS = { timeout: 120_000 };

test(`${ERASURE.kind}: nothing of hers in the cache, the index, the state or the classes once the step is computed again`, WAITS, async (t) => {
    const held = heldJudge(judge);
    const w = await sealedWorld(t, { double: { names: ERASURE.names }, judge: held.port });
    const session = await w.signIn();
    // Its slice's call held across the version's stages and her erasure: the core's bound of it past the hold.
    const worker = await w.worker(t, { stepCallMs: WAITS.timeout });
    const { project } = sequenceProject(ERASURE);
    const send = async (d: (typeof project.documents)[number]) => {
        for (const page of d.pages) {
            const provenance = { sourceDoc: sourceDocOf(project.id, d.id), pageNumber: page.label, docType: 'pdf', pages: String(d.pages.length), version: '1'.repeat(32) };
            assert.equal((await w.ingest(session, page.text, { provenance })).status, 202);
        }
    };
    await send(project.documents[0]!);
    await worker.settled();
    const [hers, holt, dana] = ['Maren Holt', 'Holt', 'Dana Whitfield'].map((name) => w.identityOfName('PERSON', name));
    assert.ok((await naming(w, [hers!])).length > 0, 'the control: the step\'s rows name her');
    const { runner, candidates } = await confirmedErasure(t, w, [hers!]);
    assert.deepEqual(candidates, [hers], 'her class as an administrator\'s links reach it: hers alone');
    held.hold();
    const ended = worker.endings.length;
    await send(project.documents[1]!);
    const stepping = worker.settled();
    await held.asked;
    await worker.ended(ended + 3);
    assert.equal(await runner.pass(), 1);
    held.release();
    await stepping;
    await worker.settled();
    assert.deepEqual(await naming(w, [hers!]), [], 'nothing of hers in the archives or the state');
    assert.deepEqual((await classesOf(w)).filter(([e, r]) => e === hers || r === hers), [], 'nor in the classes');
    const nodes = (await archivesOf(w)).nodes.map((n) => n.id);
    assert.deepEqual([nodes.includes(hers!), nodes.includes(holt!), nodes.includes(dana!)], [false, false, true],
        'the other\'s node computed again; neither hers nor her surname\'s, which the page\'s coreference writes under her tag');
});

test('every sequence has its base, and the base no sequence left', { skip: RECORD === undefined ? false : 'recording' }, () => {
    assert.deepEqual(Object.keys(base).sort(), SEQUENCES.map((s) => s.kind).sort());
});

test.after(async () => {
    if (RECORD !== undefined) writeFileSync(RECORD, baseText(Object.fromEntries(Object.entries(recorded).map(([kind, orders]) => [kind, baseOf({ orders }).orders]))));
    await recording?.write();
});
