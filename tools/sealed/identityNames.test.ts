// The keys a generation publishes of its classes' names (services/masker/src/identity/names.ts) through the product: documents written
// by the client, the step run by the worker on the masker's own server, each operation on the classes by the core's statements and the
// masker's call, a person's erasure by its runner. After the step and after each operation -- a link, a type's change, a veto, an unmerge,
// its removal -- the newest generation holds the keys the step's rule gives of its classes, read again here of the texts written, as many
// a class; after her erasure no row names her in any generation kept, and the generation it publishes holds every other class's keys.
// Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { writeClasses, type ClassesOperation } from '../../services/core/src/repositories/identityClasses.ts';
import { readIdentityInputs } from '../../services/core/src/repositories/identityInputs.ts';
import { sessionProof } from '../../services/core/src/repositories/testing/classesWorld.ts';
import type { NameType } from '../../services/masker/src/entities.ts';
import { CLASS_KEYS, nameKey, publishedNames, shapeOf } from '../../services/masker/src/identity/names.ts';
import { nodeViews } from '../../services/masker/src/identity/nodes.ts';
import type { RebuiltPage } from '../../services/masker/src/identity/pages.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { forgetTagKeys } from '../../services/masker/src/tags/keys.ts';
import { canonicalName } from '../../services/masker/src/tags/normalize.ts';
import { sourceDocOf } from '../identity-bench/drive.ts';
import { confirmedErasure } from './testing/erasures.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import { NO_ITEMS, type QuestionMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import { MaskerRefused } from '../../services/core/src/masker/channel.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { PROPOSAL_QUESTION_UNITS } from '../../services/masker/src/identity/proposals.ts';

const [P, O] = ['PERSON', 'ORGANIZATION'] as const;
/** Two documents of one page each, and the names the model reads there: one defines an organization's letters, two name one person. */
const DOCUMENTS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, NameType]>]> = [
    ['The Department for Harbour and Tides (DHT) wrote to Orrin Halvey about the claim.', [['Department for Harbour and Tides', O], ['DHT', O], ['Orrin Halvey', P]]],
    ['O. Halvey replied. Kate Moss and Ines Varga signed, and Wren Ostby-Kole copied the Department for Harbour and Tides.',
        [['O. Halvey', P], ['Kate Moss', P], ['Ines Varga', P], ['Wren Ostby-Kole', P], ['Department for Harbour and Tides', O]]],
];
const NAMES = [...new Map(DOCUMENTS.flatMap(([, names]) => names).map(([form, type]) => [form, type])).entries()];

/** The judge: Orrin Halvey and O. Halvey one person, every other pair two; each page's proposer groups every name it writes. */
const halvey = (text: string) => /^Name [12]: Orrin Halvey$/mu.test(text) && /^Name [12]: O\. Halvey$/mu.test(text);
const judge = () => judgeDouble({ score: (text) => (halvey(text) ? 0.9 : 0.1), reply: (text) => `{"groups": [[${[...text.matchAll(/^\d+\. /gmu)].map((_, i) => i + 1).join(', ')}]]}` });

/** The newest generation's classes, each identity by its root, and its name keys. */
async function newest(w: SealedWorld): Promise<{ readonly generation: number; readonly roots: Map<string, string>; readonly names: Array<{ key: string; entity: string }> }> {
    const [g] = await w.h.scratch.sql<Array<{ g: number }>>`SELECT max(generation)::int AS g FROM core.identity_generations WHERE project_id = ${PROJECT}`;
    const roots = await w.h.scratch.sql<Array<{ e: string; r: string }>>`SELECT entity_id AS e, root_id AS r FROM core.identity_roots WHERE project_id = ${PROJECT} AND generation = ${g!.g}`;
    const names = await w.h.scratch.sql<Array<{ key: string; entity: string }>>`SELECT key, entity_id AS entity FROM core.identity_names
        WHERE project_id = ${PROJECT} AND generation = ${g!.g} ORDER BY key`;
    return { generation: g!.g, roots: new Map(roots.map((r) => [r.e, r.r])), names: [...names] };
}

