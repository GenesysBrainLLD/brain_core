// The call completion (packages/masker-wire, completion.ts): a search's answer's prompt, which the core composed of masked text, sent to
// the chat model -- the direct answer's, or a step of its agent's, each held to its strict schema --, and what the model wrote masked before
// the core reads a word of it. In order: the request's binding, its continuation opened for the phase `answer`, and the source's bounds;
// the prompt's places filled, the question's amounts set against the source's by value (amountsFound); the model's call, which holds no
// turn of the masking; then, in the interactive turn, the masking of what it wrote by the derived rules against the request's source
// (pipeline/derived.ts), the question among it, the request's handles kept, a value that is no data of the user's as the model wrote it.
// An answer's rows are held to their forms; a tool's call is walked member by member through the tools' entries (toolMembers.ts), a
// search's with its names' keys (identity/names.ts). Where the request marks names and holds no release yet, a step is offered the answer
// they are shown in (`answer_with_values`), which the release's own calls give (releaseCall.ts), never a completion. Nothing is stored.

import {
    AGENT_STEP_SCHEMA, AGENT_STEP_VALUES_SCHEMA, AGENT_TOOL_MEMBERS, AGENT_TOOL_NAMES, AMOUNTS_WORDS, ANSWER_FROM, ANSWER_WITH_VALUES, CHAT_AGENT_STEP_SCHEMA,
    CHAT_AGENT_STEP_VALUES_SCHEMA, CHAT_DIRECT_ANSWER_SCHEMA, DIRECT_ANSWER_SCHEMA, DOCUMENT_ID, MEMORY_ID, TYPE_ID,
    NAME_KEYS_MOST, WRITTEN_STEP_BYTES, agentStepFaults, clearPercentages, derivedProse, isShownReplacement, type AgentToolName, type AnswerFrom, type AnswerSchemaWire, type CompletionAnswer,
    type CompletionModelCall, type CompletionStep, type DerivedRequest, type ExitFamily, type FactNotKept, type KnownIdentity, type MaskerRefusal, type RememberedFact,
    type MaskingProfile, type RecordBinding, type Replaces, type Vetoes, type WrittenRow,
} from '../../../../packages/masker-wire/src/index.ts';
import { parseTags, type Tier3Type } from '../../../../packages/gbtag/src/index.ts';
import { MINTED_SPACE_ID } from '../../../../packages/seal/src/index.ts';
import { openFamilyDictionary } from '../codec/gbc1.ts';
import { UNREAD, readAmount, sameAmount, type AmountReading } from '../compute/amounts.ts';
import { ANSWERING, openContinuation, questionDigest, type ContinuationBody } from '../custody/gbcap.ts';
import { openWritten, sealWritten } from '../custody/requestSealed.ts';
import type { SelfWrap } from '../custody/types.ts';
import { NAME_TYPES, type DisplayForm, type NameType } from '../entities.ts';
import type { ChatPort, ReleasePort } from '../model/port.ts';
import { toolMemberHolds } from '../envelope/payload.ts';
import { askedText, nameKey, ownText } from '../identity/names.ts';
import { maskDerived, nameCanonical, type DerivedFaults, type DerivedResult, type RequestMasking } from '../pipeline/derived.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { forgetTagKeys, type TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { identify } from '../tags/identity.ts';
import { authenticated, sourceBound, sourceOpened, type DerivedSourceWriteCall, type Joined, type SourceCall } from './derivedMask.ts';
import { factMark, rememberedFacts, type AskedFact, type FactSealingCall, type FactSource, type Remembered } from './facts.ts';
import { maskRefusal, withinModelBounds } from './ingestMask.ts';
import type { QuestionCallDeps } from './questionMask.ts';
import { MaskerRefused, refused } from './refusal.ts';
import { admitted, type ReleaseLedger } from './release.ts';
import { heldWords, restsOnSaid, spokenWords } from './said.ts';
import { fieldsOf, stepMember, walk, type Built, type Names, type Take } from './toolMembers.ts';
import { openRootHeld } from './wraps.ts';

/** What the server's reader made of the wire's request: the wraps' bytes read, the catalog by its types. */
export type CompletionCall = {
    readonly workspace: string;
    readonly space: string;
    readonly roots: readonly SelfWrap[];
    readonly sourceKeys: readonly SelfWrap[];
    readonly knownIdentities: readonly KnownIdentity[];
    readonly vetoes: Vetoes;
    readonly registryGeneration: number;
    /** The project's masking profile the core read beside it: what the masking of what the model wrote runs under and stamps. */
    readonly profile: MaskingProfile;
    readonly request: DerivedRequest;
    readonly source: {
        readonly texts: readonly string[]; readonly writes: readonly DerivedSourceWriteCall[]; readonly macs: ReadonlyArray<readonly string[]>; readonly macOf: readonly number[];
        readonly records?: readonly RecordBinding[];
    };
    readonly model: CompletionModelCall;
    readonly catalog: ReadonlyMap<string, ReadonlySet<string>> | null;
    /** A chat's turn's, where its model is offered the remember tool: what its facts are sealed with (facts.ts). */
    readonly facts?: FactSealingCall;
};

/**
 * The interactive class's masking, and the chat model, whose wait takes no turn of it; the release's destination, where one is configured,
 * and the requests whose marked names were shown.
 */
export type CompletionDeps = QuestionCallDeps & { readonly chat: ChatPort; readonly release: ReleasePort | null; readonly releases: ReleaseLedger };

