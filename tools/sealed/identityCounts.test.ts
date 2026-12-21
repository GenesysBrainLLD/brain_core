// What the core may count of a name, through the product, in two worlds that agree in what the core reads of them -- the same documents'
// words but the names, the same names' types, places and tags' count, the same judge's answers -- and differ in what their names write:
// one word against three, initials against a first name, a middle name, a hyphen, words under three letters, an acronym its text defines
// against letters no text defines. Through a write, the identity step and the operations on the classes, each class holds as many name
// keys (services/masker/src/identity/names.ts), each person as many ml1_ pairs on each passage (services/masker/src/tags/mentionLookup.ts),
// and the masker's lines count the same, her erasure's among them, but the judge's work, which reads the names by design. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeClasses, type ClassesOperation } from '../../services/core/src/repositories/identityClasses.ts';
import { sessionProof } from '../../services/core/src/repositories/testing/classesWorld.ts';
import type { NameType } from '../../services/masker/src/entities.ts';
import { CLASS_KEYS } from '../../services/masker/src/identity/names.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { sourceDocOf } from '../identity-bench/drive.ts';
import { confirmedErasure } from './testing/erasures.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

/** A world's names, each the same slot's in the other world. */
type Names = { readonly long: string; readonly short: string; readonly p1: string; readonly p2: string; readonly p3: string; readonly p4: string; readonly p5: string };
const ONE: Names = { long: 'Bureau for Coastal Surveys', short: 'BCS', p1: 'Orrin Halvey', p2: 'J. Moss', p3: 'Wren Ostby-Kole', p4: 'Bo Yu', p5: 'Madonna' };
const OTHER: Names = { long: 'Bureau for Coastal Surveys', short: 'BQS', p1: 'Orrin Abelard Halvey', p2: 'Kate Moss', p3: 'Wren Ostby', p4: 'Alberto Lindqvist', p5: 'Mary Ann Brandt' };
const texts = (n: Names) => [`The ${n.long} (${n.short}) wrote to ${n.p1} on Monday.`, `${n.p2} and ${n.p3} signed; ${n.p4} copied, and ${n.p5} chaired.`];
const typed = (n: Names): ReadonlyArray<readonly [string, NameType]> =>
    [[n.long, 'ORGANIZATION'], [n.short, 'ORGANIZATION'], ...[n.p1, n.p2, n.p3, n.p4, n.p5].map((p) => [p, 'PERSON'] as const)];

/** The counts of the step's line that are the judge's work: which pairs it reads, and how, follows what the names write by design. */
const JUDGE_WORK = ['proposed', 'candidates', 'pairs', 'closure', 'rounds', 'passes', 'cached', 'modelMs'];

/** The counts of a line left out: the identity step's judge's work. */
const left = (line: Record<string, unknown>, k: string) => line.call === 'identity_step' && JUDGE_WORK.includes(k);