/**
 * The keys the step's rule gives of a generation's classes, read again here of the documents' texts: each node's shape of the forms
 * written and the canonicals of the names, under the world's root; the nodes `without` left out.
 */
async function expected(w: SealedWorld, generation: number, roots: ReadonlyMap<string, string>, without: ReadonlySet<string> = new Set()) {
    const canonicals = new Map(NAMES.map(([form, type]) => [w.identityOfName(type, form), canonicalName(form, type)]));
    const pages: RebuiltPage[] = DOCUMENTS.map(([text, names], d) => {
        const document = `doc_${String(d).padStart(32, '0')}`;
        const mentions = names.flatMap(([form, type]) => [...text.matchAll(new RegExp(form.replace(/[.]/gu, '\\.'), 'gu'))].map((m) => ({
            id: w.identityOfName(type, form), document, page: 1, start: m.index, end: m.index + form.length, surface: form, detected: type }))).sort((x, y) => x.start - y.start);
        return { document, version: 1, page: 1, write: String(d).repeat(16), text, passages: [{ ordinal: 1, start: 0, end: text.length }], mentions,
            surfaces: new Map(names.map(([form, type]) => [w.identityOfName(type, form), [form]])), short: new Map(),
            proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
    });
    const views = await nodeViews(pages);
    const shapes = new Map([...views.values()].map((v) => [v.id, shapeOf(canonicals.get(v.id)!, v.type, v.forms)] as const));
    const keys = w.rootKeys();
    try {
        return await publishedNames(keys, generation, [...views.values()].filter((v) => !without.has(v.id)).map((v) => ({ id: v.id, type: v.type, shape: shapes.get(v.id)! })),
            canonicals, (id) => roots.get(id) ?? id);
    } finally {
        forgetTagKeys(keys);
    }
}

/** Each class of the nodes present holds CLASS_KEYS keys past its nodes' own, one a node: its root and each identity it roots. */
function counted(names: ReadonlyArray<{ readonly entity: string }>, roots: ReadonlyMap<string, string>): number[] {
    const by = new Map<string, number>();
    for (const n of names) by.set(roots.get(n.entity) ?? n.entity, (by.get(roots.get(n.entity) ?? n.entity) ?? 0) + 1);
    for (const root of roots.values()) by.set(root, (by.get(root) ?? 0) - 1);
    return [...new Set([...by.values()].map((n) => n - 1))];
}

async function written(t: TestContext): Promise<SealedWorld> {
    const asked = [...NAMES, ['Mr Halvey', P] as const];
    const w = await sealedWorld(t, { double: { names: asked.map(([surface, type]) => ({ surface, category: type === P ? 'person' : 'organization' })) }, judge: judge() });
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const [d, [text]] of DOCUMENTS.entries()) {
        const provenance = { sourceDoc: sourceDocOf('names', `d${d}`), pageNumber: '1', docType: 'pdf', pages: '1', version: '1'.repeat(32) };
        assert.equal((await w.ingest(session, text, { provenance })).status, 202);
        await worker.settled();
    }
    // The documents' step served, the worker stops: no step an operation asks publishes a generation behind a lesson's read of its own.
    await worker.close();
    return w;
}