/** What the call's line counts: the model's requests, the texts masked and what became of their tags, never a value. */
export type CompletionCounts = {
    readonly asks: number; readonly texts: number; readonly keptTags: number; readonly inventedTags: number; readonly handles: number; readonly asWritten: number;
    readonly newTags: number;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPlace = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isFrom = (value: unknown): value is AnswerFrom => (ANSWER_FROM as readonly unknown[]).includes(value);

/**
 * The request's binding, before any key: its continuation opened under K_cont for the phase `answer`; its workspace and its first Space the
 * call's, else capability_scope_mismatch; every source write and source key of one of the Spaces it binds, else material_scope_mismatch;
 * the question the one it bound by its digest, else source_unauthentic. What it adds to the source, its results' namespace, its Spaces.
 */
export function requested(call: CompletionCall, deps: Pick<QuestionCallDeps, 'custody' | 'clock'>): {
    readonly joined: Joined; readonly values: readonly HeldTier3[]; readonly results: string; readonly spaces: readonly string[];
    /** The question's tags whose value or form is past its family's cap, which its material holds not (custody/gbcap.ts, heldToCaps). */
    readonly long: readonly string[];
    /** The names its mark holds and its envelope's iat, sealed with them; its envelope's id, its continuation's end, and the families its names may tie to (questionMask.ts, markFamilies). */
    readonly marks: readonly string[] | undefined; readonly issued: number | undefined; readonly mid: string; readonly until: number; readonly families: readonly ExitFamily[];
    /** The continuation as it opened, which a release's sealing reads again (releaseCall.ts). */
    readonly body: ContinuationBody;
} {
    const opened = openContinuation(call.request.continuation, (kid) => deps.custody.continuationKey(kid), deps.clock(), { op: ANSWERING, ph: 'answer' });
    if (!opened.ok) refused(opened.code);
    const { body, header } = opened;
    if (body.ws !== call.workspace || body.sp[0] !== call.space) refused('capability_scope_mismatch');
    const bound = new Set<string | null>(body.sp);
    if (call.source.writes.some((w) => !bound.has(w.space)) || call.sourceKeys.some((w) => !bound.has(w.space))) refused('material_scope_mismatch');
    if (questionDigest(call.request.question) !== body.qd) refused('source_unauthentic');
    const { namespace, dictionary } = body.material;
    const values = dictionary.tier3.map((v) => ({ tag: `[${v.type}_${namespace}_${v.counter}]`, type: v.type, value: v.value }));
    return {
        joined: { texts: [call.request.question], forms: dictionary.forms }, values, long: body.material.long ?? [], results: body.rn, spaces: body.sp,
        marks: body.cl, issued: body.ei, mid: body.mid, until: header.exp, families: body.cf ?? [], body,
    };
}

/** A Tier 3 value of the user's data the request shows its model: its tag as a text writes it, its type and its value. */
type HeldTier3 = { readonly tag: string; readonly type: Tier3Type; readonly value: string };

/** What a question is compared with the source's amounts by (amountsFound): its own values, and each percentage it writes in clear, which stands for itself. */
export const comparedOf = ({ joined, values }: Pick<ReturnType<typeof requested>, 'joined' | 'values'>): readonly HeldTier3[] =>
    [...values, ...clearPercentages(joined.texts[0]!).map((written): HeldTier3 => ({ tag: written, type: 'AMOUNT', value: written }))];

/** A text as two writings of one value compare: its characters as NFKC folds them, lower case, every run of spaces, marks and signs one space. */
const folded = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ' ').trim();

/**
 * Whether a Tier 3 value the model wrote is the user's, and then its tag: an amount by its value and its unit as the reader reads them
 * (compute/amounts.ts), any other value by its folded text. A sign several currencies share is no currency beside a code, even one of
 * theirs: two amounts; the same sign on both sides is taken for the user's. None, null: as written.
 */
export function heldBy(values: readonly HeldTier3[]): RequestMasking['held'] {
    const amounts = new Map<number, Array<{ readonly unit: string; readonly tag: string }>>();
    const byText = new Map<string, string>();
    for (const v of values) {
        const reading = v.type === 'AMOUNT' ? readAmount(v.value) : null;
        if (reading?.read === true) amounts.set(reading.value, [...(amounts.get(reading.value) ?? []), { unit: reading.unit, tag: v.tag }]);
        else if (!byText.has(`${v.type} ${folded(v.value)}`)) byText.set(`${v.type} ${folded(v.value)}`, v.tag);
    }
    return (type, written) => {
        const reading = type === 'AMOUNT' ? readAmount(written) : null;
        if (reading?.read === true) return amounts.get(reading.value)?.find((a) => a.unit === reading.unit)?.tag ?? null;
        return byText.get(`${type} ${folded(written)}`) ?? null;
    };
}

/** A request's source as its dictionaries hold it, authenticated: its forms, its values, and the tags of its values past their family's cap. */
export type HeldSource = { readonly forms: DisplayForm[]; readonly values: HeldTier3[]; readonly capped: ReadonlyArray<{ readonly tag: string; readonly type: Tier3Type }> };

/** The forms and the Tier 3 values the source's writes hold, each dictionary opened once under its Space's key: a value past its cap none. */
export function sourceHeld(call: SourceCall, deps: Pick<CompletionDeps, 'custody'>): HeldSource {
    const opened = sourceOpened(call, deps, (key, context, bytes, write) => {
        const dictionary = openFamilyDictionary(key, context, bytes);
        const tagOf = (v: { readonly type: Tier3Type; readonly counter: number }) => `[${v.type}_${write.namespace}_${v.counter}]`;
        return [{
            forms: dictionary.forms.flatMap((f) => (f.form === null ? [] : [{ id: f.id, form: f.form }])),
            values: dictionary.tier3.flatMap((v) => (v.value === null ? [] : [{ tag: tagOf(v), type: v.type, value: v.value }])),
            capped: dictionary.tier3.flatMap((v) => (v.value === null ? [{ tag: tagOf(v), type: v.type }] : [])),
        }];
    });
    return { forms: opened.flatMap((o) => o.forms), values: opened.flatMap((o) => o.values), capped: opened.flatMap((o) => o.capped) };
}

/**
 * What the masking reads of a step and how the step is built of it: the texts to mask, whether they are an answer's or a search's words,
 * and the step from their masked forms, the answer's faults and the tags its masking wrote for words the sources hold (`sourced`), the
 * search's names' keys. A step of no text is built at once, its turn never taken.
 */