/** What the core may count of a world: its keys a class past its nodes' own, its pairs a person on each passage, and the masker's lines but their times and traces. */
async function counted(w: SealedWorld) {
    // A call's line is written once it has answered: the lines read once none has come for 100 ms, whatever else the machine runs.
    for (let quiet = 0, seen = -1; quiet < 10; quiet = w.maskerLines.length === seen ? quiet + 1 : 0) {
        seen = w.maskerLines.length;
        await new Promise((resolve) => { setTimeout(resolve, 10); });
    }
    const g = (await w.h.scratch.sql<Array<{ g: number }>>`SELECT max(generation)::int AS g FROM core.identity_generations WHERE project_id = ${PROJECT}`)[0]!.g;
    // A class's keys but one a node, its root and each identity it roots.
    const keys = await w.h.scratch.sql<Array<{ n: number }>>`SELECT (count(*) - 1 - (SELECT count(*) FROM core.identity_roots m WHERE m.project_id = ${PROJECT}
        AND m.generation = ${g} AND m.root_id = n.entity_id))::int AS n FROM core.identity_names n
        WHERE n.project_id = ${PROJECT} AND n.generation = ${g} GROUP BY n.entity_id ORDER BY 1`;
    // Every generation kept, each class's rows and those of them that name a root: a key named by another identity would tell its name's.
    const kept = await w.h.scratch.sql<Array<{ g: number; n: number; rooted: number }>>`SELECT n.generation::int AS g, count(*)::int AS n,
        (count(*) FILTER (WHERE r.root_id IS NULL))::int AS rooted FROM core.identity_names n
        LEFT JOIN core.identity_roots r ON r.project_id = n.project_id AND r.generation = n.generation AND r.entity_id = n.entity_id
        WHERE n.project_id = ${PROJECT} GROUP BY n.generation, COALESCE(r.root_id, n.entity_id) ORDER BY 1, 2, 3`;
    const pairs = await w.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.passages p, pg_catalog.jsonb_array_elements(p.mention_lookup) l
        WHERE p.project_id = ${PROJECT} GROUP BY p.document_id, p.ordinal, l ->> 'anchor' ORDER BY 1`;
    const lines = w.maskerLines.join('').split('\n').filter((l) => l.includes('masker_call_answered') && !l.includes('"identity_archives"')).map((l) => {
        const line = JSON.parse(l) as Record<string, unknown>;
        return JSON.stringify(Object.fromEntries(Object.entries(line).filter(([k]) => !['durationMs', 'budgetMs', 'timestamp', 'logging.googleapis.com/trace'].includes(k)
            && !left(line, k))));
    }).sort();
    return { keys: keys.map((r) => r.n), kept: kept.map((r) => `${r.g}:${r.n}:${r.rooted}`), pairs: pairs.map((r) => r.n), lines };
}

async function world(t: TestContext, n: Names): Promise<{ readonly w: SealedWorld; readonly at: Array<Awaited<ReturnType<typeof counted>>> }> {
    // The same classes in both worlds: the organization's long name and its letters one, by its text's definition or by the judge's
    // reading where no text defines them; every other pair read apart.
    const both = (text: string) => text.includes(n.long) && new RegExp(`^Name [12]: ${n.short}$`, 'mu').test(text);
    const w = await sealedWorld(t, { double: { names: typed(n).map(([surface, type]) => ({ surface, category: type === 'PERSON' ? 'person' : 'organization' })) },
        judge: judgeDouble({ score: (text) => (both(text) ? 0.9 : 0.1), reply: (text) => (text.includes(n.long) ? '{"groups": [[1, 2]]}' : '{"groups": []}') }) });
    const session = await w.signIn();
    const worker = await w.worker(t);
    const at: Array<Awaited<ReturnType<typeof counted>>> = [];
    for (const [d, text] of texts(n).entries()) {
        const provenance = { sourceDoc: sourceDocOf('counts', `d${d}`), pageNumber: '1', docType: 'pdf', pages: '1', version: '1'.repeat(32) };
        assert.equal((await w.ingest(session, text, { provenance })).status, 202);
        await worker.settled();
    }
    // The documents' step served, the worker stops: no step an operation asks publishes a generation behind the points' reads of theirs.
    await worker.close();
    at.push(await counted(w));
    const id = (form: string) => w.identityOfName(typed(n).find(([f]) => f === form)![1], form);
    const proof = await sessionProof(w.h.scratch, 'owner', 'admin', w.h.clock.now());
    const operations: ClassesOperation[] = [
        { kind: 'link', pair: [id(n.p2), id(n.p3)], type: null }, { kind: 'link', pair: [id(n.p4), id(n.long)], type: 'PERSON' }, { kind: 'veto', pair: [id(n.p2), id(n.p3)] },
    ];
    for (const [k, operation] of operations.entries()) {
        const digest = createHash('sha256').update(`TEST counts ${k}`).digest('hex');
        await writeClasses(w.h.database.db, w.channel, proof, PROJECT, operation, { keyDigest: digest, fingerprint: digest, generation: null }, w.h.clock.now());
        at.push(await counted(w));
    }
    const { runner } = await confirmedErasure(t, w, [id(n.p1)]);
    await runner.pass();
    at.push(await counted(w));
    return { w, at };
}

test('@lesson two worlds that differ in what their names write alone: as many keys a class, as many pairs a person on each passage, the same lines, at each point', { timeout: 180_000 }, async (t) => {
    // @lesson -- red with a class's keys or a person's pairs counted by what its names write: a middle name, a short first name, a defined
    // acronym, each another count of rows the core reads.
    const [one, other] = [await world(t, ONE), await world(t, OTHER)];
    assert.equal(one.at.length, 5, 'the control: after the write and its step, three operations, an erasure');
    assert.deepEqual(one.at.map((a) => a.keys.length), other.at.map((a) => a.keys.length), 'the control: as many classes in both worlds, at each point');
    for (const [k, point] of ['the step', 'a link', 'a link naming a type', 'a veto', 'an erasure'].entries()) {
        assert.ok(one.at[k]!.keys.every((n) => n === CLASS_KEYS) && other.at[k]!.keys.every((n) => n === CLASS_KEYS), `${point}: as many keys every class`);
        assert.deepEqual(one.at[k]!.kept, other.at[k]!.kept, `${point}: as many rows a class in every generation kept, each its root's`);
        assert.ok(one.at[k]!.kept.every((c) => c.split(':')[1] === c.split(':')[2]), `${point}: every row its class's root's`);
        assert.ok([...one.at[k]!.pairs, ...other.at[k]!.pairs].every((n) => n === 2), `${point}: two pairs every person on each passage`);
        assert.deepEqual(one.at[k]!.lines, other.at[k]!.lines, `${point}: the masker's lines count the same`);
    }
});