test('@lesson after the step and after each operation on the classes, the newest generation holds the keys the step\'s rule gives of its classes, as many a class', { timeout: 120_000 }, async (t) => {
    // @lesson -- red with an operation's generation holding the step's keys, or none: a class it makes or parts publishes what it no longer is.
    const w = await written(t);
    const id = (form: string) => w.identityOfName(NAMES.find(([f]) => f === form)![1], form);
    const after = await newest(w);
    assert.deepEqual(after.names, await expected(w, after.generation, after.roots), 'the step\'s generation');
    assert.equal(after.roots.get(id('O. Halvey')) ?? id('O. Halvey'), after.roots.get(id('Orrin Halvey')) ?? id('Orrin Halvey'), 'the control: one class of the judge\'s');
    const proof = await sessionProof(w.h.scratch, 'owner', 'admin', w.h.clock.now());
    let n = 0;
    const operate = async (operation: ClassesOperation) => {
        n += 1;
        const digest = createHash('sha256').update(`TEST operation ${n}`).digest('hex');
        return writeClasses(w.h.database.db, w.channel, proof, PROJECT, operation, { keyDigest: digest, fingerprint: digest, generation: null }, w.h.clock.now());
    };
    const operations: ReadonlyArray<readonly [string, ClassesOperation]> = [
        ['a link', { kind: 'link', pair: [id('Kate Moss'), id('Ines Varga')], type: null }],
        ['a link across two types', { kind: 'link', pair: [id('Wren Ostby-Kole'), id('Department for Harbour and Tides')], type: 'ORGANIZATION' }],
        ['a type\'s change', { kind: 'link', pair: [id('Wren Ostby-Kole'), id('Department for Harbour and Tides')], type: 'PERSON' }],
        ['a veto', { kind: 'veto', pair: [id('Orrin Halvey'), id('O. Halvey')] }],
        ['an unmerge', { kind: 'unmerge', members: [id('Ines Varga')] }],
    ];
    for (const [name, operation] of operations) {
        const answer = await operate(operation);
        const now = await newest(w);
        assert.equal(now.generation, answer.generation, name);
        assert.deepEqual(now.names, await expected(w, now.generation, now.roots), name);
        assert.deepEqual(counted(now.names, now.roots), [CLASS_KEYS], `${name}: as many keys a class`);
    }
    const unmerged = (await newest(w)).generation;
    await operate({ kind: 'removal', unmerge: unmerged });
    const removed = await newest(w);
    assert.deepEqual(removed.names, await expected(w, removed.generation, removed.roots), 'its removal');
    assert.notDeepEqual(removed.names, after.names, 'the control: the operations moved the keys');
});

test('@lesson after a person\'s erasure no row names her in any generation kept, and the generation it publishes holds every other class\'s keys', { timeout: 120_000 }, async (t) => {
    // @lesson -- red with her keys kept in an older generation, or the erasure's generation publishing none: a question reaches her class
    // by a key her name gave, or no one by any key until the next step.
    const w = await written(t);
    const hers = [w.identityOfName(P, 'Orrin Halvey'), w.identityOfName(P, 'O. Halvey')];
    const named = async () => (await w.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.identity_names WHERE project_id = ${PROJECT}
        AND entity_id = ANY(${hers})`)[0]!.n;
    assert.ok(await named() > 0, 'the control: the step\'s keys name her');
    const { runner } = await confirmedErasure(t, w, hers);
    assert.ok(await runner.pass() >= 1);
    assert.equal(await named(), 0, 'no row names her, in any generation kept');
    const [g] = await w.h.scratch.sql<Array<{ g: number }>>`SELECT max(generation)::int AS g FROM core.identity_generations WHERE project_id = ${PROJECT}
        AND inputs_fingerprint IS NULL`;
    const roots = await w.h.scratch.sql<Array<{ e: string; r: string }>>`SELECT entity_id AS e, root_id AS r FROM core.identity_roots WHERE project_id = ${PROJECT} AND generation = ${g!.g}`;
    const names = await w.h.scratch.sql<Array<{ key: string; entity: string }>>`SELECT key, entity_id AS entity FROM core.identity_names
        WHERE project_id = ${PROJECT} AND generation = ${g!.g} ORDER BY key`;
    const classes = new Map(roots.map((r) => [r.e, r.r]));
    assert.deepEqual([...names], await expected(w, g!.g, classes, new Set(hers)), 'the erasure\'s generation: every other class\'s keys');
    assert.deepEqual(counted(names, classes), [CLASS_KEYS]);
});

test('@lesson an erasure of an identity whose class another identity roots takes that class\'s keys from every generation kept before it', { timeout: 120_000 }, async (t) => {
    // @lesson -- red with the keys of her class kept where its root stays (identityClasses.ts, eraseIdentities), or taken from the newest
    // generation alone: every key a class publishes names its root, so that a key her name gave stands in an older generation under the
    // other's id, and reaches the other there.
    const w = await written(t);
    const [root, hers] = [w.identityOfName(P, 'Orrin Halvey'), w.identityOfName(P, 'O. Halvey')].sort() as [string, string];
    // An operation on other classes: a second generation kept, which holds her class too.
    const digest = createHash('sha256').update('TEST another generation').digest('hex');
    await writeClasses(w.h.database.db, w.channel, await sessionProof(w.h.scratch, 'owner', 'admin', w.h.clock.now()), PROJECT,
        { kind: 'link', pair: [w.identityOfName(P, 'Kate Moss'), w.identityOfName(P, 'Ines Varga')], type: null }, { keyDigest: digest, fingerprint: digest, generation: null },
        w.h.clock.now());
    // The generations where her class is the root's, and the rows there that name it.
    const joined = (await w.h.scratch.sql<Array<{ g: number }>>`SELECT generation::int AS g FROM core.identity_roots WHERE project_id = ${PROJECT}
        AND entity_id = ${hers} AND root_id = ${root}`).map((r) => r.g);
    const rows = async () => (await w.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.identity_names
        WHERE project_id = ${PROJECT} AND entity_id = ${root} AND generation = ANY(${joined})`)[0]!.n;
    // The other classes' keys in those generations, which her erasure leaves.
    const others = async () => (await w.h.scratch.sql<Array<{ key: string }>>`SELECT key FROM core.identity_names WHERE project_id = ${PROJECT}
        AND entity_id <> ${root} AND generation = ANY(${joined}) ORDER BY key`).map((r) => r.key);
    const [last, before] = [(await newest(w)).generation, await others()];
    assert.ok(joined.length >= 2 && await rows() > 0 && before.length > 0, 'the control: two generations\' keys of her class, each named by its root, and others\'');
    const { runner } = await confirmedErasure(t, w, [hers]);
    assert.ok(await runner.pass() >= 1);
    const erased = await newest(w);
    assert.ok(erased.generation > last, 'the control: the erasure\'s generation');
    assert.deepEqual([await rows(), await others()], [0, before], 'none of her class\'s keys in a generation kept before it, every other class\'s');
    assert.deepEqual(erased.names, await expected(w, erased.generation, erased.roots, new Set([hers])), 'the erasure\'s generation: the root\'s keys, a class of its own');
});

