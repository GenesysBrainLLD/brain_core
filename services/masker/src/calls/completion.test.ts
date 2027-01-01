// The call completion on the NER's double and a double of the chat model (calls/completion.ts): the request's binding before any key and
// before the model -- its continuation's phase and life, its workspace, its Spaces and the question it bound --; what the model wrote masked
// against the request's source, the question among it: an answer's tag kept where a source shows it or the registry knows it, the request's
// handles kept, any other tag REDACTED, and a value that is no data of the user's as the model wrote it, one that is its tag; a tool's
// call walked member by member as tool.mask walks an outside agent's, its texts masked against the source, the agent's own tools read, a
// member no entry names and a tool none handed back by its masked name; and a step of no form, past the model's reading or of a text the
// masking refuses unusable. Nothing comes back but the step and the model's requests.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { REDACTED, parseTags, type Tier3Type } from '../../../../packages/gbtag/src/index.ts';
import {
    AGENT_STEP_SCHEMA, AGENT_STEP_VALUES_SCHEMA, ANSWER_FROM, ANSWER_REQUEST_MS, CHAT_AGENT_STEP_SCHEMA, CHAT_AGENT_STEP_VALUES_SCHEMA, CHAT_DIRECT_ANSWER_SCHEMA,
    CHAT_RELEASE_ANSWER_SCHEMA, DIRECT_ANSWER_SCHEMA, RELEASE_ANSWER_SCHEMA,
    CATALOG_SET, LISTED_SET, MAX_CONTENT_UNITS, MAX_ENTITY_ANCHORS, NAME_KEYS_MOST, QUESTION_AMOUNTS_HEAD, RELEASED_TEXT_BYTES, RELEASE_FAMILIES, REPLACES_BECAUSE, WRITTEN_STEP_BYTES, candidatesOf, shownKey,
    slotTagsIn, type AnswerSchemaWire, type CompletionAnswer, type CompletionModelCall, type KnownIdentity, type LedgerSummary, type MaskerRefusal, type ReleaseAnswer, UNSET_PROFILE,
} from '../../../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { openFamilyDictionary, openReleasedAnswer, sealFamilyDictionary, shapeOf } from '../codec/gbc1.ts';
import { openContinuation } from '../custody/gbcap.ts';
import { openReleased, sealReleased } from '../custody/requestSealed.ts';
import type { NameType } from '../entities.ts';
import type { ChatAnswered, ChatCall } from '../model/port.ts';
import { chatDouble } from '../model/testing/chatDouble.ts';
import { NerRefused, type NerPort } from '../ner/port.ts';
import { letters, nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { PLACEHOLDERS } from '../pipeline/derived.ts';
import { askedText, nameKey, ownText } from '../identity/names.ts';
import { identify } from '../tags/identity.ts';
import { erasureKey } from '../tags/erasure.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { maskedTextEntries } from '../tags/vocabulary.ts';
import { ReleaseLedger } from './release.ts';
import { completion, copiedAsked, oneEach, placed, writtenRow, type CompletionCall, type CompletionDeps } from './completion.ts';
import { keptOf, release, releaseAdmit } from './releaseCall.ts';
import type { ReleaseCall } from './replyRenderCall.ts';
import type { DerivedSourceWriteCall } from './derivedMask.ts';
import { ingestMask, type IngestCallDeps } from './ingestMask.ts';
import { questionMask } from './questionMask.ts';
import { mask } from '../pipeline/mask.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { MaskerRefused } from './refusal.ts';
import { createSessions } from './sessions.ts';
import { MEMORY_ID, SPACE, WORKSPACE, random, sealedWorld, type World } from './testing/world.ts';
import { createTurns } from './turns.ts';
import { answerWritten, callWritten, chatWritten, directWritten, releaseWritten, valuesWritten } from '../../../../packages/masker-wire/src/testing/steps.ts';
import { CLEAR_WIDTH, ENVELOPE_MAX_TTL_SECONDS, ENVELOPE_SKEW_SECONDS, decodeFrame, type ReleasedTail } from '../../../../packages/seal/src/index.ts';
import { releaseDouble } from '../model/testing/releaseDouble.ts';

const SOURCE = 'Elspeth Varrow signs for Glenmarrow Freight Ltd. The annual fee is $48,250.00, payable on 4 March 2025.';
const READS: readonly DoubleName[] = [nameOf('Elspeth Varrow', 'PERSON'), nameOf('Glenmarrow Freight Ltd', 'ORGANIZATION'), nameOf('Tobias Quellmore', 'PERSON')];
const ASKED = 'Did Elspeth Varrow pay $9,100.00 to Tobias Quellmore?';
const SPACE_TWO = spaceIdOf('two');
const FAMILY_TWO = '1111222233334444aaaabbbbccccdddd';
const NS_TWO = '00000000000000aa';
const YSOLDE = '0a1b2c3d4e5f6071';
const PROJECT = { id: WORKSPACE, incarnation: '1' };
const STEP: Omit<CompletionModelCall, 'project'> = { purpose: 'reason', prompt: 'The steps so far:', cacheBreaks: [] };
const signal = () => new AbortController().signal;
const tagsOf = (text: string) => parseTags(text).map((t) => text.slice(t.start, t.end));

/** The interactive deps of a completion: the NER's double reading `names`, one turn, and the chat model answering `written` once as JSON. */
function depsOf(world: World, written: unknown, names: readonly DoubleName[] = READS, draw: (n: number) => Uint8Array = random) {
    const ner = nerDouble({ names });
    const chat = chatDouble((): ChatAnswered => ({ answer: written, json: true, asks: 1 }));
    return { deps: { custody: world.custody, clock: world.clock, ner, random: draw, turns: createTurns(1, 8), chat, release: null, releases: new ReleaseLedger(world.clock()) }, ner, chat };
}

async function refusalOf(run: () => Promise<unknown>): Promise<MaskerRefusal | 'answered'> {
    try {
        await run();
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
}

/**
 * A world with a write in each of two Spaces -- ingest.mask's in the first, one sealed under the second Space's key, which names Ysolde
 * Morvellane --, a question the client signed over both for an answer, and a completion of that request as the core builds it: the two
 * texts its source, each vouched for by its entries, the catalog of one type, the step of the agent's by default.
 */
async function completionWorld(question = ASKED, draw: (n: number) => Uint8Array = random, asking: readonly DoubleName[] = READS) {
    const world = await sealedWorld();
    const ingest: IngestCallDeps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: READS }), random, turns: createTurns(1, 8), sessions: createSessions(world.clock) };
    const { answer: page } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: SOURCE } }) }), ingest, signal());
    const write: DerivedSourceWriteCall = { memoryId: MEMORY_ID, namespace: page.namespace, space: SPACE, dictionary: page.dictionary };
    const other = world.custody.mintSpaceEpochKey(WORKSPACE, SPACE_TWO);
    const otherKey = world.custody.openEpochKey(WORKSPACE, SPACE_TWO, other, 'encrypt');
    const otherText = `Chaired by [PERSON_${YSOLDE}]; [PERSON_${YSOLDE}] seconded.`;
    const sealed = sealFamilyDictionary(otherKey, other.counter, { workspace: WORKSPACE, space: SPACE_TWO, family: FAMILY_TWO, namespace: NS_TWO },
        { tier3: [], forms: [{ id: YSOLDE, form: 'Ysolde Morvellane' }, { id: YSOLDE, form: 'Y. Morvellane' }] }, shapeOf([otherText], NS_TWO, false), random);
    otherKey.fill(0);
    const otherWrite: DerivedSourceWriteCall = { memoryId: FAMILY_TWO, namespace: NS_TWO, space: SPACE_TWO, dictionary: sealed.map(encodeBase64url) };
    const askFor = async (text: string, by: (n: number) => Uint8Array = random) => {
        const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: asking }), random: by, turns: createTurns(1, 8) };
        const answer = (await questionMask(world.questionCall({}, { payload: { question: text, spaces: [SPACE, SPACE_TWO], want: 'answer' } }), deps, signal())).answer;
        return { answer, request: { continuation: answer.continuation, question: answer.masked } };
    };
    const { answer: asked, request } = await askFor(question, draw);
    const opened = openContinuation(request.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'answer' });
    assert.ok(opened.ok);
    const vouched = (texts: readonly string[]) => {
        const keys = world.custody.openRoot(WORKSPACE, world.root);
        const macOf = (text: string) => { const { vocabulary, uncounted } = maskedTextEntries(keys, text); return [...vocabulary.entries, ...uncounted]; };
        return { macs: texts.map(macOf), macOf: texts.map((_, i) => i) };
    };
    type Over = Partial<Omit<CompletionCall, 'source'>> & { readonly source?: { readonly texts: readonly string[]; readonly writes: readonly DerivedSourceWriteCall[] } };
    const call = (model: Omit<CompletionModelCall, 'project'> = STEP, over: Over = {}): CompletionCall => {
        const given = over.source ?? { texts: [page.masked, otherText], writes: [write, otherWrite] };
        return {
            workspace: WORKSPACE, space: SPACE, roots: [world.root], sourceKeys: [world.epoch, other], knownIdentities: [], vetoes: { pairs: [], past: false },
            registryGeneration: 0, profile: UNSET_PROFILE, request, model: { ...model, project: PROJECT }, catalog: model.purpose === 'answer' ? null : new Map([['payment', new Set(['amount', 'payer'])]]),
            ...over, source: { ...given, ...vouched(given.texts) },
        };
    };
    const person = tagsOf(page.masked).find((t) => t.startsWith('[PERSON_')) as string;
    const freight = tagsOf(page.masked).find((t) => t.startsWith('[ORGANIZATION_')) as string;
    const amount = tagsOf(page.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    const tobias = tagsOf(asked.masked).find((t) => t.startsWith('[PERSON_') && t !== person) as string;
    return { world, page, write, other, otherWrite, otherText, asked, request, results: opened.body.rn, call, askFor, person, freight, amount, tobias };
}

type Step = CompletionAnswer['step'];
const textOf = (step: Step): string => (step.kind === 'answer' ? step.text : assert.fail(`no answer: ${JSON.stringify(step)}`));

test('@lesson a request\'s source is bound by its continuation, before any key and before the model: a write or a key of a Space it does not bind, material_scope_mismatch; the call\'s workspace or Space other than the continuation\'s first, capability_scope_mismatch', async () => {
    const r = await completionWorld();
    const third = r.world.custody.mintSpaceEpochKey(WORKSPACE, 'space_three');
    const stranger = { ...r.otherWrite, space: 'space_three' };
    const cases: ReadonlyArray<readonly [string, Parameters<typeof r.call>[1], MaskerRefusal]> = [
        ['a write of a Space the continuation does not bind, with its key', { source: { texts: [r.page.masked, r.otherText], writes: [r.write, stranger] }, sourceKeys: [r.world.epoch, third] }, 'material_scope_mismatch'],
        // By its column alone, before any key: no wrap of its Space is brought, so nothing but the write's own Space refuses it.
        ['a write of a Space the continuation does not bind, without its key', { source: { texts: [r.page.masked, r.otherText], writes: [r.write, stranger] } }, 'material_scope_mismatch'],
        ['a source key of a Space it does not bind', { sourceKeys: [r.world.epoch, r.other, third] }, 'material_scope_mismatch'],
        ['the call in the continuation\'s second Space', { space: SPACE_TWO }, 'capability_scope_mismatch'],
        ['the call in another workspace', { workspace: 'prj_other' }, 'capability_scope_mismatch'],
    ];
    for (const [what, over, refusal] of cases) {
        const { deps, ner, chat } = depsOf(r.world, answerWritten('A note.', []));
        assert.equal(await refusalOf(() => completion(r.call(STEP, over), deps, signal(), 20_000)), refusal, what);
        assert.deepEqual([chat.calls.length, ner.calls.length], [0, 0], `${what}: the model never asked, the NER never read`);
    }
    const { deps, chat } = depsOf(r.world, answerWritten('A note.', []));
    assert.equal(await refusalOf(() => completion(r.call(), deps, signal(), 20_000)), 'answered', 'the control: the honest request');
    assert.equal(chat.calls.length, 1);
});

// @lesson -- red with the question's digest unread (calls/completion.ts, requested): the core's question, any text, joins the source
// unauthenticated, and a name it wrote in clear becomes a form an answer's name takes the tag of.
test('@lesson the question is the one the continuation bound, by its digest: another masked question, or the bound one changed by a character, is source_unauthentic before any key, the model never asked', async () => {
    const r = await completionWorld();
    const run = async (question: string) => {
        const { deps, chat } = depsOf(r.world, answerWritten('A note.', []));
        return { refusal: await refusalOf(() => completion(r.call(STEP, { request: { ...r.request, question } }), deps, signal(), 20_000)), asked: chat.calls.length };
    };
    assert.deepEqual(await run(r.asked.masked), { refusal: 'answered', asked: 1 }, 'the control: the bound question');
    assert.deepEqual(await run(`${r.asked.masked} Corvin Haldane signed.`), { refusal: 'source_unauthentic', asked: 0 }, 'a name in clear added');
    assert.deepEqual(await run(r.asked.masked.replace('?', '.')), { refusal: 'source_unauthentic', asked: 0 }, 'a character changed');
    assert.deepEqual(await run('Did Corvin Haldane sign?'), { refusal: 'source_unauthentic', asked: 0 }, 'another question');
});

test('@lesson a continuation of another phase, past its life, touched or of no form refuses the completion before any key and before the model, each its code: a search for rows\' capability_phase_mismatch, an answer\'s past its deadline capability_expired', async () => {
    const r = await completionWorld();
    const rows = (await questionMask(r.world.questionCall({}, { payload: { question: ASKED, spaces: [SPACE, SPACE_TWO] } }),
        { custody: r.world.custody, clock: r.world.clock, ner: nerDouble({ names: READS }), random, turns: createTurns(1, 8) }, signal())).answer;
    const [h, n, c, t] = r.request.continuation.split('.') as [string, string, string, string];
    const flipped = Buffer.from(decodeBase64url(c)!);
    flipped[0] ^= 1;
    for (const [what, continuation, question, refusal] of [
        ['a search for rows', rows.continuation, rows.masked, 'capability_phase_mismatch'],
        ['touched', `${h}.${n}.${encodeBase64url(new Uint8Array(flipped))}.${t}`, r.request.question, 'capability_unauthentic'],
        ['of no form', 'not a capability', r.request.question, 'capability_malformed'],
    ] as const) {
        const { deps, chat } = depsOf(r.world, answerWritten('A note.', []));
        assert.equal(await refusalOf(() => completion(r.call(STEP, { request: { continuation, question } }), deps, signal(), 20_000)), refusal, what);
        assert.equal(chat.calls.length, 0, `${what}: the model never asked`);
    }
    // Alive to its last second, the answer's deadline and its grace; past it, expired.
    r.world.clock.advance((ANSWER_REQUEST_MS / 1000 + 1) * 1000);
    assert.equal(await refusalOf(() => completion(r.call(), depsOf(r.world, answerWritten('A note.', [])).deps, signal(), 20_000)), 'answered', 'at its last second');
    r.world.clock.advance(1000);
    const { deps, chat } = depsOf(r.world, answerWritten('A note.', []));
    assert.equal(await refusalOf(() => completion(r.call(), deps, signal(), 20_000)), 'capability_expired');
    assert.equal(chat.calls.length, 0);
});

test('the model is asked as the core composed the call, within the call\'s budget: the direct answer held to its schema, a step to the step\'s, the prompt, its breaks and its project as sent', async () => {
    const r = await completionWorld();
    const direct = depsOf(r.world, directWritten('not stated', [], 'knowledge'));
    await completion(r.call({ purpose: 'answer', prompt: 'The rows:', cacheBreaks: [3] }), direct.deps, signal(), 17_000);
    const step = depsOf(r.world, answerWritten('A note.', []));
    await completion(r.call(), step.deps, signal(), 25_000);
    const seen = (call: ChatCall) => [call.purpose, call.prompt, call.cacheBreaks, call.schema, call.project, call.timeoutMs];
    assert.deepEqual([...direct.chat.calls, ...step.chat.calls].map(seen), [
        ['answer', 'The rows:', [3], DIRECT_ANSWER_SCHEMA, PROJECT, 17_000], ['reason', 'The steps so far:', [], AGENT_STEP_SCHEMA, PROJECT, 25_000],
    ]);
});

// @lesson -- red with a direct answer read off its schema's shape (calls/completion.ts, shapeOf): a part of what it leaves of no text, or
// none listed, rides into the core's agent as a part, or a whole answer ends the request it would not.
test('@lesson a direct answer of its schema\'s shape alone is read: what it leaves missing, not a list, or holding a part of no text, or a member more, is no answer of its form', async () => {
    const r = await completionWorld();
    const { text, rows, from } = directWritten(`${r.person} paid.`, [1]);
    for (const written of [{ text, rows, from }, { text, rows, from, unanswered: 'the sum' }, { text, rows, from, unanswered: ['the sum', 7] }, { text, rows, from, unanswered: [], extra: 1 }]) {
        const { deps } = depsOf(r.world, written, []);
        const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'The rows:', cacheBreaks: [] }), deps, signal(), 20_000);
        assert.deepEqual(answer.step, { kind: 'unusable', why: 'form' }, JSON.stringify(written));
    }
});

// @lesson -- red with what a direct answer leaves handed back as the model wrote it (calls/completion.ts, answerShape): a name it wrote in
// clear in a part reaches the core, which writes it in its agent's first context; and red with a part's fault left out of the answer's
// (faultsOf): a tag no source shows, written in a part, read by the core as one the request showed.
test('@lesson a direct answer of the memory hands back each part it leaves masked as its text: a name a source shows takes its tag, named the sources\', a tag no source shows REDACTED and at fault in the answer\'s faults; a part of no words none; an agent\'s answer leaves none', async () => {
    const r = await completionWorld();
    const invented = '[PERSON_0000111122223333]';
    const { deps } = depsOf(r.world, directWritten(`${r.person} paid ${r.amount}.`, [1], 'memory', ['when Elspeth Varrow paid', '   ', `whom ${invented} paid`]), []);
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'The rows:', cacheBreaks: [] }), deps, signal(), 20_000);
    assert.deepEqual(answer.step, {
        kind: 'answer', text: `${r.person} paid ${r.amount}.`, rows: [1], from: 'memory', faults: { handles: [], tags: [invented], forms: 0 },
        unanswered: [`when ${r.person} paid`, `whom ${REDACTED} paid`], sourced: [r.person],
    });
    // The control: an agent's answer, of its own schema, leaves none.
    const step = depsOf(r.world, answerWritten(`${r.person} paid.`, [1]), []);
    assert.equal(Object.hasOwn((await completion(r.call(), step.deps, signal(), 20_000)).answer.step, 'unanswered'), false);
});

// @lesson -- red with an answer's text handed back as the model wrote it (calls/completion.ts): a name the model wrote in clear reaches the
// core, in the direct answer the reply sealed and in the answer an agent's next prompt sends back.
test('@lesson an answer\'s text is masked against the request\'s source: a name a source shows takes its tag, of either Space\'s write, named the sources\'; a tag a source shows, or the registry knows, kept; any other tag REDACTED, at fault as written; no name in clear', async () => {
    const r = await completionWorld();
    const known: KnownIdentity = { id: 'feedfacecafebeef', type: 'PERSON' };
    const invented = '[PERSON_0000111122223333]';
    const written = `Y. Morvellane said Elspeth Varrow paid ${r.amount} to ${r.freight}; [PERSON_${known.id}] and ${invented} signed.`;
    const { deps, ner } = depsOf(r.world, answerWritten(written, [1, { step: 2 }, 'three']), []);
    const { answer } = await completion(r.call(STEP, { knownIdentities: [known] }), deps, signal(), 20_000);
    assert.deepEqual(answer.step, {
        kind: 'answer', text: `[PERSON_${YSOLDE}] said ${r.person} paid ${r.amount} to ${r.freight}; [PERSON_${known.id}] and ${REDACTED} signed.`,
        rows: [1, { step: 2 }], from: 'memory', faults: { handles: [], tags: [invented], forms: 0 }, sourced: [`[PERSON_${YSOLDE}]`, r.person],
    });
    assert.equal(answer.asks, 1);
    assert.ok(ner.calls.length > 0, 'the NER read the answer');
    // The control: the same tag no source shows and the registry does not know, REDACTED.
    const unknown = depsOf(r.world, answerWritten(`[PERSON_${known.id}] signed.`, []), []);
    assert.equal(textOf((await completion(r.call(), unknown.deps, signal(), 20_000)).answer.step), `${REDACTED} signed.`);
});

// @lesson -- red with a document's row of no form held, or a document's row of its form dropped (calls/completion.ts, writtenRow): an answer
// resting on a title its first context listed rests on nothing, or names what no document's id is.
test('@lesson an answer\'s row of a document by its id alone is held where the id is of a document\'s form, that member alone: of no id\'s form, or beside a member more, dropped', async () => {
    const r = await completionWorld();
    const doc = `doc_${'c'.repeat(32)}`;
    const { deps } = depsOf(r.world, answerWritten('A timetable.', [{ document: doc }, { document: 'the timetable' }, { document: doc, title: 'x' }, { document: doc.toUpperCase() }, 1]), []);
    const { answer } = await completion(r.call(STEP), deps, signal(), 20_000);
    assert.deepEqual(answer.step.kind === 'answer' ? answer.step.rows : null, [{ document: doc }, 1]);
});

// @lesson -- red with a version's row of no form held, or a version's row of its form dropped (calls/completion.ts, writtenRow): an answer
// resting on the catalog its first context listed rests on nothing, or names what no type's id is.
test('@lesson an answer\'s row of a version of the catalog, by its type\'s id and its number, is held where the id is of a type\'s form and the number a place, those members alone; any other dropped', async () => {
    const r = await completionWorld();
    const type = `typ_${'c'.repeat(24)}`;
    const { deps } = depsOf(r.world, answerWritten('A catalog.', [{ type, version: 2 }, { type: 'survey_item', version: 1 }, { type, version: 0 }, { type, version: 1, name: 'x' },
        { type: type.toUpperCase(), version: 1 }, 1]), []);
    const { answer } = await completion(r.call(STEP), deps, signal(), 20_000);
    assert.deepEqual(answer.step.kind === 'answer' ? answer.step.rows : null, [{ type, version: 2 }, 1]);
});

