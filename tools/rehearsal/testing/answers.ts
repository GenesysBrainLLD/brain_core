// The searches and the turns of the installation in memory: a question's rows, the passages nearest it among those its reader may read;
// its answer, resting on the passage that states it, as a model shown the run's own texts gives it; a conversation's thread, read again
// masked or in clear; a fact a turn asks to keep, kept as a statement of its own, and forgotten once its proposal is confirmed; and the
// private tool's numbers, computed over a tag and given beside the handle its step wrote.

import { oneLine } from '../checks.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import { AMOUNT, ENGLISH, GERMAN, SPANISH } from '../material.ts';
import { documentsRead, isHeld, isOwn, presentedTo, releasedTo, served, writingOf } from './clear.ts';
import { Refused, paged, texts, type Answers, type Asked } from './core.ts';
import { familyOf, masked, tagsOf, unmasked, valuesOf } from './masking.ts';
import { deleted, drafted, writerOf, written } from './memory.ts';
import { closerOf, wordsOf } from './records.ts';
import { minted, sixteen, writtenAt, type Conversation, type Document, type Message, type Passage, type Project, type Row } from './state.ts';

/** What the run asks, each question with the words of its pages that answer it and the writing in them that does. */
const KNOWN: ReadonlyArray<{ readonly question: string; readonly fact: string; readonly answer: string }> = [ENGLISH, GERMAN, SPANISH, { question: AMOUNT.question, fact: AMOUNT.fact, answer: AMOUNT.writing }];

type Found = { readonly document: Document; readonly passage: Passage; readonly score: number };
type Families = Readonly<Record<string, Row>> | null;

/** The passages nearest a question, ten at the most: the one that answers it first, then those that share most words with it. */
function nearest(asked: Asked, question: string): readonly Found[] {
    const { project, caller, input } = asked;
    const fact = KNOWN.find((k) => k.question === question)?.fact ?? null;
    const words = wordsOf(question);
    const spaces = input.spaces === undefined ? [input.spaceId] : texts(input.spaces);
    return documentsRead(project, caller, spaces).flatMap((document) => document.passages.map((passage) => {
        const text = oneLine(unmasked(project, passage.text));
        return { document, passage, score: (fact !== null && text.includes(fact) ? 1 : 0) + words.filter((w) => wordsOf(text).includes(w)).length / 100 };
    })).sort((a, b) => b.score - a.score).slice(0, Math.min(Number(input.limit ?? 10), 10));
}

/** A row as a search gives it: its passage, its writing, what took its place since, and, for a reader in clear, the values of each. */
function rowOf({ project, caller }: Asked, { document, passage, score }: Found, families: Families): Row {
    const { written_at, ...writing } = writingOf(project, caller, document);
    const later = closerOf(project, documentsRead(project, caller, [document.spaceId]), document, project.types.find((t) => t.typeId === document.records[0]?.typeId));
    const displaced = later === undefined ? null : { by: later.documentId, day: later.written.slice(0, 10), writer: later.writer.app ?? 'person', now: later.passages[0]?.text ?? '' };
    const brief = document.brief === null ? null : { summary: document.brief };
    const beside = (text: string, of = document) => valuesOf(project, families ?? {}, isHeld(caller, of.writer, of.spaceId), text);
    return {
        spaceId: document.spaceId, documentId: document.documentId, ordinal: passage.ordinal, page: passage.page, score, text: passage.text, isTable: false, brief, writtenAt: written_at, ...writing, day: document.written.slice(0, 10),
        dayIs: document.writer.source === 'said' ? 'stated' : 'bound', displaced, alsoSaid: [],
        ...(families === null ? {} : { values: beside(passage.text), ...(brief === null ? {} : { briefValues: beside(brief.summary) }), ...(displaced === null || later === undefined ? {} : { nowValues: beside(displaced.now, later) }) }),
    };
}

/** The names a request marks that a model may be shown: each tag of theirs the passages hold, where the project lets its family out to the release. */
const shownOf = ({ project, input }: Asked, rows: readonly Found[], families: Families): readonly string[] => (families === null ? [] : texts(input.clear).flatMap((name) => Object.entries(project.values).filter(([tag, value]) => value === name
    && project.policy.release[familyOf(tag)] === 'on_request' && rows.some((r) => r.passage.text.includes(tag))).map(([tag]) => tag)));