test('@lesson an operation reads the name identities\' values only where the newest generation holds a state, which its keys are computed of', { timeout: 120_000 }, async (t) => {
    // @lesson -- red with the values read whatever the state (identityInputs.ts): a project whose classes are the manual links' alone would
    // read every name's value, and send it, at each operation, for keys no class publishes.
    const w = await written(t);
    const read = async () => (await readIdentityInputs(w.h.database.db, PROJECT, [])).identities.length;
    assert.ok(await read() > 0, 'the control: the step\'s generation holds a state');
    await w.h.scratch.sql`UPDATE core.identity_generations SET state = NULL WHERE project_id = ${PROJECT}`;
    assert.equal(await read(), 0);
});

test('@lesson a question\'s partial name reaches the search\'s one statement through the core\'s route by the key the masker sends, which the generation publishes for its class', { timeout: 120_000 }, async (t) => {
    // @lesson -- red with the route's search built without the answer's keys (services/core/src/http/searchRoute.ts): "Mr Halvey", an
    // identity of its own, reaches no document's Orrin Halvey.
    const w = await written(t);
    const session = await w.signIn();
    let answer: QuestionMaskAnswer | null = null;
    w.hooks.onQuestion = (_request, answered) => { answer = answered; };
    const replyKey = await generateReplyKey();
    const envelope = await w.seal(session.bearer, { question: 'What did Mr Halvey say?', spaces: [SPACE] }, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    w.h.log.clear();
    assert.equal((await w.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null })).status, 200);
    const now = await newest(w);
    const keys = w.rootKeys();
    const key = nameKey(keys, now.generation, 'P|s|halvey');
    forgetTagKeys(keys);
    assert.deepEqual((answer as QuestionMaskAnswer | null)?.nameKeys.map((k) => k.key), [key], 'the masker\'s key of the surname it writes, under the generation it reads');
    const halvey = now.names.find((n) => n.key === key);
    assert.ok(halvey !== undefined && (now.roots.get(halvey.entity) ?? halvey.entity) === (now.roots.get(w.identityOfName(P, 'Orrin Halvey')) ?? w.identityOfName(P, 'Orrin Halvey')),
        'the generation publishes it for Orrin Halvey\'s class');
    const searches = w.h.log.logged().filter(({ statement }) => /bm25/u.test(statement));
    assert.deepEqual([searches.length, searches.every(({ statement, detail }) => /identity_names/u.test(statement) && detail.includes(key))], [1, true]);
});

