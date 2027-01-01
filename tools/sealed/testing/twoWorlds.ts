// What two worlds that differ only in their values are compared by, as the core could tell them apart: every text, parameter, header, body, column
// and line by its bytes as written, beside its members and its layout where it is JSON; every count and instant of the harness's clock by its value;
// every row of every relation and sequence, each column's stored size too; every statement, a pass's of the worker or the identity runner each reading
// once; every exchange with the masker and at a door's listener, both ways; the masker's lines but the counts each call declares. Each world draws
// the same ids from one seed (seededDraws), and its runners are at rest where a phase opens and closes and where its clock moves (phaseOf, clockMoved).
// Apart, listed by why and held to one length: a tag's id, each world's standing for the same identity as the other's at every place, and a card's
// last four digits, which the product makes public; a member keyed from a value, sealed, or drawn where no seed reaches (APART). The server's own --
// the database's now(), the cluster's transaction, the pool's connections, a door's time the machine times -- is read as one. Set aside: the identity
// step's sealed archives, a row's length saying the class of its size, and how many wakes a pass took, its statements each read once. Its lessons are
// each door's (tools/sealed, tools/edge, tools/clients).

import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';
import { connectDatabase } from '../../../packages/db/src/index.ts';
import { TIER12_TYPES, parseTags } from '../../../packages/gbtag/src/grammar.ts';
import { summaryOf } from '../../../packages/gbtag/src/testing/summary.ts';
import { VOCABULARY_ENTRY_LENGTH } from '../../../packages/gbtag/src/vocabulary.ts';
import { EDGE_CORE_PATHS } from '../../../packages/masker-wire/src/edge.ts';
import { BUDGET_HEADER, MASKER_PATHS } from '../../../packages/masker-wire/src/index.ts';
import { FAMILY_CAPS } from '../../../packages/seal/src/formats.ts';
import { embeddingDouble, vectorOf } from '../../../services/core/src/embedding/testing/transport.ts';
import { HARNESS_START_MS, type Harness } from '../../../services/core/src/http/testing/harness.ts';
import { BRIEF_CALLER } from '../../../services/core/src/ingest/document/brief.ts';
import { MASKED_TEXT_RULES } from '../../../services/core/src/ingest/document/derived.ts';
import { RECORDS_CALLER } from '../../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { EMBEDDING_DIMENSIONS } from '../../../services/core/src/schema/columns.ts';
import type { IngestWorkerOptions, JobEnded } from '../../../services/core/src/worker/ingestWorker.ts';
import { judgeDouble } from '../../../services/masker/src/judge/testing/judgeDouble.ts';
import { seededDraws, worldsRandom } from './draws.ts';
import type { Exchange, Relay } from './relays.ts';
import type { WorldWorker, WorldWorkerOptions } from './worker.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../../packages/model-client/src/testing/transport.ts';
import { directWritten } from '../../../packages/masker-wire/src/testing/steps.ts';

/**
 * The two worlds' values, invented: her name within a person's cap and past it; an organization's and an amount's at their caps in one world
 * and a byte past them in the other; a partner's, of one word whose keys meet no other name's, and a deposit's within their caps, longer in
 * the first. Each name's words of three characters or more.
 */
export const WORLDS = Object.freeze([
    {
        person: 'Ines Marguerite Varga', organization: 'The Ardent Mills and Granaries Cooperative Society of the Northern Kelmarsh Estuary and its Associated Riverside Wharves Limited',
        amount: `USD 1${',345'.repeat(14)}.89`, partner: 'Brackenthwaite', deposit: 'USD 1,234,567.89',
    },
    {
        person: 'Ines-Marguerite Alexandrina Ostrowska-Dunmore von Kelmarsh-Hallerstein Varga',
        organization: 'The Ardent Mills and Granaries Co-operative Society of the Northern Kelmarsh Estuary and its Associated Riverside Wharves Limited',
        amount: `USD 12${',345'.repeat(14)}.89`, partner: 'Bracken', deposit: 'USD 5',
    },
] as const);
export type World = { readonly [K in keyof (typeof WORLDS)[number]]: string };

/** Where each world's values stand against their families' caps, in bytes: what the lessons hold the worlds to before comparing them. */
const CAPS = { person: 'PERSON', organization: 'ORGANIZATION', amount: 'AMOUNT', partner: 'ORGANIZATION', deposit: 'AMOUNT' } as const;
export const standing = (w: World): Record<keyof typeof CAPS, number> => Object.fromEntries(Object.entries(CAPS).map(([value, family]) => [value,
    Buffer.byteLength(w[value as keyof typeof CAPS]) - (FAMILY_CAPS[family] as number)])) as Record<keyof typeof CAPS, number>;

/** Her initial and surname, a writing of her own in both worlds: the second page, which the step's judge links to her by the surname. */
export const INITIAL = 'I. Varga';
/** Her page, of what she did: two writings of it by two doors in one world each their own text, which no search ranks alike. */
export const pageOf = (w: World, did = 'signed'): string =>
    `${w.person} of ${w.organization} ${did} the lease of the Kelmarsh depot for ${w.amount}, and ${w.partner} paid ${w.deposit} as its deposit.`;
export const SECOND_PAGE = `TEST ${INITIAL} paid the deposit.`;
export const questionOf = (w: World): string => `Who signed the lease of the Kelmarsh depot with ${w.person}, and for how much did they sign it?`;
/** The names the NER's double reads on a world's pages. */
export const namesOf = (w: World) => [
    { surface: w.person, category: 'person' as const }, { surface: w.organization, category: 'organization' as const },
    { surface: w.partner, category: 'organization' as const }, { surface: INITIAL, category: 'person' as const },
];

/** The step's judge of both worlds: two names of one surname scored together, any other pair apart. */
export function surnameJudge() {
    const surname = (text: string, n: 1 | 2) => new RegExp(`^Name ${n}: .*?(\\S+)$`, 'mu').exec(text)?.[1]?.toLowerCase();
    return judgeDouble({ score: (text) => (surname(text, 1) === surname(text, 2) ? 0.9 : 0.1) });
}

/**
 * The stages' model of both worlds: a brief whose title names the first tag its prompt shows of the document and whose summary names each,
 * and a section's records whose statement names each again, read from the brief; so that a derived write holds every value of its source,
 * and its second pass every value of the first. The schema step's as the core's suites have it.
 */
export function worldsStages(): Pick<IngestWorkerOptions, 'models'> {
    const tagsOf = (prompt: string) => {
        const read = prompt.replace(MASKED_TEXT_RULES, '');
        return [...new Set(parseTags(read).map((tag) => read.slice(tag.start, tag.end)))];
    };
    const transport = providerDouble((sent) => {
        const tags = tagsOf(sent.prompt);
        if (sent.caller.startsWith(BRIEF_CALLER)) {
            return { text: JSON.stringify({ title: `${tags[0]} lease`, kind: 'notes', summary: `${tags.join(' and ')} signed the lease.`, parties: [], defined_terms: [], sections: [], period: null, attribution: [] }) };
        }
        if (sent.caller.startsWith(RECORDS_CALLER)) {
            return { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: `${tags.join(' and ')} signed the lease.`, passage: Number(/<passage ordinal="(\d+)"/u.exec(sent.prompt)?.[1] ?? 1) }], passages: [] }) };
        }
        return stageAnswer(sent.caller);
    });
    return { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } };
}

/** The chat model's answer of both worlds: the direct answer's call answered, any other refused. */
export const answerScript = (attempt: Attempt): Outcome | undefined => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('The lease of the depot was signed.', [1])) } : undefined);

/**
 * A masked text with each tag's id or namespace and a card's digits taken out, its type and counter kept: the masked text both worlds
 * write alike, what the product makes public of a value apart.
 */
function tagsWithoutIds(text: string): string {
    let out = '';
    let at = 0;
    for (const tag of parseTags(text)) {
        out += `${text.slice(at, tag.start)}[${tag.kind === 'tier12' ? tag.type : tag.kind === 'tier3' ? `${tag.type}_${tag.counter}` : tag.kind === 'card' ? 'CARD'
            : text.slice(tag.start + 1, tag.end - 1)}]`;
        at = tag.end;
    }
    return out + text.slice(at);
}

/**
 * The vectors' double of both worlds, the worker's and the search's: a text's vector the sum of one each of its words draws, its tags' ids
 * taken out, which the worlds' values key apart -- one masked text one vector in either world, and texts of more words in common closer, so
 * that a search ranks its rows by them and no two alike.
 */