// @lesson -- red with a row form an agent's answer is held to that the masker's reader drops, or one it reads that no schema offers
// (packages/masker-wire, completion.ts, AGENT_ANSWER_MEMBERS; calls/completion.ts, writtenRow): the model is held to a form its answer then loses.
test('@lesson every schema of an agent\'s answer offers the rows the masker reads, each form held, none more: a number, a passage, a record, a table\'s line, a document, a version of the catalog, a step', () => {
    const space = spaceIdOf('rows');
    const SAMPLE: Readonly<Record<string, unknown>> = { document: `doc_${'d'.repeat(32)}`, passage: 2, space, record: '0'.repeat(32), table: 1, line: 3, type: `typ_${'e'.repeat(24)}`, version: 2, step: 1 };
    type Form = { readonly type?: string; readonly properties?: Readonly<Record<string, unknown>> };
    const formsOf = (wire: AnswerSchemaWire): string[] => {
        const schema = wire.schema as { readonly properties: { readonly rows?: { readonly items: { readonly anyOf: Form[] } }; readonly answer?: { readonly anyOf: Array<{ readonly properties: { readonly rows: { readonly items: { readonly anyOf: Form[] } } } }> } } };
        const rows = schema.properties.rows ?? schema.properties.answer!.anyOf[1]!.properties.rows;
        return rows.items.anyOf.map((form) => (form.type === 'integer' ? 'number' : Object.keys(form.properties ?? {}).sort().join(',')));
    };
    const read = (form: string) => writtenRow(form === 'number' ? 1 : Object.fromEntries(form.split(',').map((key) => [key, SAMPLE[key]])), new Set([space])) !== null;
    for (const wire of [AGENT_STEP_SCHEMA, AGENT_STEP_VALUES_SCHEMA, CHAT_AGENT_STEP_SCHEMA, CHAT_AGENT_STEP_VALUES_SCHEMA, RELEASE_ANSWER_SCHEMA, CHAT_RELEASE_ANSWER_SCHEMA]) {
        const forms = formsOf(wire);
        assert.deepEqual([...forms].sort(), ['document', 'document,line,table', 'document,passage', 'number', 'record,space', 'step', 'type,version'], wire.name);
        assert.deepEqual(forms.filter((form) => !read(form)), [], `${wire.name}: each form read`);
    }
});

// @lesson -- red with the source past its bounds read whole (core: answer/source.ts packs it): a tag of a text the core left out of the
// source is kept, which no source the masker read shows.
test('@lesson a tag of a source left out of the call, past its bounds, is REDACTED as any tag no source shows; the same tag kept where its text is sent', async () => {
    const r = await completionWorld();
    const ysolde = `[PERSON_${YSOLDE}]`;
    const kept = depsOf(r.world, answerWritten(`${ysolde} chaired it.`, []), []);
    assert.equal(textOf((await completion(r.call(), kept.deps, signal(), 20_000)).answer.step), `${ysolde} chaired it.`);
    const left = depsOf(r.world, answerWritten(`${ysolde} chaired it.`, []), []);
    const { answer } = await completion(r.call(STEP, { source: { texts: [r.page.masked], writes: [r.write] }, sourceKeys: [r.world.epoch] }), left.deps, signal(), 20_000);
    assert.deepEqual(answer.step, { kind: 'answer', text: `${REDACTED} chaired it.`, rows: [], from: 'memory', faults: { handles: [], tags: [ysolde], forms: 0 } });
});

// @lesson -- red with a card masked whatever the evidence (pipeline/derived.ts, inAnId), or with no id of the prompt handed to the masking
// (calls/completion.ts, idsShown): about one id in 3,700 holds a card's form by chance, "doc_ab0c[CARD_*1111]d2...", a tag no read shows,
// and the answer that quotes it is asked again to its last step, then none.
test('@lesson an id the request\'s prompt shows holds no card, however its digits run: a document\'s, a type\'s, a Space\'s and a record\'s, quoted by an answer or a search, stay as written; a card in an id no prompt shows, in one cut, or beside an id is masked', async () => {
    const card = '4111111111111111';
    const [doc, type, space, record] = [`doc_ab0c${card}d2e4f6a8b0c2`, `typ_0a1b${card}c2d3`, `space_${card}a01bc2d3`, `${card}a1b2c3d4e5f6a7b8`];
    const prompt = `The documents you may read, by id | title:\n${doc} | (no title)\n{"type":"${type}","space":"${space}","record":"${record}"}\nThe steps so far:`;
    const r = await completionWorld();
    const run = async (text: string, shown = prompt) => textOf((await completion(r.call({ ...STEP, prompt: shown }), depsOf(r.world, answerWritten(text, []), []).deps, signal(), 20_000)).answer.step);
    const quoted = `It stands in ${doc}, as \`${doc.replace('_', '\\_')}\` and ${type}, in ${space}, record ${record}.`;
    assert.equal(await run(quoted), quoted);
    const words = `lease ${doc}`;
    const search = await completion(r.call({ ...STEP, prompt }), depsOf(r.world, { tool: 'search', call: JSON.stringify({ query: words }), answer: null }, []).deps, signal(), 20_000);
    assert.deepEqual(search.answer.step, { kind: 'call', tool: 'search', call: { query: words }, nameKeys: [] });
    // The controls: a prompt that shows another, longer by a digit; a digit short, a digit more; and the card alone, beside the id or joined to it by a sign.
    assert.equal(await run(`It stands in ${doc}, record ${record}.`, `Documents: ${doc}0, 0${record}`), 'It stands in doc_ab0c[CARD_*1111]d2e4f6a8b0c2, record [CARD_*1111]a1b2c3d4e5f6a7b8.');
    assert.equal(await run(`It stands in ${doc.slice(0, -1)} and ${doc}0.`), 'It stands in doc_ab0c[CARD_*1111]d2e4f6a8b0c and doc_ab0c[CARD_*1111]d2e4f6a8b0c20.');
    assert.equal(await run(`${doc}: ${card}, ${doc}-${card}, 4111 1111 1111 1111.`), `${doc}: [CARD_*1111], ${doc}-[CARD_*1111], [CARD_*1111].`);
    // A digit more before an id that the card's digits end is another id, as one after it is.
    const ended = `a1b2c3d4e5f6a7bc${card}`;
    assert.equal(await run(`Record ${ended}, not 0${ended}.`, `Records: ${ended}`), `Record ${ended}, not 0a1b2c3d4e5f6a7bc[CARD_*1111].`);
});

// @lesson -- red with a computation's handle read as an invented tag (pipeline/derived.ts, segmentOf): an answer that cites the request's
// result loses it to REDACTED, and the core cannot render the value the agent computed.
test('@lesson the request\'s handles stay handles: one of its results\' namespace kept as written, one of another\'s REDACTED and at fault as written, a handle copied wrong a form at fault', async () => {
    const r = await completionWorld();
    const own = `[RESULT_${r.results}_1]`;
    const stranger = `[RESULT_${'f'.repeat(16)}_2]`;
    const { deps } = depsOf(r.world, answerWritten(`The total is ${own}, not ${stranger} nor [RESULT_${r.results}].`, [{ step: 1 }]), []);
    const { answer, counts } = await completion(r.call(), deps, signal(), 20_000);
    assert.deepEqual(answer.step, {
        kind: 'answer', text: `The total is ${own}, not ${REDACTED} nor ${REDACTED}.`, rows: [{ step: 1 }], from: 'memory', faults: { handles: [stranger], tags: [], forms: 1 },
    });
    assert.equal(counts.handles, 1);
});

// @lesson -- red with a model's value of rule 3 masked under a tag minted for it, or REDACTED (pipeline/derived.ts, RequestMasking): the
// user reads a tag, or REDACTED, for a name, an address or an amount the model knows and the user's data does not hold.
test('@lesson a value the model writes that no source shows and the user\'s data does not hold stays as written -- a name, an email address, an amount, a postal address, a name past a canonical\'s bound --, under the rules derived/12; one of the user\'s data takes its tag: a form a source shows, an identity the registry knows, an amount of the same value in the same currency, an address a source\'s write holds; a part a hyphen joins to her name as written beside her tag; a name sharing a given name alone with the user\'s, an organization its legal suffix, or an amount in another currency, a sign several share or none, as written; a card masked, whoever wrote it', async () => {
    const r = await completionWorld();
    const names = [nameOf('Maribel Quanstrom', 'PERSON'), nameOf('Halloran Tidewater', 'ORGANIZATION'), nameOf('Elspeth Varrow', 'PERSON')];
    const own = 'Maribel Quanstrom of maribel@quanstrom.example paid Halloran Tidewater EUR 1,200';
    const { deps } = depsOf(r.world, answerWritten(`${own} for Elspeth Varrow.`, []), names);
    const { answer, counts } = await completion(r.call(), deps, signal(), 20_000);
    assert.equal(textOf(answer.step), `${own} for ${r.person}.`);
    assert.equal(counts.asWritten, 4);
    // The user's data: a name the registry knows, the page's amount and the question's, each its tag, whatever writing it.
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const maribel = identify(keys, 'PERSON', 'maribel quanstrom').id;
    forgetTagKeys(keys);
    const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    const users = depsOf(r.world, answerWritten('Maribel Quanstrom paid $48,250.00 and $9,100.00.', []), names);
    const reached = await completion(r.call(STEP, { knownIdentities: [{ id: maribel, type: 'PERSON' }] }), users.deps, signal(), 20_000);
    assert.equal(textOf(reached.answer.step), `[PERSON_${maribel}] paid ${r.amount} and ${asked}.`);
    assert.equal(reached.counts.asWritten, 0);
    // A sign several currencies share proves no currency beside a code, even one of its own: the page's "$" and the model's pesos, or its
    // dollars by their code, are two amounts, as written.
    for (const coded of ['MXN 48,250.00', '48250 USD', 'USD 48,250.00']) {
        const pesos = depsOf(r.world, answerWritten(`The fee is ${coded}.`, []), names);
        assert.equal(textOf((await completion(r.call(), pesos.deps, signal(), 20_000)).answer.step), `The fee is ${coded}.`, coded);
    }
    // The page's amount in another currency, or with no currency written, is no data of the user's: as written, its digits as the page's.
    for (const fee of ['EUR 48,250', '€48,250.00', '48,250.00', '48,250.00%']) {
        const other = depsOf(r.world, answerWritten(`The fee is ${fee}.`, []), names);
        const { answer: told, counts: tally } = await completion(r.call(), other.deps, signal(), 20_000);
        assert.deepEqual([textOf(told.step), tally.asWritten], [`The fee is ${fee}.`, 1], fee);
    }
    // A name past the bounds of a canonical, the model's alone: as written, the bound being the user's stored data's, never the model's text;
    // one holding the user's data, REDACTED, nothing of it a tag can keep.
    const long = `${'Quarrington Harbour Board '.repeat(45)}Trust`;
    const past = depsOf(r.world, answerWritten(`Leased by ${long}.`, []), [nameOf(long, 'ORGANIZATION')]);
    assert.equal(textOf((await completion(r.call(), past.deps, signal(), 20_000)).answer.step), `Leased by ${long}.`);
    const mailbox = `${'quarrington.'.repeat(90)}elspeth.varrow@harbour.example`;
    const hers = depsOf(r.world, answerWritten(`Write to ${mailbox}.`, []), [{ surface: mailbox, category: 'email' as const }]);
    assert.equal(textOf((await completion(r.call(), hers.deps, signal(), 20_000)).answer.step), `Write to ${REDACTED}.`);
    // An address: the one a write of the second Space holds, its tag, though no text sent shows it; the one only the model knows, as written.
    const leased = '[ADDRESS_00000000000000cc_1]';
    const family = { workspace: WORKSPACE, space: SPACE_TWO, family: '9999aaaabbbbcccc0000111122223333', namespace: '00000000000000cc' };
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const lease: DerivedSourceWriteCall = { memoryId: family.family, namespace: family.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter, family,
        { tier3: [{ type: 'ADDRESS', counter: 1, value: '14 Wexcombe Road, Quarrington' }], forms: [] }, shapeOf([`Leased at ${leased}.`], family.namespace, false), random).map(encodeBase64url) };
    key.fill(0);
    const addresses = ['14 Wexcombe Road, Quarrington', 'Piazza del Quirinale 1, Roma'].map((surface) => ({ surface, category: 'address' as const, score: 0.95 }));
    const placed = depsOf(r.world, answerWritten('Leased at 14 Wexcombe Road, Quarrington, not at Piazza del Quirinale 1, Roma.', []), [...names, ...addresses]);
    const where = await completion(r.call(STEP, { source: { texts: [r.page.masked], writes: [r.write, lease] } }), placed.deps, signal(), 20_000);
    assert.deepEqual([textOf(where.answer.step), where.counts.asWritten], [`Leased at ${leased}, not at Piazza del Quirinale 1, Roma.`, 1]);
    // An amount a write holds by its code: written by the model with the same code, its tag; with a sign several currencies share, two amounts.
    const coded = { workspace: WORKSPACE, space: SPACE_TWO, family: '8888999900001111aaaabbbbccccdddd', namespace: '00000000000000ff' };
    const codedKey = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const codedWrite: DerivedSourceWriteCall = { memoryId: coded.family, namespace: coded.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(codedKey, r.other.counter, coded,
        { tier3: [{ type: 'AMOUNT', counter: 1, value: 'USD 1,200' }], forms: [] }, shapeOf(['Paid [AMOUNT_00000000000000ff_1].'], coded.namespace, false), random).map(encodeBase64url) };
    codedKey.fill(0);
    const withCode = depsOf(r.world, answerWritten('Paid USD 1,200 in all, not $1,200.', []), names);
    const byCode = await completion(r.call(STEP, { source: { texts: [r.page.masked], writes: [r.write, codedWrite] } }), withCode.deps, signal(), 20_000);
    assert.equal(textOf(byCode.answer.step), 'Paid [AMOUNT_00000000000000ff_1] in all, not $1,200.');
    // An organization sharing its legal suffix alone with the user's Glenmarrow Freight Ltd is no data of the user's: a name's class holds both.
    const firm = depsOf(r.world, answerWritten('Acme Holdings Ltd built it.', []), [...names, nameOf('Acme Holdings Ltd', 'ORGANIZATION')]);
    assert.equal(textOf((await completion(r.call(), firm.deps, signal(), 20_000)).answer.step), 'Acme Holdings Ltd built it.');
    // A name sharing a given name alone with a person of the user's -- the question's Tobias Quellmore -- is no data of the user's.
    const given = depsOf(r.world, answerWritten('Tobias Wexford built it.', []), [...names, nameOf('Tobias Wexford', 'PERSON')]);
    const shared = await completion(r.call(), given.deps, signal(), 20_000);
    assert.deepEqual([textOf(shared.answer.step), shared.counts.asWritten], ['Tobias Wexford built it.', 1]);
    // A part a hyphen joins to her name, no data of the user's: as written beside her tag, in an answer and in a search's words.
    const joined = depsOf(r.world, answerWritten('Elspeth Varrow-Thornbury signed.', []), names);
    assert.equal(textOf((await completion(r.call(), joined.deps, signal(), 20_000)).answer.step), `${r.person}-Thornbury signed.`);
    const sought = depsOf(r.world, callWritten('search', { query: 'what Elspeth Varrow-Thornbury signed' }), names);
    assert.deepEqual((await completion(r.call(), sought.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'search', call: { query: `what ${r.person}-Thornbury signed` }, nameKeys: [] });
    // A card, whoever wrote it: masked to its last four digits, a payment's datum, an exception to what the model knows.
    const card = depsOf(r.world, answerWritten('Paid by the card 4111 1111 1111 1111.', []), names);
    assert.equal(textOf((await completion(r.call(), card.deps, signal(), 20_000)).answer.step), 'Paid by the card [CARD_*1111].');
});

// @lesson -- red with a model's value read alone, whatever of the user's data it holds: an address with a source's name in it, or an identity a
// source's dictionary holds that no text shown tags, leaves the user's words in clear; red with a word two names share taken for the same
// identity: a public name beside a source person's surname, in either order, takes a tag the user cannot read.
test('@lesson a value the model writes holding the user\'s data is a tag, never as written: an address read whole with a source\'s organization in it, an address holding her name glued as one whole token, a form a source shows, an identity a source\'s dictionary holds that no text shown tags, a tag a text shows whose write the call does not carry; a name sharing her surname alone, in either order, glued as a longer word\'s start, or a hyphen\'s part, as written', async () => {
    const r = await completionWorld();
    const names = [nameOf('John Varrow', 'PERSON'), nameOf('Varrow, John', 'PERSON'), nameOf('Elspeth Varrow', 'PERSON'), nameOf('Morvellane, Ysolde', 'PERSON'),
        nameOf('Jean Varrow-Smith', 'PERSON'), nameOf('Varrow', 'PERSON')];
    const emails = ['glenmarrow.freight.ltd@harbour.example', 'ElspethVarrow@harbour.example', 'ElspethVarrowson@harbour.example'];
    const { deps } = depsOf(r.world, answerWritten(`John Varrow and Varrow, John wrote to ${emails.join(', ')}; Jean Varrow-Smith and Varrow replied.`, []),
        [...names, ...emails.map((surface) => ({ surface, category: 'email' as const }))]);
    const { answer, counts } = await completion(r.call(), deps, signal(), 20_000);
    const said = textOf(answer.step);
    assert.match(said, /^John Varrow and Varrow, John wrote to \[EMAIL_[0-9a-f]{16}\], \[EMAIL_[0-9a-f]{16}\], ElspethVarrowson@harbour\.example; Jean Varrow-Smith and Varrow replied\.$/u, said);
    assert.equal(counts.asWritten, 5);
    // A write of the second Space whose dictionary holds her, its text not among the texts sent: her identity is the user's data, in a
    // writing that is no form of hers but names her by her canonical.
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const ysolde = identify(keys, 'PERSON', 'ysolde morvellane').id;
    forgetTagKeys(keys);
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const unshown = `Chaired by [PERSON_${ysolde}].`;
    const write: DerivedSourceWriteCall = { memoryId: '5555666677778888eeeeffff00001111', namespace: '00000000000000bb', space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter,
        { workspace: WORKSPACE, space: SPACE_TWO, family: '5555666677778888eeeeffff00001111', namespace: '00000000000000bb' }, { tier3: [], forms: [{ id: ysolde, form: 'Ysolde Morvellane' }] },
        shapeOf([unshown], '00000000000000bb', false), random).map(encodeBase64url) };
    key.fill(0);
    const held = depsOf(r.world, answerWritten('Morvellane, Ysolde chaired it.', []), names);
    const told = await completion(r.call(STEP, { source: { texts: [r.page.masked], writes: [r.write, write] } }), held.deps, signal(), 20_000);
    assert.deepEqual([textOf(told.answer.step), told.counts.asWritten], [`[PERSON_${ysolde}] chaired it.`, 0]);
    // A person a write names by a title and his surname alone: that form, whole, is his; another name holding the surname is no evidence.
    const opened = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const titled = identify(opened, 'PERSON', 'mr quillfeather').id;
    forgetTagKeys(opened);
    const named = { workspace: WORKSPACE, space: SPACE_TWO, family: '7777888899990000aaaabbbbccccdddd', namespace: '00000000000000dd' };
    const sealing = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const titledWrite: DerivedSourceWriteCall = { memoryId: named.family, namespace: named.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(sealing, r.other.counter,
        named, { tier3: [], forms: [{ id: titled, form: 'Mr Quillfeather' }] }, shapeOf([`Signed by [PERSON_${titled}].`], named.namespace, false), random).map(encodeBase64url) };
    sealing.fill(0);
    const amos = depsOf(r.world, answerWritten('Amos Quillfeather signed, and Mr Quillfeather witnessed.', []),
        [...names, nameOf('Amos Quillfeather', 'PERSON'), nameOf('Mr Quillfeather', 'PERSON')]);
    const surnamed = await completion(r.call(STEP, { source: { texts: [r.page.masked], writes: [r.write, titledWrite] } }), amos.deps, signal(), 20_000);
    assert.deepEqual([textOf(surnamed.answer.step), surnamed.counts.asWritten], [`Amos Quillfeather signed, and [PERSON_${titled}] witnessed.`, 1]);
    // An identity a write's dictionary holds, written otherwise than its form but of its canonical -- an IBAN spaced --: its tag, by its id.
    const reopened = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const account = identify(reopened, 'IDENTIFIER', 'iban:GB82WEST12345698765432').id;
    forgetTagKeys(reopened);
    const banked = { workspace: WORKSPACE, space: SPACE_TWO, family: '6666777788889999aaaabbbbccccdddd', namespace: '00000000000000ee' };
    const bankKey = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const bankWrite: DerivedSourceWriteCall = { memoryId: banked.family, namespace: banked.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(bankKey, r.other.counter,
        banked, { tier3: [], forms: [{ id: account, form: 'GB82WEST12345698765432' }] }, shapeOf([`Paid from [IDENTIFIER_${account}].`], banked.namespace, false), random).map(encodeBase64url) };
    bankKey.fill(0);
    const spaced = depsOf(r.world, answerWritten('Paid from GB82 WEST 1234 5698 7654 32.', []), [{ surface: 'GB82 WEST 1234 5698 7654 32', category: 'iban' }]);
    const paid = await completion(r.call(STEP, { source: { texts: [r.page.masked], writes: [r.write, bankWrite] } }), spaced.deps, signal(), 20_000);
    assert.equal(textOf(paid.answer.step), `Paid from [IDENTIFIER_${account}].`);
    // A tag a text of the source shows whose write the call does not carry, past the writes it bounds: the user's data, its tag.
    const unwritten = depsOf(r.world, answerWritten('Glenmarrow Freight Ltd signed.', []), READS);
    const shown = await completion(r.call(STEP, { source: { texts: [r.page.masked], writes: [] } }), unwritten.deps, signal(), 20_000);
    assert.deepEqual([textOf(shown.answer.step), shown.counts.asWritten], [`${r.freight} signed.`, 0]);
});

// @lesson -- red with a form of the sources written whole tagged by the type the NER reads it as (pipeline/derived.ts, usersTag): her name
// read as an organization comes back as [ORGANIZATION_<her id>], her organization's read as a place as [LOCATION_<its id>], tags of types
// no source shows them by.
test('@lesson a form of the sources the model writes whole takes its identity\'s tag of the type a source shows it by, whatever the NER reads it as: a person read as an organization, an organization read as a place, each the source\'s tag', async () => {
    const r = await completionWorld();
    const [elspeth, freight] = [r.person.slice(8, 24), r.freight.slice(14, 30)];
    const family = { workspace: WORKSPACE, space: SPACE_TWO, family: '4444555566667777aaaabbbbccccdddd', namespace: '00000000000000ac' };
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const named = `Signed by [PERSON_${elspeth}] for [ORGANIZATION_${freight}].`;
    const write: DerivedSourceWriteCall = { memoryId: family.family, namespace: family.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter, family,
        { tier3: [], forms: [{ id: elspeth, form: 'Elspeth' }, { id: freight, form: 'Glenmarrow' }] }, shapeOf([named], family.namespace, false), random).map(encodeBase64url) };
    key.fill(0);
    const source = { source: { texts: [r.page.masked, named], writes: [r.write, write] } };
    // Each read as its own type, then each as another's: the same tags, the source's.
    for (const reads of [[nameOf('Elspeth', 'PERSON'), nameOf('Glenmarrow', 'ORGANIZATION')], [nameOf('Elspeth', 'ORGANIZATION'), nameOf('Glenmarrow', 'LOCATION')]]) {
        const { answer, counts } = await completion(r.call(STEP, source), depsOf(r.world, answerWritten('Elspeth wrote to Glenmarrow.', []), reads).deps, signal(), 20_000);
        assert.deepEqual([textOf(answer.step), counts.asWritten], [`${r.person} wrote to ${r.freight}.`, 0], JSON.stringify(reads));
    }
});