test('@lesson an operation whose identities pass what one call carries sends them in parts before its call, under a lease of its own, and publishes the same keys; its lease put down, it is refused', { timeout: 120_000 }, async (t) => {
    // @lesson -- red with the identities sent whole whatever their bytes (identityClasses.ts, classesCalled): past what the masker reads of a
    // call, a project's every operation, its erasures among them, is refused, and nothing publishes its keys.
    const w = await written(t);
    const proof = await sessionProof(w.h.scratch, 'owner', 'admin', w.h.clock.now());
    const pair: [string, string] = [w.identityOfName(P, 'Kate Moss'), w.identityOfName(P, 'Ines Varga')];
    const asked = (n: number) => ({ keyDigest: createHash('sha256').update(`TEST parts ${n}`).digest('hex'), fingerprint: createHash('sha256').update(`TEST parts ${n}`).digest('hex'), generation: null });
    const staged: number[] = [];
    const named: unknown[] = [];
    const seen = { ...w.channel,
        identityStage: async (...args: Parameters<typeof w.channel.identityStage>) => { staged.push(args[0].part); return w.channel.identityStage(...args); },
        identityClasses: async (...args: Parameters<typeof w.channel.identityClasses>) => { named.push(args[0].staged); return w.channel.identityClasses(...args); } };
    const answer = await writeClasses(w.h.database.db, seen, proof, PROJECT, { kind: 'link', pair, type: null }, asked(1), w.h.clock.now(), undefined, 4_000, 1_000);
    const now = await newest(w);
    assert.equal(now.generation, answer.generation);
    assert.deepEqual(now.names, await expected(w, now.generation, now.roots), 'the keys the whole call would publish');
    assert.ok(staged.length >= 3 && staged.every((part, k) => part === k), `the lease's registration and its parts in order: ${staged.join(', ')}`);
    assert.deepEqual(named.map((x) => (x as { parts: number } | null)?.parts), [staged.length - 1], 'the call names its parts');
    // A lease another registers between two parts puts this one's down: the next part is refused, and nothing is written.
    let sent = 0;
    const between = { ...w.channel, identityStage: async (...args: Parameters<typeof w.channel.identityStage>) => {
        if (++sent === 2) await w.channel.identityStage({ ...args[0], slice: randomUUID(), part: 0, ...NO_ITEMS }, args[1]);
        return w.channel.identityStage(...args);
    } };
    await assert.rejects(writeClasses(w.h.database.db, between, proof, PROJECT, { kind: 'veto', pair }, asked(2), w.h.clock.now(), undefined, 4_000, 1_000),
        (error: unknown) => error instanceof MaskerRefused && error.refusal === 'step_parts_missing');
    assert.equal((await newest(w)).generation, now.generation, 'no generation published');
    // A lease another registers after the last part: the call naming the parts is refused, and nothing is written.
    const before = { ...w.channel, identityClasses: async (...args: Parameters<typeof w.channel.identityClasses>) => {
        await w.channel.identityStage({ workspace: args[0].workspace, slice: randomUUID(), part: 0, ...NO_ITEMS }, args[1]);
        return w.channel.identityClasses(...args);
    } };
    await assert.rejects(writeClasses(w.h.database.db, before, proof, PROJECT, { kind: 'veto', pair }, asked(3), w.h.clock.now(), undefined, 4_000, 1_000),
        (error: unknown) => error instanceof MaskerRefused && error.refusal === 'step_parts_missing');
    assert.equal((await newest(w)).generation, now.generation, 'no generation published by the call either');
});