function wordsVector(text: string, width: number): number[] {
    const sum = new Array<number>(width).fill(0);
    for (const word of tagsWithoutIds(text).toLowerCase().split(/[^\p{L}\p{N}_[\]]+/u).filter((w) => w !== '')) vectorOf(word, width).forEach((x, i) => { sum[i] = (sum[i] as number) + x; });
    const norm = Math.sqrt(sum.reduce((n, x) => n + x * x, 0)) || 1;
    return sum.map((x) => x / norm);
}
export const worldsEmbeddings = () => embeddingDouble((attempt) => ({ vectors: attempt.texts.map((text) => wordsVector(text, attempt.dimensions)) }));
export const worldsVector = (masked: string): Promise<number[]> => Promise.resolve(wordsVector(masked, EMBEDDING_DIMENSIONS));

export { seededDraws, worldsRandom };

/** A world's life on draws seeded by `seed` (seededDraws), the machine's own once it ends. */
export async function seeded<T>(seed: string, life: () => Promise<T>): Promise<T> {
    const restore = seededDraws(seed);
    try {
        return await life();
    } finally {
        restore();
    }
}

/**
 * The server's own, which no value moves: the database's now(), the instants from this process's start on, the harness's clock writing
 * those before it, read by their offset from its start; a door's time left and budgets where its composition times them on the machine's
 * clock (services/core/src/http/application.ts); an erasure's transaction as the cluster numbers it (services/core/src/repositories/storeErasure.ts).
 */
const THE_DATABASE_NOW = 'the database\'s now()';
const TIME_LEFT = 'a request\'s time left on the machine\'s clock';
const A_TRANSACTION = 'a transaction of the cluster';

/** The columns that store a transaction of the cluster, which two worlds draw apart: the upkeep's horizons, its asks' and its run's (services/core/src/schema/upkeep.ts). */
const TRANSACTIONS_STORED: ReadonlySet<string> = new Set(['upkeep_asks.horizon', 'upkeep_asks.run_horizon']);

/** How a door's lesson reads time: whether the composition before the core's routes there times them on the machine's clock. */
export type Reading = { readonly machineTimed: boolean };

const instantRead = (ms: number): unknown => (ms < performance.timeOrigin ? { afterTheHarnessStart: ms - HARNESS_START_MS } : THE_DATABASE_NOW);
const INSTANT_WRITTEN = /^([0-9]{4}-[0-9]{2}-[0-9]{2})[ T]([0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?)(Z|[+-][0-9]{2}(?::?[0-9]{2})?)$/u;
const instantOf = (text: string): number | null => {
    const m = INSTANT_WRITTEN.exec(text);
    return m === null ? null : Date.parse(`${m[1]}T${m[2]}${m[3] === 'Z' ? 'Z' : `${(m[3] as string).slice(0, 3)}:${(m[3] as string).slice(3).replace(':', '') || '00'}`}`);
};
const HORIZON_WRITTEN = /"horizon":\s*"[0-9]+"/gu;
const STRING_WRITTEN = /"(?:[^"\\]|\\.)*"/gu;

/** Lists read in their order: every one but those a lesson names. */
const IN_ORDER: ReadonlySet<string> = new Set();

/**
 * A text with each tag of an identity by its place among the text's identities, and a card's digits taken out: its ids, keyed from their
 * canonicals, and the card's last four digits are what the product makes public of a value, compared apart (`ids`, `cards`).
 */
function tagsApart(text: string): unknown {
    const ids: string[] = [];
    const cards: string[] = [];
    const place = (id: string): number => (ids.includes(id) ? ids.indexOf(id) : ids.push(id) - 1) + 1;
    let out = '';
    let at = 0;
    for (const tag of parseTags(text)) {
        const written = text.slice(tag.start, tag.end);
        let read = written;
        if (tag.kind === 'tier12') {
            read = `[${tag.type}_#${place(tag.id)}]`;
        } else if (tag.kind === 'card') {
            cards.push(tag.last4);
            read = '[CARD_*####]';
        }
        out += text.slice(at, tag.start) + read;
        at = tag.end;
    }
    // The lexicon's writing of a tag of an identity, its type in lowercase and its id run together (services/core/src/search/lexical.ts).
    out = (out + text.slice(at)).replace(LEXICON_TAG, (_, type: string, id: string) => `${type}#${place(id)}`);
    return ids.length + cards.length === 0 ? text : { text: out, ...(ids.length === 0 ? {} : { ids }), ...(cards.length === 0 ? {} : { cards }) };
}
const LEXICON_TAG = new RegExp(`\\b(${TIER12_TYPES.map((type) => type.toLowerCase()).join('|')})([0-9a-f]{16})\\b`, 'gu');

/**
 * A JSON value's layout as JSON.stringify writes it: its keys in their order, each string by its length, the lists named in an order of
 * their own, an erasure's transaction as one.
 */
function layoutOf(value: unknown, lists: ReadonlySet<string>): string {
    if (typeof value === 'string') return `"${Buffer.byteLength(value, 'utf8')}"`;
    if (Array.isArray(value)) return `[${value.map((item) => layoutOf(item, lists)).join(',')}]`;
    if (!isRecord(value)) return JSON.stringify(value) ?? 'undefined';
    return `{${Object.entries(value).map(([key, member]) => `${JSON.stringify(key)}:${key === 'horizon' && typeof member === 'string' ? `"${A_TRANSACTION}"`
        : lists.has(key) && Array.isArray(member) ? `[${member.map((item) => layoutOf(item, lists)).sort().join(',')}]` : layoutOf(member, lists)}`).join(',')}}`;
}

/**
 * A text by its bytes as written, each tag of an identity by its place and a card's digits apart; where it is JSON, its members so read
 * and its layout -- every string in it by its length, an erasure's transaction's digits taken out --, the lists named read as multisets; a
 * count's digits by their value; an instant by its clock.
 */