type Shape = {
    readonly texts: readonly string[]; readonly answer: boolean; readonly keyed?: true;
    readonly build: (masked: readonly string[], faults: DerivedFaults | null, keys: readonly string[], sourced: readonly string[]) => CompletionStep;
    /** A chat's turn's answer's: the facts its model remembered as it wrote them, and the memories asked forgotten, ids of their form. */
    readonly remember?: {
        readonly facts: readonly AskedFact[]; readonly dropped: readonly FactNotKept[]; readonly forget: readonly string[];
        /** Each place's words as its model wrote them, a fact's or, of no form, the item's JSON: what its mark is of. */
        readonly words: readonly string[];
    };
};

const UNUSABLE: Shape = { texts: [], answer: false, build: () => ({ kind: 'unusable', why: 'form' }) };
const TOO_LONG: Shape = { texts: [], answer: false, build: () => ({ kind: 'unusable', why: 'length' }) };
const UNREADABLE: Shape = { texts: [], answer: false, build: () => ({ kind: 'unusable', why: 'text' }) };
/** The masking's refusals of a text for what it holds, which the same text meets again: of the model's text, no step. */
const TEXT_REFUSALS: ReadonlySet<MaskerRefusal> = new Set(['mask_input_refused', 'ner_refused', 'content_too_complex']);
const NO_FAULTS: DerivedFaults = Object.freeze({ handles: Object.freeze([]), tags: Object.freeze([]), forms: 0 });
/** An answer's faults, of its text and of what a direct answer leaves unanswered alike: the model's words held to one rule. */
const faultsOf = (all: ReadonlyArray<DerivedFaults | null>): DerivedFaults => ({
    handles: [...new Set(all.flatMap((f) => f?.handles ?? []))], tags: [...new Set(all.flatMap((f) => f?.tags ?? []))], forms: all.reduce((n, f) => n + (f?.forms ?? 0), 0),
});
/** The tags an answer's masking wrote for words the sources hold, of its text and of what a direct answer leaves alike, each once. */
const sourcedOf = (all: ReadonlyArray<readonly string[] | null>): readonly string[] => [...new Set(all.flatMap((tags) => tags ?? []))];

/** A row an answer rests on held to one of its forms, every id of its grammar and a record's Space one the request binds; any other, none. */
export function writtenRow(row: unknown, spaces: ReadonlySet<string>): WrittenRow | null {
    if (isPlace(row)) return row;
    if (!isRecord(row)) return null;
    const keys = Object.keys(row).sort().join(',');
    if (keys === 'step' && isPlace(row.step)) return { step: row.step };
    if (keys === 'document' && typeof row.document === 'string' && DOCUMENT_ID.test(row.document)) return { document: row.document };
    if (keys === 'type,version' && typeof row.type === 'string' && TYPE_ID.test(row.type) && isPlace(row.version)) return { type: row.type, version: row.version };
    if (keys === 'document,passage' && typeof row.document === 'string' && DOCUMENT_ID.test(row.document) && isPlace(row.passage)) return { document: row.document, passage: row.passage };
    if (keys === 'record,space' && typeof row.space === 'string' && spaces.has(row.space) && typeof row.record === 'string' && MEMORY_ID.test(row.record)) {
        return { space: row.space, record: row.record };
    }
    if (keys === 'document,line,table' && typeof row.document === 'string' && DOCUMENT_ID.test(row.document) && isPlace(row.table) && isPlace(row.line)) {
        return { document: row.document, table: row.table, line: row.line };
    }
    return null;
}

/**
 * An answer's text and rows, masked and held, and where it says it comes from: its text of no words an empty one, which the core refuses;
 * a direct answer's, what it leaves unanswered, each part of words masked as its text.
 */
function answerShape(text: string, rows: readonly unknown[], from: AnswerFrom, spaces: ReadonlySet<string>, unanswered?: readonly string[]): Shape {
    const held = rows.flatMap((row) => { const kept = writtenRow(row, spaces); return kept === null ? [] : [kept]; });
    const written = text.trim() !== '' ? text : null;
    const parts = written === null ? [] : (unanswered ?? []).filter((part) => part.trim() !== '');
    return {
        texts: written === null ? [] : [written, ...parts], answer: true,
        build: (masked, faults, _keys, sourced) => ({
            kind: 'answer', text: written === null ? '' : masked[0]!, rows: held, from, faults: faults ?? NO_FAULTS, ...(unanswered === undefined ? {} : { unanswered: masked.slice(1) }),
            ...(sourced.length === 0 ? {} : { sourced }),
        }),
    };
}

/**
 * The remember tool's members of a chat's answer, as its schema holds them: each fact of words its model wrote, by its place in the list,
 * the runs of its speaker's words it rests on, and the memory it replaces, by an id of the form its turn shows one by (isShownReplacement),
 * or none; each id asked forgotten, of a memory id's form or a document's, the others dropped. Null where a member is not of its form.
 */
function rememberOf(answer: Readonly<Record<string, unknown>>): NonNullable<Shape['remember']> | null {
    const { remember, forget } = answer;
    if (!Array.isArray(remember) || !Array.isArray(forget) || !forget.every((id) => typeof id === 'string')) return null;
    const facts: AskedFact[] = [];
    const dropped: FactNotKept[] = [];
    const words = remember.map((item: unknown) => (isRecord(item) && typeof item.fact === 'string' ? item.fact.trim() : JSON.stringify(item) ?? ''));
    // Each item answered by its place: one of no form, or of no words, not kept, and said so.
    remember.forEach((item: unknown, at) => {
        const place = at + 1;
        if (!isRecord(item) || Object.keys(item).sort().join() !== 'fact,replaces,said' || typeof item.fact !== 'string' || !Array.isArray(item.said)
            || !item.said.every((run) => typeof run === 'string') || !(item.replaces === null || isShownReplacement(item.replaces))) dropped.push({ place, why: 'form' });
        else if (item.fact.trim() === '') dropped.push({ place, why: 'empty' });
        else facts.push({ place, fact: item.fact, said: item.said as string[], replaces: item.replaces as Replaces | null });
    });
    return { facts, dropped, forget: [...new Set(forget.filter((id) => MEMORY_ID.test(id) || DOCUMENT_ID.test(id)))], words };
}