// @lesson -- red with a form a veto keeps apart from a name read as the name's (pipeline/derived.ts, heldNames): the surname a page's
// coreference joined to her before the administrator's veto, written alone by the model, takes her tag, the join the veto forbids.
test('@lesson a form a veto keeps apart from a name\'s identity is no evidence the model\'s text holds that identity: written alone by the model, never her tag but as written, or its own identity\'s where the registry knows it; with no veto, her tag', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const [odalys, surname] = [identify(keys, 'PERSON', 'odalys fenwright').id, identify(keys, 'PERSON', 'fenwright').id];
    forgetTagKeys(keys);
    // A page of the second Space whose coreference joined "Fenwright" to Odalys Fenwright: a form of her identity, which the veto splits.
    const forms = [{ id: odalys, form: 'Odalys Fenwright' }, { id: odalys, form: 'Fenwright' }];
    const family = { workspace: WORKSPACE, space: SPACE_TWO, family: 'abcdabcdabcdabcd1234123412341234', namespace: '00000000000000ad' };
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const met = `[PERSON_${odalys}] met [PERSON_${odalys}].`;
    const write: DerivedSourceWriteCall = { memoryId: family.family, namespace: family.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter, family,
        { tier3: [], forms }, shapeOf([met], family.namespace, false), random).map(encodeBase64url) };
    key.fill(0);
    const vetoes = { pairs: [odalys < surname ? [odalys, surname] as const : [surname, odalys] as const], past: false };
    const written = (over: Parameters<typeof r.call>[1]) => completion(r.call(STEP, { source: { texts: [r.page.masked, met], writes: [r.write, write] }, ...over }),
        depsOf(r.world, answerWritten('Fenwright signed.', []), [nameOf('Fenwright', 'PERSON')]).deps, signal(), 20_000);
    // With the veto, never hers: as written where nothing of the user's holds the form's own identity, its own tag where the registry knows it.
    for (const [knownIdentities, said, asWritten] of [[[], 'Fenwright signed.', 1], [[{ id: surname, type: 'PERSON' }], `[PERSON_${surname}] signed.`, 0]] as const) {
        const vetoed = await written({ vetoes, knownIdentities });
        assert.deepEqual([textOf(vetoed.answer.step), vetoed.counts.asWritten], [said, asWritten], `the veto, the registry knowing ${JSON.stringify(knownIdentities)}`);
    }
    assert.equal(textOf((await written({})).answer.step), `[PERSON_${odalys}] signed.`, 'the control: no veto, her tag');
});

// @lesson -- red with a one-word name of the source read inside a longer name the model writes (pipeline/derived.ts, rule 1's forms in
// prose): "Paris Hilton" takes the user's place's tag, "Marigold Studios" her organization's, in a tool's identity too, and a search or a
// graph reads her rows for the model's public names.
test('@lesson a one-word name of the source -- a place, an organization -- inside a longer name the model writes is no evidence: the model\'s name as written, in an answer, in a search\'s words, in a tool\'s identity and inside an e-mail address or a site; the same word written alone, which the NER reads whole, takes the source\'s tag', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const [paris, marigold] = [identify(keys, 'LOCATION', 'paris').id, identify(keys, 'ORGANIZATION', 'marigold').id];
    forgetTagKeys(keys);
    const family = { workspace: WORKSPACE, space: SPACE_TWO, family: '3333444455556666aaaabbbbccccdddd', namespace: '00000000000000ee' };
    const met = `Met in [LOCATION_${paris}] by [ORGANIZATION_${marigold}].`;
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const write: DerivedSourceWriteCall = { memoryId: family.family, namespace: family.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter, family,
        { tier3: [], forms: [{ id: paris, form: 'Paris' }, { id: marigold, form: 'Marigold' }] }, shapeOf([met], family.namespace, false), random).map(encodeBase64url) };
    key.fill(0);
    const source = { source: { texts: [r.page.masked, met], writes: [r.write, write] } };
    // The longer names, whatever the NER reads of them: none of it, or each whole.
    for (const reads of [[], [nameOf('Paris Hilton', 'PERSON'), nameOf('Marigold Studios', 'ORGANIZATION')]]) {
        const said = await completion(r.call(STEP, source), depsOf(r.world, answerWritten('Paris Hilton is a celebrity; Marigold Studios makes films.', []), reads).deps, signal(), 20_000);
        assert.equal(textOf(said.answer.step), 'Paris Hilton is a celebrity; Marigold Studios makes films.', JSON.stringify(reads));
        const sought = await completion(r.call(STEP, source), depsOf(r.world, callWritten('search', { query: 'what Paris Hilton told Marigold Studios' }), reads).deps, signal(), 20_000);
        assert.deepEqual(sought.answer.step, { kind: 'call', tool: 'search', call: { query: 'what Paris Hilton told Marigold Studios' }, nameKeys: [] }, JSON.stringify(reads));
    }
    // The word inside an address and a site the model writes, which the NER reads whole: the model's, as written.
    const sites = ['press@marigold.example', 'paris-hilton.example'];
    const visited = await completion(r.call(STEP, source), depsOf(r.world, answerWritten(`Write to ${sites[0]} or see ${sites[1]}.`, []),
        [{ surface: sites[0], category: 'email' as const }, { surface: sites[1], category: 'domain' as const }]).deps, signal(), 20_000);
    assert.equal(textOf(visited.answer.step), `Write to ${sites[0]} or see ${sites[1]}.`);
    // The longer names as a tool's identity, read as an identifier writes it: the model's, as written.
    for (const call of [{ tool: 'graph', call: { start: 'Paris Hilton', depth: 1 } }, { tool: 'records', call: { type: 'payment', where: { participant: 'Marigold Studios' } } }] as const) {
        const named = await completion(r.call(STEP, source), depsOf(r.world, callWritten(call.tool, call.call), []).deps, signal(), 20_000);
        assert.deepEqual(named.answer.step, { kind: 'call', ...call, nameKeys: [] }, call.tool);
    }
    // The word alone, which the NER reads whole as a place: the source's.
    const alone = await completion(r.call(STEP, source), depsOf(r.world, answerWritten('They met in Paris.', []), [nameOf('Paris', 'LOCATION')]).deps, signal(), 20_000);
    assert.equal(textOf(alone.answer.step), `They met in [LOCATION_${paris}].`);
});

// @lesson -- red with an address the model writes read for the user's by its words alone (pipeline/derived.ts, namesInside, holdsWhole): her
// town of one word, which the NER reads whole as a city beside a street or a postcode -- a form of the sources' or an identity the registry
// knows --, stands in clear in an answer and in a search's words; or a public address takes a tag for a word a longer name holds.
test('@lesson a one-word place of the sources\' that the NER reads whole inside an address the model writes -- beside a street, a postcode or both, or after her name, or one the registry knows -- makes the address the user\'s, a tag, in an answer and in a search\'s words; a public address of another town, and one holding a longer name of the model\'s with her town\'s word that the NER reads whole as an organization, as written', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const [town, known] = [identify(keys, 'LOCATION', 'wendlemere').id, identify(keys, 'LOCATION', 'ashcombe').id];
    forgetTagKeys(keys);
    const family = { workspace: WORKSPACE, space: SPACE_TWO, family: 'abab1212cdcd3434efef5656abab7878', namespace: '00000000000000a1' };
    const lives = `She lives in [LOCATION_${town}].`;
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const write: DerivedSourceWriteCall = { memoryId: family.family, namespace: family.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter, family,
        { tier3: [], forms: [{ id: town, form: 'Wendlemere' }] }, shapeOf([lives], family.namespace, false), random).map(encodeBase64url) };
    key.fill(0);
    const source = { source: { texts: [r.page.masked, lives], writes: [r.write, write] } };
    // The address in an answer and in a search's words, the write's own address tag read as "[ADDRESS]"; `overlapping`, every reading the NER
    // gives, as the runtime gives them.
    const written = async (address: string, reads: readonly DoubleName[], overlapping = false, over: object = source): Promise<readonly string[]> => {
        const ner = nerDouble({ names: reads, overlapping });
        const said = await completion(r.call(STEP, over), { ...depsOf(r.world, answerWritten(`The lease is for ${address}.`, [])).deps, ner }, signal(), 20_000);
        const sought = await completion(r.call(STEP, over), { ...depsOf(r.world, callWritten('search', { query: `leases at ${address}` })).deps, ner }, signal(), 20_000);
        const query = sought.answer.step.kind === 'call' ? String(sought.answer.step.call.query) : assert.fail(JSON.stringify(sought.answer.step));
        return [textOf(said.answer.step), query].map((text) => text.replace(/\[ADDRESS_[0-9a-f]{16}_1\]/gu, '[ADDRESS]'));
    };
    // Each part a reading of its own, her town read whole as a city, as the runtime reads them: the address a tag.
    const parts: readonly DoubleName[] = [{ surface: '27 Lantern Row', category: 'street' }, nameOf('Wendlemere', 'LOCATION'), { surface: 'QX7 2WD', category: 'postcode' }];
    for (const address of ['27 Lantern Row, Wendlemere', 'Wendlemere QX7 2WD', '27 Lantern Row, Wendlemere QX7 2WD']) {
        assert.deepEqual(await written(address, parts), ['The lease is for [ADDRESS].', 'leases at [ADDRESS]'], address);
    }
    // After her name, which takes her tag, the NER reading the address whole with her name in it: the rest of the address, a tag.
    const named = 'Elspeth Varrow, 27 Lantern Row, Wendlemere';
    assert.deepEqual(await written(named, [{ surface: named, category: 'address' }, nameOf('Elspeth Varrow', 'PERSON'), ...parts], true),
        [`The lease is for ${r.person}, [ADDRESS].`, `leases at ${r.person}, [ADDRESS]`]);
    // A town the registry knows, which no source of the request writes: the same evidence, the address a tag.
    const registry = { ...source, knownIdentities: [{ id: known, type: 'LOCATION' as const }] };
    assert.deepEqual(await written('27 Lantern Row, Ashcombe', [parts[0]!, nameOf('Ashcombe', 'LOCATION')], false, registry),
        ['The lease is for [ADDRESS].', 'leases at [ADDRESS]']);
    // A public address of another town, alone or after her name, which takes her tag: as written.
    const downing = '10 Downing Street, London';
    const street: DoubleName = { surface: '10 Downing Street', category: 'street' };
    assert.deepEqual(await written(downing, [street, nameOf('London', 'LOCATION')]), [`The lease is for ${downing}.`, `leases at ${downing}`]);
    const hers = `Elspeth Varrow, ${downing}`;
    assert.deepEqual(await written(hers, [{ surface: hers, category: 'address' }, nameOf('Elspeth Varrow', 'PERSON'), street, nameOf('London', 'LOCATION')], true),
        [`The lease is for ${r.person}, ${downing}.`, `leases at ${r.person}, ${downing}`]);
    // A longer name of the model's ending in her town's word, the NER reading it as an organization and her town's word inside it as a city:
    // as written.
    const old = '27 Lantern Row, Old Wendlemere';
    assert.deepEqual(await written(old, [{ surface: old, category: 'address' }, parts[0]!, nameOf('Old Wendlemere', 'ORGANIZATION'), nameOf('Wendlemere', 'LOCATION')], true),
        [`The lease is for ${old}.`, `leases at ${old}`]);
    // A longer name of the model's holding her town's word, the NER reading it whole as an organization, her town's word inside it as a city,
    // and the address whole: as written.
    const club = 'Wendlemere Rovers, 27 Lantern Row, Dunholt';
    assert.deepEqual(await written(club, [{ surface: club, category: 'address' }, nameOf('Wendlemere Rovers', 'ORGANIZATION'), ...parts, nameOf('Dunholt', 'LOCATION')], true),
        [`The lease is for ${club}.`, `leases at ${club}`]);
});

// @lesson -- red with a public name taken for the user's by a word of hers that tells no one (pipeline/derived.ts, sourceOf, holdsUsers): a
// given name the source writes her by alone, a surname of hers written as a given name, an initial and a short surname glued, each makes the
// model's public name a tag the user cannot read.
test('@lesson a name only the model knows stays as written beside the user\'s persons: one holding the given name a write names her by alone, one whose given name is her surname, one an initial and a short surname, or a short name, glued would read; her given name alone is hers where a write names her by it alone, her surname alone not', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const elspeth = r.person.slice(8, 24);
    const im = identify(keys, 'PERSON', 't im').id;
    const na = identify(keys, 'PERSON', 'li na').id;
    forgetTagKeys(keys);
    const family = { workspace: WORKSPACE, space: SPACE_TWO, family: '2222333344445555aaaabbbbccccdddd', namespace: '00000000000000ab' };
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const named = `Signed by [PERSON_${elspeth}], [PERSON_${im}] and [PERSON_${na}].`;
    const write: DerivedSourceWriteCall = { memoryId: family.family, namespace: family.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter, family,
        { tier3: [], forms: [{ id: elspeth, form: 'Elspeth' }, { id: im, form: 'T. Im' }, { id: na, form: 'Li Na' }] }, shapeOf([named], family.namespace, false), random).map(encodeBase64url) };
    key.fill(0);
    const source = { source: { texts: [r.page.masked, named], writes: [r.write, write] } };
    const said = 'Elspeth Barker wrote novels; Quellmore Ashby built the pier; Tim Cook wrote to tim@apple.example; Lina Wertmuller directed films.';
    const names = [nameOf('Elspeth Barker', 'PERSON'), nameOf('Quellmore Ashby', 'PERSON'), nameOf('Tim Cook', 'PERSON'), { surface: 'tim@apple.example', category: 'email' as const },
        nameOf('Lina Wertmuller', 'PERSON')];
    const told = await completion(r.call(STEP, source), depsOf(r.world, answerWritten(said, []), names).deps, signal(), 20_000);
    assert.deepEqual([textOf(told.answer.step), told.counts.asWritten], [said, 5]);
    // Her given name alone is hers where a write names her by it alone, a form a source shows; a word of a name no source writes alone, her
    // surname, the model's.
    const alone = await completion(r.call(STEP, source), depsOf(r.world, answerWritten('Elspeth signed.', []), [nameOf('Elspeth', 'PERSON')]).deps, signal(), 20_000);
    assert.equal(textOf(alone.answer.step), `${r.person} signed.`);
    const surname = await completion(r.call(STEP, source), depsOf(r.world, answerWritten('Varrow signed.', []), [nameOf('Varrow', 'PERSON')]).deps, signal(), 20_000);
    assert.equal(textOf(surname.answer.step), 'Varrow signed.');
});

