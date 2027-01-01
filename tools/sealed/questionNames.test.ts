// A question's and a turn's word of a person's name the project wrote whole, on the real path: the core's routes and the masker's real
// server, the worker beside them. A write names the person whole; a search's question and a chat's turn name one word of the name alone,
// which the model reads not, in a script with capitals or with none -- masked as a person of its own by the keys of its name's words the
// write proposed and the core handed back (core.entity_identity.word_keys). And a shop that a statement's line names, read there by its own words
// alone, before or after a contract says what it is; its two tags, of one id, read in clear, and shown a release's model, where the project lets out
// both what a tag says and what the contract does. Every name is invented. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import type { QuestionMaskAnswer, TurnMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import { chatWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import type { NerPort, NerSpan } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { TAG_TYPE, type Reading } from '../../services/masker/src/categories.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { KNOWN_IDENTITIES_BOUND } from '../../services/core/src/repositories/sealedIngestFacts.ts';
import { standingIn } from '../../services/core/src/repositories/testing/columnScan.ts';
import { confirmedErasure } from './testing/erasures.ts';
import { PROJECT, SPACE, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';

// @lesson -- red with a write's identities proposed with no keys of its persons' words, the core keeping or handing none, or a question's
// or a turn's words read by the model alone: "Resi", "نور" and "明" after "Resi Huber", "نور حسن" and "李明" sent in clear, no anchor;
// red with one attributed to the person, a link no word alone makes.
test('@lesson a question\'s and a turn\'s word of a person\'s name the project wrote whole is masked as a person of its own, in any script, read by the model or not', { timeout: 120_000 }, async (t) => {
    const names = ['Resi Huber', 'نور حسن', '李明'];
    const world = await sealedWorld(t, { ner: nerDouble({ names: names.map((surface) => ({ surface, category: 'person' as const })) }) });
    const session = await world.signIn();
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, 'Resi Huber signed the lease with نور حسن and 李明 on Monday.')).status, 202);
    await worker.settled();
    await worker.atRest();
    const tag = (name: string) => `[PERSON_${world.identityOfName('PERSON', name)}]`;
    let question: QuestionMaskAnswer | null = null;
    world.hooks.onQuestion = (_request, answer) => { question = answer; };
    for (const [asked, word, name] of [['Wer hat Resi besucht?', 'Resi', 'Resi Huber'], ['هل وصلت نور اليوم؟', 'نور', 'نور حسن'], ['明来了吗？', '明', '李明']] as const) {
        await world.searched(session, { question: asked, spaces: [SPACE] });
        const answer = question as QuestionMaskAnswer | null;
        const own = `[PERSON_${world.identityOfName('PERSON', word)}]`;
        assert.deepEqual([answer?.masked, answer?.anchors], [asked.replace(word, own), [own]], `${asked}, not ${tag(name)}`);
    }
    let turn: TurnMaskAnswer | null = null;
    world.hooks.onTurn = (_request, answer) => { turn = answer; };
    const conversationId = await world.conversation(session);
    await world.chatted(session, conversationId, { text: 'Wer hat Resi besucht?' }, { want: 'answer' });
    assert.match((turn as TurnMaskAnswer | null)?.question.masked ?? '', /^Wer hat \[PERSON_[0-9a-f]{16}\] besucht\?$/u, 'a turn masks it, its conversation alone binding it');
});

const SHOP = 'ZORVANE';
/** A model that takes a shop beside CARD for the card's name, reads the shop's words alone as one kind, a person's unless said, and in a sentence as another, a company's. */
const cards = (alone: Reading = 'person', inContext: Reading = 'organization'): NerPort => ({ ...nerDouble(), detect: async (texts) => texts.map((text) => [...text.matchAll(/ZORVANE/gu)].map(({ index: at }): NerSpan => {
    const category = text === SHOP ? alone : text.startsWith('CARD ', at - 5) ? 'card' : inContext;
    return { start: at, end: at + SHOP.length, type: TAG_TYPE[category], category, score: 0.9 };
})) });