/** A tool's keys as a step writes them, one JSON object in a text; null for any other text. */
function keysOf(call: unknown): Readonly<Record<string, unknown>> | null {
    if (typeof call !== 'string') return null;
    try {
        const keys: unknown = JSON.parse(call);
        return isRecord(keys) ? keys : null;
    } catch {
        return null;
    }
}

/** Texts taken for the masking, each answered by its place once masked. */
function taker(): { readonly texts: string[]; readonly take: Take; masked: readonly string[] } {
    const state = {
        texts: [] as string[], masked: [] as readonly string[],
        take: (text: string) => { const at = state.texts.push(text) - 1; return () => state.masked[at]!; },
    };
    return state;
}

/** A call held back, its members no entry names masked by their names, the others by their paths: no value of any. */
function heldShape(tool: AgentToolName, strays: readonly string[], malformed: readonly string[], uncatalogued: readonly string[]): Shape {
    return { texts: strays, answer: false, build: (masked) => ({ kind: 'held', tool, strays: masked, malformed, uncatalogued }) };
}

/**
 * A tool's call: the agent's computation, one step held to its form; any other's members through its entry, each held to its kind and
 * grammar, the catalog's names to the catalog the core read, its texts masked. A call that holds no form is held back.
 */
function callShape(tool: AgentToolName, call: Readonly<Record<string, unknown>>, spaces: readonly string[], catalog: ReadonlyMap<string, ReadonlySet<string>> | null): Shape {
    const t = taker();
    // The search's words send the keys of the names its masking mints a tag for, which its statement expands (repositories/passageSearch.ts).
    const of = (built: ReadonlyArray<readonly [string, Built]>): Shape => ({
        texts: t.texts, answer: false, ...(tool === 'search' ? { keyed: true } : {}),
        build: (masked, _faults, keys) => { t.masked = masked; return { kind: 'call', tool, call: Object.fromEntries(built.map(([name, value]) => [name, value()])), nameKeys: keys }; },
    });
    if (tool === 'private') {
        const { strays, malformed } = agentStepFaults(call);
        if (strays.length + malformed.length > 0) return heldShape(tool, strays, malformed, []);
        return of(Object.entries(call).map(([key, value]) => [key, stepMember(key, value, t.take)] as const));
    }
    const entry = AGENT_TOOL_MEMBERS[tool];
    const strays = Object.keys(call).filter((name) => !Object.hasOwn(entry, name));
    const malformed = Object.entries(entry).filter(([name, member]) => (call[name] === undefined ? member.required === true : !toolMemberHolds(call[name], member, spaces))).map(([name]) => name);
    if (strays.length + malformed.length > 0) return heldShape(tool, strays, malformed, []);
    const typed = catalog === null ? null : fieldsOf(call, entry, catalog);
    const names: Names = { fields: typed?.fields ?? new Set(), unknown: new Set(typed !== null && typed.fields === null ? [typed.member] : []) };
    const built = Object.entries(call).map(([name, value]) => [name, walk(value, entry[name]!, t.take, names, name, true)] as const);
    if (names.unknown.size > 0) return heldShape(tool, [], [], [...names.unknown]);
    return of(built);
}

/**
 * What the model wrote, held to its purpose's schema: the direct answer's, or a step's -- a tool's call, its keys one JSON object in a text,
 * or the answer --; anything else unusable. An answer that says where it comes from alone is held so; one of the schema's members missing,
 * or one more, is none.
 */
function shapeOf(written: unknown, purpose: Exclude<CompletionModelCall['purpose'], 'release'>, spaces: readonly string[], catalog: CompletionCall['catalog'], values: boolean,
    chat: boolean): Shape {
    if (!isRecord(written)) return UNUSABLE;
    const bound = new Set(spaces);
    const answered = (answer: unknown, members: string): answer is { readonly text: string; readonly rows: readonly unknown[]; readonly from: AnswerFrom } => isRecord(answer)
        && Object.keys(answer).sort().join() === (chat ? `forget,${members.replace('rows,', 'remember,rows,')}` : members) && typeof answer.text === 'string'
        && Array.isArray(answer.rows) && isFrom(answer.from) && (!chat || rememberOf(answer) !== null);
    if (purpose === 'answer') {
        const parts = written.unanswered;
        if (!answered(written, 'from,rows,text,unanswered') || !Array.isArray(parts) || !parts.every((part) => typeof part === 'string')) return UNUSABLE;
        const rows = written.rows.filter(isPlace);
        const remember = chat ? { remember: rememberOf(written)! } : {};
        // A direct answer that is not the rows', or rests on none of them, shows no reply its text, the agent reading on: none of its words is
        // masked or handed back, its facts aside.
        if (written.from !== 'memory' || rows.length === 0) {
            return { texts: [], answer: true, build: () => ({ kind: 'answer', text: '', rows: [], from: written.from, faults: NO_FAULTS, unanswered: [] }), ...remember };
        }
        return { ...answerShape(written.text, rows, written.from, bound, parts), ...remember };
    }
    if (Object.keys(written).sort().join() !== 'answer,call,tool') return UNUSABLE;
    const { tool, call, answer } = written;
    if (tool === 'answer') {
        return answered(answer, 'from,rows,text') && call === null ? { ...answerShape(answer.text, answer.rows, answer.from, bound), ...(chat ? { remember: rememberOf(answer)! } : {}) } : UNUSABLE;
    }
    if (answer !== null) return UNUSABLE;
    if (tool === ANSWER_WITH_VALUES && values) return call === null ? { texts: [], answer: false, build: () => ({ kind: 'values' }) } : UNUSABLE;
    if ((AGENT_TOOL_NAMES as readonly unknown[]).includes(tool)) {
        const keys = keysOf(call);
        return keys === null ? UNUSABLE : callShape(tool as AgentToolName, keys, spaces, catalog);
    }
    const name = typeof tool === 'string' && tool.trim() !== '' ? tool : null;
    return { texts: name === null ? [] : [name], answer: false, build: (masked) => ({ kind: 'unknown_tool', tool: name === null ? '' : masked[0]! }) };
}