// @lesson -- red with a tool's argument the model wrote masked by rule 3 whatever it holds: a search for a name the user's data does not hold
// reaches the core as a tag no write holds; red with an identity handed on as no text, which tells no search apart from one never run.
test('@lesson a tool\'s argument the model writes: a value no source shows and the user\'s data does not hold as written, one of the user\'s data its tag; an identity as the masking leaves it, the user\'s parts tagged and the rest as written, never no text; a tag in it held to where it comes from, as an answer\'s', async () => {
    const r = await completionWorld();
    const names = [nameOf('Sergio Mattarella', 'PERSON'), nameOf('Elspeth Varrow', 'PERSON')];
    const { deps } = depsOf(r.world, callWritten('search', { query: 'what Sergio Mattarella said of Elspeth Varrow' }), names);
    assert.deepEqual((await completion(r.call(), deps, signal(), 20_000)).answer.step,
        { kind: 'call', tool: 'search', call: { query: `what Sergio Mattarella said of ${r.person}` }, nameKeys: [] });
    // An identity alike: the graph's start, a filter's participant.
    const graph = depsOf(r.world, callWritten('graph', { start: 'Sergio Mattarella', depth: 1 }), names);
    assert.deepEqual((await completion(r.call(), graph.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'graph', call: { start: 'Sergio Mattarella', depth: 1 }, nameKeys: [] });
    const filter = depsOf(r.world, callWritten('records', { type: 'payment', where: { participant: 'Sergio Mattarella', mentions: 'Elspeth Varrow' } }), names);
    assert.deepEqual((await completion(r.call(), filter.deps, signal(), 20_000)).answer.step,
        { kind: 'call', tool: 'records', call: { type: 'payment', where: { participant: 'Sergio Mattarella', mentions: r.person } }, nameKeys: [] });
    // An identity as the masking leaves it, never no text: one the NER read nothing in, one read in part -- a person inside an organization's
    // name --, and the user's beside the model's, her part tagged; the core's tool reads a tag, and refuses the rest with its next step.
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const maribel = identify(keys, 'PERSON', 'maribel quanstrom').id;
    forgetTagKeys(keys);
    const known = { knownIdentities: [{ id: maribel, type: 'PERSON' as const }] };
    for (const [start, read, masked] of [
        ['Sergio Mattarella', [], 'Sergio Mattarella'], ['Tim Berners-Lee Research Foundation', [nameOf('Tim Berners-Lee', 'PERSON')], 'Tim Berners-Lee Research Foundation'],
        ['Sergio Mattarella and Quanstrom', [nameOf('Sergio Mattarella', 'PERSON')], 'Sergio Mattarella and Quanstrom'],
        ['Elspeth Varrow and Sergio Mattarella', [nameOf('Sergio Mattarella', 'PERSON')], `${r.person} and Sergio Mattarella`],
    ] as const) {
        const asked = depsOf(r.world, callWritten('graph', { start, depth: 1 }), read);
        assert.deepEqual((await completion(r.call(STEP, known), asked.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'graph', call: { start: masked, depth: 1 }, nameKeys: [] }, start);
    }
    // A tag the model writes in an identity, held as an answer's: one a source shows or the registry knows kept, any other REDACTED; a
    // person's erasure key as written.
    const invented = '[PERSON_0000111122223333]';
    for (const [start, kept] of [[r.person, r.person], [`[PERSON_${maribel}]`, `[PERSON_${maribel}]`], [invented, REDACTED], [`ek1_${'a'.repeat(64)}`, `ek1_${'a'.repeat(64)}`]] as const) {
        const tagged = depsOf(r.world, callWritten('graph', { start, depth: 1 }), []);
        assert.deepEqual((await completion(r.call(STEP, known), tagged.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'graph', call: { start: kept, depth: 1 }, nameKeys: [] }, start);
    }
});

// @lesson -- red with a search's step handed back without its names' keys (calls/completion.ts, searchKeys): a partial name the agent's
// masking tags reaches no class by its key, where the client's question reaches it; red with a key beside a name kept as the model wrote
// it, which would tell the core which of the user's classes writes the agent's words; red with keys past what one search carries.
test('@lesson a search\'s step hands back the keys of the names its masking mints a tag for, of what each writes alone, under the request\'s generation: none beside a name kept as the model wrote it, none with no generation, none for another tool\'s call, and past NAME_KEYS_MOST no step', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const quillan = identify(keys, 'PERSON', 'mr quillan').id;
    const key = nameKey(keys, 3, 'P|s|quillan');
    const many = Array.from({ length: NAME_KEYS_MOST + 1 }, (_, i) => `quill${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`);
    const manyKnown = many.map((surname) => ({ id: identify(keys, 'PERSON', `mr ${surname}`).id, type: 'PERSON' as const }));
    forgetTagKeys(keys);
    const known = { knownIdentities: [{ id: quillan, type: 'PERSON' as const }], registryGeneration: 3 };
    const names = [nameOf('Mr Quillan', 'PERSON'), nameOf('Y. Morvellane', 'PERSON')];
    const stepOf = async (written: unknown, over: Parameters<typeof r.call>[1]) => (await completion(r.call(STEP, over), depsOf(r.world, written, names).deps, signal(), 20_000)).answer.step;
    const search = callWritten('search', { query: 'the fee Mr Quillan paid Y. Morvellane' });
    assert.deepEqual(await stepOf(search, known), { kind: 'call', tool: 'search', call: { query: `the fee [PERSON_${quillan}] paid [PERSON_${YSOLDE}]` }, nameKeys: [key] },
        'the name the registry knows: its tag and its surname\'s key; the name a source tags, its tag and none');
    assert.deepEqual(await stepOf(search, { registryGeneration: 3 }), { kind: 'call', tool: 'search', call: { query: `the fee Mr Quillan paid [PERSON_${YSOLDE}]` }, nameKeys: [] },
        'the model\'s own name: as written, and no key beside it');
    assert.deepEqual(await stepOf(search, { ...known, registryGeneration: 0 }), { kind: 'call', tool: 'search', call: { query: `the fee [PERSON_${quillan}] paid [PERSON_${YSOLDE}]` }, nameKeys: [] },
        'a search of no generation: no class holds a key');
    assert.deepEqual(await stepOf(callWritten('record_search', { query: 'the fee Mr Quillan paid' }), known),
        { kind: 'call', tool: 'record_search', call: { query: `the fee [PERSON_${quillan}] paid` }, nameKeys: [] }, 'the records\' search expands no key');
    const crowd = await completion(r.call(STEP, { knownIdentities: manyKnown, registryGeneration: 3 }),
        depsOf(r.world, callWritten('search', { query: `the fees of ${many.map((surname) => `Mr ${surname[0]!.toUpperCase()}${surname.slice(1)}`).join(', ')}` }),
            many.map((surname) => nameOf(`Mr ${surname[0]!.toUpperCase()}${surname.slice(1)}`, 'PERSON'))).deps, signal(), 20_000);
    assert.deepEqual(crowd.answer.step, { kind: 'unusable', why: 'text' }, `${NAME_KEYS_MOST + 1} names the registry knows: past what one search carries`);
});

// @lesson -- red with any condition of the copied keys taken out (calls/completion.ts, copiedAsked, oneEach): a key for a tag the search
// never copied, of a value of no name's type, or under no generation; red with a copied name of no form left keyless, or two names one key:
// how many keys it sends would tell how their names are written; red with a name's key read of another's: the second sends its own; red
// with its first form's canonical read as its identity's: a name pipeline/8 minted with a soft hyphen read as a space sends another key.
test('@lesson a search that copies the question\'s tag of a name sends one key of it, of the question\'s forms as the question sent them, else its own: none for a tag it does not copy, a tag of no name\'s type, or a request of no generation', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    try {
        const [person, email, other] = ['[PERSON_0123456789abcdef]', '[EMAIL_fedcba9876543210]', '[PERSON_00112233445566ff]'];
        const question = `Did ${person} write to ${email} or ${other}?`;
        const forms = [{ id: '0123456789abcdef', form: 'Mr Quellmore' }, { id: 'fedcba9876543210', form: 'Mr Quellmore' }];
        const copied = (texts: readonly string[], generation = 3) => oneEach(copiedAsked(texts, question, forms, keys), keys, generation);
        assert.deepEqual(copied([`the fee ${person} paid`]), [nameKey(keys, 3, 'P|s|quellmore')], 'copied: its surname\'s key');
        assert.deepEqual(copied(['the fee [ORGANIZATION_0123456789abcdef] paid']), [nameKey(keys, 3, 'P|s|quellmore')], 'copied as a row shows it, under another of its tags');
        assert.deepEqual(copied(['the fee Quellmore paid']), [], 'not copied');
        assert.deepEqual(copied([`mail to ${email}`]), [], 'a tag of no name\'s type');
        assert.deepEqual(copied([`the fee ${person} paid`], 0), [], 'no generation');
        assert.deepEqual(copied([`the fee ${other} paid`]), [nameKey(keys, 3, ownText('00112233445566ff'))], 'a name the binding holds no form of: its own');
        assert.deepEqual(oneEach([['0123456789abcdef', 'P|s|quellmore'], ['00112233445566ff', 'P|s|quellmore']], keys, 3),
            [nameKey(keys, 3, 'P|s|quellmore'), nameKey(keys, 3, 'P|s|quellmore')], 'two names of one key\'s text: each sends it');
        assert.deepEqual(oneEach([['0123456789abcdef', 'P|s|quellmore'], ['0123456789abcdef', 'P|s|quellmore']], keys, 3), [nameKey(keys, 3, 'P|s|quellmore')],
            'one name the search writes and copies: one key');
        // A name whose identity is its writing with a soft hyphen read as a space, as pipeline/8 minted it: the key of its identity's canonical,
        // in either order.
        for (const [canonical, writings] of [['ok oro', ['Ok\u00ADoro', 'Ok\u00AD\noro']]] as const) {
            const id = identify(keys, 'PERSON', canonical).id;
            for (const written of [[...writings], [...writings].reverse()]) {
                const bound = written.map((form) => ({ id, form }));
                assert.deepEqual(oneEach(copiedAsked([`the fee [PERSON_${id}] paid`], `Did [PERSON_${id}] write?`, bound, keys), keys, 3),
                    [nameKey(keys, 3, askedText(id, canonical, 'PERSON', written)!)], JSON.stringify(written));
            }
        }
    } finally {
        forgetTagKeys(keys);
    }
});

// @lesson -- red with the continuation's forms left out of the source (calls/completion.ts, requested): a name the question covered, which
// the model wrote in full where the NER read no name, stands in clear in the step sent back to the core.
test('@lesson a name the question covered and the model writes in full takes the question\'s tag, by the question\'s forms, where the NER reads no name', async () => {
    const r = await completionWorld();
    const { deps } = depsOf(r.world, answerWritten('The lease was signed by tobias quellmore.', []), []);
    assert.equal(textOf((await completion(r.call(), deps, signal(), 20_000)).answer.step), `The lease was signed by ${r.tobias}.`);
});

test('@lesson rule 0 for the question\'s own values: two continuations of the same tags and other values give a completion the same bytes, the NER reading the question\'s Tier 3 tag as its placeholder', async () => {
    const fixed = (n: number) => (n === 8 ? new Uint8Array(8).fill(0x42) : random(n));
    const r = await completionWorld();
    const runs: string[] = [];
    for (const amount of ['$9,100.00', '£12.50']) {
        const { answer: asked, request } = await r.askFor(`Did Elspeth Varrow pay ${amount} to Tobias Quellmore?`, fixed);
        const amountTag = tagsOf(asked.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
        const { deps, ner } = depsOf(r.world, callWritten('search', { query: `payments of ${amountTag} to tobias quellmore last spring` }), [nameOf('Tobias Quellmore', 'PERSON')], fixed);
        const { answer } = await completion(r.call(STEP, { request, source: { texts: [r.page.masked], writes: [r.write] }, sourceKeys: [r.world.epoch] }), deps, signal(), 20_000);
        assert.ok(answer.step.kind === 'call' && String(answer.step.call.query).startsWith(`payments of ${amountTag} to [PERSON_`), JSON.stringify(answer.step));
        // The step as its model wrote it, sealed under a nonce of its own: its length alone compared.
        const { written, ...step } = answer;
        runs.push(JSON.stringify({ masked: asked.masked, read: ner.calls, answer: step, written: written?.length }));
    }
    assert.equal(runs[0], runs[1], 'the same bytes');
    assert.ok((runs[0] as string).includes(PLACEHOLDERS.AMOUNT), 'the tag read as its placeholder');
});

// @lesson -- red with a tool's call handed back as the model wrote it (calls/completion.ts, callShape): a name the agent wrote in a
// filter, a query or an identity reaches the core in clear, and its next prompt sends it back to the model.
// @lesson -- red with a step's history placed as the core read it, or a step's length shown (calls/completion.ts, placed and the written
// step): the model reads the tag its own guess became, which tells it the memory holds the name; or the core reads its guess's length.
// @lesson -- red with a step's place found in the prompt's text (calls/completion.ts, placed): a document writing one fails its request.
test('@lesson an agent\'s step comes back sealed as its model wrote it, one width whatever its length, and a later prompt places it where the core names it, as written, when the model reads it; a text that writes what a place looked like is read as written; a step of another request refused before the model reads a word', async () => {
    const r = await completionWorld();
    const ask = (written: unknown, model = STEP) => {
        const { deps, chat } = depsOf(r.world, written);
        return { run: () => completion(r.call(model), deps, signal(), 20_000), chat };
    };
    const guess = callWritten('search', { query: 'payments of Tobias Quellmore' });
    const first = await ask(guess).run();
    assert.ok(first.answer.step.kind === 'call' && String(first.answer.step.call.query).includes('[PERSON_'), 'the core runs it masked');
    const sealed = first.answer.written ?? assert.fail('no step as written');
    const longer = (await ask(callWritten('search', { query: `payments of Tobias Quellmore ${'and others '.repeat(20)}` })).run()).answer.written;
    assert.equal(longer?.length, sealed.length, 'one width whatever its length');
    // The next prompt places it where the core names it: the model reads its guess as it wrote it, its breaks moved by what the step adds.
    const head = 'The steps so far:\nStep 1. Your call: ';
    const prompt = `${head}\nIts reply: {}\nStep 2.`;
    const next = ask(answerWritten('TEST', []), { ...STEP, prompt, cacheBreaks: [prompt.indexOf('\nIts reply')], written: [{ at: head.length, step: sealed }] });
    await next.run();
    const read = next.chat.calls[0]!;
    const asWritten = JSON.stringify({ tool: 'search', query: 'payments of Tobias Quellmore' });
    assert.equal(read.prompt, `${head}${asWritten}\nIts reply: {}\nStep 2.`, 'the guess as written, no tag of it');
    assert.deepEqual(read.cacheBreaks, [prompt.indexOf('\nIts reply') + asWritten.length], 'the break moved by what the step adds');
    // A text that writes what a place looked like, a document's or a question's, places nothing: the model reads it as written.
    const looksLike = `${head}\u27E6written 0\u27E7\nIts reply: {}`;
    const asText = ask(answerWritten('TEST', []), { ...STEP, prompt: looksLike, cacheBreaks: [] });
    await asText.run();
    assert.equal(asText.chat.calls[0]?.prompt, looksLike, 'as written');
    // A step sealed for another request: the core's defect, refused before the model.
    const other = await completionWorld();
    const foreign = (await (() => { const { deps } = depsOf(other.world, guess); return completion(other.call(STEP), deps, signal(), 20_000); })()).answer.written!;
    const refused = ask(answerWritten('TEST', []), { ...STEP, prompt, cacheBreaks: [], written: [{ at: head.length, step: foreign }] });
    assert.equal(await refusalOf(refused.run), 'material_unauthentic', 'another request\'s step');
    assert.equal(refused.chat.calls.length, 0, 'the model never asked');
});

// @lesson -- red with a step past its width sealed whole (calls/completion.ts, completion): its length tells the core how long the model's
// guess was, and a later prompt shows the model more than a step is shown.
test('@lesson a step past the width a step is sealed at comes back at that width, a note in its place that says so, which a later prompt shows the model', async () => {
    const r = await completionWorld();
    const sealedOf = async (written: unknown) => {
        const { deps } = depsOf(r.world, written);
        return (await completion(r.call(), deps, signal(), 20_000)).answer.written ?? assert.fail('no step as written');
    };
    const short = await sealedOf(callWritten('search', { query: 'payments of Tobias Quellmore' }));
    const long = await sealedOf(callWritten('search', { query: `payments of Tobias Quellmore ${'and others '.repeat(Math.ceil(WRITTEN_STEP_BYTES / 11))}` }));
    assert.equal(long.length, short.length, 'one width');
    const head = 'The steps so far:\nStep 1. Your call: ';
    const prompt = `${head}\nIts reply: {}`;
    const { deps, chat } = depsOf(r.world, answerWritten('TEST', []));
    await completion(r.call({ ...STEP, prompt, written: [{ at: head.length, step: long }] }), deps, signal(), 20_000);
    assert.equal(chat.calls[0]?.prompt, `${head}{"note":"this step was longer than a step is shown again"}\nIts reply: {}`, 'the note in its place');
});

// @lesson -- red with a step sealed for no request, or for no use, of its own (custody/requestSealed.ts, associated): a core hands one
// request's step to another's prompt, or a released answer's part, which the destination's model wrote, to the chat model as a step.
test('@lesson a step opens for its request and its use alone: one sealed for another request of this masker, or this request\'s released part sealed for its edge, refused before the model reads a word', async () => {
    const r = await completionWorld();
    const head = 'The steps so far:\nStep 1. Your call: ';
    const prompt = `${head}\nIts reply: {}`;
    const presented = async (step: string) => {
        const { deps, chat } = depsOf(r.world, answerWritten('TEST', []));
        const outcome = await completion(r.call({ ...STEP, prompt, written: [{ at: head.length, step }] }), deps, signal(), 20_000)
            .then(() => 'answered', (error: unknown) => (error instanceof MaskerRefused ? error.code : `thrown ${String(error)}`));
        return [outcome, chat.calls.length];
    };
    const other = await r.askFor('Did Tobias Quellmore pay Elspeth Varrow?');
    const theirs = await (async () => {
        const { deps } = depsOf(r.world, callWritten('search', { query: 'payments of Tobias Quellmore' }));
        return (await completion(r.call(STEP, { request: other.request }), deps, signal(), 20_000)).answer.written ?? assert.fail('no step as written');
    })();
    assert.deepEqual(await presented(theirs), ['material_unauthentic', 0], 'another request\'s step, of this masker');
    const opened = openContinuation(r.request.continuation, (kid) => r.world.custody.continuationKey(kid), r.world.clock(), { op: 'search', ph: 'answer' });
    assert.ok(opened.ok);
    const key = r.world.custody.currentContinuationKey();
    const part = sealReleased(key, opened.body.mid, new TextEncoder().encode(JSON.stringify({ tool: 'search', query: 'payments of Tobias Quellmore' })), random);
    key.key.fill(0);
    assert.deepEqual(await presented(part), ['material_unauthentic', 0], 'this request\'s released part, as a step');
});

test('@lesson a tool\'s call is masked member by member as tool.mask masks it: an identity and a filter\'s words by the source\'s tags, a type and the catalog\'s names as written, a query\'s words masked, nothing else touched', async () => {
    const r = await completionWorld();
    const records = callWritten('records', { type: 'payment', where: { participant: 'Elspeth Varrow', field: { payer: 'Glenmarrow Freight Ltd' }, event_in: '2025-03-04' } });
    const a = depsOf(r.world, records, []);
    assert.deepEqual((await completion(r.call(), a.deps, signal(), 20_000)).answer.step, {
        kind: 'call', tool: 'records', call: { type: 'payment', where: { participant: r.person, field: { payer: r.freight }, event_in: '2025-03-04' } }, nameKeys: [],
    });
    const b = depsOf(r.world, callWritten('entity', { tag: 'Y. Morvellane', list: 'records' }), []);
    assert.deepEqual((await completion(r.call(), b.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'entity', call: { tag: `[PERSON_${YSOLDE}]`, list: 'records' }, nameKeys: [] });
    const c = depsOf(r.world, callWritten('search', { query: 'what Elspeth Varrow paid in March' }), []);
    assert.deepEqual((await completion(r.call(), c.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'search', call: { query: `what ${r.person} paid in March` }, nameKeys: [] });
    const d = depsOf(r.world, callWritten('read', { doc: `doc_${MEMORY_ID}`, page: 2 }), []);
    assert.deepEqual((await completion(r.call(), d.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'read', call: { doc: `doc_${MEMORY_ID}`, page: 2 }, nameKeys: [] });
    // A member held to its form: a document's id of no grammar holds the call back, by its member.
    const e = depsOf(r.world, callWritten('read', { doc: 'Elspeth Varrow', page: 2 }), []);
    assert.deepEqual((await completion(r.call(), e.deps, signal(), 20_000)).answer.step, { kind: 'held', tool: 'read', strays: [], malformed: ['doc'], uncatalogued: [] });
});

// @lesson -- red with the agent's history no tool of its steps (packages/masker-wire, AGENT_TOOL_NAMES): a step of unit_history comes back
// as a tool the masker does not know; red with its record read as any list (envelope/payload.ts): one of a Space no read names runs.
test('@lesson the agent\'s unit_history is read by the completion, its record and its cursor as written, nothing masked; a record of a Space the request does not read, or of no record\'s id, held back by its member', async () => {
    const r = await completionWorld();
    const id = MEMORY_ID;
    const a = depsOf(r.world, callWritten('unit_history', { record: [SPACE_TWO, id], cursor: [19_000, id, 1] }), []);
    assert.deepEqual((await completion(r.call(), a.deps, signal(), 20_000)).answer.step,
        { kind: 'call', tool: 'unit_history', call: { record: [SPACE_TWO, id], cursor: [19_000, id, 1] }, nameKeys: [] });
    for (const record of [[spaceIdOf('elsewhere'), id], [SPACE, 'Elspeth Varrow']]) {
        const b = depsOf(r.world, callWritten('unit_history', { record }), []);
        assert.deepEqual((await completion(r.call(), b.deps, signal(), 20_000)).answer.step, { kind: 'held', tool: 'unit_history', strays: [], malformed: ['record'], uncatalogued: [] },
            JSON.stringify(record));
    }
});

// @lesson -- red with the agent's graph unread (packages/masker-wire, AGENT_ONLY_TOOLS): the agent's step of graph is no tool, and its
// identity comes back unmasked as a tool the masker does not know; red with its start not required (tools.ts): a graph from nowhere runs.
test('@lesson the agent\'s graph is read by the completion, its identity masked, its depth and roles held to their forms; a graph of no form, or of no start, held back by its members before any tool, never their values', async () => {
    const r = await completionWorld();
    const a = depsOf(r.world, callWritten('graph', { start: 'Elspeth Varrow', depth: 2, roles: ['payer'] }), []);
    assert.deepEqual((await completion(r.call(), a.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'graph', call: { start: r.person, depth: 2, roles: ['payer'] }, nameKeys: [] });
    const b = depsOf(r.world, callWritten('graph', { start: 'Elspeth Varrow', depth: 0 }), []);
    assert.deepEqual((await completion(r.call(), b.deps, signal(), 20_000)).answer.step, { kind: 'held', tool: 'graph', strays: [], malformed: ['depth'], uncatalogued: [] });
    const c = depsOf(r.world, callWritten('graph', { depth: 1, roles: ['payer'] }), []);
    assert.deepEqual((await completion(r.call(), c.deps, signal(), 20_000)).answer.step, { kind: 'held', tool: 'graph', strays: [], malformed: ['start'], uncatalogued: [] });
});

// @lesson -- red with a member no entry names passed through (calls/completion.ts, callShape): the agent's "why", the prose it wrote beside
// a tool's members, reaches the core with a name in clear.
test('@lesson a member no entry names holds the call back, named by its masked name and never its value; a type or a field the catalog does not hold by its member; a tool none is handed back by its masked name', async () => {
    const r = await completionWorld();
    const a = depsOf(r.world, callWritten('records', { type: 'payment', why: 'the payments Elspeth Varrow made' }), []);
    const stray = (await completion(r.call(), a.deps, signal(), 20_000)).answer;
    assert.deepEqual(stray.step, { kind: 'held', tool: 'records', strays: ['why'], malformed: [], uncatalogued: [] });
    assert.ok(!JSON.stringify(stray).includes('Elspeth') && !JSON.stringify(stray).includes('payments'), 'no value of it');
    const b = depsOf(r.world, callWritten('records', { type: 'payment', 'Elspeth Varrow': 1 }), []);
    assert.deepEqual((await completion(r.call(), b.deps, signal(), 20_000)).answer.step, { kind: 'held', tool: 'records', strays: [r.person], malformed: [], uncatalogued: [] });
    const c = depsOf(r.world, callWritten('records', { type: 'invoice' }), []);
    assert.deepEqual((await completion(r.call(), c.deps, signal(), 20_000)).answer.step, { kind: 'held', tool: 'records', strays: [], malformed: [], uncatalogued: ['type'] });
    const d = depsOf(r.world, callWritten('Elspeth Varrow', { query: 'x' }), []);
    assert.deepEqual((await completion(r.call(), d.deps, signal(), 20_000)).answer.step, { kind: 'unknown_tool', tool: r.person });
});

// @lesson -- red with the read's filters passed on (packages/masker-wire, AGENT_TOOL_MEMBERS): the agent's nearest records read every
// writer's rows as if filtered, a tool that reads no filter dropping it in silence.
test('@lesson the read\'s filters are no member of an agent\'s step: a step naming "writers" or "source" is held back by its name', async () => {
    const r = await completionWorld();
    for (const [tool, call, stray] of [['record_search', { query: 'payments', writers: ['mine'] }, 'writers'], ['records', { type: 'payment', source: 'said' }, 'source']] as const) {
        const { deps } = depsOf(r.world, callWritten(tool, call), []);
        assert.deepEqual((await completion(r.call(), deps, signal(), 20_000)).answer.step, { kind: 'held', tool, strays: [stray], malformed: [], uncatalogued: [] }, tool);
    }
});

test('the agent\'s computation is one step held to its form, its texts masked; a step of no form held back by its members', async () => {
    const r = await completionWorld();
    const a = depsOf(r.world, callWritten('private', { op: 'sum', values: [r.amount, `[RESULT_${r.results}_1]`] }), []);
    assert.deepEqual((await completion(r.call(), a.deps, signal(), 20_000)).answer.step, { kind: 'call', tool: 'private', call: { op: 'sum', values: [r.amount, `[RESULT_${r.results}_1]`] }, nameKeys: [] });
    const b = depsOf(r.world, callWritten('private', { op: 'sum', values: [r.amount], rows: [r.amount] }), []);
    assert.deepEqual((await completion(r.call(), b.deps, signal(), 20_000)).answer.step, { kind: 'held', tool: 'private', strays: [], malformed: ['values', 'rows'], uncatalogued: [] });
});

// @lesson -- red with an agent's answer handed back of no word on where it comes from (calls/completion.ts, shapeOf): an answer beyond the
// memory read as the memory's, or the end read off its words. Each step is held to its strict schema: one of no such field is no step.
test('@lesson an agent\'s answer carries where it says it comes from, as the model wrote it; a step with no such field, one of another, a member the schema has not, one of its members missing, a call not one JSON object in a text, or an answer and a call at once, is no step of the schema', async () => {
    const r = await completionWorld();
    for (const from of ANSWER_FROM) {
        const { deps } = depsOf(r.world, answerWritten('A harbour fee is paid each spring.', [], from), []);
        const step = (await completion(r.call(), deps, signal(), 20_000)).answer.step;
        assert.equal(step.kind === 'answer' ? step.from : step.kind, from, from);
    }
    const unusable = { kind: 'unusable', why: 'form' };
    const steps: unknown[] = [
        { tool: 'answer', call: null, answer: { text: 'A fee.', rows: [] } }, { tool: 'answer', call: null, answer: { text: 'A fee.', rows: [], from: 'stated' } },
        { tool: 'answer', call: null, answer: { text: 'A fee.', rows: [], from: 'memory', stated: true } }, { tool: 'answer', text: 'A fee.', rows: [], from: 'memory' },
        { tool: 'answer', call: '{}', answer: { text: 'A fee.', rows: [], from: 'memory' } }, { tool: 'search', call: { query: 'the fee' }, answer: null },
        { tool: 'search', call: 'the fee', answer: null }, { tool: 'search', call: '["the fee"]', answer: null }, { tool: 'search', query: 'the fee' },
        { tool: 'search', call: '{"query":"the fee"}', answer: { text: 'A fee.', rows: [], from: 'memory' } },
        // A step of two of the schema's members alone, or of its three and one more: no tool none names, nor a tool's call.
        { tool: 'Elspeth Varrow', answer: null }, { tool: 'search', call: '{"query":"the fee"}', answer: null, why: 'x' },
    ];
    for (const written of steps) {
        const { deps } = depsOf(r.world, written, []);
        assert.deepEqual((await completion(r.call(), deps, signal(), 20_000)).answer.step, unusable, JSON.stringify(written));
    }
    // The direct answer's alike: its text, its rows' numbers and where it comes from, exactly.
    for (const written of [{ text: 'A fee.', rows: [1] }, { text: 'A fee.', rows: [1], from: 'memory', stated: true }, { text: 'A fee.', rows: [1], from: 'both' }]) {
        const { deps } = depsOf(r.world, written, []);
        assert.deepEqual((await completion(r.call({ purpose: 'answer', prompt: 'The rows:', cacheBreaks: [] }), deps, signal(), 20_000)).answer.step, unusable, JSON.stringify(written));
    }
});

// @lesson -- red where a step past what the masker's model reads whole is handed back as one of no form: the agent tells the model it wrote
// no step of the shape asked, and the model writes the same step again.
test('what the masker does not mask is no step, the masking never asked: no JSON, no object or a direct answer off its schema unusable by its form, a text past what the NER reads whole by its length', async () => {
    const r = await completionWorld();
    for (const [what, model, answered, why] of [
        ['no JSON', STEP, { answer: null, json: false, asks: 2 }, 'form'],
        ['an array', STEP, { answer: [1], json: true, asks: 1 }, 'form'],
        ['a direct answer of no "from"', { ...STEP, purpose: 'answer' as const }, { answer: { text: 'x', rows: [] }, json: true, asks: 1 }, 'form'],
        ['a text past the NER\'s', STEP, { answer: answerWritten('a '.repeat(MAX_CONTENT_UNITS), []), json: true, asks: 1 }, 'length'],
    ] as const) {
        const ner = nerDouble({ names: READS });
        const deps = { custody: r.world.custody, clock: r.world.clock, ner, random, turns: createTurns(1, 8), chat: chatDouble(() => answered as ChatAnswered), release: null, releases: new ReleaseLedger(r.world.clock()) };
        const { answer } = await completion(r.call(model), deps, signal(), 20_000);
        assert.deepEqual([answer.step, answer.asks, ner.calls.length], [{ kind: 'unusable', why }, answered.asks, 0], what);
    }
});

// @lesson -- red with the masking's refusal of the model's text thrown (calls/completion.ts, TEXT_REFUSALS): a text holding a lone
// surrogate fails the whole search, its refusal telling the client to fix an envelope it did not get wrong.
test('@lesson a text the masking refuses for what it holds is no step, unusable by its text, with the model\'s requests: a lone surrogate in a step\'s answer, in a search\'s words or in a direct answer; a text the NER refuses', async () => {
    const r = await completionWorld();
    for (const [what, model, written] of [
        ['an answer', STEP, answerWritten('Paid \ud83d to the harbour.', [])],
        ['a search\'s words', STEP, callWritten('search', { query: 'fees paid \ud83d to the harbour' })],
        ['a direct answer', { ...STEP, purpose: 'answer' as const }, directWritten('Paid \ud83d.', [1])],
    ] as const) {
        const { deps } = depsOf(r.world, written);
        const { answer } = await completion(r.call(model), deps, signal(), 20_000);
        assert.deepEqual([answer.step, answer.asks], [{ kind: 'unusable', why: 'text' }, 1], what);
    }
    // An NER that will not read the text as given, as the runtime refuses a form it does not take: the same, the request never failed.
    const { deps } = depsOf(r.world, answerWritten('Elspeth Varrow paid the harbour.', []));
    const refusing: NerPort = { identity: deps.ner.identity, maxChars: deps.ner.maxChars, detect: async () => { throw new NerRefused(); } };
    const { answer } = await completion(r.call(), { ...deps, ner: refusing }, signal(), 20_000);
    assert.deepEqual([answer.step, answer.asks], [{ kind: 'unusable', why: 'text' }, 1], 'a text the NER refuses');
});

// @lesson -- a direct answer the core never takes masked all the same: a detection of the NER on every agent's turn, for a text no reply
// shows.
test('a direct answer that is not the rows\', or rests on none of them, comes back of no text and resting on no row, where it says it comes from, the masking never asked: none of its words reaches the core', async () => {
    const r = await completionWorld();
    for (const [rows, from] of [[[1], 'knowledge'], [[1], 'unknown'], [[], 'memory']] as const) {
        const { deps, ner } = depsOf(r.world, directWritten('Elspeth Varrow paid nothing that the rows say.', rows, from));
        const { answer, counts } = await completion(r.call({ purpose: 'answer', prompt: 'The rows:', cacheBreaks: [] }), deps, signal(), 20_000);
        assert.deepEqual([answer.step, ner.calls.length, counts.texts], [{ kind: 'answer', text: '', rows: [], from, faults: { handles: [], tags: [], forms: 0 }, unanswered: [] }, 0, 0], from);
    }
});

// @lesson -- a refusal met once the model answered carries no requests: the request's line counts none of the model's calls it paid for.
test('a refusal met once the model answered -- the masking\'s turn full -- carries the requests the model was sent', async () => {
    const r = await completionWorld();
    const { deps } = depsOf(r.world, answerWritten('Elspeth Varrow paid.', []));
    const full = { ...deps, turns: createTurns(1, 0) };
    const held = await full.turns.take(signal());
    try {
        await assert.rejects(completion(r.call(), full, signal(), 20_000), (error: unknown) => error instanceof MaskerRefused && error.code === 'masker_busy' && error.asks === 1);
    } finally {
        held();
    }
});

test('a model\'s refusal is the completion\'s, as the model\'s port threw it, the masking never asked', async () => {
    const r = await completionWorld();
    const ner = nerDouble({ names: READS });
    const deps = { custody: r.world.custody, clock: r.world.clock, ner, random, turns: createTurns(1, 8), chat: chatDouble(() => { throw new MaskerRefused('model_refused', 2); }), release: null, releases: new ReleaseLedger(r.world.clock()) };
    await assert.rejects(completion(r.call(), deps, signal(), 20_000), (error: unknown) => error instanceof MaskerRefused && error.code === 'model_refused' && error.asks === 2);
    assert.equal(ner.calls.length, 0);
});

/** A mark as a client seals it, its names and the zeros to CLEAR_WIDTH. */
const markOf = (names: readonly string[]) => ({ clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) });

/** A document of the release's reads: its first search's one row, which the prompts' `[1]` shows. */
const DOC = `doc_${'d'.repeat(32)}`;
const FIRST_ROW = { kind: 'passage', documentId: DOC, ordinal: 1 } as const;
const FIRST_READ: LedgerSummary = {
    reads: [{ step: 0, tool: 'search', set: '#0', why: 'ranked', whole: false, rows: [shownKey(FIRST_ROW)], values: [], twice: { units: [], more: [] }, inClear: false }],
    computations: [], first: [{ documentId: DOC, ordinal: 1 }], shown: [FIRST_ROW],
};

/** A release of a request as the core asks it for the masker's own edge: the tags its audit line names, the first read's candidates. */
const releaseOf = (call: CompletionCall, tags: readonly string[]): ReleaseCall => ({
    ...call, release: { tags, ledger: FIRST_READ, candidates: { tags: slotTagsIn(call.model.prompt), ...candidatesOf(FIRST_READ, []) }, reply: { edge: true } },
});

/**
 * The completion world's request asked again with a mark, in clear, for an answer, the release configured, the masker's book started the
 * skew before: its call by the model's call, the deps with a release double answering as `answered` says and a chat double that answers
 * `chatWritten`; what a release sealed for the masker's own edge came to, opened as the edge opens it; and a marked question, sealed now.
 */
async function markedWorld(names: readonly string[], answered: Parameters<typeof releaseDouble>[0], chatWritten: unknown = directWritten('TEST chat', [1])) {
    const r = await completionWorld();
    const releases = new ReleaseLedger(r.world.clock());
    r.world.clock.advance(ENVELOPE_SKEW_SECONDS * 1000);
    const ask = { custody: r.world.custody, clock: r.world.clock, ner: nerDouble({ names: READS }), random, turns: createTurns(1, 8), releasing: true };
    const marked = () => r.world.questionCall({}, { header: { consent: { mode: 'clear' }, rpk: r.world.reply.jwk },
        payload: { question: ASKED, spaces: [SPACE, SPACE_TWO], want: 'answer', ...markOf(names) } });
    const first = marked();
    const asked = (await questionMask(first, ask, signal())).answer;
    const request = { continuation: asked.continuation, question: asked.masked };
    const release = releaseDouble(answered);
    const chat = chatDouble((): ChatAnswered => ({ answer: chatWritten, json: true, asks: 1 }));
    const deps = { custody: r.world.custody, clock: r.world.clock, ner: nerDouble({ names: READS }), random, turns: createTurns(1, 8), chat, release, releases };
    const direct: Omit<CompletionModelCall, 'project'> = { purpose: 'answer', prompt: `The question: ${asked.masked}\n[1] ${r.page.masked}`, cacheBreaks: [] };
    // The agent's last answer on the same prompt: its release's own schema, its rows of any form.
    const last: Omit<CompletionModelCall, 'project'> = { ...direct, purpose: 'release' };
    const continued = openContinuation(asked.continuation, (kid) => r.world.custody.continuationKey(kid), r.world.clock(), { op: 'search', ph: 'answer' });
    assert.ok(continued.ok);
    const opened = (answer: ReleaseAnswer): ReleasedTail => {
        const frame = 'sealed' in answer ? openReleased(answer.sealed, (kid) => r.world.custody.continuationKey(kid), continued.body.mid) : null;
        return decodeFrame(frame ?? new Uint8Array())?.find((s) => s.place === 'released')?.released ?? assert.fail(`no released place: ${JSON.stringify(answer)}`);
    };
    return {
        ...r, asked, release, chat, deps, opened, ask, first, marked, last,
        call: (model: Omit<CompletionModelCall, 'project'> = direct, over: Parameters<typeof r.call>[1] = {}) => r.call(model, { request, ...over }),
    };
}

/** The custody as it is, each opening of a workspace's root key counted. */
function counting(custody: CompletionDeps['custody'], count: () => void): CompletionDeps['custody'] {
    return { ...custody, openRoot: (...args: Parameters<typeof custody.openRoot>) => { count(); return custody.openRoot(...args); } };
}

// @lesson -- red with the release sent to the completion's own model, a name shown before its admission or twice (calls/releaseCall.ts), or
// what its model wrote masked again: the name the asker marked reaches a model of the core's, a model twice, or the reader not as written.
test('@lesson a marked name tied by its canonical to a tag the prompt shows is admitted, no model called, then shown in clear to the release\'s destination alone, once a request, as the asker wrote it, the other tags kept, tied once; what its model wrote sealed for its reader as written', async () => {
    const m = await markedWorld(['glenmarrow freight LTD.'], () => ({ answer: directWritten('Glenmarrow Freight Ltd pays the fee.', [1]), json: true }));
    let unwrapped = 0;
    const deps = { ...m.deps, custody: counting(m.deps.custody, () => { unwrapped += 1; }) };
    const admitted = releaseAdmit(m.call(), deps);
    assert.deepEqual(admitted.answer, { tags: [m.freight], marks: [[0]], unused: 0, destination: 'test-destination', retentionDays: 30 });
    assert.deepEqual([m.release.calls.length, m.chat.calls.length], [0, 0], 'the admission calls no model');
    const { answer, counts } = await release(releaseOf(m.call(), admitted.answer.tags), deps, signal(), 20_000, () => {});
    assert.deepEqual([m.release.calls.length, m.chat.calls.length], [1, 0], 'the destination alone, once');
    assert.equal(unwrapped, 1, 'the source\'s key unwrapped at the admission alone: the release shows the names it tied');
    const shown = m.release.calls[0]!;
    assert.ok(shown.prompt.includes('glenmarrow freight LTD.') && !shown.prompt.includes(m.freight), 'the tag shown as the asker wrote its name');
    assert.ok(shown.prompt.includes(m.person), 'a tag no name marks stays a tag');
    assert.deepEqual([shown.schema, shown.timeoutMs], [DIRECT_ANSWER_SCHEMA, 18_000], 'its schema; the call\'s budget less the sealing\'s margin');
    const tail = m.opened(answer);
    assert.deepEqual([tail.from, tail.text, tail.picks.rows], ['memory', 'Glenmarrow Freight Ltd pays the fee.', [true]], 'as its model wrote it');
    assert.deepEqual([counts.asks, counts.released, counts.destination, counts.model, counts.releasedTags], [1, 1, 'test-destination', 'test-release-model', m.freight]);
    // The same request again: admitted, no tag; released, nothing shown.
    assert.deepEqual(releaseAdmit(m.call(), m.deps).answer.tags, [], 'one release a request');
    const again = await release(releaseOf(m.call(), admitted.answer.tags), m.deps, signal(), 20_000, () => {});
    assert.deepEqual([m.release.calls.length, again.answer], [1, { answered: false }], 'claimed once: nothing sent, and it could not answer');
});

// @lesson -- red with a released answer kept otherwise than sealed whole under what it is bound to (calls/releaseCall.ts, keptOf): the thread
// keeps what another answer's id, another conversation, another turn, another owner or other families open, a length that tells the
// text's, a name's erasure key twice, which the core's reader refuses, or its text alone; or a release of no turn keeping one.
test('@lesson a released answer a chat\'s thread keeps is sealed under the Space\'s epoch, bound to its answer\'s id, its conversation and its turn as its continuation names them, its owner and the families it showed, one length whatever it holds, with each name it was shown once by its erasure key', async () => {
    const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('TEST', [1]), json: true }));
    const call = releaseOf(m.call(), [m.freight]);
    const keep = { epochKeys: [m.world.epoch], currentEpoch: m.world.epoch.counter, answerId: '8'.repeat(32), owner: 'subject:TEST-owner' };
    const turn = { cv: `conv_${'c'.repeat(24)}`, mg: `0${'d'.repeat(31)}` };
    const shown = [{ tag: m.freight, type: 'ORGANIZATION', name: 'Glenmarrow Freight Ltd', mark: 0 }, { tag: m.person, type: 'ORGANIZATION', name: 'glenmarrow freight ltd', mark: 1 }] as const;
    const tail = (text: string): ReleasedTail => ({ from: 'memory', complete: false, total: 0, text, picks: { rows: [true], reads: [], units: [], handles: [] } });
    const short = keptOf(call, m.deps, keep, tail('Glenmarrow Freight Ltd pays.'), shown, turn);
    const long = keptOf(call, m.deps, keep, tail(`Glenmarrow Freight Ltd pays ${'the fee '.repeat(40)}.`), shown, turn);
    assert.equal(await refusalOf(async () => keptOf(call, m.deps, keep, tail('TEST'), shown, {})), 'operation_mismatch', 'a release of no turn keeps none');
    const keys = m.world.custody.openRoot(WORKSPACE, m.world.root);
    const key = m.world.custody.openEpochKey(WORKSPACE, SPACE, m.world.epoch, 'decrypt');
    const bound = { workspace: WORKSPACE, space: SPACE, family: keep.answerId, conversation: turn.cv, message: turn.mg, owner: keep.owner, families: ['ORGANIZATION'] as const };
    try {
        assert.deepEqual(short.erasureKeys, [erasureKey(keys, canonicalName('Glenmarrow Freight Ltd', 'ORGANIZATION'))], 'one key a name, as a person\'s erasure computes it');
        assert.deepEqual(openReleasedAnswer(key, bound, Buffer.from(short.blob, 'base64url')), tail('Glenmarrow Freight Ltd pays.'),
            'its released place whole: where it comes from, complete or not, its total, its text and its picks');
        for (const [what, other] of [['answer\'s id', { family: '9'.repeat(32) }], ['conversation', { conversation: `conv_${'f'.repeat(24)}` }], ['turn', { message: `1${'d'.repeat(31)}` }],
            ['owner', { owner: 'subject:TEST-another' }], ['families', { families: ['ORGANIZATION', 'LOCATION'] }]] as const) {
            assert.throws(() => openReleasedAnswer(key, { ...bound, ...other }, Buffer.from(short.blob, 'base64url')), `bound to its ${what}`);
        }
        assert.equal(Buffer.from(short.blob, 'base64url').length, Buffer.from(long.blob, 'base64url').length, 'one length whatever it holds');
        // A name whose tag may write another type than its project's: bound to both; to each a name has where no context typed it yet; another name's to none.
        for (const [names, families] of [[[[m.freight.slice(-17, -1), 'PERSON']], ['PERSON', 'ORGANIZATION']], [[[m.freight.slice(-17, -1), null]], ['PERSON', 'ORGANIZATION', 'LOCATION']],
            [[['0'.repeat(16), null]], ['ORGANIZATION']]] as const) {
            const reply = { rendering: { names } } as unknown as ReleaseCall['release']['reply'];
            const { blob } = keptOf({ ...call, release: { ...call.release, reply } }, m.deps, keep, tail('TEST'), shown, turn);
            assert.equal(openReleasedAnswer(key, { ...bound, families }, Buffer.from(blob, 'base64url')).text, 'TEST', families.join());
        }
    } finally {
        key.fill(0);
        forgetTagKeys(keys);
    }
});

// @lesson -- red with a release that cannot answer sealed for its reader (calls/releaseCall.ts, release and tailOf): its request ends on
// no answer where its agent could read on, masked; and red with one told from another by more than the one bit, the core reading why.
test('@lesson a release seals an answer alone; every way it cannot answer -- a refusal, a model that did not answer or failed of no class, an answer of no JSON, of no text or of invisible characters alone, one past the released text\'s width, a deadline passed once the names were sent -- answers that alone, the same bytes each time', async () => {
    const answers = new Set<string>();
    const failing = () => { throw new TypeError('TEST a socket closed'); };
    for (const [what, answered] of [
        ['refused', () => ({ failed: 'refused' })], ['unavailable', () => ({ failed: 'unavailable' })], ['misconfigured', () => ({ failed: 'misconfigured' })],
        ['no JSON', () => ({ answer: null, json: false })], ['an error of no class', failing],
        ['no text', () => ({ answer: directWritten('   ', [1]), json: true })], ['invisible characters alone', () => ({ answer: directWritten('​⁠⁢', [1]), json: true })],
        ['past its width', () => ({ answer: directWritten(`Glenmarrow Freight Ltd ${'pays. '.repeat(Math.ceil(RELEASED_TEXT_BYTES / 6))}`, [1]), json: true })],
    ] as const) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], answered as Parameters<typeof releaseDouble>[0]);
        const { answer } = await release(releaseOf(m.call(), releaseAdmit(m.call(), m.deps).answer.tags), m.deps, signal(), 20_000, () => {});
        assert.equal(m.release.calls.length, 1, what);
        answers.add(JSON.stringify(answer));
    }
    // The deadline passed once the names were sent: the call cut, its last word that it could not answer.
    const cut = new AbortController();
    const late = await markedWorld(['Glenmarrow Freight Ltd'], () => { cut.abort(new Error('TEST the deadline')); throw new Error('TEST cut'); });
    const words: ReleaseAnswer[] = [];
    await assert.rejects(release(releaseOf(late.call(), releaseAdmit(late.call(), late.deps).answer.tags), late.deps, cut.signal, 20_000, ({ answer }) => { words.push(answer); }));
    answers.add(JSON.stringify(words[0]));
    assert.deepEqual([...answers], ['{"answered":false}'], 'one bit, the same bytes');
    // The control: an answer, sealed as its model wrote it.
    const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('Glenmarrow Freight Ltd pays.', [1]), json: true }));
    assert.equal(m.opened((await release(releaseOf(m.call(), releaseAdmit(m.call(), m.deps).answer.tags), m.deps, signal(), 20_000, () => {})).answer).text, 'Glenmarrow Freight Ltd pays.');
});