export function textRead(text: string, lists: ReadonlySet<string> = IN_ORDER): unknown {
    if (/^-?(?:0|[1-9][0-9]*)$/u.test(text)) return text;
    const instant = instantOf(text);
    if (instant !== null) return instantRead(instant);
    if (/^[[{]/u.test(text)) {
        try {
            const members: unknown = JSON.parse(text);
            const layout = text === JSON.stringify(members) ? layoutOf(members, lists)
                : `not as JSON.stringify writes it: ${text.replace(HORIZON_WRITTEN, `"horizon": "${A_TRANSACTION}"`).replace(STRING_WRITTEN, (written) => `"${Buffer.byteLength(written, 'utf8')}"`)}`;
            return { layout, json: readOf(members, lists) };
        } catch {
            // A text that begins as JSON does and is none: its bytes.
        }
    }
    return tagsApart(text);
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The members whose bytes part the worlds by what the product makes public or draws apart from the values, each held to one length and
 * listed apart by why: sealed, a ciphertext or a signature, whose class the contract promises; keyed, a digest or an id keyed from a value,
 * public as a tag's id is; drawn, a key pair, a nonce, a port or an instant the machine draws, or an id the database draws.
 */
export const APART: Readonly<Record<'sealed' | 'keyed' | 'drawn', ReadonlySet<string>>> = {
    sealed: new Set(['*.envelope', '*.continuation', '*.reply', '*.proof', 'headers.gb-envelope-proof', 'headers.gb-request-proof', 'headers.gb-admission-ticket', '*.ticket', '*.dictionary',
        '*.blob', '*.ciphertext', 'rendered.head',
        'rendered.piece', 'body.head', 'body.piece', 'body.released', 'body.sealed', 'body.written', 'written.step', 'writings.pieces', 'identities.value', 'door.request.body', 'memory_ids.request_digest',
        'pairs.state']),
    keyed: new Set(['*.pieceKeys', '*.erasureKeys', 'identities.erasureKey', 'knownIdentities.id', 'identities.id', 'body.identities', 'operation.identities',
        'mentionLookup.id', 'mentionLookup.key', 'mentionLookupV1.id', 'mentionLookupV1.key', 'anchors.id', 'anchors.key', 'values.id', 'vocabulary_units.ids',
        'vocabulary_counts.value', 'entity_identity.entity_id', 'entity_identity.commitment', '*.word_keys', 'entity_values.entity_id', 'identities.commitment',
        'identities.words', 'knownIdentities.words', 'identity_keys.key',
        'identity_judgments.key', 'identity_proposals.key', 'keys.key', 'judgments.key', 'proposals.key', 'links.root', 'identity_roots.root_id',
        'seen_together.entity_id', 'question.summary', 'body.fingerprint', 'documents.source_fingerprint', 'memories.source_fingerprint',
        'ingest_jobs.request_fingerprint', 'conversation_messages.request_fingerprint', 'body.judgments', 'body.proposals', 'body.keys', 'sealed.fingerprint', 'mention_lookup.key', 'names.key', 'names.entity',
        'identity_names.key', 'identity_names.entity_id', 'nameKeys.key', 'nameKeys.id', '*.nameKeys', 'data.identity', 'data.root', 'data.members', 'pairs.firsts',
        'pairs.inputs', 'remembered.fingerprint', 'kept.id', 'step.sameAs']),
    drawn: new Set(['headers.host', 'headers.date', 'headers.etag', 'clientKey.x', 'clientKey.y', 'client_key_jwk.x', 'client_key_jwk.y', 'replyKey.x', 'replyKey.y',
        'authentication_sessions.client_key_thumbprint', 'authentication_sessions.minted_key_thumbprint', 'authentication_sessions.session_id',
        'projects.incarnation_id', 'ingest_jobs.project_incarnation_id', 'project.incarnation', 'audit_logs.id', 'outcome.released', 'rendering.released',
        'audit_logs.target_doc_path', 'release_audits.id', 'release_audits.project_incarnation_id', 'release_audits.released_to', 'staged.slice', 'body.slice', 'authentication_sessions.refresh_family_id', 'authentication_sessions.parent_session_id',
        'oauth_refresh_families.refresh_family_id', '*.certificates', 'api_keys.client_key_thumbprint', 'api_keys.request_fingerprint', 'record_types.type_id',
        'memories.type_id', 'document_changes.type_ids', 'document_changes.type_ids_ever', 'body.body', 'body.clientKey', 'upkeep_asks.made_id']),
};
const apartOf = (name: string): string | null => (Object.entries(APART).find(([, names]) => names.has(name))?.[0] ?? null);
/** A header's place among an exchange's, as exchangesRead writes them alone or in a phase's relays: APART's `headers.<name>`, no body's member. */
const HEADER_AT = /^\$(?:\.(?:masker|door|core))?\[\d+\]\.(?:request|answer)\.headers\[\d+\]\.([^.]+)$/u;

/**
 * A place's member as APART names it: its two last names, a relation's partition by its parent's name, a wrapper and a list's places left
 * out -- `ingest_jobs.document_id`, `knownIdentities.id`; a member of any parent by its name alone, `*.envelope`.
 */
function memberAt(path: string): { readonly whole: string; readonly qualified: string; readonly any: string } | null {
    const names = path.split('.').slice(1).map((name) => name.replace(/\[\d+\]/gu, '').replace(/_[0-9a-f]{32}$/u, '')).filter((name) => name !== '' && !WRAPPERS.has(name));
    const last = names.at(-1);
    return last === undefined ? null : { whole: names.slice(-3).join('.'), qualified: `${names.at(-2) ?? '$'}.${last}`, any: `*.${last}` };
}
const apartAt = (path: string): string | null => {
    const header = HEADER_AT.exec(path)?.[1];
    if (header !== undefined) return apartOf(`headers.${header}`);
    const member = memberAt(path);
    const names = member === null ? [] : [member.whole, member.qualified, member.any];
    return names.filter((name) => !name.startsWith('headers.')).map(apartOf).find((why) => why !== null) ?? null;
};

/** The columns whose values the database draws (gen_random_uuid): a statement's parameter compared with one of them is its draw. */
const DRAWN_BY_THE_DATABASE = ['lease_id'];

/** A run of an id's, a digest's or a ciphertext's characters, long enough to be one: what a multiset's order reads by its length. */
const TOKEN = /[A-Za-z0-9+/=_-]{16,}/gu;
/** A generation's name key as a statement hands it the database (services/masker/src/identity/names.ts). */
const NAME_KEY = /^nk1_[0-9a-f]{64}$/u;
/** Projections as a multiset: in the order their JSON gives, each member listed apart and each run of a token's characters by its length. */
const orderOf = (item: unknown): string => JSON.stringify(item, (key, value: unknown) => (key === 'ids' || key === 'cards' ? undefined
    : typeof value === 'string' ? value.replace(TOKEN, (run) => `<${run.length}>`) : value));
const inOrder = <T>(items: readonly T[]): T[] => items.map((item) => [orderOf(item), item] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, item]) => item);

/** What the core reads of a value: a text by its bytes, as textRead reads it; bytes by their hex; a number and a flag as they are; a list's members in its order but the named. */
export function readOf(value: unknown, lists: ReadonlySet<string> = IN_ORDER): unknown {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return textRead(value, lists);
    if (value instanceof Uint8Array) return { hex: Buffer.from(value).toString('hex') };
    if (value instanceof Date) return instantRead(value.getTime());
    if (typeof value === 'bigint') return String(value);
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((member) => readOf(member, lists));
    return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, key === 'horizon' && typeof member === 'string' ? A_TRANSACTION
        : lists.has(key) && Array.isArray(member) ? inOrder(member.map((m) => readOf(m, lists))) : readOf(member, lists)]));
}

/** A place where two worlds' reads part: its path, each world's read there, and the member it is of, its list's places left out. */
type Parting = { readonly path: string; readonly member: string | null; readonly a: unknown; readonly b: unknown };

/** The keys of a read's own making, under which a member stays the one it is: a column's read, bytes' hex, a text's, a JSON text's members and layout. */
const WRAPPERS: ReadonlySet<string> = new Set(['read', 'hex', 'text', 'json', 'layout']);

function partsOf(a: unknown, b: unknown, path: string, member: string | null, out: Parting[]): void {
    if (Array.isArray(a) && Array.isArray(b)) {
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
            if (i < a.length && i < b.length) partsOf(a[i], b[i], `${path}[${i}]`, member, out);
            else out.push({ path: `${path}[${i}]`, member: null, a: i < a.length ? a[i] : undefined, b: i < b.length ? b[i] : undefined });
        }
        return;
    }
    if (isRecord(a) && isRecord(b)) {
        for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
            if (Object.hasOwn(a, key) && Object.hasOwn(b, key)) partsOf(a[key], b[key], `${path}.${key}`, WRAPPERS.has(key) ? member : key, out);
            else out.push({ path: `${path}.${key}`, member: null, a: a[key], b: b[key] });
        }
        return;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path, member, a, b });
}

const written = (p: Parting): string => (p.member === null && (p.a === undefined || p.b === undefined)
    ? `${p.path}: the ${p.a !== undefined ? 'first' : 'second'} world's alone` : `${p.path}: ${JSON.stringify(p.a)} against ${JSON.stringify(p.b)}`);

/** Where two worlds' reads part, by path: every key either holds and every place either list has, so that what one world alone holds is named. */
export function partings(a: unknown, b: unknown, path = '$'): string[] {
    const out: Parting[] = [];
    partsOf(a, b, path, null, out);
    return out.map(written);
}

/** A text as two worlds write it, its tokens' runs by their lengths: one shape, whatever the runs hold. */
const shapeOf = (value: unknown): string => JSON.stringify(value).replace(TOKEN, (run) => `<${run.length}>`);
const runsOf = (text: string): string[] => [...text.matchAll(TOKEN)].map(([run]) => run);

/** A tag's id as a text's read lists it (tagsApart), and a statement's parameter as statementsRead writes it, by their paths. */
const AN_ID = /\.ids\[\d+\]$/u;
const A_PARAMETER = /^\$\.statements\[\d+\]\.parameters\[\d+\]\[1\]/u;

/** A type's id as a text writes it: the database draws it at the type's first insert (record_types' type_id), where no seed reaches. */
const TYPE_ID = /\btyp_[0-9a-f]{24}\b/gu;
/**
 * The types' ids two texts write, each world's beside the other's, where the texts are alike but for them -- the same text between them, byte for
 * byte -- and each is one its own world drew (a member APART holds it, `held`): none where they part otherwise, or write an id no world drew.
 */
function typesPaired(a: string, b: string, held: readonly Set<string>[]): ReadonlyArray<readonly [string, string]> | null {
    const [idsA, idsB] = [a.match(TYPE_ID) ?? [], b.match(TYPE_ID) ?? []];
    if (idsA.length === 0 || JSON.stringify(a.split(TYPE_ID)) !== JSON.stringify(b.split(TYPE_ID))) return null;
    return idsA.every((id, i) => held[0]!.has(id) && held[1]!.has(idsB[i]!)) ? idsA.map((id, i) => [id, idsB[i]!] as const) : null;
}