/**
 * A search's keys, under the generation it reads, none with no generation: one a name, each name once, of its own construction alone
 * (identity/names.ts), so that how many it sends follows its names alone and none depends on another name; two of one text send it twice.
 */
function oneEach(asked: ReadonlyArray<readonly [string, string | null]>, keys: TagKeys, generation: number): string[] {
    if (generation < 1) return [];
    const sent = new Map<string, string>();
    for (const [id, text] of asked) if (text !== null && !sent.has(id)) sent.set(id, nameKey(keys, generation, text));
    return [...sent.values()];
}

/**
 * The keys' texts of a search's names its masking mints a tag for, as a question's names send them (identity/names.ts). A name kept as the
 * model wrote it sends none: its key beside its words would tell the core which of the user's classes writes them. A form past its cap,
 * held as none, tells nothing.
 */
function searchAsked(result: DerivedResult): Array<readonly [string, string | null]> {
    const written = new Map<string, string[]>();
    for (const f of result.dictionary.forms) if (f.form !== null) written.set(f.id, [...(written.get(f.id) ?? []), f.form]);
    return result.identities.map((i) => [i.id, askedText(i.id, nameCanonical(i.canonical), i.type, written.get(i.id) ?? [])] as const);
}

/**
 * The keys' texts of the question's names a search copies by their tags: of each, what its forms write alone, as the question sent them
 * (pipeline/question.ts), of its identity's canonical, the reading of its forms that names it -- as written, or a soft hyphen read as a space
 * (pipeline/mask.ts) --; or its own where the request's binding holds none of its forms.
 */
function copiedAsked(texts: readonly string[], question: string, forms: readonly DisplayForm[], keys: TagKeys): Array<readonly [string, string | null]> {
    const copied = new Set(texts.flatMap((text) => parseTags(text).map((tag) => text.slice(tag.start, tag.end))));
    return parseTags(question).flatMap((tag) => {
        if (tag.kind !== 'tier12' || !(NAME_TYPES as readonly string[]).includes(tag.type) || !copied.has(question.slice(tag.start, tag.end))) return [];
        const written = forms.filter((f) => f.id === tag.id).map((f) => f.form);
        if (written.length === 0) return [[tag.id, ownText(tag.id)] as const];
        const type = tag.type as NameType;
        const readings = written.flatMap((w) => [w, ...(w.includes('\u00AD') ? [w.replace(/\u00AD/gu, ' ')] : [])]).map((w) => canonicalName(w, type));
        const canonical = readings.find((c) => identify(keys, type, c).id === tag.id) ?? readings[0]!;
        return [[tag.id, askedText(tag.id, canonical, type, written)] as const];
    });
}

/** A digit of any script: where one stands, a number is written. */
const NUMBERED = /\p{N}/u;
const LETTER = /\p{L}/u;

/**
 * What the masker writes at the place of the question's amounts (amountsAt): of each of the question's (comparedOf), the tags of any family the rows show
 * whose values read as one value with it (sameAmount), else "none" where every number the rows write stands in a tag read so, or its partial
 * word; then, once, the tags holding a number not read, or a value the source holds not, and the rows' numbers in clear (AMOUNTS_WORDS).
 */
export function amountsFound(question: readonly HeldTier3[], source: HeldSource, texts: readonly string[]): string {
    const asked = question.filter((v) => v.type === 'AMOUNT');
    const values = new Map(source.values.map((v) => [v.tag, [v.value]] as const));
    const forms = new Map<string, string[]>();
    for (const f of source.forms) forms.set(f.id, [...(forms.get(f.id) ?? []), f.form]);
    const read: Array<readonly [string, AmountReading]> = [];
    const unread: string[] = [];
    const seen = new Set<string>();
    let inClear = false;
    for (const text of texts) {
        let from = 0;
        for (const tag of parseTags(text)) {
            inClear ||= NUMBERED.test(text.slice(from, tag.start));
            from = tag.end;
            const written = text.slice(tag.start, tag.end);
            if (seen.has(written)) continue;
            seen.add(written);
            // An amount's tag is read whatever its value holds; another family's where its value holds a number, which the masking may have
            // widened over a sum, and as a sum where it writes a currency or no letter: a name holding a number ("3M") names before it counts.
            // One whose value the source holds not -- past its cap, a pending name's -- may hold one.
            const held = tag.kind === 'tier3' ? values.get(written) : tag.kind === 'tier12' ? forms.get(tag.id) : undefined;
            const amount = tag.kind === 'tier3' && tag.type === 'AMOUNT';
            const numbered = amount ? held : held?.filter((value) => NUMBERED.test(value));
            if (numbered?.length === 0) continue;
            const reading = numbered?.length === 1 ? readAmount(numbered[0]!) : UNREAD;
            if (reading.read && (amount || reading.unit !== '' || !LETTER.test(numbered![0]!))) read.push([written, reading]);
            else unread.push(written);
        }
        inClear ||= NUMBERED.test(text.slice(from));
    }
    const complete = unread.length === 0 && !inClear;
    return [
        ...asked.map((v) => {
            const reading = readAmount(v.value);
            if (!reading.read) return `\n${v.tag}: ${AMOUNTS_WORDS.unread}`;
            const equal = read.filter(([, row]) => sameAmount(reading, row)).map(([tag]) => tag);
            return `\n${v.tag}: ${equal.length > 0 ? equal.join(', ') : complete ? AMOUNTS_WORDS.none : AMOUNTS_WORDS.partly}`;
        }),
        ...(unread.length === 0 ? [] : [`\n${AMOUNTS_WORDS.unread}: ${unread.join(', ')}`]),
        ...(inClear ? [`\n${AMOUNTS_WORDS.inClear}`] : []),
    ].join('');
}