// @lesson -- red with a card's reading claimed whole (calls/ingestMask.ts, sealedIdentities; maskedIngest.ts, proposed): the bank's line says for good that
// the shop is a person, in the contract too; red with a name in the registry under another type than a row's found by no question (nameTags.ts); red with
// a turn told no type of a name that its asker's view alone shows (vocabularySummary.ts, `types`): it goes to the core, and to the answering model, in clear.
test('@lesson a shop that a statement\'s line names first is what a contract says it is: hidden in both, its question finds both, and a chat may ask after it before any contract names it', { timeout: 120_000 }, async (t) => {
    const world = await sealedWorld(t, { ner: cards() });
    const session = await world.signIn();
    const worker = await world.worker(t);
    const id = world.identityOfName('ORGANIZATION', SHOP);
    const registered = async () => (await world.h.scratch.sql<Array<{ of: string }>>`SELECT entity_type || ' ' || type_version || ' ' || parts_only AS of FROM core.entity_identity
        WHERE project_id = ${PROJECT} AND entity_id = ${id}`).map((row) => row.of);
    assert.equal((await world.ingest(session, `Statement of March. BY CARD ${SHOP} 9.50.`, { publishToSpace: true })).status, 202);
    await worker.ended(3);
    assert.deepEqual(await registered(), ['PERSON 1 true'], 'by its words alone');
    // A turn that names it: how its question asks, and what the masker was told of it, by the project's own names and by the letter beside its id.
    const turned = async () => {
        let told: readonly unknown[] = [];
        world.hooks.onTurn = (request, answer) => { told = [answer.question.masked, request.knownIdentities.filter((k) => k.id === id).map((k) => k.type), request.vocabulary.types[request.vocabulary.ids.indexOf(id)]]; };
        await world.chatted(session, await world.conversation(session), { text: `What did ${SHOP} sell?` }, { want: 'rows' });
        return told;
    };
    assert.deepEqual(await turned(), [`What did [ORGANIZATION_${id}] sell?`, [], 'P'], 'told by its asker\'s view alone, and read by its own context');
    assert.equal((await world.ingest(session, `${SHOP} sells quills and pays its rent.`, { publishToSpace: true })).status, 202);
    await worker.ended(6);
    assert.deepEqual(await registered(), ['ORGANIZATION 2 false'], 'by the first context');
    assert.deepEqual(await turned(), [`What did [ORGANIZATION_${id}] sell?`, ['ORGANIZATION'], 'O'], 'told by the project\'s names too');
    const { result } = await world.searched(session, { question: `Did ${SHOP} sell quills by card?`, spaces: [SPACE] }, 'masked');
    const texts = (result as { readonly data: ReadonlyArray<{ readonly text: string }> }).data.map((row) => row.text).sort();
    assert.deepEqual(texts, [`Statement of March. BY CARD [PERSON_${id}] 9.50.`, `[ORGANIZATION_${id}] sells quills and pays its rent.`]);
    assert.deepEqual(await world.holding(SHOP), [], 'nothing in clear in the core');
});

