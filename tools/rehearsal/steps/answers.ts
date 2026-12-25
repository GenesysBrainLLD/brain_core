// The journey's sixth step: searches and turns through every door but the edge's REST, each answer held to the passage that states it --
// the run's, at its version, the very words with the name's tag in them --; the thread read again as its turns gave it; what the writer's
// key reads taken out by `gb export` (exports.ts); a fact a turn keeps, then forgets, nothing else with it but the answers shown it; a turn
// and a conversation deleted. Everything here is asked masked: no answer writes in clear what the masker keeps behind a tag in its
// question, as the same question's turn reads. A question whose model came to no answer is asked again, as its reply says to.

import { MCP_PROTOCOL_VERSION } from '../../../packages/sdk/src/index.ts';
import { RETIRED_NOTES } from '../../../services/core/src/repositories/derivedAnswers.ts';
import { check, oneLine, sameJson, sameSet, says, type Check, type Conditions } from '../checks.ts';
import { asJson, listOf, MCP_VIEW, texts, type Json } from '../contracts.ts';
import { AMOUNT, ENGLISH, FACT, GERMAN, SPANISH, type RehearsalDocument } from '../material.ts';
import { STAGES_MS, type Language, type Own, type Rehearsal, type Step } from '../rehearsal.ts';
import { hostAuthorized } from '../signIns.ts';
import { exportHolds } from './exports.ts';
import { cliFeed, dataOf, feedRead, groundsOf, readAs, settled, tool, units, type Reads } from './readings.ts';
import { strangerIn, went } from './replies.ts';

/** What a question of the run's is answered by: the document that states it, the words that do, and the writing in them that answers it. */
export type Asked = { readonly language: Language; readonly fact: string; readonly answer: string };
export const askedOf = (language: Language, document: RehearsalDocument): Asked => ({ language, fact: document.fact, answer: document.answer });

/** The tag the run read in the place of an answer, and the words that state it as its page reads masked. */
function statedOf(r: Rehearsal, asked: Asked): { readonly tag: string; readonly words: string } {
    const read = [...r.known].flatMap(([tag, held]) => held.map((writing) => ({ tag, writing }))).find(({ writing }) => writing.includes(asked.answer));
    if (read === undefined) throw new Error(`the journey has no tag of ${asked.answer} yet: a step before it did not read it`);
    return { tag: read.tag, words: asked.fact.replace(asked.fact.includes(read.writing) ? read.writing : asked.answer, read.tag) };
}

/** How often at the most the run asks one question, its reply saying each time to ask it again. */
const ASKINGS = 3;

/**
 * What a question came to: asked again while its model comes to no answer and its reply says to ask the same, or while what came is not
 * `done`, but never once it `wrote` something, which a turn asked again would write twice; the last reply, whatever it holds.
 */
export async function askedAgain(ask: () => Promise<Json>, done: (reply: Json) => boolean = () => true, wrote: (reply: Json) => boolean = () => false): Promise<Json> {
    for (let left = ASKINGS - 1; ; left -= 1) {
        const reply = await ask();
        if (left === 0 || wrote(reply) || (asJson(asJson(reply.answer).noAnswer).action !== 'retry' && done(reply))) return reply;
    }
}

/** A turn said in a conversation of its own, a new one each time it is asked again, so that its thread holds that turn alone. */
async function ownTurn(open: () => Promise<Json>, say: (conversation: string) => Promise<Json>): Promise<readonly [opened: Json, turn: Json, conversation: string]> {
    let opened: Json = {};
    const turn = await askedAgain(async () => {
        opened = await open();
        return say(String(opened.conversationId));
    });
    return [opened, turn, String(opened.conversationId)];
}

/** A conversation's thread as the CLI reads it on the writer's key, every page of it. */
const threadOf = (r: Rehearsal, conversation: string) => r.pages(async (cursor) =>
    r.ok(await r.key('writer', ['chat', 'history', conversation, '--space', r.need('alpha'), ...(cursor === null ? [] : ['--cursor', cursor])]), 'a thread, masked'));

/**
 * Whether an answer rests on what states it: the passage of the run's document with the very words, a record of it naming the answer, or
 * that document by its id alone, as an answer cites what it read of one in a list or in its brief, where its page holds the words.
 */