// @lesson -- red with a release's answer read and sealed with nothing to catch a throw (calls/releaseCall.ts, release): a count the core
// planted past the frame's 32 bits makes the sealing throw only where the model's answer rests on its unit's row, a 500 that tells it so.
test('@lesson where reading or sealing what the destination wrote throws on what the core composed -- a count of units past 32 bits, which the answer\'s row picks --, the release answers that it could not answer', async () => {
    const line = { documentId: DOC, table: 1, line: 1, value: null, day: null };
    const unit = { unit: 'TEST unit', values: [line, { ...line, line: 2 }] };
    const ledger: LedgerSummary = { ...FIRST_READ, reads: [{ ...FIRST_READ.reads[0]!, twice: { units: [unit], more: [['L', 0xffff_ffff], ['M', 0xffff_ffff]] } }] };
    const came: string[] = [];
    for (const rows of [[1], []] as const) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: releaseWritten('Glenmarrow Freight Ltd pays.', [...rows], rows.length === 0 ? 'knowledge' : 'memory'), json: true }));
        const call = m.call(m.last);
        const asked: ReleaseCall = { ...call, release: { tags: releaseAdmit(call, m.deps).answer.tags, ledger, candidates: { tags: slotTagsIn(call.model.prompt), ...candidatesOf(ledger, []) }, reply: { edge: true } } };
        const { answer } = await release(asked, m.deps, signal(), 20_000, () => {});
        came.push('answered' in answer ? 'could not answer' : m.opened(answer).from);
    }
    assert.deepEqual(came, ['could not answer', 'knowledge'], 'resting on the unit\'s row, none; beyond the memory, its answer');
});

// @lesson -- red with a released answer's rows read as its model wrote them (calls/releaseCall.ts, tailOf), or a release held short of the
// end of a continuation of the same envelope masked again (RELEASE_HELD_PAST_S). Red too with what its model knows of the names it was
// shown dropped at either step (tailOf): the reader loses the answer the mark was asked for; and a model that does not know sealed.
test('@lesson a released answer picks of its candidates the rows the read ledger holds, a number past them none; one of what its model knows kept as written, resting on no row, at the direct answer and the agent\'s last answer alike; one that does not know at neither; the same envelope masked at the first and the last moments its admission takes, its second continuation admits no release', async () => {
    const rows = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('Glenmarrow Freight Ltd pays.', [1, 2, 9]), json: true }));
    const picked = rows.opened((await release(releaseOf(rows.call(), releaseAdmit(rows.call(), rows.deps).answer.tags), rows.deps, signal(), 20_000, () => {})).answer);
    assert.deepEqual([picked.from, picked.picks.rows], ['memory', [true]], 'the first search\'s row alone');
    const came: Array<readonly unknown[]> = [];
    for (const [from, words] of [['knowledge', 'From what I know, Glenmarrow Freight Ltd ships wool.'], ['unknown', 'I do not know what Glenmarrow Freight Ltd pays.']] as const) {
        for (const step of ['last', 'direct'] as const) {
            const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: step === 'last' ? releaseWritten(words, [], from) : directWritten(words, [], from), json: true }));
            const call = m.call(step === 'last' ? m.last : undefined);
            const { answer } = await release(releaseOf(call, releaseAdmit(call, m.deps).answer.tags), m.deps, signal(), 20_000, () => {});
            if ('answered' in answer) came.push([from, step, 'could not answer']);
            else {
                const tail = m.opened(answer);
                came.push([from, step, tail.from, tail.text, tail.picks.rows, tail.complete]);
            }
        }
    }
    assert.deepEqual(came, [
        ['knowledge', 'last', 'knowledge', 'From what I know, Glenmarrow Freight Ltd ships wool.', [false], false],
        ['knowledge', 'direct', 'knowledge', 'From what I know, Glenmarrow Freight Ltd ships wool.', [false], false],
        ['unknown', 'last', 'could not answer'], ['unknown', 'direct', 'could not answer'],
    ]);
    // The same envelope masked at the first and the last moments its admission takes (envelope/admission.ts): two continuations of one id
    // that end the envelope's longest life and two skews apart. Admitted with the first, the second admits no release.
    const r = await completionWorld();
    const ask = { custody: r.world.custody, clock: r.world.clock, ner: nerDouble({ names: READS }), random, turns: createTurns(1, 8), releasing: true };
    const releases = new ReleaseLedger(r.world.clock());
    const now = Math.floor(r.world.clock() / 1000);
    const envelope = r.world.questionCall({}, { header: { consent: { mode: 'clear' }, rpk: r.world.reply.jwk, iat: now + ENVELOPE_SKEW_SECONDS,
        exp: now + ENVELOPE_SKEW_SECONDS + ENVELOPE_MAX_TTL_SECONDS }, payload: { question: ASKED, spaces: [SPACE, SPACE_TWO], want: 'answer', ...markOf(['Glenmarrow Freight Ltd']) } });
    const first = (await questionMask(envelope, ask, signal())).answer;
    r.world.clock.advance((ENVELOPE_MAX_TTL_SECONDS + 2 * ENVELOPE_SKEW_SECONDS) * 1000);
    const second = (await questionMask(envelope, ask, signal())).answer;
    const twice = releaseDouble(() => ({ answer: directWritten('Glenmarrow Freight Ltd pays.', [1]), json: true }));
    const chat = chatDouble((): ChatAnswered => ({ answer: directWritten('TEST chat', [1]), json: true, asks: 1 }));
    const deps = { custody: r.world.custody, clock: r.world.clock, ner: nerDouble({ names: READS }), random, turns: createTurns(1, 8), chat, release: twice, releases };
    const asking = (asked: typeof first) => r.call({ purpose: 'answer', prompt: `The question: ${asked.masked}\n[1] ${r.page.masked}`, cacheBreaks: [] },
        { request: { continuation: asked.continuation, question: asked.masked } });
    assert.deepEqual(releaseAdmit(asking(first), deps).answer.tags, [r.freight]);
    const opened = openContinuation(second.continuation, (kid) => r.world.custody.continuationKey(kid), r.world.clock(), { op: 'search', ph: 'answer' });
    assert.ok(opened.ok);
    r.world.clock.advance(opened.header.exp * 1000 - r.world.clock());
    assert.deepEqual(releaseAdmit(asking(second), deps).answer.tags, [], 'the second continuation, at its last moment, admits no release');
});

// @lesson -- red with a direct answer's release that answers part of its question taken as its answer (calls/releaseCall.ts, tailOf): the
// request ends on that part, where it would read on, masked, for the rest.
test('@lesson a direct answer\'s release that leaves parts of its question unanswered cannot answer, the request reading on masked; a part of no words is none, its answer sealed', async () => {
    const came: string[] = [];
    for (const parts of [['when it pays'], ['das Datum', 'la firma'], ['   ']]) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('Glenmarrow Freight Ltd pays.', [1], 'memory', parts), json: true }));
        const { answer } = await release(releaseOf(m.call(), releaseAdmit(m.call(), m.deps).answer.tags), m.deps, signal(), 20_000, () => {});
        came.push('answered' in answer ? 'could not answer' : m.opened(answer).text);
    }
    assert.deepEqual(came, ['could not answer', 'could not answer', 'Glenmarrow Freight Ltd pays.']);
});