/** `most` names more of the project, each in more of its Space's texts than any other, and newer: what a call's names are chosen among. */
const crowded = async (world: SealedWorld, most: number) => {
    const { sql } = world.h.scratch, id = sql`pg_catalog.lpad(pg_catalog.to_hex(n), 16, '0')`;
    await sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) SELECT ${PROJECT}, ${id}, 'name', 'LOCATION', pg_catalog.repeat(${id}, 4)
        FROM pg_catalog.generate_series(1, ${most}::int) AS n`;
    const parts = await sql`INSERT INTO core.vocabulary_counts (project_id, kind, space_id, owner_kind, owner_id, value, units) SELECT p.project_id, p.kind, p.space_id, p.owner_kind, p.owner_id, ${id}, 9
        FROM core.vocabulary_parts p, pg_catalog.generate_series(1, ${most}::int) AS n WHERE p.project_id = ${PROJECT} AND p.kind = 'space'`;
    assert.equal(parts.count, most, 'the control: one part, the Space\'s');
    await sql`UPDATE core.vocabulary_parts SET generation = pg_catalog.nextval('core.vocabulary_generations') WHERE project_id = ${PROJECT}`;
};

// @lesson -- red with the type of a name told where it is among those handed with their words alone (services/core/src/repositories/vocabularySummary.ts, `types`;
// services/masker/src/pipeline/heldTags.ts, storesOf): past KNOWN_IDENTITIES_BOUND names that more texts show, a rare one, which a model misses in a question, is
// asked by its word, that no row shows, and goes to the core and to the answering model in clear; red with that tag asked where the store looks for a text inside another
// (services/masker/src/calls/toolMembers.ts, `within`): it stands in the place of letters that longer words hold too.
test('@lesson a name rarer than every one that a call is handed takes its tag in a search\'s question, a turn and a tool\'s words and whole values, and finds its row; a part of a line\'s text is asked by its letters', { timeout: 120_000 }, async (t) => {
    // A model that reads the name where a page says who it is, and nowhere else.
    const world = await sealedWorld(t, { ner: { ...nerDouble(), detect: async (texts) => texts.map((text) => [...text.matchAll(/Varnholt Quay(?= signed)/gu)].map(({ index: at, 0: name }): NerSpan => (
        { start: at, end: at + name.length, type: 'ORGANIZATION', category: 'organization', score: 0.9 }))) } });
    const session = await world.signIn();
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, 'Varnholt Quay signed the lease of the depot.', { publishToSpace: true })).status, 202);
    await worker.ended(3);
    await worker.atRest();
    await crowded(world, KNOWN_IDENTITIES_BOUND + 1);
    const tag = `[ORGANIZATION_${world.identityOfName('ORGANIZATION', 'Varnholt Quay')}]`, asks = 'What did Varnholt Quay lease?', asked = `What did ${tag} lease?`;
    const seen: Array<readonly [string, unknown, boolean]> = [];
    const handed = (known: ReadonlyArray<{ readonly id: string }>) => known.some((one) => tag.endsWith(`_${one.id}]`));
    world.hooks.onQuestion = (request, answer) => { seen.push(['question', answer.masked, handed(request.knownIdentities)]); };
    world.hooks.onTurn = (request, answer) => { seen.push(['turn', answer.question.masked, handed(request.knownIdentities)]); };
    world.hooks.onTool = (request, answer) => { seen.push(['tool', answer.call, handed(request.knownIdentities)]); };
    const { result } = await world.searched(session, { question: asks, spaces: [SPACE] }, 'masked');
    assert.deepEqual((result as { readonly data: ReadonlyArray<{ readonly text: string }> }).data.map((row) => row.text), [`${tag} signed the lease of the depot.`]);
    await world.chatted(session, await world.conversation(session), { text: asks }, { want: 'rows' });
    const tool = async (name: 'record_search' | 'records', payload: Readonly<Record<string, unknown>>) => {
        const replyKey = await generateReplyKey(), target = toolTarget(name);
        const envelope = await world.seal(session.bearer, { spaces: [SPACE], ...payload }, { operation: name, idempotencyKey: undefined, replyKey: replyKey.publicJwk });
        const answer = await world.post({ bearer: session.bearer, envelope, proof: await envelopeProof(session.key, envelope, { origin: ORIGIN, target }), target, idempotencyKey: null });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
    };
    await tool('record_search', { query: asks });
    await tool('records', { type: 'table_line', where: { cell: { 'Varnholt Quay': '12' } } });
    assert.deepEqual(seen, [['question', asked, false], ['turn', asked, false], ['tool', { query: asked }, false], ['tool', { type: 'table_line', where: { cell: { [tag]: '12' } } }, false]], 'never handed among the names, asked by its tag');
    await tool('records', { type: 'table_line', where: { contains: 'varnholt quay', contains_any: ['Varnholt Quay', 'depot'], cell: { Firm: 'Varnholt Quay' } } });
    assert.deepEqual(seen.at(-1), ['tool', { type: 'table_line', where: { contains: 'varnholt quay', contains_any: ['Varnholt Quay', 'depot'], cell: { Firm: 'Varnholt Quay' } } }, false]);
    assert.deepEqual(await world.holding('Varnholt Quay'), [], 'nothing in clear in the core');
});

const FAMILIES = ['PERSON', 'ORGANIZATION', 'LOCATION'] as const;
type Shown = { readonly text?: string; readonly values?: ReadonlyArray<{ readonly tag: string; readonly value?: string; readonly reason?: string }> };
/** What stands beside the tags of the members given: each tag's value, or why it has none, once. */
const beside = (members: readonly Shown[]) => [...new Set(members.flatMap((m) => (m.values ?? []).map((v) => `${v.tag.slice(1, v.tag.indexOf('_'))} ${v.value ?? v.reason}`)))].sort();

// @lesson -- red with a name's value let out by what its tag says alone (services/masker/src/edge/render.ts, leaving), or with the core handing the masker
// none of the types its project holds (clearMaterial.ts, heldNames; `written` of each statement's texts): in a project that keeps its persons, the card's
// line says whose tag the other row keeps. Red with a name of no context yet let out by its guessed type: the line says today what the next row keeps.
test('@lesson a name under two tags of one id is read in clear, in a search\'s rows, in an answer and those beside it, in a chat\'s turn asked again and in its history, only where the project lets out both what the tag says and what a context said the name is; while no context has, only where every kind of name leaves', { timeout: 120_000 }, async (t) => {
    const world = await sealedWorld(t, { ner: cards('city', 'person') });
    const session = await world.signIn();
    const worker = await world.worker(t);
    const id = world.identityOfName('PERSON', SHOP);
    const keeping = (families: readonly string[]) => world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy)
        SELECT ${PROJECT}, f, CASE WHEN f = ANY(${[...families]}::text[]) THEN 'forbidden' ELSE 'on_request' END FROM pg_catalog.unnest(${[...FAMILIES]}::text[]) AS f
        ON CONFLICT (project_id, family) DO UPDATE SET clear_policy = EXCLUDED.clear_policy`;
    let said = '', inChat = false;
    world.model.script = (asked) => (asked.purpose === 'answer' ? { text: JSON.stringify(inChat ? chatWritten(said, [1]) : directWritten(said, [1])) } : undefined);
    const conversation = await world.conversation(session);
    // A turn of the chat, in clear, and its answer's values: asked again under its key, the same turn, rendered as its project lets it out by now.
    const turns = new Map<string, { readonly message: string; readonly idempotencyKey: string }>();
    const turn = async (text: string) => {
        inChat = true;
        const { answer, rendered, message, idempotencyKey } = await world.chatted(session, conversation, { text }, { want: 'answer', consent: 'clear', ...turns.get(text) });
        inChat = false;
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        turns.set(text, { message, idempotencyKey });
        return beside([(rendered as unknown as { readonly answer: Shown }).answer]);
    };
    const [first, then] = ['Who was paid by card in March?', 'Who was paid by card in March, and who lives by the old mill?'];
    const found = async (want: 'rows' | 'answer') => (await world.searched(session, { question: 'Who paid by card in March, and who lives by the old mill?', spaces: [SPACE], want }))
        .result as { readonly data: readonly Shown[]; readonly answer?: Shown };
    const read = async (last: string) => {
        const { data, answer } = await found('answer');
        const { rendered } = await world.history(session, conversation);
        return [beside((await found('rows')).data), beside(data), beside([answer!]), beside(rendered!.data.slice(-1)), await turn(last)];
    };
    const each = (values: readonly string[]) => [values, values, values, values, values];
    assert.equal((await world.ingest(session, `Statement of March. BY CARD ${SHOP} 9.50.`, { publishToSpace: true })).status, 202);
    await worker.ended(3);
    said = `[LOCATION_${id}] was paid by card.`;
    await turn(first);
    for (const family of FAMILIES) {
        await keeping([family]);
        assert.deepEqual(await read(first), each(['LOCATION not_output']), `of no context yet, ${family} kept`);
    }
    await keeping([]);
    assert.deepEqual(await read(first), each([`LOCATION ${SHOP}`]), 'the control: every kind of name let out');
    assert.equal((await world.ingest(session, `${SHOP} lives by the old mill and pays her rent.`, { publishToSpace: true })).status, 202);
    await worker.ended(6);
    said = `[LOCATION_${id}] was paid by card; [PERSON_${id}] lives by the old mill.`;
    await turn(then);
    for (const [kept, values] of [[[], [`LOCATION ${SHOP}`, `PERSON ${SHOP}`]], [['ORGANIZATION'], [`LOCATION ${SHOP}`, `PERSON ${SHOP}`]],
        [['PERSON'], ['LOCATION not_output', 'PERSON not_output']], [['LOCATION'], ['LOCATION not_output', `PERSON ${SHOP}`]]] as const) {
        await keeping(kept);
        assert.deepEqual(await read(then), each(values), `a person by its context, kept: ${kept.join() || 'none'}`);
    }
});