export async function restsHolds(r: Rehearsal, reply: unknown, asked: Asked): Promise<{ readonly conditions: Conditions; readonly seen: unknown }> {
    const reads: Reads = async (command, call) => dataOf(await tool(r, 'writer', command, call, ['alpha'], 'what an answer rests on'));
    const grounds = await groundsOf(reply, reads);
    const { documentId, version } = r.document(asked.language);
    const { tag, words } = statedOf(r, asked);
    const own = grounds.filter((g) => g.documentId === documentId);
    const answer = asJson(asJson(reply).answer);
    const byItsId = listOf(answer.restsOn).some((cited) => sameJson(cited, { documentId }));
    const inItsPage = byItsId && (r.made.own[documentId] as Own).pages.some((page) => oneLine(page.text).includes(oneLine(words)));
    return {
        conditions: {
            'from the memory, as it says': answer.from === 'memory' && answer.stated === true, 'the document that states it, a passage or a record of it': byItsId || own.length > 0, 'at the version written': own.every((g) => g.version === version),
            'the very words that state it': inItsPage || own.some((g) => (g.kind === 'passage' ? oneLine(g.text).includes(oneLine(words)) : g.text.includes(tag))),
        },
        seen: { restsOn: answer.restsOn, grounds: grounds.map((g) => `a ${g.kind} of ${String(g.documentId)} at ${String(g.version)}: ${oneLine(g.text).slice(0, 160)}`) },
    };
}

/** An answer asked masked, held to its source and to what it must say: two checks, each its own. */
async function answered(r: Rehearsal, checks: Check[], what: string, reply: Json, asked: Asked): Promise<void> {
    const rests = await restsHolds(r, reply, asked);
    checks.push(check(`${what}: its answer rests on the words of the document that states it`, rests.conditions, rests.seen));
    checks.push(check(`${what}: its answer gives ${asked.answer} by the tag, beside rows of the Space asked`, {
        'the tag in its text': String(asJson(reply.answer).text).includes(statedOf(r, asked).tag), 'its rows of the Space asked': listOf(reply.data).length > 0 && listOf(reply.data).every((row) => row.spaceId === r.need('alpha')),
    }, asJson(reply.answer).text));
}

/** A thread's two messages, its turn and the turn's answer, as a masked reading gives them, held to what was said and answered. */
function threadHolds(r: Rehearsal, { items, whole }: { readonly items: readonly Json[]; readonly whole: boolean }, question: string, turn: Json): Conditions {
    const [said, answer] = items;
    return {
        'a turn and its answer, in their places': whole && sameJson(items.map((m) => [m.position, m.role]), [[1, 'turn'], [2, 'answer']]),
        'the turn as it was said': readAs(r, said?.text, question) !== null,
        'the answer, and what it remembered, as its turn gave them': answer?.text === asJson(turn.answer).text && sameJson([answer?.answer, answer?.memory], [turn.answer, turn.memory]),
    };
}