// @lesson -- red with a released answer of the memory taken on rows its reader no longer reads (calls/releaseCall.ts, tailOf): its sealing
// fails, and the core tells by the call's failure what the model wrote.
test('@lesson a released answer of the memory that rests on no row its reader still reads is none, its release answering that it could not; beyond the memory at the agent\'s last answer, beside the same candidates, sealed', async () => {
    const came: string[] = [];
    for (const written of [releaseWritten('Glenmarrow Freight Ltd pays.', [1]), releaseWritten('From what I know, Glenmarrow Freight Ltd ships wool.', [], 'knowledge')]) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: written, json: true }));
        const call = releaseOf(m.call(m.last), releaseAdmit(m.call(m.last), m.deps).answer.tags);
        // The row the first search showed, which its reader no longer reads: no candidate of the core's.
        const unread = { ...call, release: { ...call.release, candidates: { ...call.release.candidates, restsOn: [] } } };
        const sealed = await release(unread, m.deps, signal(), 20_000, () => {}).then(({ answer }) => answer, (error: unknown) => `thrown ${String(error)}`);
        came.push(typeof sealed === 'string' ? sealed : 'answered' in sealed ? 'could not answer' : m.opened(sealed).from);
    }
    assert.deepEqual(came, ['could not answer', 'knowledge'], 'the memory\'s on a row no longer read, none; beyond the memory, its answer');
});

// @lesson -- red with a released answer complete whatever its reader still reads (calls/releaseCall.ts, tailOf): an answer resting on a row
// its reader no longer reads is said complete.
test('@lesson a released answer is complete only where every row it rests on is one its reader still reads: two rows of a whole read, both candidates, complete; one no longer read, not', async () => {
    const SECOND_ROW = { kind: 'passage', documentId: DOC, ordinal: 2 } as const;
    const whole: LedgerSummary = {
        reads: [...FIRST_READ.reads, { step: 1, tool: 'records', set: 'records', why: 'not_complete', whole: true, rows: [shownKey(FIRST_ROW), shownKey(SECOND_ROW)], values: [],
            twice: { units: [], more: [] }, inClear: false }],
        computations: [], first: [{ documentId: DOC, ordinal: 1 }, { documentId: DOC, ordinal: 2 }], shown: [FIRST_ROW, SECOND_ROW],
    };
    const completes: boolean[] = [];
    for (const still of [2, 1]) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('Glenmarrow Freight Ltd pays.', [1, 2]), json: true }));
        const call = releaseOf(m.call(), releaseAdmit(m.call(), m.deps).answer.tags);
        const candidates = candidatesOf(whole, []);
        const asked = { ...call, release: { ...call.release, ledger: whole, candidates: { ...call.release.candidates, ...candidates, restsOn: candidates.restsOn.slice(0, still) } } };
        const tail = m.opened((await release(asked, m.deps, signal(), 20_000, () => {})).answer);
        completes.push(tail.complete);
    }
    assert.deepEqual(completes, [true, false], 'both rows its reader still reads, complete; one no longer read, not');
});

// @lesson -- red with a release that tells the core nothing of the documents of the agent's first context's list its answer rests on or
// names (calls/releaseCall.ts, release; packages/masker-wire, ledger.ts, listedIn): a released answer resting on a listed document, writing
// its id or a value its title writes, outlives that document's deletion, its sources short of it; or one naming none tells the core one.
test('@lesson a release tells the core, beside its answer, the documents of the first context\'s list it rests on or names -- by its address, its id written in its text, a value its title writes --, each once; none where it names none, and nothing where it could not answer', async () => {
    const [timetable, kiosk] = [`doc_${'e'.repeat(32)}`, `doc_${'f'.repeat(32)}`];
    const fee = '[AMOUNT_0123456789abcdef_1]';
    const entry = (documentId: string, values: readonly string[]) => ({ step: 0, tool: 'records', set: LISTED_SET, why: 'cut', whole: true,
        rows: [shownKey({ kind: 'brief', documentId })], values: [...values], twice: { units: [], more: [] }, inClear: false }) as const;
    const listed: LedgerSummary = { ...FIRST_READ, reads: [...FIRST_READ.reads, entry(timetable, []), entry(kiosk, [fee])],
        shown: [FIRST_ROW, { kind: 'brief', documentId: timetable }, { kind: 'brief', documentId: kiosk }] };
    const told: unknown[] = [];
    for (const [text, rows, from] of [['Glenmarrow Freight Ltd keeps the timetable.', [1, { document: timetable }], 'memory'], [`Glenmarrow Freight Ltd keeps ${kiosk}.`, [1], 'memory'],
        [`Glenmarrow Freight Ltd pays ${fee}.`, [1], 'memory'], ['Glenmarrow Freight Ltd pays.', [1], 'memory'], [`I do not know ${kiosk}.`, [], 'unknown']] as const) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: releaseWritten(text, rows, from), json: true }));
        const call = releaseOf(m.call(m.last), releaseAdmit(m.call(m.last), m.deps).answer.tags);
        const { answer } = await release({ ...call, release: { ...call.release, ledger: listed, candidates: { ...call.release.candidates, ...candidatesOf(listed, []) } } },
            m.deps, signal(), 20_000, () => {});
        told.push('answered' in answer ? 'could not answer' : 'listed' in answer ? answer.listed : 'none');
    }
    assert.deepEqual(told, [[timetable], [kiosk], [kiosk], 'none', 'could not answer'], 'its address; its id; its title\'s value; none; no answer');
});

// @lesson -- red with a release that tells the core nothing of the catalog's versions its answer rests on (calls/releaseCall.ts, tailOf;
// packages/masker-wire, ledger.ts, restingVersions): a released answer resting on a version outlives a deletion that withdraws it, its sources
// short of it; or one resting on none tells the core one.
test('@lesson a release tells the core, beside its answer, the catalog\'s versions it rests on, each once; none where it rests on none', async () => {
    const version = { kind: 'type', typeId: `typ_${'d'.repeat(24)}`, version: 2 } as const;
    const listed: LedgerSummary = { ...FIRST_READ, reads: [...FIRST_READ.reads, { step: 0, tool: 'records', set: CATALOG_SET, why: 'cut', whole: true,
        rows: [shownKey(version)], values: [], twice: { units: [], more: [] }, inClear: false }], shown: [FIRST_ROW, version] };
    const told: unknown[] = [];
    for (const rows of [[1, { type: version.typeId, version: 2 }, { type: version.typeId, version: 2 }], [1]] as const) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: releaseWritten('Glenmarrow Freight Ltd keeps the catalog.', rows, 'memory'), json: true }));
        const call = releaseOf(m.call(m.last), releaseAdmit(m.call(m.last), m.deps).answer.tags);
        const { answer } = await release({ ...call, release: { ...call.release, ledger: listed, candidates: { ...call.release.candidates, ...candidatesOf(listed, []) } } },
            m.deps, signal(), 20_000, () => {});
        told.push('answered' in answer ? 'could not answer' : 'versions' in answer ? answer.versions : 'none');
    }
    assert.deepEqual(told, [[`${version.typeId}:2`], 'none'], 'the version it rests on, once; none');
});

// @lesson -- red with a book blind to its process's start (calls/release.ts, ReleaseLedger): a masker started again shows a request's
// marked names a second time, its first continuation presented again or its envelope masked again.
test('@lesson a masker started again -- a new book, a later start, the same custody -- admits no release of a request it may have released: its first continuation presented again, its envelope masked again, its agent offered no answer_with_values; a new envelope issued past the start and the skew admitted, one within the skew not', async () => {
    const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('Glenmarrow Freight Ltd pays.', [1]), json: true }));
    assert.deepEqual(releaseAdmit(m.call(), m.deps).answer.tags, [m.freight], 'admitted by the masker before it starts again');
    m.world.clock.advance(10_000);
    const again = { ...m.deps, releases: new ReleaseLedger(m.world.clock()) };
    const asking = (asked: { readonly masked: string; readonly continuation: string }, purpose: 'answer' | 'reason' = 'answer') => m.call(
        { purpose, prompt: `The question: ${asked.masked}\n[1] ${m.page.masked}`, cacheBreaks: [], ...(purpose === 'reason' ? { values: true } as const : {}) },
        { request: { continuation: asked.continuation, question: asked.masked } });
    assert.deepEqual(releaseAdmit(m.call(), again).answer, { tags: [], marks: [], unused: 1, destination: 'test-destination', retentionDays: 30 }, 'its first continuation presented again');
    const remasked = (await questionMask(m.first, m.ask, signal())).answer;
    assert.deepEqual(releaseAdmit(asking(remasked), again).answer.tags, [], 'its envelope masked again');
    await completion(m.call({ ...STEP, values: true }), again, signal(), 20_000);
    assert.equal(m.chat.calls.at(-1)!.schema, AGENT_STEP_SCHEMA, 'no answer_with_values offered');
    const { answer } = await release(releaseOf(m.call(), [m.freight]), again, signal(), 20_000, () => {});
    assert.deepEqual([m.release.calls.length, answer], [0, { answered: false }], 'its release sends nothing, and could not answer');
    // A new envelope: issued within the skew past the start, none; past it, offered and admitted.
    m.world.clock.advance((ENVELOPE_SKEW_SECONDS - 1) * 1000);
    const within = (await questionMask(m.marked(), m.ask, signal())).answer;
    assert.deepEqual(releaseAdmit(asking(within), again).answer.tags, [], 'a new envelope issued within the skew past the start');
    m.world.clock.advance(1000);
    // @lesson -- red with a mark sealed beside the instant it was masked rather than its envelope's iat (calls/questionMask.ts,
    // questionMask): the envelope a process before this one may have released, masked again once the start and the skew are past, is
    // released a second time.
    const late = (await questionMask(m.first, m.ask, signal())).answer;
    assert.deepEqual(releaseAdmit(asking(late), again).answer.tags, [], 'its envelope masked again past the start and the skew');
    const past = (await questionMask(m.marked(), m.ask, signal())).answer;
    await completion(asking(past, 'reason'), again, signal(), 20_000);
    assert.equal(m.chat.calls.at(-1)!.schema, AGENT_STEP_VALUES_SCHEMA, 'the control: answer_with_values offered');
    assert.deepEqual(releaseAdmit(asking(past), again).answer.tags, [m.freight], 'the control: a new envelope issued past the start and the skew');
});

// @lesson -- red with the admission and the completion each opening the request's source more than once (calls/releaseCall.ts and
// completion.ts, tiedOf and masked): a check made twice on a request's path.
test('@lesson a marked request\'s admission opens its source\'s keys as many times as the completion of the same request does', async () => {
    const opened = async (run: (m: Awaited<ReturnType<typeof markedWorld>>, deps: Awaited<ReturnType<typeof markedWorld>>['deps']) => Promise<unknown>) => {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('Glenmarrow Freight Ltd pays.', [1]), json: true }));
        let count = 0;
        const held = m.deps.custody;
        const custody: typeof held = { ...held, openEpochKey: (...args: Parameters<typeof held.openEpochKey>) => { count += 1; return held.openEpochKey(...args); } };
        await run(m, { ...m.deps, custody });
        return count;
    };
    const plain = await opened((m, deps) => completion(m.call(), deps, signal(), 20_000));
    assert.ok(plain > 0, 'the control: the masking opens them');
    assert.equal(await opened(async (m, deps) => releaseAdmit(m.call(), deps)), plain, 'the admission');
});

// @lesson -- red with a completion told of a part kept masked read as any (calls/completion.ts, completion), or that part read by no tie
// (tiedOf): a call that shows no name taken for one a release alone makes; a tag that a thread its reader reads masked alone shows admitted.
test('@lesson a mark that ties to no tag shown admits no release, and its release sends nothing: a name no form holds, a tag the prompt shows not or shows in its part kept masked alone; a release asked of a request that marks none, or of a completion, and a completion told of a part kept masked, are the core\'s defect', async () => {
    for (const [what, names, prompt] of [
        ['a name no form of the request holds', ['Nobody Holdings'], undefined],
        ['a name whose tag the prompt does not show', ['Glenmarrow Freight Ltd'], 'The question alone.'],
    ] as const) {
        const m = await markedWorld(names, () => assert.fail('no release'));
        const model = prompt === undefined ? undefined : { purpose: 'answer' as const, prompt, cacheBreaks: [] };
        assert.deepEqual(releaseAdmit(m.call(model), m.deps).answer.tags, [], what);
        const { answer } = await release(releaseOf(m.call(model), [m.freight]), m.deps, signal(), 20_000, () => {});
        assert.deepEqual([m.release.calls.length, m.chat.calls.length, answer], [0, 0, { answered: false }], `${what}: nothing sent, and it could not answer`);
    }
    // A name whose tag the prompt shows in its part kept masked alone -- a thread its reader reads masked --: none admitted, nothing sent;
    // the same prompt with no part kept, the control, admits it.
    for (const keep of [true, false]) {
        const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('TEST', []), json: true }));
        const row = `[1] ${m.page.masked}`;
        const model = { purpose: 'answer' as const, prompt: `The question alone.\n${row}`, cacheBreaks: [], ...(keep ? { keptMasked: [{ from: 20, to: 20 + row.length }] } : {}) };
        assert.deepEqual(releaseAdmit(m.call(model), m.deps).answer.tags, keep ? [] : [m.freight], keep ? 'a tag its part kept masked alone shows' : 'the control: kept nothing');
    }
    const r = await completionWorld();
    const deps = { ...depsOf(r.world, releaseWritten('TEST')).deps, release: releaseDouble(() => assert.fail('no release')) };
    assert.equal(await refusalOf(async () => releaseAdmit(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [] }), deps)), 'operation_mismatch', 'a request that marks none');
    assert.equal(await refusalOf(() => completion(r.call({ purpose: 'release', prompt: 'TEST', cacheBreaks: [] }), deps, signal(), 20_000)), 'operation_mismatch', 'a completion asked to release');
    // A part kept masked, which a release alone takes: a completion shows no name, and one told of it is the core's defect.
    assert.equal(await refusalOf(() => completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], keptMasked: [{ from: 0, to: 4 }] }), deps, signal(), 20_000)),
        'operation_mismatch', 'a completion told of a part kept masked');
});

// @lesson -- red with a step offered answer_with_values whatever its prompt offers (calls/completion.ts, completion): a step the core asks as
// its last, or whose reply is masked, held to a schema that lets its model ask for the names, which ends the agent with no answer.
test('@lesson a step of a request that marks names is offered answer_with_values where its prompt offers it, its schema the only one that holds it, until its release is admitted: the agent asking for it is a step of its own kind; a step whose prompt offers none, and a request that marks none, offered none', async () => {
    const m = await markedWorld(['Glenmarrow Freight Ltd'], () => assert.fail('no release'), valuesWritten());
    const step = await completion(m.call({ ...STEP, values: true }), m.deps, signal(), 20_000);
    assert.deepEqual(step.answer.step, { kind: 'values' });
    assert.equal(m.chat.calls[0]!.schema, AGENT_STEP_VALUES_SCHEMA, 'offered');
    const unsaid = await completion(m.call(STEP), m.deps, signal(), 20_000);
    assert.deepEqual([unsaid.answer.step.kind, m.chat.calls[1]!.schema], ['unknown_tool', AGENT_STEP_SCHEMA], 'a step whose prompt offers it not: none');
    assert.deepEqual(releaseAdmit(m.call({ purpose: 'release', prompt: `The steps so far: [1] ${m.page.masked}`, cacheBreaks: [] }), m.deps).answer.tags, [m.freight]);
    await completion(m.call({ ...STEP, values: true }), m.deps, signal(), 20_000);
    assert.equal(m.chat.calls.at(-1)!.schema, AGENT_STEP_SCHEMA, 'admitted once, offered no more');
    const plain = await completionWorld();
    const unmarked = depsOf(plain.world, valuesWritten());
    const off = await completion(plain.call(STEP), { ...unmarked.deps, release: releaseDouble(() => assert.fail('no release')) }, signal(), 20_000);
    assert.deepEqual([off.answer.step.kind, unmarked.chat.calls[0]!.schema], ['unknown_tool', AGENT_STEP_SCHEMA], 'a request that marks none: no such action, a destination configured or not');
    const called = await markedWorld(['Glenmarrow Freight Ltd'], () => assert.fail('no release'), { tool: 'answer_with_values', call: '{}', answer: null });
    assert.deepEqual((await completion(called.call({ ...STEP, values: true }), called.deps, signal(), 20_000)).answer.step, { kind: 'unusable', why: 'form' }, 'the action with a call: of no form');
});

// @lesson -- red with answer_with_values offered where the mark may tie to no family (calls/completion.ts, completion): every name family's
// exit forbidden, a step is held to the schema that lets its model ask for names no admission can tie, and the agent ends with no answer.
test('@lesson a step of a request whose mark may tie to no family -- every name family\'s exit forbidden, its release on -- is offered no answer_with_values, though its prompt offers it', async () => {
    const m = await markedWorld(['Glenmarrow Freight Ltd'], () => assert.fail('no release'), valuesWritten());
    const plain = m.marked();
    const call = { ...plain, context: { ...plain.context, policy: { ...plain.context.policy!, forbidden: [...RELEASE_FAMILIES] } } };
    const asked = (await questionMask(call, m.ask, signal())).answer;
    const step = await completion(m.call({ ...STEP, values: true }, { request: { continuation: asked.continuation, question: asked.masked } }), m.deps, signal(), 20_000);
    assert.deepEqual([step.answer.step.kind, m.chat.calls.at(-1)!.schema], ['unknown_tool', AGENT_STEP_SCHEMA]);
    const offered = await completion(m.call({ ...STEP, values: true }), m.deps, signal(), 20_000);
    assert.deepEqual([offered.answer.step.kind, m.chat.calls.at(-1)!.schema], ['values', AGENT_STEP_VALUES_SCHEMA], 'the control: its families let out, offered');
});

test('@lesson a request whose masker configures no destination since its question was masked shows its names to no model: its admission the core\'s defect, its direct answer the completion\'s own model\'s on the masked prompt, no answer_with_values offered', async () => {
    const m = await markedWorld(['Glenmarrow Freight Ltd'], () => assert.fail('no release'), directWritten('TEST chat', [1]));
    const none = { ...m.deps, release: null };
    assert.equal(await refusalOf(async () => releaseAdmit(m.call(), none)), 'operation_mismatch', 'no admission');
    await completion(m.call(), none, signal(), 20_000);
    assert.deepEqual([m.chat.calls.length, m.chat.calls[0]!.prompt.includes('Glenmarrow')], [1, false]);
    await completion(m.call({ ...STEP, values: true }), none, signal(), 20_000);
    assert.equal(m.chat.calls.at(-1)!.schema, AGENT_STEP_SCHEMA, 'no answer_with_values offered');
});

/**
 * A write of the first Space sealed by hand, the source of a lesson of the question's amounts: its amounts as given, by their counters, its
 * text showing each by its tag but the last, which its dictionary holds and no text shows.
 */
function amountsWrite(r: Awaited<ReturnType<typeof completionWorld>>, family: string, namespace: string, values: ReadonlyArray<string | readonly [Tier3Type, string]>) {
    const typed = values.map((value) => (typeof value === 'string' ? ['AMOUNT', value] as const : value));
    const tags = typed.map(([type], i) => `[${type}_${namespace}_${i + 1}]`);
    const text = `TEST payments: ${tags.slice(0, -1).join('; ')}.`;
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE, r.world.epoch, 'encrypt');
    const sealed = sealFamilyDictionary(key, r.world.epoch.counter, { workspace: WORKSPACE, space: SPACE, family, namespace },
        { tier3: typed.map(([type, value], i) => ({ type, counter: i + 1, value })), forms: [] }, shapeOf([`${text} ${tags.at(-1)!}`], namespace, false), random);
    key.fill(0);
    const write: DerivedSourceWriteCall = { memoryId: family, namespace, space: SPACE, dictionary: sealed.map(encodeBase64url) };
    return { text, tags, write };
}

/** A step's prompt that leaves the question's amounts' place, after the question and the head the core writes before it. */
function amountsPrompt(question: string): Omit<CompletionModelCall, 'project'> {
    const head = `The question: ${question}\n\n${QUESTION_AMOUNTS_HEAD}`;
    return { purpose: 'reason', prompt: `${head}\n\nTEST closing words.`, cacheBreaks: [], amountsAt: head.length };
}

/** A write of the first Space of names by hand, its text showing each name's tag and its dictionary holding each one's form. */
function namesWrite(r: Awaited<ReturnType<typeof completionWorld>>, family: string, namespace: string, names: ReadonlyArray<readonly [NameType, string, string]>) {
    const tags = names.map(([type, id]) => `[${type}_${id}]`);
    const text = `TEST names: ${tags.join('; ')}.`;
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE, r.world.epoch, 'encrypt');
    const sealed = sealFamilyDictionary(key, r.world.epoch.counter, { workspace: WORKSPACE, space: SPACE, family, namespace },
        { tier3: [], forms: names.map(([, id, form]) => ({ id, form })) }, shapeOf([text], namespace, false), random);
    key.fill(0);
    const write: DerivedSourceWriteCall = { memoryId: family, namespace, space: SPACE, dictionary: sealed.map(encodeBase64url) };
    return { text, tags, write };
}

/** What the model read at the amounts' place: the lines the masker wrote there, between the head and the closing words. */
const amountsRead = (prompt: string): string => prompt.slice(prompt.indexOf(QUESTION_AMOUNTS_HEAD) + QUESTION_AMOUNTS_HEAD.length, prompt.indexOf('\n\nTEST closing words.'));

/** What the model reads at the amounts' place where the source shows these texts, each with its write where it has one. */
async function toldOf(r: Awaited<ReturnType<typeof completionWorld>>, rows: ReadonlyArray<{ readonly text: string; readonly write?: DerivedSourceWriteCall }>): Promise<string> {
    const { deps, chat } = depsOf(r.world, answerWritten('TEST', []));
    const writes = rows.flatMap((row) => (row.write === undefined ? [] : [row.write]));
    await completion(r.call(amountsPrompt(r.asked.masked), { source: { texts: rows.map((row) => row.text), writes } }), deps, signal(), 20_000);
    return amountsRead(chat.calls[0]!.prompt);
}