/**
 * Two worlds' reads compared: where they part, and apart, by why, each place the product makes public or draws apart -- a tag's id, a card's digits; a member APART names, of one length in
 * both; a parameter of such tokens alone, each among those its own world's members hold; the ids of types each world drew, alone in a text (typesPaired). A place apart whose shape parts parts,
 * and so does one, alike or not, pairing a run otherwise than elsewhere (pairedOtherwise), a type's id among them.
 */
export function compared(a: unknown, b: unknown): { readonly partings: readonly string[]; readonly apart: ReadonlyMap<string, number> } {
    const out: Parting[] = [];
    partsOf(a, b, '$', null, out);
    const held = [tokensOf(a), tokensOf(b)];
    const otherwise = pairedOtherwise(a, b, held);
    const apart = new Map<string, number>();
    const parted: string[] = [];
    const statementAt = (read: unknown, path: string): { readonly text: string; readonly n: string; readonly parameters: ReadonlyArray<readonly [string, unknown]> } | null => {
        const m = /^\$\.statements\[(\d+)\]\.parameters\[(\d+)\]/u.exec(path);
        const statement = m === null || !isRecord(read) || !Array.isArray(read.statements) ? undefined : read.statements[Number(m[1])] as { statement: string; parameters: Array<[string, unknown]> } | undefined;
        return statement === undefined ? null : { text: statement.statement, n: statement.parameters[Number(m![2])]?.[0] ?? '', parameters: statement.parameters };
    };
    for (const p of out) {
        const at = apartAt(p.path);
        const statement = statementAt(a, p.path);
        const items = (text: unknown): string[] | null => (typeof text === 'string' && /^\{[^{}]*\}$/u.test(text) ? text.slice(1, -1).split(',') : null);
        const why = otherwise.has(p.path) ? null : AN_ID.test(p.path) ? 'a tag\'s id' : /\.cards\[\d+\]$/u.test(p.path) ? 'a card\'s last four digits'
            : at !== null && typeof p.a === 'string' && typeof p.b === 'string' && p.a.length === p.b.length ? `${at} ${memberAt(p.path)!.qualified}`
                : A_PARAMETER.test(p.path) && typeof p.a === 'string' && typeof p.b === 'string' && shapeOf(p.a) === shapeOf(p.b)
                    && tokensApart(p.a, p.b, held) ? 'a parameter of tokens apart'
                    : statement !== null && typeof p.a === 'string' && typeof p.b === 'string' && shapeOf(p.a) === shapeOf(p.b)
                        && new RegExp(`"?(?:${DRAWN_BY_THE_DATABASE.join('|')})"? = \\$${statement.n}\\b`, 'u').test(statement.text) ? 'drawn by the database'
                        : statement !== null && items(p.a) !== null && JSON.stringify(items(p.a)!.sort()) === JSON.stringify(items(p.b)?.sort())
                            && statement.parameters.some(([n, read]) => n !== statement.n && items(read)?.length === items(p.a)!.length && items(read)!.every((item) => held[0]!.has(item))) ? 'an order of ids keyed apart'
                                : typeof p.a === 'string' && typeof p.b === 'string' && typesPaired(p.a, p.b, held) !== null ? 'a type\'s id' : null;
        if (why === null) parted.push(otherwise.has(p.path) ? `${written(p)}, ${otherwise.get(p.path)}` : written(p));
        else apart.set(why, (apart.get(why) ?? 0) + 1);
    }
    const differing = new Set(out.map((p) => p.path));
    for (const [path, where] of otherwise) if (!differing.has(path)) parted.push(`${path}: the same in both worlds, ${where}`);
    return { partings: parted, apart };
}

/** Two worlds' phases held alike: nothing parts, and what is apart is listed by why, the worlds' tags' ids among it. */
export function heldAlike(t: TestContext, a: unknown, b: unknown): void {
    const { partings: parted, apart } = compared(a, b);
    t.diagnostic(`apart: ${JSON.stringify([...apart])}`);
    assert.deepEqual(parted, []);
    assert.ok((apart.get('a tag\'s id') ?? 0) > 0, 'the control: the tags\' ids apart, each world\'s values keying its own');
}

/** Whether two parameters of one shape part only where each world's run is one its own members apart hold: the same runs, the same bytes. */
const tokensApart = (a: string, b: string, held: readonly Set<string>[]): boolean => {
    const [runsA, runsB] = [runsOf(a), runsOf(b)];
    return runsA.length === runsB.length && runsA.every((run, i) => run === runsB[i] || held[0]!.has(run) && held[1]!.has(runsB[i]!));
};

/** Each world's runs paired with the other's, by the world they are of, each beside the place that paired it. */
type Pairs = ReadonlyArray<Map<string, { readonly run: string; readonly path: string }>>;
/**
 * A run two worlds write at one place, each world's beside the other's, the list it stands in, each world's tag's type before it, and whether
 * the list's order is a text's own, never a set.
 */
type Listed = { readonly path: string; readonly runs: readonly string[]; readonly list: string; readonly types: readonly string[]; readonly ordered?: boolean };
const tagOf = (run: Listed, w: number): string => `${run.types[w]}${run.runs[w]}`;

/**
 * The places that pair a run otherwise than elsewhere, each with where: each world's id stands for one identity, the other's for the same one
 * at every place. A list both worlds write sorted is a set, whose order its ids give: the other lists teach the pairing by position, a run
 * paired otherwise parting; then each sorted list is read under it (setParted), and one whose tags paired nowhere are one each side pairs them.
 */
function pairedOtherwise(a: unknown, b: unknown, held: readonly Set<string>[]): ReadonlyMap<string, string> {
    const places: Array<readonly [string, string, string]> = [];
    stringsAt(a, b, '$', places);
    const at = new Map(places.map(([path, x, y]) => [path, [x, y]]));
    // A text's types' ids stand in the order its words write them, never a set.
    const listed: Listed[] = places.flatMap(([path, x, y]) => [...runsPaired(path, x, y, held).map((runs) => ({ path, runs, ...listOf(path, runs, at) })),
        ...(AN_ID.test(path) || A_PARAMETER.test(path) ? [] : typesPaired(x, y, held) ?? []).map((runs) => ({ path, runs, list: path, types: ['', ''], ordered: true }))]);
    const lists = new Map<string, Listed[]>();
    for (const run of listed) lists.set(run.list, [...(lists.get(run.list) ?? []), run]);
    // Sorted as Array.prototype.sort writes it, by UTF-16 code units: two runs or more, each world's tags ascending.
    const ascending = (runs: readonly Listed[], w: number) => runs.every((run, i) => i === 0 || tagOf(runs[i - 1]!, w) <= tagOf(run, w));
    // A statement's lists handed side by side are one relation's rows: beside a generation's names' keys, as many and sorted by their bytes
    // in both worlds, a set as the keys' order gives it, which no value orders. Beside any other list, its own order.
    const items = (text: string | undefined): string[] | null => (text !== undefined && /^\{[^{}]*\}$/u.test(text) ? text.slice(1, -1).split(',') : null);
    const sortedIn = (texts: readonly string[], size: number): boolean => [0, 1].every((w) => {
        const its = items(texts[w]);
        return its !== null && its.length === size && its.every((item, i) => NAME_KEY.test(item) && (i === 0 || its[i - 1]! < item));
    });
    const besideSorted = (list: string): boolean => {
        const statement = /^(\$\.statements\[\d+\]\.parameters)\[\d+\]\[1\]$/u.exec(list)?.[1];
        const size = items(at.get(list)?.[0])?.length;
        return statement !== undefined && size !== undefined && size > 1
            && [...at].some(([path, texts]) => path !== list && path.startsWith(`${statement}[`) && path.endsWith('][1]') && sortedIn(texts, size));
    };
    const sorted = new Map([...lists].filter(([list, runs]) => runs.length > 1 && !runs.some((run) => run.ordered === true)
        && ((ascending(runs, 0) && ascending(runs, 1)) || besideSorted(list))));
    const pairs: Pairs = [new Map(), new Map()];
    const out = new Map<string, string>();
    for (const { path, runs, list } of listed) {
        if (sorted.has(list)) continue;
        const side = runs.findIndex((run, w) => pairs[w]!.has(run) && pairs[w]!.get(run)!.run !== runs[1 - w]);
        const was = side < 0 ? undefined : pairs[side]!.get(runs[side]!)!;
        if (was === undefined) runs.forEach((run, w) => pairs[w]!.set(run, { run: runs[1 - w]!, path }));
        else if (!out.has(path)) out.set(path, `where ${JSON.stringify(runs[side])} stands against ${JSON.stringify(was.run)} at ${was.path}`);
    }
    for (let taught = true; taught;) {
        taught = false;
        for (const runs of sorted.values()) {
            const [left, right] = underPairing(runs, pairs).left.map((side, w) => [...new Set(side.map((run) => run.runs[w]!))]);
            if (left!.length !== 1 || right!.length !== 1 || pairs[1]!.has(right![0]!)) continue;
            pairs[0]!.set(left![0]!, { run: right![0]!, path: runs[0]!.path });
            pairs[1]!.set(right![0]!, { run: left![0]!, path: runs[0]!.path });
            taught = true;
        }
    }
    for (const runs of sorted.values()) {
        const why = setParted(runs, pairs);
        if (why !== null) for (const { path } of runs) if (!out.has(path)) out.set(path, why);
    }
    return out;
}