/** An answer, the tags its model was shown the names of, and whether that model came to no whole answer, the agent reading on with none. */
type Given = { readonly answer: Row; readonly shown: readonly string[]; readonly readOn: boolean };

/** The words of a reply whose model came to no answer, why, and what to do next. */
const NO_ANSWER = { text: "No answer: the model's last step held no answer that could be read. Ask again, or read the rows the search found.", reasoned: true, steps: 3, stated: false, restsOn: [], noAnswer: { cause: 'no_usable_step', action: 'retry' } };

/** Whether the question now asked is one its model comes to no answer of. */
const unanswered = ({ state: { manner } }: Asked): boolean => manner.unanswered.includes(1);

/** The answer of a question the memory states, resting on the passage that does, the names shown its model as it wrote them; of any other, that the memory does not say; or none, its model coming to none. */
function answerOf(asked: Asked, question: string, rows: readonly Found[], families: Families): Given {
    const { state: { manner }, project, input } = asked;
    const known = KNOWN.find((k) => k.question === question);
    const stating = known === undefined ? undefined : rows.find((r) => oneLine(unmasked(project, r.passage.text)).includes(known.fact));
    const shown = shownOf(asked, rows, families);
    const none = unanswered(asked);
    manner.unanswered = manner.unanswered.map((place) => place - 1);
    const readOn = shown.length > 0 && (manner.readsOn || none);
    const marks = input.clear === undefined ? {} : { marksUnused: texts(input.clear).length - (readOn ? 0 : new Set(shown.map((tag) => project.values[tag])).size) };
    const given = { want: input.want, complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: readOn, steps: readOn ? 2 : 0, handles: [], ...marks };
    if (none) return { shown, readOn, answer: { ...given, ...NO_ANSWER } };
    if (known === undefined || stating === undefined) return { shown: [], readOn: false, answer: { ...given, text: 'The memory does not say.', stated: false, from: 'unknown', restsOn: [] } };
    const tag = tagsOf(stating.passage.text).find((t) => project.values[t]?.includes(known.answer)) ?? known.answer;
    const name = shown.includes(tag) && !readOn ? project.values[tag] : tag;
    const text = `It is ${name}, as a document of the Space says.`;
    const values = families === null || shown.length === 0 ? {} : { values: valuesOf(project, families, true, text) };
    const part = readOn ? { releasedPart: { from: 'memory', text: `${project.values[tag]} is named in it.`, values: [] } } : {};
    return { shown, readOn, answer: { ...given, text, stated: true, from: 'memory', restsOn: [{ documentId: stating.document.documentId, ordinal: stating.passage.ordinal }], ...values, ...part } };
}

/** How many writes a reader opens for some rows: the passage of each, its brief, and what took its place. */
const openedBy = ({ caller }: Asked, rows: readonly Found[]): number => rows.filter(({ document }) => isHeld(caller, document.writer, document.spaceId)).reduce((sum, { document }) => sum + (document.brief === null ? 1 : 2), 0);

/** A question asked of the memory, a search's or a turn's: its rows, its answer where one is wanted, how they are presented, and the lines it leaves. */
function found(asked: Asked, question: string): Row {
    const { presentation, families } = presentedTo(asked);
    const rows = nearest(asked, question);
    const want = String(asked.input.want ?? 'rows');
    const given = want === 'rows' ? null : answerOf(asked, question, rows, families);
    if (families !== null) {
        const line = served(asked, 'search', want, rows.length, openedBy(asked, rows));
        if (given !== null && given.shown.length > 0) releasedTo(asked, line, given.shown);
        if (given?.readOn === true) served(asked, 'search', want, rows.length, openedBy(asked, rows));
    }
    return { data: rows.map((row) => rowOf(asked, row, families)), partial: false, presentation, ...(given === null ? {} : { answer: given.answer }) };
}

const conversationOf = ({ project, caller, input }: Asked): Conversation => {
    const held = project.conversations.find((c) => c.conversationId === input.conversationId && c.spaceId === input.spaceId && c.writer === (caller.key?.lineageId ?? caller.subject));
    if (held === undefined) throw new Refused('conversation_not_found');
    return held;
};