// @lesson -- red with the question's amount set against the source's by its writing, its number alone, or with no unit read
// (calls/completion.ts, amountsFound; compute/amounts.ts, readAmount and sameAmount): a writing the rules hold as an amount -- another
// script's digits, a scale, a currency's word, a penny, an apostrophe's thousands, a code in lower case -- misses the row that holds it; a
// negative by any minus, a scale apart, a percentage or another currency is taken for it; or a tag no text shows is named.
test('@lesson the question\'s amount is set against each amount of the source\'s texts by value: the rows that hold it in any writing the rules hold as an amount -- a sign, a code in either case, a currency\'s word, a penny, points, commas, spaces or apostrophes between thousands, a scale, another script\'s digits, no currency -- named by their tags, before the model reads the prompt; one negative by any minus, of another scale, currency or sign, a percentage, and one no text shows, never; "none" where every one was read and none is it', async () => {
    const r = await completionWorld('Which payment of GBP 2,400.00 did Elspeth Varrow make?');
    const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) ?? assert.fail(`no amount in ${r.asked.masked}`);
    const equal = ['£2,400.00', '2.400,00 £', 'GBP 2 400,00', '£2.4k', '2,400 pounds', "£2'400.00", '240000p', '2,400', '٢٬٤٠٠٫٠٠ £', '२,४००.०० GBP', '2.4 grand',
        '2,400 gbp', '2,400.00 STERLING'];
    const apart = ['(£2,400.00)', '-2,400.00 GBP', '\u2013£2,400.00', '2,400.00 DR', '€2,400.00', 'USD 2,400', '$2,400', '2,400 dollars', '£24,000', '£2.4m', '2,400%',
        '2,400 cents'];
    const first = amountsWrite(r, 'a'.repeat(32), 'a'.repeat(16), [...equal.slice(0, 7), ...apart.slice(0, 6), '£2,400.00']);
    const second = amountsWrite(r, 'b'.repeat(32), 'b'.repeat(16), [...apart.slice(6), ...equal.slice(7), 'GBP 2,400']);
    const { deps, chat } = depsOf(r.world, answerWritten('TEST', []));
    const model = amountsPrompt(r.asked.masked);
    await completion(r.call(model, { source: { texts: [first.text, second.text], writes: [first.write, second.write] } }), deps, signal(), 20_000);
    const found = [...first.tags.slice(0, 7), ...second.tags.slice(6, 12)];
    assert.equal(amountsRead(chat.calls[0]!.prompt), `\n${asked}: ${found.join(', ')}`, 'the rows that hold it, by their tags, in the order the source holds them');
    assert.equal(chat.calls[0]!.prompt.replace(amountsRead(chat.calls[0]!.prompt), ''), model.prompt, 'nothing else of the prompt changed');
    // The control: a source of none of them, every one read, "none".
    const none = amountsWrite(r, 'c'.repeat(32), 'c'.repeat(16), [...apart, 'TEST']);
    const other = depsOf(r.world, answerWritten('TEST', []));
    await completion(r.call(model, { source: { texts: [none.text], writes: [none.write] } }), other.deps, signal(), 20_000);
    assert.equal(amountsRead(other.chat.calls[0]!.prompt), `\n${asked}: none`);
});

// @lesson -- red with a sum's scale or minus left out of its span (detectors/amount.ts, numbersWhole, the rules' scales and minus signs): the
// masking stores "$12.5" of "$12.5MM" and "£120" of a refund's "−£120", and the comparison takes twelve dollars and a payment for them.
test('@lesson a sum the masking stores with its scale and its minus of any writing, whole, is found by value: "$12.5MM" holds the question\'s $12,500,000, a refund of minus £120 the question\'s refund and no payment of £120', async () => {
    const MINUS = String.fromCodePoint(0x2212);
    const masked = await mask(`Paid $12.5MM in May; a refund of ${MINUS}£120 and a payment of £120 in June.`, {
        keys: TEST_KEYS, ner: nerDouble({ names: [{ surface: '12.5', category: 'amount', score: 0.9 }, { surface: '£120', category: 'amount', score: 0.9 }] }),
        windowPlan: WINDOW_PLAN, findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s), rootGeneration: 0, random,
    }, signal());
    const stored = masked.dictionary.tier3.map((v) => v.value);
    assert.deepEqual(stored, ['$12.5MM', `${MINUS}£120`, '£120']);
    for (const [question, found] of [['Which payment of $12,500,000 did Elspeth Varrow make?', [0]], [`Which refund of ${MINUS}£120 did Elspeth Varrow get?`, [1]]] as const) {
        const r = await completionWorld(question);
        const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) ?? assert.fail(`no amount in ${r.asked.masked}`);
        const source = amountsWrite(r, 'd'.repeat(32), 'd'.repeat(16), [...stored, 'TEST']);
        const { deps, chat } = depsOf(r.world, answerWritten('TEST', []));
        const model = amountsPrompt(r.asked.masked);
        await completion(r.call(model, { source: { texts: [source.text], writes: [source.write] } }), deps, signal(), 20_000);
        assert.equal(amountsRead(chat.calls[0]!.prompt), `\n${asked}: ${found.map((k) => source.tags[k]).join(', ')}`, question);
    }
});

// @lesson -- red with "none" written where an amount of either side was not read (calls/completion.ts, amountsFound), which the model reads
// as the memory's comparison: a row's quantity, words, a point before three digits beside a currency, a value past its cap the source holds
// not, left out of the place; or the question's own amount, unread, set against the rows as if read.
test('@lesson "none" is never written where an amount was not read: a row\'s the memory reads no writing of -- a quantity, words, a point before three digits beside a currency -- or whose value the source holds not, past its cap, named after "unread:", beside the rows that hold the question\'s amount or alone; the question\'s own, unread, said so and set against none', async () => {
    const r = await completionWorld('Which payment of GBP 2,400.00 did Elspeth Varrow make?');
    const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) ?? assert.fail(`no amount in ${r.asked.masked}`);
    const past = `£${'2'.repeat(70)}`;
    const rows = amountsWrite(r, 'a'.repeat(32), 'a'.repeat(16), ['£2,400.00', '2,400 tonnes', '£3,100.00', 'about £2,400', '£2.400', past, 'TEST']);
    const [held, tonnes, , about, pointed, long] = rows.tags;
    assert.equal(await toldOf(r, [rows]), `\n${asked}: ${held}\nunread: ${[tonnes, about, pointed, long].join(', ')}`, 'the rows that hold it, then those unread');
    const apart = amountsWrite(r, 'b'.repeat(32), 'b'.repeat(16), ['£3,100.00', '2,400 tonnes', 'TEST']);
    assert.equal(await toldOf(r, [apart]), `\n${asked}: not among those read\nunread: ${apart.tags[1]}`, 'none read that is it, one unread: no "none"');
    const capped = amountsWrite(r, 'c'.repeat(32), 'c'.repeat(16), [past, 'TEST']);
    assert.equal(await toldOf(r, [capped]), `\n${asked}: not among those read\nunread: ${capped.tags[0]}`, 'a value past its cap, which the source holds not');
    const words = 'two thousand four hundred pounds';
    const q = await completionWorld(`Did Elspeth Varrow pay ${words}?`, random, [...READS, { surface: words, category: 'amount' as const }]);
    const own = tagsOf(q.asked.masked).find((t) => t.startsWith('[AMOUNT_')) ?? assert.fail(`no amount in ${q.asked.masked}`);
    assert.equal(await toldOf(q, [amountsWrite(q, 'd'.repeat(32), 'd'.repeat(16), ['£2,400.00', 'TEST'])]), `\n${own}: unread`, 'the question\'s own, set against none');
});

// @lesson -- red with the tags of another family left out of the comparison (calls/completion.ts, amountsFound): a sum the masking widened
// into an address's, a date's or a name's tag hidden under "none"; red with such a tag holding an amount's writing left unread, one of no
// number named, a name the source holds no form of passed over, or a name's form a scale's letter writes ("3M") compared as a sum; red with
// an amount's form a scale's letter writes, or a name's form a currency's code writes, left unread ("4.2K", "USD 12.00").
test('@lesson a tag of any family the rows show is read by what its value holds: an amount\'s writing compared as an amount, a number in other words or a name\'s number and letters named unread, no number passed over; a name\'s by its forms, one the source holds no form of named unread', async () => {
    const r = await completionWorld('Which payment of GBP 3,906.18 did Elspeth Varrow make?');
    const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) ?? assert.fail(`no amount in ${r.asked.masked}`);
    const rows = amountsWrite(r, 'a'.repeat(32), 'a'.repeat(16), [['ADDRESS', 'Kelso Wharf diesel            3,906.18'], ['ADDRESS', '£3,906.18'],
        ['ADDRESS', 'Kelso Wharf'], ['DOB', '14 June 1971'], '£1,050.00', '4.2K', 'TEST']);
    const [widened, addressed, , born] = rows.tags;
    const names = namesWrite(r, 'b'.repeat(32), 'b'.repeat(16), [['ORGANIZATION', 'c0ffee0000000001', 'Kelso Wharf 3,906.18'], ['ORGANIZATION', 'c0ffee0000000002', 'Kelso Wharf Ltd'],
        ['ORGANIZATION', 'c0ffee0000000004', '£3,906.18'], ['ORGANIZATION', 'c0ffee0000000004', 'Kelso 3,906.18'], ['ORGANIZATION', 'c0ffee0000000005', '3906.18K'],
        ['ORGANIZATION', 'c0ffee0000000006', 'USD 12.00']]);
    const unheld = '[LOCATION_c0ffee0000000003]';
    const pending = '[PERSON_PENDING_1]';
    const shown = { text: `TEST delivered to ${unheld}, signed by ${pending}.` };
    const told = `\n${asked}: ${addressed}\nunread: ${[widened, born, names.tags[0], names.tags[2], names.tags[4], unheld, pending].join(', ')}`;
    assert.equal(await toldOf(r, [rows, names, shown]), told, 'a name of two forms holding numbers, a pending name\'s: unread');
    assert.equal(await toldOf(r, [rows, names, shown, { text: rows.text }]), told, 'a tag shown twice, once');
});

// @lesson -- red with "none" written over rows that write a number outside their tags (calls/completion.ts, amountsFound): a sum the masking
// left in clear, which the comparison reads not, taken for no amount; red with the rows' numbers in clear said on every line.
test('@lesson where the rows write a number outside every tag -- a sum left in clear, a date, another script\'s digits --, the comparison says so once and never "none", the tags it read still named; rows of no number outside their tags, "none"', async () => {
    const r = await completionWorld('Which payment of GBP 2,400.00 did Elspeth Varrow make?');
    const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) ?? assert.fail(`no amount in ${r.asked.masked}`);
    const rows = amountsWrite(r, 'a'.repeat(32), 'a'.repeat(16), ['£3,100.00', '£2,400.00', 'TEST']);
    for (const clear of ['TEST paid £2,400.00 in cash.', 'TEST settled on 4 May.', 'TEST ref. \u0664\u0664\u0667\u0661.']) {
        assert.equal(await toldOf(r, [rows, { text: clear }]), `\n${asked}: ${rows.tags[1]}\nnumbers in clear`, clear);
    }
    const apart = amountsWrite(r, 'b'.repeat(32), 'b'.repeat(16), ['£3,100.00', 'TEST']);
    assert.equal(await toldOf(r, [apart, { text: 'TEST settled on 4 May.' }]), `\n${asked}: not among those read\nnumbers in clear`);
    assert.equal(await toldOf(r, [apart, { text: 'TEST settled in May.' }]), `\n${asked}: none`, 'the control: no number outside the tags');
});

// @lesson -- red with a scale no table holds read as none (compute/amounts.ts, readAmount): "$1.2B", stored whole, taken for $1.2 and named
// the question's amount.
test('@lesson a sum written with a scale no table holds, stored whole, is unread: named so, never one value with its number alone', async () => {
    const r = await completionWorld('Which round of $1.2 did Elspeth Varrow fund?');
    const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) ?? assert.fail(`no amount in ${r.asked.masked}`);
    const rows = amountsWrite(r, 'a'.repeat(32), 'a'.repeat(16), ['$1.2B', '$12', 'TEST']);
    assert.equal(await toldOf(r, [rows]), `\n${asked}: not among those read\nunread: ${rows.tags[0]}`);
});

// @lesson -- red with the unread tags written once a question's amount (calls/completion.ts, amountsFound): the place as many times their
// length as the question writes amounts, in every prompt of the request.
test('@lesson the tags the comparison could not read are written once, whatever the number of the question\'s amounts: each amount a line, then one line of them', async () => {
    const r = await completionWorld('Did Elspeth Varrow pay £300.00, £400.00 or £500.00?');
    const [q1, q2, q3] = tagsOf(r.asked.masked).filter((t) => t.startsWith('[AMOUNT_')) as [string, string, string];
    assert.ok(q3 !== undefined, r.asked.masked);
    const rows = amountsWrite(r, 'a'.repeat(32), 'a'.repeat(16), ['£300.00', 'about £400', 'three hundred pounds', 'TEST']);
    const [three, about, words] = rows.tags;
    assert.equal(await toldOf(r, [rows]), `\n${q1}: ${three}\n${q2}: not among those read\n${q3}: not among those read\nunread: ${about}, ${words}`);
});

// @lesson -- red with a unit read where a writing gives none, or none read where it gives one (compute/amounts.ts, sameAmount): a question's
// amount of no currency misses a row's of one, a percentage meets a currency or a number of no unit, or a number of no unit a percentage;
// red with two numbers set apart by a double's last digit, or two amounts no reader reads taken for one; red with a question's date of
// birth read as an amount, or a row's tag of another family that writes an amount left out.
test('@lesson each amount the question writes, a line of its own: one of no currency meets a row\'s of any, never a percentage; a percentage a percentage alone; a scale\'s letter the same number its digits write; a row\'s tag of another family that writes an amount read as one; one the question writes that no reader reads said unread, the rows unread named once; the question\'s date of birth no amount', async () => {
    const amounts = ['750', '4.5%', '£8,200,000', 'two thousand pounds'];
    const r = await completionWorld(`Did Elspeth Varrow, born 4 May 1980, pay ${amounts.join(' or ')}?`, random,
        [...READS, ...amounts.map((surface) => ({ surface, category: 'amount' as const })), { surface: '4 May 1980', category: 'dob' as const }]);
    const asked = tagsOf(r.asked.masked).filter((t) => t.startsWith('[AMOUNT_'));
    assert.ok(asked.length === 4 && tagsOf(r.asked.masked).some((t) => t.startsWith('[DOB_')), `four amounts and a date of birth in ${r.asked.masked}`);
    const rows = amountsWrite(r, 'a'.repeat(32), 'a'.repeat(16), ['€750', '750 GBP', '750', ['ADDRESS', '750'], '750%', '£4.5', '4.5%', '4.5', '£8.2m',
        '8,200,000.00 EUR', '2,000 tonnes', 'TEST']);
    const [seven, rate, millions, unread] = asked as [string, string, string, string];
    const [eur, gbp, bare, address, hundredths, pounds, percent, plain, scaled, , tonnes] = rows.tags;
    assert.equal(await toldOf(r, [rows]), `\n${seven}: ${[eur, gbp, bare, address].join(', ')}\n${rate}: ${percent}\n${millions}: ${scaled}\n${unread}: unread`
        + `\nunread: ${tonnes}`, `not ${hundredths}, a percentage, nor ${pounds} or ${plain} beside one; no line of the date of birth`);
});

// @lesson -- red with the source opened again for the masking where its amounts were compared (calls/completion.ts, completion): a check made
// twice on a request's path; or with the place written before a step's, or a break past it moved.
test('@lesson the amounts\' place, past every step\'s, filled from the source\'s dictionaries opened once before the model, which its masking reads too: as many keys opened as a step of no place opens, its breaks before it unmoved; a prompt of no place as the core composed it', async () => {
    const r = await completionWorld();
    const opening = async (model: Omit<CompletionModelCall, 'project'>) => {
        let count = 0;
        const { deps, chat } = depsOf(r.world, answerWritten('Elspeth Varrow paid TEST.', []));
        const held = deps.custody;
        const custody: typeof held = { ...held, openEpochKey: (...args: Parameters<typeof held.openEpochKey>) => { count += 1; return held.openEpochKey(...args); } };
        const { answer } = await completion(r.call(model), { ...deps, custody }, signal(), 20_000);
        return { count, read: chat.calls[0]!, step: answer.step };
    };
    const sealedStep = (await completion(r.call(STEP), depsOf(r.world, callWritten('search', { query: 'TEST' })).deps, signal(), 20_000)).answer.written!;
    const plain = await opening(STEP);
    const head = 'The steps so far:\nStep 1. Your call: ';
    const prompt = `${head}\nIts reply: {}\n${QUESTION_AMOUNTS_HEAD}\n\nTEST closing words.`;
    const placedAt = prompt.indexOf('\n\nTEST closing words.');
    const withPlace = await opening({ ...STEP, prompt, cacheBreaks: [head.length + 1], written: [{ at: head.length, step: sealedStep }], amountsAt: placedAt });
    assert.ok(plain.count > 0 && withPlace.step.kind === 'answer', 'the control: the masking opens them');
    assert.equal(withPlace.count, plain.count, 'opened once');
    const step = JSON.stringify({ tool: 'search', query: 'TEST' });
    const asked = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_'))!;
    assert.equal(withPlace.read.prompt, `${head}${step}\nIts reply: {}\n${QUESTION_AMOUNTS_HEAD}\n${asked}: not among those read\nnumbers in clear\n\nTEST closing words.`,
        'the step at its place, the amounts at theirs, the page\'s date in clear');
    assert.deepEqual(withPlace.read.cacheBreaks, [head.length + 1 + step.length], 'the break moved by the step alone');
    assert.equal(plain.read.prompt, STEP.prompt, 'no place, the prompt as composed');
});

// @lesson -- red with the release's prompt holding the amounts' place empty (calls/releaseCall.ts, release): the last answer, its names
// shown, reads no row's amount the question's equals.
test('@lesson a release\'s prompt shows the destination the rows\' amounts equal to the question\'s at the place the core left, as a completion\'s does', async () => {
    const m = await markedWorld(['Glenmarrow Freight Ltd'], () => ({ answer: directWritten('Glenmarrow Freight Ltd paid it.', [1]), json: true }));
    const asked = tagsOf(m.asked.masked).find((t) => t.startsWith('[AMOUNT_'))!;
    const rows = amountsWrite(m, 'a'.repeat(32), 'a'.repeat(16), ['USD 9,100', '9,100.00', '$91,000', 'TEST']);
    const head = `The question: ${m.asked.masked}\n[1] ${m.page.masked}\n[2] ${rows.text}\n\n${QUESTION_AMOUNTS_HEAD}`;
    const model: Omit<CompletionModelCall, 'project'> = { purpose: 'answer', prompt: `${head}\n\nTEST closing words.`, cacheBreaks: [], amountsAt: head.length };
    const source = { texts: [m.page.masked, rows.text], writes: [m.write, rows.write] };
    const admitted = releaseAdmit(m.call(model, { source }), m.deps).answer.tags;
    await release(releaseOf(m.call(model, { source }), admitted), m.deps, signal(), 20_000, () => {});
    assert.equal(amountsRead(m.release.calls[0]!.prompt), `\n${asked}: ${rows.tags.slice(0, 2).join(', ')}\nnumbers in clear`, 'the page\'s date in clear');
});

// @lesson -- red with the tags the masking writes for the model's words in clear left unnamed, or a tag of the model's own named among them
// (pipeline/derived.ts, sourced; calls/completion.ts): the core sends back, and ends, an answer the sources hold for a tag its agent was
// never shown; or it takes a tag the model wrote that it was never shown. Red too with a direct answer's parts left out of them (sourcedOf):
// the core drops a direct answer the rows hold for a tag the masking wrote in a part it leaves.
test('@lesson an answer names apart each tag its masking wrote for words the model wrote in clear that the request\'s sources hold -- a form of a name a source\'s dictionary holds whose tag no text shown carries, the registry knowing it; the same canonical of one; an amount a source holds --, in its text or in a part a direct answer leaves, never a tag the model wrote, nor a name of no source, which stays as written', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const ysolde = identify(keys, 'PERSON', 'ysolde morvellane').id;
    forgetTagKeys(keys);
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const unshown: DerivedSourceWriteCall = { memoryId: '5555666677778888eeeeffff00001111', namespace: '00000000000000bb', space: SPACE_TWO, dictionary: sealFamilyDictionary(key, r.other.counter,
        { workspace: WORKSPACE, space: SPACE_TWO, family: '5555666677778888eeeeffff00001111', namespace: '00000000000000bb' }, { tier3: [], forms: [{ id: ysolde, form: 'Ysolde Morvellane' }] },
        shapeOf([`Chaired by [PERSON_${ysolde}].`], '00000000000000bb', false), random).map(encodeBase64url) };
    key.fill(0);
    const mail = 'glenmarrow.freight.ltd@harbour.example';
    const names = [...READS, nameOf('Ysolde Morvellane', 'PERSON'), nameOf('Morvellane, Ysolde', 'PERSON'), nameOf('Quentin Arbelow', 'PERSON'), { surface: mail, category: 'email' as const }];
    const source = { source: { texts: [r.page.masked], writes: [r.write, unshown] } };
    const written = `Ysolde Morvellane met ${r.person} about $48,250.00, writing to ${mail}; Quentin Arbelow did not.`;
    const known = depsOf(r.world, answerWritten(written, []), names);
    const { answer } = await completion(r.call(STEP, { ...source, knownIdentities: [{ id: ysolde, type: 'PERSON' }] }), known.deps, signal(), 20_000);
    const step = answer.step.kind === 'answer' ? answer.step : assert.fail(JSON.stringify(answer.step));
    const minted = tagsOf(step.text).find((t) => t.startsWith('[EMAIL_')) ?? assert.fail(step.text);
    assert.equal(step.text, `[PERSON_${ysolde}] met ${r.person} about ${r.amount}, writing to ${minted}; Quentin Arbelow did not.`);
    assert.deepEqual([...step.sourced ?? []].sort(), [`[PERSON_${ysolde}]`, r.amount].sort(),
        'her form, rule 1\'s by the registry, and the amount; not the tag the model wrote, nor the address the masking minted, which holds the source\'s name');
    // The registry knowing her not, a writing of her canonical: the same identity, the sources'.
    const unknown = depsOf(r.world, answerWritten(`Morvellane, Ysolde met ${r.person}.`, []), names);
    const canonical = (await completion(r.call(STEP, source), unknown.deps, signal(), 20_000)).answer.step;
    assert.deepEqual(canonical.kind === 'answer' ? [canonical.text, canonical.sourced] : canonical, [`[PERSON_${ysolde}] met ${r.person}.`, [`[PERSON_${ysolde}]`]]);
    // A direct answer's part, masked as its text: her form there the sources' too, its text naming none.
    const parted = depsOf(r.world, directWritten(`${r.person} paid.`, [1], 'memory', ['whether Ysolde Morvellane met them']), names);
    const direct = (await completion(r.call({ purpose: 'answer', prompt: 'The rows:', cacheBreaks: [] }, { ...source, knownIdentities: [{ id: ysolde, type: 'PERSON' }] }), parted.deps,
        signal(), 20_000)).answer.step;
    assert.deepEqual(direct.kind === 'answer' ? [direct.text, direct.unanswered, direct.sourced] : direct,
        [`${r.person} paid.`, [`whether [PERSON_${ysolde}] met them`], [`[PERSON_${ysolde}]`]]);
    // The control: the model writing every tag itself, none is the masking's.
    const tagged = depsOf(r.world, answerWritten(`[PERSON_${ysolde}] met ${r.person} about ${r.amount}.`, []), names);
    const own = (await completion(r.call(STEP, { ...source, knownIdentities: [{ id: ysolde, type: 'PERSON' }] }), tagged.deps, signal(), 20_000)).answer.step;
    assert.deepEqual(own.kind === 'answer' ? own.sourced : own, undefined);
});