/** The runs two worlds write at one place, each world's beside the other's: a text's id whole; a parameter's runs either world holds apart. */
function runsPaired(path: string, x: string, y: string, held: readonly Set<string>[]): ReadonlyArray<readonly [string, string]> {
    if (AN_ID.test(path)) return [[x, y]];
    if (!A_PARAMETER.test(path) || apartAt(path) !== null) return [];
    const [runsA, runsB] = [runsOf(x), runsOf(y)];
    return runsA.length !== runsB.length ? [] : runsA.map((run, i) => [run, runsB[i]!] as const).filter(([r, s]) => held[0]!.has(r) || held[1]!.has(s));
}

/**
 * The list a run stands in, and its tag's type before it as each world writes it: a parameter's runs by the parameter, of no type; a tag's
 * id by its text's ids, or, a text's one id, by the list of texts it stands in -- a list of tags --, the type its text writes before it.
 */
function listOf(path: string, runs: readonly string[], at: ReadonlyMap<string, readonly string[]>): Pick<Listed, 'list' | 'types'> {
    const id = /^(.*)\.ids\[(\d+)\]$/u.exec(path);
    if (id === null) return { list: path, types: ['', ''] };
    const [read, n] = [id[1]!, Number(id[2])];
    const types = runs.map((_, w) => typeAt(at.get(`${read}.text`)?.[w] ?? '', n + 1));
    const text = at.has(`${read}.text`);
    const alone = n === 0 && text && !at.has(`${read}.ids[1]`) && /\[\d+\]$/u.test(read);
    // A text's own ids, two or more, stand in the order its words write them: who paid whom, never a set. A statement's parameter of tags is
    // the list the product writes, sorted or not.
    return { list: alone ? read.replace(/\[\d+\]$/u, '') : `${read}.ids`, types, ...(text && !alone && !A_PARAMETER.test(read) ? { ordered: true } : {}) };
}

/** The type a text writes before its tag of an identity at a place among its ids (tagsApart), as the tag or the lexicon writes it, or none. */
function typeAt(text: string, place: number): string {
    const m = new RegExp(`\\[(${TIER12_TYPES.join('|')})_#${place}\\]|\\b(${TIER12_TYPES.join('|').toLowerCase()})#${place}\\b`, 'u').exec(text);
    return m === null ? '' : m[1] === undefined ? m[2]! : `${m[1]}_`;
}

/**
 * A sorted list under the pairing: each world's tags as written; the first's each as the second writes it, where its run is paired; and
 * each world's runs paired nowhere -- the first's that no pair holds, the second's whose tag no tag of the first's stands for.
 */
function underPairing(runs: readonly Listed[], pairs: Pairs): { tags: string[][]; paired: Array<string | null>; left: Listed[][] } {
    const tags = [0, 1].map((w) => runs.map((run) => tagOf(run, w)));
    const paired = runs.map((run) => (pairs[0]!.has(run.runs[0]!) ? `${run.types[0]}${pairs[0]!.get(run.runs[0]!)!.run}` : null));
    return { tags, paired, left: [runs.filter((_, i) => paired[i] === null), runs.filter((_, i) => !paired.includes(tags[1]![i]!))] };
}

/**
 * Where a sorted list parts under the pairing: a tag of the first world's whose pair the second's list holds otherwise often; a run of the
 * second's paired nowhere in this list that stands against another; or its tags paired nowhere repeated otherwise, one identity twice against two.
 */
function setParted(runs: readonly Listed[], pairs: Pairs): string | null {
    const { tags, paired, left } = underPairing(runs, pairs);
    const often = (list: ReadonlyArray<string | null>, tag: string) => list.filter((t) => t === tag).length;
    const written = `a sorted list, ${JSON.stringify(tags[0])} against ${JSON.stringify(tags[1])}`;
    const against = (run: string, w: number, pair = pairs[w]!.get(run)!) =>
        `${written}, where ${JSON.stringify(run)} stands against ${JSON.stringify(pair.run)} at ${pair.path}`;
    const other = runs.find((_, i) => paired[i] !== null && often(paired, paired[i]!) !== often(tags[1]!, paired[i]!));
    if (other !== undefined) return against(other.runs[0]!, 0);
    const stray = left[1]!.find((run) => pairs[1]!.has(run.runs[1]!));
    if (stray !== undefined) return against(stray.runs[1]!, 1);
    const repeats = (w: number) => JSON.stringify(left[w]!.map((run) => `${run.types[w]} ${often(left[w]!.map((r) => tagOf(r, w)), tagOf(run, w))}`).sort());
    return repeats(0) === repeats(1) ? null : `${written}, its tags paired nowhere repeated otherwise`;
}

/** Each place where both worlds' reads hold a text, by its path, in the order partsOf walks them. */
function stringsAt(a: unknown, b: unknown, path: string, out: Array<readonly [string, string, string]>): void {
    if (typeof a === 'string' && typeof b === 'string') {
        out.push([path, a, b]);
    } else if (Array.isArray(a) && Array.isArray(b)) {
        for (let i = 0; i < Math.min(a.length, b.length); i++) stringsAt(a[i], b[i], `${path}[${i}]`, out);
    } else if (isRecord(a) && isRecord(b)) {
        for (const key of Object.keys(a).sort()) if (Object.hasOwn(b, key)) stringsAt(a[key], b[key], `${path}.${key}`, out);
    }
}

/** Every token's run a member APART holds in a read, as written, a tag's id among them. */
function tokensOf(read: unknown, out = new Set<string>(), path = '$'): Set<string> {
    if (typeof read === 'string') {
        // A run in base64url as an exchange writes it, and in hex as a statement hands the database the same bytes.
        if (apartAt(path) !== null || AN_ID.test(path)) for (const [run] of read.matchAll(TOKEN)) out.add(run).add(Buffer.from(run, 'base64url').toString('hex'));
    } else if (Array.isArray(read)) {
        read.forEach((item, i) => tokensOf(item, out, `${path}[${i}]`));
    } else if (isRecord(read)) {
        for (const [key, value] of Object.entries(read)) tokensOf(value, out, `${path}.${key}`);
    }
    return out;
}

/**
 * The lists the worlds order by ids they draw apart, read as multisets, by the calls they cross: an identity's id, keyed from its canonical,
 * orders a masking's known identities and an identity call's identities, types and links; an archive row's key, an HMAC, the rows; a
 * document's id, drawn at its first receipt (services/core/src/repositories/maskedIngest.ts), a step's documents and passages.
 */
const KNOWN_ORDERS: ReadonlySet<string> = new Set(['knownIdentities']);
const IDENTITY_ORDERS: ReadonlySet<string> = new Set(['identities', 'types', 'links', 'keys', 'judgments', 'proposals', 'documents', 'passages']);
const IDENTITY_PATHS = [MASKER_PATHS.identityStep, MASKER_PATHS.identityStage, MASKER_PATHS.identityClasses, MASKER_PATHS.identityArchives, MASKER_PATHS.identityUnlinked] as readonly string[];
const ordersOf = (target: string): ReadonlySet<string> => (IDENTITY_PATHS.includes(target) ? IDENTITY_ORDERS : KNOWN_ORDERS);

/** The identity step's sealed archives at rest, by relation and column. */
const ARCHIVE_COLUMNS: Readonly<Record<string, readonly string[]>> = {
    identity_keys: ['sealed'], identity_judgments: ['sealed'], identity_proposals: ['sealed'], identity_generations: ['state'],
};
const AN_ARCHIVE = 'an archive';

/** A row of an archive on the channel, its seal aside; a generation's state, a list of them. */
const ARCHIVE_ROWS = ['keys', 'judgments', 'proposals'];
function archivesAside(body: unknown): unknown {
    if (!isRecord(body)) return body;
    return Object.fromEntries(Object.entries(body).map(([key, member]) => {
        if (ARCHIVE_ROWS.includes(key) && Array.isArray(member)) return [key, member.map((row: unknown) => (isRecord(row) && typeof row.sealed === 'string' ? { ...row, sealed: AN_ARCHIVE } : row))];
        if (key === 'state' && typeof member === 'string') return [key, AN_ARCHIVE];
        if (key === 'states' && Array.isArray(member)) return [key, member.map(() => AN_ARCHIVE)];
        if (key === 'publication' && isRecord(member)) return [key, archivesAside(member)];
        return [key, member];
    }));
}