export const ANSWERS: Step = {
    name: 'searches and turns, through every door, their answers resting on their sources',
    async run(r, checks) {
        const alpha = r.need('alpha');
        const key = await r.keyCredential('writer');
        const python = async (operation: string, input: Json, what: string) => r.value(await r.python.call(r.keyFile('writer'), operation, { project_id: r.project, ...input }), what);
        const sdk = async (operation: string, input: Json, what: string) => r.value(await r.sdk.call(key, operation, { projectId: r.project, ...input }), what);
        const [en, de, es] = [askedOf('en', ENGLISH), askedOf('de', GERMAN), askedOf('es', SPANISH)];
        const inEnglish = await askedAgain(async () => r.ok(await r.key('writer', ['search', '--file', '-', '--want', 'answer', '--spaces', alpha], { stdin: ENGLISH.question }), 'a search by the CLI'));
        await answered(r, checks, "the CLI's search", inEnglish, en);
        const inGerman = [await askedAgain(() => sdk('search', { question: GERMAN.question, spaces: [alpha], want: 'answer' }, 'a search by the TypeScript SDK'))];
        await answered(r, checks, "the TypeScript SDK's search", inGerman[0] as Json, de);
        const inSpanish = await askedAgain(() => python('search', { question: SPANISH.question, spaces: [alpha], want: 'answer' }, 'a search by the Python SDK'));
        await answered(r, checks, "the Python SDK's search", inSpanish, es);
        const local = await askedAgain(async () => r.value(await r.local.tool('genesysbrain_search', { projectId: r.project, question: AMOUNT.question, spaces: [alpha], want: 'answer' }), 'a search by the local MCP'));
        await answered(r, checks, "the local MCP's search", local, { language: 'en', fact: AMOUNT.fact, answer: AMOUNT.writing });

        r.made.host = await hostAuthorized(r.installed, r.halt, r.settings, r.owner, r.reached);
        const discovered = await r.hosted.rpc('server/discover', {});
        const offered = listOf((await r.hosted.rpc('tools/list', {})).result?.tools);
        const declared = listOf(MCP_VIEW.filter((t) => t.server === 'hosted')).map(({ server: _server, operations: _operations, ...shown }): Json => shown);
        checks.push(check('the hosted MCP, its host let in by the owner through the issuer and her consent, says its protocol and its tools', {
            'the protocol it speaks': texts(discovered.result?.supportedVersions).includes(MCP_PROTOCOL_VERSION), 'that it has tools': asJson(discovered.result?.capabilities).tools !== undefined,
            'its tools by their names, no other': sameSet(offered.map((t) => t.name), declared.map((t) => t.name)),
            'each as it is declared: what it is for, what it takes and gives, and what it may do': offered.every((t) => says(t, declared.find(({ name }) => name === t.name) ?? {})),
        }, offered.map((t) => t.name)));
        inGerman.push(await askedAgain(async () => r.value(await r.hosted.tool('genesysbrain_search', { projectId: r.project, question: GERMAN.question, spaces: [alpha], want: 'answer' }), 'a search by the hosted MCP')));
        await answered(r, checks, "the hosted MCP's search", inGerman[1] as Json, de);

        const say: Say = async (text, into, want = 'answer') => r.ok(await r.key('writer', ['chat', 'send', into, '--file', '-', '--want', want, '--space', alpha], { stdin: text }), "the CLI's turn");
        const [opened, turn, conversation] = await ownTurn(async () => r.ok(await r.key('writer', ['chat', 'new', '--space', alpha]), 'a conversation'), (into) => say(ENGLISH.question, into));
        [r.made.ids.conversation, r.made.ids.turn] = [conversation, String(turn.message)];
        await answered(r, checks, "the CLI's turn", turn, en);
        const [sdkOpened, sdkTurn, sdkConversation] = await ownTurn(() => sdk('createConversation', { spaceId: alpha }, 'a conversation by the TypeScript SDK'),
            (into) => sdk('sendMessage', { spaceId: alpha, conversationId: into, text: GERMAN.question, want: 'answer' }, "the TypeScript SDK's turn"));
        r.made.ids.sdkConversation = sdkConversation;
        await answered(r, checks, "the TypeScript SDK's turn", sdkTurn, de);
        const [pyOpened, pyTurn, pyConversation] = await ownTurn(() => python('createConversation', { space_id: alpha }, 'a conversation by the Python SDK'),
            (into) => python('sendMessage', { space_id: alpha, conversation_id: into, text: SPANISH.question, want: 'answer' }, "the Python SDK's turn"));
        r.made.ids.pyConversation = pyConversation;
        await answered(r, checks, "the Python SDK's turn", pyTurn, es);
        checks.push(check('each turn is of its own conversation', {
            'each in the Space asked, neither private nor off the record': [opened, sdkOpened, pyOpened].every((c) => c.spaceId === alpha && c.private === false && c.offRecord === false),
            "the CLI's": turn.conversationId === conversation, "the TypeScript SDK's": sdkTurn.conversationId === sdkConversation, "the Python SDK's": pyTurn.conversationId === pyConversation,
            'three conversations': new Set([conversation, sdkConversation, pyConversation]).size === 3, 'three turns': new Set([turn.message, sdkTurn.message, pyTurn.message]).size === 3,
        }));
        const listed = await r.pages(async (cursor) => r.ok(await r.key('writer', ['chat', 'list', ...(cursor === null ? [] : ['--cursor', cursor])]), "the writer's conversations"));
        checks.push(check("the writer's own conversations are listed, each as it was made, with no word of their threads", {
            'the three, each as its creation answered it and the place of its last message alone': [opened, sdkOpened, pyOpened].every((c) => {
                const { lastPosition, ...made } = asJson(listed.items.find((item) => item.conversationId === c.conversationId));
                return sameSet(Object.keys(made), Object.keys(c)) && Object.entries(made).every(([name, value]) => c[name] === value) && Number(lastPosition) >= 1;
            }),
        }, listed.items));
        const thread = await threadOf(r, conversation);
        checks.push(check("the CLI's thread reads again, masked, as its turn went", threadHolds(r, thread, ENGLISH.question, turn), thread.items.map((m) => m.text)));
        const from = (cursor: string | null): Json => (cursor === null ? {} : { cursor });
        const sdkThread = await r.pages((cursor) => sdk('readMaskedHistory', { spaceId: alpha, conversationId: sdkConversation, ...from(cursor) }, "the TypeScript SDK's thread"));
        checks.push(check("the TypeScript SDK's thread reads again, masked, as its turn went", threadHolds(r, sdkThread, GERMAN.question, sdkTurn), sdkThread.items.map((m) => m.text)));
        const pyThread = await r.pages((cursor) => python('readMaskedHistory', { space_id: alpha, conversation_id: pyConversation, ...from(cursor) }, "the Python SDK's thread"));
        checks.push(check("the Python SDK's thread reads again, masked, as its turn went", threadHolds(r, pyThread, SPANISH.question, pyTurn), pyThread.items.map((m) => m.text)));
        await exportHolds(r, checks, listed.items, { [conversation]: thread.items, [sdkConversation]: sdkThread.items, [pyConversation]: pyThread.items });
        await deleted(r, checks, say, await keptAndForgotten(r, checks, say));
    },
};