/** An id as a prompt shows one, of any kind the core draws: a document's, a type's, a Space's, a record's. */
const SHOWN_IN_A_PROMPT = new RegExp(`(?<![0-9a-f])(?:${[DOCUMENT_ID, TYPE_ID, MINTED_SPACE_ID, MEMORY_ID].map(({ source }) => source.slice(1, -1)).join('|')})(?![0-9a-f])`, 'gu');

/** The digits of each id a prompt shows, without its kind's word, which a model may write otherwise: "doc\\_" in Markdown. */
const idsShown = (prompt: string): ReadonlySet<string> => new Set((prompt.match(SHOWN_IN_A_PROMPT) ?? []).map((id) => id.slice(id.lastIndexOf('_') + 1)));

/**
 * The texts masked as the request's source was, in the turn the caller holds, the root opened under the workspace and forgotten after; a
 * search's with its names' keys, and the question's of the names it copies by their tags. The source's dictionaries opened here, or once
 * before the model where its prompt compares the question's amounts (`opened`).
 */
async function masked(call: CompletionCall, request: ReturnType<typeof requested>, shape: Shape, deps: CompletionDeps, signal: AbortSignal, opened?: HeldSource): Promise<{
    readonly result: DerivedResult; readonly nameKeys: readonly string[];
}> {
    const { joined, results } = request;
    const { keys, generation } = openRootHeld(deps.custody, call.workspace, call.roots);
    try {
        const source = opened ?? sourceHeld(call, deps);
        const forms = [...source.forms, ...joined.forms];
        const held = heldBy([...source.values, ...request.values]);
        const knownTypes = new Map<string, NameType>(call.knownIdentities.map((k) => [k.id, k.type]));
        const result = await maskDerived({ texts: [...call.source.texts, ...joined.texts], forms }, shape.texts.map((text) => ({ text })),
            productMaskDeps({ keys, ner: deps.ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile }),
            signal, { results, held, ids: idsShown(call.model.prompt) }).catch((error: unknown) => maskRefusal(error, signal));
        return {
            result, nameKeys: shape.keyed === true ? oneEach([...searchAsked(result), ...copiedAsked(shape.texts, joined.texts[0]!, joined.forms, keys)], keys,
                call.registryGeneration) : [],
        };
    } finally {
        forgetTagKeys(keys);
    }
}

/** The texts a shape reads masked in the interactive class's turn, and the step they build, with the requests the model was sent. */
async function maskedStep(call: CompletionCall, request: ReturnType<typeof requested>, shape: Shape, deps: CompletionDeps, signal: AbortSignal, asks: number, opened?: HeldSource): Promise<{
    readonly step: CompletionStep; readonly counts: CompletionCounts;
}> {
    const none = { asks, texts: 0, keptTags: 0, inventedTags: 0, handles: 0, asWritten: 0, newTags: 0 };
    if (shape.texts.length === 0) return { step: shape.build([], null, [], []), counts: none };
    let result: DerivedResult;
    let nameKeys: readonly string[];
    try {
        const turn = await deps.turns.take(signal);
        try {
            ({ result, nameKeys } = await masked(call, request, shape, deps, signal, opened));
        } finally {
            turn();
        }
    } catch (error) {
        // A refusal met once the model answered, the masking's or its turn's, carries the requests the model was sent, as the core counts them;
        // the masking's of the model's text for what it holds is no step, which the agent is told, and never a refusal blaming the client.
        if (error instanceof MaskerRefused && TEXT_REFUSALS.has(error.code)) return { step: UNREADABLE.build([], null, [], []), counts: none };
        if (error instanceof MaskerRefused && error.asks === null) throw new MaskerRefused(error.code, asks);
        throw error;
    }
    // A search's names past what one search carries: no step, as a text the masking refuses.
    if (nameKeys.length > NAME_KEYS_MOST) return { step: UNREADABLE.build([], null, [], []), counts: none };
    const texts = result.derived.map((d) => ('masked' in d ? d.masked : ''));
    const c = result.counts;
    return {
        step: shape.build(texts, shape.answer ? faultsOf(result.faults) : null, nameKeys, shape.answer ? sourcedOf(result.sourced) : []),
        counts: { ...none, texts: texts.length, keptTags: c.kept, inventedTags: c.invented, handles: c.handles, asWritten: c.asWritten, newTags: c.masked + c.sharedPieces + c.sharedForms },
    };
}

/**
 * What a request's facts are masked from, as its answer is (facts.ts): its sources and question with their forms, the user's values its
 * model's words map back to, and each Tier 3 tag the request holds, its value or none past its cap.
 */
export function factSourceOf(call: Pick<CompletionCall, 'source'>, request: Pick<ReturnType<typeof requested>, 'joined' | 'values' | 'long'>, source: HeldSource,
    turn: { readonly namespace: string; readonly personal: readonly string[] } | null): FactSource {
    const values = new Map<string, { readonly type: Tier3Type; readonly value: string | null; readonly personal: boolean }>();
    // A person's: the turn's as its masking marked it, any other value held so, a fact copying it erased with the persons it names.
    const personal = (tag: string): boolean => {
        const [read] = parseTags(tag);
        return turn === null || read?.kind !== 'tier3' || read.namespace !== turn.namespace || turn.personal.includes(tag);
    };
    // A value past its family's cap, a source's or the question's, held as none: its tag kept, its slot empty.
    for (const v of source.capped) values.set(v.tag, { type: v.type, value: null, personal: personal(v.tag) });
    for (const tag of request.long.flatMap((text) => parseTags(text))) {
        if (tag.kind !== 'tier3') continue;
        const written = `[${tag.type}_${tag.namespace}_${tag.counter}]`;
        values.set(written, { type: tag.type, value: null, personal: personal(written) });
    }
    for (const v of [...source.values, ...request.values]) values.set(v.tag, { type: v.type, value: v.value ?? null, personal: personal(v.tag) });
    return {
        source: { texts: [...call.source.texts, ...request.joined.texts], forms: [...source.forms, ...request.joined.forms] },
        held: heldBy([...source.values, ...request.values]), values,
    };
}