/** A column's value as the core reads it and the size it is stored in. */
export const columnRead = (value: unknown, stored: unknown): { readonly read: unknown; readonly stored: unknown } => ({ read: readOf(value), stored });

/**
 * A relation's rows in an order their own lengths give, rows of one shape then by their values but the members APART names, which part the
 * worlds: never by where the server stores them, which its writers' timing moves.
 */
export function storedOrder(relation: string, rows: ReadonlyArray<Readonly<Record<string, unknown>>>): Array<Readonly<Record<string, unknown>>> {
    const alike = (row: Readonly<Record<string, unknown>>) => JSON.stringify(Object.entries(row).map(([column, value]) => (apartOf(`${relation}.${column}`) ?? apartOf(`*.${column}`)) === null ? value : null));
    return rows.map((row) => [orderOf(row), alike(row), row] as const).sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0)).map(([, , row]) => row);
}

/**
 * Every row of every relation of the core's schema, a partitioned one's beside its partitions', each column by its value's lengths and its
 * stored size (pg_column_size: a value past the server's threshold may be stored compressed, a size its bytes give, which these pages are
 * short of); the rows of a relation in an order their own lengths give; and every sequence's last value and whether it was drawn.
 */
export async function storedRead(sql: postgres.Sql): Promise<Record<string, unknown[]>> {
    const columns = await sql<Array<{ relation: string; column: string }>>`SELECT c.relname AS relation, a.attname::text AS column FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE n.nspname = 'core' AND c.relkind IN ('r', 'p') ORDER BY c.relname, a.attnum`;
    const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
    const out: Record<string, unknown[]> = {};
    for (const relation of [...new Set(columns.map((c) => c.relation))]) {
        const kept = columns.filter((c) => c.relation === relation && !(ARCHIVE_COLUMNS[relation] ?? []).includes(c.column)).map((c) => c.column);
        const read = await sql.unsafe(`SELECT ${kept.flatMap((column, i) => [`${quoted(column)} AS v${i}`, `pg_catalog.pg_column_size(${quoted(column)}) AS s${i}`]).join(', ')} FROM core.${quoted(relation)}`);
        out[relation] = storedOrder(relation, read.map((row) => Object.fromEntries(kept.map((column, i) => [column, TRANSACTIONS_STORED.has(`${relation}.${column}`)
            ? { read: A_TRANSACTION, stored: row[`s${i}`] } : columnRead(row[`v${i}`], row[`s${i}`])]))));
    }
    const sequences = await sql<Array<{ name: string }>>`SELECT c.relname AS name FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'core' AND c.relkind = 'S' ORDER BY c.relname`;
    for (const { name } of sequences) out[`sequence ${name}`] = (await sql.unsafe(`SELECT last_value, is_called FROM core.${quoted(name)}`)).map((row) => readOf(row));
    return out;
}

/**
 * The statements of a pass of the worker's or of the identity runner's: its claim and its read of the next instant due. How many a phase holds is
 * how the server's notices fell on the passes; what each says is the core's.
 */
const PASSES = /^(?:with "turn" as \(WITH RECURSIVE after_it\(project_id, n\)|\(select "available_at", false as "lease" from "core"\."ingest_jobs"|UPDATE core\.identity_steps s\s+SET lease_id = pg_catalog\.gen_random_uuid\(\)|SELECT pg_catalog\.min\(GREATEST\(s\.available_at)/u;

/** The statement that reads an erasure's transaction against the cluster's snapshots (services/core/src/repositories/spaceLexicons.ts, snapshotsBefore): its parameter that transaction. */
const AGAINST_THE_SNAPSHOTS = /pg_catalog\.pg_current_snapshot\(\)/u;

/** A parameter a statement reads as its request's time left, '' where it has none. */
const timeLeftOf = (statement: string): ReadonlySet<string> => new Set([...statement.matchAll(/NULLIF\(\$(\d+)::pg_catalog\.text, ''\)/gu)].map((m) => m[1] as string));

/** The parameters a statement writes the step's archives by: the rows' seals in hex (services/core/src/repositories/identitySteps.ts, keepRows), a generation's state (identityGenerations.ts). */
const archivesOf = (statement: string): ReadonlySet<string> => new Set([
    ...[...statement.matchAll(/pg_catalog\.unnest\(\$(\d+)::pg_catalog\.text\[\]\)\) AS r\(key, hex\)/gu)].map((m) => m[1] as string),
    // A chat turn's write's sealed dictionary and values (services/core/src/repositories/maskedIngest.ts, writeTurn), as stored where they land.
    ...[...statement.matchAll(/pg_catalog\.unnest\(\$(\d+)::pg_catalog\.text\[\]\)(?: WITH ORDINALITY AS p\(blob, ord\)|\) AS v\(id, blob\))/gu)].map((m) => m[1] as string),
    ...(/INSERT INTO core\.identity_generations/u.test(statement) ? [...statement.matchAll(/\$(\d+)::pg_catalog\.bytea/gu)].map((m) => m[1] as string) : []),
]);

/**
 * Each statement the server logged, its parameters as its detail writes them (`$n = '...'`, or NULL), each as textRead reads it, a pass's each
 * reading once; in an order of their own, as the pools' connections interleave.
 */
export function statementsRead(logged: ReadonlyArray<{ readonly statement: string; readonly detail: string }>, reading: Reading): unknown[] {
    const statements = logged.filter((s) => !/pg_catalog\.pg_type/u.test(s.statement)).map((s) => {
        const [timeLeft, archives] = [timeLeftOf(s.statement), archivesOf(s.statement)];
        const read = (n: string, text: string): unknown => (archives.has(n) ? AN_ARCHIVE : timeLeft.has(n) && reading.machineTimed ? TIME_LEFT
            : AGAINST_THE_SNAPSHOTS.test(s.statement) ? A_TRANSACTION : textRead(text));
        return {
            statement: s.statement,
            parameters: [...s.detail.matchAll(/\$(\d+) = (NULL|'((?:[^']|'')*)')/gu)].map(([, n, written, text]) => [n, written === 'NULL' ? null
                : read(n as string, (text as string).replaceAll('\'\'', '\''))]),
        };
    });
    const passes = new Map(statements.filter((s) => PASSES.test(s.statement)).map((s) => [JSON.stringify(s), s]));
    return inOrder([...statements.filter((s) => !PASSES.test(s.statement)), ...passes.values()]);
}

/** The core's lines -- the routes' and the worker's --, each but its pool's connections at that instant, the machine's; in an order of their own. */
export const coreLinesRead = (lines: ReadonlyArray<Readonly<Record<string, unknown>>>): unknown[] =>
    inOrder(lines.map((line) => readOf(Object.fromEntries(Object.entries(line).filter(([key]) => key !== 'pool')))));

/** The counts the masker's line declares, by its call, its own log, which the core does not read: a write's surfaces. */
export const DECLARED_COUNTS: Readonly<Record<string, readonly string[]>> = {
    ingest_mask: ['forms'], derived_mask: ['forms', 'sourceForms'], erasure_reseal: ['forms', 'tier3'], identity_step: ['nodes'],
};

/** The masker's lines, each but the counts its call declares, its budget its caller's time left; in an order of their own, as calls interleave. */
export const maskerLinesRead = (lines: readonly string[], reading: Reading): unknown[] => inOrder(lines.map((text) => {
    const line = JSON.parse(text) as Readonly<Record<string, unknown>>;
    const declared = DECLARED_COUNTS[String(line.call)] ?? [];
    return readOf(Object.fromEntries(Object.entries(line).filter(([key]) => !declared.includes(key)).map(([key, value]) => [key, key === 'budgetMs' && reading.machineTimed ? TIME_LEFT : value])));
}));

/** A target as written: its ids the seeded draws' (seededDraws). */
const targetRead = (target: string): string => target;

/** Each header by its name and its value as textRead reads it, in their order; a call's budget its caller's time left; the length of a body something is set aside of, its bytes as measured. */
const AS_MEASURED = 'the body\'s bytes as measured';
const headersRead = (headers: ReadonlyArray<readonly [string, string]>, reading: Reading, aside: boolean): unknown[] => headers.map(([name, value]) => ({ [name.toLowerCase()]:
    name.toLowerCase() === BUDGET_HEADER && reading.machineTimed ? TIME_LEFT : name.toLowerCase() === 'content-length' && aside ? AS_MEASURED : textRead(value) }));