type Say = (text: string, into: string, want?: string) => Promise<Json>;

/** A message as its thread gives it once a fact it lists is forgotten: the fact no more among what its turn remembered. */
const unlisted = (message: Json, memoryId: string): Json => (message.memory === undefined ? message
    : { ...message, memory: { ...asJson(message.memory), remembered: listOf(asJson(message.memory).remembered).filter((fact) => fact.memoryId !== memoryId) } });

/** A fact a turn asks to keep, kept and read in the feed as one statement; asked to forget it, the turn proposes it and its confirmation forgets it alone. The thread as it reads then. */
async function keptAndForgotten(r: Rehearsal, checks: Check[], say: Say): Promise<readonly Json[]> {
    const [alpha, conversation] = [r.need('alpha'), r.need('conversation')];
    const before = await settled(r, 'writer', 'alpha');
    const kept = await askedAgain(() => say(FACT.keep, conversation), undefined, (reply) => listOf(asJson(reply.memory).remembered).length > 0);
    const [remembered] = listOf(asJson(kept.memory).remembered);
    const memoryId = String(remembered?.memoryId);
    checks.push(check('a turn that asks to keep a fact keeps it, one, with the day it says, for the Space to read', {
        'one fact': listOf(asJson(kept.memory).remembered).length === 1, 'the day it says': String(remembered?.text).includes(FACT.day), 'no tag but of the words said': strangerIn(r.known, String(remembered?.text), FACT.keep) === null,
        "the Space's to read": remembered?.published === true && remembered.readers === 'members',
    }, kept.memory));
    const known = r.writtenIn('alpha');
    const fresh = (items: ReadonlyMap<string, Json>) => [...items.values()].filter((item) => !known.includes(String(item.documentId)));
    const stated = await r.awaited("the fact's memory in the feed", async () => {
        const added = fresh((await feedRead(cliFeed(r, 'writer', 'alpha'))).items);
        return added.length > 0 && added.every((item) => item.stage === 3) ? added : null;
    }, STAGES_MS);
    const fact = stated?.[0];
    const said = await feedRead(cliFeed(r, 'writer', 'alpha', ['--source', 'said']));
    checks.push(check('its memory is the one document the turn added, a statement of the app\'s, the only one the feed of statements holds', {
        'one document more': stated?.length === 1, 'a statement': fact?.source === 'said', "of the writer's app": fact?.writer === r.need('app_writer'), 'alone among the statements': sameSet([...said.items.keys()], [fact?.documentId]),
    }, stated));
    const replaces = remembered?.replacement === 'bound' ? String(asJson(remembered.replaces).document) : null;
    if (fact !== undefined) r.made.ids.fact = r.wrote('alpha', fact, { app: 'writer', source: 'said', replaces }, FACT.keep).documentId;
    /** Where the memory holds a name the fact says, as a read by its tag finds it, and what the thread says: with the fact there, and once it is forgotten. */
    const named = async () => (await units((more) => tool(r, 'writer', 'entity', { tag: r.tagOf(FACT.names), list: 'passages', ...more }, ['alpha'], 'the passages that name whom the fact is of'))).replies.flatMap((reply) => listOf(dataOf(reply).passages));
    const [found, thread] = [await named(), await threadOf(r, conversation)];
    const forgetting = await askedAgain(() => say(FACT.forget, conversation), (reply) => listOf(asJson(reply.memory).forget).length > 0);
    const proposed = listOf(asJson(forgetting.memory).forget);
    checks.push(check('a turn that asks to forget it proposes it, by its id, for its speaker to confirm', {
        'the fact among them, as it was kept': proposed.some((p) => sameJson(p, { id: memoryId, text: remembered?.text, forgetBy: 'you' })),
    }, proposed));
    const forgot = r.ok(await r.key('writer', ['chat', 'forget', conversation, String(forgetting.message), '--ids', memoryId, '--space', alpha]), 'the confirmation');
    checks.push(check('the confirmation of that id forgets it, and it alone', { 'the fact': sameSet(texts(forgot.forgotten), [memoryId]), 'nothing left undone': texts(forgot.notForgotten).length === 0 }, forgot));
    const after = await r.awaited("the fact's memory deleted in the feed", async () => {
        const read = await feedRead(cliFeed(r, 'writer', 'alpha'));
        return read.items.get(String(r.made.ids.fact))?.change === 'deleted' ? read : null;
    }, STAGES_MS) ?? await feedRead(cliFeed(r, 'writer', 'alpha'));
    if (fact !== undefined) went(r, String(fact.documentId));
    const rest = known.filter((id) => id !== r.made.ids.fact);
    checks.push(check('read back: the fact\'s memory is deleted, every other document as it was', {
        'the fact deleted': after.items.get(String(r.made.ids.fact))?.change === 'deleted', 'the others as they were': rest.every((id) => sameJson(after.items.get(id), before.items.get(id))),
        'no other document': sameSet([...after.items.keys()], r.writtenIn('alpha')),
    }, [...after.items.values()].map((item) => `${String(item.documentId)} ${String(item.change)}`)));
    const [left, { items: stands }] = [await named(), await threadOf(r, conversation)];
    const ofTheFact = (passage: Json): boolean => passage.document === r.made.ids.fact;
    const shownIt = stands.slice(thread.items.length);
    checks.push(check('the fact is found no more, nor listed where it was kept, and each answer shown it is retired; what was said and answered before it stands', {
        'found by a name it says, before': found.some(ofTheFact), 'no more since, the other passages as they were': sameJson(left, found.filter((passage) => !ofTheFact(passage))),
        'the thread up to the turn that kept it as it was, the fact no more in its list': sameJson(stands.slice(0, thread.items.length), thread.items.map((message) => unlisted(message, memoryId))),
        'the turn that asked to forget it as it was said': shownIt.some((m) => m.role === 'turn') && shownIt.every((m) => m.role !== 'turn' || readAs(r, m.text, FACT.forget) !== null),
        'its answer retired': shownIt.some((m) => m.role === 'answer') && shownIt.every((m) => m.role !== 'answer' || (m.text === RETIRED_NOTES.deleted && m.answer === undefined && m.memory === undefined)),
    }, { found: found.length, left: left.length, thread: stands.map((m) => String(m.text).slice(0, 80)) }));
    return stands;
}