/**
 * The facts its model wrote that rest on words not their speaker's, offered to her: each by its place, its text masked as the answer is,
 * from the request's sources, in the turn the masking takes; a text its masking refuses, or past the model's bounds, offered without it.
 */
async function offeredFacts(call: CompletionCall, request: ReturnType<typeof requested>, offered: readonly AskedFact[], deps: CompletionDeps, signal: AbortSignal,
    opened: HeldSource): Promise<FactNotKept[]> {
    if (offered.length === 0) return [];
    const bare = offered.map((f): FactNotKept => ({ place: f.place, why: 'not_said' }));
    const texts = offered.map((f) => f.fact);
    if (!withinModelBounds(derivedProse(undefined, texts))) return bare;
    let result: DerivedResult;
    try {
        const turn = await deps.turns.take(signal);
        try {
            ({ result } = await masked(call, request, { texts, answer: true, build: UNREADABLE.build }, deps, signal, opened));
        } finally {
            turn();
        }
    } catch (error) {
        if (error instanceof MaskerRefused && TEXT_REFUSALS.has(error.code)) return bare;
        throw error;
    }
    return bare.map((f, at) => { const d = result.derived[at]!; return 'masked' in d ? { ...f, text: d.masked } : f; });
}

/** A completion's source proved (derivedMask.ts, authenticated), the root opened and forgotten after: source_unauthentic before any model, any text not its own. */
function sourceProved(call: CompletionCall, deps: Pick<CompletionDeps, 'custody'>): void {
    const { keys } = openRootHeld(deps.custody, call.workspace, call.roots);
    try {
        authenticated(call.source, keys);
    } finally {
        forgetTagKeys(keys);
    }
}

/** The marked names' tags of a request, tied by the forms of the question's dictionary and of its source's writes, the root opened and forgotten after. */
export function tiedOf(call: CompletionCall, request: ReturnType<typeof requested>, deps: CompletionDeps): ReturnType<typeof admitted> {
    const { keys } = openRootHeld(deps.custody, call.workspace, call.roots);
    try {
        authenticated(call.source, keys);
        const source = sourceHeld(call, deps);
        return admitted(request.marks!, [...source.forms, ...request.joined.forms], [...call.source.texts, ...request.joined.texts], call.model.prompt, request.families,
            call.model.keptMasked);
    } finally {
        forgetTagKeys(keys);
    }
}

export async function completion(call: CompletionCall, deps: CompletionDeps, signal: AbortSignal, budgetMs: number): Promise<{
    readonly answer: CompletionAnswer; readonly counts: CompletionCounts;
}> {
    const request = requested(call, deps);
    const { joined, spaces } = request;
    sourceBound(call.source, joined);
    const { purpose } = call.model;
    // A last answer its marked names are shown in is a release's (releaseCall.ts), never a completion's; a completion shows no name.
    if (purpose === 'release' || call.model.keptMasked !== undefined) refused('operation_mismatch');
    // A step offers the answer the marked names are shown to where the core's prompt offers it, its request marks names its mark may tie
    // to a family of, and may have shown them nowhere yet.
    const values = purpose === 'reason' && call.model.values === true && request.marks !== undefined && request.families.length > 0 && deps.release !== null
        && !deps.releases.held(request.mid, request.issued!, deps.clock());
    // A chat's turn offers the remember tool where the core says so and hands what its facts are sealed with: its schemas the chat's.
    const chat = call.model.remember === true && call.facts !== undefined;
    const schema: AnswerSchemaWire = purpose === 'answer' ? (chat ? CHAT_DIRECT_ANSWER_SCHEMA : DIRECT_ANSWER_SCHEMA)
        : values ? (chat ? CHAT_AGENT_STEP_VALUES_SCHEMA : AGENT_STEP_VALUES_SCHEMA) : chat ? CHAT_AGENT_STEP_SCHEMA : AGENT_STEP_SCHEMA;
    // The source the prompt is made of, proved before the model reads it: each text by its unit's entries, a typed record's by its own digest.
    sourceProved(call, deps);
    // Where the prompt compares the question's amounts, the source's dictionaries opened before the model, once: the masking reads them too.
    const opened = call.model.amountsAt === undefined ? undefined : sourceHeld(call, deps);
    const { prompt, cacheBreaks } = placed(call.model, request.mid, deps, opened === undefined ? '' : amountsFound(comparedOf(request), opened, call.source.texts));
    const asked = await deps.chat.complete({
        purpose: purpose === 'answer' ? 'answer' : 'reason', prompt, cacheBreaks, schema, project: call.model.project, timeoutMs: budgetMs, signal,
    });
    const found = asked.json ? shapeOf(asked.answer, purpose, spaces, call.catalog, values, chat) : UNUSABLE;
    // What the masker's model cannot read whole is no step: never a text cut, nor one passed as written; an answer's facts within its bound.
    const shape = withinModelBounds(derivedProse(undefined, [...found.texts, ...(found.remember?.facts.map((f) => f.fact) ?? [])])) ? found : TOO_LONG;
    const masked = await maskedStep(call, request, shape, deps, signal, asked.asks, opened);
    const { counts } = masked;
    // Each fact held to its speaker's words (said.ts): kept where it rests on them alone, masked as her write, from the request's names and
    // values (facts.ts); else offered to her, its text masked as the answer is. An answer's members, an empty list for none.
    let step = masked.step;
    if (chat && step.kind === 'answer') {
        const asking = found.remember ?? { facts: [], dropped: [], forget: [], words: [] };
        let made: Remembered = { remembered: [], notKept: [] };
        let offered: FactNotKept[] = [];
        if (asking.facts.length > 0) {
            const source = opened ?? sourceHeld(call, deps);
            const words = heldWords({ forms: [...source.forms, ...request.joined.forms], values: [...source.values, ...request.values] });
            const spoken = spokenWords({ current: request.joined.texts[0]!, ...call.facts!.spoken }, words);
            const saidAlone = asking.facts.filter((f) => restsOnSaid(f.fact, f.said, spoken, words));
            made = await rememberedFacts(call, call.facts!, saidAlone, factSourceOf(call, request, source, { namespace: request.body.material.namespace, personal: call.facts!.personal }), deps, signal);
            offered = await offeredFacts(call, request, asking.facts.filter((f) => !saidAlone.includes(f)), deps, signal, source);
        }
        const notKept = [...asking.dropped, ...made.notKept, ...offered].sort((a, b) => a.place - b.place);
        // Each place's mark, so that the core keeps a fact two of the request's completions wrote in the same words once, reading no word.
        const { keys } = openRootHeld(deps.custody, call.workspace, call.roots);
        let sameAs: string[];
        try {
            sameAs = asking.words.map((words) => factMark(keys.idem, request.mid, words));
        } finally {
            forgetTagKeys(keys);
        }
        step = { ...step, remembered: made.remembered, forget: asking.forget, ...(notKept.length === 0 ? {} : { notKept }), sameAs };
    }
    const written = purpose === 'reason' && (step.kind === 'call' || step.kind === 'answer' || step.kind === 'unknown_tool') ? writtenOf(asked.answer) : null;
    if (written === null) return { answer: { step, asks: asked.asks }, counts };
    // One width whatever the step: padded with spaces, which its placing takes off; a step past it a note that says so.
    const fits = Buffer.byteLength(written, 'utf8') <= WRITTEN_STEP_BYTES;
    const text = fits ? written : PAST_ITS_WIDTH;
    const key = deps.custody.currentContinuationKey();
    try {
        return { answer: { step, asks: asked.asks, written: sealWritten(key, request.mid, text.padEnd(text.length + WRITTEN_STEP_BYTES - Buffer.byteLength(text, 'utf8')), deps.random) }, counts };
    } finally {
        key.key.fill(0);
    }
}