const KEEPS = /^Remember that (.+)$/s;
const FORGETS = /^Forget that (.+)$/s;
const sentence = (said: string): string => `${said[0]?.toUpperCase()}${said.slice(1)}`;

/** What a turn does with the memory: the fact it asks to keep, written as a statement of its app's; or the facts it asks to forget, proposed. */
function memoryOf(asked: Asked, text: string): Row {
    const { state, project, caller, input } = asked;
    if (input.want === 'rows') return { offered: false, remembered: [] };
    const [kept, dropped] = [KEEPS.exec(text)?.[1], FORGETS.exec(text)?.[1]];
    if (kept !== undefined) {
        const fact = drafted(state, { spaceId: String(input.spaceId), writer: writerOf(caller, input, 'said'), published: true, memoryId: minted(state, 'a', 31) });
        fact.passages.push({ ordinal: 1, page: 1, text: masked(project, sentence(kept), fact.documentId) });
        written(state, project, fact);
        return { offered: true, remembered: [{ memoryId: fact.memoryId, text: fact.passages[0]?.text, published: true, readers: 'members' }] };
    }
    const facts = dropped === undefined ? [] : project.documents.filter((d) => d.change !== 'deleted' && d.writer.source === 'said' && isOwn(caller, d.writer, d.spaceId) && unmasked(project, d.passages[0]?.text ?? '') === sentence(dropped));
    return { offered: true, remembered: [], ...(facts.length === 0 ? {} : { forget: facts.map((d) => ({ id: d.memoryId, text: d.passages[0]?.text, forgetBy: 'you' })) }) };
}

/** A thread's messages, a page of them, the first where no cursor is named; in clear each beside its values, and a released answer beside its own. */
function threadOf(asked: Asked): Row {
    const { state: { manner }, project, input } = asked;
    if (input.cursor === null) throw new Refused('invalid_request');
    const { messages } = conversationOf(asked);
    const { data, nextCursor } = paged(messages.map((m) => ({ ...m, place: String(m.position) })), 'place', { limit: manner.threadPage, ...input });
    const { presentation, families } = input.consent === undefined ? { presentation: undefined, families: null } : presentedTo(asked);
    const page = listOf(data).map(({ place: _place, turn: _turn, shown: _shown, ...message }) => ({ ...message, ...(families === null ? {} : { values: valuesOf(project, families, true, String(message.text)) }) }));
    if (families !== null) served(asked, 'history', 'history', page.length, page.length + new Set(page.flatMap((m) => listOf(asJson((m as Json).answer).restsOn).map((x) => x.documentId))).size);
    return { data: page, nextCursor, ...(presentation === undefined ? {} : { presentation }) };
}

/** The whole number a value or a tag's value writes, and its unit: "£48,250" is 48250 GBP. */
function numberOf(project: Project, value: unknown): { readonly value: number; readonly unit: string } {
    const text = project.values[String(value)] ?? String(value);
    return { value: Number(text.replace(/[^\d]/g, '')), unit: text.startsWith('£') ? 'GBP' : '' };
}