// @lesson -- red with a release's tags judged by what each says alone (clearMaterial.ts, releasedTags): the card's line shows a provider's model the name
// that the project releases to none.
test('@lesson a release shows its model no name that the project holds as a person, or as none yet, where it releases no person, whatever a row\'s tag says; released, both rows show it', { timeout: 120_000 }, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten('Noted.', [1]), json: true }));
    const world = await sealedWorld(t, { ner: cards('city', 'person'), release, relays: true });
    const session = await world.signIn();
    const worker = await world.worker(t);
    world.model.script = () => undefined;
    await releaseNames(world.h.scratch, PROJECT, ['ORGANIZATION', 'LOCATION']);
    const marked = { clear: [SHOP], pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify([SHOP]), 'utf8')) };
    const asked = async () => {
        const before = release.calls.length;
        await world.searched(session, { question: `Where does ${SHOP} live, and what was paid to her by card in March?`, spaces: [SPACE], want: 'answer', ...marked });
        return release.calls.slice(before).map(({ prompt }) => [prompt.includes(`BY CARD ${SHOP} 9.50`), prompt.includes(`${SHOP} lives by`)]);
    };
    for (const [content, stages] of [[`Statement of March. BY CARD ${SHOP} 9.50.`, 3], [`${SHOP} lives by the old mill and pays her rent.`, 6]] as const) {
        assert.equal((await world.ingest(session, content, { publishToSpace: true })).status, 202);
        await worker.ended(stages);
        assert.deepEqual(await asked(), [], `persons released to nobody, after ${content}: no name to show, no call`);
    }
    await releaseNames(world.h.scratch, PROJECT);
    assert.deepEqual(await asked(), [[true, true]], 'persons released too: the control');
});