// @lesson -- red with a fact masked otherwise than its answer, or one dropped unsaid (calls/facts.ts, factOf; calls/completion.ts,
// rememberOf and factSourceOf): a tag its sources show proposed again or REDACTED, the question's Tier 3 tag left in the fact or its value
// lost, an item of no form or of no words, or a fact its masking refuses, missing from the list by its place or answered otherwise.
test('@lesson each fact its model wrote is answered by its place: one kept masked as its answer is -- the tags its sources show kept as the registry\'s, never proposed, the question\'s amount moved into its own namespace and its value sealed with it --; an item of no form, a fact of no words, one its speaker did not say, one its masking refuses, one holding a tag no source of its call shows, each not kept by its reason, a text where it is offered alone', async () => {
    const r = await completionWorld();
    const amount = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    // An offer of an earlier answer her turn adopts, its tag shown by no source of this call.
    const offer = `${r.person} owes the ferry [PERSON_${'f'.repeat(16)}] a fee.`;
    // And one copying a tag a source's text shows whose write the call carries not: its value none the request holds.
    const uncarried = '[AMOUNT_00000000000000dd_1]';
    const owed = `${r.person} owes ${uncarried}.`;
    const said = `${r.person} pay ${amount} to ${r.tobias}`;
    const remember = [
        { fact: 7, said: [] }, { fact: '   ', said: ['x'] }, { fact: `${said}.`, said: [said] }, { fact: `${r.person} pays fourteen.`, said: [`${r.person} pay`] },
        { fact: `${said}\ud800.`, said: [said] }, { fact: offer, said: [offer, r.person] }, { fact: owed, said: [owed, r.person] },
    ];
    const { deps } = depsOf(r.world, chatWritten('Noted.', [], remember as never, [], 'knowledge'));
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [], offers: [offer, owed] }, personal: [amount] };
    const source = { texts: [r.page.masked, r.otherText, `TEST payments: ${uncarried}.`], writes: [r.write, r.otherWrite] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts, source }), deps, signal(), 20_000);
    assert.equal(answer.step.kind, 'answer', JSON.stringify(answer.step));
    const step = answer.step as Extract<Step, { kind: 'answer' }>;
    assert.deepEqual(step.notKept, [{ place: 1, why: 'form' }, { place: 2, why: 'empty' }, { place: 4, why: 'not_said', text: `${r.person} pays fourteen.` },
        { place: 5, why: 'mask_input_refused' }, { place: 6, why: 'tag_not_held' }, { place: 7, why: 'tag_not_held' }]);
    const [fact] = step.remembered!;
    assert.deepEqual([step.remembered!.length, fact!.place], [1, 3]);
    assert.equal(fact!.masked, `${r.person} pay [AMOUNT_${fact!.namespace}_1] to ${r.tobias}.`, 'the question\'s amount moved into the fact\'s own namespace');
    assert.deepEqual(fact!.tier3Tags, [{ tag: `[AMOUNT_${fact!.namespace}_1]`, personal: true, copies: amount }], 'a person\'s, as the turn\'s masking marked it, beside the tag it copies');
    const idOf = (tag: string) => parseTags(tag)[0]!;
    assert.deepEqual([...fact!.kept].sort((a, b) => (a.id < b.id ? -1 : 1)), [r.person, r.tobias].map(idOf).map((t) => ({ id: (t as { id: string }).id, type: 'PERSON' }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)), 'the names its sources show kept as the registry\'s');
    assert.deepEqual(fact!.identities, [], 'none proposed');
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE, r.world.epoch, 'decrypt');
    const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: fact!.memoryId, namespace: fact!.namespace }, fact!.dictionary.map((piece) => decodeBase64url(piece)!));
    key.fill(0);
    assert.deepEqual(opened.tier3.map((v) => [v.type, v.counter, v.value]), [['AMOUNT', 1, '$9,100.00']], 'its value sealed with it, as the question holds it');
});

// @lesson -- red with a name that two of its sources write under two types kept twice (calls/facts.ts, `kept`): the core takes a kept name once, and
// refuses the fact, whose turn the thread then keeps without it.
test('@lesson a fact that names one identity by two sources\' tags, one written before a context gave the name its type, keeps it once', async () => {
    const r = await completionWorld();
    const tag = parseTags(r.tobias)[0] as { readonly id: string };
    const other = `[ORGANIZATION_${tag.id}]`;
    const said = `${r.person} pays ${r.tobias}, not ${other}.`;
    const { deps } = depsOf(r.world, chatWritten('Noted.', [], [{ fact: said, said: [said, r.person] }] as never, [], 'knowledge'));
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [], offers: [said] }, personal: [] };
    const source = { texts: [r.page.masked, r.otherText, `TEST ${other} sold it.`], writes: [r.write, r.otherWrite] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts, source }), deps, signal(), 20_000);
    const step = answer.step as Extract<Step, { kind: 'answer' }>;
    assert.equal(step.remembered?.length, 1, JSON.stringify(answer.step));
    assert.deepEqual(step.remembered![0]!.kept.map((k) => k.id).filter((id) => id === tag.id), [tag.id]);
});

// @lesson -- red with the remember item read without its replacement (calls/completion.ts, rememberOf), one of no form taken, a fact's id as
// its turn lists it refused (packages/masker-wire, isShownReplacement), or the replacement left off the fact made (calls/facts.ts, factOf): a
// correction reached the core as a plain fact, or named what no write binds.
test('@lesson a fact\'s replacement as its model wrote it: none, or the id its turn showed the memory by -- a document\'s, or a fact\'s of the reserved form -- and why, kept with the fact; a document of no id\'s form, a client\'s memory id, a source\'s id, a version, a reason of none, a member more or none, the item of no form', async () => {
    const r = await completionWorld();
    const amount = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    const said = `${r.person} pay ${amount} to ${r.tobias}`;
    const document = `doc_${'a'.repeat(32)}`;
    const fact = `8${'b'.repeat(31)}`;
    const item = (over: Readonly<Record<string, unknown>>) => ({ fact: `${said}.`, said: [said], ...over });
    const remember = [
        item({ replaces: null }), item({ replaces: { document, because: 'wrong' } }), item({ replaces: { document: fact, because: 'changed' } }),
        item({ replaces: { document: 'doc_123', because: 'wrong' } }), item({ replaces: { document: `0${'b'.repeat(31)}`, because: 'wrong' } }),
        item({ replaces: { document: `mem_${fact}`, because: 'wrong' } }), item({ replaces: { document, because: 'wrong', version: 2 } }),
        item({ replaces: { document, because: 'outdated' } }), item({ replaces: { document, because: 'changed', extra: 1 } }), { fact: `${said}.`, said: [said] },
    ];
    const { deps } = depsOf(r.world, { ...directWritten('Noted.', [], 'knowledge'), remember, forget: [] });
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [], offers: [] }, personal: [amount] };
    const source = { texts: [r.page.masked, r.otherText], writes: [r.write, r.otherWrite] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts, source }), deps, signal(), 20_000);
    assert.equal(answer.step.kind, 'answer', JSON.stringify(answer.step));
    const step = answer.step as Extract<Step, { kind: 'answer' }>;
    assert.deepEqual(step.remembered!.map((f) => [f.place, f.replaces]), [[1, null], [2, { document, because: 'wrong' }], [3, { document: fact, because: 'changed' }]]);
    assert.deepEqual(step.notKept, [4, 5, 6, 7, 8, 9, 10].map((place) => ({ place, why: 'form' })));
});

/** A JSON schema as the strict schemas write it: a type, an enum, a choice of schemas, a list's items, an object's members. */
type SchemaNode = { readonly type?: string; readonly enum?: readonly unknown[]; readonly anyOf?: readonly SchemaNode[]; readonly items?: SchemaNode;
    readonly properties?: Readonly<Record<string, SchemaNode>>; readonly required?: readonly string[]; readonly additionalProperties?: boolean };

/** Whether `value` holds to `schema`, read by the keywords the strict schemas use: an object's required members, and others where it allows them. */
function admits(schema: SchemaNode, value: unknown): boolean {
    if (schema.anyOf !== undefined) return schema.anyOf.some((one) => admits(one, value));
    if (schema.enum !== undefined && !schema.enum.includes(value)) return false;
    if (schema.type === 'null' || schema.type === 'string') return schema.type === 'null' ? value === null : typeof value === 'string';
    if (schema.type === 'array') return Array.isArray(value) && value.every((item) => admits(schema.items!, item));
    if (schema.type !== 'object' || value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    return (schema.required ?? []).every((name) => Object.hasOwn(value, name)) && Object.entries(value).every(([name, member]) => (
        schema.properties !== undefined && Object.hasOwn(schema.properties, name) ? admits(schema.properties[name]!, member) : schema.additionalProperties !== false));
}

// @lesson -- red with the remember tool's items written in the chat's schemas otherwise than the masker reads them (packages/masker-wire,
// completion.ts, REMEMBER_MEMBERS): the chat's model, held to its schema, wrote no replacement, or one the masker's reader refuses.
test('@lesson each schema a chat\'s turn is answered under holds a remembered fact to fact, said and replaces, each required and no other: replaces null, or a document and why of REPLACES_BECAUSE and no other member', () => {
    const document = `doc_${'a'.repeat(32)}`;
    const item = (over: Readonly<Record<string, unknown>>) => ({ fact: 'TEST The ferry runs at noon.', said: ['TEST The ferry runs at noon'], ...over });
    const held = [item({ replaces: null }), ...REPLACES_BECAUSE.map((because) => item({ replaces: { document, because } }))];
    const refused = [item({}), item({ replaces: null, kept: true }), item({ replaces: document }), item({ replaces: { document } }), item({ replaces: { document, because: 'outdated' } }),
        item({ replaces: { document, because: 'wrong', version: 2 } })];
    const answerOf = (wire: AnswerSchemaWire): SchemaNode => {
        const schema = wire.schema as SchemaNode;
        return schema.properties!.answer === undefined ? schema : schema.properties!.answer.anyOf!.find((one) => one.type === 'object')!;
    };
    for (const wire of [CHAT_DIRECT_ANSWER_SCHEMA, CHAT_AGENT_STEP_SCHEMA, CHAT_AGENT_STEP_VALUES_SCHEMA]) {
        const items = answerOf(wire).properties!.remember!.items!;
        assert.deepEqual([held.map((one) => admits(items, one)), refused.map((one) => admits(items, one))], [held.map(() => true), refused.map(() => false)], wire.name);
    }
});

// @lesson -- red with a fact's own values read off its masking's dictionary rather than its text (calls/facts.ts, factOf): a value of hers
// the model wrote in clear, which the masking reads as her tag, leaving a slot no text shows and failing the call.
test('@lesson a fact that writes her names and values in clear is masked as her answer is: each read as the tag her turn holds, her value moved into the fact\'s namespace and sealed with it, the fact kept and no name proposed', async () => {
    const r = await completionWorld();
    const amount = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    const said = 'Elspeth Varrow pay $9,100.00 to Tobias Quellmore';
    const { deps } = depsOf(r.world, chatWritten('Noted.', [], [{ fact: `${said}.`, said: [said] }], [], 'knowledge'));
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [], offers: [] }, personal: [amount] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts }), deps, signal(), 20_000);
    assert.equal(answer.step.kind, 'answer', JSON.stringify(answer.step));
    const step = answer.step as Extract<Step, { kind: 'answer' }>;
    assert.equal(step.notKept, undefined, JSON.stringify(step.notKept));
    const [fact] = step.remembered!;
    assert.equal(fact!.masked, `${r.person} pay [AMOUNT_${fact!.namespace}_1] to ${r.tobias}.`);
    assert.deepEqual([fact!.identities, fact!.tier3Tags], [[], [{ tag: `[AMOUNT_${fact!.namespace}_1]`, personal: true, copies: amount }]]);
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE, r.world.epoch, 'decrypt');
    const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: fact!.memoryId, namespace: fact!.namespace }, fact!.dictionary.map((piece) => decodeBase64url(piece)!));
    key.fill(0);
    assert.deepEqual(opened.tier3.map((v) => [v.type, v.counter, v.value]), [['AMOUNT', 1, '$9,100.00']]);
});

// @lesson -- red with a fact's value written in another form than her turn's kept (calls/facts.ts, factOf, what its masking leaves as
// written): her date of birth in clear in a fact, where no erasure reaches it.
test('@lesson a fact that writes her value in another form than her turn\'s is not kept and its text not returned; written as her turn writes it, it is', async () => {
    const born = (surface: string): DoubleName => ({ surface, category: 'dob' });
    const r = await completionWorld('Was Elspeth Varrow born on 4 May 1961?', random, [...READS, born('4 May 1961')]);
    const dob = tagsOf(r.asked.masked).find((t) => t.startsWith('[DOB_'));
    assert.ok(dob !== undefined, `the control: her date of birth a tag of her turn, ${r.asked.masked}`);
    const [moved, same] = ['Elspeth Varrow was born on May 4, 1961.', 'Elspeth Varrow was born on 4 May 1961.'];
    const remember = [moved, same].map((fact) => ({ fact, said: ['Elspeth Varrow born on 4 May 1961', 'was'] }));
    const { deps } = depsOf(r.world, chatWritten('Noted.', [], remember, [], 'knowledge'), [...READS, born('4 May 1961'), born('May 4, 1961')]);
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [], offers: [] }, personal: [dob] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts }), deps, signal(), 20_000);
    const step = answer.step as Extract<Step, { kind: 'answer' }>;
    assert.deepEqual(step.notKept, [{ place: 1, why: 'mask_input_refused' }], JSON.stringify(step));
    assert.deepEqual(step.remembered!.map((f) => [f.place, f.masked]), [[2, `${r.person} was born on [DOB_${step.remembered![0]!.namespace}_1].`]]);
});

// @lesson -- red with a fact's own values dropped (calls/facts.ts, factOf, the values its text shows): an address of hers that the fact's
// masking makes the user's, a tag of the fact's own, sealed with it.
test('@lesson a fact holding an address of hers that its masking makes the user\'s keeps it as a value of its own: its tag in its text, its value sealed in its slot', async () => {
    const r = await completionWorld();
    const keys = r.world.custody.openRoot(WORKSPACE, r.world.root);
    const town = identify(keys, 'LOCATION', 'wendlemere').id;
    forgetTagKeys(keys);
    const family = { workspace: WORKSPACE, space: SPACE_TWO, family: 'abab1212cdcd3434efef5656abab7878', namespace: '00000000000000a1' };
    const lives = `She lives in [LOCATION_${town}].`;
    const sealing = r.world.custody.openEpochKey(WORKSPACE, SPACE_TWO, r.other, 'encrypt');
    const write: DerivedSourceWriteCall = { memoryId: family.family, namespace: family.namespace, space: SPACE_TWO, dictionary: sealFamilyDictionary(sealing, r.other.counter, family,
        { tier3: [], forms: [{ id: town, form: 'Wendlemere' }] }, shapeOf([lives], family.namespace, false), random).map(encodeBase64url) };
    sealing.fill(0);
    const said = 'The lease is for 27 Lantern Row, Wendlemere';
    const reads: readonly DoubleName[] = [{ surface: '27 Lantern Row', category: 'street' }, nameOf('Wendlemere', 'LOCATION')];
    const { deps } = depsOf(r.world, chatWritten('Noted.', [], [{ fact: `${said}.`, said: [said] }], [], 'knowledge'), reads);
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [`${said}.`], offers: [] }, personal: [] };
    const source = { texts: [r.page.masked, lives], writes: [r.write, write] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts, source }), deps, signal(), 20_000);
    const step = answer.step as Extract<Step, { kind: 'answer' }>;
    const [fact] = step.remembered ?? [];
    assert.ok(fact !== undefined && step.notKept === undefined, JSON.stringify(step));
    assert.equal(fact.masked, `The lease is for [ADDRESS_${fact.namespace}_1].`);
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE, r.world.epoch, 'decrypt');
    const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: fact.memoryId, namespace: fact.namespace }, fact.dictionary.map((piece) => decodeBase64url(piece)!));
    key.fill(0);
    assert.deepEqual(opened.tier3.map((v) => [v.type, v.counter, v.value]), [['ADDRESS', 1, '27 Lantern Row, Wendlemere']]);
});

// @lesson -- red with a value past its family's cap dropped from a fact (calls/completion.ts, factSourceOf: the sources' capped values and
// the question's long tags): a fact copying the question's amount past its cap, or adopting an offer that copies a source's, not kept.
test('@lesson a value past its family\'s cap, the question\'s or a source\'s, copied into a fact keeps its tag, moved into the fact\'s namespace, its slot empty: the fact kept, never its value read', async () => {
    const long = `$${'999,'.repeat(16)}999.00`;
    const r = await completionWorld(`Did Elspeth Varrow pay ${long} to Tobias Quellmore?`);
    const amount = tagsOf(r.asked.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    assert.ok(amount !== undefined, r.asked.masked);
    const capped = amountsWrite(r, 'cccc0000cccc0000cccc0000cccc0000', '00000000000000cc', [long, '$1.00']);
    const offer = `${r.person} owes ${capped.tags[0]} too.`;
    const said = `${r.person} pay ${amount}`;
    const remember = [{ fact: `${said}.`, said: [said] }, { fact: offer, said: [offer, r.person] }];
    const { deps } = depsOf(r.world, chatWritten('Noted.', [], remember, [], 'knowledge'));
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [], offers: [offer] }, personal: [] };
    const source = { texts: [r.page.masked, capped.text], writes: [r.write, capped.write] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts, source }), deps, signal(), 20_000);
    const step = answer.step as Extract<Step, { kind: 'answer' }>;
    assert.equal(step.notKept, undefined, JSON.stringify(step.notKept));
    assert.deepEqual(step.remembered!.map((f) => f.masked), [`${said.replace(amount, `[AMOUNT_${step.remembered![0]!.namespace}_1]`)}.`,
        offer.replace(capped.tags[0]!, `[AMOUNT_${step.remembered![1]!.namespace}_1]`)]);
    const key = r.world.custody.openEpochKey(WORKSPACE, SPACE, r.world.epoch, 'decrypt');
    const slots = step.remembered!.map((f) => openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: f.memoryId, namespace: f.namespace },
        f.dictionary.map((piece) => decodeBase64url(piece)!)).tier3.map((v) => [v.type, v.counter, v.value]));
    key.fill(0);
    assert.deepEqual(slots, [[['AMOUNT', 1, null]], [['AMOUNT', 1, null]]], 'each slot empty, as its source holds it');
    assert.deepEqual(step.remembered!.map((f) => f.tier3Tags.map((m) => m.personal)), [[false], [true]], 'the turn\'s as it marked it, a source\'s held a person\'s');
});

// @lesson -- red with an answer's facts read past its bound (calls/completion.ts, the step's bound over its texts and its facts): a fact the
// masker cannot read whole masked fact by fact, the answer it rides kept.
test('@lesson an answer\'s facts are within its bound: a fact past what the masker reads whole makes the answer unusable by its length, the masking never asked', async () => {
    const r = await completionWorld();
    const long = 'a '.repeat(MAX_CONTENT_UNITS);
    const { deps, ner } = depsOf(r.world, chatWritten('Noted.', [], [{ fact: long, said: [long] }], [], 'knowledge'));
    const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: [], offers: [] }, personal: [] };
    const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts }), deps, signal(), 20_000);
    assert.deepEqual([answer.step, ner.calls.length], [{ kind: 'unusable', why: 'length' }, 0]);
});

// @lesson -- red with a fact's identities read past a write's bound (calls/facts.ts, factOf, the write's bounds): a fact naming more
// identities than a write holds kept, past the anchors' bound the core's contract holds any write to.
test('@lesson a fact holds the identities a write holds, at their edge: 512 names of her two turns kept as hers, 513 not kept by its place, too_many_identities, the answer it rides kept', async () => {
    const r = await completionWorld();
    const person = (i: number) => ['PERSON', `c0ffee${i.toString(16).padStart(10, '0')}`, `Adam Qzx${letters(i)}`] as const;
    for (const n of [MAX_ENTITY_ANCHORS, MAX_ENTITY_ANCHORS + 1]) {
        const half = Math.floor(n / 2);
        const turns = [namesWrite(r, 'b'.repeat(32), 'b'.repeat(16), Array.from({ length: half }, (_, i) => person(i))),
            namesWrite(r, 'd'.repeat(32), 'd'.repeat(16), Array.from({ length: n - half }, (_, i) => person(half + i)))];
        const fact = turns.map((t) => t.text).join(' ');
        const { deps } = depsOf(r.world, chatWritten('Noted.', [], [{ fact, said: turns.map((t) => t.text) }], [], 'knowledge'));
        const facts = { epochKeys: [r.world.epoch], currentEpoch: r.world.epoch.counter, speaker: 'person' as const, spoken: { turns: turns.map((t) => t.text), offers: [] }, personal: [] };
        const source = { texts: [r.page.masked, ...turns.map((t) => t.text)], writes: [r.write, ...turns.map((t) => t.write)] };
        const { answer } = await completion(r.call({ purpose: 'answer', prompt: 'TEST', cacheBreaks: [], remember: true }, { facts, source }), deps, signal(), 20_000);
        assert.equal(answer.step.kind, 'answer', JSON.stringify(answer.step).slice(0, 300));
        const step = answer.step as Extract<Step, { kind: 'answer' }>;
        const kept = step.remembered!.map((f) => [f.place, f.anchors.length, f.kept.length]);
        assert.deepEqual([kept, step.notKept], n === MAX_ENTITY_ANCHORS ? [[[1, n, n]], undefined] : [[], [{ place: 1, why: 'too_many_identities' }]], `${n} names`);
    }
});

// @lesson -- red with a release's part kept masked left where the core placed it once the masker writes before it, or taking what the masker
// writes at its end (calls/completion.ts, placed's `kept`): a name shown in the thread its reader reads masked, or kept from what it wrote.
test('@lesson a release\'s part kept masked moves by what the masker writes before it or at its start, and takes nothing it writes at its end', () => {
    const prompt = 'Head. Turn: [PERSON_0123456789abcdef]. Tail.';
    const part = { from: prompt.indexOf('Turn'), to: prompt.indexOf(' Tail') };
    const none = { custody: {} as CompletionDeps['custody'] };
    const at = (amountsAt?: number) => placed({ ...STEP, purpose: 'release', prompt, project: { id: 'prj_a', incarnation: '1' }, ...(amountsAt === undefined ? {} : { amountsAt }), keptMasked: [part] }, 'mid', none,
        'AMOUNTS');
    const kept = (p: ReturnType<typeof at>) => p.prompt.slice(p.kept![0]!.from, p.kept![0]!.to);
    assert.deepEqual(at().kept, [part], 'nothing written: where the core placed it');
    for (const where of [2, part.from, part.to, prompt.length]) assert.equal(kept(at(where)), prompt.slice(part.from, part.to), `written at ${where}`);
    assert.deepEqual([at(part.from).kept, at(part.to).kept], [[{ from: part.from + 7, to: part.to + 7 }], [part]], 'at its start it moves; at its end it takes none of it');
    const within = at(part.from + 5);
    assert.equal(kept(within), `${prompt.slice(part.from, part.from + 5)}AMOUNTS${prompt.slice(part.from + 5, part.to)}`, 'within it, it takes what is written there');
});