/**
 * A body by its bytes as written and its members; one with something set aside measured on its JSON as JSON.stringify writes it, as the core
 * and the masker write theirs, which a body written otherwise fails here rather than be measured otherwise.
 */
function bodyRead(body: Buffer, aside: ((parsed: unknown) => unknown) | null, lists: ReadonlySet<string>): unknown {
    const text = body.toString('utf8');
    if (aside === null || text === '') return textRead(text, lists);
    const parsed: unknown = JSON.parse(text);
    if (JSON.stringify(parsed) !== text) throw new Error(`a body not as JSON.stringify writes it, its set-aside unmeasurable: ${text.slice(0, 80)}`);
    return textRead(JSON.stringify(aside(parsed)), lists);
}

/** What a call's bodies set aside, by its target: an identity call's archives both ways. */
const asideOf = (target: string): readonly [((b: unknown) => unknown) | null, ((b: unknown) => unknown) | null] =>
    (IDENTITY_PATHS.includes(target) ? [archivesAside, archivesAside] : [null, null]);

/**
 * Where a reader's view's summary crosses a relay (services/core/src/search/readerView.ts), a body's `vocabulary`: the masker's question,
 * turn and tool are handed it, the edge's search admission answers it.
 */
const SUMMARY_TARGETS: ReadonlySet<string> = new Set([MASKER_PATHS.questionMask, MASKER_PATHS.turnMask, MASKER_PATHS.toolMask, EDGE_CORE_PATHS.searchAdmission]);

/** The units the view's counts gave each entry and id of the summary an exchange carried, read beside it; or why they were not read. */
export type ViewCounts = ReadonlyMap<string, number>;
export type CountsOf = (exchange: Exchange) => ViewCounts | string | undefined;

/** The summary a body carries, where it carries one, of the wire's shape (packages/masker-wire): a tool's call that masks nothing is handed none. */
type Summary = { readonly entries: readonly string[]; readonly keys: readonly string[]; readonly ids: readonly string[]; readonly types: string };
const summaryIn = (body: Buffer): Summary | null => {
    try {
        const vocabulary = (JSON.parse(body.toString('utf8')) as { vocabulary?: unknown }).vocabulary;
        return isRecord(vocabulary) ? vocabulary as Summary : null;
    } catch {
        return null;
    }
};

/**
 * A summary read by the rule that orders it (vocabularySummary.ts), proven on the view's counts read beside it: its ids in ranks, each the
 * run of ids one count of units shows, its units, place and width kept, how many of its ids are of each letter, and its ids each world's own -- one
 * identity's at every place --, so that ids that tie are the set their bytes order. Counts that do not give the summary as written throw: the lesson's fault, no parting.
 */
function summaryRead(read: unknown, summary: Summary, counts: ViewCounts | string | undefined, target: string): unknown {
    if (counts === undefined || typeof counts === 'string') throw new Error(`a summary at ${target} without its view's counts: ${counts ?? 'none read beside it'}`);
    const kept = (entry: boolean) => new Map([...counts].filter(([value]) => (value.length === VOCABULARY_ENTRY_LENGTH) === entry));
    const { types: _, ...given } = summaryOf(kept(true), kept(false));
    if (JSON.stringify(given) !== JSON.stringify({ entries: summary.entries, keys: summary.keys, ids: summary.ids }) || summary.types.length !== summary.ids.length) {
        throw new Error(`a summary at ${target} its view's counts do not give: ${JSON.stringify({ ids: summary.ids, given: given.ids })}`);
    }
    const ranks: Array<{ readonly units: number; readonly ids: string[]; letters: string }> = [];
    summary.ids.forEach((id, at) => {
        const units = counts.get(id)!;
        if (ranks.at(-1)?.units !== units) ranks.push({ units, ids: [], letters: '' });
        ranks.at(-1)!.ids.push(id);
        ranks.at(-1)!.letters = [...ranks.at(-1)!.letters, summary.types[at]!].sort().join('');
    });
    const { json } = read as { readonly json: { readonly vocabulary: { readonly entries: unknown; readonly keys: unknown } } };
    return { ...(read as object), json: { ...json, vocabulary: { entries: json.vocabulary.entries, keys: json.vocabulary.keys, ranks } } };
}

/**
 * The exchanges a relay kept, each as written both ways -- its target, every header, its status, its bodies, a summary by its rule on the
 * view's counts read beside it (summaryRead) --; in an order of their own, as calls interleave.
 */
export function exchangesRead(exchanges: readonly Exchange[], reading: Reading, countsOf?: CountsOf): unknown[] {
    return inOrder(exchanges.map((e) => {
        const [request, answer] = asideOf(e.target);
        const lists = ordersOf(e.target);
        const body = (bytes: Buffer, aside: ((b: unknown) => unknown) | null) => {
            const read = bodyRead(bytes, aside, lists);
            const summary = SUMMARY_TARGETS.has(e.target) ? summaryIn(bytes) : null;
            return summary === null ? read : summaryRead(read, summary, countsOf?.(e), e.target);
        };
        return {
            method: e.method, target: targetRead(e.target), status: e.status,
            request: { headers: headersRead(e.requestHeaders, reading, request !== null), body: body(e.requestBody, request) },
            answer: { headers: headersRead(e.responseHeaders, reading, answer !== null), body: body(e.responseBody, answer) },
        };
    }));
}

/** The four lists of the view's parts and the project, by their parameters, as the core's summary statement hands them the database (vocabularySummary.ts). */
const UNNESTED = String.raw`pg_catalog\.unnest\(\$(\d+)::pg_catalog\.text\[\]\)`;
const VIEW_PARTS = new RegExp(String.raw`ROWS FROM \(${[1, 2, 3, 4].map(() => UNNESTED).join(', ')}\)\s+AS asked \(kind, space_id, owner_kind, owner_id\) on \("core"\."vocabulary_parts"\."project_id" = \$(\d+)`, 'u');
const viewPartsIn = (logged: ReadonlyArray<{ readonly statement: string; readonly detail: string }>): readonly string[] | null => {
    for (const { statement, detail } of [...logged].reverse()) {
        const numbers = VIEW_PARTS.exec(statement)?.slice(1);
        if (numbers === undefined) continue;
        const given = new Map([...detail.matchAll(/\$(\d+) = '((?:[^']|'')*)'/gu)].map(([, n, text]) => [n!, text!.replaceAll('\'\'', '\'')]));
        return numbers.map((n) => given.get(n) ?? '');
    }
    return null;
};

/** Each entry's and id's units in the view's parts, summed as the core's summary statement sums them, on the harness's own connection. */
async function countsIn(sql: postgres.Sql, [kinds, spaces, ownerKinds, ownerIds, project]: readonly string[]): Promise<ViewCounts> {
    const rows = await sql<Array<{ value: string; units: string }>>`SELECT c.value, pg_catalog.sum(c.units)::pg_catalog.text AS units FROM core.vocabulary_counts c
        JOIN ROWS FROM (pg_catalog.unnest(${kinds!}::pg_catalog.text[]), pg_catalog.unnest(${spaces!}::pg_catalog.text[]), pg_catalog.unnest(${ownerKinds!}::pg_catalog.text[]),
            pg_catalog.unnest(${ownerIds!}::pg_catalog.text[])) AS asked (kind, space_id, owner_kind, owner_id)
        ON c.project_id = ${project!} AND c.kind = asked.kind AND c.space_id = asked.space_id AND c.owner_kind = asked.owner_kind AND c.owner_id = asked.owner_id
        GROUP BY c.value`;
    return new Map(rows.map((row) => [row.value, Number(row.units)]));
}

/** By world, the view's counts read beside each exchange that carried a summary. */
const countedBy = new WeakMap<Harness, WeakMap<Exchange, ViewCounts | string>>();

/**
 * The view's counts beside each summary a world's relays carry from now on, read as its answer comes, before the core or the edge has it,
 * on the parts of the last summary statement in the log: nothing of the view moves meanwhile where the lesson waits for its worker and
 * runner. A summary the core kept for its view (readerView.ts), read before the phase cleared the log, has none: the lesson's to move.
 */