// @lesson -- red with what a thread keeps of a release bound to its tags alone (packages/masker-wire/src/policy.ts, releasedFamiliesOf, of the core's
// answer/serve.ts and the masker's calls/releaseCall.ts, keptOf): the card's line shows its asker again a name whose other kind the project holds back.
test('@lesson a released answer that a chat keeps is opened again, in its history and in its turn asked again, only where the project lets out both what a tag it showed says and what a context said the name is; every kind of name while none has', { timeout: 120_000 }, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten('Paid on the ninth.', [1]), json: true }));
    const world = await sealedWorld(t, { ner: cards('city', 'person'), release, relays: true });
    const session = await world.signIn();
    const worker = await world.worker(t);
    world.model.script = () => undefined;
    await releaseNames(world.h.scratch, PROJECT);
    const kept = (families: readonly string[]) => world.h.scratch.sql`UPDATE core.exit_switches
        SET clear_policy = CASE WHEN family = ANY(${[...families]}::text[]) THEN 'forbidden' ELSE 'on_request' END WHERE project_id = ${PROJECT}`;
    const marked = { clear: [SHOP], pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify([SHOP]), 'utf8')) };
    for (const [content, stages, shuts] of [[`Statement of March. BY CARD ${SHOP} 9.50.`, 3, [...FAMILIES]], [`${SHOP} lives by the old mill and pays her rent.`, 6, ['PERSON', 'LOCATION']]] as const) {
        assert.equal((await world.ingest(session, content, { publishToSpace: true })).status, 202);
        await worker.ended(stages);
        const conversation = await world.conversation(session);
        const turn = { text: 'What was paid by card in March, and when?', ...marked };
        const { answer, message, idempotencyKey } = await world.chatted(session, conversation, turn, { want: 'answer', consent: 'clear' });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        const opened = async () => [await world.history(session, conversation), await world.chatted(session, conversation, turn, { want: 'answer', consent: 'clear', message, idempotencyKey })]
            .map(({ rendered }) => JSON.stringify(rendered).includes('Paid on the ninth.'));
        assert.deepEqual(await opened(), [true, true], `the control, after ${content}`);
        for (const family of FAMILIES) {
            await kept([family]);
            assert.deepEqual(await opened(), shuts.some((shut) => shut === family) ? [false, false] : [true, true], `${family} kept, after ${content}`);
        }
        await kept([]);
    }
});

// @lesson -- red with her rows taken under the registry's type of each of her names alone (services/core/src/worker/erasureRunner.ts, handles; nameTags.ts,
// tagsOfIdentity): the card's line, written before a sentence said that she is a person, keeps her tag past her erasure.
test('@lesson a person whom a card\'s line names first, as a place, and then a sentence is taken out of both by her erasure: no column holds her tag of either kind', { timeout: 120_000 }, async (t) => {
    const world = await sealedWorld(t, { ner: cards('city', 'person') });
    const session = await world.signIn();
    const worker = await world.worker(t);
    for (const [content, stages] of [[`Statement of March. BY CARD ${SHOP} 9.50.`, 3], [`${SHOP} lives by the old mill and pays her rent.`, 6]] as const) {
        assert.equal((await world.ingest(session, content, { publishToSpace: true })).status, 202);
        await worker.ended(stages);
    }
    await worker.settled();
    await worker.atRest();
    const id = world.identityOfName('PERSON', SHOP);
    const standing = async () => Promise.all(['LOCATION', 'PERSON'].map((type) => standingIn(world.h.scratch, [`[${type}_${id}]`], PROJECT)));
    assert.deepEqual((await standing()).map((columns) => columns.includes('passages.text')), [true, true], 'the control: a passage under each');
    const { runner } = await confirmedErasure(t, world, [id]);
    assert.equal(await runner.pass(), 1);
    assert.deepEqual(await standing(), [[], []], 'neither tag anywhere');
});