export const ANSWERED: Answers = {
    search: (asked) => found(asked, String(asked.input.question)),
    createConversation({ state, project, caller, input }) {
        const spaceId = String(input.spaceId);
        const conversationId = minted(state, 'conv_', 24);
        const made = { conversationId, spaceId, createdAt: writtenAt(state).slice(0, 23).concat('Z'), private: input.private === true, offRecord: input.offRecord === true };
        project.conversations.push({ conversationId, spaceId, writer: caller.key?.lineageId ?? caller.subject, messages: [], made });
        return made;
    },
    listConversations({ project, caller, input }) {
        const own = project.conversations.filter((c) => c.writer === (caller.key?.lineageId ?? caller.subject));
        return paged(own.map((c): Json => ({ ...c.made, lastPosition: c.messages.at(-1)?.position ?? 0 })).sort((a, b) => (String(a.conversationId) < String(b.conversationId) ? -1 : 1)), 'conversationId', input);
    },
    sendMessage(asked) {
        const { state, project, caller, input } = asked;
        const { messages } = conversationOf(asked);
        const text = String(input.text);
        const message = String(input.message ?? minted(state, '1', 31));
        const memory = input.want !== 'rows' && unanswered(asked) ? { offered: true, remembered: [] } : memoryOf(asked, text);
        const listed = messages.flatMap((m) => listOf(m.memory?.remembered).map((fact) => fact.memoryId));
        const reply = found(asked, text);
        const place = messages.at(-1)?.position ?? 0;
        const speaker = caller.key === null ? 'person' : 'agent';
        messages.push({ turn: message, position: place + 1, role: 'turn', speaker, writtenAt: writtenAt(state), text: masked(project, text, `${String(input.conversationId)} ${place + 1}`) });
        if (reply.answer !== undefined) {
            const { text: answer, values: _values, ...said } = reply.answer as Row;
            messages.push({ turn: message, position: place + 2, role: 'answer', writtenAt: writtenAt(state), text: String(answer), answer: { ...said, text: answer }, memory,
                shown: [...listOf(reply.data).map((row) => String(row.documentId)), ...project.documents.filter((d) => listed.includes(d.memoryId)).map((d) => d.documentId)] });
        }
        return { conversationId: input.conversationId, message, ...reply, memory };
    },
    readMaskedHistory: threadOf,
    readHistory: threadOf,
    deleteMessage(asked) {
        const { messages } = conversationOf(asked);
        const left = messages.filter((m: Message) => m.turn !== asked.input.messageId);
        if (left.length === messages.length) throw new Refused('message_not_found');
        messages.splice(0, messages.length, ...left);
        return null;
    },
    deleteConversation(asked) {
        asked.project.conversations.splice(asked.project.conversations.indexOf(conversationOf(asked)), 1);
        return null;
    },
    forgetFacts(asked) {
        const { state, project, caller, input } = asked;
        conversationOf(asked);
        const held = texts(input.ids).map((id) => ({ id, fact: project.documents.find((d) => d.memoryId === id && d.change !== 'deleted' && isOwn(caller, d.writer, d.spaceId)) }));
        for (const { fact } of held) if (fact !== undefined) deleted(state, project, fact);
        // What lists a fact of those lists it no more.
        for (const { messages } of project.conversations) {
            messages.splice(0, messages.length, ...messages.map((m) => (m.memory === undefined ? m : { ...m, memory: { ...m.memory, remembered: listOf(m.memory.remembered).filter((fact) => !held.some((h) => h.fact?.memoryId === fact.memoryId)) } })));
        }
        return { forgotten: held.filter((h) => h.fact !== undefined).map((h) => h.id), notForgotten: held.filter((h) => h.fact === undefined).map((h) => ({ id: h.id, why: 'not_found' })) };
    },
    /** A plan's sums and its largest: on plain numbers in the open; over a tag, a handle for the agent and its number for the reader, in the amount's unit. */
    toolPrivate(asked) {
        const { project, input } = asked;
        const { presentation, families } = presentedTo(asked);
        const steps = listOf(input.steps).map((step, i) => {
            const given = step.op === 'max' ? listOf(step.rows).map((row) => String(row.value)) : texts(step.values);
            const numbers = given.map((value) => numberOf(project, value));
            const value = step.op === 'max' ? Math.max(...numbers.map((n) => n.value)) : numbers.reduce((total, n) => total + n.value, 0);
            if (!given.some((text) => tagsOf(text).length > 0)) return { row: { step: i + 1, value, public: true }, value: null };
            const result = `[RESULT_${sixteen(JSON.stringify([project.projectId, step]))}_${i + 1}]`;
            const unit = numbers.find((n) => n.unit !== '')?.unit ?? '';
            return { row: { step: i + 1, result, kind: 'number', of: given.length }, value: { tag: result, value: `${value} ${unit}`, result: { kind: 'number', unread: 0, all: given.length, value, unit, branch: null } } };
        });
        const values = steps.flatMap(({ value }) => (value === null ? [] : [value]));
        if (families !== null && values.length > 0) served(asked, 'tools', 'private', 0, values.length, values.length);
        return { data: { steps: steps.map(({ row }) => row), note: 'The numbers are computed where the values are.', ...(families === null ? {} : { values }) }, presentation };
    },
};