/** What a prompt shows of a step past the width a step is sealed at as written. */
const PAST_ITS_WIDTH = '{"note":"this step was longer than a step is shown again"}';

/**
 * An agent's step as its model wrote it, as a prompt's steps show one (services/core/src/answer/agent.ts): a call by its tool and its
 * members, a tool of no name by its name, an answer by its members.
 */
function writtenOf(answer: unknown): string | null {
    if (!isRecord(answer)) return null;
    const { tool, call, answer: said } = answer;
    if (tool === 'answer') return JSON.stringify({ tool, call: null, answer: said });
    const keys = keysOf(call);
    return JSON.stringify(keys === null || !(AGENT_TOOL_NAMES as readonly unknown[]).includes(tool) ? { tool } : { tool, ...keys });
}

/**
 * The prompt the model reads: at each place the core names, the step its model wrote, which the masker sealed for the request, and at the
 * place of the question's amounts, past them, what amountsFound wrote; the cache's breaks and a release's parts kept masked moved by what
 * each adds before them, every step placed kept with them where it keeps any. A step that does not open is the core's defect, refused.
 */
export function placed(model: CompletionModelCall, mid: string, deps: Pick<CompletionDeps, 'custody'>, amounts: string): {
    readonly prompt: string; readonly cacheBreaks: readonly number[]; readonly kept?: NonNullable<CompletionModelCall['keptMasked']>;
} {
    const places = (model.written ?? []).map(({ at, step }) => {
        const text = openWritten(step, (kid) => deps.custody.continuationKey(kid), mid)?.trimEnd() ?? null;
        return { at, text: text ?? refused('material_unauthentic'), step: true };
    });
    if (model.amountsAt !== undefined) places.push({ at: model.amountsAt, text: amounts, step: false });
    if (places.length === 0) return { prompt: model.prompt, cacheBreaks: model.cacheBreaks, ...(model.keptMasked === undefined ? {} : { kept: model.keptMasked }) };
    const moved: Array<readonly [number, number]> = [];
    const steps: Array<{ readonly from: number; readonly to: number }> = [];
    let prompt = '';
    let from = 0;
    let shift = 0;
    for (const { at, text, step } of places) {
        prompt += model.prompt.slice(from, at);
        if (step && text.length > 0) steps.push({ from: prompt.length, to: prompt.length + text.length });
        prompt += text;
        from = at;
        shift += text.length;
        moved.push([at, shift]);
    }
    prompt += model.prompt.slice(from);
    // A place moves by what is written at or before it, a part's end by what is written before it: a part takes what is written inside it.
    const at = (place: number) => place + (moved.findLast(([p]) => p <= place)?.[1] ?? 0);
    const kept = model.keptMasked;
    if (kept === undefined) return { prompt, cacheBreaks: model.cacheBreaks.map(at) };
    // The parts and the steps in order, one part where they meet or overlap.
    const parts: Array<{ from: number; to: number }> = [];
    for (const part of [...kept.map((p) => ({ from: at(p.from), to: at(p.to - 1) + 1 })), ...steps].sort((a, b) => a.from - b.from)) {
        const last = parts.at(-1);
        if (last !== undefined && part.from <= last.to) last.to = Math.max(last.to, part.to);
        else parts.push({ ...part });
    }
    return { prompt, cacheBreaks: model.cacheBreaks.map(at), kept: parts };
}

/** The keys a search copies, for their lesson. */
export { copiedAsked, oneEach };