function countsBeside(world: ReadWorld): CountsOf {
    let counted = countedBy.get(world.h);
    if (counted === undefined) {
        const own = new WeakMap<Exchange, ViewCounts | string>();
        const relays = relaysOf(world);
        for (const relay of [relays.masker, relays.core]) {
            if (relay === null) continue;
            const outer = relay.answered;
            relay.answered = async (exchange) => {
                await outer?.(exchange);
                if (!SUMMARY_TARGETS.has(exchange.target)) return;
                const parts = viewPartsIn(world.h.log.logged());
                own.set(exchange, parts === null ? 'no summary statement in the log since the phase began' : await countsIn(world.h.scratch.sql, parts).catch((error: unknown) => String(error)));
            };
        }
        countedBy.set(world.h, own);
        counted = own;
    }
    const kept = counted;
    return (exchange) => kept.get(exchange);
}

/** The jobs the worker's claims took, each by its end: an idle claim took none and ends none. */
export const claimsRead = (endings: readonly JobEnded[]): unknown[] => inOrder(endings.map((ending) => readOf(ending)));

/** A world's relays as its lessons read them: between the core and the masker; before the core's public listener, where its clients reach it; and, at the edge, between the masker's edge and the core. */
export type WorldRelays = { readonly masker: Relay; readonly door: Relay | null; readonly core: Relay | null };

/** A world as its two worlds' lessons read it, at any door: its harness, the masker's lines and its relays. */
export type ReadWorld = { readonly h: Harness; readonly maskerLines: readonly string[]; readonly relays: WorldRelays | null };

/** A phase of a world as the core could tell it: every relation's rows at its end, its statements, lines, masker's lines, exchanges and jobs. */
export type Phase = Readonly<Record<'stored' | 'statements' | 'lines' | 'maskerLines' | 'masker' | 'door' | 'core' | 'claims', unknown>>;

const relaysOf = (world: ReadWorld): WorldRelays => {
    if (world.relays === null) throw new Error('a world of the two worlds\' lessons keeps its relays');
    return world.relays;
};

/**
 * What a world leaves and says from here on, read when the function it returns is called: its statements' log cleared once its runners are at rest,
 * and read once they are again, so that what a wake leads to falls in one phase whole.
 */
export async function phaseOf(world: ReadWorld, worker: Pick<WorldWorker, 'endings' | 'atRest'>, reading: Reading): Promise<() => Promise<Phase>> {
    await worker.atRest();
    const relays = relaysOf(world);
    const countsOf = countsBeside(world);
    world.h.log.clear();
    const from = { lines: world.h.lines.length, masker: world.maskerLines.length, ended: worker.endings.length, calls: relays.masker.exchanges.length,
        door: relays.door?.exchanges.length ?? 0, core: relays.core?.exchanges.length ?? 0 };
    return async () => {
        await worker.atRest();
        return {
            stored: await storedRead(world.h.scratch.sql), statements: statementsRead(world.h.log.logged(), reading), lines: coreLinesRead(world.h.lines.slice(from.lines)),
            maskerLines: maskerLinesRead(world.maskerLines.slice(from.masker), reading), masker: exchangesRead(relays.masker.exchanges.slice(from.calls), reading, countsOf),
            door: relays.door === null ? null : exchangesRead(relays.door.exchanges.slice(from.door), reading, countsOf),
            core: relays.core === null ? null : exchangesRead(relays.core.exchanges.slice(from.core), reading, countsOf),
            claims: claimsRead(worker.endings.slice(from.ended)),
        };
    };
}

/** The world's clock moved by `ms` once its runners are at rest, so that no pass of theirs begins at one instant and ends at another. */
export async function clockMoved(world: ReadWorld, worker: Pick<WorldWorker, 'atRest'>, ms: number): Promise<void> {
    await worker.atRest();
    world.h.clock.advance(ms);
}

/** The relays at which a writtenPage holds the identity runner: where a schedule letting the runner go first gives way. */
const holding = new WeakSet<Relay>();

/**
 * A write at a door -- a page, or a turn that remembers a fact --, the identity step its version's first stage asks held at its first part until
 * the version's stages end, then served: each stage reads the registry at the generation before that step's. Its runners left at rest, so that
 * what the next write asks of them is committed in no pass of theirs. The holds a lesson put before it are held first, and kept.
 */
export async function writtenPage(world: ReadWorld, worker: Pick<WorldWorker, 'ended' | 'settled' | 'atRest'>, write: () => Promise<void>, stagesEnded: number): Promise<void> {
    const relay = relaysOf(world).masker;
    const outer = relay.hold;
    let release = () => {};
    let reached = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const held = new Promise<void>((resolve) => { reached = resolve; });
    relay.hold = async (target) => {
        await outer?.(target);
        if (target !== MASKER_PATHS.identityStage) return;
        reached();
        await gate;
    };
    holding.add(relay);
    try {
        await write();
        await worker.ended(stagesEnded);
        await held;
    } finally {
        holding.delete(relay);
        relay.hold = outer;
        release();
    }
    await worker.settled();
    await worker.atRest();
}

/** Which a world's schedule lets go first where both are due: the identity step a version's first stage asks, or the version's later stages. */
export type Order = 'runner first' | 'stages first';

/**
 * A world's schedule from now on, at its relay to the masker: the runner first, a later stage's masking held while a step asked is due and
 * unserved, but where a writtenPage holds the runner; or the stages first, each part of the runner's held while a stage is due or running.
 * Two lives on crossed schedules read alike only where their lessons wait for both.
 */
export function scheduled(world: ReadWorld, worker: Pick<WorldWorker, 'next'>, order: Order): void {
    const relay = relaysOf(world).masker;
    const outer = relay.hold;
    const { sql } = world.h.scratch;
    const at = () => new Date(world.h.clock.now());
    const whileOpen = async (open: () => Promise<Array<{ open: boolean }>>) => {
        for (;;) {
            const told = worker.next();
            if (!(await open())[0]!.open || !await told) return;
        }
    };
    relay.hold = async (target) => {
        await outer?.(target);
        if (order === 'runner first' && target === MASKER_PATHS.derivedMask && !holding.has(relay)) {
            await whileOpen(() => sql`SELECT coalesce(pg_catalog.bool_or(requested > served AND attempts = 0 AND (lease_id IS NOT NULL OR available_at <= ${at()})), false) AS open
                FROM core.identity_steps`);
        }
        if (order === 'stages first' && target === MASKER_PATHS.identityStage) {
            await whileOpen(() => sql`SELECT coalesce(pg_catalog.bool_or(state = 'running' OR (state = 'queued' AND available_at <= ${at()})), false) AS open
                FROM core.ingest_jobs WHERE kind = 'stage'`);
        }
    };
}

/** The core's bound of a part writtenPage and scheduled's stages first hold until a version's stages end: past the longest a lesson of the worlds runs. */
const PART_HELD_MS = 600_000;

/**
 * The worker of both worlds' lessons: its pool and the identity runner's on the statements' log, the stages' and vectors' doubles, the harness's
 * clock, and one place for a job, so that no claim says how many ran beside it as its wake came.
 */
export async function worldsWorker(t: TestContext, world: { readonly h: Harness; worker(t: TestContext, options: WorldWorkerOptions): Promise<WorldWorker> },
    over: WorldWorkerOptions = {}): Promise<WorldWorker> {
    const logged = () => {
        const database = connectDatabase(world.h.relay!.url, { max: 4 });
        t.after(() => database.close());
        return database;
    };
    // A part's bound past the holds of writtenPage and scheduled's stages first: a version's stages, which a slow machine makes longer than the core's.
    return world.worker(t, {
        database: logged(), stepDatabase: logged(), concurrency: 1, ...worldsStages(), embeddings: { transport: worldsEmbeddings(), embeddingModelName: 'text-embedding-3-large' },
        timerNow: world.h.clock.now, stepStageMs: PART_HELD_MS, ...over,
    });
}

/** Her page's row as rows rendered in clear show it: beside each of its tags, in order, its value or the reason it has none. */
export const pageValues = (rows: { readonly data: ReadonlyArray<{ readonly text: string; readonly values?: ReadonlyArray<{ readonly value?: string; readonly reason?: string }> }> }): unknown[] =>
    rows.data.find((row) => row.text.includes('[ORGANIZATION_'))?.values?.map((v) => v.value ?? v.reason) ?? [];

/** The bytes each envelope the core relayed to the masker sealed, its content's length in 4 bytes and its content's class, in the order the masker answered them. */
export const sealedBytes = (world: ReadWorld): number[] => relaysOf(world).masker.exchanges.filter((e) => e.target === MASKER_PATHS.ingestMask || e.target === MASKER_PATHS.questionMask)
    .map((e) => Buffer.from(String((JSON.parse(e.requestBody.toString('utf8')) as { readonly envelope: string }).envelope.split('.')[3]), 'base64url').length);