/** A turn that asks what the fact said, for its rows alone, is given none of it; deleted, it leaves its thread empty; its conversation deleted is found no more; the other conversation stands as it `stood`. */
async function deleted(r: Rehearsal, checks: Check[], say: Say, stood: readonly Json[]): Promise<void> {
    const alpha = r.need('alpha');
    const brief = String(r.ok(await r.key('writer', ['chat', 'new', '--space', alpha]), 'a conversation to delete').conversationId);
    const sent = await say(FACT.question, brief, 'rows');
    const rows = listOf(sent.data).map((row) => row.documentId);
    checks.push(check('asked what the fact said, a search gives no row of it, and those of the document that says another day', {
        'none of the fact': !rows.includes(r.made.ids.fact), "the document's": rows.includes(r.document('en').documentId),
    }, rows));
    const held = await threadOf(r, brief);
    r.ok(await r.key('writer', ['chat', 'delete', brief, '--message', String(sent.message), '--space', alpha]), 'its turn deleted');
    const emptied = await threadOf(r, brief);
    r.ok(await r.key('writer', ['chat', 'delete', brief, '--space', alpha]), 'the conversation deleted');
    const gone = await r.key('writer', ['chat', 'history', brief, '--space', alpha]);
    const { items: other } = await threadOf(r, r.need('conversation'));
    checks.push(check('a turn deleted goes from its thread; the conversation deleted is found no more, the other one stands', {
        'the rows alone, no answer': sent.answer === undefined && rows.length > 0, 'a turn there before': held.items.length === 1,
        'none after': emptied.items.length === 0, 'the conversation found no more': asJson(gone.json).code === 'conversation_not_found', 'the other one as it was': other.length > 1 && sameJson(other, stood),
    }, { before: held.items.length, after: emptied.items.length, then: asJson(gone.json).code, other: other.length }));
}
