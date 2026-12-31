// What holds, case by case: each case of testing/holdsCases.json -- documents and memories, the records a records stage writes of them, a
// reader, a day, and what the reader must see, set by the case and not by the rule that reads them -- as a world of its own written as the
// stages leave it, read through the records tool at the case's day. A case's names are words; an entity's field holds a tag of its name, an
// amount the tag of its write. A writer who speaks as an agent writes as an app, with its key; any writer closing is a grant that names
// them. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { delegatedNamespace, spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { REDACTED, oneWriting } from '../../../../packages/gbtag/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { erasePersonRows, NOTHING_FOUND } from '../repositories/storeErasure.ts';
import type { SaidIn, StoreRead } from '../repositories/storeReads.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { IDENTITY_TAG_ANYWHERE } from '../schema/columns.ts';
import { recordTypes } from '../schema/index.ts';
import { RECORDS_PAGE, REPLY_CHARACTERS, entity, graph, recordSearch, records, unitHistory, type GraphReply, type HistoryReply, type RecordSearchReply, type RecordsReply, type ToolOptions, type UnitRow } from './tools.ts';
import { modelRowOf, promptRowOf, recordFragments, rowOf, type FoundPassage } from './rows.ts';
import { placesIn } from './written.ts';
import { contextText, directPrompt, numberedRows } from '../answer/prompts.ts';
import { lexicalText } from './lexical.ts';
import { allowedFound, searchPassages, searchPassagesAnswering } from '../repositories/passageSearch.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { FRONT_READ_US, FRONT_STATEMENT_US, FRONT_UNIT_US, readAnswerMaterial, readCountedRecords, readUnitHistory, readUnitPage, searchRecords, WALK_US_MOST } from '../repositories/storeReads.ts';
import { byCodePoint } from '../ingest/document/derived.ts';
import type { Database } from '../../../../packages/db/src/index.ts';
import { sentAllBy, sentBy } from '../repositories/testing/vectorPlans.ts';
import { shownAgain } from '../repositories/testing/shownAgain.ts';
import { memoriesRead } from '../repositories/testing/memoriesRead.ts';
import { keptRowOf } from '../repositories/conversationTurns.ts';
import { sessionProof } from '../repositories/testing/classesWorld.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { agentTools, besideDocuments, foundFragments, foundRecords, foundVersions, shownPassages } from '../answer/tools.ts';
import { stillRead } from '../http/clearRendering.ts';

type Kind = 'states' | 'changes' | 'ends' | 'corrects' | 'proposes';
type Memory = {
    readonly id: string; readonly writer: string; readonly said: boolean; readonly stated: string; readonly statedAttested: boolean; readonly ticket: number;
    readonly covers?: readonly [string, string]; readonly readers?: readonly string[]; readonly text?: string; readonly version?: number;
    readonly mandate?: boolean; readonly provenance?: string;
    /** The words of its second passage, the body a record placed there rests on: its first's where none. */
    readonly body?: string;
    /** Whether its first passage is a table, each record on it a line's. */
    readonly table?: true;
    readonly replaces?: { readonly memory: string; readonly because: 'changed' | 'wrong'; readonly version?: number };
};
type Rec = {
    readonly id: string; readonly memory: string; readonly type: string; readonly key: Readonly<Record<string, string | readonly string[] | null>>;
    readonly values: Readonly<Record<string, string>>; readonly kind?: Kind; readonly ended?: readonly string[];
    readonly period?: readonly [string | null, string | null]; readonly at?: string; readonly relative?: { readonly days: number; readonly length: number };
    readonly wrong?: Readonly<Record<string, string | null>>; readonly place?: string;
};
type UnitExpect = {
    readonly front?: Readonly<Record<string, readonly string[]>>; readonly ended?: readonly string[]; readonly corrected?: readonly string[];
    readonly proposed?: readonly string[]; readonly planned?: readonly string[]; readonly challenged?: readonly string[]; readonly unplaced?: readonly string[];
    readonly earlier?: readonly string[]; readonly notCompared?: boolean; readonly nextChange?: string | null; readonly sources?: number;
    /** The fields whose end stands beside the front undecided, its day a bound. */
    readonly endUndecided?: readonly string[];
    /** The values in front whose day shown is a bound, a receipt's. */
    readonly boundDays?: readonly string[];
    /** How many statements each list named holds, beyond the newest three it names. */
    readonly counted?: Readonly<Record<string, number>>;
    /** Each front value's records: those it names, the newest three, and how many there are where they are more. */
    readonly saidBy?: Readonly<Record<string, readonly [readonly string[], number | undefined]>>;
};
type EntryExpect = { readonly status: string; readonly min: number; readonly max: number; readonly challenged?: boolean };
/**
 * A field of a record that no longer holds, as a case says it: the value the record gives; what holds in its place, `now` or several,
 * `undecided`, or `not compared` with one another or with it -- each value, the memory that states it, its day --; else the day it `ended`, none
 * where it held no whole day; each `never held` where a source found it wrong or overtook it before its day.
 */
type Told = readonly [field: string, value: string | null, how: `${'' | 'never held, '}${'now' | 'undecided' | 'not compared'}`,
        ...held: ReadonlyArray<readonly [value: string, memory: string, day: string | null]>]
    | readonly [field: string, value: string | null, how: `${'' | 'never held, '}ended`, day: string | null];
type HoldsCase = {
    readonly name: string; readonly memories: readonly Memory[]; readonly records: readonly Rec[]; readonly reader: string; readonly day: string;
    readonly window?: readonly [string, string]; readonly authority?: 'own' | 'any';
    readonly expect: {
        readonly units?: Readonly<Record<string, UnitExpect>>; readonly entries?: Readonly<Record<string, EntryExpect>>; readonly standalone?: readonly string[];
        readonly heldIn?: readonly string[]; readonly eventIn?: readonly string[]; readonly since?: Readonly<Record<string, string>>;
        readonly attestedUntil?: Readonly<Record<string, string>>; readonly startOf?: Readonly<Record<string, string | null>>;
        readonly search?: SearchExpect;
        /** What of each record no longer holds, as a model is told it beside the record and the row it stands in (Told); a record of none, unnamed. */
        readonly moved?: Readonly<Record<string, readonly Told[]>>;
        /** The memories, beside those of what holds now, whose words say that a record's field told holds no more, or since when what does holds. */
        readonly proved?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
        /** What stands beside each memory's row of the search, sorted: why, the memory of its document, the value; and the writers' a search reads. */
        readonly beside?: Readonly<Record<string, ReadonlyArray<readonly [why: string, memory: string, value: string | null]>>>;
        readonly besideWriters?: readonly string[];
        /** A read filtered on what holds, `where` of the records tool, and the units it hands back with their fronts. */
        readonly handed?: {
            readonly type: string; readonly where: Readonly<Record<string, unknown>>; readonly units: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
            /** How many units the read counts, where its filter bounds them; null where it counts none. */
            readonly total?: number | null;
            /** Of a read over a window, what each unit handed held in it as its row says: by field, each value, the first and last day of a stretch. */
            readonly window?: Readonly<Record<string, Readonly<Record<string, ReadonlyArray<readonly [value: string, from: string, to: string]>>>>>;
        };
        /** How many units the reader reads, of every type the case writes. */
        readonly count?: number;
    };
    /** A closing grant naming every agent of the case: of each type it writes, or of the types named, or of its Space (SPACE_SCOPE). */
    readonly granted?: boolean | readonly string[];
    /** The agents the closing grant names, where not every agent of the case. */
    readonly grantees?: readonly string[];
    /** The organizations' names each class of the case's one generation holds, the first its root: read at that generation. */
    readonly classes?: ReadonlyArray<readonly string[]>;
};

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
/** A value with every object's keys in order, so that two written alike compare alike. */
const sortedKeys = (value: unknown): unknown => (Array.isArray(value) ? value.map(sortedKeys) : value === null || typeof value !== 'object' ? value
    : Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sortedKeys(v)])));
const tagOf = (type: string, name: string) => `[${type}_${md5(`${type}/${name}`).slice(0, 16)}]`;
/** An identity's tag wherever it stands in a text, as the schema's checks find one. */
const TAGS = new RegExp(IDENTITY_TAG_ANYWHERE, 'g');
/** A name a list's element writes in braces: the case writes its organization's tag in its place, as a masking leaves it. */
const NAMED = /\{([^{}]+)\}/g;
/** A grant's scope that is the case's Space, not a type. */
const SPACE_SCOPE = 'the Space';
const CASES: readonly HoldsCase[] = [...JSON.parse(readFileSync(new URL('./testing/holdsCases.json', import.meta.url), 'utf8')) as HoldsCase[], ...handoffCases(),
    ...lessonCases()];

/**
 * The handoff: one agent opens a survey's items, another closes one. Of a type that keeps a common order, the close holds and a read of what
 * is open never hands the item back; of one that keeps none, the close stands beside the item, challenged, and the item is handed back with
 * both values, each with its writer and day -- unless a closing grant names both agents, or the closer administers the project.
 */
function handoffCases(): HoldsCase[] {
    const said = (id: string, writer: string, stated: string, ticket: number, more: Partial<Memory> = {}): Memory =>
        ({ id, writer, said: true, stated, statedAttested: true, ticket, ...more });
    const item = (id: string, memory: string, type: string, berth: string, status: string, kind?: Kind): Rec =>
        ({ id, memory, type, key: { berth }, values: { status }, ...(kind === undefined ? {} : { kind }) });
    const world = (type: string) => ({
        memories: [said('a1', 'ns-tallow/agent', '2040-03-01', 1), said('b1', 'ns-quill/agent', '2040-03-05', 2)],
        records: [item('one', 'a1', type, 'berth 1', 'open'), item('two', 'a1', type, 'berth 2', 'open'), item('three', 'a1', type, 'berth 3', 'open'),
            item('two-closed', 'b1', type, 'berth 2', 'closed', 'changes')],
    });
    const open = (berths: readonly string[], type: string, both: boolean) => Object.fromEntries(berths.map((b) => [`${type}:${b}`,
        { status: both && b === 'berth 2' ? ['closed', 'open'] : ['open'] }]));
    return [
        { name: 'handoff: a common order closes another agent\'s item', reader: 'r', day: '2040-03-10', ...world('survey_item'),
            expect: { handed: { type: 'survey_item', where: { field: { status: 'open' } }, units: open(['berth 1', 'berth 3'], 'survey_item', false) } } },
        { name: 'handoff: with no common order another agent\'s close is a challenge, the item handed back with both values', reader: 'r', day: '2040-03-10',
            ...world('survey_note'),
            expect: { handed: { type: 'survey_note', where: { field: { status: 'open' } }, units: open(['berth 1', 'berth 2', 'berth 3'], 'survey_note', true) },
                units: { 'survey_note:berth 2': { front: { status: ['closed', 'open'] }, challenged: ['two'] } } } },
        { name: 'handoff: a closing grant naming both agents closes as a common order does', reader: 'r', day: '2040-03-10', granted: true, ...world('survey_note'),
            expect: { handed: { type: 'survey_note', where: { field: { status: 'open' } }, units: open(['berth 1', 'berth 3'], 'survey_note', false) } } },
        { name: 'handoff: a closing grant of the Space the statements stand in closes as one of their type does', reader: 'r', day: '2040-03-10',
            granted: [SPACE_SCOPE], ...world('survey_note'),
            expect: { handed: { type: 'survey_note', where: { field: { status: 'open' } }, units: open(['berth 1', 'berth 3'], 'survey_note', false) } } },
        { name: 'handoff: a closing grant of another type gives no mandate: the close is a challenge, the item handed back with both values',
            reader: 'r', day: '2040-03-10', granted: ['survey_item'], ...world('survey_note'),
            expect: { handed: { type: 'survey_note', where: { field: { status: 'open' } }, units: open(['berth 1', 'berth 2', 'berth 3'], 'survey_note', true) },
                units: { 'survey_note:berth 2': { front: { status: ['closed', 'open'] }, challenged: ['two'] } } } },
        { name: 'handoff: an administrator\'s close holds; an undated close stands beside the item', reader: 'r', day: '2040-03-10',
            memories: [said('a1', 'ns-tallow/agent', '2040-03-01', 1), said('p1', 'ns-harbour/person', '2040-03-04', 2, { mandate: true }),
                { id: 'n1', writer: 'ns-quill/agent', said: false, stated: '2040-03-06', statedAttested: false, ticket: 3 }],
            records: [item('one', 'a1', 'survey_note', 'berth 1', 'open'), item('two', 'a1', 'survey_note', 'berth 2', 'open'),
                item('one-closed', 'p1', 'survey_note', 'berth 1', 'closed', 'changes'), item('two-closed', 'n1', 'survey_note', 'berth 2', 'closed', 'changes')],
            expect: { handed: { type: 'survey_note', where: { field: { status: 'open' } }, units: { 'survey_note:berth 2': { status: ['closed', 'open'] } } },
                units: { 'survey_note:berth 1': { front: { status: ['closed'] } }, 'survey_note:berth 2': { front: { status: ['closed', 'open'] } } } } },
    ];
}
/**
 * What testing/holdsCases.json leaves out, through the same read: a class's names one unit; `contains` and a field's value tested on the
 * front; a reader who may not read a statement learning nothing of it; and the rule read alike in Italian, Greek and Japanese, written with
 * no space.
 */
function lessonCases(): HoldsCase[] {
    const said = (id: string, stated: string, ticket: number, more: Partial<Memory> = {}): Memory =>
        ({ id, writer: 'ns-harbour/person', said: true, stated, statedAttested: true, ticket, ...more });
    /** A document its writer issued on an attested day: its source is itself, so that no later word of one memory closes another's. */
    const issued = (id: string, stated: string, ticket: number): Memory => ({ id, writer: 'ns-harbour/person', said: false, stated, statedAttested: true, ticket });
    const fact = (id: string, memory: string, organization: string, attribute: string, value: string, more: Partial<Rec> = {}): Rec =>
        ({ id, memory, type: 'organization_fact', key: { organization, attribute }, values: { value }, ...more });
    const headcounts = { memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
        records: [fact('ltd', 'm1', 'Arrowmill Ltd', 'headcount', '40'), fact('limited', 'm2', 'Arrowmill Limited', 'headcount', '45', { kind: 'changes' })] };
    const addresses = { memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
        records: [fact('harbour', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('quay', 'm2', 'Arrowmill', 'address', '3 Quay Street', { kind: 'changes' }),
            fact('bell', 'm1', 'Bellcrest', 'address', 'Harbour Road 7')] };
    const fronts = { 'organization_fact:Arrowmill/address': { front: { value: ['3 Quay Street'] } },
        'organization_fact:Bellcrest/address': { front: { value: ['Harbour Road 7'] } } };
    const agent = (id: string, writer: string, stated: string, ticket: number): Memory => ({ id, writer, said: true, stated, statedAttested: true, ticket });
    const berth = (id: string, memory: string, name: string, status: string, kind?: Kind): Rec =>
        ({ id, memory, type: 'survey_item', key: { berth: name }, values: { status }, ...(kind === undefined ? {} : { kind }) });
    const calibration = (id: string, memory: string, kind?: Kind): Rec => ({ id, memory, type: 'event',
        key: { name: 'calibration', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: {}, ...(kind === undefined ? {} : { kind }) });
    const note = (id: string, memory: string, name: string): Rec => ({ ...berth(id, memory, name, 'open'), type: 'survey_note' });
    const twin = (record: Rec): Rec => ({ ...record, type: 'survey_note' });
    const replacing = (id: string, writer: string, ticket: number, memory: string, more: Partial<Memory> = {}): Memory =>
        ({ ...agent(id, writer, '2040-03-05', ticket), replaces: { memory, because: 'changed' }, ...more });
    const PLAN: Memory = { id: 'm-plan', writer: 'ns-harbour/person', said: false, stated: '2040-01-10', statedAttested: true, ticket: 1 };
    const JULY = 'event:calibration/2040-07-01/west room/crew';
    /** A notice whose day nothing attests: known only by its receipt. */
    const DOC_NOTICE: Memory = { id: 'm-notice', writer: 'ns-harbour/person', said: false, stated: '2040-03-05', statedAttested: false, ticket: 2 };
    const scripts = { memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), agent('b1', 'ns-quill/agent', '2040-03-05', 2)],
        records: [berth('uno', 'a1', 'banchina uno', 'aperta'), berth('due', 'a1', 'banchina due', 'aperta'), berth('due-chiusa', 'b1', 'banchina due', 'chiusa', 'changes'),
            berth('ena', 'a1', 'προβλήτα ένα', 'ανοιχτό'), berth('dyo', 'a1', 'προβλήτα δύο', 'ανοιχτό'), berth('dyo-kleisto', 'b1', 'προβλήτα δύο', 'κλειστό', 'changes'),
            berth('ichi', 'a1', '第一バース', '未完了'), berth('ni', 'a1', '第二バース', '未完了'), berth('ni-kanryo', 'b1', '第二バース', '完了', 'changes')] };
    /** A ferry's service by its one writer's attested starts: running from January, suspended from April. */
    const ferry = { memories: [said('k1', '2040-01-01', 1), said('k2', '2040-04-01', 2)],
        records: [fact('running', 'k1', 'Kestrelford', 'ferry', 'running', { at: '2040-01-01' }),
            fact('suspended', 'k2', 'Kestrelford', 'ferry', 'suspended', { kind: 'changes', at: '2040-04-01' })] };
    const FEBRUARY = ['2040-02-01', '2040-02-29'];
    const surveyed = (id: string, memory: string, name: string, values: Readonly<Record<string, string>>, kind?: Kind): Rec =>
        ({ id, memory, type: 'survey_item', key: { berth: name }, values, ...(kind === undefined ? {} : { kind }) });
    const lease = (id: string, memory: string, parties: readonly string[], more: Partial<Rec> = {}, object = 'berth lease'): Rec =>
        ({ id, memory, type: 'agreement', key: { parties, object, date: '2040-05-01' }, values: {}, ...more });
    const sailing = (id: string, memory: string, legs: readonly string[], more: Partial<Rec> = {}): Rec =>
        ({ id, memory, type: 'sailing', key: { legs, day: '2040-07-01' }, values: {}, ...more });
    const twoDays = [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)];
    const LEGS = ['pier "4" → pier 9', 'pier #4 → slip 2', '第一桟橋から第二桟橋へ', 'من الرصيف ١ إلى الرصيف ٢'];
    /** A ferry's service from one organization to another, in Japanese written with no space: two identities in one field's words. */
    const route = (from: string, to: string) => `${tagOf('ORGANIZATION', from)}から${tagOf('ORGANIZATION', to)}への便`;
    return [
        { name: 'lesson: an at value kept as words, no day named, holds from no day: its statement a claim on its document\'s day, beside a start', reader: 'r',
            day: '2040-06-01', memories: [{ id: 'w1', writer: 'ns-harbour/person', said: false, stated: '2040-03-01', statedAttested: true, ticket: 1 },
                { id: 'w2', writer: 'ns-harbour/person', said: false, stated: '2040-03-10', statedAttested: true, ticket: 2 }],
            records: [{ id: 'as-of-day', memory: 'w1', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'office' }, values: { value: 'room 4' },
                at: '2040-03-01' },
                { id: 'as-of-words', memory: 'w2', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'office' }, values: { value: 'room 9' },
                    at: 'the end of the season' }],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 9', 'room 4'] } } } } },
        { name: 'lesson: two names one class holds are one unit, its front formed across both names\' records', reader: 'r', day: '2040-03-10', ...headcounts,
            classes: [['Arrowmill Ltd', 'Arrowmill Limited']],
            expect: { count: 1, units: { 'organization_fact:Arrowmill Ltd/headcount': { front: { value: ['45'] }, earlier: ['ltd'], sources: 1 } } } },
        { name: 'lesson: two keys whose identities swap places are two units: the roots fill the words in their places', reader: 'r', day: '2040-03-10',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
            records: [fact('arrow', 'm1', 'Arrowmill', tagOf('ORGANIZATION', 'Bellcrest'), 'supplier'),
                fact('bell', 'm2', 'Bellcrest', tagOf('ORGANIZATION', 'Arrowmill'), 'customer', { kind: 'changes' })],
            expect: { count: 2, units: { 'organization_fact:Arrowmill/Bellcrest': { front: { value: ['supplier'] } },
                'organization_fact:Bellcrest/Arrowmill': { front: { value: ['customer'] } } } } },
        { name: 'lesson: each list behind counts its statements and names the newest three, as a value said by more than three does', reader: 'r',
            day: '2040-03-20',
            memories: [1, 2, 3, 4, 5].map((d) => said(`m${d}`, `2040-03-0${d}`, d)),
            records: [fact('c1', 'm1', 'Arrowmill', 'headcount', '10'), ...[2, 3, 4, 5].map((d) => fact(`c${d}`, `m${d}`, 'Arrowmill', 'headcount', String(8 + d),
                { kind: 'changes' })), ...[1, 2, 3, 4].map((d) => fact(`b${d}`, `m${d}`, 'Bellcrest', 'headcount', '7'))],
            expect: { units: { 'organization_fact:Arrowmill/headcount': { front: { value: ['13'] }, earlier: ['c2', 'c3', 'c4'], counted: { earlier: 4 } },
                'organization_fact:Bellcrest/headcount': { front: { value: ['7'] }, saidBy: { 7: [['b4', 'b3', 'b2'], 4] } } } } },
        { name: 'lesson: a statement whose own period is open below holds from no start, and the later starts still order the field', reader: 'r',
            day: '2024-06-01', memories: [said('m1', '2021-01-01', 1, { writer: 'ns-alder/person' }), said('m2', '2023-01-01', 2, { writer: 'ns-birch/person', mandate: true }),
                said('m3', '2022-01-10', 3, { writer: 'ns-cedar/person' })],
            records: [{ id: 'x', memory: 'm1', type: 'rate', key: { item: 'berth fee' }, values: { value: '10' }, period: ['2021-01-01', null] },
                { id: 'y', memory: 'm2', type: 'rate', key: { item: 'berth fee' }, values: { value: '12' }, period: ['2023-01-01', null] },
                { id: 'w', memory: 'm3', type: 'rate', key: { item: 'berth fee' }, values: { value: '11' }, period: [null, '2022-06-30'], kind: 'changes' }],
            expect: { units: { 'rate:berth fee': { front: { value: ['12'] } } } } },
        { name: 'lesson: with no class published the two names are two units, each its own front', reader: 'r', day: '2040-03-10', ...headcounts,
            expect: { count: 2, units: { 'organization_fact:Arrowmill Ltd/headcount': { front: { value: ['40'] }, earlier: [] },
                'organization_fact:Arrowmill Limited/headcount': { front: { value: ['45'] }, earlier: [] } } } },
        { name: 'lesson: "contains" tests the front by a part of a value, case aside: a unit an earlier statement chose is not handed', reader: 'r',
            day: '2040-03-10', ...addresses,
            expect: { units: fronts, handed: { type: 'organization_fact', where: { contains: { value: 'HARBOUR' } },
                units: { 'organization_fact:Bellcrest/address': { value: ['Harbour Road 7'] } } } } },
        { name: 'lesson: a field\'s value tests the front, case aside: the unit whose front holds it is handed', reader: 'r', day: '2040-03-10', ...addresses,
            expect: { units: fronts, handed: { type: 'organization_fact', where: { field: { value: '3 QUAY STREET' } },
                units: { 'organization_fact:Arrowmill/address': { value: ['3 Quay Street'] } } } } },
        { name: 'lesson: a read bounded by a key field hands the units whose front holds a value asked, not those its key chose, and counts none: a count would form every front', reader: 'r',
            day: '2040-03-10', ...addresses,
            expect: { units: fronts, handed: { type: 'organization_fact', where: { contains: { attribute: 'address' }, field: { value: '3 QUAY STREET' } },
                units: { 'organization_fact:Arrowmill/address': { value: ['3 Quay Street'] } }, total: null } } },
        { name: 'lesson: a bounded read hands no unit a statement of which chose it where its front holds the value no more, and counts none', reader: 'r',
            day: '2040-03-10', ...addresses,
            expect: { units: fronts, handed: { type: 'organization_fact', where: { contains: { attribute: 'address' }, field: { value: '12 harbour road' } },
                units: {}, total: null } } },
        { name: 'lesson: a planned change its memory\'s replacement withdrew before its day proves nothing: what held before still holds', reader: 'r',
            day: '2040-03-20', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-02', 2), said('m3', '2040-03-05', 3, { replaces: { memory: 'm2', because: 'changed' } })],
            records: [fact('a', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('b', 'm2', 'Arrowmill', 'address', '3 Quay Street', { at: '2040-03-10' }),
                fact('other', 'm3', 'Arrowmill', 'headcount', '40')],
            expect: { units: { 'organization_fact:Arrowmill/address': { front: { value: ['12 Harbour Road'] }, planned: [] },
                'organization_fact:Arrowmill/headcount': { front: { value: ['40'] } } } } },
        { name: 'lesson: a period a document covers, once passed, proves its value held after one attested before it', reader: 'r', day: '2040-04-01',
            memories: [said('m1', '2040-01-01', 1), { id: 'm2', writer: 'ns-harbour/person', said: false, stated: '2040-03-05', statedAttested: false, ticket: 2,
                covers: ['2040-02-01', '2040-03-01'] }],
            records: [fact('north', 'm1', 'Arrowmill', 'workshop', 'north'), fact('east', 'm2', 'Arrowmill', 'workshop', 'east')],
            expect: { units: { 'organization_fact:Arrowmill/workshop': { front: { value: ['east'] }, earlier: ['north'] } } } },
        { name: 'lesson: a memory replacing another as wrong puts its own statement of the unit in the place of the one it replaced', reader: 'r',
            day: '2040-03-20', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('a', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('b', 'm2', 'Arrowmill', 'address', '3 Quay Street')],
            expect: { since: { 'organization_fact:Arrowmill/address': '2040-03-01' },
                units: { 'organization_fact:Arrowmill/address': { front: { value: ['3 Quay Street'] }, corrected: ['a'] } } } },
        { name: 'lesson: another writer\'s correction with no mandate stands beside the value it names, which it challenges', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2, { writer: 'ns-quay/person' })],
            records: [fact('a', 'm1', 'Arrowmill', 'address', '12 Harbour Road'),
                fact('c', 'm2', 'Arrowmill', 'address', '3 Quay Street', { kind: 'corrects', wrong: { value: '12 Harbour Road' } })],
            expect: { units: { 'organization_fact:Arrowmill/address': { front: { value: ['3 Quay Street', '12 Harbour Road'] }, challenged: ['a'] } } } },
        { name: 'lesson: the day a front next changes is the day after the last a value holds, or a covered period ends', reader: 'r', day: '2040-06-15',
            memories: [said('m1', '2040-01-01', 1), { id: 'm2', writer: 'ns-harbour/person', said: false, stated: '2040-06-02', statedAttested: false, ticket: 2,
                covers: ['2040-06-01', '2040-07-01'] }],
            records: [{ id: 'fee', memory: 'm1', type: 'rate', key: { item: 'berth fee' }, values: { value: '10' }, period: ['2040-01-01', '2040-12-31'] },
                fact('june', 'm2', 'Arrowmill', 'opening hours', '06:00-20:00')],
            expect: { units: { 'rate:berth fee': { front: { value: ['10'] }, nextChange: '2040-12-31' },
                'organization_fact:Arrowmill/opening hours': { front: { value: ['06:00-20:00'] }, nextChange: '2040-07-01' } } } },
        { name: 'lesson: two statements of one memory are no later word of each other: both stand', reader: 'r', day: '2040-03-20',
            memories: [{ id: 'm1', writer: 'ns-harbour/person', said: false, stated: '2040-03-01', statedAttested: true, ticket: 1 }],
            records: [fact('a', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('b', 'm1', 'Arrowmill', 'address', '3 Quay Street', { place: 'body' })],
            expect: { units: { 'organization_fact:Arrowmill/address': { front: { value: ['12 Harbour Road', '3 Quay Street'] } } } } },
        { name: 'lesson: another writer\'s replacement as wrong, with no mandate, undoes no replacement: it challenges the replacer\'s value', reader: 'r',
            day: '2040-03-20', memories: [said('m1', '2040-03-01', 1, { writer: 'ns-alder/person' }),
                said('m2', '2040-03-05', 2, { writer: 'ns-birch/person', mandate: true, replaces: { memory: 'm1', because: 'changed' } }),
                said('m3', '2040-03-07', 3, { writer: 'ns-quay/person', replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('y', 'm2', 'Arrowmill', 'address', '3 Quay Street'),
                fact('z', 'm3', 'Arrowmill', 'headcount', '40')],
            expect: { units: { 'organization_fact:Arrowmill/address': { front: { value: ['3 Quay Street'] }, earlier: ['x'], challenged: ['y'] },
                'organization_fact:Arrowmill/headcount': { front: { value: ['40'] } } } } },
        { name: 'lesson: of two replacements of one memory one holds, the one as wrong before the one as changed', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2, { replaces: { memory: 'm1', because: 'changed' } }),
                said('m3', '2040-03-07', 3, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('y', 'm2', 'Arrowmill', 'address', '3 Quay Street'),
                fact('z', 'm3', 'Arrowmill', 'address', '5 Mill Lane')],
            expect: { units: { 'organization_fact:Arrowmill/address': { front: { value: ['5 Mill Lane'] }, corrected: ['x'], earlier: ['y'] } } } },
        { name: 'lesson: a state\'s day as of a month, a year or a day is its start, never a period it ends with', reader: 'r', day: '2040-06-01',
            memories: [{ id: 'm1', writer: 'ns-harbour/person', said: false, stated: '2040-03-02', statedAttested: true, ticket: 1 }],
            records: [fact('month', 'm1', 'Marina', 'berth fee', '12 a night', { at: '2040-03', period: ['2040-03-01', '2040-04-01'] }),
                fact('year', 'm1', 'Marina', 'mooring', 'buoy 4', { at: '2040', period: ['2040-01-01', '2041-01-01'] })],
            expect: { units: { 'organization_fact:Marina/berth fee': { front: { value: ['12 a night'] }, ended: [], nextChange: null },
                'organization_fact:Marina/mooring': { front: { value: ['buoy 4'] }, ended: [] } } } },
        { name: 'lesson: a document of one day and no day of issue states that day: a change it says starts there', reader: 'r', day: '2040-06-10',
            memories: [{ id: 'm1', writer: 'ns-harbour/person', said: false, stated: '2040-06-01', statedAttested: true, ticket: 1 },
                { id: 'm2', writer: 'ns-harbour/person', said: false, stated: '2040-06-08', statedAttested: false, ticket: 2, covers: ['2040-06-05', '2040-06-06'] }],
            records: [fact('seven', 'm1', 'Arrowmill', 'pool opens', '07:00'), fact('six', 'm2', 'Arrowmill', 'pool opens', '06:00', { kind: 'changes' })],
            expect: { units: { 'organization_fact:Arrowmill/pool opens': { front: { value: ['06:00'] }, earlier: ['seven'] } } } },
        { name: 'lesson: held_in hands the units whose front held in the window, not one that held only before or after it', reader: 'r', day: '2040-06-01',
            window: ['2040-03-01', '2040-03-05'],
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-10', 2), said('m3', '2040-04-05', 3)],
            records: [fact('a', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('b', 'm2', 'Arrowmill', 'address', '3 Quay Street', { kind: 'changes' }),
                fact('c', 'm3', 'Bellcrest', 'address', 'Harbour Road 7')],
            expect: { heldIn: ['organization_fact:Arrowmill/address'] } },
        { name: 'lesson: a field\'s value that only an earlier statement holds hands no unit', reader: 'r', day: '2040-03-10', ...addresses,
            expect: { units: fronts, handed: { type: 'organization_fact', where: { field: { value: '12 harbour road' } }, units: {} } } },
        { name: 'lesson: a statement the reader may not read proves nothing to her: its change, end, correction and plan leave the front as the rest make it',
            reader: 'r', day: '2040-03-10',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2, { readers: [] }), said('m3', '2040-03-01', 3),
                said('m4', '2040-03-06', 4, { readers: [], replaces: { memory: 'm3', because: 'wrong' } }), said('m5', '2040-03-07', 5, { readers: [] })],
            records: [fact('count-40', 'm1', 'Arrowmill', 'headcount', '40'), fact('count-45', 'm2', 'Arrowmill', 'headcount', '45', { kind: 'changes' }),
                fact('road', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('road-ended', 'm2', 'Arrowmill', 'address', '', { kind: 'ends', ended: ['value'] }),
                fact('bell-10', 'm3', 'Bellcrest', 'headcount', '10'), fact('bell-12', 'm4', 'Bellcrest', 'headcount', '12'),
                fact('bell-road', 'm3', 'Bellcrest', 'address', 'Harbour Road 7'),
                fact('bell-quay', 'm5', 'Bellcrest', 'address', 'Quay 9', { kind: 'changes', period: ['2040-04-01', null] }),
                fact('corvid', 'm2', 'Corvid', 'headcount', '7')],
            expect: { count: 4, units: {
                'organization_fact:Arrowmill/headcount': { front: { value: ['40'] }, earlier: [], sources: 1, nextChange: null },
                'organization_fact:Arrowmill/address': { front: { value: ['12 Harbour Road'] }, ended: [], earlier: [], sources: 1 },
                'organization_fact:Bellcrest/headcount': { front: { value: ['10'] }, corrected: [], earlier: [], sources: 1 },
                'organization_fact:Bellcrest/address': { front: { value: ['Harbour Road 7'] }, planned: [], earlier: [], sources: 1, nextChange: null } } } },
        { name: 'lesson: the rule reads every script alike: Italian, Greek and Japanese written with no space, each unit its words, each close its own',
            reader: 'r', day: '2040-03-10', ...scripts,
            expect: { count: 6, units: {
                'survey_item:banchina uno': { front: { status: ['aperta'] } }, 'survey_item:banchina due': { front: { status: ['chiusa'] }, earlier: ['due'] },
                'survey_item:προβλήτα ένα': { front: { status: ['ανοιχτό'] } }, 'survey_item:προβλήτα δύο': { front: { status: ['κλειστό'] }, earlier: ['dyo'] },
                'survey_item:第一バース': { front: { status: ['未完了'] } }, 'survey_item:第二バース': { front: { status: ['完了'] }, earlier: ['ni'] } },
                handed: { type: 'survey_item', where: { field: { status: '未完了' } }, units: { 'survey_item:第一バース': { status: ['未完了'] } } } } },
        { name: 'lesson: a part of a word written with no space chooses its units, each handed with its front', reader: 'r', day: '2040-03-10', ...scripts,
            expect: { handed: { type: 'survey_item', where: { contains: { berth: 'バース' } },
                units: { 'survey_item:第一バース': { status: ['未完了'] }, 'survey_item:第二バース': { status: ['完了'] } } } } },
        { name: 'lesson: a value written in another case is the same value, in Greek as in Latin', reader: 'r', day: '2040-03-10', ...scripts,
            expect: { handed: { type: 'survey_item', where: { field: { status: 'ΑΝΟΙΧΤΌ' } }, units: { 'survey_item:προβλήτα ένα': { status: ['ανοιχτό'] } } } } },
        { name: 'lesson: a statement replaced as wrong proves, by its later word, the replacing memory\'s statement: the same value closes nothing and holds beside it',
            reader: 'r', day: '2040-06-01',
            memories: [said('t1', '2040-03-02', 1), said('t2', '2040-03-03', 2, { replaces: { memory: 't1', because: 'changed' } }),
                said('t3', '2040-03-04', 3, { replaces: { memory: 't2', because: 'wrong' } })],
            records: [fact('o4', 't1', 'Arrowmill', 'office', 'room 4'), fact('o9', 't2', 'Arrowmill', 'office', 'room 9'), fact('o4b', 't3', 'Arrowmill', 'office', 'room 4')],
            expect: { since: { 'organization_fact:Arrowmill/office': '2040-03-02' }, units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] },
                saidBy: { 'room 4': [['o4b', 'o4'], undefined] }, corrected: ['o9'], earlier: [] } } } },
        { name: 'lesson: a statement replaced as wrong by another writer\'s memory proves, by its later word, the replacing statement: another value closes what it closed', reader: 'r',
            day: '2040-06-01',
            memories: [said('t1', '2040-03-02', 1), said('t2', '2040-03-03', 2, { replaces: { memory: 't1', because: 'changed' } }),
                said('t3', '2040-03-04', 3, { writer: 'ns-birch/person', mandate: true, replaces: { memory: 't2', because: 'wrong' } })],
            records: [fact('o4', 't1', 'Arrowmill', 'office', 'room 4'), fact('o9', 't2', 'Arrowmill', 'office', 'room 9'), fact('o5', 't3', 'Arrowmill', 'office', 'room 5')],
            expect: { since: { 'organization_fact:Arrowmill/office': '2040-03-03' }, units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 5'] },
                corrected: ['o9'], earlier: ['o4'] } } } },
        { name: 'lesson: a later start a correction finds wrong proves the right value that takes its place: the same value as the earlier one, it closes nothing',
            reader: 'r', day: '2040-03-20', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2), said('m3', '2040-03-07', 3)],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('y', 'm2', 'Arrowmill', 'office', 'room 9', { kind: 'changes' }),
                fact('z', 'm3', 'Arrowmill', 'office', 'room 4', { kind: 'corrects', wrong: { value: 'room 9' } })],
            expect: { since: { 'organization_fact:Arrowmill/office': '2040-03-01' }, units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] },
                saidBy: { 'room 4': [['z', 'x'], undefined] }, corrected: ['y'], earlier: [] } } } },
        { name: 'lesson: a correction of the last of a chain of changes keeps the past: the corrected start proves the right value, which closes what it closed',
            reader: 'r', day: '2040-03-20', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-02', 2), said('m3', '2040-03-03', 3), said('m4', '2040-03-04', 4)],
            records: [fact('r1', 'm1', 'Arrowmill', 'office', 'room 1'), fact('r2', 'm2', 'Arrowmill', 'office', 'room 2', { kind: 'changes' }),
                fact('r3', 'm3', 'Arrowmill', 'office', 'room 3', { kind: 'changes' }), fact('r9', 'm4', 'Arrowmill', 'office', 'room 9', { kind: 'corrects' })],
            expect: { since: { 'organization_fact:Arrowmill/office': '2040-03-03' }, units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 9'] },
                saidBy: { 'room 9': [['r9'], undefined] }, corrected: ['r3'], earlier: ['r1', 'r2'] } } } },
        { name: 'lesson: a covered period whose value a correction finds wrong proves the right value: the same value as one attested before it, it closes nothing',
            reader: 'r', day: '2040-04-01',
            memories: [said('m1', '2040-01-01', 1), { id: 'm2', writer: 'ns-harbour/person', said: false, stated: '2040-03-05', statedAttested: false, ticket: 2,
                covers: ['2040-02-01', '2040-03-01'] }, said('m3', '2040-03-10', 3)],
            records: [fact('north', 'm1', 'Arrowmill', 'workshop', 'north'), fact('east', 'm2', 'Arrowmill', 'workshop', 'east'),
                fact('fix', 'm3', 'Arrowmill', 'workshop', 'north', { kind: 'corrects', wrong: { value: 'east' } })],
            expect: { since: { 'organization_fact:Arrowmill/workshop': '2040-01-01' }, units: { 'organization_fact:Arrowmill/workshop': { front: { value: ['north'] },
                saidBy: { north: [['fix', 'north'], undefined] }, corrected: ['east'], earlier: [] } } } },
        { name: 'lesson: a covered period\'s plain statement holds from a change inside it that a correction set to its value', reader: 'r', day: '2040-04-10',
            memories: [{ id: 'm1', writer: 'ns-harbour/person', said: false, stated: '2040-04-05', statedAttested: false, ticket: 1, covers: ['2040-02-01', '2040-04-01'] },
                said('m2', '2040-02-15', 2), said('m3', '2040-03-01', 3)],
            records: [fact('east', 'm1', 'Arrowmill', 'workshop', 'east'), fact('south', 'm2', 'Arrowmill', 'workshop', 'south', { kind: 'changes' }),
                fact('fix', 'm3', 'Arrowmill', 'workshop', 'east', { kind: 'corrects', wrong: { value: 'south' } })],
            expect: { since: { 'organization_fact:Arrowmill/workshop': '2040-02-15' }, units: { 'organization_fact:Arrowmill/workshop': { front: { value: ['east'] },
                corrected: ['south'] } } } },
        { name: 'lesson: statements replaced as wrong by memories stating nothing of their field prove nothing: neither a later word nor a covered period closes the value before them',
            reader: 'r', day: '2040-04-01',
            memories: [said('m1', '2040-01-01', 1), said('m2', '2040-03-05', 2), { id: 'm3', writer: 'ns-harbour/person', said: false, stated: '2040-03-08', statedAttested: false,
                ticket: 3, covers: ['2040-02-01', '2040-03-01'] }, said('m4', '2040-03-10', 4, { replaces: { memory: 'm2', because: 'wrong' } }),
                said('m5', '2040-03-12', 5, { replaces: { memory: 'm3', because: 'wrong' } })],
            records: [fact('north', 'm1', 'Arrowmill', 'workshop', 'north'), fact('south', 'm2', 'Arrowmill', 'workshop', 'south'), fact('west', 'm3', 'Arrowmill', 'workshop', 'west'),
                fact('count', 'm4', 'Arrowmill', 'headcount', '40'), fact('hours', 'm5', 'Arrowmill', 'opening hours', '06:00-20:00')],
            expect: { since: { 'organization_fact:Arrowmill/workshop': '2040-01-01' }, units: { 'organization_fact:Arrowmill/workshop': { front: { value: ['north'] },
                corrected: ['south', 'west'], earlier: [] } } } },
        { name: 'lesson: an end replaced as wrong by a memory stating nothing of its field proves nothing: the value it would end still holds', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2), said('m3', '2040-03-07', 3, { replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('road', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('road-ended', 'm2', 'Arrowmill', 'address', '', { kind: 'ends', ended: ['value'] }),
                fact('other', 'm3', 'Arrowmill', 'headcount', '40')],
            expect: { units: { 'organization_fact:Arrowmill/address': { front: { value: ['12 Harbour Road'] }, ended: [], earlier: [] },
                'organization_fact:Arrowmill/headcount': { front: { value: ['40'] } } } } },
        { name: 'lesson: an end replaced as wrong by a memory restating the value proves that value: what it would end holds on', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2), said('m3', '2040-03-07', 3, { replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('road', 'm1', 'Arrowmill', 'address', '12 Harbour Road'), fact('road-ended', 'm2', 'Arrowmill', 'address', '', { kind: 'ends', ended: ['value'] }),
                fact('still', 'm3', 'Arrowmill', 'address', '12 Harbour Road')],
            expect: { since: { 'organization_fact:Arrowmill/address': '2040-03-01' }, units: { 'organization_fact:Arrowmill/address': { front: { value: ['12 Harbour Road'] },
                saidBy: { '12 Harbour Road': [['still', 'road'], undefined] }, ended: [], earlier: [] } } } },
        { name: 'lesson: a correction whose memory is replaced as wrong is gone itself: its right value does not hold, and it corrects nothing', reader: 'r',
            day: '2040-03-20', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2), said('m3', '2040-03-07', 3, { replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('c', 'm2', 'Arrowmill', 'office', 'room 9', { kind: 'corrects', wrong: { value: 'room 4' } }),
                fact('other', 'm3', 'Arrowmill', 'headcount', '40')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, corrected: ['c'], earlier: [] },
                'organization_fact:Arrowmill/headcount': { front: { value: ['40'] } } } } },
        { name: 'lesson: an occurrence\'s end replaced as wrong ends nothing: the occurrence stands planned', reader: 'r', day: '2040-06-01',
            memories: [{ id: 'm-plan', writer: 'ns-harbour/person', said: false, stated: '2040-01-10', statedAttested: true, ticket: 1 },
                { id: 'm-notice', writer: 'ns-harbour/person', said: false, stated: '2040-05-10', statedAttested: true, ticket: 2 },
                said('m-fix', '2040-05-20', 3, { replaces: { memory: 'm-notice', because: 'wrong' } })],
            records: [{ id: 'july', memory: 'm-plan', type: 'event', key: { name: 'calibration', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: {} },
                { id: 'july-off', memory: 'm-notice', type: 'event', key: { name: 'calibration', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: {},
                    kind: 'ends' }],
            expect: { entries: { 'event:calibration/2040-07-01/west room/crew': { status: 'planned', min: 1, max: 1 } } } },
        { name: 'lesson: of two replacements of one memory the mandated holds before an earlier one with no mandate', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1, { writer: 'ns-alder/person' }),
                said('m2', '2040-03-05', 2, { writer: 'ns-quay/person', replaces: { memory: 'm1', because: 'changed' } }),
                said('m3', '2040-03-07', 3, { writer: 'ns-birch/person', mandate: true, replaces: { memory: 'm1', because: 'changed' } })],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('other', 'm2', 'Arrowmill', 'headcount', '40'), fact('y', 'm3', 'Arrowmill', 'office', 'room 9')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 9'] }, earlier: ['x'] } } } },
        { name: 'lesson: an undo of a replacement holds under the type\'s common order, as under its writer\'s own', reader: 'r', day: '2040-03-20',
            memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), { ...agent('a2', 'ns-tallow/agent', '2040-03-05', 2), replaces: { memory: 'a1', because: 'changed' } },
                { ...agent('b1', 'ns-quill/agent', '2040-03-07', 3), replaces: { memory: 'a2', because: 'wrong' } }],
            records: [berth('open', 'a1', 'berth 1', 'open'), berth('shut', 'a2', 'berth 1', 'closed'), berth('other', 'b1', 'berth 2', 'open')],
            expect: { units: { 'survey_item:berth 1': { front: { status: ['open'] }, corrected: ['shut'] } } } },
        { name: 'lesson: an undo of a replacement holds by a closing grant naming both writers, the type keeping no common order', reader: 'r', day: '2040-03-20',
            granted: true, memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), { ...agent('a2', 'ns-tallow/agent', '2040-03-05', 2),
                replaces: { memory: 'a1', because: 'changed' } }, { ...agent('b1', 'ns-quill/agent', '2040-03-07', 3), replaces: { memory: 'a2', because: 'wrong' } }],
            records: [{ ...berth('open', 'a1', 'berth 1', 'open'), type: 'survey_note' }, { ...berth('shut', 'a2', 'berth 1', 'closed'), type: 'survey_note' },
                { ...berth('other', 'b1', 'berth 2', 'open'), type: 'survey_note' }],
            expect: { units: { 'survey_note:berth 1': { front: { status: ['open'] }, corrected: ['shut'] } } } },
        { name: 'lesson: a replacement as changed with no mandate leaves what the replaced statement proves: it challenges it', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2), said('m3', '2040-03-04', 3, { writer: 'ns-quay/person', replaces: { memory: 'm2', because: 'changed' } })],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('y', 'm2', 'Arrowmill', 'office', 'room 9', { kind: 'changes' }),
                fact('other', 'm3', 'Arrowmill', 'headcount', '40')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 9'] }, earlier: ['x'], challenged: ['y'] } } } },
        { name: 'lesson: an occurrence\'s end known only by its receipt ends nothing', reader: 'r', day: '2040-06-01',
            memories: [{ id: 'm-plan', writer: 'ns-harbour/person', said: false, stated: '2040-01-10', statedAttested: true, ticket: 1 }, DOC_NOTICE],
            records: [{ id: 'july', memory: 'm-plan', type: 'event', key: { name: 'calibration', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: {} },
                { id: 'july-off', memory: 'm-notice', type: 'event', key: { name: 'calibration', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: {},
                    kind: 'ends' }],
            expect: { entries: { 'event:calibration/2040-07-01/west room/crew': { status: 'planned', min: 1, max: 1 } } } },
        { name: 'lesson: an occurrence a cancellation ended holds again where a statement attested after the cancellation says it takes place', reader: 'r',
            day: '2040-06-01', memories: [PLAN, said('m-off', '2040-05-10', 2), said('m-on', '2040-05-20', 3)],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), calibration('july-on', 'm-on', 'changes')],
            expect: { entries: { [JULY]: { status: 'planned', min: 1, max: 2 } } } },
        { name: 'lesson: an occurrence a cancellation ended stays ended at a day before a statement says it takes place', reader: 'r', day: '2040-05-15',
            memories: [PLAN, said('m-off', '2040-05-10', 2), said('m-on', '2040-05-20', 3)],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), calibration('july-on', 'm-on', 'changes')],
            expect: { entries: { [JULY]: { status: 'ended', min: 1, max: 2 } } } },
        { name: 'lesson: an occurrence\'s cancellation replaced as changed by a memory saying it takes place ends it no longer', reader: 'r', day: '2040-06-01',
            memories: [PLAN, said('m-off', '2040-05-10', 2), said('m-on', '2040-05-20', 3, { replaces: { memory: 'm-off', because: 'changed' } })],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), calibration('july-on', 'm-on')],
            expect: { entries: { [JULY]: { status: 'planned', min: 1, max: 2 } } } },
        { name: 'lesson: an occurrence\'s cancellation replaced as changed on the day it was stated ends nothing', reader: 'r', day: '2040-06-01',
            memories: [PLAN, said('m-off', '2040-05-10', 2), said('m-on', '2040-05-10', 3, { replaces: { memory: 'm-off', because: 'changed' } })],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), calibration('july-on', 'm-on')],
            expect: { entries: { [JULY]: { status: 'planned', min: 1, max: 2 } } } },
        { name: 'lesson: an occurrence\'s cancellation replaced as changed after its day by a memory saying nothing of it still ends it', reader: 'r',
            day: '2040-06-01', memories: [PLAN, said('m-off', '2040-05-10', 2), said('m-memo', '2040-05-15', 3, { replaces: { memory: 'm-off', because: 'changed' } })],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), fact('other', 'm-memo', 'Arrowmill', 'headcount', '40')],
            expect: { entries: { [JULY]: { status: 'ended', min: 1, max: 1 } } } },
        { name: 'lesson: an occurrence\'s cancellation ends it again once what said it takes place is replaced as changed by a memory saying nothing of it',
            reader: 'r', day: '2040-06-01', memories: [PLAN, said('m-off', '2040-05-10', 2), said('m-on', '2040-05-20', 3),
                said('m-memo', '2040-05-25', 4, { replaces: { memory: 'm-on', because: 'changed' } })],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), calibration('july-on', 'm-on', 'changes'),
                fact('other', 'm-memo', 'Arrowmill', 'headcount', '40')],
            expect: { entries: { [JULY]: { status: 'ended', min: 1, max: 2 } } } },
        { name: 'lesson: an occurrence\'s cancellation stands against a statement saying it takes place that a memory replaced as wrong', reader: 'r',
            day: '2040-06-01', memories: [PLAN, said('m-off', '2040-05-10', 2), said('m-on', '2040-05-20', 3),
                said('m-memo', '2040-05-25', 4, { replaces: { memory: 'm-on', because: 'wrong' } })],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), calibration('july-on', 'm-on', 'changes'),
                fact('other', 'm-memo', 'Arrowmill', 'headcount', '40')],
            expect: { entries: { [JULY]: { status: 'ended', min: 1, max: 1 } } } },
        { name: 'lesson: an occurrence\'s cancellation stands against a document known only by its receipt after it that says it takes place', reader: 'r',
            day: '2040-06-01', memories: [PLAN, said('m-off', '2040-05-10', 2),
                { id: 'm-copy', writer: 'ns-harbour/person', said: false, stated: '2040-05-20', statedAttested: false, ticket: 3 }],
            records: [calibration('july', 'm-plan'), calibration('july-off', 'm-off', 'ends'), calibration('july-copy', 'm-copy')],
            expect: { entries: { [JULY]: { status: 'ended', min: 1, max: 2 } } } },
        { name: 'lesson: an occurrence\'s cancellation stands against a statement of the same day saying it takes place: only a later one says it again',
            reader: 'r', day: '2040-06-01', memories: [PLAN, said('m-on', '2040-05-10', 2), said('m-off', '2040-05-10', 3)],
            records: [calibration('july', 'm-plan'), calibration('july-on', 'm-on', 'changes'), calibration('july-off', 'm-off', 'ends')],
            expect: { entries: { [JULY]: { status: 'ended', min: 1, max: 2 } } } },
        { name: 'lesson: an occurrence\'s statement whose memory its writer replaced as wrong stands corrected by the replacing memory, the occurrence held by the others',
            reader: 'r', day: '2040-08-01',
            memories: [PLAN, said('m-copy', '2040-02-10', 2, { text: 'The calibration is on 1 July in the west room.' }),
                said('m-fix', '2040-03-01', 3, { text: 'The note on the calibration was wrong.', replaces: { memory: 'm-copy', because: 'wrong' } })],
            records: [calibration('july', 'm-plan'), calibration('july-copy', 'm-copy')],
            expect: { entries: { [JULY]: { status: 'held', min: 1, max: 1 } }, units: { [JULY]: { corrected: ['july-copy'] } },
                search: { 'm-copy': { displacedBy: 'm-fix', now: 'The note on the calibration was wrong.' } } } },
        { name: 'lesson: an occurrence\'s statement whose memory its writer replaced as changed stands earlier from the replacing memory\'s day, the occurrence held by the others',
            reader: 'r', day: '2040-08-01',
            memories: [PLAN, said('m-copy', '2040-02-10', 2, { text: 'The calibration is on 1 July in the west room.' }),
                said('m-new', '2040-03-01', 3, { text: 'The workshop moved its stores.', replaces: { memory: 'm-copy', because: 'changed' } })],
            records: [calibration('july', 'm-plan'), calibration('july-copy', 'm-copy')],
            expect: { entries: { [JULY]: { status: 'held', min: 1, max: 2 } }, units: { [JULY]: { earlier: ['july-copy'] } },
                search: { 'm-copy': { displacedBy: 'm-new', now: 'The workshop moved its stores.' } } } },
        { name: 'lesson: an occurrence\'s statement replaced as changed stands until the replacing memory\'s day', reader: 'r', day: '2040-02-20',
            memories: [PLAN, said('m-copy', '2040-02-10', 2), said('m-new', '2040-03-01', 3, { replaces: { memory: 'm-copy', because: 'changed' } })],
            records: [calibration('july', 'm-plan'), calibration('july-copy', 'm-copy')],
            expect: { entries: { [JULY]: { status: 'planned', min: 1, max: 2 } }, units: { [JULY]: { earlier: [] } } } },
        { name: 'lesson: an occurrence\'s statement its writer replaced as changed no longer stands against another writer\'s end', reader: 'r', day: '2040-06-01',
            memories: [PLAN, agent('b1', 'ns-quill/agent', '2040-02-10', 2), replacing('b2', 'ns-quill/agent', 3, 'b1'), said('m-off', '2040-05-10', 4)],
            records: [calibration('july', 'm-plan'), calibration('july-b', 'b1'), calibration('july-off', 'm-off', 'ends')],
            expect: { entries: { [JULY]: { status: 'ended', min: 1, max: 2, challenged: false } } } },
        { name: 'lesson: the mandate of a replacement as changed: its writer\'s, an administrator\'s or a common order\'s takes the statement past; none challenges it',
            reader: 'r', day: '2040-03-10',
            memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), replacing('a2', 'ns-tallow/agent', 2, 'a1'), agent('a3', 'ns-tallow/agent', '2040-03-01', 3),
                replacing('p1', 'ns-harbour/person', 4, 'a3', { mandate: true }), agent('a4', 'ns-tallow/agent', '2040-03-01', 5), replacing('q1', 'ns-quill/agent', 6, 'a4'),
                agent('a5', 'ns-tallow/agent', '2040-03-01', 7), replacing('q2', 'ns-quill/agent', 8, 'a5')],
            records: [note('w1', 'a1', 'berth 1'), note('w2', 'a3', 'berth 2'), berth('w3', 'a4', 'berth 3', 'open'), note('w4', 'a5', 'berth 4')],
            expect: { units: { 'survey_note:berth 1': { front: {}, ended: ['status'] }, 'survey_note:berth 2': { front: {}, ended: ['status'] },
                'survey_item:berth 3': { front: {}, ended: ['status'] }, 'survey_note:berth 4': { front: { status: ['open'] }, challenged: ['w4'] } } } },
        { name: 'lesson: the mandate of a replacement as changed: a closing grant of the type naming both writers takes the statement past, one naming one only challenges it',
            reader: 'r', day: '2040-03-10', granted: true,
            memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), replacing('q1', 'ns-quill/agent', 2, 'a1'), said('m1', '2040-03-01', 3),
                replacing('q2', 'ns-quill/agent', 4, 'm1')],
            records: [note('w5', 'a1', 'berth 5'), note('w6', 'm1', 'berth 6')],
            expect: { units: { 'survey_note:berth 5': { front: {}, ended: ['status'] }, 'survey_note:berth 6': { front: { status: ['open'] }, challenged: ['w6'] } } } },
        { name: 'lesson: the mandate of a replacement as changed: a closing grant of the replaced memory\'s Space naming both writers takes the statement past',
            reader: 'r', day: '2040-03-10', granted: [SPACE_SCOPE],
            memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), replacing('q1', 'ns-quill/agent', 2, 'a1')], records: [note('w7', 'a1', 'berth 7')],
            expect: { units: { 'survey_note:berth 7': { front: {}, ended: ['status'] } } } },
        { name: 'lesson: the mandate of a replacement as changed: a closing grant of another type gives none, the statement challenged', reader: 'r',
            day: '2040-03-10', granted: ['survey_item'],
            memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), replacing('q1', 'ns-quill/agent', 2, 'a1')], records: [note('w8', 'a1', 'berth 8')],
            expect: { units: { 'survey_note:berth 8': { front: { status: ['open'] }, challenged: ['w8'] } } } },
        { name: 'lesson: a statement its source\'s later word closes names that word\'s memory as its closer, which displaces its row', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1, { text: 'The office is room 4.' }), said('m2', '2040-03-05', 2, { text: 'The office moved to room 9.' })],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('y', 'm2', 'Arrowmill', 'office', 'room 9')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 9'] }, earlier: ['x'] } },
                search: { m1: { displacedBy: 'm2', now: 'The office moved to room 9.' }, m2: { displacedBy: null, now: null } } } },
        { name: 'lesson: a later word closes what came before it until its own replacement as changed takes it past', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2),
                said('m3', '2040-03-10', 3, { writer: 'ns-birch/person', mandate: true, replaces: { memory: 'm2', because: 'changed' } })],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('y', 'm2', 'Arrowmill', 'office', 'room 9'), fact('z', 'm3', 'Arrowmill', 'office', 'room 7')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 7'] }, earlier: ['x', 'y'] } } } },
        { name: 'lesson: an end no proof orders against the value in front stands beside it, undecided', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), DOC_NOTICE],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('x-ended', 'm-notice', 'Arrowmill', 'office', '', { kind: 'ends', ended: ['value'] })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, ended: ['value'], endUndecided: ['value'], earlier: [] } } } },
        { name: 'lesson: an end known only by its receipt stands beside nothing a change attested after its receipt starts: the change orders it', reader: 'r',
            day: '2040-03-20', memories: [DOC_NOTICE, said('m2', '2040-03-10', 3)],
            records: [fact('x-ended', 'm-notice', 'Arrowmill', 'office', '', { kind: 'ends', ended: ['value'] }), fact('x', 'm2', 'Arrowmill', 'office', 'room 4', { kind: 'changes' })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, ended: [], endUndecided: [] } } } },
        { name: 'lesson: an end of the whole state known only by its receipt stands beside nothing a claim attested after its receipt states', reader: 'r',
            day: '2040-03-20', memories: [DOC_NOTICE, said('m2', '2040-03-10', 3)],
            records: [fact('gone', 'm-notice', 'Arrowmill', 'office', '', { kind: 'ends', values: {} }), fact('x', 'm2', 'Arrowmill', 'office', 'room 4')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, ended: [], endUndecided: [] } } } },
        { name: 'lesson: an end known only by its receipt stands beside no value a statement attests after it, though another statement of it is known by its receipt',
            reader: 'r', day: '2040-03-20',
            memories: [DOC_NOTICE, said('m2', '2040-03-10', 3), { id: 'm-letter', writer: 'ns-harbour/person', said: false, stated: '2040-03-12', statedAttested: false, ticket: 4 }],
            records: [fact('x-ended', 'm-notice', 'Arrowmill', 'office', '', { kind: 'ends', ended: ['value'] }), fact('x', 'm2', 'Arrowmill', 'office', 'room 4'),
                fact('x-letter', 'm-letter', 'Arrowmill', 'office', 'room 4')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, ended: [], endUndecided: [] } } } },
        { name: 'lesson: an end known only by its receipt stands beside the values in front undecided where one of them has no start attested after it', reader: 'r',
            day: '2040-03-20',
            memories: [DOC_NOTICE, said('m2', '2040-03-10', 3), { id: 'm-letter', writer: 'ns-harbour/person', said: false, stated: '2040-03-12', statedAttested: false, ticket: 4 }],
            records: [fact('x-ended', 'm-notice', 'Arrowmill', 'office', '', { kind: 'ends', ended: ['value'] }), fact('x', 'm2', 'Arrowmill', 'office', 'room 4'),
                fact('x-letter', 'm-letter', 'Arrowmill', 'office', 'room 9')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 9', 'room 4'] }, ended: ['value'], endUndecided: ['value'] } } } },
        { name: 'lesson: an end received the day a change is attested stands beside it undecided: one day orders neither', reader: 'r', day: '2040-03-20',
            memories: [DOC_NOTICE, said('m2', '2040-03-05', 3)],
            records: [fact('x-ended', 'm-notice', 'Arrowmill', 'office', '', { kind: 'ends', ended: ['value'] }), fact('x', 'm2', 'Arrowmill', 'office', 'room 4', { kind: 'changes' })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, ended: ['value'], endUndecided: ['value'] } } } },
        { name: 'lesson: a field an end closes and another an end stands beside undecided are both named ended, each with its day', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), DOC_NOTICE, said('m2', '2040-03-08', 3)],
            records: [{ id: 'b', memory: 'm1', type: 'survey_note', key: { berth: 'berth 1' }, values: { status: 'open', finding: 'silt' } },
                { id: 'b-silt-off', memory: 'm-notice', type: 'survey_note', key: { berth: 'berth 1' }, values: { finding: '' }, kind: 'ends', ended: ['finding'] },
                { id: 'b-shut', memory: 'm2', type: 'survey_note', key: { berth: 'berth 1' }, values: { status: '' }, kind: 'ends', ended: ['status'] }],
            expect: { units: { 'survey_note:berth 1': { front: { finding: ['silt'] }, ended: ['status', 'finding'], endUndecided: ['finding'] } } } },
        { name: 'lesson: a value a report covering a period states shows its day as a bound where the report\'s day is only its receipt', reader: 'r',
            day: '2040-03-20', memories: [{ id: 'm-report', writer: 'ns-harbour/person', said: false, stated: '2040-03-05', statedAttested: false, ticket: 1,
                covers: ['2040-02-01', '2040-03-01'] }, said('m1', '2040-03-10', 2)],
            records: [fact('x', 'm-report', 'Arrowmill', 'office', 'room 4'), fact('y', 'm1', 'Arrowmill', 'headcount', '40')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, boundDays: ['room 4'] },
                'organization_fact:Arrowmill/headcount': { front: { value: ['40'] }, boundDays: [] } } } },
        { name: 'lesson: a statement known only by its receipt holds in a window from its receipt on, not before', reader: 'r', day: '2040-03-20',
            window: ['2000-01-01', '2000-06-01'], memories: [DOC_NOTICE], records: [fact('x', 'm-notice', 'Arrowmill', 'office', 'room 4')],
            expect: { heldIn: [], units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] } } } } },
        { name: 'lesson: a correction holds from where what it corrected began, not to where that one\'s own period ended', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
            records: [fact('y', 'm1', 'Arrowmill', 'office', 'room 9', { period: ['2040-03-01', '2040-03-10'] }),
                fact('c', 'm2', 'Arrowmill', 'office', 'room 4', { kind: 'corrects', wrong: { value: 'room 9' } })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, corrected: ['y'] } } } },
        { name: 'lesson: the front counts its sources: two statements its one writer said are one source', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 4'), fact('y', 'm2', 'Arrowmill', 'office', 'room 4')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, sources: 1 } } } },
        { name: 'lesson: a correction of a correction holds: the change both found wrong proves what holds after the last, which it does not close', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-03', 2), said('m3', '2040-03-05', 3), said('m4', '2040-03-07', 4)],
            records: [fact('a', 'm1', 'Arrowmill', 'office', 'room 1'), fact('b', 'm2', 'Arrowmill', 'office', 'room 2', { kind: 'changes' }),
                fact('ca', 'm3', 'Arrowmill', 'office', 'room 1', { kind: 'corrects' }), fact('cc', 'm4', 'Arrowmill', 'office', 'room 3', { kind: 'corrects' })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 3'] }, saidBy: { 'room 3': [['cc'], undefined] }, corrected: ['b', 'ca'] } } } },
        { name: 'lesson: a change replaced as wrong proves the value a correction of its replacement holds, and closes no earlier statement of that value', reader: 'r',
            day: '2040-04-01', memories: [said('m0', '2040-03-01', 1), said('m1', '2040-03-03', 2), said('m2', '2040-03-05', 3, { replaces: { memory: 'm1', because: 'wrong' } }),
                said('m3', '2040-03-07', 4)],
            records: [fact('w', 'm0', 'Arrowmill', 'office', 'room 1'), fact('x', 'm1', 'Arrowmill', 'office', 'room 2', { kind: 'changes' }),
                fact('y', 'm2', 'Arrowmill', 'office', 'room 3'), fact('c', 'm3', 'Arrowmill', 'office', 'room 1', { kind: 'corrects', wrong: { value: 'room 3' } })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 1'] }, saidBy: { 'room 1': [['c', 'w'], undefined] }, corrected: ['x', 'y'] } } } },
        { name: 'lesson: two corrections naming each other\'s value wrong leave the last one\'s right value in front', reader: 'r', day: '2040-04-01',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-03', 2), said('m3', '2040-03-05', 3), said('m4', '2040-03-07', 4)],
            records: [fact('nine', 'm1', 'Arrowmill', 'office', 'room 9'), fact('moved', 'm2', 'Arrowmill', 'office', 'room 4', { kind: 'changes' }),
                fact('back', 'm3', 'Arrowmill', 'office', 'room 9', { kind: 'corrects', wrong: { value: 'room 4' } }),
                fact('again', 'm4', 'Arrowmill', 'office', 'room 4', { kind: 'corrects', wrong: { value: 'room 9' } })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 4'] }, saidBy: { 'room 4': [['again'], undefined] }, corrected: ['back', 'moved'] } } } },
        { name: 'lesson: a correction\'s right value is closed by its source\'s later word, as any statement of the source is', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2), said('m3', '2040-03-10', 3)],
            records: [fact('five', 'm1', 'Arrowmill', 'budget', '5k'), fact('six', 'm2', 'Arrowmill', 'budget', '6k', { kind: 'corrects', wrong: { value: '5k' } }),
                fact('seven', 'm3', 'Arrowmill', 'budget', '7k')],
            expect: { units: { 'organization_fact:Arrowmill/budget': { front: { value: ['7k'] }, corrected: ['five'], earlier: ['six'] } } } },
        { name: 'lesson: a correction finds wrong nothing stated after it: a later replacement of its wrong value holds', reader: 'r', day: '2040-03-20',
            memories: [said('m0', '2040-03-01', 1), said('m1', '2040-03-05', 2), said('m2', '2040-03-09', 3, { replaces: { memory: 'm0', because: 'wrong' } })],
            records: [fact('x', 'm0', 'Arrowmill', 'office', 'room 2'), fact('c', 'm1', 'Arrowmill', 'office', 'room 2', { kind: 'corrects', wrong: { value: 'room 3' } }),
                fact('y', 'm2', 'Arrowmill', 'office', 'room 3')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 3'] }, corrected: ['x'], unplaced: ['c'] } } } },
        { name: 'lesson: a correction naming no wrong value finds wrong nothing stated after it: a later replacement of what it held to holds', reader: 'r',
            day: '2040-03-20', memories: [said('m0', '2040-03-01', 1), said('m1', '2040-03-05', 2), said('m2', '2040-03-09', 3, { replaces: { memory: 'm0', because: 'wrong' } })],
            records: [fact('x', 'm0', 'Arrowmill', 'office', 'room 2'), fact('c', 'm1', 'Arrowmill', 'office', 'room 2', { kind: 'corrects' }),
                fact('y', 'm2', 'Arrowmill', 'office', 'room 3')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 3'] }, corrected: ['x'], earlier: ['c'] } } } },
        { name: 'lesson: a correction finds wrong the value its own memory states beside it, wherever in the memory either stands', reader: 'r', day: '2040-03-20',
            memories: [said('m1', '2040-03-01', 1)],
            records: [fact('x', 'm1', 'Arrowmill', 'office', 'room 2'), fact('c', 'm1', 'Arrowmill', 'office', 'room 3', { kind: 'corrects', wrong: { value: 'room 2' }, place: 'body' })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 3'] }, corrected: ['x'] } } } },
        { name: 'lesson: a correction of a statement holding a wrong one\'s place holds from that statement\'s own word, not from the place it took', reader: 'r',
            day: '2040-04-01', memories: [said('m0', '2040-03-01', 1), said('m1', '2040-03-03', 2), said('m2', '2040-03-05', 3),
                said('m3', '2040-03-07', 4, { replaces: { memory: 'm0', because: 'wrong' } }), said('m4', '2040-03-09', 5)],
            records: [fact('b', 'm0', 'Arrowmill', 'office', 'room B', { kind: 'changes' }), fact('c1', 'm1', 'Arrowmill', 'office', 'room C', { kind: 'corrects', wrong: { value: 'room B' } }),
                fact('a', 'm2', 'Arrowmill', 'office', 'room A', { kind: 'changes' }), fact('a2', 'm3', 'Arrowmill', 'office', 'room A'),
                fact('c2', 'm4', 'Arrowmill', 'office', 'room C', { kind: 'corrects', wrong: { value: 'room A' } })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room C'] }, saidBy: { 'room C': [['c2'], undefined] }, corrected: ['a2', 'b'],
                unplaced: ['c1'] } } } },
        { name: 'lesson: two writers\' values of one unit stand beside each other: each row carries the other, undecided, with its document', reader: 'r',
            day: '2040-04-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-quill/agent', '2040-03-05', 2)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in the west wing.', 'The Quay office is in the east wing.'][i] })),
            records: [fact('w', 'm1', 'Quay', 'office', 'west wing'), fact('e', 'm2', 'Quay', 'office', 'east wing')],
            expect: { units: { 'organization_fact:Quay/office': { front: { value: ['east wing', 'west wing'] } } },
                beside: { m1: [['undecided', 'm2', 'east wing']], m2: [['undecided', 'm1', 'west wing']] } } },
        { name: 'lesson: another writer\'s end with no mandate closes nothing: the row it would end carries it as its challenge, and its row what it challenges', reader: 'r',
            day: '2040-04-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-quill/agent', '2040-03-05', 2)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 4.', 'The Quay office is closed.'][i] })),
            records: [fact('r4', 'm1', 'Quay', 'office', 'room 4'), { id: 'shut', memory: 'm2', type: 'organization_fact', key: { organization: 'Quay', attribute: 'office' },
                values: {}, kind: 'ends', ended: ['value'] }],
            expect: { units: { 'organization_fact:Quay/office': { front: { value: ['room 4'] }, challenged: ['r4'] } },
                beside: { m1: [['challenged', 'm2', null]], m2: [['challenges', 'm1', 'room 4']] } } },
        { name: 'lesson: two writes\' amounts of one unit stand beside each other not compared: each row carries the other so', reader: 'r', day: '2040-04-01',
            memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-quill/agent', '2040-03-05', 2)].map((m, i) =>
                ({ ...m, text: `The Quay berth fee is [AMOUNT_quay${i + 1}_1].` })),
            records: [fact('a', 'm1', 'Quay', 'berth fee', '[AMOUNT_quay1_1]'), fact('b', 'm2', 'Quay', 'berth fee', '[AMOUNT_quay2_1]')],
            expect: { units: { 'organization_fact:Quay/berth fee': { front: { value: ['[AMOUNT_quay2_1]', '[AMOUNT_quay1_1]'] }, notCompared: true } },
                beside: { m1: [['not_compared', 'm2', '[AMOUNT_quay2_1]']], m2: [['not_compared', 'm1', '[AMOUNT_quay1_1]']] } } },
        { name: 'lesson: a row of a search that finds not its rival carries it all the same, from its unit\'s front: a read of one writer\'s rows', reader: 'r',
            day: '2040-04-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-quill/agent', '2040-03-05', 2)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in the west wing.', 'The Quay office is in the east wing.'][i] })),
            records: [fact('w', 'm1', 'Quay', 'office', 'west wing'), fact('e', 'm2', 'Quay', 'office', 'east wing')],
            expect: { beside: { m1: [['undecided', 'm2', 'east wing']] }, besideWriters: ['ns-tallow/agent'] } },
        { name: 'lesson: two writers\' values in Greek stand beside each other, each row carrying the other', reader: 'r', day: '2040-04-01',
            memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-quill/agent', '2040-03-05', 2)].map((m, i) =>
                ({ ...m, text: ['Το γραφείο είναι στην αίθουσα 4.', 'Το γραφείο είναι στην αίθουσα 9.'][i] })),
            records: [fact('a4', 'm1', 'Λιμάνι', 'γραφείο', 'αίθουσα 4'), fact('a9', 'm2', 'Λιμάνι', 'γραφείο', 'αίθουσα 9')],
            expect: { beside: { m1: [['undecided', 'm2', 'αίθουσα 9']], m2: [['undecided', 'm1', 'αίθουσα 4']] } } },
        // @lesson -- red with a displaced row's beside read off its own records alone (storeReads.ts, displacementsOf's `beside`, its branch
        // of `current`): the statement that displaces it read as what holds, the other value in front beside it nowhere.
        { name: 'lesson: a row displaced by a change that stands in front beside the value of another writer carries that value beside what displaces it',
            reader: 'r', day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-tallow/agent', '2040-03-05', 2),
                agent('m3', 'ns-quill/agent', '2040-03-06', 3)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 2.', 'The Quay office moved to room 4.', 'The Quay office is in room 9.'][i] })),
            records: [fact('r2', 'm1', 'Quay', 'office', 'room 2'), fact('r4', 'm2', 'Quay', 'office', 'room 4', { kind: 'changes' }), fact('r9', 'm3', 'Quay', 'office', 'room 9')],
            expect: { units: { 'organization_fact:Quay/office': { front: { value: ['room 9', 'room 4'] } } },
                search: { m1: { displacedBy: 'm2', now: 'The Quay office moved to room 4.' }, m2: { displacedBy: null, now: null } },
                beside: { m1: [['undecided', 'm3', 'room 9']], m2: [['undecided', 'm3', 'room 9']], m3: [['undecided', 'm2', 'room 4']] } } },
        // @lesson -- red with what stands beside a displaced row read off another link of its chain than the last (storeReads.ts,
        // displacementsOf's `current`): a row two changes displaced carried nothing of the rival of what holds now.
        { name: 'lesson: a row displaced through a chain carries what stands beside the chain\'s last statement, which holds now, none of an earlier link\'s',
            reader: 'r', day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-tallow/agent', '2040-03-05', 2),
                agent('m3', 'ns-tallow/agent', '2040-03-07', 3), agent('m4', 'ns-quill/agent', '2040-03-08', 4)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 2.', 'The Quay office moved to room 4.', 'The Quay office moved again, to room 6.', 'The Quay office is in room 9.'][i] })),
            records: [fact('r2', 'm1', 'Quay', 'office', 'room 2'), fact('r4', 'm2', 'Quay', 'office', 'room 4', { kind: 'changes' }),
                fact('r6', 'm3', 'Quay', 'office', 'room 6', { kind: 'changes' }), fact('r9', 'm4', 'Quay', 'office', 'room 9')],
            expect: { units: { 'organization_fact:Quay/office': { front: { value: ['room 9', 'room 6'] } } },
                search: { m1: { displacedBy: 'm3', now: 'The Quay office moved again, to room 6.' }, m2: { displacedBy: 'm3', now: 'The Quay office moved again, to room 6.' } },
                beside: { m1: [['undecided', 'm4', 'room 9']], m2: [['undecided', 'm4', 'room 9']], m3: [['undecided', 'm4', 'room 9']], m4: [['undecided', 'm3', 'room 6']] } } },
        { name: 'lesson: a row displaced in Greek by a change that stands in front beside the value of another writer carries that value beside what displaces it',
            reader: 'r', day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-tallow/agent', '2040-03-05', 2),
                agent('m3', 'ns-quill/agent', '2040-03-06', 3)].map((m, i) =>
                ({ ...m, text: ['Το γραφείο είναι στην αίθουσα 2.', 'Το γραφείο μετακόμισε στην αίθουσα 4.', 'Το γραφείο είναι στην αίθουσα 9.'][i] })),
            records: [fact('a2', 'm1', 'Λιμάνι', 'γραφείο', 'αίθουσα 2'), fact('a4', 'm2', 'Λιμάνι', 'γραφείο', 'αίθουσα 4', { kind: 'changes' }),
                fact('a9', 'm3', 'Λιμάνι', 'γραφείο', 'αίθουσα 9')],
            expect: { search: { m1: { displacedBy: 'm2', now: 'Το γραφείο μετακόμισε στην αίθουσα 4.' } },
                beside: { m1: [['undecided', 'm3', 'αίθουσα 9']], m2: [['undecided', 'm3', 'αίθουσα 9']], m3: [['undecided', 'm2', 'αίθουσα 4']] } } },
        // @lesson -- red with what stands beside a replacing memory read off a record of it alone (storeReads.ts, displacementsOf's `beside`,
        // `c.by_record IS NULL`): a passage of no record its memory replaced carries nothing beside the replacing statement in front.
        { name: 'lesson: a passage of no record that a memory replaces carries what stands beside the statement of that memory in front', reader: 'r',
            day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), replacing('m2', 'ns-tallow/agent', 2, 'm1'),
                agent('m3', 'ns-quill/agent', '2040-03-06', 3)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 2.', 'The Quay office moved to room 4.', 'The Quay office is in room 9.'][i] })),
            records: [fact('r4', 'm2', 'Quay', 'office', 'room 4'), fact('r9', 'm3', 'Quay', 'office', 'room 9')],
            expect: { search: { m1: { displacedBy: 'm2', now: 'The Quay office moved to room 4.' } },
                beside: { m1: [['undecided', 'm3', 'room 9']], m2: [['undecided', 'm3', 'room 9']], m3: [['undecided', 'm2', 'room 4']] } } },
        // @lesson -- red with what stands beside every record of a replacing memory carried beside a row its memory replaced (storeReads.ts,
        // displacementsOf's `beside`, the row's own units): the rival of another unit of that memory read as one of the row's.
        { name: 'lesson: a row a memory replaced carries what stands beside that memory\'s statements in the row\'s own units alone, none of another unit\'s',
            reader: 'r', day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), replacing('m2', 'ns-tallow/agent', 2, 'm1'),
                agent('m3', 'ns-quill/agent', '2040-03-06', 3)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 2.', 'The Quay ferry leaves at dawn.', 'The Quay ferry leaves at dusk.'][i] })),
            records: [fact('r2', 'm1', 'Quay', 'office', 'room 2'), fact('f1', 'm2', 'Quay', 'ferry', 'dawn'), fact('f2', 'm3', 'Quay', 'ferry', 'dusk')],
            expect: { search: { m1: { displacedBy: 'm2', now: 'The Quay ferry leaves at dawn.' } },
                beside: { m1: [], m2: [['undecided', 'm3', 'dusk']], m3: [['undecided', 'm2', 'dawn']] } } },
        // @lesson -- red with what stands beside a replacing memory's statement taken from no unit of the row (storeReads.ts, displacementsOf's
        // `beside`, the row's own units): the rival of the row's own unit, beside the memory's statement of it, lost.
        { name: 'lesson: a row a memory replaced as wrong carries what stands beside that memory\'s statement of the row\'s own unit',
            reader: 'r', day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1),
                replacing('m2', 'ns-tallow/agent', 2, 'm1', { replaces: { memory: 'm1', because: 'wrong' } }), agent('m3', 'ns-quill/agent', '2040-03-06', 3)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 2.', 'The Quay office is in room 4.', 'The Quay office is in room 9.'][i] })),
            records: [fact('r2', 'm1', 'Quay', 'office', 'room 2'), fact('r4', 'm2', 'Quay', 'office', 'room 4'), fact('r9', 'm3', 'Quay', 'office', 'room 9')],
            expect: { search: { m1: { displacedBy: 'm2', now: 'The Quay office is in room 4.' } },
                beside: { m1: [['undecided', 'm3', 'room 9']], m2: [['undecided', 'm3', 'room 9']], m3: [['undecided', 'm2', 'room 4']] } } },
        // @lesson -- red with what stands beside every statement of the document that displaces a row carried (storeReads.ts, displacementsOf's
        // `beside`, `h.memory_id = c.by_record`): the rival of another unit of that document read as one of the row's own unit.
        { name: 'lesson: a displaced row carries what stands beside the statement that displaces it alone, none of what stands beside another statement of its document',
            reader: 'r', day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), agent('m2', 'ns-tallow/agent', '2040-03-05', 2),
                agent('m3', 'ns-quill/agent', '2040-03-06', 3)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 2.', 'The Quay office moved to room 4; its phone is 4400.', 'The Quay office is in room 9; its phone is 9900.'][i] })),
            records: [fact('r2', 'm1', 'Quay', 'office', 'room 2'), fact('r4', 'm2', 'Quay', 'office', 'room 4', { kind: 'changes' }), fact('p4', 'm2', 'Quay', 'phone', '4400'),
                fact('r9', 'm3', 'Quay', 'office', 'room 9'), fact('p9', 'm3', 'Quay', 'phone', '9900')],
            expect: { beside: { m1: [['undecided', 'm3', 'room 9']], m2: [['undecided', 'm3', '9900'], ['undecided', 'm3', 'room 9']],
                m3: [['undecided', 'm2', '4400'], ['undecided', 'm2', 'room 4']] } } },
        // @lesson -- red with what stands beside a row read as many times as it stands beside the records of what displaces it (storeReads.ts,
        // displacementsOf's `beside`, its UNION): one value beside a replacing memory's two statements of it carried twice.
        { name: 'lesson: a passage of no record a memory replaces carries each value beside the replacing statement once, though two records of that memory state it',
            reader: 'r', day: '2040-06-01', memories: [agent('m1', 'ns-tallow/agent', '2040-03-01', 1), { ...replacing('m2', 'ns-tallow/agent', 2, 'm1'), body: 'Room 4 it is.' },
                agent('m3', 'ns-quill/agent', '2040-03-06', 3)].map((m, i) =>
                ({ ...m, text: ['The Quay office is in room 2.', 'The Quay office moved to room 4.', 'The Quay office is in room 9.'][i] })),
            records: [fact('r4', 'm2', 'Quay', 'office', 'room 4'), fact('r4b', 'm2', 'Quay', 'office', 'room 4', { place: 'body' }), fact('r9', 'm3', 'Quay', 'office', 'room 9')],
            expect: { beside: { m1: [['undecided', 'm3', 'room 9']], m2: [['undecided', 'm3', 'room 9']], m3: [['undecided', 'm2', 'room 4']] } } },
        { name: 'lesson: a correction whose memory replaces the corrected one as wrong takes its place, the value it names wrong resolved there', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'store', 'bay 3'), fact('c', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 3' } })],
            expect: { since: { 'organization_fact:Saltmarsh/store': '2040-03-01' }, units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 5'] },
                corrected: ['x'], unplaced: [] } } } },
        { name: 'lesson: a correction whose memory replaces another write\'s amount as wrong takes its place whatever amount it names wrong, the two writes\' amounts never compared',
            reader: 'r', day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'berth fee', '[AMOUNT_salt1_1]'),
                fact('c', 'm2', 'Saltmarsh', 'berth fee', '[AMOUNT_salt2_1]', { kind: 'corrects', wrong: { value: '[AMOUNT_salt2_2]' } })],
            expect: { units: { 'organization_fact:Saltmarsh/berth fee': { front: { value: ['[AMOUNT_salt2_1]'] }, corrected: ['x'], unplaced: [], notCompared: false } } } },
        { name: 'lesson: an attested change its correction replaces as wrong proves the correction\'s value on its day, which closes the value before it', reader: 'r',
            day: '2040-04-01', memories: [said('m0', '2040-02-01', 1), said('m1', '2040-03-01', 2), said('m2', '2040-03-05', 3, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('y', 'm0', 'Saltmarsh', 'store', 'bay 1'), fact('x', 'm1', 'Saltmarsh', 'store', 'bay 3', { kind: 'changes' }),
                fact('c', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 3' } })],
            expect: { since: { 'organization_fact:Saltmarsh/store': '2040-03-01' }, units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 5'] },
                earlier: ['y'], corrected: ['x'] } } } },
        { name: 'lesson: a correction replaced as wrong by a memory that corrects its value carries what it corrected to that memory\'s correction, which closes it', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1, { text: 'The Saltmarsh store is bay 3.' }),
                said('m2', '2040-03-05', 2, { text: 'The Saltmarsh store is bay 5, not bay 3.' }),
                said('m3', '2040-03-09', 3, { text: 'The Saltmarsh store is bay 7, not bay 5.', replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'store', 'bay 3'), fact('c1', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 3' } }),
                fact('c2', 'm3', 'Saltmarsh', 'store', 'bay 7', { kind: 'corrects', wrong: { value: 'bay 5' } })],
            expect: { since: { 'organization_fact:Saltmarsh/store': '2040-03-01' }, units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 7'] },
                corrected: ['c1', 'x'], unplaced: [] } },
                search: { m1: { displacedBy: 'm3', now: 'The Saltmarsh store is bay 7, not bay 5.' }, m2: { displacedBy: 'm3', now: 'The Saltmarsh store is bay 7, not bay 5.' },
                    m3: { displacedBy: null, now: null } } } },
        { name: 'lesson: a correction replaced as wrong by a memory that states the value it named wrong corrects nothing: that value holds again, said twice', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2), said('m3', '2040-03-09', 3, { replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'store', 'bay 3'), fact('c1', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 3' } }),
                fact('s', 'm3', 'Saltmarsh', 'store', 'bay 3')],
            expect: { units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 3'] }, saidBy: { 'bay 3': [['s', 'x'], undefined] }, corrected: ['c1'] } } } },
        { name: 'lesson: what a correction replaced as wrong corrected its replacing memory corrects only with that memory\'s mandate; without it, it challenges', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1, { writer: 'ns-alder/person' }), said('m2', '2040-03-05', 2, { writer: 'ns-birch/person', mandate: true }),
                said('m3', '2040-03-09', 3, { writer: 'ns-birch/person', replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'store', 'bay 3'), fact('c1', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 3' } }),
                fact('c2', 'm3', 'Saltmarsh', 'store', 'bay 7', { kind: 'corrects', wrong: { value: 'bay 5' } })],
            expect: { units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 7', 'bay 3'] }, challenged: ['x'], corrected: ['c1'] } } } },
        { name: 'lesson: a correction finds wrong what holds at its own time, not at the earlier place its memory\'s replacement gives it', reader: 'r', day: '2042-01-01',
            memories: [said('m1', '2040-01-02', 1), said('m2', '2040-06-02', 2), said('m3', '2041-02-02', 3, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'store', 'bay 1', { period: ['2040-01-01', null] }), fact('y', 'm2', 'Saltmarsh', 'store', 'bay 3', { period: ['2040-06-01', null] }),
                fact('c', 'm3', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 3' }, period: ['2041-02-01', null] })],
            expect: { units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 5'] }, corrected: ['x', 'y'] } } } },
        { name: 'lesson: a correction its memory\'s replacement places and that finds an older value wrong holds from the earlier of the two places', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-03', 2), said('m3', '2040-03-05', 3, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'store', 'bay 3'), fact('y', 'm2', 'Saltmarsh', 'store', 'bay 4'),
                fact('c', 'm3', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 4' } })],
            expect: { since: { 'organization_fact:Saltmarsh/store': '2040-03-01' }, units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 5'] },
                corrected: ['x', 'y'] } } } },
        // @lesson -- red with a field's identities joined by their roots rather than their places (storeReads.ts, rootsIn): the same two
        // identities in either order read as one unit, its later statement closing the earlier.
        { name: 'lesson: one field naming two identities, in one order and in the other, is two units: each fills its place in the field\'s words, in Japanese written with no space',
            reader: 'r', day: '2040-03-10', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
            records: [fact('outbound', 'm1', 'Arrowmill', route('Bellcrest', 'Corvid'), '毎日'),
                fact('inbound', 'm2', 'Arrowmill', route('Corvid', 'Bellcrest'), '毎週', { kind: 'changes' })],
            expect: { count: 2, units: { [`organization_fact:Arrowmill/${route('Bellcrest', 'Corvid')}`]: { front: { value: ['毎日'] }, earlier: [] },
                [`organization_fact:Arrowmill/${route('Corvid', 'Bellcrest')}`]: { front: { value: ['毎週'] }, earlier: [] } } } },
        // @lesson -- red with a closing grant read for the closer's writer alone (unit_front.sql, a later start's closing grant): a grant
        // naming the closing agent and another, never the writer of the value it would close, read as a mandate, the close taken past that value.
        { name: 'lesson: a closing grant naming the closing agent and another, not the agent whose value it would close, gives no mandate: the close is a challenge',
            reader: 'r', day: '2040-03-10', granted: true, grantees: ['ns-quill/agent', 'ns-wren/agent'],
            memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), agent('b1', 'ns-quill/agent', '2040-03-05', 2)],
            records: [note('open', 'a1', 'berth 9'), twin(berth('shut', 'b1', 'berth 9', 'closed', 'changes'))],
            expect: { units: { 'survey_note:berth 9': { front: { status: ['closed', 'open'] }, challenged: ['open'] } } } },
        // @lesson -- red with what a gone statement proves followed past two corrections at most (unit_front.sql, the place-taker's walk):
        // the change read as proving a value a later correction found wrong, which closes the value before it.
        { name: 'lesson: a change corrected four times over, each correction finding the one before it wrong, proves the last one\'s value: the value before the change, which it does not close',
            reader: 'r', day: '2040-04-01', memories: [1, 2, 3, 4, 5, 6].map((d) => said(`m${d}`, `2040-03-0${d}`, d)),
            records: [fact('first', 'm1', 'Arrowmill', 'office', 'room 1'), fact('moved', 'm2', 'Arrowmill', 'office', 'room 2', { kind: 'changes' }),
                fact('c1', 'm3', 'Arrowmill', 'office', 'room 3', { kind: 'corrects', wrong: { value: 'room 2' } }),
                fact('c2', 'm4', 'Arrowmill', 'office', 'room 4', { kind: 'corrects', wrong: { value: 'room 3' } }),
                fact('c3', 'm5', 'Arrowmill', 'office', 'room 5', { kind: 'corrects', wrong: { value: 'room 4' } }),
                fact('c4', 'm6', 'Arrowmill', 'office', 'room 1', { kind: 'corrects', wrong: { value: 'room 5' } })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 1'] }, saidBy: { 'room 1': [['c4', 'first'], undefined] },
                corrected: ['c1', 'c2', 'c3'], counted: { corrected: 4 }, earlier: [] } } } },
        // @lesson -- red with a challenge read only after its day (unit_front.sql, the front's challenged): read on the day another agent's
        // close is attested, the value it challenges stands in front unchallenged.
        { name: 'lesson: another agent\'s close with no mandate challenges the value from the day it is attested, read that very day: in Greek as in every script',
            reader: 'r', day: '2040-03-05', memories: [agent('a1', 'ns-tallow/agent', '2040-03-01', 1), agent('b1', 'ns-quill/agent', '2040-03-05', 2)],
            records: [twin(berth('anoichto', 'a1', 'προβλήτα τρία', 'ανοιχτό')), twin(berth('kleisto', 'b1', 'προβλήτα τρία', 'κλειστό', 'changes'))],
            expect: { units: { 'survey_note:προβλήτα τρία': { front: { status: ['κλειστό', 'ανοιχτό'] }, challenged: ['anoichto'] } } } },
        // @lesson -- red with the front's next change taken from the last of its values' ends (unit_front.sql, next_change): a day after the
        // first of them is gone.
        { name: 'lesson: of two values in front, each held for its own period, the front next changes where the first of them ends, not the last', reader: 'r',
            day: '2040-06-01', memories: [said('m1', '2040-01-02', 1, { writer: 'ns-alder/person' }), said('m2', '2040-01-03', 2, { writer: 'ns-birch/person' })],
            records: [{ id: 'spring', memory: 'm1', type: 'rate', key: { item: 'mooring fee' }, values: { value: '10' }, period: ['2040-01-01', '2040-07-01'] },
                { id: 'summer', memory: 'm2', type: 'rate', key: { item: 'mooring fee' }, values: { value: '12' }, period: ['2040-01-01', '2040-09-01'] }],
            expect: { units: { 'rate:mooring fee': { front: { value: ['12', '10'] }, nextChange: '2040-07-01' } } } },
        // @lesson -- red with the undoing of replacements stopped after its second pass (unit_front.sql, replacements_held): the second memory's
        // replacement of the first held, though the third undoes the second, the first memory's statement corrected.
        { name: 'lesson: of four replacements as wrong, each of the memory before, every other one holds: the last, so not the third, so the second, so not the first, and the first memory\'s statement stands',
            reader: 'r', day: '2040-04-01',
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-02', 2, { replaces: { memory: 'm1', because: 'wrong' } }),
                said('m3', '2040-03-03', 3, { replaces: { memory: 'm2', because: 'wrong' } }), said('m4', '2040-03-04', 4, { replaces: { memory: 'm3', because: 'wrong' } }),
                said('m5', '2040-03-05', 5, { replaces: { memory: 'm4', because: 'wrong' } })],
            records: [fact('office', 'm1', 'Arrowmill', 'office', 'room 1'), fact('desk', 'm2', 'Arrowmill', 'desk', 'hall 2'),
                fact('gate', 'm3', 'Arrowmill', 'gate', 'north'), fact('lamp', 'm4', 'Arrowmill', 'lamp', 'green')],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 1'] }, corrected: [] },
                'organization_fact:Arrowmill/desk': { front: {}, corrected: ['desk'] }, 'organization_fact:Arrowmill/gate': { front: { value: ['north'] }, corrected: [] },
                'organization_fact:Arrowmill/lamp': { front: {}, corrected: ['lamp'] } } } },
        // @lesson -- red with the units of the records a read across types names formed by their key alone (storeReads.ts, unitsQuery's
        // grouping), one type's taken for both: the other's records stand nowhere, their rows displaced by nothing, record_search's unmarked.
        { name: 'lesson: two types whose keys say the same words are two units, each its own type\'s: read across types, each record stands in its own',
            reader: 'r', day: '2040-03-10',
            memories: [said('i1', '2040-03-01', 1, { text: 'The north pier item is open.' }), said('i2', '2040-03-05', 2, { text: 'The north pier item is closed.' }),
                said('n1', '2040-03-02', 3, { text: 'The north pier note reads open.' }), said('n2', '2040-03-06', 4, { text: 'The north pier note reads closed.' }),
                said('k1', '2040-03-01', 5, { text: '北の桟橋の項目は開いている。' }), said('k2', '2040-03-05', 6, { text: '北の桟橋の項目は閉じた。' }),
                said('kn1', '2040-03-02', 7, { text: '北の桟橋の記録は開いている。' }), said('kn2', '2040-03-06', 8, { text: '北の桟橋の記録は閉じた。' })],
            records: [berth('item', 'i1', 'north pier', 'open'), berth('item-closed', 'i2', 'north pier', 'closed', 'changes'),
                twin(berth('note', 'n1', 'north pier', 'open')), twin(berth('note-closed', 'n2', 'north pier', 'closed', 'changes')),
                berth('koumoku', 'k1', '北の桟橋', '開'), berth('koumoku-closed', 'k2', '北の桟橋', '閉', 'changes'),
                twin(berth('kiroku', 'kn1', '北の桟橋', '開')), twin(berth('kiroku-closed', 'kn2', '北の桟橋', '閉', 'changes'))],
            expect: { units: { 'survey_item:north pier': { front: { status: ['closed'] }, earlier: ['item'] },
                'survey_note:north pier': { front: { status: ['closed'] }, earlier: ['note'] },
                'survey_item:北の桟橋': { front: { status: ['閉'] }, earlier: ['koumoku'] }, 'survey_note:北の桟橋': { front: { status: ['閉'] }, earlier: ['kiroku'] } },
                search: { i1: { displacedBy: 'i2', now: 'The north pier item is closed.' }, i2: { displacedBy: null, now: null },
                    n1: { displacedBy: 'n2', now: 'The north pier note reads closed.' }, n2: { displacedBy: null, now: null },
                    k1: { displacedBy: 'k2', now: '北の桟橋の項目は閉じた。' }, k2: { displacedBy: null, now: null },
                    kn1: { displacedBy: 'kn2', now: '北の桟橋の記録は閉じた。' }, kn2: { displacedBy: null, now: null } } } },
        // @lesson -- red with a list's elements a set before their names are their classes' (storeReads.ts, unitFormOf): two names of one
        // class two elements, the lease its cancellation names a unit apart from the lease signed.
        { name: 'lesson: a list naming a firm under two names of its class is one unit with the list naming it once: the cancellation of the one ends the other',
            reader: 'r', day: '2040-06-01', classes: [['Kestrel Haulage', 'Kestrel Haulage Group']], memories: twoDays,
            records: [lease('signed', 'm1', ['{Kestrel Haulage}', '{Kestrel Haulage Group}']), lease('cancelled', 'm2', ['{Kestrel Haulage}'], { kind: 'ends' })],
            expect: { count: 1, entries: { 'agreement:Kestrel Haulage/berth lease/2040-05-01': { status: 'ended', min: 1, max: 1 } } } },
        // @lesson -- red with an element's names filled in an order other than their places' (storeReads.ts, unitFormOf, an element's
        // rootsIn): a sailing and the sailing back one unit, the cancellation of the one ending the other.
        { name: 'lesson: each element of a list keeps its names in their places: a sailing from one port to another and the sailing back, written in Japanese with no space, are two units, the one cancelled ending nothing of the other',
            reader: 'r', day: '2040-06-01', memories: twoDays,
            records: [sailing('outward', 'm1', ['{北浜港}から{南岬港}へ']), sailing('homeward-off', 'm2', ['{南岬港}から{北浜港}へ'], { kind: 'ends' })],
            expect: { count: 2, entries: { 'sailing:北浜港から南岬港へ/2040-07-01': { status: 'planned', min: 1, max: 1 },
                'sailing:南岬港から北浜港へ/2040-07-01': { status: 'ended', min: 0, max: 0 } } } },
        // @lesson -- red with a list's elements kept as a bag once their names are filled (storeReads.ts, unitFormOf's DISTINCT): a leg named
        // twice two elements, the sailing a unit apart from the sailing naming the leg once.
        { name: 'lesson: a leg a list names twice, under two names of each of its ports\' classes, is one element: the sailing is one unit with the sailing naming the leg once',
            reader: 'r', day: '2040-06-01', classes: [['Kestrel Bay', 'Kestrel Bay Harbour'], ['Ravenholm', 'Ravenholm Quay']], memories: twoDays,
            records: [sailing('booked', 'm1', ['{Kestrel Bay} → {Ravenholm}', '{Kestrel Bay Harbour} → {Ravenholm Quay}']),
                sailing('off', 'm2', ['{Kestrel Bay} → {Ravenholm}'], { kind: 'ends' })],
            expect: { count: 1, entries: { 'sailing:Kestrel Bay → Ravenholm/2040-07-01': { status: 'ended', min: 1, max: 1 } } } },
        // @lesson -- red with a list's elements ordered as their tags sort, not as their classes fill them (storeReads.ts, unitFormOf's
        // order): a class's other name sorting its element elsewhere, the lease a unit apart from the lease its cancellation names.
        { name: 'lesson: a list\'s elements are ordered once their names are their classes\': a lease written in Arabic naming the lessor by another name of its class is one unit with the lease naming it by the first',
            reader: 'r', day: '2040-06-01', classes: [['شركة الميناء', 'شركة الميناء المحدودة']], memories: twoDays,
            records: [lease('signed', 'm1', ['{شركة الميناء} مؤجرا', '{دار الشحن} مستأجرا'], {}, 'إيجار رصيف'),
                lease('cancelled', 'm2', ['{شركة الميناء المحدودة} مؤجرا', '{دار الشحن} مستأجرا'], { kind: 'ends' }, 'إيجار رصيف')],
            expect: { count: 1, entries: { 'agreement:دار الشحن مستأجرا,شركة الميناء مؤجرا/إيجار رصيف/2040-05-01': { status: 'ended', min: 1, max: 1 } } } },
        // @lesson -- red with a list's roots ordered apart from the elements that hold them (storeReads.ts, unitFormOf): a lease and the
        // lease with its parties' roles swapped one unit, the cancellation of the second ending the first.
        { name: 'lesson: a list keeps each name with its element: a lease naming one firm lessor and another lessee, and one naming them the other way round, are two units, the second cancelled',
            reader: 'r', day: '2040-06-01', classes: [['Harrow Tug', 'Harrow Tugs Ltd']], memories: twoDays,
            records: [lease('signed', 'm1', ['{Harrow Tug} as lessor', '{Northgate Freight} as lessee']),
                lease('swapped-off', 'm2', ['{Northgate Freight} as lessor', '{Harrow Tugs Ltd} as lessee'], { kind: 'ends' })],
            expect: { count: 2, entries: { 'agreement:Harrow Tug as lessor,Northgate Freight as lessee/berth lease/2040-05-01': { status: 'held', min: 1, max: 1 },
                'agreement:Harrow Tug as lessee,Northgate Freight as lessor/berth lease/2040-05-01': { status: 'ended', min: 0, max: 0 } } } },
        // @lesson -- red with a list that names no identity formed in an order other than its stage's set (storeReads.ts, unitFormOf's order):
        // its form's words then none the words' index holds, its unit's statements found nowhere.
        { name: 'lesson: a list naming no identity is found by its words\' index, its elements in Latin, Japanese and Arabic, one holding a quote: its statements one unit, a cancellation ending it',
            reader: 'r', day: '2040-06-01', memories: twoDays,
            records: [sailing('booked', 'm1', LEGS), sailing('off', 'm2', [...LEGS].reverse(), { kind: 'ends' })],
            expect: { count: 1, entries: { [`sailing:${[...LEGS].sort().join(',')}/2040-07-01`]: { status: 'ended', min: 1, max: 1 } } } },
        // @lesson -- red with a value asked over a window tested on the front of the day read (storeReads.ts, frontMatches; unit_front.sql,
        // `win`): a value that held in the window and changed before that day chooses no unit.
        { name: 'lesson: held_in with a field\'s value hands a unit whose value held in the window and changed before the day read, its row the front of that day',
            reader: 'r', day: '2040-06-01', ...ferry,
            expect: { units: { 'organization_fact:Kestrelford/ferry': { front: { value: ['suspended'] }, earlier: ['running'] } },
                handed: { type: 'organization_fact', where: { held_in: FEBRUARY, field: { value: 'running' } },
                    units: { 'organization_fact:Kestrelford/ferry': { value: ['suspended'] } } } } },
        // @lesson -- red with a statement read in a window from the window's first day whatever its own start (unit_front.sql, `in_from`), or
        // with the value tested on the front of the day read (storeReads.ts, frontMatches): a value begun after the window chooses its unit.
        { name: 'lesson: held_in with a field\'s value hands no unit whose value holds at the day read but began after the window', reader: 'r',
            day: '2040-06-01', ...ferry,
            expect: { handed: { type: 'organization_fact', where: { held_in: FEBRUARY, field: { value: 'suspended' } }, units: {} } } },
        // @lesson -- red with a window read on its first day alone (unit_front.sql, the days of the window a statement held): a value begun
        // inside the window, after that day, chooses no unit.
        { name: 'lesson: held_in with a field\'s value hands a unit whose value began inside the window after its first day and changed before the day read, in Greek as in Latin',
            reader: 'r', day: '2040-06-01', memories: [said('g1', '2040-01-01', 1), said('g2', '2040-03-10', 2), said('g3', '2040-05-01', 3)],
            records: [fact('leitourgia', 'g1', 'Kestrelford', 'πορθμείο', 'σε λειτουργία', { at: '2040-01-01' }),
                fact('anastoli', 'g2', 'Kestrelford', 'πορθμείο', 'σε αναστολή', { kind: 'changes', at: '2040-03-10' }),
                fact('xana', 'g3', 'Kestrelford', 'πορθμείο', 'σε λειτουργία', { kind: 'changes', at: '2040-05-01' })],
            expect: { units: { 'organization_fact:Kestrelford/πορθμείο': { front: { value: ['σε λειτουργία'] } } },
                handed: { type: 'organization_fact', where: { held_in: ['2040-03-01', '2040-03-31'], field: { value: 'σε αναστολή' } },
                    units: { 'organization_fact:Kestrelford/πορθμείο': { value: ['σε λειτουργία'] } } } } },
        // @lesson -- red with "contains" over a window tested on the front of the day read (storeReads.ts, frontMatches): a part of a value held
        // in the window chooses no unit, and a part of one begun after the window chooses its unit.
        { name: 'lesson: held_in with "contains" reads the values held in the window alike: a part of one held there hands its unit, a part of one begun after it none, in Japanese written with no space',
            reader: 'r', day: '2040-06-01', memories: [agent('j1', 'ns-tallow/agent', '2040-03-01', 1), agent('j2', 'ns-quill/agent', '2040-04-01', 2)],
            records: [berth('san', 'j1', '第三バース', '運用中'), berth('san-heisa', 'j2', '第三バース', '閉鎖中', 'changes'),
                berth('yon', 'j1', '第四バース', '閉鎖中'), berth('yon-unyo', 'j2', '第四バース', '運用中', 'changes')],
            expect: { units: { 'survey_item:第三バース': { front: { status: ['閉鎖中'] }, earlier: ['san'] },
                'survey_item:第四バース': { front: { status: ['運用中'] }, earlier: ['yon'] } },
                handed: { type: 'survey_item', where: { held_in: ['2040-03-10', '2040-03-20'], contains: { status: '運用' } },
                    units: { 'survey_item:第三バース': { status: ['閉鎖中'] } } } } },
        // @lesson -- red with a row of a read over a window saying nothing of what held in it, each statement's days apart or days past the
        // window (search/tools.ts, heldInWindow; unit_front.sql, the days of the window a statement held).
        { name: 'lesson: a row of a read over a window says what held in it, field by field: each value with the days it held there, cut to the window, a value\'s statements one stretch',
            reader: 'r', day: '2040-06-01',
            memories: [said('e1', '2040-01-01', 1), said('e2', '2040-02-10', 2), said('e3', '2040-03-15', 3), said('e4', '2040-04-20', 4)],
            records: [fact('runs', 'e1', 'Kestrelford', 'ferry', 'running', { at: '2040-01-01' }), fact('runs-again', 'e2', 'Kestrelford', 'ferry', 'running', { at: '2040-02-10' }),
                fact('stops', 'e3', 'Kestrelford', 'ferry', 'suspended', { kind: 'changes', at: '2040-03-15' }),
                fact('resumes', 'e4', 'Kestrelford', 'ferry', 'running', { kind: 'changes', at: '2040-04-20' })],
            expect: { handed: { type: 'organization_fact', where: { held_in: ['2040-02-01', '2040-03-31'], field: { value: 'suspended' } },
                units: { 'organization_fact:Kestrelford/ferry': { value: ['running'] } },
                window: { 'organization_fact:Kestrelford/ferry': { value: [['running', '2040-02-01', '2040-03-14'], ['suspended', '2040-03-15', '2040-03-31']] } } } } },
        // @lesson -- red with each value asked over a window read on days of its own (storeReads.ts, frontMatches, the days intersected): two
        // values that held in the window but never on one day choose their unit.
        { name: 'lesson: held_in with two values asked hands a unit only where both held on one day of the window, whatever holds at the day read', reader: 'r',
            day: '2040-06-01', memories: [agent('p1', 'ns-tallow/agent', '2040-03-01', 1), agent('p2', 'ns-quill/agent', '2040-03-10', 2),
                agent('p3', 'ns-tallow/agent', '2040-03-15', 3), agent('p4', 'ns-quill/agent', '2040-04-10', 4), agent('p5', 'ns-quill/agent', '2040-05-01', 5)],
            records: [berth('seven-open', 'p1', 'berth 7', 'open'), berth('seven-closed', 'p2', 'berth 7', 'closed', 'changes'),
                surveyed('seven-leak', 'p3', 'berth 7', { finding: 'a leak at the hull' }),
                surveyed('seven-open-again', 'p5', 'berth 7', { status: 'open', finding: 'a leak at the hull' }, 'changes'),
                surveyed('eight-open', 'p1', 'berth 8', { status: 'open', finding: 'a leak at the hull' }), berth('eight-closed', 'p4', 'berth 8', 'closed', 'changes')],
            expect: { units: { 'survey_item:berth 7': { front: { status: ['open'], finding: ['a leak at the hull'] } },
                'survey_item:berth 8': { front: { status: ['closed'], finding: ['a leak at the hull'] } } },
                handed: { type: 'survey_item', where: { held_in: ['2040-03-01', '2040-03-31'], field: { status: 'open' }, contains: { finding: 'leak' } },
                    units: { 'survey_item:berth 8': { status: ['closed'], finding: ['a leak at the hull'] } } } } },
        // @lesson -- red with a unit held in a window where a statement's start falls before the window's end and its close after the window's
        // start, though the close comes first (unit_front.sql, `held`): a planned change withdrawn before its day held in no day of any window.
        { name: 'lesson: held_in hands no unit whose one statement never held: a planned change its memory\'s replacement withdrew before its day',
            reader: 'r', day: '2040-03-20', window: ['2040-03-01', '2040-03-20'],
            memories: [said('w1', '2040-03-02', 1), said('w2', '2040-03-05', 2, { replaces: { memory: 'w1', because: 'changed' } })],
            records: [fact('plan', 'w1', 'Arrowmill', 'address', '3 Quay Street', { at: '2040-03-10' }), fact('count', 'w2', 'Arrowmill', 'headcount', '40')],
            expect: { heldIn: ['organization_fact:Arrowmill/headcount'] } },
        // @lesson -- red with a unit page's values asked held to one statement of its unit (storeReads.ts, readUnitPage's `anyValue`): a unit
        // whose values two of its statements state, one each, chooses no unit, though its front holds both.
        { name: 'lesson: two values asked of a unit\'s front, each stated by another of its statements, hand the unit: a value chooses its candidates alone',
            reader: 'r', day: '2040-06-01', memories: [said('q1', '2040-03-01', 1), said('q2', '2040-03-02', 2)],
            records: [berth('eleven-open', 'q1', 'berth 11', 'open'), surveyed('eleven-leak', 'q2', 'berth 11', { finding: 'a leak at the hull' })],
            expect: { handed: { type: 'survey_item', where: { field: { status: 'open' }, contains: { finding: 'leak' } },
                units: { 'survey_item:berth 11': { status: ['open'], finding: ['a leak at the hull'] } } } } },
        // @lesson -- red with a value's letters' case folded where the front gathers its values (unit_front.sql, fv_cmp): two writers'
        // readings, millisiemens and milliseconds, and a pier written in Turkish in its two cases, each read as one value.
        { name: 'lesson: two writers\' values that differ only in their letters\' case are two values, both in front, in Turkish as in Latin', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1, { writer: 'ns-alder/person' }), said('m2', '2040-03-05', 2, { writer: 'ns-birch/person' })],
            records: [fact('siemens', 'm1', 'Kestrel Yard', 'probe reading', '4 mS'), fact('seconds', 'm2', 'Kestrel Yard', 'probe reading', '4 ms'),
                fact('dotted', 'm1', 'Kestrel Yard', 'pier', 'İskele 4'), fact('plain', 'm2', 'Kestrel Yard', 'pier', 'iskele 4')],
            expect: { units: { 'organization_fact:Kestrel Yard/probe reading': { front: { value: ['4 ms', '4 mS'] } },
                'organization_fact:Kestrel Yard/pier': { front: { value: ['iskele 4', 'İskele 4'] } } } } },
        // @lesson -- red with a value's letters' case folded in the proof of a later attested start (unit_front.sql, nd and the starts searched
        // past an item's last day): a gauge's change from megapascals to millipascals, or a Greek store's in another case, read as the value
        // held, closing nothing.
        { name: 'lesson: a change to the same letters in another case is a change of value: it closes what held before it, in Greek as in Latin', reader: 'r',
            day: '2040-04-01', memories: [issued('m1', '2040-03-01', 1), issued('m2', '2040-03-03', 2), issued('m3', '2040-03-05', 3)],
            records: [fact('mega', 'm1', 'Kestrel Yard', 'gauge scale', 'MPa'), fact('mega-again', 'm2', 'Kestrel Yard', 'gauge scale', 'MPa', { kind: 'changes' }),
                fact('milli', 'm3', 'Kestrel Yard', 'gauge scale', 'mPa', { kind: 'changes' }), fact('beta', 'm1', 'Κέστρελ', 'αποθήκη', 'Αποθήκη Β'),
                fact('beta-again', 'm2', 'Κέστρελ', 'αποθήκη', 'Αποθήκη Β', { kind: 'changes' }), fact('beta-small', 'm3', 'Κέστρελ', 'αποθήκη', 'αποθήκη β', { kind: 'changes' })],
            expect: { units: { 'organization_fact:Kestrel Yard/gauge scale': { front: { value: ['mPa'] }, earlier: ['mega', 'mega-again'] },
                'organization_fact:Κέστρελ/αποθήκη': { front: { value: ['αποθήκη β'] }, earlier: ['beta', 'beta-again'] } } } },
        // @lesson -- red with a value's letters' case folded where a source's later word closes its earlier one (unit_front.sql, sl_cmp1 and
        // cl_cmp, as each word is read and as the source's words are gathered): megalitres and millilitres a day, a call sign whose capitals
        // turn twice and a tariff a bounded period restates, each read as one value, the earlier words never closed.
        { name: 'lesson: a source\'s later word in other capitals is another value: it closes the source\'s earlier word, each time the spelling turns and over a period it bounds',
            reader: 'r', day: '2040-03-15', memories: [1, 5, 9, 12, 14].map((d, k) => said(`m${k + 1}`, `2040-03-${String(d).padStart(2, '0')}`, k + 1)),
            records: [fact('mega', 'm1', 'Kestrel Yard', 'outflow', '12 Ml/d'), fact('milli', 'm2', 'Kestrel Yard', 'outflow', '12 ml/d'),
                fact('sign-1', 'm1', 'Kestrel Yard', 'call sign', 'KX-9'), fact('sign-2', 'm2', 'Kestrel Yard', 'call sign', 'Kx-9'),
                fact('sign-3', 'm3', 'Kestrel Yard', 'call sign', 'KX-9'), { id: 'claimed', memory: 'm4', type: 'rate', key: { item: 'shore power' }, values: { value: 'TB-2' } },
                { id: 'bounded', memory: 'm5', type: 'rate', key: { item: 'shore power' }, values: { value: 'Tb-2' }, period: ['2040-03-10', '2040-03-20'] }],
            expect: { units: { 'organization_fact:Kestrel Yard/outflow': { front: { value: ['12 ml/d'] }, earlier: ['mega'] },
                'organization_fact:Kestrel Yard/call sign': { front: { value: ['KX-9'] }, earlier: ['sign-1', 'sign-2'] },
                'rate:shore power': { front: { value: ['Tb-2'] }, earlier: ['claimed'] } } } },
        // @lesson -- red with a value's letters' case folded in a covered period's proofs (unit_front.sql, the covered statement's start and
        // the period of another value passed): a code in other capitals read as the period's own value, the code before it held on, and the
        // period's statement held from a change to the other spelling.
        { name: 'lesson: a covered period\'s value in other capitals is another value: once passed it closes the code before it, and a change to that spelling within it starts nothing of it',
            reader: 'r', day: '2040-04-01',
            memories: [said('m1', '2040-01-02', 1), said('m2', '2040-02-15', 2), { id: 'm-report', writer: 'ns-harbour/person', said: false, stated: '2040-03-05',
                statedAttested: false, ticket: 3, covers: ['2040-02-01', '2040-03-01'] }],
            records: [fact('old', 'm1', 'Kestrel Yard', 'gate code', 'k7Qe'), fact('report', 'm-report', 'Kestrel Yard', 'gate code', 'K7qE'),
                fact('shed-change', 'm2', 'Kestrel Yard', 'shed code', 'q4TZ', { kind: 'changes' }), fact('shed-report', 'm-report', 'Kestrel Yard', 'shed code', 'Q4tz')],
            expect: { since: { 'organization_fact:Kestrel Yard/shed code': '2040-02-01' },
                units: { 'organization_fact:Kestrel Yard/gate code': { front: { value: ['K7qE'] }, earlier: ['old'] },
                    'organization_fact:Kestrel Yard/shed code': { front: { value: ['Q4tz', 'q4TZ'] } } } } },
        // @lesson -- red with a value's letters' case folded where a correction naming no wrong value finds what it corrects (unit_front.sql,
        // the values that differ from its right one): a call sign set right in its capitals read as the one it corrects, nothing corrected.
        { name: 'lesson: a correction naming no wrong value finds wrong a value that differs from its own only in its letters\' case', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
            records: [fact('mixed', 'm1', 'Kestrel Yard', 'call sign', 'Kx-9'), fact('capitals', 'm2', 'Kestrel Yard', 'call sign', 'KX-9', { kind: 'corrects' })],
            expect: { units: { 'organization_fact:Kestrel Yard/call sign': { front: { value: ['KX-9'] }, corrected: ['mixed'] } } } },
        // @lesson -- red with a value's letters' case folded where a correction's wrong value is looked up (unit_front.sql, rcmp and the
        // statements of the value named wrong): a call sign never stated in those capitals, named wrong, read as the one stated, then closed.
        { name: 'lesson: a correction naming wrong a value no statement holds in those capitals finds nothing: unplaced, what was stated holds', reader: 'r',
            day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2)],
            records: [fact('stated', 'm1', 'Kestrel Yard', 'call sign', 'kx-9'),
                fact('fix', 'm2', 'Kestrel Yard', 'call sign', 'kx-7', { kind: 'corrects', wrong: { value: 'KX-9' } })],
            expect: { units: { 'organization_fact:Kestrel Yard/call sign': { front: { value: ['kx-9'] }, unplaced: ['fix'] } } } },
        // @lesson -- red with a value's letters' case folded where a correction replaced as wrong is read as restating its wrong value
        // (unit_front.sql, cmp[ci] against the wrong value): the replacing memory's call sign in other capitals read as the one named wrong.
        { name: 'lesson: a correction replaced as wrong by a memory stating its wrong value in other capitals corrects for that memory: the value stated before is corrected',
            reader: 'r', day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2),
                said('m3', '2040-03-09', 3, { replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('stated', 'm1', 'Kestrel Yard', 'call sign', 'Kx-9'),
                fact('fix', 'm2', 'Kestrel Yard', 'call sign', 'Kx-7', { kind: 'corrects', wrong: { value: 'Kx-9' } }), fact('restated', 'm3', 'Kestrel Yard', 'call sign', 'kx-9')],
            expect: { units: { 'organization_fact:Kestrel Yard/call sign': { front: { value: ['kx-9'] }, corrected: ['fix', 'stated'] } } } },
        // @lesson -- red with a value's spaces at its ends trimmed where it is compared (unit_front.sql, cmp, rcmp and cmp[ci] against the
        // wrong value): a code and the same code after a space read as one value, a correction naming a call sign with a space after it
        // closing the one stated, and a replacing memory's sign with no space read as restating the wrong one, which then holds.
        { name: 'lesson: a value with a space at an end is another value: two writers\' codes stand beside each other, a correction naming one so finds nothing, and one whose replacing memory states it with no space corrects for that memory',
            reader: 'r', day: '2040-04-01', memories: [said('m1', '2040-03-01', 1, { writer: 'ns-alder/person' }), said('m2', '2040-03-05', 2, { writer: 'ns-birch/person' }),
                said('m3', '2040-03-07', 3, { writer: 'ns-alder/person' }), said('m4', '2040-03-08', 4, { writer: 'ns-alder/person' }),
                said('m5', '2040-03-09', 5, { writer: 'ns-alder/person', replaces: { memory: 'm4', because: 'wrong' } })],
            records: [fact('bare', 'm1', 'Kestrel Yard', 'gate code', 'Q4tz'), fact('spaced', 'm2', 'Kestrel Yard', 'gate code', ' Q4tz'),
                fact('sign', 'm1', 'Kestrel Yard', 'call sign', 'Kx-9'), fact('fix', 'm3', 'Kestrel Yard', 'call sign', 'Kx-7', { kind: 'corrects', wrong: { value: 'Kx-9 ' } }),
                fact('posted', 'm1', 'Kestrel Yard', 'berth sign', 'Kx-9 '),
                fact('recheck', 'm4', 'Kestrel Yard', 'berth sign', 'Kx-7', { kind: 'corrects', wrong: { value: 'Kx-9 ' } }), fact('reposted', 'm5', 'Kestrel Yard', 'berth sign', 'Kx-9')],
            expect: { units: { 'organization_fact:Kestrel Yard/gate code': { front: { value: [' Q4tz', 'Q4tz'] } },
                'organization_fact:Kestrel Yard/call sign': { front: { value: ['Kx-9'] }, unplaced: ['fix'] },
                'organization_fact:Kestrel Yard/berth sign': { front: { value: ['Kx-9'] }, corrected: ['posted', 'recheck'] } } } },
        // @lesson -- red with an occurrence's reports counted whatever replaces them, or with those a replacement with no mandate challenges
        // left out (unit_front.sql, the occurrence's count, wr): a list of two reports its writer replaced as wrong still proving two
        // calibrations where one valid source proves one, or another writer's replacement read as undoing the reports it challenges.
        { name: 'lesson: an occurrence\'s reports whose memory its writer replaced as wrong prove no occurrence, its count resting on the valid sources alone; another writer\'s replacement with no mandate challenges them, counted',
            reader: 'r', day: '2040-08-01',
            memories: [PLAN, said('m-list', '2040-02-10', 2), said('m-fix', '2040-03-01', 3, { replaces: { memory: 'm-list', because: 'wrong' } }),
                said('m-roster', '2040-02-12', 4), said('m-doubt', '2040-03-02', 5, { writer: 'ns-quay/person', replaces: { memory: 'm-roster', because: 'wrong' } })],
            records: [calibration('july', 'm-plan'), calibration('july-first', 'm-list'), calibration('july-second', 'm-list'),
                ...['sept-first', 'sept-second'].map((id) => ({ ...calibration(id, 'm-roster'),
                    key: { name: 'calibration', date: '2040-09-01', location: 'west room', participants: 'crew' } }))],
            expect: { entries: { [JULY]: { status: 'held', min: 1, max: 1 },
                'event:calibration/2040-09-01/west room/crew': { status: 'planned', min: 2, max: 2, challenged: true } },
                units: { [JULY]: { corrected: ['july-first', 'july-second'] } } } },
        // @lesson -- red with an occurrence's day taken from a report replaced as wrong (unit_front.sql, the occurrence's day): a lease signed
        // on the day only a deed its writer found wrong states, read as held where the valid ledger plans it later.
        { name: 'lesson: an occurrence\'s day rests on its valid sources: a report whose memory is replaced as wrong dates nothing', reader: 'r', day: '2040-05-01',
            memories: [{ ...issued('m-deed', '2040-02-01', 1), writer: 'ns-alder/person' }, { ...issued('m-ledger', '2040-02-10', 2), writer: 'ns-birch/person' },
                said('m-fix', '2040-02-20', 3, { writer: 'ns-alder/person', replaces: { memory: 'm-deed', because: 'wrong' } })],
            records: [{ id: 'deed', memory: 'm-deed', type: 'agreement', key: { parties: 'Kestrel Yard', object: 'berth lease', date: '2040-04-01', reference: 'BL-12' },
                values: {} }, { id: 'ledger', memory: 'm-ledger', type: 'agreement',
                key: { parties: 'Kestrel Yard', object: 'berth lease', date: '2040-06-01', reference: 'BL-12' }, values: {} }],
            expect: { entries: { 'agreement:Kestrel Yard/berth lease/2040-04-01/BL-12': { status: 'planned', min: 1, max: 1 } } } },
        // @lesson -- red with whether an occurrence was stated read off its valid reports alone (unit_front.sql, occ_any): every report its
        // writer replaced as wrong by the day read, read as an undated occurrence where those replacements end it.
        { name: 'lesson: an occurrence every report of which its writer replaced as wrong is ended by those replacements, and counts none', reader: 'r',
            day: '2040-08-01', memories: [said('m-tally', '2040-02-10', 1), said('m-retract', '2040-03-01', 2, { replaces: { memory: 'm-tally', because: 'wrong' } })],
            records: [calibration('tally-first', 'm-tally'), calibration('tally-second', 'm-tally')],
            expect: { entries: { [JULY]: { status: 'ended', min: 0, max: 0 } }, units: { [JULY]: { corrected: ['tally-first', 'tally-second'] } } } },
        // @lesson -- red with a replaced correction's wrong value looked for in its place-taker alone (unit_front.sql, rsw: each statement of
        // the replacing memory in the field): a memory that moves the store away and back to the bay named wrong read as finding it wrong.
        { name: 'lesson: a correction replaced as wrong by a memory that, among other statements of the field, states again the value it named wrong corrects nothing: that value held until the memory\'s own change',
            reader: 'r', day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-03', 2),
                said('m3', '2040-03-15', 3, { replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('three', 'm1', 'Saltmarsh', 'store', 'bay 3'), fact('five', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 3' } }),
                fact('seven', 'm3', 'Saltmarsh', 'store', 'bay 7', { kind: 'changes', period: ['2040-03-10', null] }),
                fact('back', 'm3', 'Saltmarsh', 'store', 'bay 3', { kind: 'changes', period: ['2040-03-12', null] })],
            expect: { units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 3'] }, saidBy: { 'bay 3': [['back'], undefined] }, corrected: ['five'],
                earlier: ['seven', 'three'] } } } },
        // @lesson -- red with a replaced correction that names no wrong value carried to its place-taker (unit_front.sql, the corrections: one
        // replaced as wrong naming none): the value it set right, another writer's, read as found wrong by the memory that replaced it.
        { name: 'lesson: a correction naming no wrong value whose memory is replaced as wrong corrects nothing: the value it set right, another writer\'s, stands beside the replacing memory\'s, in Japanese as in Latin',
            reader: 'r', day: '2040-04-01', memories: [said('m1', '2040-03-01', 1, { writer: 'ns-quill/person' }), said('m2', '2040-03-03', 2, { writer: 'ns-birch/person', mandate: true }),
                said('m3', '2040-03-05', 3, { writer: 'ns-birch/person', mandate: true, replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('five', 'm1', 'Saltmarsh', 'store', 'bay 5'), fact('set', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects' }),
                fact('seven', 'm3', 'Saltmarsh', 'store', 'bay 7'), fact('go', 'm1', '塩沼', '倉庫', '第五区画'),
                fact('naoshi', 'm2', '塩沼', '倉庫', '第五区画', { kind: 'corrects' }), fact('nana', 'm3', '塩沼', '倉庫', '第七区画')],
            expect: { units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 7', 'bay 5'] }, corrected: ['set'] },
                'organization_fact:塩沼/倉庫': { front: { value: ['第七区画', '第五区画'] }, corrected: ['naoshi'] } } } },
        // @lesson -- red with a replacing statement's attested start moved to the replaced one's (unit_front.sql, the place a replacement as
        // wrong gives): an office its one source moves on 10 March read as held from 1 March, and in a window of 4-6 March.
        { name: 'lesson: a replacement as wrong that attests its own start holds from there, not from the replaced statement\'s: nothing held before it, in Greek as in Latin',
            reader: 'r', day: '2040-04-01', window: ['2040-03-04', '2040-03-06'],
            memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-03', 2, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('dyo', 'm1', 'Λιμάνι', 'γραφείο', 'αίθουσα 2'), fact('ennea', 'm2', 'Λιμάνι', 'γραφείο', 'αίθουσα 9', { kind: 'changes', period: ['2040-03-10', null] }),
                fact('two', 'm1', 'Arrowmill', 'office', 'room 2'), fact('nine', 'm2', 'Arrowmill', 'office', 'room 9', { kind: 'changes', period: ['2040-03-10', null] })],
            expect: { heldIn: [], since: { 'organization_fact:Λιμάνι/γραφείο': '2040-03-10', 'organization_fact:Arrowmill/office': '2040-03-10' },
                units: { 'organization_fact:Λιμάνι/γραφείο': { front: { value: ['αίθουσα 9'] }, corrected: ['dyo'] },
                    'organization_fact:Arrowmill/office': { front: { value: ['room 9'] }, corrected: ['two'] } } } },
        // @lesson -- red with a gone statement's attested start proving its place-taker's value though that one attests its own (unit_front.sql,
        // what takes a gone statement's place): the room held before closed on the day of the change found wrong, nothing held until the next.
        { name: 'lesson: a change replaced as wrong by a memory attesting a change of its own proves nothing on its day: what held before holds to the replacing change',
            reader: 'r', day: '2040-04-01', memories: [said('m0', '2040-02-01', 1), said('m1', '2040-03-01', 2),
                said('m2', '2040-03-12', 3, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('one', 'm0', 'Arrowmill', 'office', 'room 1'), fact('two', 'm1', 'Arrowmill', 'office', 'room 2', { kind: 'changes' }),
                fact('three', 'm2', 'Arrowmill', 'office', 'room 3', { kind: 'changes', period: ['2040-03-10', null] })],
            expect: { since: { 'organization_fact:Arrowmill/office': '2040-03-10' },
                units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 3'] }, earlier: ['one'], corrected: ['two'] } },
                handed: { type: 'organization_fact', where: { held_in: ['2040-03-04', '2040-03-06'] }, units: { 'organization_fact:Arrowmill/office': { value: ['room 3'] } },
                    window: { 'organization_fact:Arrowmill/office': { value: [['room 1', '2040-03-04', '2040-03-06']] } } } } },
        // @lesson -- red with the replacing memory's first statement of the field taking a gone statement's place whatever its start (unit_front.sql,
        // tk): the change found wrong proving the memory's later attested change, the room it put in its place standing beside the one before.
        { name: 'lesson: a change replaced as wrong proves, on its day, the replacing memory\'s statement that takes its place, not that memory\'s own later change',
            reader: 'r', day: '2040-04-01', memories: [said('m0', '2040-02-01', 1), said('m1', '2040-03-01', 2),
                said('m2', '2040-03-08', 3, { replaces: { memory: 'm1', because: 'wrong' } })],
            records: [fact('one', 'm0', 'Arrowmill', 'office', 'room 1'), fact('two', 'm1', 'Arrowmill', 'office', 'room 2', { kind: 'changes' }),
                fact('five', 'm2', 'Arrowmill', 'office', 'room 5'), fact('three', 'm2', 'Arrowmill', 'office', 'room 3', { kind: 'changes', period: ['2040-03-10', null] })],
            expect: { units: { 'organization_fact:Arrowmill/office': { front: { value: ['room 3'] }, earlier: ['five', 'one'], corrected: ['two'] } },
                handed: { type: 'organization_fact', where: { held_in: ['2040-03-04', '2040-03-06'] }, units: { 'organization_fact:Arrowmill/office': { value: ['room 3'] } },
                    window: { 'organization_fact:Arrowmill/office': { value: [['room 5', '2040-03-04', '2040-03-06']] } } } } },
        // @lesson -- red with the unplaced mark given whatever corrects (unit_front.sql, ci = i): a correction whose memory is replaced as wrong,
        // its wrong value held nowhere, marked unplaced as a correction of its own would be, though the replacing memory found it wrong.
        { name: 'lesson: a correction whose memory is replaced as wrong stands corrected, though the value it names wrong holds nowhere: never unplaced',
            reader: 'r', day: '2040-04-01', memories: [said('m1', '2040-03-01', 1), said('m2', '2040-03-05', 2),
                said('m3', '2040-03-09', 3, { replaces: { memory: 'm2', because: 'wrong' } })],
            records: [fact('x', 'm1', 'Saltmarsh', 'store', 'bay 3'), fact('c1', 'm2', 'Saltmarsh', 'store', 'bay 5', { kind: 'corrects', wrong: { value: 'bay 9' } }),
                fact('s', 'm3', 'Saltmarsh', 'store', 'bay 7')],
            expect: { units: { 'organization_fact:Saltmarsh/store': { front: { value: ['bay 7'] }, earlier: ['x'], corrected: ['c1'], unplaced: [] } } } },
        // @lesson -- red with no entry beside a statement in front for an end no source orders against it (unit_front.sql, fv_ends: the ends
        // kept, the whole state's and the field's), or with one beside a value said after it (fv_late against the end's day).
        { name: 'lesson: an end known only by its receipt stands beside each statement in front it may close, undecided, with no value: a value said after it carries none, and an end of the whole state stands beside the state\'s',
            reader: 'r', day: '2040-04-01',
            memories: [{ ...agent('m1', 'ns-tallow/agent', '2040-03-01', 1), text: 'The Quay office is in room 4.' },
                { ...agent('m3', 'ns-tallow/agent', '2040-03-02', 2), text: 'The Quay ferry runs at dawn.' },
                { id: 'm-notice', writer: 'ns-harbour/person', said: false, stated: '2040-03-05', statedAttested: false, ticket: 3,
                    text: 'The Quay office in room 4 is closed, and the ferry no longer runs.' },
                { ...agent('m2', 'ns-quill/agent', '2040-03-10', 4), text: 'The Quay office is in room 9.' }],
            records: [fact('r4', 'm1', 'Quay', 'office', 'room 4'), fact('dawn', 'm3', 'Quay', 'ferry', 'dawn'), fact('r9', 'm2', 'Quay', 'office', 'room 9'),
                fact('shut', 'm-notice', 'Quay', 'office', 'room 4', { kind: 'ends', ended: ['value'] }),
                { ...fact('stopped', 'm-notice', 'Quay', 'ferry', ''), values: {}, kind: 'ends' }],
            expect: { units: { 'organization_fact:Quay/office': { front: { value: ['room 9', 'room 4'] }, ended: ['value'], endUndecided: ['value'] },
                'organization_fact:Quay/ferry': { front: { value: ['dawn'] }, ended: ['value'], endUndecided: ['value'] } },
                beside: { m1: [['undecided', 'm-notice', null], ['undecided', 'm2', 'room 9']], m2: [['undecided', 'm1', 'room 4']],
                    m3: [['undecided', 'm-notice', null]], 'm-notice': [] } } },
        ...movedCases(),
        ...ringCases(),
    ];
}

/**
 * Statements each of which takes the place of the next, round to the first: a correction whose memory another replaces as wrong finds wrong for
 * the one that takes its place, whatever was found of that one before. A ring proves nothing, so that its statements stand beside the rest; what
 * any other statement proves holds, of the ring's as of any.
 */
function ringCases(): HoldsCase[] {
    const said = (id: string, stated: string, ticket: number, more: Partial<Memory> = {}): Memory =>
        ({ id, writer: 'ns-harbour/person', said: true, stated, statedAttested: true, ticket, ...more });
    const wrong = (memory: string): Partial<Memory> => ({ replaces: { memory, because: 'wrong' } });
    const berth = (id: string, memory: string, status: string, more: Partial<Rec> = {}): Rec =>
        ({ id, memory, type: 'organization_fact', key: { organization: 'Saltmarsh', attribute: 'berth' }, values: { value: status }, ...more });
    const corrects = (value: string | null = null): Partial<Rec> => ({ kind: 'corrects', wrong: { value } });
    const only = (expected: UnitExpect): HoldsCase['expect'] => ({ units: { 'organization_fact:Saltmarsh/berth': expected } });
    const base = { reader: 'r', day: '2040-06-01' };
    return [
        // @lesson -- red with the walk of what takes a gone statement's place that follows a ring round (db/unit_front.sql): the read never ends, and its
        // unit is refused, a search's rows with it. A document that states a period sets a berth right as open; a later memory sets it right as shut, open
        // being wrong; one dated before both replaces that memory as wrong, and says sold.
        { name: 'ring: two statements that take each other\'s place prove nothing of each other: both stand, undecided, and what a replacement proves wrong stays so', ...base,
            memories: [{ ...said('m0', '2040-02-28', 1), said: false, covers: ['2040-02-22', '2040-08-21'], text: 'The Saltmarsh berth is open until August.' },
                said('m1', '2040-03-26', 2, { text: 'The Saltmarsh berth is shut, not open.' }), said('m2', '2040-01-08', 3, { ...wrong('m1'), text: 'The Saltmarsh berth is sold.' })],
            records: [berth('open', 'm0', 'open', corrects()), berth('shut', 'm1', 'shut', corrects('open')), berth('sold', 'm2', 'sold')],
            expect: { ...only({ front: { value: ['open', 'sold'] }, corrected: ['shut'] }),
                search: { m0: { displacedBy: null, now: null }, m1: { displacedBy: 'm2', now: 'The Saltmarsh berth is sold.' }, m2: { displacedBy: null, now: null } },
                beside: { m0: [['undecided', 'm2', 'sold']], m1: [['undecided', 'm0', 'open']], m2: [['undecided', 'm0', 'open']] } } },
        // @lesson -- red with a ring's statement that no other may find wrong: a correction said after the ring's leaves the value it finds wrong in front.
        { name: 'ring: a correction from outside a ring finds its statement wrong, as any', ...base,
            memories: [said('m0', '2040-01-19', 1), said('m1', '2040-01-05', 2), said('m2', '2040-01-20', 3), said('m3', '2040-01-01', 4, wrong('m0'))],
            records: [berth('open', 'm0', 'open', corrects('mended')), berth('mended', 'm1', 'mended', corrects()), berth('shut', 'm2', 'shut', corrects()), berth('first', 'm3', 'shut')],
            expect: only({ front: { value: ['shut'] }, corrected: ['open', 'mended'] }) },
        // @lesson -- red with a ring's statement that finds nothing wrong any more: the value its correction names stands beside it.
        { name: 'ring: a ring\'s correction finds wrong what stands outside it, as any', ...base,
            memories: [said('m0', '2040-01-01', 1), said('m1', '2040-01-13', 2), said('m2', '2040-02-06', 3), said('m3', '2040-01-11', 4, wrong('m2'))],
            records: [berth('open', 'm0', 'open'), berth('shut', 'm1', 'shut', corrects()), berth('again', 'm2', 'sold', corrects('shut')), berth('sold', 'm3', 'sold', corrects())],
            expect: only({ front: { value: ['shut', 'sold'] }, corrected: ['open', 'again'] }) },
        // @lesson -- red with a ring's statements that find each other wrong again in the round after: each round opens what the last closed, to the last.
        { name: 'ring: once a ring is found its statements find each other wrong no more, in the rounds after too', ...base,
            memories: [said('m2', '2040-01-18', 3), said('m3', '2040-01-14', 4), said('m4', '2040-01-19', 5), said('m5', '2040-01-01', 6, wrong('m4'))],
            records: [berth('moved', 'm2', 'open', { kind: 'changes' }), berth('open', 'm3', 'open', corrects()), berth('was', 'm4', 'sold', corrects('open')), berth('sold', 'm5', 'sold', corrects())],
            expect: only({ front: { value: ['sold'] }, corrected: ['moved', 'was'] }) },
        // @lesson -- red with a ring looked for from a replaced statement itself, never from what took its place: one that corrections alone make, which
        // the replaced one's place leads into, is walked round for ever.
        { name: 'ring: a ring of corrections that a replaced statement\'s place leads into is one', ...base,
            memories: [said('m0', '2040-01-28', 1), said('m1', '2040-01-11', 2, wrong('m0')), said('m2', '2040-01-24', 3), said('m5', '2040-01-12', 6, wrong('m2')), said('m7', '2040-01-14', 8)],
            records: [berth('sold', 'm0', 'sold'), berth('open', 'm1', 'open', corrects()), berth('was', 'm2', 'sold', corrects('mended')), berth('shut', 'm5', 'shut', corrects()),
                berth('mended', 'm7', 'mended', corrects())],
            expect: only({ front: { value: ['shut'] }, corrected: ['open', 'sold', 'was'], earlier: ['mended'] }) },
        // @lesson -- red with two rings that share a statement held apart: what the one leaves alone the other closes, and the walk goes round them both.
        { name: 'ring: two rings that share a statement are one', ...base,
            memories: [said('m0', '2040-01-02', 1), said('m2', '2040-01-30', 3), said('m3', '2040-01-02', 4, wrong('m2')), said('m4', '2040-01-14', 5), said('m5', '2040-01-11', 6)],
            records: [berth('first', 'm0', 'open'), berth('was', 'm2', 'open', corrects('shut')), berth('open', 'm3', 'open', corrects()), berth('later', 'm4', 'shut', corrects()),
                berth('shut', 'm5', 'shut', corrects())],
            expect: only({ front: { value: ['shut', 'open'] }, corrected: ['first', 'was'] }) },
        // @lesson -- red with a statement of a ring that meets another joined to it alone, the rest of its own ring left apart: a figure of a year.
        { name: 'ring: two rings that share a statement are one, each of their statements in it', ...base,
            memories: [said('m0', '2040-01-23', 1), said('m1', '2040-01-30', 2), said('m3', '2040-01-04', 4), said('m4', '2040-01-28', 5), said('m5', '2040-01-13', 6, wrong('m1'))],
            records: [['set', 'm0', '120', corrects()], ['none', 'm1', null, corrects('120')], ['first', 'm3', '100', { kind: 'changes' }], ['again', 'm4', '120', corrects()], ['moved', 'm5', '130', { kind: 'changes' }]]
                .map(([id, memory, value, more]) => ({ id: id as string, memory: memory as string, type: 'measurement', key: { subject: 'Mill', metric: 'employees', unit: 'people' },
                    period: ['2040-01-01', '2041-01-01'] as const, values: value === null ? {} : { value: value as string }, ...more as Partial<Rec> })),
            expect: { units: { 'measurement:Mill/employees/people/2040-01-01..2041-01-01': { front: { value: ['120', '130'] }, corrected: ['first'] } } } },
        // @lesson -- red with the corrections never looked at once a field holds a ring: two of them that close each other are both lost.
        { name: 'ring: in a field that holds a ring, one that corrections alone make is one too', ...base,
            memories: [said('m2', '2040-01-22', 3), said('m4', '2040-01-29', 5), said('m5', '2040-01-07', 6, wrong('m4')), said('m6', '2040-01-30', 7), said('m7', '2040-01-19', 8, wrong('m6'))],
            records: [berth('mended', 'm2', 'mended', corrects()), { ...berth('none', 'm4', ''), values: {}, ...corrects('mended') }, berth('sold', 'm5', 'sold', corrects()), berth('last', 'm6', 'sold'),
                berth('again', 'm7', 'mended', corrects())],
            expect: only({ front: { value: ['mended'] }, corrected: ['last'], earlier: ['sold'] }) },
        // @lesson -- red with such a ring opened in a field that holds no other: declared, two corrections that close each other leave no value.
        { name: 'ring: declared: corrections that close each other, where no other statement\'s place leads into them, leave the field no value', ...base,
            memories: [said('m0', '2040-01-20', 1), said('m1', '2040-01-06', 2, wrong('m0')), said('m2', '2040-01-16', 3)],
            records: [{ ...berth('none', 'm0', ''), values: {}, ...corrects('sold') }, berth('mended', 'm1', 'mended', corrects()), berth('sold', 'm2', 'sold', corrects())],
            expect: only({ front: {}, corrected: ['mended', 'sold'] }) },
        // @lesson -- red with a field's rings kept for the next: the corrections of the status, which close each other, opened by the ring of what was found.
        { name: 'ring: each field\'s rings are its own', ...base,
            memories: [said('m0', '2040-02-28', 1), said('m1', '2040-03-26', 2), said('m2', '2040-01-08', 3, wrong('m1'))],
            records: [['set', 'm0', { finding: 'a crack', status: 'sold' }, corrects()], ['was', 'm1', { finding: 'a leak' }, { kind: 'corrects', wrong: { finding: 'a crack', status: 'sold' } }],
                ['found', 'm2', { finding: 'no fault' }, {}], ['mended', 'm2', { status: 'mended' }, corrects()]].map(([id, memory, values, more]) =>
                ({ id: id as string, memory: memory as string, type: 'survey_item', key: { berth: 'quay one' }, values: values as Readonly<Record<string, string>>, ...more as Partial<Rec> })),
            expect: { units: { 'survey_item:quay one': { front: { finding: ['a crack', 'no fault'] }, corrected: ['mended', 'was'] } } } },
    ];
}

/**
 * What a model is told of a statement of two fields -- a berth's status and what was found there -- of which one moved and the other stays, so
 * that the statement stands in front and displaces nothing: one way of moving a case, then the ways nothing was closed.
 */
function movedCases(): HoldsCase[] {
    const HARBOUR = 'ns-harbour/person';
    const [TALLOW, QUILL] = ['ns-tallow/agent', 'ns-quill/agent'];
    const at = (id: string, day: string, ticket: number, writer = HARBOUR, more: Partial<Memory> = {}): Memory =>
        ({ id, writer, said: true, stated: `2040-03-${day}`, statedAttested: true, ticket, ...more });
    const berth = (id: string, memory: string, values: Readonly<Record<string, string>>, more: Partial<Rec> = {}): Rec =>
        ({ id, memory, type: 'survey_item', key: { berth: 'quay one' }, values, ...more });
    const [open, closed, reopened] = [{ status: 'open', finding: 'a crack' }, { status: 'closed', finding: 'a crack' }, { status: 'reopened', finding: 'a crack' }];
    const changes = { kind: 'changes' as const };
    const note = { type: 'survey_note' };
    const days = [at('m1', '01', 1), at('m2', '05', 2), at('m3', '08', 3)];
    const [ONE, NOTE] = ['survey_item:quay one', 'survey_note:quay one'];
    const base = { reader: 'r', day: '2040-03-10' };
    const [ltd, limited, other] = ['Arrowmill Ltd', 'Arrowmill Limited', 'Saltmarsh'].map((name) => tagOf('ORGANIZATION', name)) as [string, string, string];
    const keeper = (id: string, memory: string, value: string, more: Partial<Rec> = {}): Rec =>
        ({ id, memory, type: 'organization_fact', key: { organization: 'Bellcrest', attribute: 'keeper' }, values: { value }, ...more });
    const amount = (id: string, memory: string, value: string, more: Partial<Rec> = {}): Rec =>
        ({ id, memory, type: 'organization_fact', key: { organization: 'Bellcrest', attribute: 'fee' }, values: { value }, ...more });
    return [
        // @lesson -- red with a row judged whole (storeReads.ts, toldIn): the older statement in front for what was found, its status said to
        // no one gone.
        { name: 'moved: a field moved once, the other stated again', ...base, memories: days.slice(0, 2), records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes)],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with a value that holds now told by its latest statement (frontOfUnit, `now`), or by another of the day it holds since: a berth
        // closed on the 5th by one, said closed again on the 8th by another, told as closed by the second, or since the 8th.
        { name: 'moved: a value said again since: what holds now told by its first statement', ...base, memories: [...days, at('m4', '05', 4)],
            records: [berth('found', 'm4', { finding: 'a crack' }), berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('s3', 'm3', closed)],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] }, proved: { s1: { status: [] } } } },
        // @lesson -- red with the first statement of what holds now taken though a later one dates it back (frontOfUnit, `now`): a berth said on the 8th to
        // have been closed since the 3rd, told as closed since the 5th, or as closed since the 3rd by one who said the 5th.
        { name: 'moved: a value a later word dated back: what holds now told by the word that dates it', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('s3', 'm3', { status: 'closed' }, { ...changes, period: ['2040-03-03', null] })],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm3', '2040-03-08']]] } } },
        { name: 'moved: a field moved twice: each statement it left told what holds now, never the step between', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('s3', 'm3', reopened, changes)],
            expect: { units: { [ONE]: { front: { status: ['reopened'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['reopened', 'm3', '2040-03-08']]],
                s2: [['status', 'closed', 'now', ['reopened', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with a value told gone where the one in front is written the same (toldIn's values in front): a status that came back
        // said no longer to hold.
        { name: 'moved: a field that moved away and back to the same value: told of the value between alone', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('s3', 'm3', open, changes)],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] } } }, moved: { s2: [['status', 'closed', 'now', ['open', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with an ended field's day taken off the field's last value, not each value's own (toldIn, `ended`): a status that
        // had moved before it ended said to have held until the end.
        { name: 'moved: a field moved then ended: each value with the day it ended itself', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('off', 'm3', {}, { kind: 'ends', ended: ['status'] })],
            expect: { units: { [ONE]: { front: { finding: ['a crack'] }, ended: ['status'] } },
                moved: { s1: [['status', 'open', 'ended', '2040-03-05']], s2: [['status', 'closed', 'ended', '2040-03-08']] }, proved: { s1: { status: ['m2', 'm3'] }, s2: { status: ['m3'] } } } },
        // @lesson -- red with a statement looked for by its place among those that stand, not by its number, or what closed it so (toldIn's `own` and
        // `statementOf`): a correction that states no field stands nowhere, and each statement numbered after it told of another's.
        { name: 'moved: a correction that says nothing beside them: each statement told by its own place', ...base, memories: [...days, at('m4', '09', 4)],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('off', 'm3', {}, { kind: 'ends', ended: ['status'] }), berth('blank0', 'm4', {}, { kind: 'corrects' })],
            expect: { units: { [ONE]: { front: { finding: ['a crack'] }, ended: ['status'] } },
                moved: { s1: [['status', 'open', 'ended', '2040-03-05']], s2: [['status', 'closed', 'ended', '2040-03-08']] }, proved: { s1: { status: ['m2', 'm3'] }, s2: { status: ['m3'] } } } },
        // @lesson -- red with a statement that states nothing told of a state it does not state (toldIn, the state itself): a word that a fee is not this one, or
        // a status not so, which finds no statement that says it is, read as the word that the whole fact is gone, while the fee and the status stand.
        { name: 'moved, never: a correction that says what is wrong alone, of a value no statement gives: another write\'s amount, or other words', ...base, memories: days,
            records: [amount('a1', 'm1', '[AMOUNT_a1_1]'), { ...amount('a2', 'm2', ''), values: {}, kind: 'corrects', wrong: { value: '[AMOUNT_b2_1]' } },
                berth('s1', 'm1', open), berth('s3', 'm3', {}, { kind: 'corrects', wrong: { status: 'opened' } })],
            expect: { units: { 'organization_fact:Bellcrest/fee': { front: { value: ['[AMOUNT_a1_1]'] }, unplaced: ['a2'] }, [ONE]: { front: { status: ['open'], finding: ['a crack'] }, unplaced: ['s3'] } },
                moved: {} } },
        // @lesson -- red with an end followed only where nothing took the value's place (toldIn, `last`): a writer's word that hers ended, beside
        // another's that holds, said on, once deleted, by an answer that gave the second alone.
        { name: 'moved: a value its writer ended while another writer\'s holds: the end followed beside what holds', ...base,
            memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL), at('m3', '08', 3, TALLOW)],
            records: [berth('s1', 'm1', open, note), berth('s2', 'm2', reopened, note), berth('off', 'm3', {}, { ...note, kind: 'ends', ended: ['status'] })],
            expect: { units: { [NOTE]: { front: { status: ['reopened'], finding: ['a crack'] }, challenged: ['s2'] } }, moved: { s1: [['status', 'open', 'now', ['reopened', 'm2', '2040-03-05']]] },
                proved: { s1: { status: ['m3'] } } } },
        { name: 'moved: by the same source\'s later word of the same day', ...base, memories: [at('m1', '01', 1), at('m2', '01', 2)],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes)],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-01']]] } } },
        { name: 'moved: by another writer, of a type that keeps a common order', ...base, memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL)],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes)],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with the fields someone spoke of asked again under less than the unit's rule (frontOfUnit, `again`'s common order): another writer's
        // change, which closes the value before it by the type's common order, taken to have closed nothing, that value said to have held to the day the
        // field ended.
        { name: 'moved: by another writer, of a type that keeps a common order, then ended: each value with the day it ended', ...base, memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL), at('m3', '08', 3, TALLOW)],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' }, changes), berth('off', 'm3', {}, { kind: 'ends', ended: ['status'] })],
            expect: { units: { [ONE]: { front: { finding: ['a crack'] }, ended: ['status'] } },
                moved: { s1: [['status', 'open', 'ended', '2040-03-05']], s2: [['status', 'closed', 'ended', '2040-03-08']] }, proved: { s1: { status: ['m2', 'm3'] }, s2: { status: ['m3'] } } } },
        { name: 'moved: by another writer, of a type that keeps a common order, another field ended by its own', ...base, memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL), at('m3', '08', 3, TALLOW)],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' }, changes), berth('off', 'm3', {}, { kind: 'ends', ended: ['finding'] })],
            expect: { units: { [ONE]: { front: { status: ['closed'] }, ended: ['finding'], earlier: ['s1'] } },
                moved: { s1: [['finding', 'a crack', 'ended', '2040-03-08'], ['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] }, proved: { s1: { finding: ['m3'], status: [] } } } },
        { name: 'moved: by another writer a closing grant names', ...base, granted: true, memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL)],
            records: [berth('s1', 'm1', open, note), berth('s2', 'm2', closed, { ...note, ...changes })],
            expect: { units: { [NOTE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        { name: 'moved: by another writer who administers the project', ...base, memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, 'ns-quill/person', { mandate: true })],
            records: [berth('s1', 'm1', open, note), berth('s2', 'm2', closed, { ...note, ...changes })],
            expect: { units: { [NOTE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with a value in front beside others told gone (toldIn's values in front, the first alone read): a challenge without the
        // mandate said to close what it challenges.
        { name: 'moved, never: another writer\'s change without the mandate closes nothing, and nothing is told', ...base,
            memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL)], records: [berth('s1', 'm1', open, note), berth('s2', 'm2', closed, { ...note, ...changes })],
            expect: { units: { [NOTE]: { front: { status: ['closed', 'open'], finding: ['a crack'] }, challenged: ['s1'] } }, moved: {} } },
        { name: 'moved, never: two writers who disagree, neither proved over the other', ...base, memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL)],
            records: [berth('s1', 'm1', open, note), berth('s2', 'm2', closed, note)],
            expect: { units: { [NOTE]: { front: { status: ['closed', 'open'], finding: ['a crack'] } } }, moved: {} } },
        // @lesson -- red with one of several values in front told as what holds (toldIn's `now`): the writer's own later word given alone, its
        // rival nowhere.
        { name: 'moved: a writer\'s own later word beside another writer\'s: what stands now told whole, undecided', ...base,
            memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL), at('m3', '08', 3, TALLOW)],
            records: [berth('s1', 'm1', open, note), berth('s2', 'm2', reopened, note), berth('s3', 'm3', closed, { ...note, ...changes })],
            expect: { units: { [NOTE]: { front: { status: ['closed', 'reopened'], finding: ['a crack'] }, challenged: ['s2'] } },
                moved: { s1: [['status', 'open', 'undecided', ['closed', 'm3', '2040-03-08'], ['reopened', 'm2', '2040-03-05']]] } } },
        { name: 'moved: by a correction of one field', ...base, memories: days.slice(0, 2),
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' }, { kind: 'corrects', wrong: { status: 'open' } })],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'never held, now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with what a correction says told by one who only said it again (frontOfUnit, `now`): the crew that repeats a status given as who set it
        // right, and the day of that as the day it was.
        { name: 'moved: by a correction, its value said again since by another: told by the correction, no day said since which it holds', ...base,
            memories: [at('m1', '01', 1), at('m2', '05', 2), at('m3', '08', 3, QUILL)],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' }, { kind: 'corrects', wrong: { status: 'open' } }), berth('s3', 'm3', { status: 'closed' })],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'never held, now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with a value that held no whole day told with the day it ended (toldIn, `ended`): a finding said and taken back the same day said to have
        // held to the day before it was found.
        { name: 'moved: a value of a memory replaced the day it was said, which the other leaves out: it held, no day of an end said', ...base,
            memories: [at('m1', '05', 1), at('m2', '05', 2, HARBOUR, { replaces: { memory: 'm1', because: 'changed' } })], records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' })],
            expect: { units: { [ONE]: { front: { status: ['closed'] } } }, moved: { s1: [['finding', 'a crack', 'ended', null], ['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] },
                proved: { s1: { finding: ['m2'] } } } },
        // @lesson -- red with what ended a value looked for by its day, not read off the rule (toldIn, `walk`): a value another's word brought back for some
        // days, that word its end; one that a month's report closed; a plan overtaken among others' words; a writer's change that she then ended
        // beside another's value. Each end told by an answer that outlives the word that said it.
        { name: 'moved: a value another\'s word brought back for three days: its first statement ended by what closed it, the field emptied by that word', ...base, day: '2040-03-20',
            memories: [at('m1', '01', 1), at('m2', '05', 2), at('m3', '06', 3)], records: [berth('s1', 'm1', { status: 'open' }), berth('s2', 'm2', { status: 'closed' }, changes),
                berth('s3', 'm3', { status: 'open' }, { ...changes, period: ['2040-03-10', '2040-03-13'] })],
            expect: { units: { [ONE]: { ended: ['status'] } }, moved: { s1: [['status', 'open', 'ended', '2040-03-05']], s2: [['status', 'closed', 'ended', '2040-03-10']], s3: [['status', 'open', 'ended', '2040-03-13']] },
                proved: { s1: { status: ['m2', 'm3'] }, s2: { status: ['m3'] }, s3: { status: [] } } } },
        { name: 'moved: a value a report of a month closed, the field ended since: both followed', ...base, day: '2040-03-20',
            memories: [at('m1', '01', 1, HARBOUR, { said: false }), at('m2', '05', 2, HARBOUR, { said: false, covers: ['2040-02-01', '2040-03-04'] }), at('m3', '10', 3, HARBOUR, { said: false })],
            records: [berth('s1', 'm1', { status: 'open' }, { period: ['2040-01-01', null] }), berth('s2', 'm2', { status: 'closed' }), berth('off', 'm3', {}, { kind: 'ends', ended: ['status'] })],
            expect: { units: { [ONE]: { ended: ['status'] } }, moved: { s1: [['status', 'open', 'ended', '2040-03-04']], s2: [['status', 'closed', 'ended', '2040-03-10']] },
                proved: { s1: { status: ['m2', 'm3'] }, s2: { status: ['m3'] } } } },
        { name: 'moved: a plan overtaken by one of several words said since: that one followed', ...base, day: '2040-03-20',
            memories: [at('m1', '01', 1), at('m2', '02', 2), at('m3', '03', 3, QUILL), at('m4', '04', 4), at('m5', '05', 5, QUILL), at('m6', '06', 6)],
            records: [berth('s1', 'm1', { status: 'open' }, note), berth('s2', 'm2', { status: 'closed' }, { ...note, ...changes, period: ['2040-05-01', null] }), berth('s3', 'm3', { status: 'parked' }, note),
                berth('s4', 'm4', { status: 'mended' }, { ...note, ...changes }), berth('s5', 'm5', { status: 'moored' }, { ...note, ...changes }), berth('s6', 'm6', { status: 'done' }, { ...note, ...changes })],
            expect: { units: { [NOTE]: { front: { status: ['done', 'moored'] }, challenged: ['s5'] } }, moved: { s2: [['status', 'closed', 'never held, undecided', ['done', 'm6', '2040-03-06'], ['moored', 'm5', '2040-03-05']]],
                ...Object.fromEntries([['s1', 'open'], ['s3', 'parked'], ['s4', 'mended']].map(([id, value]) => [id, [['status', value, 'undecided', ['done', 'm6', '2040-03-06'], ['moored', 'm5', '2040-03-05']]]])) },
                proved: { s2: { status: ['m4'] }, s1: { status: [] } } } },
        { name: 'moved: a writer\'s change that she then ended, beside another\'s value: her end followed under her first statement too', ...base, day: '2040-03-20',
            memories: [at('m1', '01', 1, TALLOW), at('m2', '03', 2, TALLOW), at('m3', '05', 3, QUILL), at('m4', '08', 4, TALLOW)],
            records: [berth('s1', 'm1', open, note), berth('s2', 'm2', closed, { ...note, ...changes }), berth('s3', 'm3', reopened, note), berth('off', 'm4', {}, { ...note, kind: 'ends', ended: ['status'] })],
            expect: { units: { [NOTE]: { front: { status: ['reopened'], finding: ['a crack'] }, challenged: ['s3'] } }, moved: { s1: [['status', 'open', 'now', ['reopened', 'm3', '2040-03-05']]],
                s2: [['status', 'closed', 'now', ['reopened', 'm3', '2040-03-05']]] }, proved: { s1: { status: ['m4'] }, s2: { status: ['m4'] } } } },
        // @lesson -- red with a value found wrong told as one that held (frontOfUnit, `nevers`), or with what found it wrong followed by nothing: a
        // finding taken back given as what was, by an answer that outlives who took it back.
        { name: 'moved: a value of a memory replaced as wrong, which nothing takes the place of: never held', ...base,
            memories: [at('m1', '01', 1), at('m2', '05', 2, HARBOUR, { replaces: { memory: 'm1', because: 'wrong' } })], records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'open' })],
            expect: { units: { [ONE]: { front: { status: ['open'] }, corrected: ['s1'] } }, moved: { s1: [['finding', 'a crack', 'never held, ended', null]] }, proved: { s1: { finding: ['m2'] } } } },
        // @lesson -- red with a plan overtaken before its day told as a thing that was (frontOfUnit, `nevers`, of a value closed before the day it was to hold from).
        { name: 'moved: a plan another word of its writer overtook before its day: never held', ...base, day: '2040-04-05', memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, { ...changes, period: ['2040-04-01', null] }), berth('s3', 'm3', reopened, { ...changes, period: ['2040-04-01', null] })],
            expect: { units: { [ONE]: { front: { status: ['reopened'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['reopened', 'm3', '2040-03-08']]],
                s2: [['status', 'closed', 'never held, now', ['reopened', 'm3', '2040-03-08']]] }, proved: { s2: { status: [] } } } },
        // @lesson -- red with a value taken to have held since a plan, a proposal or a correction placed nowhere says it too (frontOfUnit, `nevers`): a mistake set
        // right told as what was, and, where the words that set it right displace its row, told by no line to have never been.
        ...([['a plan', { ...changes, period: ['2040-04-01', null] }, 'planned'], ['a proposal', { kind: 'proposes' }, 'proposed'],
            ['a correction that finds nothing', { kind: 'corrects', wrong: { status: 'sunk' } }, 'unplaced']] as ReadonlyArray<readonly [string, Partial<Rec>, 'planned' | 'proposed' | 'unplaced']>)
            .map(([what, more, list]): HoldsCase => ({ name: `moved: a value a correction found wrong, which ${what} says again: never held`, ...base, memories: days,
                records: [berth('s1', 'm1', closed), berth('s2', 'm2', { status: 'open' }, { kind: 'corrects', wrong: { status: 'closed' } }), berth('s3', 'm3', { status: 'closed' }, more)],
                expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] }, [list]: ['s3'] } }, moved: { s1: [['status', 'closed', 'never held, now', ['open', 'm2', '2040-03-05']]] } } })),
        // @lesson -- red with a period's figure asked again as a state that a day changes (frontOfUnit, `again`'s flow): a figure said again otherwise before
        // it was set right, which was never the period's, told as one that held until then.
        { name: 'moved: a figure of a period, said twice otherwise, then set right: neither ever held', ...base, memories: days,
            records: [['f1', 'm1', '100'], ['f2', 'm2', '130'], ['f3', 'm3', '120']].map(([id, memory, value]) => ({ id: id!, memory: memory!, type: 'measurement', key: { subject: 'Mill', metric: 'employees', unit: 'people' },
                period: ['2040-01-01', '2041-01-01'], values: { value: value! }, ...(id === 'f3' ? { kind: 'corrects' as const } : {}) })),
            expect: { units: { 'measurement:Mill/employees/people/2040-01-01..2041-01-01': { front: { value: ['120'] }, corrected: ['f1', 'f2'] } },
                moved: { f1: [['value', '100', 'never held, now', ['120', 'm3', '2040-03-08']]], f2: [['value', '130', 'never held, now', ['120', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with a value that held a part of a day told as one that never held (frontOfUnit, `nevers`): a plan another word overtook on
        // its own day, a word that had been announced for later, or one an unmandated correction names wrong, closed by its writer the same day.
        { name: 'moved: a plan overtaken on its own day: it held, if for less than a day', ...base, day: '2040-04-05', memories: [at('m1', '01', 1), at('m2', '05', 2), { ...at('m3', '08', 3), stated: '2040-04-01' }],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, { ...changes, period: ['2040-04-01', null] }), berth('s3', 'm3', reopened, changes)],
            expect: { units: { [ONE]: { front: { status: ['reopened'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['reopened', 'm3', '2040-04-01']]],
                s2: [['status', 'closed', 'now', ['reopened', 'm3', '2040-04-01']]] } } },
        { name: 'moved: a value announced for later, stated, then left the same day: it held, if for less than a day', ...base, memories: [at('m1', '01', 1), at('m2', '05', 2), at('m3', '05', 3)],
            records: [berth('s1', 'm1', { status: 'open' }, { ...changes, period: ['2040-05-01', null] }), berth('s2', 'm2', { status: 'open' }, changes), berth('s3', 'm3', closed, changes)],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] }, earlier: ['s1', 's2'] } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm3', '2040-03-05']]],
                s2: [['status', 'open', 'now', ['closed', 'm3', '2040-03-05']]] } } },
        { name: 'moved: a value left the same day, which another writer\'s correction without the mandate names wrong: it held, if for less than a day', ...base,
            memories: [at('m1', '05', 1, TALLOW), at('m2', '05', 2, TALLOW), at('m3', '08', 3, QUILL)],
            records: [berth('s1', 'm1', open, note), berth('s2', 'm2', closed, { ...note, ...changes }), berth('s3', 'm3', { status: 'parked' }, { ...note, kind: 'corrects', wrong: { status: 'open' } })],
            expect: { units: { [NOTE]: { front: { status: ['closed'], finding: ['a crack'] }, unplaced: ['s3'] } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        { name: 'moved: a plan a correction found wrong before its day: never held, and what held before stands', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' }, { ...changes, period: ['2040-04-01', null] }),
                berth('s3', 'm3', { status: 'reopened' }, { kind: 'corrects', wrong: { status: 'closed' }, period: ['2040-04-01', null] })],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] }, corrected: ['s2'], planned: ['s3'] } }, moved: { s2: [['status', 'closed', 'never held, now', ['open', 'm1', '2040-03-01']]] },
                proved: { s2: { status: ['m3'] } } } },
        { name: 'moved: by a replacement of its memory, which states the one field alone: the other ended with the memory', ...base,
            memories: [at('m1', '01', 1), at('m2', '05', 2, HARBOUR, { replaces: { memory: 'm1', because: 'changed' } })],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' })],
            expect: { units: { [ONE]: { front: { status: ['closed'] }, ended: ['finding'], earlier: ['s1'] } },
                moved: { s1: [['finding', 'a crack', 'ended', '2040-03-05'], ['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] }, proved: { s1: { finding: ['m2'] } } } },
        { name: 'moved, never: a later statement that does not state the field leaves it standing', ...base, memories: days.slice(0, 2),
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { finding: 'a crack' }, changes)],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] } } }, moved: {} } },
        // @lesson -- red with a value told gone before the day it starts (toldIn, where its statement stands in the field), or with the rule not asked
        // again of a unit that speaks of a day to come (frontOfUnit, `speaks`): a plan said no longer to hold.
        { name: 'moved, never: a change planned, before its day', ...base, memories: days.slice(0, 2),
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, { ...changes, period: ['2040-04-01', null] })],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] }, planned: ['s2'] } }, moved: {} } },
        { name: 'moved: a change planned, from its day', ...base, day: '2040-04-05', memories: days.slice(0, 2),
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, { ...changes, period: ['2040-04-01', null] })],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] } } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with a value placed within the period its document covers taken for one said of today (frontOfUnit, `speaks`, the period covered): of a
        // month still to come, said no longer to hold.
        { name: 'moved, never: a value a document gives of a period still to come', ...base, memories: [at('m1', '01', 1), at('m2', '05', 2, HARBOUR, { said: false, covers: ['2040-06-01', '2040-07-01'] })],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed' })],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] }, planned: ['s2'] } }, moved: {} } },
        // @lesson -- red with what closed a value followed past the one that stands (toldIn, `closerOf`): the word that will close it said to have left the
        // field so, and an answer that falls with a plan it says nothing of.
        { name: 'moved: a field moved, and planned to move again: what holds now told by its own word, the plan not followed', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('s3', 'm3', reopened, { ...changes, period: ['2040-04-01', null] })],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] }, planned: ['s3'] } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] },
                proved: { s1: { status: [] } } } },
        // @lesson -- red with a planned value read as the closed one written the same (toldIn, `own`, each statement's): a status planned to
        // come back said no longer to hold, since it held once.
        { name: 'moved, never: a value planned to come back, though it held once and does not now', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes), berth('s3', 'm3', { status: 'open' }, { ...changes, period: ['2040-04-01', null] })],
            expect: { units: { [ONE]: { front: { status: ['closed'], finding: ['a crack'] }, planned: ['s3'] } }, moved: { s1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        { name: 'moved, never: a proposal, whose value never held', ...base, memories: days.slice(0, 2), records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, { kind: 'proposes' })],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] }, proposed: ['s2'] } }, moved: {} } },
        // @lesson -- red with what an end says of the thing it ends told as a value that held (toldIn, a statement that is a proof alone): an end said to have
        // stated a finding that no longer holds.
        { name: 'moved, never: what an end says of what it ends', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { finding: 'patched' }, changes), berth('off', 'm3', { finding: 'mended' }, { kind: 'ends', ended: ['status'] })],
            expect: { units: { [ONE]: { front: { finding: ['patched'] }, ended: ['status'] } }, moved: { s1: [['finding', 'a crack', 'now', ['patched', 'm2', '2040-03-05']], ['status', 'open', 'ended', '2040-03-08']] } } },
        // @lesson -- red with the day a value ended read off a statement of it still to come (toldIn, `ended`): a status ended in March said to end with the
        // one planned for April.
        { name: 'moved: a value ended and planned to come back: the day it ended', ...base, memories: days,
            records: [berth('s1', 'm1', open), berth('off', 'm2', {}, { kind: 'ends', ended: ['status'] }), berth('s3', 'm3', { status: 'open' }, { ...changes, period: ['2040-04-01', '2040-05-01'] })],
            expect: { units: { [ONE]: { front: { finding: ['a crack'] }, ended: ['status'], planned: ['s3'] } }, moved: { s1: [['status', 'open', 'ended', '2040-03-05']] } } },
        { name: 'moved, never: amounts of two writes, which no one compared', ...base, memories: [at('m1', '01', 1, HARBOUR, { said: false }), at('m2', '05', 2, HARBOUR, { said: false })],
            records: [amount('a1', 'm1', '[AMOUNT_a1_1]'), amount('a2', 'm2', '[AMOUNT_b2_1]')],
            expect: { units: { 'organization_fact:Bellcrest/fee': { front: { value: ['[AMOUNT_b2_1]', '[AMOUNT_a1_1]'] }, notCompared: true } }, moved: {} } },
        // @lesson -- red with two writes' amounts that stand now told as undecided (toldIn's `not_compared`): no source disagrees, and none says
        // they are equal.
        { name: 'moved: an amount its writer changed, beside another write\'s: what stands now told as never compared', ...base,
            memories: [at('m1', '01', 1, TALLOW), at('m2', '05', 2, QUILL), at('m3', '08', 3, TALLOW)],
            records: [amount('a1', 'm1', '[AMOUNT_a1_1]'), amount('a2', 'm2', '[AMOUNT_b2_1]'), amount('a3', 'm3', '[AMOUNT_c3_1]', changes)],
            expect: { units: { 'organization_fact:Bellcrest/fee': { front: { value: ['[AMOUNT_c3_1]', '[AMOUNT_b2_1]'] }, notCompared: true, earlier: ['a1'], challenged: ['a2'] } },
                moved: { a1: [['value', '[AMOUNT_a1_1]', 'not compared', ['[AMOUNT_c3_1]', 'm3', '2040-03-08'], ['[AMOUNT_b2_1]', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with values compared as they are written alone (toldIn, the identities' roots): one keeper said to have taken another's
        // place, both names one organization's.
        { name: 'moved, never: another name of the same identity, in a value and in its words', ...base, classes: [['Arrowmill Ltd', 'Arrowmill Limited']], memories: days.slice(0, 2),
            records: [keeper('k1', 'm1', ltd), keeper('k2', 'm2', limited, changes), { ...keeper('w1', 'm1', `${ltd} and its crew`), key: { organization: 'Bellcrest', attribute: 'watch' } },
                { ...keeper('w2', 'm2', `${limited} and its crew`, changes), key: { organization: 'Bellcrest', attribute: 'watch' } }],
            expect: { units: { 'organization_fact:Bellcrest/keeper': { front: { value: [limited] }, earlier: ['k1'] },
                'organization_fact:Bellcrest/watch': { front: { value: [`${limited} and its crew`] }, earlier: ['w1'] } }, moved: {} } },
        // @lesson -- red with two values of one form taken for one identity's whatever their roots, or whatever their words (toldIn's words and
        // roots): a new keeper, or a new role of the same one, told to no one.
        { name: 'moved: another identity, and other words of the same one', ...base, classes: [['Arrowmill Ltd', 'Arrowmill Limited']], memories: days.slice(0, 2),
            records: [keeper('k1', 'm1', ltd), keeper('k2', 'm2', other, changes), { ...keeper('w1', 'm1', `${ltd} and its crew`), key: { organization: 'Bellcrest', attribute: 'watch' } },
                { ...keeper('w2', 'm2', `${limited} and no crew`, changes), key: { organization: 'Bellcrest', attribute: 'watch' } }],
            expect: { units: { 'organization_fact:Bellcrest/keeper': { front: { value: [other] }, earlier: ['k1'] },
                'organization_fact:Bellcrest/watch': { front: { value: [`${limited} and no crew`] }, earlier: ['w1'] } },
                moved: { k1: [['value', ltd, 'now', [other, 'm2', '2040-03-05']]], w1: [['value', `${ltd} and its crew`, 'now', [`${limited} and no crew`, 'm2', '2040-03-05']]] } } },
        { name: 'moved, never: an occurrence called off, whose statements follow no other', ...base, memories: days.slice(0, 2),
            records: [{ id: 'meet', memory: 'm1', type: 'event', key: { name: 'survey', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: { outcome: 'none yet' } },
                { id: 'off', memory: 'm2', type: 'event', key: { name: 'survey', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: {}, kind: 'ends' }],
            expect: { entries: { 'event:survey/2040-07-01/west room/crew': { status: 'ended', min: 1, max: 1 } }, moved: {} } },
        // @lesson -- red with a fact named by its key's words alone (displacementsOf, `fact`): a note of a berth closed, and the berth read as closed.
        { name: 'moved: one of two facts of one key, of two types: the row told which it is', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { text: 'Quay one is open, and so is the note of it.' }), at('m2', '05', 2, HARBOUR, { text: 'The note of quay one is closed.' })],
            records: [berth('s1', 'm1', open), berth('n1', 'm1', open, note), berth('n2', 'm2', closed, { ...note, ...changes })],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] } }, [NOTE]: { front: { status: ['closed'], finding: ['a crack'] } } },
                moved: { n1: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with a line of a record whose key is not stated naming no fact (displacementsOf, `fact`): its end read as another's of its passage.
        { name: 'moved: a fact whose key is not stated, ended by its own period: the row told of what type it is, and that its key is not stated', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { text: 'Quay one is open; another one was, to the end of February.' })],
            records: [berth('s1', 'm1', open), berth('x', 'm1', { status: 'open' }, { key: { berth: null }, period: ['2040-01-01', '2040-03-01'] })],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] } } }, moved: { x: [['status', 'open', 'ended', '2040-03-01']] }, proved: { x: { status: [] } } } },
        // @lesson -- red with a passage of more than one fact saying of none which its line is about (displacementsOf, `fact`).
        { name: 'moved: a line of a table whose other lines stand: the row told which line it is', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { said: false, table: true, text: 'berth | status\nquay one | open\nquay two | open\nquay three | open' }),
                at('m2', '05', 2, HARBOUR, { said: false, text: 'Quay two is closed since today.' })],
            records: ['quay one', 'quay two', 'quay three'].map((name, i) => berth(`l${i + 1}`, 'm1', { status: 'open' }, { key: { berth: name } }))
                .concat(berth('c2', 'm2', { status: 'closed' }, { ...changes, key: { berth: 'quay two' } })),
            expect: { units: { 'survey_item:quay two': { front: { status: ['closed'] }, earlier: ['l2'] }, 'survey_item:quay one': { front: { status: ['open'] } } },
                moved: { l2: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with what a reader may not read telling them what no longer holds (frontsOf, the reader's own units): a private word's
        // value, its writer and its document handed to another.
        { name: 'moved, never: a later statement the reader may not read', ...base, memories: [at('m1', '01', 1), at('m2', '05', 2, HARBOUR, { readers: [HARBOUR] })],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', closed, changes)],
            expect: { units: { [ONE]: { front: { status: ['open'], finding: ['a crack'] } } }, moved: {} } },
        // @lesson -- red with the words that displace a row told of nothing that moved since (displacementsOf, the displacing passage's records), or
        // with what they say as what holds told again as the row's own.
        { name: 'moved: a row displaced by words of which one value moved since: told of those words too', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { text: 'Quay one is open, with a crack.' }), at('m2', '05', 2, HARBOUR, { text: 'Quay one is closed, and was patched.' }),
                at('m3', '08', 3, HARBOUR, { text: 'Quay one opened again.' })],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed', finding: 'patched' }, changes), berth('s3', 'm3', { status: 'reopened' }, changes)],
            expect: { units: { [ONE]: { front: { status: ['reopened'], finding: ['patched'] }, earlier: ['s1'] } },
                search: { m1: { displacedBy: 'm2', now: 'Quay one is closed, and was patched.' }, m2: { displacedBy: null, now: null } },
                moved: { s1: [['finding', 'a crack', 'now', ['patched', 'm2', '2040-03-05']], ['status', 'open', 'now', ['reopened', 'm3', '2040-03-08']]],
                    s2: [['status', 'closed', 'now', ['reopened', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with a unit read again for a record of those words that stands nowhere in it (displacementsOf, the second round): each value of the row's
        // told twice, and counted so among those left out.
        { name: 'moved: a row displaced by words that also correct nothing: each value told once', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { text: 'Quay one is open, with a crack.' }), at('m2', '05', 2, HARBOUR, { text: 'Quay one is closed, and was patched. That was wrong.' }),
                at('m3', '08', 3, HARBOUR, { text: 'Quay one opened again.' })],
            records: [berth('s1', 'm1', open), berth('s2', 'm2', { status: 'closed', finding: 'patched' }, changes), berth('blank1', 'm2', {}, { kind: 'corrects' }), berth('s3', 'm3', { status: 'reopened' }, changes)],
            expect: { units: { [ONE]: { front: { status: ['reopened'], finding: ['patched'] }, earlier: ['s1'] } },
                search: { m1: { displacedBy: 'm2', now: 'Quay one is closed, and was patched. That was wrong.' }, m2: { displacedBy: null, now: null } },
                moved: { s1: [['finding', 'a crack', 'now', ['patched', 'm2', '2040-03-05']], ['status', 'open', 'now', ['reopened', 'm3', '2040-03-08']]],
                    s2: [['status', 'closed', 'now', ['reopened', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with a value found wrong left to the words that displace its row, which give the right one alone (displacementsOf, what is kept): a status
        // that never was, given as what it was before.
        { name: 'moved: a row displaced by a correction, whose words give the right value alone: that its own never held said still', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { text: 'Quay one is open.' }), at('m2', '05', 2, HARBOUR, { text: 'Quay one is closed.' })],
            records: [berth('s1', 'm1', { status: 'open' }), berth('s2', 'm2', { status: 'closed' }, { kind: 'corrects', wrong: { status: 'open' } })],
            expect: { units: { [ONE]: { front: { status: ['closed'] }, corrected: ['s1'] } }, search: { m1: { displacedBy: 'm2', now: 'Quay one is closed.' }, m2: { displacedBy: null, now: null } },
                moved: { s1: [['status', 'open', 'never held, now', ['closed', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with an amount left to the words that displace its row, which give another write's (displacementsOf, what is kept): one its writer said
        // again, equal to it or not, read as a fee that changed, no line saying that nobody compared the two.
        { name: 'moved: a row displaced by its writer\'s later word of the same amount or another: that nobody compared the two said still', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { text: 'The fee of Bellcrest is [AMOUNT_a1_1].' }), at('m2', '05', 2, HARBOUR, { text: 'The fee of Bellcrest is [AMOUNT_b2_1].' })],
            records: [amount('a1', 'm1', '[AMOUNT_a1_1]'), amount('a2', 'm2', '[AMOUNT_b2_1]')],
            expect: { units: { 'organization_fact:Bellcrest/fee': { front: { value: ['[AMOUNT_b2_1]'] }, earlier: ['a1'] } },
                search: { m1: { displacedBy: 'm2', now: 'The fee of Bellcrest is [AMOUNT_b2_1].' }, m2: { displacedBy: null, now: null } },
                moved: { a1: [['value', '[AMOUNT_a1_1]', 'not compared', ['[AMOUNT_b2_1]', 'm2', '2040-03-05']]] } } },
        // @lesson -- red with an amount of one write, or one that took a word's place, told of a row whose displacing words give it (otherWrites): the row's own line
        // said again, as of two values nobody compared.
        { name: 'moved: a row displaced by words that give another amount of its own write, or an amount for a word: theirs to say alone', ...base,
            memories: [at('m1', '05', 1, HARBOUR, { said: false, text: 'The fee of Bellcrest was [AMOUNT_a1_1].', body: 'It is [AMOUNT_a1_2] since the first.' }), at('m2', '06', 2, HARBOUR, { text: 'The toll of Bellcrest is free.' }),
                at('m3', '08', 3, HARBOUR, { text: 'The toll of Bellcrest is [AMOUNT_c3_1].' })],
            records: [amount('a1', 'm1', '[AMOUNT_a1_1]', { period: ['2040-02-01', null] }), amount('a2', 'm1', '[AMOUNT_a1_2]', { ...changes, period: ['2040-03-01', null], place: 'body' }),
                ...[amount('t1', 'm2', 'free'), amount('t2', 'm3', '[AMOUNT_c3_1]', changes)].map((r) => ({ ...r, key: { ...r.key, attribute: 'toll' } }))],
            expect: { units: { 'organization_fact:Bellcrest/fee': { front: { value: ['[AMOUNT_a1_2]'] }, earlier: ['a1'] }, 'organization_fact:Bellcrest/toll': { front: { value: ['[AMOUNT_c3_1]'] }, earlier: ['t1'] } },
                moved: { a1: [['value', '[AMOUNT_a1_1]', 'now', ['[AMOUNT_a1_2]', 'm1', '2040-03-05']]], t1: [['value', 'free', 'now', ['[AMOUNT_c3_1]', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with what another passage of a replacing memory states told of the words that displace a row (displacementsOf, the passage of
        // the words): a value those words never gave said no longer to hold in them.
        { name: 'moved: a row displaced by the first words of a memory that replaced it, whose body states a value moved since: told of its own alone', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { said: false, text: 'Quay one is open.' }), at('m2', '05', 2, HARBOUR, { replaces: { memory: 'm1', because: 'changed' }, text: 'A note of the quays.', body: 'One is closed, and mended.' }),
                at('m3', '08', 3, HARBOUR, { text: 'Quay one opened again.' })],
            records: [berth('s1', 'm1', { status: 'open' }), berth('s2', 'm2', { status: 'closed', finding: 'mended' }, { place: 'body' }), berth('s3', 'm3', { status: 'reopened' }, changes)],
            expect: { units: { [ONE]: { front: { status: ['reopened'], finding: ['mended'] }, earlier: ['s1'] } },
                search: { m1: { displacedBy: 'm2', now: 'A note of the quays.' }, m3: { displacedBy: null, now: null } },
                moved: { s1: [['status', 'open', 'now', ['reopened', 'm3', '2040-03-08']]], s2: [['status', 'closed', 'now', ['reopened', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with a value held to what the words that displace its row say of another fact (displacementsOf, the unit of each): one berth's
        // status taken for the other's, and told to no one gone.
        { name: 'moved: a row of two facts displaced by words of one of them, which say of it what holds of the other: told of the other by its own statement', ...base,
            memories: [at('m1', '01', 1, HARBOUR, { text: 'Quay one is open, and so is quay two.' }), at('m2', '05', 2, HARBOUR, { text: 'Quay one is closed.' }),
                at('m3', '08', 3, HARBOUR, { text: 'Quay two is closed.' })],
            records: [berth('one', 'm1', { status: 'open' }), berth('two', 'm1', { status: 'open' }, { key: { berth: 'quay two' } }), berth('one-shut', 'm2', { status: 'closed' }, changes),
                berth('two-shut', 'm3', { status: 'closed' }, { ...changes, key: { berth: 'quay two' } })],
            expect: { units: { [ONE]: { front: { status: ['closed'] }, earlier: ['one'] }, 'survey_item:quay two': { front: { status: ['closed'] }, earlier: ['two'] } },
                search: { m1: { displacedBy: 'm3', now: 'Quay two is closed.' }, m2: { displacedBy: null, now: null }, m3: { displacedBy: null, now: null } },
                moved: { one: [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]], two: [['status', 'open', 'now', ['closed', 'm3', '2040-03-08']]] } } },
        // @lesson -- red with a statement of no value told nothing where its state ended (toldIn, the state itself).
        { name: 'moved: a state of no value, ended', ...base, memories: days.slice(0, 2),
            records: [{ id: 'warden', memory: 'm1', type: 'person_role', key: { holder: 'Lena Ortiz', role: 'warden', organization: 'Bellcrest' }, values: {} },
                { id: 'left', memory: 'm2', type: 'person_role', key: { holder: 'Lena Ortiz', role: 'warden', organization: 'Bellcrest' }, values: {}, kind: 'ends', ended: [] }],
            expect: { units: { 'person_role:Lena Ortiz/warden/Bellcrest': { ended: ['_state'], earlier: ['warden'] } }, moved: { warden: [['_state', null, 'ended', '2040-03-05']] } } },
    ];
}
/** What a case expects of the search: by memory, the memory displacing its row and `now`, that memory's text; none for a row displaced by none. */
type SearchExpect = Readonly<Record<string, { readonly displacedBy: string | null; readonly now: string | null }>>;
/** The two cases whose expected answers read a document's covered period as attesting its statements over it, which the rule does not. */
const WITHDRAWN = new Set(['periods-prove-a-change', 'year-report-before-the-move']);
/**
 * The cases whose memories hold what no write of the product carries, and what the product reads instead: a provenance a memory declares,
 * which no payload holds, so that two memories of one agent are its own later word; and a version that records no speaker, while every
 * version records the one its door declared or the credential's own, so that an app's two memories of itself are one unit of its writer.
 */
const UNWRITTEN = new Map<string, Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>>([
    ['agent-relays-two-sources', { 'organization_fact:Arrowmill/pool opens': { value: ['06:00'] } }],
    ['no-speaker-recorded', { 'preference:self(ns-app)/meetings': { value: ['afternoons'] } }],
]);

let s: ScratchDatabase;
/** The vector every passage's question and every record is given: each as near as the others, every one found. */
const NEAR = [1, ...new Array<number>(EMBEDDING_DIMENSIONS - 1).fill(0)];
const SPACE = 'space-holds';
const OWNER = 'owner';
const READER = 'reader';
const amountOf = (text: string) => text.replace(/\[(AMOUNT|ADDRESS|DOB)_([a-z0-9]+)_(\d+)\]/g, (_m, t: string, ns: string, n: string) => `[${t}_${md5(ns).slice(0, 16)}_${n}]`);
const nextDay = (day: string, n = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** A preference of a person, which no base type holds: the cases' own, declared. */
const PREFERENCE = {
    typeName: 'preference', version: 1, origin: 'declared' as const, standard: null, description: 'A preference someone states: about what, and what they prefer.',
    fields: [{ name: 'who', type: 'string', description: 'whose preference', required: false }, { name: 'topic', type: 'string', description: 'about what', required: false },
        { name: 'value', type: 'string', description: 'what they prefer', required: false }],
    unitKey: ['who', 'topic'], personalValues: [], period: null, succession: 'state' as const, subject: [['who']], reference: null, commonOrder: false,
};
/** A survey's item, one a berth, which agents hand each other: a type that keeps a common order, and its twin that keeps none. */
const SURVEY = {
    typeName: 'survey_item', version: 1, origin: 'declared' as const, standard: null, description: 'An item of a survey: a berth, its status and what was found.',
    fields: [{ name: 'berth', type: 'string', description: 'the berth', required: false }, { name: 'status', type: 'string', description: 'open or closed', required: false },
        { name: 'finding', type: 'string', description: 'what was found', required: false }],
    unitKey: ['berth'], personalValues: [], period: null, succession: 'state' as const, subject: [['berth']], reference: null, commonOrder: true,
};
const SURVEY_NOTE = { ...SURVEY, typeName: 'survey_note', commonOrder: false };
/** A rate valid over a span of days, which no base type holds: a state whose period runs from one date to another. */
const RATE = {
    typeName: 'rate', version: 1, origin: 'declared' as const, standard: null, description: 'A rate and the days it is valid.',
    fields: [{ name: 'item', type: 'string', description: 'what it is the rate of', required: false }, { name: 'value', type: 'string', description: 'the rate', required: false },
        { name: 'valid_from', type: 'date', description: 'from', required: false }, { name: 'valid_to', type: 'date', description: 'to', required: false }],
    unitKey: ['item'], personalValues: [], period: { from: 'valid_from', to: 'valid_to' }, succession: 'state' as const, subject: [['item']], reference: null,
    commonOrder: false,
};
/** A ferry's sailing, which no base type holds: an occurrence keyed by its legs, each from one port to the next, and its day. */
const SAILING = {
    typeName: 'sailing', version: 1, origin: 'declared' as const, standard: null, description: 'A sailing of a ferry: its legs, each from a port to the next, and its day.',
    fields: [{ name: 'legs', type: 'list', description: 'its legs, each from a port to the next', required: false },
        { name: 'day', type: 'date', description: 'the day it sails', required: false }],
    unitKey: ['legs', 'day'], personalValues: [], period: { at: 'day' }, succession: 'each' as const, subject: [['legs']], reference: null, commonOrder: false,
};
const CONTRACTS = new Map([...BASE_VOCABULARY, PREFERENCE, SURVEY, SURVEY_NOTE, RATE, SAILING].map((t) => [t.typeName, t]));

/** A case's writer as the product holds it: a person speaks as a subject of her own, an agent as an app with its key. */
function writerOf(writer: string) {
    const [ns, speaker] = writer.includes('/') ? writer.split('/') as [string, string] : [writer, 'agent'];
    return speaker === 'agent'
        ? { ownerKind: 'app', ownerId: `app_${md5(`app/${ns}`).slice(0, 24)}`, key: `key_${md5(`key/${ns}`).slice(0, 24)}`, speaker }
        : { ownerKind: 'subject', ownerId: ns, key: null, speaker };
}

/** A record's fields as its stage writes them: an entity field a tag of its name, every other value as written, the type's period's day. */
function fieldsOf(r: Rec) {
    const contract = CONTRACTS.get(r.type)!;
    const types = new Map(contract.fields.map((f) => [f.name, f.type]));
    const out: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(r.key)) {
        if (value === null) continue;
        out[field] = typeof value !== 'string' ? value.map((e) => e.replace(NAMED, (_m, name: string) => tagOf('ORGANIZATION', name)))
            : types.get(field) === 'entity' && value !== 'self' ? tagOf(field === 'holder' ? 'PERSON' : 'ORGANIZATION', value)
            : types.get(field) === 'list' ? [value] : value;
    }
    for (const [field, value] of Object.entries(r.values)) out[field] = amountOf(value);
    const period = contract.period as Record<string, string> | null;
    if (period?.within !== undefined && r.period !== undefined) out[period.within] = `[${r.period[0]},${r.period[1]})`;
    if (period?.at !== undefined && r.at !== undefined) out[period.at] = r.at;
    if (period?.by !== undefined && r.at !== undefined) out[period.by] = r.at;
    return out;
}

/** A record's unit key as its stage writes it: its subject's group whole, else no unit; [type, participants, the keyed words], a list a set in code point order. */
function unitKeyOf(r: Rec, fields: Record<string, unknown>) {
    const contract = CONTRACTS.get(r.type)!;
    if (contract.unitKey.length === 0) return null;
    const group = contract.subject.find((g) => g.every((f) => fields[f] !== undefined));
    if (group === undefined) return null;
    const keyed = contract.reference !== null && fields[contract.reference] !== undefined ? [...group, contract.reference]
        : contract.unitKey.filter((f) => !contract.subject.some((g) => g !== group && g.includes(f)));
    const words: Record<string, unknown> = {};
    for (const f of keyed) if (fields[f] !== undefined) words[f] = Array.isArray(fields[f]) ? [...new Set(fields[f] as string[])].sort(byCodePoint) : fields[f];
    const handles = [...new Set(JSON.stringify(words).match(TAGS) ?? [])].sort();
    return [r.type, handles, words];
}

/** A record's period as its stage writes it: an occurrence's one day both its bounds; a type's `at` or deadline its day; a relative time on an attested day. */
function periodOf(r: Rec, fields: Record<string, unknown>, m: Memory): string | null {
    const contract = CONTRACTS.get(r.type)!;
    const period = contract.period as Record<string, string> | null;
    if (r.relative !== undefined) {
        if (!m.statedAttested) return null;
        const from = nextDay(m.stated, r.relative.days);
        return `[${from},${nextDay(from, r.relative.length)})`;
    }
    // A day of the `at` form wider than a day -- a month, a year --, which the stage writes as the span it names.
    if (r.at !== undefined && r.period !== undefined) return `[${r.period[0] ?? ''},${r.period[1] ?? ''})`;
    // A value of the `at` or `by` form that names a day is its period; words that name none the stage keeps as words, with no period.
    const day = period?.at ?? period?.by;
    if (day !== undefined && typeof fields[day] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fields[day] as string)) return `[${fields[day]},${nextDay(fields[day] as string)})`;
    if (contract.succession === 'each' && typeof fields.date === 'string') return `[${fields.date},${nextDay(fields.date)})`;
    if (r.period !== undefined) return `[${r.period[0] ?? ''},${r.period[1] ?? ''})`;
    return null;
}

/** One case's world: its project, its catalog, a document a memory at its third stage, its records, the grant any writer closing names. */
async function worldOf(c: HoldsCase, n: number) {
    const project = `prj-holds-${n}`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${OWNER}, 'Holds')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, ${SPACE}, 'A Space')`;
    await s.db.insert(recordTypes).values([...CONTRACTS.values()].map((t) => ({ ...t, projectId: project })));
    const typeIds = new Map((await s.sql<Array<{ type_name: string; type_id: string }>>`SELECT type_name, type_id FROM core.record_types WHERE project_id = ${project}`)
        .map((r) => [r.type_name, r.type_id]));
    const docs = new Map<string, { id: string; version: number; fingerprint: string; owner: ReturnType<typeof writerOf>; published: boolean; memory: Memory }>();
    for (const m of c.memories) {
        const id = `doc_${md5(`${c.name}/${m.id}`)}`;
        docs.set(m.id, { id, version: m.version ?? 1, fingerprint: md5(id).repeat(2), owner: writerOf(m.writer), published: m.readers === undefined, memory: m });
    }
    for (const m of c.memories) {
        const d = docs.get(m.id)!;
        const replaced = m.replaces === undefined ? undefined : docs.get(m.replaces.memory);
        const publication = d.published ? spacePublicationOf({ projectId: project, clusterId: SPACE, ownerId: d.owner.ownerId, memoryId: d.id, sourceDigest: 'c'.repeat(64) }) : null;
        const said = m.said;
        await s.sql`INSERT INTO core.documents ${s.sql({ project_id: project, cluster_id: SPACE, document_id: d.id, owner_kind: d.owner.ownerKind, owner_id: d.owner.ownerId,
            source_doc: said ? `mem_${md5(d.id)}` : `pdf_${md5(d.id).slice(0, 16)}`, received_version: d.version })}`;
        const issued = !said && m.statedAttested ? m.stated : null;
        const briefed = issued !== null || m.covers !== undefined;
        const briefNs = md5(`brief/${d.id}`).slice(0, 16);
        await s.sql.begin(async (tx) => {
            if (briefed) {
                await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: project, ns: briefNs, owner_kind: 'family', cluster_id: SPACE, memory_id: d.id.slice(4), masked_by: 'TEST' })}`;
            }
            await tx`UPDATE core.documents SET version = ${d.version}, stage = 3, version_at = ${`${m.stated}T12:00:00Z`}, version_ticket = ${m.ticket},
                speaker = ${d.owner.speaker}, source = ${said ? 'said' : 'document'}, source_fingerprint = ${d.fingerprint}, erasure_mark = ${[d.version, 3, 0]},
                records_mark = 0, coverage = ${tx.json({})}, space_publication = ${publication === null ? null : tx.json(publication)},
                records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: said ? 1 : 0 })},
                brief = ${briefed ? tx.json({ title: 'A document', kind: 'notice' }) : null}, brief_ns = ${briefed ? briefNs : null},
                document_period = ${m.covers === undefined ? null : `[${m.covers[0]},${m.covers[1]})`},
                document_period_label = ${m.covers === undefined ? null : 'as the document says'}, issued = ${issued},
                administered = ${m.mandate === true}, writer_key = ${d.owner.key},
                replaces_document = ${replaced?.id ?? null}, replaces_version = ${replaced === undefined ? null : m.replaces!.version ?? replaced.version},
                replaces_because = ${m.replaces?.because ?? null}
                WHERE project_id = ${project} AND document_id = ${d.id}`;
            for (const ordinal of [1, 2]) {
                const text = (ordinal === 2 ? m.body : undefined) ?? m.text ?? `The memory ${m.id}.`;
                await tx`INSERT INTO core.passages ${tx({ project_id: project, document_id: d.id, version: d.version, ordinal, page: 1,
                    text, is_table: m.table === true && ordinal === 1, tags: [...new Set(text.match(TAGS) ?? [])].sort(), mention_lookup: tx.json([]), space_key: md5(`${project}/${SPACE}`) })}`;
                await tx`INSERT INTO core.passage_lexicon ${tx({ space_key: md5(`${project}/${SPACE}`), project_id: project, cluster_id: SPACE, document_id: d.id, ordinal,
                    owner_kind: d.owner.ownerKind, owner_id: d.owner.ownerId, space_publication: publication === null ? null : tx.json(publication),
                    lexicon: lexicalText(text), source: said ? 'said' : 'document' })}`;
            }
            for (const r of c.records.filter((x) => x.memory === m.id)) {
                const fields = fieldsOf(r);
                const key = unitKeyOf(r, fields);
                const kind = r.kind ?? 'states';
                const marks = kind === 'ends' ? Object.fromEntries((r.ended ?? []).map((f) => [f, null]))
                    : kind === 'corrects' ? Object.fromEntries([...new Set([...Object.keys(r.values), ...Object.keys(r.wrong ?? {})])]
                        .map((f) => [f, r.wrong?.[f] === undefined || r.wrong[f] === null ? null : amountOf(r.wrong[f]!)])) : null;
                const memoryId = md5(`${c.name}/${r.id}`);
                const content = `${r.type} ${JSON.stringify(fields)}`;
                const tags = [...new Set(`${content} ${JSON.stringify([key, marks])}`.match(TAGS) ?? [])].sort();
                const ns = memoryId.slice(-16);
                await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: project, ns, owner_kind: 'family', cluster_id: SPACE, memory_id: memoryId, masked_by: 'TEST' })}`;
                await tx`INSERT INTO core.memories ${tx({ project_id: project, cluster_id: SPACE, memory_id: memoryId, owner_kind: d.owner.ownerKind, owner_id: d.owner.ownerId,
                    source: said ? 'said' : 'document', memory_type: r.type, type_version: 1, type_id: typeIds.get(r.type)!, content, extracted_fields: tx.json(fields as never),
                    space_publication: !d.published ? null : tx.json(spacePublicationOf({ projectId: project, clusterId: SPACE, ownerId: d.owner.ownerId, memoryId,
                        sourceDigest: 'c'.repeat(64) })), tags, entity_anchors: tags, tier3_ns: ns,
                    event_period: periodOf(r, fields, m), event_period_label: periodOf(r, fields, m) === null ? null : 'as the record states it',
                    unit_key: key === null ? null : tx.json(key as never), asserts: kind, mark_fields: marks === null ? null : tx.json(marks as never),
                    document_id: d.id, document_version: d.version, source_fingerprint: d.fingerprint, passage_ordinal: r.place === 'body' ? 2 : 1, erasure_mark: 0 })}`;
                await tx`INSERT INTO core.record_vectors ${tx({ space_key: md5(`${project}/${SPACE}`), project_id: project, cluster_id: SPACE, memory_id: memoryId,
                    embedding: `[${NEAR.join(',')}]`, embedding_model: EMBEDDING_SPACE_STAMP })}`;
                for (const [i, participant] of ((key?.[1] ?? []) as string[]).entries()) {
                    await tx`INSERT INTO core.record_participants ${tx({ project_id: project, cluster_id: SPACE, memory_id: memoryId, ordinal: i + 1, participant, role: 'subject' })}`;
                }
            }
        });
    }
    if ((c.authority ?? 'own') === 'any' || c.granted !== undefined) {
        const apps = c.grantees?.map((writer) => writerOf(writer).ownerId).sort()
            ?? [...new Set([...docs.values()].filter((d) => d.owner.ownerKind === 'app').map((d) => d.owner.ownerId))].sort();
        const scopes = Array.isArray(c.granted) ? c.granted : [...new Set(c.records.map((r) => r.type))];
        for (const scope of scopes) {
            await s.sql`INSERT INTO core.closing_grants ${s.sql({ project_id: project, grant_id: `grt_${md5(`${c.name}/${scope}`).slice(0, 24)}`, writers: apps,
                type_id: scope === SPACE_SCOPE ? null : typeIds.get(scope)!, cluster_id: scope === SPACE_SCOPE ? SPACE : null, granted_by: OWNER,
                granted_at: new Date(), idempotency_key_digest: md5(`${project}/${scope}`).repeat(2), request_fingerprint: md5(c.name).repeat(2) })}`;
        }
    }
    // A class of the case's one generation: each name's identity, the first the root of the others.
    if (c.classes !== undefined) {
        await s.sql`INSERT INTO core.identity_generations ${s.sql({ project_id: project, generation: 1, published_at: new Date(), erasure_mark: 0 })}`;
        for (const names of c.classes) {
            const ids = names.map((name) => tagOf('ORGANIZATION', name).slice(-17, -1));
            for (const id of ids) {
                await s.sql`INSERT INTO core.entity_identity ${s.sql({ project_id: project, entity_id: id, entity_class: 'name', entity_type: 'ORGANIZATION', commitment: `${id}${md5(id)}${id}` })}`;
            }
            for (const id of ids.slice(1)) await s.sql`INSERT INTO core.identity_roots ${s.sql({ project_id: project, generation: 1, entity_id: id, root_id: ids[0]! })}`;
        }
    }
    const recordOf = new Map(c.records.map((r) => [md5(`${c.name}/${r.id}`), r.id]));
    return { project, recordOf, docs };
}

/** The case's reader, in its world's Space, at its generation. */
const readOf = (c: HoldsCase, project: string): StoreRead & { generation: number } => ({ reader: { kind: 'subject', subject: READER } satisfies MemoryReader,
    scope: { projectId: project, clusterIds: [SPACE] }, generation: c.classes === undefined ? 0 : 1 });

/** Every unit of a type the case's reader reads at the case's day, page after page to `complete`, each with its case's name. */
async function unitsOf(c: HoldsCase, project: string, type: string, where: Record<string, unknown> = {}) {
    const read = readOf(c, project);
    const rows: UnitRow[] = [];
    let cursor: unknown;
    for (;;) {
        const reply = await records(s.db, read, { type, where, ...(cursor === undefined ? {} : { cursor }) }, { now: () => Date.parse(`${c.day}T12:00:00Z`) });
        assert.ok(!('error' in reply), JSON.stringify(reply));
        if (process.env.HOLDS_DEBUG !== undefined) console.log(JSON.stringify(reply));
        const page = reply as RecordsReply;
        rows.push(...page.rows);
        if (page.complete) return rows;
        cursor = page.next_cursor;
    }
}

/**
 * The name a case gives a unit: its type, its key's words in the key's order, each tag its class's first name or its own, a list the set of
 * its elements so named; a `self` its writer's, a flow its period.
 */
function nameOf(c: HoldsCase, type: string, row: UnitRow, recordOf: Map<string, string>): string {
    const contract = CONTRACTS.get(type)!;
    const words = (row.unit ?? {}) as Record<string, unknown>;
    const listed = c.records.flatMap((r) => Object.values(r.key).flatMap((v) => (typeof v === 'string' || v === null ? [] : v.flatMap((e) => [...e.matchAll(NAMED)].map((m) => m[1]!)))));
    const back = (value: unknown): string => {
        if (Array.isArray(value)) return [...new Set(value.map((e) => String(e).replace(TAGS, (tag) => back(tag))))].sort().join(',');
        const text = String(value);
        for (const name of [...c.records.flatMap((r) => Object.values(r.key).filter((v): v is string => typeof v === 'string')), ...listed]) {
            if (text === tagOf('ORGANIZATION', name) || text === tagOf('PERSON', name)) return c.classes?.find((names) => names.includes(name))?.[0] ?? name;
        }
        return text;
    };
    const anyRecord = [...Object.values(row.front).flat().flatMap((v) => v.said_by.map((x) => x.id[1])),
        ...(['earlier', 'corrected', 'proposed', 'planned', 'challenged', 'unplaced'] as const).flatMap((l) => (row[l]?.newest ?? []).map((id) => id[1]))][0];
    const writer = c.memories.find((m) => m.id === c.records.find((r) => r.id === recordOf.get(anyRecord ?? ''))?.memory)?.writer ?? '';
    const memory = c.memories.find((m) => m.id === c.records.find((r) => r.id === recordOf.get(anyRecord ?? ''))?.memory)?.id ?? '';
    const period = contract.period as Record<string, string> | null;
    const keys = contract.reference !== null && words[contract.reference] !== undefined
        ? [...(c.records.find((r) => r.type === type && r.key[contract.reference!] === words[contract.reference!]) === undefined ? []
            : Object.keys(c.records.find((r) => r.type === type && r.key[contract.reference!] === words[contract.reference!])!.key))]
        : contract.unitKey.filter((f) => f !== period?.within);
    const source = contract.reference !== null && words[contract.reference] !== undefined
        ? c.records.find((r) => r.type === type && r.key[contract.reference!] === words[contract.reference!])!.key : undefined;
    const parts = keys.flatMap((f) => {
        const value = source !== undefined ? source[f] : words[f];
        if (value === undefined || value === null) return [];
        if (value === 'self') return [`self(${writer.includes('/') || UNWRITTEN.has(c.name) ? writer : `${writer}#${memory}`})`];
        return [source !== undefined ? String(value) : back(value)];
    });
    const flow = period?.within !== undefined && typeof words[period.within] === 'string'
        ? `/${(words[period.within] as string).slice(1, -1).replace(',', '..')}` : '';
    return `${type}:${parts.join('/')}${flow}`;
}

const valueBack = (value: string) => value.replace(/\[(AMOUNT|ADDRESS|DOB)_([0-9a-f]{16})_(\d+)\]/g, (m) => {
    for (const c of CASES) for (const r of c.records) for (const v of [...Object.values(r.values), ...Object.values(r.wrong ?? {})]) {
        if (v !== null && amountOf(v) === m) return v;
        for (const t of (v ?? '').match(/\[(AMOUNT|ADDRESS|DOB)_[a-z0-9]+_\d+\]/g) ?? []) if (amountOf(t) === m) return t;
    }
    return m;
});

/** What of a record or of a row no longer holds, as a reply gives it (rows.ts, noLongerHolds). */
type Entry = {
    readonly field: string; readonly value: string | null; readonly never_held?: true; readonly ended?: string | null; readonly undecided?: true; readonly not_compared?: true;
    readonly now?: ReadonlyArray<{ readonly value: string; readonly since?: string; readonly document?: string; readonly by?: string; readonly record: readonly [string, string]; readonly day: string }>;
    readonly proved_by?: ReadonlyArray<{ readonly document: string; readonly record?: readonly [string, string] }>;
};
/** The memory each document of a case is. */
const memoriesOf = (docs: ReadonlyMap<string, { readonly id: string }>) => new Map([...docs].map(([memory, d]) => [d.id, memory]));
/** What of a record or of a row no longer holds as the model is told it, in a case's names, by its fields. */
function toldBy(entries: unknown, docs: ReadonlyMap<string, { readonly id: string }>): Told[] {
    const memoryOf = memoriesOf(docs);
    return ((entries ?? []) as Entry[]).map((m): Told => {
        const value = m.value === null ? null : valueBack(m.value);
        const never = m.never_held === true ? 'never held, ' as const : '' as const;
        return m.now === undefined ? [m.field, value, `${never}ended`, m.ended ?? null] : [m.field, value, `${never}${m.undecided === true ? 'undecided' : m.not_compared === true ? 'not compared' : 'now'}`,
            ...m.now.map((v) => [valueBack(v.value), memoryOf.get(v.document ?? v.by!) ?? v.document ?? v.by!, v.day.replace(/^received /u, '')] as const)];
    }).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/**
 * What a case's model is told that no statement it follows says (Entry): a value held since another day than its unit's front has, or since one no
 * statement followed is dated by, or since no day where one of those in front that state it is; a receipt as a statement's day; an end, or that
 * a value never held, by no statement followed, where its own is not what ends it.
 */
function unproved(c: HoldsCase, units: readonly UnitRow[], entries: ReadonlyMap<string, readonly Entry[]>, docs: ReadonlyMap<string, { readonly id: string }>, recordOf: ReadonlyMap<string, string>): string[] {
    const memoryOf = memoriesOf(docs);
    const datesOf = (memory: string) => c.memories.filter((m) => m.id === memory).flatMap((m) => [m.stated, m.covers?.[0], ...c.records.filter((r) => r.memory === memory).flatMap((r) => [r.period?.[0], r.at])]);
    return [...entries].flatMap(([id, told]) => told.flatMap((m) => {
        const own = c.records.find((r) => r.id === id)!;
        const followed = [own.memory, ...[...(m.now ?? []), ...(m.proved_by ?? [])].map((v) => memoryOf.get(v.document!)!)];
        const [one, ...more] = m.now ?? [];
        const since = one?.since ?? null;
        const unit = one === undefined || more.length > 0 ? undefined : units.find((u) => (u.front[m.field] ?? []).some((v) => v.said_by.some((x) => x.id[1] === one.record[1])));
        const front = unit?.since?.[m.field] ?? null;
        const stating = (unit?.front[m.field] ?? []).flatMap((v) => v.said_by).map((x) => c.records.find((r) => r.id === recordOf.get(x.id[1]))!.memory);
        const ends = c.memories.find((x) => x.id === own.memory)!.covers?.[1];
        // A day its document does not state, by itself or as the one day it covers, is its receipt's, and said so.
        const stated = (memory: Memory) => memory.statedAttested || (memory.covers !== undefined && Date.parse(memory.covers[1]) - Date.parse(memory.covers[0]) === 86_400_000);
        const bound = (m.now ?? []).filter((v) => v.day.startsWith('received ') === stated(c.memories.find((x) => x.id === memoryOf.get(v.document!))!));
        return [
            ...bound.map((v) => `${id} ${m.field}: ${v.day} for the day of ${memoryOf.get(v.document!)}`),
            ...(since === front || (since === null && !stating.some((memory) => datesOf(memory).includes(front!))) ? [] : [`${id} ${m.field}: since ${String(since)} for ${String(front)}`]),
            ...(since === null || followed.some((memory) => datesOf(memory).includes(since)) ? [] : [`${id} ${m.field}: since ${since}, a day of none of ${followed.join(', ')}`]),
            ...((m.now !== undefined && m.never_held !== true) || (m.proved_by ?? []).length > 0 || (m.ended !== null && [own.period?.[1], ends].includes(m.ended)) ? [] : [`${id} ${m.field}: ended by none`]),
        ];
    }));
}

/** What a row's or a record's entry says beside its field's own (Told): whether it is of the words that displace the row, and what fact it is of. */
type ToldOf = { readonly of?: 'displaced'; readonly fact?: unknown };
type Docs = ReadonlyMap<string, { readonly id: string }>;

/**
 * What a case's reader is told no longer holds: by record, as record_search marks each for the model, `marked` the rest of its mark, for the model and
 * for a client; and its rows, as a search for the model finds them and as a client's does.
 */
async function toldIn(c: HoldsCase, project: string, recordOf: ReadonlyMap<string, string>, docs: Docs) {
    const read = readOf(c, project);
    const search = { ...read, question: c.memories.map((m) => `${m.text ?? `The memory ${m.id}.`} ${m.body ?? ''}`).join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day };
    const records = (forModel: { readonly forModel?: true }) => recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP },
        { now: () => Date.parse(`${c.day}T12:00:00Z`), ...forModel }) as Promise<RecordSearchReply>;
    const [found, client, rows, clients] = await Promise.all([records({ forModel: true }), records({}), searchPassages(s.db, { ...search, forModel: true }), searchPassages(s.db, search)]);
    const marked = [found, client].map((reply) => reply.records.map((r) => [r.id, r.standing, r.closed_by, r.undecided, r.not_compared, r.challenged, r.challenges]));
    const marks: Record<string, readonly Told[]> = Object.fromEntries(found.records.flatMap((r) => {
        const told = toldBy(r.no_longer_holds, docs);
        return told.length === 0 ? [] : [[recordOf.get(r.id[1])!, told] as const];
    }));
    const entries = new Map(found.records.map((r) => [recordOf.get(r.id[1])!, (r.no_longer_holds ?? []) as readonly Entry[]]));
    return { marks, marked, entries, rows, clients };
}

/** A text with each organization's tag its class's first name's: two names of one identity the same. */
const rootedIn = (c: HoldsCase) => (text: string): string => (c.classes ?? []).reduce((all, names) =>
    names.reduce((t, name) => t.replaceAll(tagOf('ORGANIZATION', name), tagOf('ORGANIZATION', names[0]!)), all), text);

/**
 * What the units' fronts, as the records tool reads them, say a case's model is told wrong of the records they name: a value in front told as
 * one that no longer holds, or one of no value in front not told -- but of an occurrence, of an end, of a proposal, of a value still to come
 * and of a correction placed nowhere, told never.
 */
function offTheFronts(c: HoldsCase, units: readonly UnitRow[], marks: Readonly<Record<string, readonly Told[]>>, recordOf: ReadonlyMap<string, string>): string[] {
    const rooted = rootedIn(c);
    const ids = (list: { readonly newest: ReadonlyArray<readonly [string, string]> } | undefined) => (list?.newest ?? []).map((id) => recordOf.get(id[1]));
    return units.flatMap((unit) => {
        const quiet = new Set([unit.proposed, unit.planned, unit.unplaced].flatMap((list) => ids(list as never)));
        const named = new Set([...Object.values(unit.front).flat().flatMap((v) => v.said_by.map((x) => recordOf.get(x.id[1]))), ...unit.occurrence?.said_by.map((x) => recordOf.get(x.id[1])) ?? [],
            ...[unit.challenged, unit.earlier, unit.corrected].flatMap((list) => ids(list as never)), ...quiet]);
        return c.records.filter((r) => named.has(r.id)).flatMap((r) => {
            const told = new Set((marks[r.id] ?? []).map(([field]) => field));
            const gone = unit.occurrence !== undefined || quiet.has(r.id) || r.kind === 'ends' || r.kind === 'proposes' ? []
                : Object.entries(r.values).filter(([field, value]) => !(unit.front[field] ?? []).some((v) => rooted(v.value) === rooted(amountOf(value)))).map(([field]) => field);
            return Object.keys(r.values).filter((field) => told.has(field) !== gone.includes(field)).map((field) => `${r.id} ${field}: ${told.has(field) ? 'told' : 'not told'}`);
        });
    });
}

/**
 * What a row tells the model no longer holds, by its records' marks: its own records' but a value the words that displace it give as what
 * holds now, unless its own never held, or is another write's never compared with it, which those words do not say; then those words' own; each
 * with its fact, its type and its key's words.
 */
function toldOfRow(c: HoldsCase, marks: Readonly<Record<string, readonly Told[]>>, row: FoundPassage, docs: Docs): Array<ToldOf & { readonly told: Told }> {
    const memoryOf = new Map([...docs].map(([memory, d]) => [d.id, memory]));
    const on = (document: string, ordinal: number) => c.records.filter((r) => r.memory === memoryOf.get(document) && (r.place === 'body' ? 2 : 1) === ordinal);
    const words = row.displaced === null ? [] : on(row.displaced.by, row.displaced.nowOrdinal);
    const unit = (r: Rec) => rootedIn(c)(JSON.stringify(unitKeyOf(r, fieldsOf(r)) ?? r.id));
    const given = (r: Rec, told: Told) => told.length === 4 && told[2] === 'now' && words.some((w) => unit(w) === unit(r) && w.values[told[0]] === told[3]![0]);
    const of = (records: readonly Rec[], displacing: boolean) => records.flatMap((r) => (marks[r.id] ?? []).filter((told) => displacing || !given(r, told)).map((told) => ({
        ...(displacing ? { of: 'displaced' as const } : {}), fact: { type: r.type, key: unitKeyOf(r, fieldsOf(r))?.[2] ?? null }, told })));
    return [...of(on(row.documentId, row.ordinal), false), ...of(words, true)];
}

/** A document's id or a record's, wherever a reply names one. */
const DOCUMENT_OR_RECORD = /"(?:(doc_[0-9a-f]{32})|([0-9a-f]{32}))"/gu;
/**
 * A tool's reply to the model, with the memories its fragments come from (written.ts, Fragment), `told`, each at the version its document is read at and in a
 * write of its own, and those the reply names by a document's id or a record's.
 */
async function followed(c: HoldsCase, docs: ReadonlyMap<string, { readonly id: string; readonly version: number }>, recordOf: ReadonlyMap<string, string>, ask: (options: ToolOptions) => Promise<unknown>) {
    const memoryOf = memoriesOf(docs);
    const memoryOfRecord = new Map([...recordOf].map(([id, record]) => [id, c.records.find((r) => r.id === record)!.memory]));
    const told = new Set<string>();
    const reply = await ask({ now: () => Date.parse(`${c.day}T12:00:00Z`), forModel: true, onShown: (fragments) => {
        for (const [document, version, write, ownerKind, ownerId, speaker] of placesIn(fragments)) {
            const memory = memoryOf.get(document)!;
            assert.equal(version, docs.get(memory)!.version, `${memory} at the version read`);
            const by = writerOf(c.memories.find((m) => m.id === memory)!.writer);
            assert.deepEqual([ownerKind, ownerId, speaker], [by.ownerKind, by.ownerId, by.speaker], `${memory} by its writer`);
            // Its records' or its brief's: a page of these worlds names none.
            assert.ok(write === null || write === md5(`brief/${document}`).slice(0, 16) || [...memoryOfRecord].some(([id, of]) => of === memory && id.endsWith(write)), `${memory} in a write of its own, ${String(write)}`);
            told.add(memory);
        }
    } });
    assert.ok(!('error' in (reply as object)), JSON.stringify(reply));
    const named = new Set([...JSON.stringify(reply).matchAll(DOCUMENT_OR_RECORD)].flatMap(([, document, record]) => (document !== undefined ? memoryOf.get(document) : memoryOfRecord.get(record!)) ?? []));
    return { reply, told, named };
}
/** The days a memory says by itself and by its records: its own, the first its document covers and the first past it, and each record's period's alike. */
const daysOf = (c: HoldsCase, m: Memory, records: readonly Rec[]): string[] => [m.stated, ...m.covers ?? [],
    ...records.flatMap((r) => (periodOf(r, fieldsOf(r), m) ?? '').match(/\d{4}-\d{2}-\d{2}/gu) ?? [])];
/**
 * What a unit's row says that no memory told says (`told`): the unit's words, by a statement of the unit; a value, by one that gives it in its field, a name by any tag of it; a day,
 * by a memory whose own it is or whose records state it, the last a value held on by one of the day after; none of a window's own ends.
 */
function unsaid(c: HoldsCase, type: string, row: UnitRow, told: ReadonlySet<string>, window?: readonly [string, string]): string[] {
    const wordsOf = (words: unknown) => rootedIn(c)(JSON.stringify(sortedKeys(words)));
    const of = c.records.filter((r) => told.has(r.memory) && r.type === type && (row.unit === null || wordsOf(unitKeyOf(r, fieldsOf(r))?.[2]) === wordsOf(row.unit)));
    const said = c.memories.filter((m) => told.has(m.id)).flatMap((m) => daysOf(c, m, of.filter((r) => r.memory === m.id)));
    const gives = (field: string, value: string) => (field === '_state' ? of.length > 0 : of.some((r) => oneWriting(String(fieldsOf(r)[field] ?? '')) === oneWriting(value)));
    const day = (of: string, which: string | null | undefined, days: readonly string[] = said) => (which === null || which === undefined || days.includes(which) ? [] : [`${of} ${which}`]);
    return [
        ...(of.length > 0 ? [] : [`the words ${JSON.stringify(row.unit)}`]),
        ...Object.entries(row.front).flatMap(([field, values]) => values.flatMap((v) => [...(gives(field, v.value) ? [] : [`${field} ${v.value}`]), ...day(`${field} stated`, v.day)])),
        ...Object.entries(row.since ?? {}).flatMap(([field, since]) => day(`${field} since`, since)),
        ...Object.entries(row.attested_until ?? {}).flatMap(([field, until]) => day(`${field} until`, until, c.memories.filter((m) => told.has(m.id)).flatMap((m) => m.covers?.[1] ?? []))),
        ...(row.ended ?? []).flatMap((e) => day(`${e.fields.join(', ')} ended`, e.day)), ...day('next change', row.next_change), ...day('held', row.occurrence?.day),
        ...Object.entries(row.held_in ?? {}).flatMap(([field, held]) => held.flatMap((h) => [...(gives(field, h.value) ? [] : [`in the window, ${field} ${h.value}`]),
            ...(h.from === window?.[0] ? [] : day(`in the window, ${field} ${h.value} from`, h.from)), ...(h.to === window?.[1] ? [] : day(`in the window, ${field} ${h.value} to the day before`, nextDay(h.to)))])),
    ];
}
/** What a row counts, which is nobody's words, and what a writing says of itself (search/written.ts). */
const COUNTED = new Set(['count', 'said_by_total', 'sources', 'written', 'distance', 'score', 'statement', 'text', 'now_text']);
/**
 * What a row of any tool shows that no memory told says (`told`), whatever its members: each document and each record it names; each day, by a memory whose own it is or
 * whose records state it, a last day by one of the day after; each value, by a record that gives it or finds it wrong; and that a record stands behind, wrong or
 * challenged, by another memory's word, its own period's end aside.
 */
function unsaidOf(c: HoldsCase, row: unknown, told: ReadonlySet<string>): string[] {
    const of = c.records.filter((r) => told.has(r.memory));
    const days = new Set(c.memories.filter((m) => told.has(m.id)).flatMap((m) => daysOf(c, m, of.filter((r) => r.memory === m.id))));
    const values = new Set(of.flatMap((r) => [...Object.values(fieldsOf(r)), ...Object.values(r.wrong ?? {})]).map((value) => JSON.stringify(value)));
    const memoryOf = new Map([...c.memories.map((m) => [`doc_${md5(`${c.name}/${m.id}`)}`, m.id] as const), ...c.records.map((r) => [md5(`${c.name}/${r.id}`), r.memory] as const)]);
    const recordOf = new Map(c.records.map((r) => [md5(`${c.name}/${r.id}`), r]));
    const out: string[] = [];
    const walk = (value: unknown, path: string): void => {
        if (Array.isArray(value)) for (const each of value) walk(each, path);
        else if (value !== null && typeof value === 'object') for (const [member, each] of Object.entries(value)) { if (!COUNTED.has(member) && !(member === 'now' && typeof each === 'string')) walk(each, `${path}.${member}`); }
        else if (typeof value !== 'string') return;
        else if (memoryOf.has(value)) { if (!told.has(memoryOf.get(value)!)) out.push(`${path} ${memoryOf.get(value)}`); }
        else if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) { if (!days.has(value) && !(/\.(?:to|last_day)$/u.test(path) && days.has(nextDay(value)))) out.push(`${path} ${value}`); }
        else if (path.endsWith('.value') && !values.has(JSON.stringify(value))) out.push(`${path} ${value}`);
    };
    walk(row, '');
    // A record another memory's word put where it stands: one of the memory's own aside, and one its own period or its document's ended.
    const marked = (id: string, standing: string) => {
        const r = recordOf.get(id)!;
        const alone = c.records.filter((x) => x.memory === r.memory).length === 1;
        const ended = standing === 'earlier' && (r.period?.[1] != null || c.memories.find((m) => m.id === r.memory)!.covers !== undefined);
        const wrongBy = c.memories.filter((m) => m.replaces?.memory === r.memory && m.replaces.because === 'wrong' && m.readers === undefined);
        const corrected = c.records.some((x) => x.kind === 'corrects' && told.has(x.memory));
        return !alone || ended || ([...told].some((memory) => memory !== r.memory) && (standing !== 'corrected' || corrected || wrongBy.length === 0 || wrongBy.some((m) => told.has(m.id)))) ? [] : [`${r.id} ${standing}`];
    };
    const { id, standing, ...lists } = row as { readonly id?: readonly [string, string]; readonly standing?: string } & Readonly<Record<string, { readonly newest?: ReadonlyArray<readonly [string, string]> }>>;
    if (id !== undefined && ['earlier', 'corrected', 'challenged'].includes(standing ?? '')) out.push(...marked(id[1], standing!));
    for (const list of ['earlier', 'corrected', 'challenged']) for (const [, record] of lists[list]?.newest ?? []) out.push(...marked(record, list));
    return out;
}
/**
 * What the model's tools show of a case that no memory they are told of says, row by row: of its units, a day asked and every day of the case (unsaid too); each
 * statement of each unit's history, told apart; each record nearest a question; and each row of a search.
 */
async function outliving(c: HoldsCase, project: string, recordOf: ReadonlyMap<string, string>, docs: ReadonlyMap<string, { readonly id: string; readonly version: number; readonly published: boolean }>): Promise<string[]> {
    const read = readOf(c, project);
    const days = c.memories.flatMap((m) => daysOf(c, m, c.records.filter((r) => r.memory === m.id))).sort();
    const window = [days[0]!, days.at(-1)!] as const;
    const memoryOf = memoriesOf(docs);
    const toldBy = (from: ReadonlyArray<readonly SaidIn[]>) => new Set(from.flat().map(([document]) => memoryOf.get(document)!));
    const of = (what: string, row: unknown, told: ReadonlySet<string>) => unsaidOf(c, row, told).map((unsaid) => `${what}: ${unsaid}`);
    const units = [...new Set(c.records.map((r) => r.type))].flatMap((type) => [undefined, window].map(async (held) => {
        const page = await followed(c, docs, recordOf, (options) => records(s.db, read, { type, ...(held === undefined ? {} : { where: { held_in: held } }) }, options));
        return (page.reply as RecordsReply).rows.flatMap((row) => [...unsaid(c, type, row, page.told, held), ...unsaidOf(c, { ...row, held_in: undefined }, page.told)].map((what) => `records of ${type}: ${what}`));
    }));
    const readable = [...recordOf].filter(([, record]) => docs.get(c.records.find((r) => r.id === record)!.memory)!.published).map(([id]) => id);
    const histories = readable.slice(0, 3).map(async (id) => {
        const { reply } = await followed(c, docs, recordOf, (options) => unitHistory(s.db, read, { record: [SPACE, id] }, options));
        const { statements } = await readUnitHistory(s.db, { ...read, saidIn: true, day: c.day, record: [SPACE, id], rows: RECORDS_PAGE });
        return (reply as HistoryReply).rows.flatMap((row, at) => of(`the history of ${recordOf.get(row.id[1])}`, row, toldBy([[statements[at]!.saidIn], statements[at]!.marksIn ?? []])));
    });
    const nearest = followed(c, docs, recordOf, (options) => recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, options)).then(async ({ reply }) => {
        const told = new Map((await searchRecords(s.db, { ...read, vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day, generation: read.generation, moved: true }))
            .map((row) => [row.memoryId, toldBy([placesIn(recordFragments(row, row))])]));
        return (reply as RecordSearchReply).records.flatMap((row) => of(`${recordOf.get(row.id[1])} nearest a question`, row, told.get(row.id[1])!));
    });
    const found = searchPassages(s.db, { ...read, question: c.memories.map((m) => `${m.text ?? `The memory ${m.id}.`} ${m.body ?? ''}`).join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day, forModel: true })
        .then((rows) => rows.flatMap((row) => of(`a search's row of ${memoryOf.get(row.documentId)}`, modelRowOf(row), toldBy([placesIn(foundFragments([row]))]))));
    return (await Promise.all([...units, ...histories, nearest, found])).flat();
}

before(async () => {
    s = await createScratchDatabase();
    for (const user of [OWNER, READER]) await s.sql`INSERT INTO core.users (subject) VALUES (${user})`;
});
after(async () => { await s?.drop(); });

CASES.forEach((c, n) => {
    test(`${WITHDRAWN.has(c.name) ? 'withdrawn: ' : ''}${c.name}`, async () => {
        const { project, recordOf, docs } = await worldOf(c, n);
        const types = [...new Set(c.records.map((r) => r.type))];
        const named = new Map<string, UnitRow>();
        const all: UnitRow[] = [];
        for (const type of types) for (const row of await unitsOf(c, project, type)) { named.set(nameOf(c, type, row, recordOf), row); all.push(row); }
        const ids = (list: { newest: Array<readonly [string, string]> } | undefined) => (list?.newest ?? []).map((id) => recordOf.get(id[1]) ?? id[1]).sort();
        const why: string[] = [];
        const eq = (got: unknown, want: unknown, what: string) => { try { assert.deepEqual(got, want); } catch { why.push(`${what}: ${JSON.stringify(got)} for ${JSON.stringify(want)}`); } };
        for (const [name, want] of Object.entries(c.expect.units ?? {})) {
            const row = named.get(name);
            if (row === undefined) { why.push(`no unit ${name} among ${[...named.keys()].join(', ')}`); continue; }
            eq(Object.fromEntries(Object.entries(row.front).map(([f, vs]) => [f, vs.map((v) => valueBack(v.value))])), want.front ?? {}, `${name} front`);
            for (const list of ['corrected', 'proposed', 'planned', 'challenged', 'unplaced', 'earlier'] as const) {
                if (want[list] !== undefined) eq(ids(row[list] as never), [...want[list]!].sort(), `${name} ${list}`);
                else if (list !== 'planned' && list !== 'earlier' && (row[list]?.count ?? 0) > 0) why.push(`${name} ${list}: ${JSON.stringify(ids(row[list] as never))} for none`);
            }
            eq((row.ended ?? []).flatMap((e) => e.fields), want.ended ?? [], `${name} ended`);
            if (want.endUndecided !== undefined) eq((row.ended ?? []).filter((e) => e.undecided === true).flatMap((e) => e.fields), want.endUndecided, `${name} end undecided`);
            if (want.boundDays !== undefined) {
                eq(Object.values(row.front).flat().filter((v) => v.day_is === 'bound').map((v) => valueBack(v.value)).sort(), [...want.boundDays].sort(), `${name} bound days`);
            }
            if (want.notCompared !== undefined) eq((row.not_compared ?? []).length > 0, want.notCompared, `${name} not compared`);
            if (want.nextChange !== undefined) eq(row.next_change, want.nextChange, `${name} next change`);
            if (want.sources !== undefined) eq(row.sources, want.sources, `${name} sources`);
            for (const [list, n] of Object.entries(want.counted ?? {})) eq((row[list as 'earlier'] as { count: number } | undefined)?.count, n, `${name} ${list} counted`);
            for (const [value, [ids, total]] of Object.entries(want.saidBy ?? {})) {
                const shown = Object.values(row.front).flat().find((v) => valueBack(v.value) === value);
                eq([shown?.said_by.map((x) => recordOf.get(x.id[1])), shown?.said_by_total], [ids, total], `${name} said by`);
            }
        }
        for (const [name, want] of Object.entries(c.expect.entries ?? {})) {
            const row = named.get(name);
            if (row === undefined) { why.push(`no entry ${name} among ${[...named.keys()].join(', ')}`); continue; }
            eq([row.occurrence?.status, ...(row.occurrence?.count ?? [])], [want.status, want.min, want.max], `${name} entry`);
            if (want.challenged !== undefined) eq(row.occurrence?.challenged === true, want.challenged, `${name} challenged`);
        }
        if (c.expect.standalone !== undefined) {
            const alone = all.filter((row) => row.unit === null).flatMap((row) => Object.values(row.front).flat().flatMap((v) => v.said_by.map((x) => recordOf.get(x.id[1]))));
            eq(alone.sort(), [...c.expect.standalone].sort(), 'standalone');
        }
        if (c.expect.count !== undefined) eq(all.length, c.expect.count, 'units');
        for (const [name, day] of Object.entries(c.expect.since ?? {})) eq(Object.values(named.get(name)?.since ?? {})[0], day, `${name} since`);
        for (const [name, day] of Object.entries(c.expect.attestedUntil ?? {})) eq(Object.values(named.get(name)?.attested_until ?? {})[0], day, `${name} attested until`);
        if (c.expect.handed !== undefined) {
            const handed: Record<string, Record<string, string[]>> = {};
            const window: Record<string, Record<string, Array<readonly [string, string, string]>>> = {};
            for (const row of await unitsOf(c, project, c.expect.handed.type, c.expect.handed.where)) {
                const name = nameOf(c, c.expect.handed.type, row, recordOf);
                handed[name] = Object.fromEntries(Object.entries(row.front).map(([f, vs]) => [f, vs.map((v) => v.value)]));
                window[name] = Object.fromEntries(Object.entries(row.held_in ?? {}).map(([f, held]) => [f, held.map((h) => [h.value, h.from, h.to] as const)]));
                for (const v of Object.values(row.front).flat()) {
                    if (v.said_by.some((x) => !('written_at' in x) || x.written_at === null || !('speaker' in x) || x.order === null)) {
                        why.push('a value handed back without its writer, its day and its place in the day');
                    }
                }
            }
            eq(handed, c.expect.handed.units, 'handed');
            if (c.expect.handed.window !== undefined) eq(window, c.expect.handed.window, 'held in the window');
            if (c.expect.handed.total !== undefined) {
                const first = await records(s.db, readOf(c, project), { type: c.expect.handed.type, where: c.expect.handed.where }, { now: () => Date.parse(`${c.day}T12:00:00Z`) });
                eq((first as RecordsReply).total ?? null, c.expect.handed.total, 'handed total');
            }
        }
        for (const [filter, want] of [['held_in', c.expect.heldIn], ['event_in', c.expect.eventIn]] as const) {
            if (want === undefined) continue;
            const held: string[] = [];
            for (const type of types) for (const row of await unitsOf(c, project, type, { [filter]: c.window })) held.push(nameOf(c, type, row, recordOf));
            eq(held.sort(), [...want].sort(), filter);
        }
        const unwritten = UNWRITTEN.get(c.name);
        if (unwritten !== undefined) {
            assert.notDeepEqual(why, [], `${c.name}: what no write carries changes nothing`);
            for (const [name, front] of Object.entries(unwritten)) {
                assert.deepEqual(Object.fromEntries(Object.entries(named.get(name)?.front ?? {}).map(([f, vs]) => [f, vs.map((v) => v.value)])), front, name);
            }
        } else if (WITHDRAWN.has(c.name)) assert.notDeepEqual(why, [], `${c.name}: the rule reads the covered period as attesting, as the case does`);
        else assert.deepEqual(why, [], why.join('\n'));
        // What the model is told no longer holds: of each record as the case says it and as its unit's front has it, and in each row by its records'
        // marks; a client's rows the same rows, byte for byte, and nothing of it said there.
        const { marks, marked, entries, rows, clients } = await toldIn(c, project, recordOf, docs);
        assert.deepEqual(marked[0], marked[1], 'where each stands, the same to the model and to a client');
        if (c.expect.moved !== undefined) assert.deepEqual(marks, c.expect.moved, 'what no longer holds, by record');
        assert.deepEqual(offTheFronts(c, all, marks, recordOf), [], 'as the units\' fronts have it');
        assert.deepEqual(unproved(c, all, entries, docs, recordOf), [], 'since when and until when, by statements it names');
        for (const [id, fields] of Object.entries(c.expect.proved ?? {})) for (const [field, by] of Object.entries(fields)) {
            const proof = entries.get(id)!.find((m) => m.field === field)!.proved_by ?? [];
            assert.deepEqual([...new Set(proof.map((p) => memoriesOf(docs).get(p.document)))].sort(), by, `${id} ${field}: what says so`);
        }
        const sorted = (entries: readonly unknown[]) => entries.map((e) => JSON.stringify(sortedKeys(e))).sort();
        assert.deepEqual(rows.map((row) => sorted(((modelRowOf(row).no_longer_holds ?? []) as Array<ToldOf>).map(({ of, fact, ...entry }) =>
            ({ ...(of === undefined ? {} : { of }), ...(fact === undefined ? {} : { fact }), told: toldBy([entry], docs)[0] })))), rows.map((row) => sorted(toldOfRow(c, marks, row, docs))), 'in each row');
        assert.deepEqual(clients.map((row) => JSON.stringify(rowOf(row, null))), rows.map((row) => JSON.stringify(rowOf(row, null))), 'a client\'s rows');
        assert.deepEqual(clients.flatMap((row) => row.moved), [], 'nothing of it read for a client');
        // What a model's reply shows of the case, whichever tool shows it, is said by a memory the reply is told of: no answer outlives what it gives.
        assert.deepEqual(await outliving(c, project, recordOf, docs), [], 'each thing shown said by a memory told');
    });
});

/** The kinds of name that a card's line, a sentence and a page may read one name as, by turns as a case's records come. */
const KINDS = ['LOCATION', 'ORGANIZATION', 'PERSON'] as const;
/** The case with each value of words, and each found wrong, a name's tag: under the kind of its record's turn, or of one kind for all. */
function namedCase(c: HoldsCase, turn: (at: number) => number): HoldsCase {
    const words = (r: Rec) => new Set(CONTRACTS.get(r.type)!.fields.filter((f) => f.type === 'string' || f.type === 'entity').map((f) => f.name));
    const named = (value: string, at: number) => `[${KINDS[turn(at) % KINDS.length]!}_${md5(`value/${value}`).slice(0, 16)}]`;
    const under = <V extends string | null>(values: Readonly<Record<string, V>>, r: Rec, at: number) => Object.fromEntries(Object.entries(values)
        .map(([field, value]) => [field, value === null || !words(r).has(field) || /\[/u.test(value) ? value : named(value, at)])) as Record<string, V>;
    return { ...c, records: c.records.map((r, at) => ({ ...r, values: under(r.values, r, at), ...(r.wrong === undefined ? {} : { wrong: under(r.wrong, r, at) }) })) };
}

/** Whether two records of a case give one value, or find one wrong that the other gives. */
const saysAgain = (c: HoldsCase): boolean => {
    const all = c.records.flatMap((r) => [...new Set([...Object.values(r.values), ...Object.values(r.wrong ?? {})].filter((value) => value !== null))]);
    return new Set(all).size < all.length;
};
/** The case as it is written, then, where it says a value again, with its values names that its records write by one tag or another of theirs, by turns: what it is expected to say, it says of both. */
const asWrittenAndNamed = (c: HoldsCase): ReadonlyArray<readonly [HoldsCase, string]> => [[c, c.name], ...(saysAgain(c) ? [[namedCase(c, (at) => at), `${c.name}, its values names`] as const] : [])];
/** Cases that say a value again after another: changed back, ended, corrected, planned, replaced, in a ring. */
const SAID_AGAIN = ['a-b-a', 'correction-names-only-the-wrong-value', 'correction-of-a-past-value', 'year-report-after-the-move', 'undo-of-an-undo',
    'lesson: a covered period whose value a correction finds wrong proves the right value: the same value as one attested before it, it closes nothing',
    'lesson: a correction finds wrong nothing stated after it: a later replacement of its wrong value holds',
    'moved: a value a later word dated back: what holds now told by the word that dates it', 'moved: by a correction of one field',
    'moved: a value a correction found wrong, which a plan says again: never held', 'moved: a value ended and planned to come back: the day it ended',
    'ring: once a ring is found its statements find each other wrong no more, in the rounds after too', 'ring: in a field that holds a ring, one that corrections alone make is one too'];

// @lesson -- red with any comparison of two statements' values made by a name's tag (storeReads.ts, frontOfUnit's values and those found wrong, writesSame): two that say
// one thing under two tags of it are told as two, as one that took the other's place, or with no word of who said the day that the first held from.
test('@lesson a case whose values are names is read alike whichever of its tags each record writes a name by: its units, over a window too, their histories, the nearest records and a search\'s rows, what a model is told beside them and of whom', async () => {
    const cases = CASES.filter((c) => SAID_AGAIN.includes(c.name));
    assert.deepEqual([cases.length, cases.every(saysAgain)], [SAID_AGAIN.length, true], 'the control: each says a value again');
    let differ = 0;
    const read = async (c: HoldsCase, { project, recordOf }: Awaited<ReturnType<typeof worldOf>>) => {
        const store = readOf(c, project), now = () => Date.parse(`${c.day}T12:00:00Z`), days = c.memories.map((m) => m.stated).sort();
        // A tool's reply to the model, with every fragment and version it is told of.
        const forModel = async (ask: (options: ToolOptions) => Promise<unknown>) => { const told: string[] = [];
            return [await ask({ now, forModel: true, onShown: (fragments) => { told.push(...fragments.map((one) => JSON.stringify(one))); }, onVersions: (versions) => { told.push(...versions.map((one) => JSON.stringify(one))); } }), told.sort()]; };
        const units = [...new Set(c.records.map((r) => r.type))].flatMap((type) => [{}, { held_in: [days[0]!, days.at(-1)!] }].map((where) => forModel((options) => records(s.db, store, { type, where }, options))));
        const histories = [...recordOf.keys()].slice(0, 2).map(async (record) => { const reply = await forModel((options) => unitHistory(s.db, store, { record: [SPACE, record] }, options));
            return [reply, 'error' in (reply[0] as object) ? null : (await readUnitHistory(s.db, { ...store, saidIn: true, day: c.day, record: [SPACE, record], rows: RECORDS_PAGE })).statements.map((one) => [one.saidIn, one.marksIn])]; });
        const found = searchPassages(s.db, { ...store, question: c.memories.map((m) => `${m.text ?? `The memory ${m.id}.`} ${m.body ?? ''}`).join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day, forModel: true })
            .then((rows) => rows.map((row) => [modelRowOf(row), foundFragments([row])]));
        const text = JSON.stringify(await Promise.all([...units, ...histories, forModel((options) => recordSearch(s.db, store, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, options)), found])).replaceAll(project, 'the project');
        return { text: oneWriting(text), kinds: new Set(KINDS.filter((kind) => text.includes(`[${kind}_`))).size };
    };
    // Each world written after the one before, since a Space's own tables are made with it; their reads beside each other.
    const queue: Array<readonly [string, readonly [HoldsCase, Awaited<ReturnType<typeof worldOf>>], readonly [HoldsCase, Awaited<ReturnType<typeof worldOf>>]]> = [];
    for (const [n, c] of cases.entries()) {
        const [one, turns] = [namedCase(c, () => 1), namedCase(c, (at) => at)];
        queue.push([c.name, [one, await worldOf(one, 100_000 + 2 * n)], [turns, await worldOf(turns, 100_001 + 2 * n)]]);
    }
    const apart: Array<readonly [string, string, string]> = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
        for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
            const [name, first, second] = next, [one, turns] = await Promise.all([read(...first), read(...second)]);
            if (turns.text !== one.text) apart.push([name, one.text, turns.text]);
            differ += +(turns.kinds > 1);
        }
    }));
    assert.deepEqual(apart.map(([name]) => name), [], JSON.stringify(apart[0]));
    assert.ok(differ >= 8, `the control: ${differ} cases whose replies write names by more than one kind`);
});

test('@lesson a person\'s erasure leaves the read nothing of her: a statement whose key held her stands alone, proving nothing of what it ended', async () => {
    const her = 'Lena Ortiz';
    const c: HoldsCase = { name: 'lesson: a person\'s erasure', reader: 'r', day: '2040-03-10',
        memories: [{ id: 'm1', writer: 'ns-harbour/person', said: true, stated: '2040-03-01', statedAttested: true, ticket: 1 },
            { id: 'm2', writer: 'ns-harbour/person', said: true, stated: '2040-03-05', statedAttested: true, ticket: 2 }],
        records: [{ id: 'director', memory: 'm1', type: 'person_role', key: { holder: her, role: 'director', organization: 'Arrowmill' }, values: {} },
            { id: 'left', memory: 'm2', type: 'person_role', key: { holder: her, role: 'director', organization: 'Arrowmill' }, values: {}, kind: 'ends', ended: [] }],
        expect: {} };
    const { project, recordOf } = await worldOf(c, 4 * CASES.length + 1);
    const tag = tagOf('PERSON', her);
    const before = await unitsOf(c, project, 'person_role');
    assert.deepEqual([before.length, before[0]!.ended?.flatMap((e) => e.fields), (before[0]!.earlier?.newest ?? []).map((id) => recordOf.get(id[1]))], [1, ['_state'], ['director']]);
    await erasePersonRows(s.db, { projectId: project, tags: [tag], erasureKeys: [], pieceKeys: [] },
        async (texts) => texts.map(({ text }) => ({ text: text.replaceAll(tag, REDACTED), pieceKeys: [], entries: [] })), undefined, { unkeyed: { found: NOTHING_FOUND, others: async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] })) } });
    const after = await unitsOf(c, project, 'person_role');
    assert.equal(after.length, 2, 'each statement a unit of its own, its key gone with her');
    assert.ok(!JSON.stringify(after).includes(tag), 'no row names her');
    assert.deepEqual(after.map((row) => [row.unit, (row.earlier?.count ?? 0)]), [[null, 0], [null, 0]], 'the end proves nothing of the role it ended');
});

// @lesson -- red with the search's rows carrying no displacement (passageSearch.ts, displacementsOf): a memory a readable replacement
// closed, or whose records all stand behind, read as if it held, its replacement's words nowhere beside it.
CASES.forEach((c, n) => {
    if (c.expect.search === undefined) return;
    test(`@lesson the search reads what displaces each row as the case says: ${c.name}`, async () => {
        const { project, docs } = await worldOf(c, CASES.length + n);
        const memoryOf = new Map([...docs].map(([memory, d]) => [d.id, memory]));
        const read = { reader: { kind: 'subject', subject: READER } as const, scope: { projectId: project, clusterIds: [SPACE] } };
        const rows = await searchPassages(s.db, { ...read, question: c.memories.map((m) => m.text ?? '').join(' '), vector: NEAR,
            embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: c.day });
        const got = Object.fromEntries(Object.keys(c.expect.search!).map((memory) => {
            const row = rows.find((r) => r.documentId === docs.get(memory)!.id);
            const by = row?.displaced?.by;
            return [memory, row === undefined ? 'no row' : { displacedBy: by === undefined ? null : memoryOf.get(by) ?? by, now: row.displaced?.now ?? null }];
        }));
        assert.deepEqual(got, c.expect.search);
    });
});

// @lesson -- red with a search's rows carrying nothing of what stands beside their statement in its unit (storeReads.ts, displacementsOf's
// beside; unit_front.sql, the standings' beside), each value read off the unit's sources whether or not their rows were found.
CASES.forEach((c, n) => {
    if (c.expect.beside === undefined) return;
    test(`@lesson the search's rows carry what stands beside them in their units as the case says: ${c.name}`, async () => {
        const { project, docs } = await worldOf(c, 6 * CASES.length + n);
        const memoryOf = new Map([...docs].map(([memory, d]) => [d.id, memory]));
        const writers = (c.expect.besideWriters ?? []).map((w) => writerOf(w).ownerId);
        const read = { reader: { kind: 'subject', subject: READER } as const, scope: { projectId: project, clusterIds: [SPACE] },
            ...(writers.length === 0 ? {} : { filters: { writers } }) };
        const rows = await searchPassages(s.db, { ...read, question: c.memories.map((m) => m.text ?? '').join(' '), vector: NEAR,
            embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: c.day });
        const got = Object.fromEntries(rows.map((row) => [memoryOf.get(row.documentId)!,
            row.beside.map((b) => [b.why, memoryOf.get(b.by) ?? b.by, b.value === null ? null : valueBack(b.value)] as const).sort()]));
        assert.deepEqual(got, c.expect.beside);
    });
});

// @lesson -- red with a displaced row's beside left out of a reader of it (storeReads.ts, displacementsOf's `beside`; search/rows.ts, rowOf,
// modelRowOf and promptRowOf; answer/prompts.ts, numberedRows): the statement that displaces a row given as what holds, its rival nowhere.
test('@lesson a displaced row carries the rival of the statement that displaces it to every reader: the row, the client row, the model row and the numbered rows of both prompts', async () => {
    const c = CASES.find((x) => x.name.startsWith('lesson: a row displaced by a change that stands in front beside'))!;
    const { project, docs } = await worldOf(c, 7 * CASES.length + 4);
    const rows = await searchPassages(s.db, { ...readOf(c, project), question: c.memories.map((m) => m.text ?? '').join(' '), vector: NEAR,
        embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day });
    const at = rows.findIndex((r) => r.documentId === docs.get('m1')!.id);
    const row = rows[at]!;
    const [by, rival] = [docs.get('m2')!.id, docs.get('m3')!.id];
    assert.deepEqual([row.displaced?.by, row.beside.map((b) => [b.why, b.by, b.value, b.day])], [by, [['undecided', rival, 'room 9', '2040-03-06']]], 'the row');
    const beside = (shown: Record<string, unknown>) => (shown.undecided as Array<Record<string, unknown>> | undefined)?.map((b) => [b.by, b.value, b.writer]);
    assert.deepEqual(beside(rowOf(row, null)), [[rival, 'room 9', writerOf('ns-quill/agent').ownerId]], 'the client row');
    assert.deepEqual(beside(modelRowOf(row))?.map(([document, value]) => [document, value]), [[rival, 'room 9']], 'the model row');
    const numbered = rows.map(promptRowOf);
    const context = contextText({ question: 'Where is the Quay office?', day: c.day, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: numbered });
    for (const [which, prompt] of [['direct', directPrompt('Where is the Quay office?', numbered, c.day).prompt], ['agent', context]] as const) {
        assert.match(prompt, new RegExp(`\\[${at + 1}\\] document ${row.documentId}, page 1, passage ${row.ordinal}: The Quay office is in room 2\\.\n    also said: 2040-03-01\n`
            + `    displaced by document ${by}, its day 2040-03-05, by agent [0-9a-f]{6}: The Quay office moved to room 4\\.\n`
            + `    beside what displaces it in front, undecided: value "room 9", document ${rival}, its day 2040-03-06, by agent [0-9a-f]{6}\n`, 'u'), which);
    }
});

// @lesson -- red with a record's mark carrying nothing of what stands beside it (search/tools.ts, besideMembers in markOf and historyRowOf):
// record_search and a unit's history read a statement as the unit's one value, its rival and its challenge nowhere.
test('@lesson record_search and a unit\'s history carry beside each statement what stands beside it in its unit: the other writer\'s value, undecided; a challenge and what it challenges', async () => {
    const memoryOf = (docs: Map<string, { id: string }>) => new Map([...docs].map(([memory, d]) => [d.id, memory]));
    const undecided = CASES.find((x) => x.name.startsWith('lesson: two writers\' values of one unit stand beside each other'))!;
    const challenged = CASES.find((x) => x.name.startsWith('lesson: another writer\'s end with no mandate closes nothing'))!;
    const marks = async (c: HoldsCase, n: number) => {
        const { project, docs, recordOf } = await worldOf(c, n);
        const of = memoryOf(docs);
        const read = { reader: { kind: 'subject', subject: READER } as const, scope: { projectId: project, clusterIds: [SPACE] }, generation: 0 };
        const now = () => Date.parse(`${c.day}T12:00:00Z`);
        const found = await recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { now }) as RecordSearchReply;
        const beside = (row: Record<string, unknown>) => (['undecided', 'challenged', 'challenges'] as const).flatMap((why) =>
            ((row[why] ?? []) as Array<{ document: string; value: string | null }>).map((b) => [why, of.get(b.document) ?? b.document, b.value]));
        const searched = Object.fromEntries(found.records.map((r) => [recordOf.get(r.id[1]), beside(r as Record<string, unknown>)]));
        const first = c.records[0]!;
        const history = await unitHistory(s.db, read, { record: [SPACE, md5(`${c.name}/${first.id}`)] }, { now }) as HistoryReply;
        return { searched, history: Object.fromEntries(history.rows.map((r) => [recordOf.get(r.id[1]), beside(r as Record<string, unknown>)])) };
    };
    const one = await marks(undecided, 7 * CASES.length);
    assert.deepEqual(one, { searched: { w: [['undecided', 'm2', 'east wing']], e: [['undecided', 'm1', 'west wing']] },
        history: { w: [['undecided', 'm2', 'east wing']], e: [['undecided', 'm1', 'west wing']] } });
    const two = await marks(challenged, 7 * CASES.length + 1);
    assert.deepEqual(two, { searched: { r4: [['challenged', 'm2', null]], shut: [['challenges', 'm1', 'room 4']] },
        history: { r4: [['challenged', 'm2', null]], shut: [['challenges', 'm1', 'room 4']] } });
});

// @lesson -- red with a turn asked again reading nothing of what stood beside its rows (passageSearch.ts, shownRowsColumn's beside;
// storeReads.ts, besideShownAgain), reading its document at a version other than shown, or handing it on where the kernel no longer
// allows its record (allowedFound's beside).
test('@lesson a turn asked again reads what stood beside its rows again by the addresses its row keeps -- the record\'s value read again, its document at the version shown -- and hands on only what the kernel still allows', async () => {
    const c = CASES.find((x) => x.name.startsWith('lesson: two writers\' values of one unit stand beside each other'))!;
    const { project, docs } = await worldOf(c, 7 * CASES.length + 3);
    const read = readOf(c, project);
    const [row] = (await searchPassages(s.db, { ...read, question: c.memories.map((m) => m.text ?? '').join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP,
        day: c.day })).filter((r) => r.documentId === docs.get('m1')!.id);
    // The row as its turn kept it, each entry's document at the version shown, or at another.
    const kept = (shift: number) => {
        const [document, ordinal, version, score, alsoSaid, displaced, beside] = keptRowOf(row!);
        return [[document, ordinal, version, score, alsoSaid, displaced, beside.map(([why, field, by, space, record, at, day]) =>
            [why, field, by, space, record, at === null ? null : at + shift, day] as const)] as const];
    };
    const again = async (shift = 0) => allowedFound(await shownAgain(s.db, project, kept(shift)), read)[0]!.beside
        .map((b) => [b.why, b.by === docs.get('m2')!.id, b.value]);
    assert.deepEqual(await again(), [['undecided', true, 'east wing']], 'read again: the rival\'s value and its document');
    assert.deepEqual(await again(1), [], 'its document shown at another version: none');
    await s.sql`UPDATE core.memories SET space_publication = NULL WHERE project_id = ${project} AND memory_id = ${row!.beside[0]!.record}`;
    assert.deepEqual(await again(), [], 'its record no longer read: none');
});

// @lesson -- red with a record in front marked with nothing of an end no source orders against it (unit_front.sql, fv_ends, read by
// search/tools.ts's besideMembers), or with a turn asked again reading an end's record as a value (storeReads.ts, besideShownAgain).
test('@lesson record_search and a unit\'s history mark a record in front with each end no source orders against it, undecided with no value; a turn asked again reads it so again', async () => {
    const c = CASES.find((x) => x.name.startsWith('lesson: an end known only by its receipt stands beside each statement in front it may close'))!;
    const { project, docs, recordOf } = await worldOf(c, 8 * CASES.length);
    const read = readOf(c, project);
    const of = new Map([...docs].map(([memory, d]) => [d.id, memory]));
    const now = () => Date.parse(`${c.day}T12:00:00Z`);
    const undecided = (row: Record<string, unknown>) => ((row.undecided ?? []) as Array<{ document: string; value: string | null }>)
        .map((b) => [of.get(b.document) ?? b.document, b.value] as const).sort();
    const found = await recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { now }) as RecordSearchReply;
    assert.deepEqual(Object.fromEntries(found.records.map((r) => [recordOf.get(r.id[1]), undecided(r as Record<string, unknown>)])),
        { r4: [['m-notice', null], ['m2', 'room 9']], r9: [['m1', 'room 4']], dawn: [['m-notice', null]], shut: [], stopped: [] }, 'record_search\'s marks');
    const history = await unitHistory(s.db, read, { record: [SPACE, md5(`${c.name}/r4`)] }, { now }) as HistoryReply;
    assert.deepEqual(Object.fromEntries(history.rows.map((r) => [recordOf.get(r.id[1]), undecided(r as Record<string, unknown>)])),
        { r4: [['m-notice', null], ['m2', 'room 9']], r9: [['m1', 'room 4']], shut: [] }, 'the unit\'s history');
    const [row] = (await searchPassages(s.db, { ...read, question: c.memories.map((m) => m.text ?? '').join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP,
        day: c.day })).filter((r) => r.documentId === docs.get('m1')!.id);
    const kept = [keptRowOf(row!)];
    assert.deepEqual(allowedFound(await shownAgain(s.db, project, kept), read)[0]!.beside.map((b) => [b.why, of.get(b.by) ?? b.by, b.value]).sort(),
        [['undecided', 'm-notice', null], ['undecided', 'm2', 'room 9']], 'read again: the end with no value, the rival with its own');
});

// @lesson -- red with a turn's displaced row read again whatever became of what displaced it (passageSearch.ts, shownRowsColumn's `kept`,
// allowedFound's whole chain): the row shown standing, or beside it a rival of a statement no longer read.
test('@lesson a turn asked again hands on a displaced row, with what stood beside the statement that displaced it, only while that statement is found at the version shown and allowed: at another version, or its document no longer read, the row goes', async () => {
    const c = CASES.find((x) => x.name.startsWith('lesson: a row displaced by a change that stands in front beside'))!;
    const { project, docs } = await worldOf(c, 7 * CASES.length + 5);
    const read = readOf(c, project);
    const [row] = (await searchPassages(s.db, { ...read, question: c.memories.map((m) => m.text ?? '').join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP,
        day: c.day })).filter((r) => r.documentId === docs.get('m1')!.id);
    const d = row!.displaced!;
    // The row as its turn kept it, what displaced it at the version shown or at another.
    const kept = (shift: number) => { const k = keptRowOf(row!); return [[...k.slice(0, 5), [d.by, d.version + shift, ...k[5]!.slice(2)], k[6]]]; };
    const again = async (shift = 0) => allowedFound(await shownAgain(s.db, project, kept(shift)), read)
        .map((shown) => [shown.displaced?.by === docs.get('m2')!.id, shown.beside.map((b) => [b.why, b.by === docs.get('m3')!.id, b.value])]);
    assert.deepEqual(await again(), [[true, [['undecided', true, 'room 9']]]], 'the control: what displaced it read again, its rival beside it');
    assert.deepEqual(await again(1), [], 'what displaced it shown at another version: the row goes');
    await s.sql`UPDATE core.documents SET space_publication = NULL WHERE project_id = ${project} AND document_id = ${d.by}`;
    assert.deepEqual(await again(), [], 'its document no longer read: the row goes');
});

/**
 * A chain of one writer's changes, a world of its own: m1's value changed by m2's, m2's by m3's, each said a day after the one before, each
 * in its words, its value stored as given; its project, its documents and records by memory, the rows `question` finds, and its reader's read.
 */
async function chainOf(n: number, texts: readonly string[], values: readonly string[], question: string) {
    const c: HoldsCase = { name: `lesson: a chain of changes ${n}`, reader: 'r', day: '2042-01-01', expect: {},
        memories: texts.map((text, i) => said(`m${i + 1}`, 'ns-quay/agent', `2041-01-0${i + 1}`, i + 1, text)),
        records: values.map((value, i) => ({ id: `r${i + 1}`, memory: `m${i + 1}`, type: 'organization_fact', key: { organization: 'Quay', attribute: 'office' }, values: { value },
            ...(i === 0 ? {} : { kind: 'changes' as const }) })) };
    const { project, docs } = await worldOf(c, n);
    const read = readOf(c, project);
    const found = await searchPassages(s.db, { ...read, question, vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day });
    const ids = ['m1', 'm2', 'm3'].map((m) => docs.get(m)!.id);
    const records = ['r1', 'r2', 'r3'].map((r) => md5(`${c.name}/${r}`));
    const name = (by: string) => `m${ids.indexOf(by) + 1}`;
    const unpublish = async (what: 'document' | 'record', i: number) => {
        if (what === 'document') await s.sql`UPDATE core.documents SET space_publication = NULL WHERE project_id = ${project} AND document_id = ${ids[i]!}`;
        else await s.sql`UPDATE core.memories SET space_publication = NULL WHERE project_id = ${project} AND memory_id = ${records[i]!}`;
    };
    const kept = new Map<string, unknown>();
    const restore = async (i: number) => {
        await s.sql`UPDATE core.documents SET space_publication = ${kept.get(ids[i]!) as never} WHERE project_id = ${project} AND document_id = ${ids[i]!}`;
        await s.sql`UPDATE core.memories SET space_publication = ${kept.get(records[i]!) as never} WHERE project_id = ${project} AND memory_id = ${records[i]!}`;
    };
    for (const i of [0, 1, 2]) {
        kept.set(ids[i]!, (await s.sql<Array<{ p: unknown }>>`SELECT space_publication AS p FROM core.documents WHERE project_id = ${project} AND document_id = ${ids[i]!}`)[0]!.p);
        kept.set(records[i]!, (await s.sql<Array<{ p: unknown }>>`SELECT space_publication AS p FROM core.memories WHERE project_id = ${project} AND memory_id = ${records[i]!}`)[0]!.p);
    }
    const row = found.find((r) => r.documentId === ids[0]);
    assert.ok(row !== undefined, 'the row of the chain\'s first memory');
    return { project, read, found, row, ids, name, unpublish, restore };
}

// @lesson -- red with what displaces a row read again by the links still read, not by its whole chain (http/clearRendering.ts, stillRead's
// every link; answer/tools.ts, shownPassages, foundVersions and foundRecords; storeReads.ts, displacementsOf's links, readAnswerMaterial's
// supports): a row handed on displaced by an earlier link, or by a later one whose closing rested on a link gone.
test('@lesson the second read hands on a displaced row only with every link of its chain still read -- each passage at the version read, each record --: a chain cut at its end or before it, by a document or a record, proves nothing the row could be shown by, and the row goes', async () => {
    // The link before the last no row of the search: its words none of the question's.
    const { project, read, found, row, ids, name, unpublish, restore } = await chainOf(8 * CASES.length + 1,
        ['The quay office is west.', 'Moved eastward from today on.', 'The quay office is north.'], ['west', 'east', 'north'], 'quay office west north');
    assert.ok(!found.some((r) => r.documentId === ids[1]), 'the control: the link before the last no row of the search');
    await searchWorld(s).member(project, SPACE, READER);
    const session = await sessionProof(s, READER, 'data', Date.parse('2042-01-01T12:00:00Z'));
    const [{ session_id }] = await s.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${session.tokenHash}`;
    const clear = { subject: READER, recipient: { kind: 'session' as const, session: session_id! }, want: 'answer' as const, clear: [], at: session.at };
    const handed = async () => {
        const again = await readAnswerMaterial(s.db, read, { shown: shownPassages(found), restsOn: [], namespaces: [], results: [], cards: [], identities: [], written: [], documents: found.flatMap(besideDocuments),
            supports: foundRecords(found), versions: foundVersions(found) }, clear).then((v) => v, (e: unknown) => (e instanceof Error ? e : new Error(String(e))));
        assert.ok(!(again instanceof Error), `the second read answers, under the reader's rule: ${String(again)}`);
        const [left] = stillRead([row], again);
        return left === undefined ? 'gone' : [name(left.displaced!.by), left.displaced!.day, left.displaced!.now, left.displaced!.links.map((l) => name(l.by))];
    };
    assert.deepEqual([name(row.displaced!.by), row.displaced!.links.map((l) => name(l.by))], ['m3', ['m2', 'm3']], 'the control: displaced at the end of its chain, each link carried');
    assert.deepEqual(await handed(), ['m3', '2041-01-03', 'The quay office is north.', ['m2', 'm3']], 'read again whole: what holds now');
    await unpublish('document', 2);
    assert.equal(await handed(), 'gone', 'its last link\'s document no longer read');
    await restore(2);
    await unpublish('record', 2);
    assert.equal(await handed(), 'gone', 'its last link\'s record no longer read, its passage still');
    await restore(2);
    await unpublish('document', 1);
    assert.equal(await handed(), 'gone', 'the link before the last no longer read: the last proves nothing the row could be shown by');
    await restore(1);
    assert.deepEqual(await handed(), ['m3', '2041-01-03', 'The quay office is north.', ['m2', 'm3']], 'every link read again: what holds now');
});

// @lesson -- red with a turn's row kept with its chain's last link alone (repositories/conversationTurns.ts, keptRowOf), its chain read again
// by what is still found and allowed rather than whole (passageSearch.ts, shownRowsColumn's `kept`, allowedFound, linkAllowed): a row handed
// on displaced by an earlier link, or by a later one whose closing rested on a link gone.
test('@lesson a turn asked again hands on a displaced row only with every link of the chain its row keeps found at the version shown and allowed -- each passage and document, each record --: a chain cut anywhere, the row goes', async () => {
    const greek = ['δυτικά', 'ανατολικά', 'βόρεια'];
    const { project, read, row, name, unpublish, restore } = await chainOf(8 * CASES.length + 2, greek.map((value) => `Το γραφείο της προκυμαίας είναι ${value}.`), greek,
        `Το γραφείο της προκυμαίας είναι ${greek.join(' ')}`);
    const again = async (kept: unknown) => {
        const shown = allowedFound(await shownAgain(s.db, project, [kept]), read);
        return shown.length === 0 ? 'gone' : [name(shown[0]!.displaced!.by), shown[0]!.displaced!.day, shown[0]!.displaced!.now, shown[0]!.displaced!.links.map((l) => name(l.by))];
    };
    const kept = keptRowOf(row);
    const whole = ['m3', '2041-01-03', 'Το γραφείο της προκυμαίας είναι βόρεια.', ['m2', 'm3']];
    assert.deepEqual(await again(kept), whole, 'the control: as first shown, each link kept');
    await unpublish('document', 2);
    await unpublish('record', 2);
    assert.equal(await again(kept), 'gone', 'its last link gone');
    await restore(2);
    await unpublish('record', 2);
    assert.equal(await again(kept), 'gone', 'its last link\'s record gone, its document still read');
    await restore(2);
    await unpublish('document', 1);
    assert.equal(await again(kept), 'gone', 'the link before the last gone');
    await restore(1);
    assert.deepEqual(await again(kept), whole, 'every link allowed again: as first shown');
});

// @lesson -- red with the nearest records carrying no mark (search/tools.ts, recordSearch): a record its unit closed read as one that stands,
// the statement that closed it nowhere.
CASES.forEach((c, n) => {
    if (c.expect.search === undefined) return;
    test(`@lesson record_search marks each record as the records tool places it in its unit at the day, a corrected one with the memory that corrected it: ${c.name}`, async () => {
        const { project, docs, recordOf } = await worldOf(c, 2 * CASES.length + n);
        const memoryOf = new Map([...docs].map(([memory, d]) => [d.id, memory]));
        const read = { reader: { kind: 'subject', subject: READER } as const, scope: { projectId: project, clusterIds: [SPACE] }, generation: 0 };
        const reply = await recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { now: () => Date.parse(`${c.day}T12:00:00Z`) });
        assert.ok(!('error' in reply), JSON.stringify(reply));
        // Where the records tool places each record: in front, or in the list behind it that names it.
        const placed = new Map<string, string>();
        for (const type of new Set(c.records.map((r) => r.type))) {
            for (const row of await unitsOf(c, project, type)) {
                for (const value of Object.values(row.front).flat()) for (const by of value.said_by) placed.set(by.id[1], 'front');
                for (const by of row.occurrence?.said_by ?? []) placed.set(by.id[1], 'front');
                for (const list of ['earlier', 'corrected', 'proposed', 'planned', 'unplaced', 'challenged'] as const) for (const id of row[list]?.newest ?? []) placed.set(id[1], list);
            }
        }
        const correctedBy = new Map(Object.entries(c.expect.search!).flatMap(([memory, e]) => c.records.filter((r) => r.memory === memory).map((r) => [r.id, e.displacedBy])));
        const found = (reply as RecordSearchReply).records;
        const marks = found.map((r) => [recordOf.get(r.id[1]), r.standing, r.standing === 'corrected' ? memoryOf.get(r.closed_by?.document ?? '') ?? null : null]);
        assert.deepEqual(marks, found.map((r) => [recordOf.get(r.id[1]), placed.get(r.id[1]) ?? null,
            placed.get(r.id[1]) === 'corrected' ? correctedBy.get(recordOf.get(r.id[1])!) ?? null : null]));
    });
});

// @lesson -- red with an occurrence's replaced statement held with no end (unit_front.sql, the occurrence's standings): its history row
// held open, though its replacing memory took it past on that memory's day.
test('@lesson an occurrence\'s statement replaced as changed reads in its history as held until its replacing memory\'s day, closed by that memory on it', async () => {
    const c = CASES.find((x) => x.name.startsWith('lesson: an occurrence\'s statement whose memory its writer replaced as changed'))!;
    const { project, docs } = await worldOf(c, 4 * CASES.length);
    const copy = md5(`${c.name}/july-copy`);
    const reply = await unitHistory(s.db, readOf(c, project), { record: [SPACE, copy] }, { now: () => Date.parse(`${c.day}T12:00:00Z`) });
    assert.ok(!('error' in reply), JSON.stringify(reply));
    const row = (reply as HistoryReply).rows.find((r) => r.id[1] === copy);
    assert.deepEqual([row?.standing, row?.held?.to, row?.closed_by?.document, row?.closed_by?.day], ['earlier', '2040-02-29', docs.get('m-new')!.id, '2040-03-01']);
});

// @lesson -- red with what displaces a row read past its reader's rule (storeReads.ts, displacementsOf): a replacement the reader may not read
// displacing a row it reads, its words in the reply, its record closed by it.
test('@lesson the reader first: a replacement its reader may not read displaces no row and closes no record it reads, and nothing of it, its words or its document, reaches that reader; its writer reads its row displaced by it', async () => {
    const c = CASES.find((x) => x.name === 'private-successor')!;
    const { project, docs } = await worldOf(c, 3 * CASES.length);
    const [first, second] = [docs.get('t1')!, docs.get('t2')!];
    const scope = { projectId: project, clusterIds: [SPACE] };
    const search = (subject: string) => searchPassages(s.db, { reader: { kind: 'subject', subject }, scope, question: c.memories.map((m) => m.text ?? '').join(' '),
        vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: c.day });
    const read = await search(READER);
    assert.deepEqual(read.map((r) => [r.documentId, r.displaced]), [[first.id, null]], 'its reader: the row it reads, displaced by none');
    const nearest = await recordSearch(s.db, { reader: { kind: 'subject', subject: READER }, scope, generation: 0 }, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP },
        { now: () => Date.parse(`${c.day}T12:00:00Z`) });
    assert.deepEqual((nearest as RecordSearchReply).records.map((r) => [r.document, r.standing, r.closed_by ?? null]), [[first.id, 'front', null]], 'its record in front');
    const shown = JSON.stringify([read, nearest]);
    assert.ok(!shown.includes(second.id) && !shown.includes(second.memory.text!), 'nothing of the replacement');
    const own = await search(second.owner.ownerId);
    assert.deepEqual(own.filter((r) => r.documentId === first.id).map((r) => [r.displaced?.by, r.displaced?.now]), [[second.id, second.memory.text]], 'its writer: displaced by it');
});

/**
 * The memory that displaces each memory's row, and `now`, in a search of every memory's words by the reader at the case's day; 'no row' for
 * none. With `details`, its day and its writer beside them.
 */
async function displacements(c: HoldsCase, n: number, more: (project: string) => Promise<void> = async () => {}, details = false) {
    const { project, docs } = await worldOf(c, n);
    await more(project);
    const memoryOf = new Map([...docs].map(([memory, d]) => [d.id, memory]));
    const rows = await searchPassages(s.db, { reader: { kind: 'subject', subject: READER }, scope: { projectId: project, clusterIds: [SPACE] },
        question: c.memories.map((m) => `${m.text ?? ''} ${m.body ?? ''}`).join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: c.day });
    return Object.fromEntries(c.memories.map((m) => {
        const row = rows.find((r) => r.documentId === docs.get(m.id)!.id);
        const d = row?.displaced ?? null;
        const shown = [d === null ? null : memoryOf.get(d.by) ?? d.by, d?.now ?? null];
        return [m.id, row === undefined ? 'no row' : details ? [...shown, d?.day ?? null, d === null ? null : `${d.ownerKind}:${d.ownerId}`] : shown];
    }));
}

const said = (id: string, writer: string, stated: string, ticket: number, text: string, more: Partial<HoldsCase['memories'][number]> = {}) => ({
    id, writer, said: true, stated, statedAttested: true, ticket, text, ...more });

// @lesson -- red with a row's records read apart from what displaces it (storeReads.ts, displacementsOf): a statement its writer's later
// one closed, or one a correction corrected, read as standing; the displacing words read off another passage than the one its record rests
// on; or a replacement of a memory whose records its units' fronts had closed before it read over them, the search and the records apart.
test('@lesson a row whose records all stand behind is displaced by what closed them, a later statement, a correction or a replacement of its memory, its words those of the passage that statement rests on, as its units\' fronts place them', async () => {
    const c: HoldsCase = {
        name: 'records-behind', reader: 'r', day: '2040-06-01', expect: {},
        memories: [said('m1', 'ns-a/person', '2040-03-02', 1, 'The office is room 4.'),
            said('m2', 'ns-a/person', '2040-04-02', 2, 'A note of the second meeting.', { body: 'The office moved to room 9.' }),
            said('m3', 'ns-a/person', '2040-03-02', 3, 'The door code is 4411.'),
            said('m4', 'ns-a/person', '2040-04-02', 4, 'A note on the doors.', { body: 'The door code was 4412 all along.' }),
            said('m5', 'ns-a/person', '2040-03-02', 5, 'The canteen opens at noon.'),
            said('m6', 'ns-a/person', '2040-04-02', 6, 'A note of the canteen.', { body: 'The canteen opens at one.' }),
            said('m7', 'ns-a/person', '2040-05-02', 7, 'The canteen is closed for good.', { replaces: { memory: 'm5', because: 'changed' } }),
            said('m8', 'ns-a/person', '2040-03-02', 8, 'The gym opens at six.'),
            said('m9', 'ns-a/person', '2040-04-02', 9, 'The gym moved to the annex.', { replaces: { memory: 'm8', because: 'changed' } })],
        records: [
            { id: 'r1', memory: 'm1', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'office' }, values: { value: 'room 4' } },
            { id: 'r2', memory: 'm2', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'office' }, values: { value: 'room 9' }, kind: 'changes', place: 'body' },
            { id: 'c1', memory: 'm3', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'door code' }, values: { value: '4411' } },
            { id: 'c2', memory: 'm4', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'door code' }, values: { value: '4412' }, kind: 'corrects',
                wrong: { value: '4411' }, place: 'body' },
            { id: 'k1', memory: 'm5', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'canteen hours' }, values: { value: 'noon' } },
            { id: 'k2', memory: 'm6', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'canteen hours' }, values: { value: 'one' }, kind: 'changes',
                place: 'body' },
            { id: 'g1', memory: 'm8', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'gym hours' }, values: { value: 'six' } }],
    };
    // m5's record closed by m6's statement before m7 replaced m5, which states no hours: m6's holds, as the records tool reads it. m8's
    // record in front until m9 replaced m8: m9, its first words.
    assert.deepEqual(await displacements(c, 3 * CASES.length + 1), {
        m1: ['m2', 'The office moved to room 9.'], m2: [null, null], m3: ['m4', 'The door code was 4412 all along.'], m4: [null, null],
        m5: ['m6', 'The canteen opens at one.'], m6: [null, null], m7: [null, null], m8: ['m9', 'The gym moved to the annex.'], m9: [null, null],
    });
});

// @lesson -- red with a replacement read as closing a memory whatever its authority or its day (storeReads.ts, displacementsOf, `memory`):
// another writer's change with no grant displacing a row, a change displacing before its day, a correction only from its day, a grant of
// the Space or the project's mandate not read.
test('@lesson a row with no record is displaced by a replacement alone: its writer\'s, the mandate\'s, or one a grant of its Space names with it; another writer\'s with no grant of its Space never; a change from its day, a correction whatever the day', async () => {
    const authority: HoldsCase = {
        name: 'replaced-rows-authority', reader: 'r', day: '2040-06-01', expect: {}, records: [],
        memories: [said('n1', 'ns-a/person', '2040-03-02', 1, 'The pier opens at nine.'),
            said('n2', 'ns-a/person', '2040-03-03', 2, 'The pier opens at ten.', { replaces: { memory: 'n1', because: 'changed' } }),
            said('n3', 'ns-agent-a/agent', '2040-03-02', 3, 'The ferry leaves from berth one.'),
            said('n4', 'ns-agent-b/agent', '2040-03-03', 4, 'The ferry leaves from berth two.', { replaces: { memory: 'n3', because: 'changed' } }),
            said('n5', 'ns-agent-a/agent', '2040-03-02', 5, 'The kiosk sells maps.'),
            said('n6', 'ns-p/person', '2040-03-03', 6, 'The kiosk sells tickets.', { mandate: true, replaces: { memory: 'n5', because: 'changed' } }),
            said('n7', 'ns-agent-c/agent', '2040-03-02', 7, 'The tide gauge reads high.'),
            said('n8', 'ns-agent-d/agent', '2040-03-03', 8, 'The tide gauge reads low.', { replaces: { memory: 'n7', because: 'changed' } }),
            said('n9', 'ns-agent-e/agent', '2040-03-02', 9, 'The crane lifts ten tons.'),
            said('n10', 'ns-agent-f/agent', '2040-03-03', 10, 'The crane lifts twelve tons.', { replaces: { memory: 'n9', because: 'changed' } })],
    };
    // A grant of the Space names the tide gauge's two agents; one of a type, which closes the records it covers, never a memory whole, the crane's.
    const grants = async (project: string) => {
        const [type] = await s.sql<Array<{ type_id: string }>>`SELECT type_id FROM core.record_types WHERE project_id = ${project} AND type_name = 'organization_fact'`;
        for (const [name, scope, writers] of [['space', { cluster_id: SPACE }, ['ns-agent-c', 'ns-agent-d']], ['type', { type_id: type!.type_id }, ['ns-agent-e', 'ns-agent-f']]] as const) {
            await s.sql`INSERT INTO core.closing_grants ${s.sql({ project_id: project, grant_id: `grt_${md5(`${project}/${name}`).slice(0, 24)}`,
                writers: writers.map((ns) => writerOf(`${ns}/agent`).ownerId), ...scope, granted_by: OWNER, granted_at: new Date(),
                idempotency_key_digest: md5(`${project}/${name}`).repeat(2), request_fingerprint: md5(`${project}/${name}`).repeat(2) })}`;
        }
    };
    assert.deepEqual(await displacements(authority, 3 * CASES.length + 2, grants), {
        n1: ['n2', 'The pier opens at ten.'], n2: [null, null], n3: [null, null], n4: [null, null], n5: ['n6', 'The kiosk sells tickets.'], n6: [null, null],
        n7: ['n8', 'The tide gauge reads low.'], n8: [null, null], n9: [null, null], n10: [null, null],
    });
    const days: HoldsCase = {
        name: 'replaced-rows-days', reader: 'r', day: '2040-06-01', expect: {}, records: [],
        memories: [said('d1', 'ns-a/person', '2040-03-02', 1, 'The gate code is red.'),
            said('d2', 'ns-a/person', '2040-07-01', 2, 'The gate code is blue.', { replaces: { memory: 'd1', because: 'changed' } }),
            said('d3', 'ns-a/person', '2040-03-02', 3, 'The lamp is green.'),
            said('d4', 'ns-a/person', '2040-07-01', 4, 'The lamp is amber.', { replaces: { memory: 'd3', because: 'wrong' } })],
    };
    assert.deepEqual(await displacements(days, 3 * CASES.length + 3), { d1: [null, null], d2: [null, null], d3: ['d4', 'The lamp is amber.'], d4: [null, null] });
});

// @lesson -- red with a row's records read as its document's (storeReads.ts, displacementsOf, `own`): a passage whose records stand displaced
// as one whose records another passage holds; and with the first closer read for the last: a row's words displaced by an earlier statement.
test('@lesson a row is its passage: displaced where the records it rests on all stand behind, whatever another passage of its document holds; by the statement that closed the last of them', async () => {
    const c: HoldsCase = {
        name: 'passage-rows', reader: 'r', day: '2040-06-01', expect: {},
        memories: [said('p1', 'ns-a/person', '2040-03-02', 1, 'The archive opens at eight.', { body: 'The archive keeps maps.' }),
            said('p2', 'ns-a/person', '2040-04-02', 2, 'The archive opens at nine.'),
            said('q1', 'ns-a/person', '2040-03-02', 3, 'The museum opens at ten and closes at five.'),
            said('q2', 'ns-a/person', '2040-04-02', 4, 'The museum opens at eleven.'),
            said('q3', 'ns-a/person', '2040-05-02', 5, 'The museum closes at six.')],
        records: [
            { id: 'a1', memory: 'p1', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'archive hours' }, values: { value: 'eight' } },
            { id: 'b1', memory: 'p1', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'archive holdings' }, values: { value: 'maps' }, place: 'body' },
            { id: 'a2', memory: 'p2', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'archive hours' }, values: { value: 'nine' }, kind: 'changes' },
            { id: 'h1', memory: 'q1', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'museum opening' }, values: { value: 'ten' } },
            { id: 'h2', memory: 'q1', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'museum closing' }, values: { value: 'five' } },
            { id: 'h3', memory: 'q2', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'museum opening' }, values: { value: 'eleven' }, kind: 'changes' },
            { id: 'h4', memory: 'q3', type: 'organization_fact', key: { organization: 'Arrowmill', attribute: 'museum closing' }, values: { value: 'six' }, kind: 'changes' }],
    };
    const { project, docs } = await worldOf(c, 3 * CASES.length + 4);
    const memoryOf = new Map([...docs].map(([memory, d]) => [d.id, memory]));
    const rows = await searchPassages(s.db, { reader: { kind: 'subject', subject: READER }, scope: { projectId: project, clusterIds: [SPACE] },
        question: c.memories.map((m) => `${m.text ?? ''} ${m.body ?? ''}`).join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: c.day });
    const got = Object.fromEntries(rows.filter((r) => ['p1', 'q1'].includes(memoryOf.get(r.documentId)!))
        .map((r) => [`${memoryOf.get(r.documentId)} ${r.ordinal}`, memoryOf.get(r.displaced?.by ?? '') ?? null]));
    assert.deepEqual(got, { 'p1 1': 'p2', 'p1 2': null, 'q1 1': 'q3' });
});

// @lesson -- red with what displaces a row named apart from the words it shows (storeReads.ts, displacementsOf, holding and the reply's
// facts): the statement that closed it first named beside the words of the one that holds, its writer's and its document's clear read for
// those words; or the chain stopped at a memory a replacement closed, or begun nowhere where a replacement displaced the row first.
test('@lesson a row closed in a chain -- of changes, a replacement and a change, a change replaced -- is displaced by the statement that holds at its end: its document, its day, its writer and its words', async () => {
    const office = { organization: 'Arrowmill', attribute: 'office' };
    const gate = { organization: 'Arrowmill', attribute: 'gate code' };
    const desk = { organization: 'Arrowmill', attribute: 'desk' };
    const lobby = { organization: 'Arrowmill', attribute: 'lobby scent' };
    // Two worlds, each read whole by the search: its rows the passages of a few memories.
    const first: HoldsCase = { name: 'lesson: a chain of changes', reader: 'r', day: '2040-06-01',
        memories: [said('m1', 'ns-a/person', '2040-03-01', 1, 'The office is room 4.'), said('m2', 'ns-a/person', '2040-03-05', 2, 'The office moved to room 9.'),
            said('m3', 'ns-b/person', '2040-03-09', 3, 'The office moved to room 12.', { mandate: true }),
            said('n1', 'ns-a/person', '2040-03-01', 4, 'The gate code is red.'),
            said('n2', 'ns-a/person', '2040-03-05', 5, 'The gate code is blue.', { replaces: { memory: 'n1', because: 'changed' } }),
            said('n3', 'ns-a/person', '2040-03-09', 6, 'The gate code is green.')],
        records: [{ id: 'r1', memory: 'm1', type: 'organization_fact', key: office, values: { value: 'room 4' } },
            { id: 'r2', memory: 'm2', type: 'organization_fact', key: office, values: { value: 'room 9' }, kind: 'changes' },
            { id: 'r3', memory: 'm3', type: 'organization_fact', key: office, values: { value: 'room 12' }, kind: 'changes' },
            { id: 'g1', memory: 'n1', type: 'organization_fact', key: gate, values: { value: 'red' } },
            { id: 'g2', memory: 'n2', type: 'organization_fact', key: gate, values: { value: 'blue' } },
            { id: 'g3', memory: 'n3', type: 'organization_fact', key: gate, values: { value: 'green' }, kind: 'changes' }],
        expect: {} };
    const second: HoldsCase = { name: 'lesson: a chain through replacements', reader: 'r', day: '2040-06-01',
        memories: [said('o1', 'ns-a/person', '2040-03-01', 1, 'The desk is in hall A.'), said('o2', 'ns-a/person', '2040-03-05', 2, 'The desk moved to hall B.'),
            said('o3', 'ns-a/person', '2040-03-09', 3, 'The desk moved to hall C.', { replaces: { memory: 'o2', because: 'changed' } }),
            said('p1', 'ns-a/person', '2040-03-01', 4, 'A note on the lobby.'),
            said('p2', 'ns-a/person', '2040-03-05', 5, 'The lobby smells of cedar.', { replaces: { memory: 'p1', because: 'changed' } }),
            said('p3', 'ns-a/person', '2040-03-09', 6, 'The lobby smells of mint.')],
        records: [{ id: 'd1', memory: 'o1', type: 'organization_fact', key: desk, values: { value: 'hall A' } },
            { id: 'd2', memory: 'o2', type: 'organization_fact', key: desk, values: { value: 'hall B' }, kind: 'changes' },
            { id: 'l2', memory: 'p2', type: 'organization_fact', key: lobby, values: { value: 'cedar' } },
            { id: 'l3', memory: 'p3', type: 'organization_fact', key: lobby, values: { value: 'mint' }, kind: 'changes' }],
        expect: {} };
    const [a, b] = ['subject:ns-a', 'subject:ns-b'];
    assert.deepEqual(await displacements(first, 4 * CASES.length + 2, undefined, true), {
        m1: ['m3', 'The office moved to room 12.', '2040-03-09', b], m2: ['m3', 'The office moved to room 12.', '2040-03-09', b], m3: [null, null, null, null],
        n1: ['n3', 'The gate code is green.', '2040-03-09', a], n2: ['n3', 'The gate code is green.', '2040-03-09', a], n3: [null, null, null, null] });
    assert.deepEqual(await displacements(second, 4 * CASES.length + 4, undefined, true), {
        o1: ['o3', 'The desk moved to hall C.', '2040-03-09', a], o2: ['o3', 'The desk moved to hall C.', '2040-03-09', a], o3: [null, null, null, null],
        p1: ['p3', 'The lobby smells of mint.', '2040-03-09', a], p2: ['p3', 'The lobby smells of mint.', '2040-03-09', a], p3: [null, null, null, null] });
});

// @lesson -- red with the search's units formed at a generation gone (storeReads.ts, displacementsOf's `own`; searchRecords' guard): a row
// its class's later statement displaced read as standing once the generation is gone, each identity its own root.
test('@lesson the search and record_search refuse GB013 where their rows\' records form units at a generation gone', async () => {
    const c: HoldsCase = { name: 'lesson: a generation gone', reader: 'r', day: '2040-03-10', classes: [['Arrowmill Ltd', 'Arrowmill Limited']],
        memories: [said('g1', 'ns-a/person', '2040-03-01', 1, 'Arrowmill Ltd has forty people.'),
            said('g2', 'ns-a/person', '2040-03-05', 2, 'Arrowmill Limited now has forty-five people.')],
        records: [{ id: 'ltd', memory: 'g1', type: 'organization_fact', key: { organization: 'Arrowmill Ltd', attribute: 'headcount' }, values: { value: '40' } },
            { id: 'lim', memory: 'g2', type: 'organization_fact', key: { organization: 'Arrowmill Limited', attribute: 'headcount' }, values: { value: '45' },
                kind: 'changes' }],
        expect: {} };
    const { project } = await worldOf(c, 4 * CASES.length + 3);
    const read = readOf(c, project);
    const search = () => searchPassages(s.db, { ...read, question: c.memories.map((m) => `${m.text ?? ''} ${m.body ?? ''}`).join(' '), vector: NEAR,
        embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day });
    const nearest = () => recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { now: () => Date.parse(`${c.day}T12:00:00Z`) });
    assert.ok((await search()).some((r) => r.displaced !== null), 'the control: a row its class displaces');
    assert.ok(!('error' in await nearest()), 'the control: record_search answers');
    await s.sql`INSERT INTO core.identity_generations ${s.sql({ project_id: project, generation: 2, published_at: new Date(), erasure_mark: 0 })}`;
    await s.sql`DELETE FROM core.identity_generations WHERE project_id = ${project} AND generation = 1`;
    await assert.rejects(search(), (error: unknown) => failureCode(error) === 'GB013', 'the search');
    await assert.rejects(nearest(), (error: unknown) => failureCode(error) === 'GB013', 'record_search');
});

/**
 * A world of `orgs` organizations' offices, each opened `times` times, each time in a memory of its own, and shut after where `shut` holds
 * its index: a unit each, its front `open` or `shut`, every one stating `open`.
 */
function officesCase(name: string, orgs: number, times: number, shut: (n: number) => boolean): HoldsCase {
    const memories: Memory[] = [{ id: 'm-shut', writer: 'ns-harbour/person', said: true, stated: '2040-03-20', statedAttested: true, ticket: times + 1 }];
    const records: Rec[] = [];
    for (let t = 1; t <= times; t++) memories.push({ id: `m${t}`, writer: 'ns-harbour/person', said: true, stated: `2040-03-0${t}`, statedAttested: true, ticket: t });
    for (let n = 1; n <= orgs; n++) {
        const key = { organization: `Quay ${n}`, attribute: 'office' };
        for (let t = 1; t <= times; t++) records.push({ id: `o${n}-${t}`, memory: `m${t}`, type: 'organization_fact', key, values: { value: 'open' } });
        if (shut(n)) records.push({ id: `o${n}-shut`, memory: 'm-shut', type: 'organization_fact', key, values: { value: 'shut' }, kind: 'changes' });
    }
    return { name, reader: 'r', day: '2040-04-01', memories, records, expect: {} };
}

/** The records tool's pages of organization_fact, read to the last with the walk `walkMost` allows: each page's units by `field`, its
 * organization unless named, whether it is complete, whether a cursor follows. */
async function walkOf(c: HoldsCase, project: string, where: Record<string, unknown>, walkMost?: number, field = 'organization') {
    const pages: Array<{ readonly units: string[]; readonly complete: boolean; readonly cursor: boolean }> = [];
    let cursor: unknown;
    for (let n = 0; n < 50; n++) {
        const reply = await records(s.db, readOf(c, project), { type: 'organization_fact', where, ...(cursor === undefined ? {} : { cursor }) },
            { now: () => Date.parse(`${c.day}T12:00:00Z`), ...(walkMost === undefined ? {} : { walkMost }) });
        assert.ok(!('error' in reply), JSON.stringify(reply));
        const page = reply as RecordsReply;
        pages.push({ units: page.rows.map((row) => String((row.unit as Record<string, unknown>)[field])), complete: page.complete, cursor: page.next_cursor !== undefined });
        if (page.next_cursor === undefined) break;
        cursor = page.next_cursor;
    }
    return pages;
}

/** How many times each read of `relation` runs in the one statement `run` sends, its plan read with no sequential scan. */
async function loopsOf(relation: string, run: Parameters<typeof sentBy>[1]): Promise<number[]> {
    type Node = { 'Relation Name'?: string; 'Actual Loops'?: number; Plans?: Node[] };
    const statement = await sentBy(s, run);
    const plan = await s.sql.begin(async (held) => {
        await held.unsafe('SET LOCAL enable_seqscan = off');
        const [row] = await held.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.sql}`, [...statement.params] as never[]);
        return (row!['QUERY PLAN'] as Array<{ Plan: Node }>)[0]!.Plan;
    });
    const nodes = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
    return nodes(plan).filter((n) => n['Relation Name'] === relation).map((n) => n['Actual Loops'] ?? 0);
}
/** How many times each probe of the classes runs in a unit page's statement. */
const classProbes = (read: Parameters<typeof readUnitPage>[1]) => loopsOf('identity_roots', (db) => readUnitPage(db, read));

// @lesson -- red with a filter of what holds read past its walk (storeReads.ts, readUnitPage's `examined`), with its next page started after
// its last row rather than its last unit examined (readUnitPage's `next`), and with a page of no row said complete (tools.ts, pageOf's `end`).
test('@lesson a filter of what holds reads the units its walk may examine, then stops: a page of fewer units or none says it is not complete and resumes after the last unit examined; page after page, each unit that matches comes once, in key order, complete only at the end', async () => {
    const c = officesCase('walk: seven offices opened, three shut since', 7, 1, (n) => n % 3 === 1);
    const { project } = await worldOf(c, 5 * CASES.length);
    const whole = await walkOf(c, project, { field: { value: 'open' } });
    assert.deepEqual(whole.map((p) => [p.units.length, p.complete, p.cursor]), [[4, true, false]], 'the product\'s walk: one page, every open unit');
    const stepped = await walkOf(c, project, { field: { value: 'open' } }, 1);
    assert.equal(stepped.length, 7, 'a walk of one unit a page: a page a unit');
    assert.deepEqual(stepped.flatMap((p) => p.units), whole[0]!.units, 'every open unit once, in key order');
    assert.deepEqual(stepped.map((p) => [p.complete, p.cursor]), [...new Array(6).fill([false, true]), [true, false]], 'complete at the end alone');
    assert.ok(stepped.some((p) => p.units.length === 0 && !p.complete), 'a page of no unit that continues');
    const none = await walkOf(c, project, { held_in: ['1990-01-01', '1990-01-31'] }, 1);
    assert.deepEqual(none.map((p) => [p.units.length, p.complete]), [...new Array(6).fill([0, false]), [0, true]], 'none holds: seven empty pages, the last complete');
});

/** A case of `orgs` quays' offices, one statement each: said in January where `early` says, in March elsewhere. */
function quaysCase(name: string, orgs: number, early: (n: number) => boolean): HoldsCase {
    const memories: Memory[] = [{ id: 'm-jan', writer: 'ns-harbour/person', said: true, stated: '2040-01-02', statedAttested: true, ticket: 1 },
        { id: 'm-mar', writer: 'ns-harbour/person', said: true, stated: '2040-03-01', statedAttested: true, ticket: 2 }];
    const records: Rec[] = Array.from({ length: orgs }, (_, i) => ({ id: `q${i + 1}`, memory: early(i + 1) ? 'm-jan' : 'm-mar', type: 'organization_fact',
        key: { organization: `Quay ${i + 1}`, attribute: 'office' }, values: { value: 'open' } }));
    return { name, reader: 'r', day: '2040-04-01', memories, records, expect: {} };
}

// @lesson -- red with a page that showed rows resuming after its last row, not after the last unit its walk examined (tools.ts, pageOf's
// `end`): the units walked past its last row were walked again, a page more each time.
test('@lesson a page whose walk examined units past its last row resumes after the last it examined: thirty units walked three a page take ten pages, each unit that held in January once', async () => {
    const c = quaysCase('walk: thirty quays, one in five said in January', 30, (n) => n % 5 === 0);
    const { project } = await worldOf(c, 5 * CASES.length + 4);
    const pages = await walkOf(c, project, { held_in: ['2040-01-10', '2040-01-20'] }, 2 * (FRONT_UNIT_US + FRONT_STATEMENT_US) + 1);
    const units = pages.flatMap((p) => p.units);
    assert.deepEqual([pages.length, units.length, new Set(units).size], [10, 6, 6], 'ten pages; six units, each once');
});

// @lesson -- red with a unit weighed by its front alone, not by its statements (storeReads.ts, readUnitPage's `weight`): a walk then examined
// as many units of many statements as of one, past what its bound measures.
test('@lesson a walk weighs each unit by its statements: within the weight of one unit of one statement and a microsecond, a page examines two units of one statement but one of three', async () => {
    const pagesOf = async (times: number, at: number) => {
        const c = officesCase(`walk: four offices, each opened ${times} times`, 4, times, () => false);
        const { project } = await worldOf(c, 5 * CASES.length + at);
        return (await walkOf(c, project, { held_in: ['1990-01-01', '1990-01-31'] }, FRONT_UNIT_US + FRONT_STATEMENT_US + 1)).length;
    };
    assert.deepEqual([await pagesOf(1, 2), await pagesOf(3, 3)], [2, 4], 'two pages of two units; four of one');
});

// @lesson -- red with a unit weighed by the statements its filters kept, not by every statement its front reads (storeReads.ts, readUnitPage's
// `keyed` candidates): a value's filter, or a document's, then examined offices of four statements as if each held one, two a page.
test('@lesson a walk weighs each unit by every statement its front reads, whatever chose it: offices of four statements, chosen by a value one of them holds or by the document one of them stands in, take a page each, as a window over none does', async () => {
    const c = officesCase('walk: four offices opened three times, each shut', 4, 3, () => true);
    const { project, docs } = await worldOf(c, 5 * CASES.length + 20);
    const most = FRONT_UNIT_US + FRONT_STATEMENT_US + 1;
    const none = ['1990-01-01', '1990-01-31'];
    const pages = [await walkOf(c, project, { held_in: none }, most), await walkOf(c, project, { field: { value: 'shut' } }, most),
        await walkOf(c, project, { doc: docs.get('m-shut')!.id, held_in: none }, most)];
    assert.deepEqual(pages.map((p) => p.length), [4, 4, 4], 'a page an office, whatever chose it');
    assert.equal(new Set(pages[1]!.flatMap((p) => p.units)).size, 4, 'each shut office once');
});

// @lesson -- red with a walk examining every unit of its type, not those its filters chose (storeReads.ts, readUnitPage's `walked`, its
// `chosen`): an office no statement of which the document asked stands in handed by its front, and weighed by the walk.
test('@lesson a walk examines only the units its filters chose: an office none of whose statements the document asked stands in is neither handed nor examined, though its front holds the value asked', async () => {
    const c = officesCase('walk: four offices opened three times, the second and fourth shut', 4, 3, (n) => n % 2 === 0);
    const { project, docs } = await worldOf(c, 5 * CASES.length + 21);
    const most = FRONT_UNIT_US + 4 * FRONT_STATEMENT_US + 1;
    const shut = (await walkOf(c, project, { field: { value: 'shut' } }))[0]!.units;
    assert.equal(shut.length, 2, 'the control: two offices shut');
    const inDocument = await walkOf(c, project, { doc: docs.get('m-shut')!.id, field: { value: 'shut' } }, most);
    assert.deepEqual([inDocument.length, inDocument.flatMap((p) => p.units)], [1, shut], 'the two shut offices, in one page of two');
    const open = await walkOf(c, project, { doc: docs.get('m-shut')!.id, field: { value: 'open' } }, most);
    assert.deepEqual([open.length, open.flatMap((p) => p.units)], [1, []], 'no open office stands in that document');
});

// @lesson -- red with a walking front finding its statements through its identities' tags (storeReads.ts, frontOfUnit's `byAddress`, the
// units' addresses): each unit of an organization that names many reading every record naming it, a page's reads growing as their square.
test('@lesson a walk\'s fronts read their statements by the addresses the walk formed them of: a page over sixty attributes of one organization reads each of its records a few times, not once for each of its units', async () => {
    const memories: Memory[] = [{ id: 'm1', writer: 'ns-harbour/person', said: true, stated: '2040-03-01', statedAttested: true, ticket: 1 }];
    const facts: Rec[] = Array.from({ length: 60 }, (_, i) => ({ id: `a${i}`, memory: 'm1', type: 'organization_fact',
        key: { organization: 'Quay', attribute: `attribute ${i}` }, values: { value: 'open' } }));
    const c: HoldsCase = { name: 'walk: one organization, sixty attributes', reader: 'r', day: '2040-06-01', memories, records: facts, expect: {} };
    const { project } = await worldOf(c, 5 * CASES.length + 24);
    await s.sql`ANALYZE core.memories, core.documents`;
    const { value, read } = await memoriesRead(s.db, (tx) => records(tx, readOf(c, project), { type: 'organization_fact', where: { held_in: ['1990-01-01', '1990-01-31'] } },
        { now: () => Date.parse(`${c.day}T12:00:00Z`) }));
    assert.ok(!('error' in value) && (value as RecordsReply).complete, JSON.stringify(value));
    assert.ok(read < 6 * facts.length, `the page read ${read} rows of core.memories for ${facts.length} records`);
});

// @lesson -- red with a walk's fronts read by their addresses where a key's field is asked (storeReads.ts, readUnitPage's `whole`): the
// filter keeps one name of a class, and the unit's statement under its other name, which its front holds, is not read.
test('@lesson a filter of what holds that asks a key\'s field forms each front of every statement of its unit: a name asked reads the statements of its class\'s other name', async () => {
    const c: HoldsCase = { name: 'walk: a key\'s field asked, a class of two names', reader: 'r', day: '2040-06-01', classes: [['Arrowmill Ltd', 'Arrowmill Limited']],
        memories: [said('k1', 'ns-a/person', '2040-03-01', 1, 'Arrowmill Ltd has forty people.'),
            said('k2', 'ns-a/person', '2040-03-05', 2, 'Arrowmill Limited now has forty-five people.')],
        records: [{ id: 'ltd', memory: 'k1', type: 'organization_fact', key: { organization: 'Arrowmill Ltd', attribute: 'headcount' }, values: { value: '40' } },
            { id: 'lim', memory: 'k2', type: 'organization_fact', key: { organization: 'Arrowmill Limited', attribute: 'headcount' }, values: { value: '45' },
                kind: 'changes' }],
        expect: {} };
    const { project } = await worldOf(c, 5 * CASES.length + 25);
    const reply = await records(s.db, readOf(c, project), { type: 'organization_fact',
        where: { field: { organization: tagOf('ORGANIZATION', 'Arrowmill Ltd') }, held_in: ['2040-05-01', '2040-05-31'] } }, { now: () => Date.parse(`${c.day}T12:00:00Z`) });
    assert.ok(!('error' in reply), JSON.stringify(reply));
    assert.deepEqual((reply as RecordsReply).rows.map((row) => (row.front['value'] ?? []).map((v) => v.value)), [['45']], JSON.stringify(reply));
});

// @lesson -- red with a walk weighing a unit by its statements alone where its front finds them through its identities' tags (storeReads.ts,
// readUnitPage's `found`), with the tags of its class's other name left out, or with records its reader may not read counted: a page within
// three such fronts' weight then examined more units than four, or fewer.
test('@lesson a walk that asks a key\'s field weighs each unit by every record its front reads through its identities\' tags: a name asked of a class of two, its every record and its other name\'s that the reader reads counted, a page within three fronts\' weight examines four units', async () => {
    const memory = (id: string, ticket: number, readers?: readonly string[]): Memory => ({ id, writer: 'ns-harbour/person', said: true, stated: '2040-03-01',
        statedAttested: true, ticket, ...(readers === undefined ? {} : { readers }) });
    const facts = (memory: string, organization: string, attribute: string, n: number): Rec[] => Array.from({ length: n }, (_, i) => ({
        id: `${memory}-${i}`, memory, type: 'organization_fact', key: { organization, attribute: `${attribute} ${i}` }, values: { value: 'open' } }));
    const c: HoldsCase = { name: 'walk: a key\'s field asked, its class\'s other name in many records', reader: 'r', day: '2040-06-01',
        classes: [['Wharf Ltd', 'Wharf Limited']], memories: [memory('m-ltd', 1), memory('m-lim', 2), memory('m-hidden', 3, [])],
        records: [...facts('m-ltd', 'Wharf Ltd', 'berth', 12), ...facts('m-lim', 'Wharf Limited', 'slip', 36), ...facts('m-hidden', 'Wharf Limited', 'dock', 48)],
        expect: {} };
    const { project } = await worldOf(c, 5 * CASES.length + 26);
    // Each of the twelve units of the name asked, one statement each, reads its name's twelve records and its other name's thirty-six.
    const front = FRONT_UNIT_US + FRONT_STATEMENT_US + 48 * FRONT_READ_US;
    const pages = await walkOf(c, project, { field: { organization: tagOf('ORGANIZATION', 'Wharf Ltd') }, held_in: ['2040-03-02', '2040-03-31'] }, 3 * front + 1,
        'attribute');
    assert.deepEqual(pages.map((p) => [p.units.length, p.complete]), [[4, false], [4, false], [4, true]], 'three pages of four units, each held in March');
    assert.equal(new Set(pages.flatMap((p) => p.units)).size, 12, 'each unit once');
});

// @lesson -- red with a front's weight read off the constants the lesson's budget is made of (storeReads.ts, FRONT_UNIT_US, FRONT_STATEMENT_US,
// FRONT_READ_US): a weight doubled doubled the budget derived from it, and the page it examined stayed.
test('@lesson at a fixed budget of 1,198 µs -- three fronts of a unit, a statement and 48 records at the measured weights, and one -- a walk that asks a name examines four units a page', async () => {
    const memory = (id: string, ticket: number, readers?: readonly string[]): Memory => ({ id, writer: 'ns-harbour/person', said: true, stated: '2040-03-01',
        statedAttested: true, ticket, ...(readers === undefined ? {} : { readers }) });
    const facts = (memory: string, organization: string, attribute: string, n: number): Rec[] => Array.from({ length: n }, (_, i) => ({
        id: `${memory}-${i}`, memory, type: 'organization_fact', key: { organization, attribute: `${attribute} ${i}` }, values: { value: 'open' } }));
    const c: HoldsCase = { name: 'walk: a fixed budget, a key\'s field asked, its class\'s other name in many records', reader: 'r', day: '2040-06-01',
        classes: [['Wharf Ltd', 'Wharf Limited']], memories: [memory('m-ltd', 1), memory('m-lim', 2), memory('m-hidden', 3, [])],
        records: [...facts('m-ltd', 'Wharf Ltd', 'berth', 12), ...facts('m-lim', 'Wharf Limited', 'slip', 36), ...facts('m-hidden', 'Wharf Limited', 'dock', 48)],
        expect: {} };
    const { project } = await worldOf(c, 5 * CASES.length + 27);
    const pages = await walkOf(c, project, { field: { organization: tagOf('ORGANIZATION', 'Wharf Ltd') }, held_in: ['2040-03-02', '2040-03-31'] }, 1_198, 'attribute');
    assert.deepEqual(pages.map((p) => [p.units.length, p.complete]), [[4, false], [4, false], [4, true]]);
});

// @lesson -- red with a key's field asked of a word weighed by every record its units' identities' tags find (storeReads.ts, readUnitPage's
// `whole`): each unit read through its organization's every record, the walk paid their count before it knew its page.
test('@lesson a walk that asks a key\'s field of a word reads each unit by its statements\' addresses, weighing them alone: four units a page within three fronts of a statement, however many records their organizations hold, the reader\'s or none\'s', async () => {
    const memory = (id: string, ticket: number, readers?: readonly string[]): Memory => ({ id, writer: 'ns-harbour/person', said: true, stated: '2040-03-01',
        statedAttested: true, ticket, ...(readers === undefined ? {} : { readers }) });
    const ORGANIZATIONS = Array.from({ length: 12 }, (_, i) => `Quay Holding ${String.fromCharCode(65 + i)}`);
    const facts = (memoryId: string, organization: string, attribute: string, n: number): Rec[] => Array.from({ length: n }, (_, i) => ({
        id: `${memoryId}-${organization}-${attribute}-${i}`, memory: memoryId, type: 'organization_fact', key: { organization, attribute: n === 1 ? attribute : `${attribute} ${i}` },
        values: { value: 'open' } }));
    for (const hidden of [0, 40]) {
        const c: HoldsCase = { name: `walk: a key's field asked of a word, ${hidden} hidden records an organization`, reader: 'r', day: '2040-06-01',
            memories: [memory('m-seen', 1), memory('m-hidden', 2, [])],
            records: ORGANIZATIONS.flatMap((o) => [...facts('m-seen', o, 'headquarters', 1), ...facts('m-seen', o, 'berth', 8), ...facts('m-hidden', o, 'dock', hidden)]),
            expect: {} };
        const { project } = await worldOf(c, 5 * CASES.length + 28 + hidden);
        const pages = await walkOf(c, project, { field: { attribute: 'headquarters' }, held_in: ['2040-03-02', '2040-03-31'] }, 3 * (FRONT_UNIT_US + FRONT_STATEMENT_US) + 1);
        assert.deepEqual(pages.map((p) => [p.units.length, p.complete]), [[4, false], [4, false], [4, true]], `${hidden} hidden records an organization`);
    }
});

// @lesson -- red with a `self` key's records grouped by their writer alone, not by their document too (storeReads.ts, candidatesQuery's
// discriminator): a person's words of herself and her agent's on her credential read as one speaker's, one unit, the other's statement lost.
test('@lesson one writer\'s words of itself in two documents of two speakers -- a person\'s, and her agent\'s on her credential -- are two units, each its speaker\'s', async () => {
    const c: HoldsCase = { name: 'self: one writer, two speakers', reader: 'r', day: '2040-06-01', expect: {},
        memories: [{ id: 'p1', writer: 'ns-cy/person', said: true, stated: '2040-03-01', statedAttested: true, ticket: 1 },
            { id: 'p2', writer: 'ns-cy/person', said: true, stated: '2040-03-05', statedAttested: true, ticket: 2 }],
        records: [{ id: 'hers', memory: 'p1', type: 'preference', key: { who: 'self', topic: 'time' }, values: { value: 'mornings' } },
            { id: 'agents', memory: 'p2', type: 'preference', key: { who: 'self', topic: 'time' }, values: { value: 'evenings' } }] };
    const { project, docs } = await worldOf(c, 5 * CASES.length + 22);
    await s.sql`UPDATE core.documents SET speaker = 'agent' WHERE project_id = ${project} AND document_id = ${docs.get('p2')!.id}`;
    const fronts = (await unitsOf(c, project, 'preference')).map((u) => Object.values(u.front).flatMap((values) => values.map((v) => v.value)));
    assert.deepEqual(fronts.sort(), [['evenings'], ['mornings']], 'two units, each its speaker\'s value');
});

// @lesson -- red with the records tool marking a front's records otherwise than the store's read decided them (storeReads.ts, readUnitPage's
// decided records, which tools.ts's records reads as they come): the reader's own statement said another's.
test('@lesson the records tool marks each record a front names as the store\'s read decided it: the reader\'s own statement hers, another writer\'s not', async () => {
    const key = { organization: 'Pier', attribute: 'office' };
    const c: HoldsCase = { name: 'marks: two writers of one office', reader: 'r', day: '2040-04-01', expect: {},
        memories: [{ id: 'own', writer: `${READER}/person`, said: true, stated: '2040-03-01', statedAttested: true, ticket: 1 },
            { id: 'other', writer: 'ns-wharf/person', said: true, stated: '2040-03-02', statedAttested: true, ticket: 2 }],
        records: [{ id: 'w', memory: 'own', type: 'organization_fact', key, values: { value: 'west wing' } },
            { id: 'e', memory: 'other', type: 'organization_fact', key, values: { value: 'east wing' } }] };
    const { project } = await worldOf(c, 5 * CASES.length + 5);
    const [row] = await unitsOf(c, project, 'organization_fact');
    const marks = Object.fromEntries((row!.front.value ?? []).map((v) => [v.value, v.said_by.map((by) => (by as { readonly mine?: boolean }).mine)]));
    assert.deepEqual(marks, { 'west wing': [true], 'east wing': [false] });
});

// @lesson -- red with every record's key formed alone (storeReads.ts, candidatesQuery's `raw`) and with every unit's members formed before the
// page is chosen (frontOfUnit's unit_members): the classes' probes then run once a record and the members' reads once a unit of the type.
test('@lesson a page of a type forms each raw key once and the members of the units it reads alone: the classes probed once a key, the members read once a unit of the page', async () => {
    const c = officesCase('walk: six offices, each opened three times', 6, 3, () => false);
    const { project } = await worldOf(c, 5 * CASES.length + 1);
    const [type] = await s.sql<Array<{ type_id: string; unit_key: string[] }>>`SELECT type_id, unit_key FROM core.record_types
        WHERE project_id = ${project} AND type_name = 'organization_fact'`;
    const read = { ...readOf(c, project), day: c.day, typeName: 'organization_fact', typeId: type!.type_id, keyFields: type!.unit_key, rows: 2,
        walkMost: WALK_US_MOST };
    const probes = await classProbes(read);
    assert.ok(!probes.includes(c.records.length), `no probe of the classes once a record: ${JSON.stringify(probes)}`);
    assert.ok(probes.includes(read.rows + 1), `the members read once a unit of the page: ${JSON.stringify(probes)}`);
    assert.equal((await readUnitPage(s.db, read)).units.length, read.rows, 'the page');
    await assert.rejects(readUnitPage(s.db, { ...read, walkMost: 0 }), /a walk spends a whole number of microseconds/, 'a walk of nothing refused');
});

// @lesson -- red with a replacement's mandate decided a second time: by the kernel, of the replacement's writer, administration or grants
// (unit_front.sql, rm), or by a read beside the one it hands core.replacements_held (storeReads.ts, what the kernel takes as replaced_mandated).
// Read off the kernel Postgres installed and off the read's text, as no record the constraints admit tells a second computation from the first.
test('@lesson a replacement\'s mandate is decided once, by the read that hands the replacements to core.replacements_held: the kernel takes it as given, compares no writer of a replacement, and each read hands it the held one', async () => {
    const [kernel] = await s.sql<Array<{ args: string[]; body: string }>>`SELECT p.proargnames AS args, p.prosrc AS body FROM pg_catalog.pg_proc AS p
        JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace WHERE n.nspname = 'core' AND p.proname = 'unit_front'`;
    // The kernel's statements, each to its semicolon, its comments out, its white space one space.
    const statements = kernel!.body.replace(/--[^\n]*/g, '').split(';').map((x) => x.replace(/\s+/g, ' ').trim());
    assert.deepEqual(statements.filter((x) => /(?<!\w)rm\[[^\]]*\]\s*:=/.test(x)), ['rm[i] := coalesce(replaced_mandated[i], false)'],
        'the kernel takes the mandate as the read decided it');
    // A comparison of it, either side of =, <>, != or IS; an assignment's := is no comparison.
    const compared = /\breplaced_writer\[[^\]]*\]\s*(?:(?<![:<>!])=|<>|!=|IS\b)|(?:(?<![:<>!])=|<>|!=|\bIS(?: NOT)? DISTINCT FROM)\s*replaced_writer\b/;
    assert.ok(statements.includes('by_writer[i] := replaced_writer[i]'), 'the control: a replacement\'s writer shown as what closed a statement');
    assert.deepEqual(statements.filter((x) => compared.test(x)), [], 'a replacement\'s writer compared with no writer');
    assert.deepEqual(kernel!.args.filter((name) => name.startsWith('replaced_')),
        ['replaced_by', 'replaced_because', 'replaced_day', 'replaced_writer', 'replaced_mandated'], 'nothing else of a replacement reaches the kernel');
    const read = readFileSync(new URL('../repositories/storeReads.ts', import.meta.url), 'utf8');
    assert.equal(read.match(/'mandated',/g)?.length, 1, 'the read decides it at one place: the member it hands core.replacements_held');
    assert.deepEqual([...new Set([...read.matchAll(/(\S+) AS replaced_mandated\b/g)].map((m) => m[1]))], ['p.mandated'],
        'each read hands the kernel the mandate of the replacement that holds');
});

// @lesson -- red with the units of records of several types formed by their key alone (storeReads.ts, unitsQuery's grouping), with a unit's
// key holding its type's name (candidatesQuery's key, whose digest a records cursor holds), and with a records cursor read on any type's page
// (tools.ts, records' check of its type's id): one type's records stand in no unit; a rename between two pages moves a unit; a place crosses types.
test('@lesson two types whose keys say the same words are two units, each its own type\'s: record_search marks each record in its own; a type read a unit a page by a cursor that names it by its id, a rename between two pages moving no unit, the other type\'s page refusing that cursor', async () => {
    const berths = ['east quay', 'west quay', 'dry dock', 'προβλήτα δύο', '第三埠頭'];
    const c: HoldsCase = { name: 'lesson: two types of one key\'s words, a unit a page', reader: 'r', day: '2040-04-01', expect: {},
        memories: [{ id: 'm1', writer: 'ns-harbour/person', said: true, stated: '2040-03-01', statedAttested: true, ticket: 1 }],
        records: ['survey_item', 'survey_note'].flatMap((type) => berths.map((berth, n): Rec => ({ id: `${type} ${n}`, memory: 'm1', type, key: { berth },
            values: { status: 'open' } }))) };
    const { project, recordOf } = await worldOf(c, 5 * CASES.length + 6);
    const read = readOf(c, project);
    const now = () => Date.parse(`${c.day}T12:00:00Z`);
    const nearest = await recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { now }) as RecordSearchReply;
    assert.deepEqual(nearest.records.map((r) => [recordOf.get(r.id[1]), r.standing]).sort(), c.records.map((r) => [r.id, 'front']).sort(),
        'record_search: each record in front of its own type\'s unit');
    // A type's units read a unit a page, a walk of one unit; after each page, `named` says the name the next call gives the type.
    const where = { field: { status: 'open' } };
    const walk = async (type: string, named: (page: number) => Promise<string> = async () => type) => {
        const units: string[] = [];
        let [name, cursor]: [string, unknown] = [type, undefined];
        for (let n = 0; n < 20; n++) {
            const page = await records(s.db, read, { type: name, where, ...(cursor === undefined ? {} : { cursor }) }, { now, walkMost: 1 });
            assert.ok(!('error' in page), JSON.stringify(page));
            units.push(...(page as RecordsReply).rows.map((row) => String((row.unit as Record<string, unknown>).berth)));
            if ((page as RecordsReply).next_cursor === undefined) return units;
            [name, cursor] = [await named(n), (page as RecordsReply).next_cursor];
        }
        return assert.fail('no last page in 20');
    };
    const notes = await walk('survey_note');
    assert.deepEqual([...notes].sort(), [...berths].sort(), 'the control: each unit once');
    const rename = (from: string, to: string) => s.sql.begin(async (tx) => {
        await tx`UPDATE core.record_types SET type_name = ${to} WHERE project_id = ${project} AND type_name = ${from}`;
        await tx`UPDATE core.memories SET memory_type = ${to}, unit_key = pg_catalog.jsonb_set(unit_key, '{0}', pg_catalog.to_jsonb(${to}::text))
            WHERE project_id = ${project} AND memory_type = ${from}`;
    });
    try {
        const renamed = await walk('survey_note', async (n) => { if (n === 0) await rename('survey_note', 'survey_log'); return 'survey_log'; });
        assert.deepEqual(renamed, notes, 'a rename between two pages: each unit once, in its order');
    } finally {
        await rename('survey_log', 'survey_note');
    }
    // One type's cursor handed to the other's page, whose units of the same words have the same digests: refused by its type's id.
    const first = await records(s.db, read, { type: 'survey_note', where }, { now, walkMost: 1 }) as RecordsReply;
    const crossed = await records(s.db, read, { type: 'survey_item', where, cursor: first.next_cursor }, { now, walkMost: 1 });
    assert.match(String((crossed as { readonly error?: unknown }).error), /^"cursor" takes/, 'another type\'s cursor refused');
});

// @lesson -- red with the memory of a document a search shows beside its rows left out (passageSearch.ts, searchPassagesAnswering's
// `memories`; storeReads.ts, the client's id of what displaces a row, of what stands beside it and of what holds now in its place): a fact its
// thread lists shown by its document's id where it displaces a row, stands beside one or states what holds now, one memory under two ids.
test('@lesson the search for an answer names the memory of every document it shows -- a row\'s, the one that displaces it, the one beside it, the one that states what holds now in the place of a value of it --, none of the three a row of the reader\'s own rows read', async () => {
    const quay = { organization: 'Quay', attribute: 'office' };
    const office = (id: string, memory: string, value: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'organization_fact', key: quay, values: { value }, ...more });
    const berth = (id: string, memory: string, status: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'survey_item', key: { berth: 'quay one' }, values: { status, finding: 'a crack' }, ...more });
    const cases: Array<readonly [HoldsCase, 'displaced' | 'beside' | 'moved']> = [
        [{ name: 'memories: a row displaced by an administrator\'s memory', reader: 'r', day: '2040-04-01', expect: {},
            memories: [said('row', `${READER}/person`, '2040-03-01', 1, 'The Quay office is in the west wing.'),
                said('by', 'admin/person', '2040-03-05', 2, 'The Quay office moved to the east wing.', { mandate: true })],
            records: [office('w', 'row', 'west wing'), office('e', 'by', 'east wing', { kind: 'changes' })] }, 'displaced'],
        [{ name: 'memories: a row beside another writer\'s memory', reader: 'r', day: '2040-04-01', expect: {},
            memories: [said('row', `${READER}/person`, '2040-03-01', 1, 'The Quay office is in the west wing.'),
                said('by', 'ns-pier/person', '2040-03-05', 2, 'The Quay office is in the east wing.')],
            records: [office('w', 'row', 'west wing'), office('e', 'by', 'east wing')] }, 'beside'],
        [{ name: 'memories: a row one value of which moved by another writer\'s memory', reader: 'r', day: '2040-04-01', expect: {},
            memories: [said('row', `${READER}/person`, '2040-03-01', 1, 'The Quay office is open, with a crack.'),
                said('by', 'ns-pier/person', '2040-03-05', 2, 'The Quay office is closed, the crack still there.')],
            records: [berth('o', 'row', 'open'), berth('c', 'by', 'closed', { kind: 'changes' })] }, 'moved'],
    ];
    for (const [n, [c, how]] of cases.entries()) {
        const { project, docs } = await worldOf(c, 9 * CASES.length + 1 + n);
        const [row, by] = [docs.get('row')!.id, docs.get('by')!.id];
        const read = { reader: { kind: 'subject', subject: READER } as const, scope: { projectId: project, clusterIds: [SPACE] },
            filters: { writers: ['mine'] } };
        const found = await searchPassagesAnswering(s.db, { ...read, question: 'The Quay office west east wing', vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP,
            generation: 0, day: c.day });
        const shown = how === 'displaced' ? found.rows[0]?.displaced?.by : how === 'beside' ? found.rows[0]?.beside[0]?.by : found.rows[0]?.moved[0]?.now[0]?.by;
        assert.deepEqual([found.rows.map((r) => r.documentId), shown], [[row], by], `${how}: the control, its row alone, the other document ${how}`);
        assert.deepEqual([...found.memories.keys()].sort(), [row, by].sort(), `${how}: the memory of each`);
    }
});

// @lesson -- red with the classes read of a row's own words alone (passageSearch.ts, classesShown, what stands beside a row): a model shown one
// firm's second name in what displaces a row, stands beside it or holds now in a value's place is not told that both are one.
test('@lesson the search for an answer reads the class of each name its model is shown beside a row: in the words that displace it, in the value that stands beside it, in the one that holds now in the place of a value of it', async () => {
    const [one, other] = ['Arrowmill Ltd', 'Arrowmill Limited'].map((name) => tagOf('ORGANIZATION', name)) as [string, string];
    const keeper = (id: string, memory: string, value: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'organization_fact', key: { organization: 'Quay', attribute: 'keeper' }, values: { value }, ...more });
    const berth = (id: string, memory: string, status: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'survey_item', key: { berth: 'quay one' }, values: { status, finding: 'a crack' }, ...more });
    const row = said('row', `${READER}/person`, '2040-03-01', 1, `Quay one is kept by ${one} and its crew, with a crack.`);
    const by = (writer: string, more: Partial<HoldsCase['memories'][number]> = {}) => said('by', writer, '2040-03-05', 2, `Quay one is kept by ${other} and no crew, the crack still there.`, more);
    const base = { reader: 'r', day: '2040-04-01', expect: {}, classes: [['Arrowmill Ltd', 'Arrowmill Limited']] };
    const cases: ReadonlyArray<readonly [HoldsCase, 'displaced' | 'beside' | 'moved']> = [
        [{ ...base, name: 'classes: a row displaced by an administrator\'s memory', memories: [row, by('admin/person', { mandate: true })],
            records: [keeper('k', 'row', `${one} and its crew`), keeper('l', 'by', `${other} and no crew`, { kind: 'changes' })] }, 'displaced'],
        [{ ...base, name: 'classes: a row beside another writer\'s memory', memories: [row, by('ns-pier/person')],
            records: [keeper('k', 'row', `${one} and its crew`), keeper('l', 'by', `${other} and no crew`)] }, 'beside'],
        [{ ...base, name: 'classes: a row one value of which moved', memories: [row, by('ns-pier/person')],
            records: [berth('o', 'row', `${one} and its crew`), berth('c', 'by', `${other} and no crew`, { kind: 'changes' })] }, 'moved'],
    ];
    for (const [n, [c, how]] of cases.entries()) {
        const { project, docs } = await worldOf(c, 9 * CASES.length + 10 + n);
        const { rows, classes } = await searchPassagesAnswering(s.db, { ...readOf(c, project), filters: { writers: ['mine'] }, question: 'Who keeps quay one, and its crew?', vector: NEAR,
            embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day });
        const shown = numberedRows(rows.map(promptRowOf));
        assert.deepEqual([rows.map((r) => [r.documentId, r.text.includes(one), r.text.includes(other)]), rows.map((r) => [r.displaced !== null, r.beside.length > 0, r.moved.length > 0].indexOf(true)), shown.includes(other)],
            [[[docs.get('row')!.id, true, false]], [['displaced', 'beside', 'moved'].indexOf(how)], true], `${how}: the control, its row names the one, and the other is shown beside it`);
        assert.deepEqual([...classes], [[other.slice(-17, -1), one.slice(-17, -1)]], how);
    }
});

// @lesson -- red with a unit's front filling the places of every statement its members find (storeReads.ts, frontOfUnit's `outside`):
// the classes then probed for each statement of the type that names the unit's identity, another unit's as its own.
test('@lesson a unit\'s front fills the places of its own statements alone: one of its type that names its identity under other words, of a value or beside a list, is turned away by its words outside its lists', async () => {
    const memories: Memory[] = [1, 2].map((t) => ({ id: `m${t}`, writer: 'ns-harbour/person', said: true, stated: `2040-03-0${t}`, statedAttested: true, ticket: t }));
    const records: Rec[] = [1, 2].flatMap((t) => [1, 2, 3, 4].flatMap((n): Rec[] => [
        { id: `fact-${n}-${t}`, memory: `m${t}`, type: 'organization_fact', key: { organization: 'Quay 1', attribute: `berth ${n}` }, values: { value: `open ${t}` } },
        { id: `sailing-${n}-${t}`, memory: `m${t}`, type: 'sailing', key: { legs: [`{Quay 1} → {Quay ${n + 1}}`], day: `2040-07-0${n}` }, values: {} }]));
    const c: HoldsCase = { name: 'siblings: four units of each type naming one quay, each stated twice', reader: 'r', day: '2040-04-01', memories, records, expect: {} };
    const { project } = await worldOf(c, 5 * CASES.length + 9);
    for (const [type, tags] of [['organization_fact', 1], ['sailing', 2]] as const) {
        const [row] = await s.sql<Array<{ type_id: string; unit_key: string[] }>>`SELECT type_id, unit_key FROM core.record_types WHERE project_id = ${project} AND type_name = ${type}`;
        const read = { ...readOf(c, project), day: c.day, typeName: type, typeId: row!.type_id, keyFields: row!.unit_key, rows: 2, walkMost: WALK_US_MOST };
        const probes = await classProbes(read);
        // The page's three units, each of two statements; the type's eight statements each name the quay.
        assert.ok(probes.includes((read.rows + 1) * 2 * tags), `${type}: the places filled once a statement of the page's units: ${JSON.stringify(probes)}`);
        assert.ok(!probes.includes((read.rows + 1) * 8 * tags), `${type}: never once a statement of the type the members find: ${JSON.stringify(probes)}`);
        assert.equal((await readUnitPage(s.db, read)).units.length, read.rows, `${type}: the page`);
    }
});

// @lesson -- red with a read of the model's telling what holds now from a statement its reader may not read (storeReads.ts, frontOfUnit's records under
// the reader's rule in displacementsOf and marksOf; `moved_in`'s documents), or with its passage read as one its reader reads in clear where they read
// it masked alone (passageSearch.ts, searchPassagesAnswering's `clear`): a private word's value, its writer or its document told to another.
test('@lesson the reader first: a later statement its reader may not read moves nothing the model is told for them, by any read of the model\'s -- a search\'s rows, an answer\'s rows and their source, record_search, an identity\'s records, its graph --; its writer\'s own reads tell it, its passage among the answer\'s source, in clear where its reader reads it so', async () => {
    const desk = (id: string, memory: string, phone: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'contact_point', key: { entity: 'Quay', purpose: 'desk' }, values: { phone, office: 'room 4' }, ...more });
    const c: HoldsCase = { name: 'the reader first: a private word', reader: 'r', day: '2040-04-01', expect: {},
        memories: [said('open', 'ns-harbour/person', '2040-03-01', 1, 'The Quay desk answers.'),
            said('private', 'ns-harbour/person', '2040-03-05', 2, 'Between us, another number.', { readers: ['ns-harbour/person'] })],
        records: [desk('a', 'open', '555-1'), desk('b', 'private', '555-2', { kind: 'changes' })] };
    const { project, docs } = await worldOf(c, 9 * CASES.length + 4);
    const later = docs.get('private')!.id;
    const tag = tagOf('ORGANIZATION', 'Quay');
    const now = () => Date.parse(`${c.day}T12:00:00Z`);
    const toldTo = async (reader: MemoryReader) => {
        const read = { ...readOf(c, project), reader };
        // The versions each list tells of, those of the statements its marks rest on: what a kept answer falls with.
        const versions: string[][] = [];
        const options = { now, forModel: true as const, onVersions: (told: ReadonlyArray<readonly [string, number]>) => { versions.push(told.map(([documentId]) => documentId)); } };
        const search = { ...read, question: 'Which Quay desk answers?', vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day };
        const { rows, source } = await searchPassagesAnswering(s.db, search);
        const replies = [(await searchPassages(s.db, { ...search, forModel: true })).filter((row) => row.documentId !== later).map(modelRowOf), rows.filter((row) => row.documentId !== later).map(promptRowOf),
            await recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, options), await entity(s.db, read, { tag, list: 'records' }, options), await graph(s.db, read, { start: tag }, options)];
        // A client's replies of the same tools, which say nothing of it to its writer either.
        const clients = [await recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { now }), await entity(s.db, read, { tag, list: 'records' }, { now }), await graph(s.db, read, { start: tag }, { now })];
        assert.ok(!JSON.stringify(clients).includes('no_longer_holds'), 'a client told none of it');
        return { told: replies.map((reply) => JSON.stringify(reply).includes('555-2')), named: JSON.stringify([replies, source]).includes(later), versions: versions.map((one) => one.includes(later)),
            clear: source.passages.filter((p) => p.documentId === later).map((p) => p.clear) };
    };
    assert.deepEqual(await toldTo({ kind: 'subject', subject: READER }), { told: [false, false, false, false, false], named: false, versions: [false, false, false], clear: [] }, 'another member: nothing of it, by any read');
    assert.deepEqual(await toldTo({ kind: 'subject', subject: 'ns-harbour' }), { told: [true, true, true, true, true], named: true, versions: [true, true, true], clear: [true] }, 'its writer: told by each');
    // Published since, to a key whose cone reads the Space masked alone: told it, its passage no source a release ties a name by.
    await s.sql`UPDATE core.documents SET space_publication = ${s.sql.json(spacePublicationOf({ projectId: project, clusterId: SPACE, ownerId: 'ns-harbour', memoryId: later, sourceDigest: 'c'.repeat(64) }) as never)} WHERE document_id = ${later}`;
    const record = md5(`${c.name}/b`);
    await s.sql`UPDATE core.memories SET space_publication = ${s.sql.json(spacePublicationOf({ projectId: project, clusterId: SPACE, ownerId: 'ns-harbour', memoryId: record, sourceDigest: 'c'.repeat(64) }) as never)} WHERE project_id = ${project} AND memory_id = ${record}`;
    const key = delegatedNamespace({ kind: 'app', id: writerOf('ns-pier/agent').ownerId }, { spaceIds: [SPACE], readSpaceIds: [SPACE], readClear: 'forbidden' });
    assert.deepEqual(await toldTo(key), { told: [true, true, true, true, true], named: true, versions: [true, true, true], clear: [false] }, 'a key that reads masked alone');
});

// @lesson -- red with the units of the rows' own records read alone (storeReads.ts, displacementsOf, the second round of `fronts`): words that close one fact
// and state another, moved since, given to a model as they stand, its later statement no row of the search; or with that statement told to one who
// may not read it.
test('@lesson the words that displace a row are read whole: a fact they state beside the one they close, moved since, is told so though no row found is of it -- of another key, of another type, at the end of a chain, of a memory that replaces another --, its passage among an answer\'s source; nothing of a later statement its reader may not read', async () => {
    const berth = (id: string, memory: string, quay: string, status: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'survey_item', key: { berth: quay }, values: { status }, ...more });
    const note = { type: 'survey_note' };
    const HARBOUR = 'ns-harbour/person';
    const first = said('m1', HARBOUR, '2040-03-01', 1, 'Beacon: quay one is open.');
    const last = (more: Partial<Memory> = {}) => said('m9', HARBOUR, '2040-03-09', 9, 'Two is shut.', more);
    const [one, both, shut] = [berth('one', 'm1', 'quay one', 'open'), berth('both', 'm2', 'quay one', 'mended', { kind: 'changes' }), berth('shut', 'm9', 'quay two', 'shut', { kind: 'changes' })];
    const told = (type: string) => [{ of: 'displaced', fact: { type, key: { berth: 'quay two' } }, told: ['status', 'open', 'now', ['shut', 'm9', '2040-03-09']] }];
    const cases: ReadonlyArray<readonly [name: string, memories: readonly Memory[], records: readonly Rec[], displacedBy: string, told: readonly unknown[]]> = [
        ['a fact of another key', [first, said('m2', HARBOUR, '2040-03-05', 2, 'One is mended, two is open.'), last()], [one, both, berth('two', 'm2', 'quay two', 'open'), shut], 'm2', told('survey_item')],
        ['a fact of another type', [first, said('m2', HARBOUR, '2040-03-05', 2, 'One is mended, the note of two open.'), last()], [one, both, berth('two', 'm2', 'quay two', 'open', note), { ...shut, ...note }], 'm2', told('survey_note')],
        ['at the end of a chain', [first, said('m2', HARBOUR, '2040-03-05', 2, 'One is mended, two was wet.'), said('m3', HARBOUR, '2040-03-06', 3, 'One is dredged, two is open.'), last()],
            [one, both, berth('wet', 'm2', 'quay two', 'wet'), berth('dredged', 'm3', 'quay one', 'dredged', { kind: 'changes' }), berth('two', 'm3', 'quay two', 'open', { kind: 'changes' }), shut], 'm3', told('survey_item')],
        ['of a memory that replaces another', [first, said('m2', HARBOUR, '2040-03-05', 2, 'Two is open.', { replaces: { memory: 'm1', because: 'changed' } }), last()], [berth('two', 'm2', 'quay two', 'open'), shut], 'm2', told('survey_item')],
        ['a later statement its reader may not read', [first, said('m2', HARBOUR, '2040-03-05', 2, 'One is mended, two is open.'), last({ readers: [HARBOUR] })], [one, both, berth('two', 'm2', 'quay two', 'open'), shut], 'm2', []],
    ];
    for (const [n, [name, memories, records, by, expected]] of cases.entries()) {
        const c: HoldsCase = { name: `the words that displace a row: ${name}`, reader: 'r', day: '2040-04-01', memories, records, expect: {} };
        const { project, docs } = await worldOf(c, 9 * CASES.length + 20 + n);
        const search = { ...readOf(c, project), question: 'beacon', vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day };
        const [[row, ...others], answering, client] = await Promise.all([searchPassages(s.db, { ...search, forModel: true }), searchPassagesAnswering(s.db, search), searchPassages(s.db, search)]);
        assert.deepEqual([row?.documentId, others.length, row?.displaced?.by], [docs.get('m1')!.id, 0, docs.get(by)!.id], `${name}: the one row found, and what displaces it`);
        const toldBeside = (found: FoundPassage) => ((modelRowOf(found).no_longer_holds ?? []) as Array<ToldOf>).map(({ of, fact, ...entry }) => ({ of, fact, told: toldBy([entry], docs)[0] }));
        assert.deepEqual([toldBeside(row!), toldBeside(answering.rows[0]!)], [expected, expected], name);
        assert.deepEqual([answering.source.passages.some((p) => p.documentId === docs.get('m9')!.id), JSON.stringify([row, answering]).includes(docs.get('m9')!.id)], [expected.length > 0, expected.length > 0], `${name}: its passage`);
        assert.deepEqual([rowOf(row!, null), rowOf(answering.rows[0]!, null)], [rowOf(client[0]!, null), rowOf(client[0]!, null)], `${name}: a client's row the same, and nothing of it there`);
    }
});

// @lesson -- red with a unit of the rows read again for the words that displace one of them (storeReads.ts, displacementsOf, the second round of `fronts`): every
// statement of a unit read twice by each search of a model's that finds a displaced row of it.
test('@lesson a search for a model reads the unit of a displaced row once, though the words that displace it state a fact of that unit too', async () => {
    const H = 'ns-harbour/person';
    const c: HoldsCase = { name: 'a displaced row of one unit', reader: 'r', day: '2040-04-01', expect: {}, memories: [said('m1', H, '2040-03-01', 1, 'Beacon: quay one is open.'), said('m2', H, '2040-03-05', 2, 'Quay one is shut.')],
        records: [['m1', 'open'], ['m2', 'shut']].map(([memory, status]): Rec => ({ id: `${memory}s`, memory: memory!, type: 'survey_item', key: { berth: 'quay one' }, values: { status: status! }, kind: 'changes' })) };
    const { project, docs } = await worldOf(c, 9 * CASES.length + 90);
    const search = { ...readOf(c, project), question: 'beacon', vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day, forModel: true as const };
    assert.deepEqual((await searchPassages(s.db, search)).map((row) => [row.documentId, row.displaced?.by]), [[docs.get('m1')!.id, docs.get('m2')!.id]], 'the control: the one row found, displaced');
    // A unit's front reads its type's contract once.
    const contracts = await loopsOf('record_types', (db) => searchPassages(db, search));
    assert.equal(contracts.reduce((n, loops) => n + loops, 0), 1, `units formed: ${JSON.stringify(contracts)}`);
});

// @lesson -- red with what closed a value followed only through statements the read asks of (storeReads.ts, toldIn's `walk`): of a unit one statement of which
// is a row, the word that ended its field, two changes after the one that closed its value, followed by nothing, and an answer that says it ended outlives it.
test('@lesson what closed a value is followed to the last word that left its field so, through statements no row nor record read is of: a row found alone of its unit, and a list narrowed to its writer', async () => {
    const [TALLOW, HARBOUR] = ['ns-tallow/agent', 'ns-harbour/person'];
    const berth = (id: string, memory: string, values: Readonly<Record<string, string>>, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'survey_item', key: { berth: 'quay one' }, values, kind: 'changes', ...more });
    const memories = [said('m1', TALLOW, '2040-03-01', 1, 'Beacon: quay one is open, with a crack.'), said('m2', HARBOUR, '2040-03-05', 2, 'Closed.'), said('m3', HARBOUR, '2040-03-06', 3, 'Mended.'), said('m4', HARBOUR, '2040-03-07', 4, 'Dredged.'),
        said('m5', HARBOUR, '2040-03-08', 5, 'Nobody says its status any more.')];
    const c: HoldsCase = { name: 'what closed a value, through statements nobody asked of', reader: 'r', day: '2040-04-01', memories, records: [berth('s1', 'm1', { status: 'open', finding: 'a crack' }), berth('s2', 'm2', { status: 'closed' }),
        berth('s3', 'm3', { status: 'mended' }), berth('s4', 'm4', { status: 'dredged' }), berth('off', 'm5', {}, { kind: 'ends', ended: ['status'] })], expect: {} };
    const { project, docs } = await worldOf(c, 9 * CASES.length + 31);
    const read = { ...readOf(c, project), day: c.day };
    const search = { ...read, question: 'beacon', vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP };
    const [found, listed] = await Promise.all([searchPassages(s.db, { ...search, forModel: true }),
        recordSearch(s.db, { ...read, filters: { writers: [writerOf(TALLOW).ownerId] } }, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { day: c.day, forModel: true })]);
    const [first, last] = ['m2', 'm5'].map((m) => docs.get(m)!.id);
    assert.deepEqual(found.map((row) => [row.documentId, row.displaced, row.moved.map((m) => [m.value, m.ended, m.rests.map((from) => from.by)])]), [[docs.get('m1')!.id, null, [['open', '2040-03-05', [first, last]]]]]);
    const [record, ...others] = (listed as RecordSearchReply).records as unknown as Array<{ readonly document: string; readonly no_longer_holds: ReadonlyArray<{ readonly value: string; readonly proved_by: ReadonlyArray<{ readonly document: string }> }> }>;
    assert.deepEqual([others.length, record!.document, record!.no_longer_holds.map((m) => [m.value, m.proved_by.map((from) => from.document)])], [0, docs.get('m1')!.id, [['open', [first, last]]]]);
});

/** The three lists of records a tool gives, of an organization `tag` holds, each as `options` ask it: by meaning, an identity's, its graph. */
const listsOf = (read: StoreRead & { generation: number }, tag: string, options: ToolOptions) => [
    ['record_search', () => recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, options)],
    ['entity', () => entity(s.db, read, { tag, list: 'records' }, options)],
    ['graph', () => graph(s.db, read, { start: tag }, options)]] as const;
/** The records a list's reply shows, whichever list. */
const recordsIn = (reply: unknown): Array<Record<string, unknown>> => {
    const { records: listed, hops } = reply as { readonly records?: Array<Record<string, unknown>>; readonly hops?: ReadonlyArray<{ readonly shown: ReadonlyArray<Record<string, unknown>> }> };
    return listed ?? hops!.flatMap((hop) => hop.shown.map(({ record, ...edge }) => ({ id: record, ...edge })));
};
/** A berth of an organization, which every list finds by it: its statements in notes, whose writers close none of each other's, or in items, which any may. */
const PIER = tagOf('ORGANIZATION', 'Saltmarsh');
const pierBerth = (id: string, memory: string, values: Readonly<Record<string, string>>, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'survey_note', key: { berth: PIER }, values, ...more });
const [PIER_A, PIER_B, PIER_C] = ['ns-tallow/agent', 'ns-quill/agent', 'ns-harbour/person'];
/** What closes a statement of one writer's, or stands beside it: a case each, its first memory the statement, and the memories a mark of it names. */
const PIER_CASES: ReadonlyArray<readonly [name: string, memories: readonly Memory[], records: readonly Rec[], named: readonly string[]]> = [
    ['a rival value', [said('m1', PIER_A, '2040-03-01', 1, 'Open.'), said('m2', PIER_B, '2040-03-05', 2, 'Closed.')], [pierBerth('s1', 'm1', { status: 'open' }), pierBerth('s2', 'm2', { status: 'closed' })], ['m2']],
    ['a challenge', [said('m1', PIER_A, '2040-03-01', 1, 'Open.'), said('m2', PIER_B, '2040-03-05', 2, 'Closed.')], [pierBerth('s1', 'm1', { status: 'open' }), pierBerth('s2', 'm2', { status: 'closed' }, { kind: 'changes' })], ['m2']],
    ['an end known by its receipt alone', [said('m1', PIER_A, '2040-03-01', 1, 'Open.'), said('m2', PIER_B, '2040-03-05', 2, 'No more.', { said: false, statedAttested: false })],
        [pierBerth('s1', 'm1', { status: 'open' }), pierBerth('s2', 'm2', {}, { kind: 'ends', ended: ['status'] })], ['m2']],
    ['what closed it, itself closed since', [said('m1', PIER_A, '2040-03-01', 1, 'Open.'), said('m2', PIER_B, '2040-03-05', 2, 'Closed.'), said('m3', PIER_C, '2040-03-08', 3, 'Mended.')],
        [['s1', 'm1', 'open'], ['s2', 'm2', 'closed'], ['s3', 'm3', 'mended']].map(([id, memory, status]) => pierBerth(id!, memory!, { status: status! }, { type: 'survey_item', kind: 'changes' })), ['m2', 'm3']],
    ['a memory that replaced it, which states none of it', [said('m1', PIER_A, '2040-03-01', 1, 'Open.'), said('m2', PIER_A, '2040-03-05', 2, 'Nothing now.', { replaces: { memory: 'm1', because: 'changed' } })],
        [pierBerth('s1', 'm1', { status: 'open' })], ['m2']],
];

// @lesson -- red with a model's list judged by the statements its filter leaves (storeReads.ts, standingsBeside): the status another writer changed read as in
// front, and nothing said of it, by an identity's list and a graph's, while record_search says it; or with a client's judged so no more.
test('@lesson a list narrowed to a writer or to a source shows a model fewer records, each judged by all its reader may read, as with no filter; a client\'s lists judge by what the filter leaves, as they did', async () => {
    const c: HoldsCase = { name: 'a list narrowed', reader: 'r', day: '2040-04-01', expect: {},
        memories: [said('m1', PIER_A, '2040-03-01', 1, 'Open.', { said: false }), said('m2', PIER_B, '2040-03-05', 2, 'Closed.')],
        records: [pierBerth('s1', 'm1', { status: 'open', finding: 'a crack' }, { type: 'survey_item' }), pierBerth('s2', 'm2', { status: 'closed' }, { type: 'survey_item', kind: 'changes' }),
            pierBerth('n1', 'm1', { status: 'open' }), pierBerth('n2', 'm2', { status: 'closed' }, { kind: 'changes' })] };
    const { project, recordOf, docs } = await worldOf(c, 9 * CASES.length + 30);
    const read = readOf(c, project);
    const markOf = (record: Record<string, unknown>) => [recordOf.get((record.id as readonly string[])[1]!)!, record.standing, toldBy(record.no_longer_holds, docs), record.challenged === undefined ? null : 'challenged'] as const;
    const marksBy = async (filters: StoreRead['filters'], options: ToolOptions) => Promise.all(listsOf({ ...read, ...(filters === undefined ? {} : { filters }) }, PIER, { now: () => Date.parse(`${c.day}T12:00:00Z`), ...options })
        .map(async ([, list]) => recordsIn(await list()).map(markOf).sort((a, b) => (a[0] < b[0] ? -1 : 1))));
    const ofFirst = [['n1', 'challenged', [], 'challenged'], ['s1', 'front', [['status', 'open', 'now', ['closed', 'm2', '2040-03-05']]], null]];
    const whole = await marksBy(undefined, { forModel: true });
    for (const marks of whole) assert.deepEqual(marks.filter(([id]) => id.endsWith('1')), ofFirst, 'the control: every record judged by all');
    for (const filters of [{ writers: [writerOf(PIER_A).ownerId] }, { source: 'document' as const }]) {
        assert.deepEqual(await marksBy(filters, { forModel: true }), [ofFirst, ofFirst, ofFirst], `to a model: ${JSON.stringify(filters)}`);
        const [nearest, ...lists] = await marksBy(filters, {});
        assert.deepEqual(nearest!.map(([id, standing]) => [id, standing]), [['n1', 'challenged'], ['s1', 'front']], 'to a client by meaning: by all, as it was');
        for (const list of lists) assert.deepEqual(list, [['n1', 'front', [], null], ['s1', 'front', [], null]], 'to a client: by what the filter leaves');
    }
});

// @lesson -- red with a list telling no one the documents its marks name beside a value moved (storeReads.ts, markOf's `named`; search/tools.ts): an answer that
// gives a rival's value, a challenge's, an end's day or the day a record was closed outlives the statement that said it.
test('@lesson each list of a model\'s tells the version read of every document its marks name -- a rival value\'s, a challenge\'s, an end\'s, what closed a record though closed itself since, a memory that replaced it --, what a kept answer falls with; and its reply says no more for it', async () => {
    for (const [n, [name, memories, records, named]] of PIER_CASES.entries()) {
        const c: HoldsCase = { name: `what a mark names: ${name}`, reader: 'r', day: '2040-04-01', expect: {}, memories: memories.map((m) => (m.id === 'm2' ? { ...m, version: 3 } : m)), records };
        const { project, docs } = await worldOf(c, 9 * CASES.length + 40 + n);
        const read = { ...readOf(c, project), filters: { writers: [writerOf(PIER_A).ownerId] } };
        const told = async (options: ToolOptions) => Promise.all(listsOf(read, PIER, { now: () => Date.parse(`${c.day}T12:00:00Z`), ...options }).map(async ([, list]) => {
            const reply = await list();
            assert.deepEqual(recordsIn(reply).map((record) => (record.id as readonly string[])[1]), [md5(`${c.name}/s1`)], `${name}: the one record shown`);
            return reply;
        }));
        const versions: Array<readonly [string, number]> = [];
        const writes = new Map<string, Set<string | null>>();
        const replies = await told({ forModel: true, onVersions: (more) => { versions.push(...more); }, onShown: (fragments) => {
            for (const [documentId, , write] of placesIn(fragments)) writes.set(documentId, (writes.get(documentId) ?? new Set()).add(write));
        } });
        // A statement's words are in its record's write; a memory's that states nothing, in its page's, which these worlds name none of.
        const writeOf = (m: string) => { const of = records.find((r) => r.memory === m); return of === undefined ? null : md5(`${c.name}/${of.id}`).slice(-16); };
        assert.deepEqual([...writes].map(([documentId, of]) => [documentId, [...of]]).sort(), ['m1', ...named].map((m) => [docs.get(m)!.id, [writeOf(m)]]).sort(), `${name}: each told in its own write`);
        assert.deepEqual(replies, await told({ forModel: true }), `${name}: its reply the same, told or not`);
        const counted = new Map<string, number>();
        for (const [documentId, version] of versions) counted.set(`${documentId}:${version}`, (counted.get(`${documentId}:${version}`) ?? 0) + 1);
        assert.deepEqual([...counted.keys()].sort(), named.map((m) => `${docs.get(m)!.id}:${docs.get(m)!.version}`).sort(), name);
        assert.ok([...counted.values()].every((times) => times >= 3), `${name}: by each of the three lists`);
    }
});

// @lesson -- red with a version told of a document its reader reads none of (storeReads.ts, markOf; frontOfUnit's `ending`): a source of no version among a turn's,
// which its row refuses.
test('@lesson a mark that names a record whose document its reader may not read tells no version of it, and neither does the end such a record says', async () => {
    const [, memories, stated] = PIER_CASES[0]!;
    const c: HoldsCase = { name: 'a document its reader may not read', reader: 'r', day: '2040-04-01', expect: {}, memories, records: stated };
    const { project, docs } = await worldOf(c, 9 * CASES.length + 48);
    await s.sql`UPDATE core.documents SET space_publication = NULL WHERE project_id = ${project} AND document_id = ${docs.get('m2')!.id}`;
    const versions: unknown[] = [];
    for (const [, list] of listsOf(readOf(c, project), PIER, { now: () => Date.parse(`${c.day}T12:00:00Z`), forModel: true, onVersions: (more) => { versions.push(...more); } })) {
        const first = recordsIn(await list()).find((record) => (record.id as readonly string[])[1] === md5(`${c.name}/s1`));
        assert.deepEqual((first?.undecided as ReadonlyArray<{ readonly value: string }>).map((b) => b.value), ['closed'], 'the control: what stands beside it, shown');
    }
    assert.deepEqual([...new Set(versions.map((v) => JSON.stringify(v)))], [JSON.stringify([docs.get('m1')!.id, docs.get('m1')!.version])]);
    const ended: HoldsCase = { ...c, name: 'an end whose document its reader may not read', memories: ['m1', 'm2'].map((id, i) => said(id, PIER_C, `2040-03-0${i + 1}`, i + 1, 'Of the berth.')),
        records: [pierBerth('s1', 'm1', { status: 'open' }, { type: 'survey_item' }), pierBerth('off', 'm2', {}, { type: 'survey_item', kind: 'ends', ended: ['status'], period: ['2040-03-05', null] })] };
    const of = await worldOf(ended, 9 * CASES.length + 49);
    await s.sql`UPDATE core.documents SET space_publication = NULL WHERE project_id = ${of.project} AND document_id = ${of.docs.get('m2')!.id}`;
    versions.length = 0;
    const reply = await records(s.db, readOf(ended, of.project), { type: 'survey_item' }, { now: () => Date.parse(`${c.day}T12:00:00Z`), forModel: true, onVersions: (more) => { versions.push(...more); } }) as RecordsReply;
    assert.deepEqual([(reply.rows[0] as UnitRow).ended?.map((e) => [e.fields, e.day]), versions], [[[['status'], '2040-03-05']], []]);
});

// @lesson -- red with the end a unit's row tells followed by nothing (storeReads.ts, frontOfUnit's `ending`; search/tools.ts, records): the row says the day a field
// or an occurrence ended, or the day the front next changes, an end's to come, and names no statement that says it, and an answer that gives the day outlives it.
test('@lesson the records tool tells the version read of each document that says an end its rows tell -- of a field, of the whole, a period\'s own, a memory\'s that replaced one, of an occurrence, one to come whose day is the next change --, and none of an end that nothing tells, of another field, taken back, further off or of another\'s that ended nothing; its reply names none', async () => {
    const [H, item] = [PIER_C, { type: 'survey_item' }];
    const open = [said('m1', H, '2040-03-01', 1, 'Open.'), pierBerth('s1', 'm1', { status: 'open', finding: 'a crack' }, item)] as const;
    const off = (stated: string, ended: readonly string[], more: Partial<Memory> = {}, of: Partial<Rec> = {}) => [said('m2', H, stated, 2, 'No more.', more), pierBerth('off', 'm2', {}, { ...item, kind: 'ends', ended, ...of })] as const;
    const meet = (id: string, memory: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'event', key: { name: 'survey', date: '2040-07-01', location: 'west room', participants: 'crew' }, values: { outcome: 'none yet' }, ...more });
    const cases: ReadonlyArray<readonly [name: string, facts: ReadonlyArray<readonly [Memory, ...Rec[]]>, ending: readonly string[]]> = [
        ['of a field', [open, off('2040-03-05', ['status'])], ['m2']],
        ['of the whole', [open, off('2040-03-05', [])], ['m2']],
        ['known by its receipt alone', [open, off('2040-03-05', ['status'], { said: false, statedAttested: false })], ['m2']],
        ['a period\'s own', [[open[0], { ...open[1], period: ['2040-02-01', '2040-03-02'] }]], ['m1']],
        ['a memory that replaced it', [open, [said('m2', H, '2040-03-05', 2, 'Nothing now.', { replaces: { memory: 'm1', because: 'changed' } })]], ['m2']],
        ['of an occurrence', [[said('m1', H, '2040-03-01', 1, 'We meet.'), meet('meet', 'm1')], [said('m2', H, '2040-03-05', 2, 'Called off.'), meet('off', 'm2', { values: {}, kind: 'ends' })]], ['m2']],
        ['of an occurrence, its one report a mistake, by a memory that says nothing of it', [[said('m1', H, '2040-03-01', 1, 'We meet.'), meet('meet', 'm1')], [said('m2', H, '2040-03-05', 2, 'We do not.', { replaces: { memory: 'm1', because: 'wrong' } })]], ['m2']],
        ['of an occurrence, a first word that it is off, and a proposal of it, taken back', [[said('m1', H, '2040-03-01', 1, 'We meet.'), meet('meet', 'm1')], [said('m2', H, '2040-03-05', 2, 'Called off.'), meet('off', 'm2', { values: {}, kind: 'ends' })],
            [said('m3', H, '2040-03-06', 3, 'No, that was a mistake.', { replaces: { memory: 'm2', because: 'wrong' } })], [said('m4', H, '2040-03-07', 4, 'We may meet twice.'), meet('twice', 'm4', { kind: 'proposes' })],
            [said('m5', H, '2040-03-08', 5, 'Or not.', { replaces: { memory: 'm4', because: 'changed' } })], [said('m6', H, '2040-03-09', 6, 'Called off.'), meet('again', 'm6', { values: {}, kind: 'ends' })]], ['m6']],
        ['of no occurrence, one report of two a mistake', [[said('m1', H, '2040-03-01', 1, 'We meet.'), meet('meet', 'm1')], [said('m2', H, '2040-03-05', 2, 'We do not.', { replaces: { memory: 'm1', because: 'wrong' } })],
            [said('m3', PIER_A, '2040-03-06', 3, 'We meet.'), meet('again', 'm3')]], []],
        ['to come', [open, off('2040-03-05', ['status'], {}, { period: ['2040-05-01', null] })], ['m2']],
        ['of the whole, to come', [open, off('2040-03-05', [], {}, { period: ['2040-05-01', null] })], ['m2']],
        ['to come, by the period of a statement its row does not name', [[open[0], { ...open[1], values: { status: 'open' }, period: ['2040-02-01', '2040-05-01'] }],
            ...['m2', 'm3', 'm4'].map((id, i) => [said(id, H, `2040-03-0${i + 2}`, i + 2, 'Open.'), pierBerth(`${id}s`, id, { status: 'open' }, item)] as const)], ['m1']],
        ['to come, another\'s further off', [open, off('2040-03-05', ['status'], {}, { period: ['2040-05-01', null] }), [said('m3', H, '2040-03-06', 3, 'And mended by June.'), pierBerth('later', 'm3', {}, { ...item, kind: 'ends', ended: ['finding'], period: ['2040-06-01', null] })]], ['m2']],
        ['of the whole, said again since, another\'s to come', [open, off('2040-03-05', []), [said('m3', H, '2040-03-06', 3, 'Open again.'), pierBerth('again', 'm3', { status: 'open', finding: 'a crack' }, { ...item, kind: 'changes' })],
            [said('m4', H, '2040-03-07', 4, 'To May.'), pierBerth('later', 'm4', {}, { ...item, kind: 'ends', ended: ['status'], period: ['2040-05-01', null] })]], ['m4']],
        ['of one field, another\'s to come', [open, off('2040-03-05', ['status']), [said('m3', H, '2040-03-06', 3, 'Later.'), pierBerth('later', 'm3', {}, { ...item, kind: 'ends', ended: ['finding'], period: ['2040-05-01', null] })]], ['m2', 'm3']],
        ['of one field, another\'s taken back', [open, off('2040-03-05', ['status']), [said('m3', H, '2040-03-06', 3, 'And no crack.'), pierBerth('wrong', 'm3', {}, { ...item, kind: 'ends', ended: ['status'] })],
            [said('m4', H, '2040-03-07', 4, 'No: that was a mistake.', { replaces: { memory: 'm3', because: 'wrong' } })]], ['m2']],
        ['of one field, whose first statement a memory replaced as wrong', [open, [said('m2', H, '2040-03-05', 2, 'Closed, I meant.', { replaces: { memory: 'm1', because: 'wrong' } }), pierBerth('right', 'm2', { status: 'closed' }, item)],
            [said('m3', H, '2040-03-08', 3, 'No more.'), pierBerth('off', 'm3', {}, { ...item, kind: 'ends', ended: ['status'] })]], ['m3']],
        ['of one field, which another word ends again later', [open, off('2040-03-05', ['status']), [said('m3', H, '2040-03-06', 3, 'And from May.'), pierBerth('later', 'm3', {}, { ...item, kind: 'ends', ended: ['status'], period: ['2040-05-01', null] })]], ['m2']],
        ['of one field, another\'s said again since', [open, off('2040-03-05', ['status']), [said('m3', H, '2040-03-06', 3, 'And no crack.'), pierBerth('mended', 'm3', {}, { ...item, kind: 'ends', ended: ['finding'] })],
            [said('m4', H, '2040-03-07', 4, 'Cracked again.'), pierBerth('again', 'm4', { finding: 'a crack' }, { ...item, kind: 'changes' })]], ['m2']],
        ['of one field, its first statement\'s memory replaced by another writer without the mandate', [[open[0], { ...open[1], type: 'survey_note' }], [said('m2', H, '2040-03-05', 2, 'No more.'), pierBerth('off', 'm2', {}, { kind: 'ends', ended: ['status'] })],
            [said('m3', PIER_B, '2040-03-06', 3, 'Otherwise.', { replaces: { memory: 'm1', because: 'changed' } })]], ['m2']],
        ['of nothing, another writer\'s without the mandate', [[open[0], { ...open[1], type: 'survey_note' }], [said('m2', PIER_B, '2040-03-05', 2, 'No more.'), pierBerth('off', 'm2', {}, { kind: 'ends', ended: ['status'] })]], []],
    ];
    for (const [n, [name, facts, ending]] of cases.entries()) {
        const c: HoldsCase = { name: `an end the records tell: ${name}`, reader: 'r', day: '2040-04-01', expect: {}, memories: facts.map(([memory]) => ({ ...memory, version: memory.id === 'm2' ? 2 : 1 })), records: facts.flatMap(([, ...records]) => records) };
        const { project, docs } = await worldOf(c, 9 * CASES.length + 50 + n);
        const versions: string[] = [];
        const ask = (options: ToolOptions) => records(s.db, readOf(c, project), { type: c.records[0]!.type }, { now: () => Date.parse(`${c.day}T12:00:00Z`), forModel: true, ...options });
        const reply = await ask({ onVersions: (told) => { versions.push(...told.map(([documentId, version]) => `${documentId}:${version}`)); } });
        assert.deepEqual(reply, await ask({}), `${name}: its reply the same, told or not`);
        assert.deepEqual([...new Set(versions)].sort(), ending.map((m) => `${docs.get(m)!.id}:${docs.get(m)!.version}`).sort(), name);
    }
});

/** A memory of a berth and its record, a state's, of a period where given: the third writer's, or as `more` and `of` say. */
const fact = (id: string, stated: string, ticket: number, values: Readonly<Record<string, string>>, period?: Rec['period'], more: Partial<Memory> = {}, of: Partial<Rec> = {}) =>
    [said(id, PIER_C, stated, ticket, `Of the berth, by ${id}.`, more), pierBerth(`${id}s`, id, values, { type: 'survey_item', ...(period === undefined ? {} : { period }), ...of })] as const;
/** A record of one survey, an occurrence, that a memory reports, or says ended. */
const survey = (memory: string, kind?: Kind): Rec => ({ id: `${memory}s`, memory, type: 'event', key: { name: 'survey', date: '2040-09-01', location: 'west room', participants: PIER }, values: {}, ...(kind === undefined ? {} : { kind }) });
/** A stream of numbers from a seed (mulberry32). */
const numbersFrom = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; };
/**
 * A world of one unit drawn from a seed: three to six memories of three writers, each stating the unit's state, a note of it or an occurrence -- stated, changed, corrected,
 * ended or proposed, of a period or of none, off a document that covers one or off a word said --, or replacing another and stating it, or nothing.
 */
function drawnCase(seed: number): HoldsCase {
    const next = numbersFrom(seed);
    const pick = <T,>(of: readonly T[]): T => of[Math.floor(next() * of.length)]!;
    const day = (from = '2040-01-01', most = 90) => nextDay(from, Math.floor(next() * most));
    const type = pick(['survey_item', 'survey_item', 'survey_note', 'survey_note', 'event']);
    const WORDS = { status: ['open', 'shut', 'mended', 'sold'], finding: ['a crack', 'a leak', 'no fault'] } as const;
    const facts = Array.from({ length: 3 + Math.floor(next() * 4) }, (_, k) => k).reduce<{ readonly memories: readonly Memory[]; readonly records: readonly Rec[] }>(({ memories, records }, k) => {
        const [writer, issued] = [pick([PIER_C, PIER_C, PIER_A, PIER_B]), next() < 0.3];
        const first = day();
        const earlier = memories.filter((m) => m.said);
        const replaces = !issued && earlier.length > 0 && next() < 0.35 ? { memory: pick(earlier).id, because: pick(['changed', 'wrong'] as const) } : undefined;
        const memory: Memory = { id: `m${k}`, writer, said: !issued, stated: day(), statedAttested: !issued || next() < 0.5, ticket: k + 1, text: `The word ${k} of the berth.`,
            ...(!issued && writer === PIER_C && next() < 0.15 ? { mandate: true } : {}), ...(issued && next() < 0.5 ? { covers: [first, day(nextDay(first, 10), 60)] as const } : {}), ...(replaces === undefined ? {} : { replaces }) };
        if (replaces !== undefined && next() < 0.5) return { memories: [...memories, memory], records };
        const kind = pick(['states', 'states', 'changes', 'changes', 'corrects', 'ends', 'proposes'] as const);
        const fields = type === 'event' ? [] : pick([['status'], ['status'], ['finding'], ['status', 'finding']] as const);
        const said = () => Object.fromEntries(fields.map((field) => [field, pick(WORDS[field])]));
        const [from, to] = [day(), next() < 0.5 ? null : day('2040-02-01', 90)];
        const record: Rec = type === 'event' ? { id: `s${k}`, memory: `m${k}`, type, key: { name: 'survey', date: '2040-02-15', location: 'west room', participants: 'crew' }, values: {}, ...(kind === 'corrects' ? {} : { kind }) }
            : { id: `s${k}`, memory: `m${k}`, type, key: { berth: PIER }, values: kind === 'ends' ? {} : said(), kind, ...(kind === 'ends' ? { ended: next() < 0.4 ? [] : [...fields] } : {}), ...(kind === 'corrects' && next() < 0.7 ? { wrong: said() } : {}),
                ...(kind === 'corrects' || next() < 0.6 ? {} : { period: [from, to !== null && to > from ? to : null] as const }) };
        return { memories: [...memories, memory], records: [...records, record] };
    }, { memories: [], records: [] });
    return { name: `drawn from ${seed}`, reader: 'r', day: day('2040-01-31'), expect: {}, ...facts };
}
// @lesson -- red with anything a tool's row shows -- a value, a day, a document, a record, that one stands behind, wrong or challenged -- told of no memory that says it, in a world no case draws
// (storeReads.ts, frontOfUnit's `toldOf`, `begun`, `stood` and `over`, markOf, displacementsOf; rows.ts and tools.ts, the fragments).
test('@lesson of worlds drawn at random, no row of any tool shows what no memory it is told of says', async () => {
    const drawn = Array.from({ length: 120 }, (_, n) => drawnCase(n + 1)).filter((c) => c.records.length > 0);
    for (const [n, c] of drawn.entries()) {
        const { project, recordOf, docs } = await worldOf(c, 9 * CASES.length + 300 + n);
        assert.deepEqual(await outliving(c, project, recordOf, docs), [], `${c.name}: ${JSON.stringify([c.day, c.memories, c.records])}`);
    }
});

// @lesson -- red with what a unit's row says beside the records it names followed by no statement that says it (storeReads.ts, frontOfUnit's `toldOf`, `heldBy`;
// search/tools.ts, records): the day a value holds since or is attested until, the day the front next changes, a value of a window asked and the days it held
// there, the unit's words -- an answer that gives one outlives its statement --; or with more of them told than give it, statements that a row shows nothing of. And red with
// the statement that gives a value looked for by the tag that it writes a name by.
test('@lesson the records tool is told, beside the records a row names, one statement of each thing the row says that none of them does -- since when and until when a value holds, the next change, each value of a window by those that held it and the word that closed it, the unit\'s words, what closed, found wrong or challenges a record its lists name --, and of no other', async () => {
    const H = PIER_C;
    // Five values from February on, each closing the one before: the last in front, three more in the row's places of the newest, and the first of them, which
    // closed what held in January, named nowhere.
    const spring = [2, 3, 4, 5, 6].map((month, i) => fact(`later${month}`, `2040-0${month}-01`, 20 + i, { status: `of month ${month}` }, [`2040-0${month}-01`, null], {}, { kind: 'changes' }));
    const note = { type: 'survey_note' };
    const January = ['2040-01-10', '2040-01-20'] as const;
    const open = (id: string, day: string, ticket: number, until: string | null = null) => fact(id, `2040-01-${day}`, ticket, { status: 'open' }, [`2040-01-${day}`, until]);
    // One writer's value, said again since, and four that say another between the two, which its writer may not close it by: the row names the newest three.
    const fourOf = (period: ((n: number) => Rec['period']) | undefined, more: (n: number) => Partial<Memory>, of: Partial<Rec>): ReadonlyArray<readonly [Memory, ...Rec[]]> => [
        fact('m1', '2040-01-01', 1, { status: 'open' }, undefined, { writer: PIER_A }, note), fact('m2', '2040-05-01', 9, { status: 'open' }, undefined, { writer: PIER_A }, note),
        ...[1, 2, 3, 4].map((n) => fact(`b${n}`, `2040-02-0${n}`, n + 1, { status: 'shut' }, period?.(n), { writer: PIER_B, ...more(n) }, { ...note, ...of }))];
    const cases: ReadonlyArray<readonly [name: string, facts: ReadonlyArray<readonly [Memory, ...Rec[]]>, beside: readonly string[], window?: readonly [string, string] | undefined, type?: string]> = [
        ['nothing but what its records say', [fact('m1', '2040-03-01', 1, { status: 'open' }), fact('m2', '2040-03-05', 2, { finding: 'a crack' })], []],
        ['since when, by the first of five', ['01', '02', '03', '04', '05'].map((day, i) => open(`m${i + 1}`, day, i + 1)), ['m1']],
        ['since when, by the first to give the value, not another value\'s from the same day', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note),
            fact('m0', '2040-02-01', 2, { status: 'shut' }, ['2040-01-01', null], { writer: PIER_A }, note),
            ...['03', '04', '05'].map((day, i) => fact(`m${i + 3}`, `2040-02-${day}`, i + 3, { status: 'open' }, [`2040-02-${day}`, null], {}, note))], ['m1'], undefined, 'survey_note'],
        ['until when, by a document that covers the value in front, not one closed since', [fact('m1', '2039-01-15', 1, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', '2039-07-01'] }),
            fact('m0', '2039-05-15', 2, { status: 'shut' }, undefined, { said: false, covers: ['2039-01-01', '2039-07-01'] }), fact('m2', '2039-07-15', 3, { status: 'open' }, ['2039-07-15', null], {}, { kind: 'changes' }),
            ...['02', '03'].map((month, i) => fact(`m${i + 3}`, `2039-08-0${i + 1}`, i + 4, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', `2039-${month}-01`] }))], ['m1']],
        ['until when, by the document that covers it longest', ['07', '06', '05', '04'].map((month, i) => fact(`m${i + 1}`, `2039-0${i + 1}-15`, i + 1, { status: 'open' }, undefined,
            { said: false, covers: ['2039-01-01', `2039-${month}-01`] })), ['m1']],
        ['the next change, by the first of five plans', [fact('m0', '2040-01-01', 1, { status: 'open' }), ...[2, 3, 4, 5, 6].map((month, i) =>
            fact(`m${i + 1}`, `2040-03-0${i + 1}`, i + 2, { status: `of month ${month}` }, [`2041-0${month}-01`, null], {}, { kind: 'changes' }))], ['m1']],
        ['the next change, by the end of what a document covers', [fact('m1', '2040-01-05', 1, { status: 'open' }, undefined, { said: false, covers: ['2040-01-01', '2041-03-01'] }),
            ...['06', '07', '08'].map((day, i) => fact(`m${i + 2}`, `2040-01-${day}`, i + 2, { status: 'open' }, undefined, { said: false, covers: ['2040-01-01', '2040-05-01'] }))], ['m1']],
        ['the day a value ended, by the word that ended it', [fact('m1', '2040-03-01', 1, { status: 'open' }), fact('m2', '2040-03-05', 2, {}, undefined, {}, { kind: 'ends', ended: ['status'] }),
            fact('m3', '2040-03-08', 3, { finding: 'a crack' })], ['m2']],
        ['since when, by a statement that stands, not by one of the same found wrong, and what found that one wrong', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]), fact('mw', '2040-01-20', 2, { status: 'open' }, ['2040-01-01', null], { writer: PIER_A }),
            [said('rw', PIER_A, '2040-01-21', 3, 'I never saw it.', { replaces: { memory: 'mw', because: 'wrong' } })] as const,
            ...['03', '04', '05'].map((day, i) => fact(`m${i + 3}`, `2040-02-${day}`, i + 4, { status: 'open' }, [`2040-02-${day}`, null]))], ['m1', 'rw']],
        ['the next change, by a plan and not by a proposal of its day', [fact('m0', '2040-01-01', 1, { status: 'open' }), ...[2, 3, 4, 5, 6].map((month, i) =>
            fact(`m${i + 1}`, `2040-03-0${i + 1}`, i + 2, { status: `of month ${month}` }, [`2041-0${month}-01`, null], {}, { kind: 'changes' })),
            fact('mp', '2040-04-01', 9, { status: 'mended' }, ['2041-02-01', null], {}, { kind: 'proposes' })], ['m1']],
        ['the unit\'s words, by the end alone that names it', [fact('m1', '2040-03-01', 1, {}, undefined, {}, { kind: 'ends', ended: [] })], ['m1']],
        ['a window\'s value', [open('m1', '01', 1), ...spring], ['m1'], January],
        ['a window\'s value, by one of the two that held it all through', [open('m1', '01', 1), open('m2', '05', 2), ...spring], ['m1'], January],
        ['a window\'s value, by the two that held it one after the other', [open('m1', '01', 1, '2040-01-15'), open('m2', '15', 2, '2040-01-25'), ...spring], ['m1', 'm2'], January],
        ['a window\'s value, twice', [open('m1', '01', 1, '2040-01-13'), open('m2', '17', 2, '2040-01-25'), ...spring], ['m1', 'm2'], January],
        ['the day it stopped, by the value that took its place', [open('m1', '01', 1), fact('m2', '2040-01-15', 2, { status: 'shut' }, ['2040-01-15', null], {}, { kind: 'changes' }), ...spring], ['m1', 'm2'], January],
        ['the day it stopped, by the word that ended it', [open('m1', '01', 1), fact('m2', '2040-01-15', 2, {}, ['2040-01-15', null], {}, { kind: 'ends', ended: ['status'] }), ...spring], ['m1', 'm2'], January],
        ['the day it stopped, by a memory that replaced it and states nothing', [open('m1', '01', 1), [said('m2', H, '2040-01-15', 2, 'Never mind it.', { replaces: { memory: 'm1', because: 'changed' } })] as const, ...spring], ['m1', 'm2'], January],
        ['a window\'s value known by a receipt alone, from its day', [fact('m1', '2040-01-12', 1, { status: 'open' }, undefined, { said: false, statedAttested: false }), ...spring], ['m1'], January],
        ['nothing of a value known by a receipt after the window', [fact('m0', '2040-01-25', 3, { status: 'shut' }, undefined, { said: false, statedAttested: false }), open('m1', '01', 1), ...spring], ['m1'], January],
        ['a window\'s value, in front still, by the first receipt of it', ['2040-01-12', '2040-02-01', '2040-02-02', '2040-02-03'].map((day, i) => fact(`m${i + 1}`, day, i + 1, { status: 'open' }, undefined, { said: false, statedAttested: false })), ['m1'], January],
        ['nothing of a value found wrong, from the window\'s first day', [...['06', '05', '04', '03'].map((day, i) => fact(`w${i}`, `2040-01-${day}`, i + 2, { status: `mistake ${i}` }, [i === 3 ? '2040-01-10' : `2040-01-${day}`, null], { writer: PIER_B }, note)),
            ...[0, 1, 2, 3].map((i) => [said(`r${i}`, PIER_B, '2040-01-08', i + 8, 'A mistake.', { replaces: { memory: `w${i}`, because: 'wrong' } })] as const),
            fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), ...spring.map(([m, r]) => [m, { ...r, ...note }] as const)], ['m1', 'r0', 'r1', 'r2'], January, 'survey_note'],
        ['a window\'s values, two that stood beside each other', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), fact('m0', '2040-01-02', 2, { status: 'shut' }, ['2040-01-01', null], { writer: PIER_A }, note),
            ...spring.map(([m, r]) => [m, { ...r, ...note }] as const), ...spring.map(([m, r]) => [{ ...m, id: `${m.id}a`, writer: PIER_A, ticket: m.ticket + 10 }, { ...r, id: `${r.id}a`, memory: `${m.id}a`, ...note }] as const)], ['m0', 'm1'], January, 'survey_note'],
        ['nothing of the day a value is taken over on, within the days it held', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', '2040-01-12']), fact('w0', '2040-01-02', 2, { status: 'a mistake' }, ['2040-01-12', null]),
            fact('m2', '2040-01-20', 3, { status: 'open' }, undefined, { replaces: { memory: 'w0', because: 'wrong' } }), ...[1, 2, 3].flatMap((n) => [fact(`w${n}`, `2040-01-2${n}`, n + 3, { status: `mistake ${n}` }, undefined, { writer: PIER_A }),
                [said(`r${n}`, PIER_A, '2040-01-26', n + 7, 'A mistake.', { replaces: { memory: `w${n}`, because: 'wrong' } })] as const]), ...spring], ['m1', 'm2', 'r1', 'r2', 'r3'], January],
        ['nothing of an end that a value said again the same day passes over', [open('m1', '01', 1), fact('m0', '2040-01-14', 2, {}, ['2040-01-15', null], {}, { kind: 'ends', ended: ['status'] }),
            fact('m2', '2040-01-15', 3, { status: 'open' }, ['2040-01-15', null], {}, { kind: 'changes' }), ...spring], ['m1', 'm2'], January],
        ['the day a window\'s value holds from, by the one whose place a memory that found it wrong takes', [fact('m1', '2040-01-12', 1, { status: 'open' }, ['2040-01-12', null]),
            fact('m2', '2040-01-25', 2, { status: 'shut' }, undefined, { replaces: { memory: 'm1', because: 'wrong' } }), ...[1, 2, 3].flatMap((n) => [fact(`w${n}`, `2040-01-2${n}`, n + 3, { status: `mistake ${n}` }, undefined, { writer: PIER_A }),
                [said(`r${n}`, PIER_A, '2040-01-26', n + 7, 'A mistake.', { replaces: { memory: `w${n}`, because: 'wrong' } })] as const]), ...spring], ['m1', 'm2', 'r1', 'r2', 'r3'], January],
        ['the day a window\'s value holds from, by the one that held it, of two that start it that day', [fact('m1', '2040-01-13', 1, { status: 'open' }, ['2040-01-12', null]), fact('m2', '2040-01-14', 2, { status: 'open' }, ['2040-01-12', '2040-01-16']), ...spring],
            ['m1'], January],
        ['no day of a window, a value that ended before it', [open('m0', '01', 1, '2040-01-05'), open('m1', '06', 2), ...spring], ['m1'], January],
        ['since when, by the statement whose place a memory that found it wrong takes', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]),
            fact('m2', '2040-02-01', 2, { status: 'shut' }, undefined, { replaces: { memory: 'm1', because: 'wrong' } }), fact('mf', '2040-02-20', 19, { finding: 'a crack' }, ['2040-01-01', null], { writer: PIER_A }),
            ...[3, 4, 5].map((n) => fact(`m${n}`, `2040-02-0${n}`, n, { status: `mistake ${n}` }, undefined, { writer: PIER_A })),
            ...[3, 4, 5].map((n) => fact(`r${n}`, `2040-02-1${n}`, n + 10, { finding: 'a crack' }, undefined, { writer: PIER_A, replaces: { memory: `m${n}`, because: 'wrong' } }))], ['m1', 'r3']],
        // What marks the records a row's lists name, where nothing the row names says it.
        ['what found wrong a record its lists name, a memory that states nothing', [open('m1', '01', 1), [said('m2', H, '2040-01-15', 2, 'Never mind it.', { replaces: { memory: 'm1', because: 'wrong' } })] as const], ['m2']],
        ['what closed a record its lists name, a memory that states nothing, another\'s value standing', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), fact('m0', '2040-01-02', 2, { status: 'shut' }, ['2040-01-01', null], { writer: PIER_A }, note),
            [said('m2', H, '2040-01-15', 3, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const], ['m2'], undefined, 'survey_note'],
        ['what closed a record its lists name, an end of a value since taken over', [open('m1', '01', 1), fact('m2', '2040-02-01', 2, {}, undefined, {}, { kind: 'ends', ended: ['status'] }), fact('m3', '2040-03-01', 3, { status: 'shut' }, ['2040-03-01', null])], ['m2']],
        ['what is to close a statement before the day it was to hold from', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-12-01', null]), [said('m2', H, '2040-08-01', 2, 'Not then.', { replaces: { memory: 'm1', because: 'changed' } })] as const, fact('m3', '2040-01-02', 3, { finding: 'a crack' })], ['m2']],
        ['what challenges a record in front, a memory with no mandate', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null], {}, note), [said('m2', PIER_A, '2040-01-15', 2, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const],
            ['m2'], undefined, 'survey_note'],
        ['what challenges a record in front, the first change of it', fourOf(undefined, () => ({}), { kind: 'changes' }), ['b1'], undefined, 'survey_note'],
        ['what challenges a record in front, the first start of another value', fourOf((n) => [`2040-02-0${n}`, null], () => ({}), {}), ['b1'], undefined, 'survey_note'],
        ['what challenges a record in front, the first passed period of another value', fourOf(undefined, (n) => ({ said: false, covers: [`2040-02-0${n}`, `2040-03-0${n}`] }), {}), ['b1'], undefined, 'survey_note'],
        ['what challenges a correction, an end with no mandate', [fact('m1', '2040-02-04', 1, { status: 'shut' }, undefined, {}, note), fact('m2', '2040-03-07', 2, { status: 'mended' }, undefined, { said: false }, { ...note, kind: 'corrects', wrong: { status: 'shut' } }),
            fact('m3', '2040-02-20', 3, {}, ['2040-02-07', null], { writer: PIER_A }, { ...note, kind: 'ends', ended: ['status'] })], ['m3'], undefined, 'survey_note'],
        ['what challenges a record in front, a change found wrong, by the value that took its place', [fact('m1', '2040-01-01', 1, { status: 'open' }, undefined, { writer: PIER_A }, note), fact('m0', '2040-05-01', 20, { status: 'open' }, undefined, { writer: PIER_A }, note), fact('m2', '2040-01-05', 2, { status: 'shut' }, undefined, { writer: PIER_B }, { ...note, kind: 'changes' }),
            fact('m3', '2040-01-08', 3, { status: 'mended' }, undefined, { writer: PIER_B, replaces: { memory: 'm2', because: 'wrong' } }, note), ...[1, 2, 3].flatMap((n) => [fact(`w${n}`, `2040-01-2${n}`, n + 3, { finding: `mistake ${n}` }, undefined, {}, note),
                [said(`r${n}`, H, '2040-01-26', n + 7, 'A mistake.', { replaces: { memory: `w${n}`, because: 'wrong' } })] as const])], ['m2', 'r1', 'r2', 'r3'], undefined, 'survey_note'],
        ['nothing of the records that one its lists name challenges, more than the row names', [fact('z', '2040-01-03', 6, { finding: 'a crack' }, undefined, {}, note), [said('z2', H, '2040-01-04', 7, 'Never mind it.', { replaces: { memory: 'z', because: 'wrong' } })] as const,
            ...['1', '2', '3', '4', '5'].map((k, i) => fact(`a${k}`, `2040-01-0${k}`, i + 1, { status: 'open' }, undefined, { writer: `ns-quay${k}/agent` }, { ...note, kind: 'changes' })),
            fact('b', '2040-01-10', 8, { status: 'shut' }, undefined, { writer: PIER_B }, { ...note, kind: 'changes' }), fact('c', '2040-01-12', 9, { status: 'mended' }, undefined, { writer: PIER_A }, { ...note, kind: 'changes' })], ['z2'], undefined, 'survey_note'],
        ['what challenges an occurrence, another\'s word that it is off', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const, [said('m2', PIER_B, '2040-01-15', 2, 'The survey is off.'), survey('m2', 'ends')] as const], ['m2'], undefined, 'event'],
        ['what challenges an occurrence, another\'s memory in the place of its one report', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const, [said('m2', PIER_B, '2040-01-15', 2, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const],
            ['m2'], undefined, 'event'],
        ['what closed a report of an occurrence, a memory that took its place', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const, [said('m2', PIER_B, '2040-01-06', 2, 'The survey is on 1 September.'), survey('m2')] as const,
            [said('m3', PIER_B, '2040-01-15', 3, 'Not that I know.', { replaces: { memory: 'm2', because: 'changed' } })] as const], ['m3'], undefined, 'event'],
        ['an occurrence over, by the word that ended it, not by a memory with no mandate, nor by one to come, in the place of a report', [[said('m1', PIER_A, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const,
            [said('m2', H, '2040-01-06', 2, 'The survey is on 1 September.'), survey('m2')] as const, [said('m3', PIER_B, '2040-01-15', 3, 'Not that I know.', { replaces: { memory: 'm1', because: 'changed' } })] as const,
            [said('m4', H, '2040-01-20', 4, 'The survey is off.', { mandate: true }), survey('m4', 'ends')] as const, [said('m5', H, '2040-08-01', 5, 'Another one then.', { replaces: { memory: 'm2', because: 'changed' } })] as const], ['m4'], undefined, 'event'],
        ['an occurrence over, by the word that ended it, not by a later one that proposes it again', [[said('m1', H, '2040-01-05', 1, 'The survey is on 1 September.'), survey('m1')] as const,
            [said('m2', H, '2040-01-15', 2, 'The survey is off.'), survey('m2', 'ends')] as const, [said('mp', H, '2040-01-20', 3, 'It may be on after all.'), survey('mp', 'proposes')] as const], ['m2'], undefined, 'event'],
        ['since when, by the first to say it, not by a proposal of its day', [...['01', '02', '03', '04'].map((day, i) => open(`m${i + 1}`, day, i + 1)), fact('mp', '2040-02-01', 9, { status: 'open' }, ['2040-01-01', null], {}, { kind: 'proposes' })], ['m1']],
        ['until when, by the document that covers it longest, not by a proposal of one', [...['07', '06', '05', '04'].map((month, i) => fact(`m${i + 1}`, `2039-0${i + 1}-15`, i + 1, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', `2039-${month}-01`] })),
            fact('mp', '2039-05-15', 9, { status: 'open' }, undefined, { said: false, covers: ['2039-01-01', '2039-07-01'] }, { kind: 'proposes' })], ['m1']],
        ['the next change, by the plan of its day, not by a memory that took a statement\'s place before', [open('m1', '01', 1), [said('m2', H, '2040-01-15', 2, 'It is moved.', { replaces: { memory: 'm1', because: 'changed' } })] as const, ...spring,
            fact('mn', '2040-06-15', 40, { status: 'to come' }, ['2040-08-15', null], {}, { kind: 'changes' })], []],
        ['the next change, by a memory that takes a statement\'s place on a day to come', [open('m1', '01', 1), [said('m2', H, '2040-08-15', 2, 'It moves then.', { replaces: { memory: 'm1', because: 'changed' } })] as const], ['m2']],
    ];
    for (const [n, [of, facts, beside, window, type = 'survey_item']] of cases.entries()) for (const [k, [c, name]] of asWrittenAndNamed({ name: `what a row says beside its records: ${of}`, reader: 'r', day: '2040-07-01', expect: {},
        memories: facts.map(([memory]) => memory), records: facts.flatMap(([, ...records]) => records) }).entries()) {
        const { project, docs, recordOf } = await worldOf(c, 9 * CASES.length + 100 + n + k * 200_000);
        const { reply, told, named } = await followed(c, docs, recordOf, (options) => records(s.db, readOf(c, project), { type, ...(window === undefined ? {} : { where: { held_in: window } }) }, options));
        const row = (reply as RecordsReply).rows[0]!;
        assert.deepEqual([(reply as RecordsReply).rows.length, unsaid(c, type, row, told, window)], [1, []], `${name}: ${JSON.stringify(row)}`);
        assert.deepEqual([[...told].filter((memory) => !named.has(memory)).sort(), [...named].filter((memory) => !told.has(memory))], [beside, []], `${name}: ${JSON.stringify(row)}`);
    }
});

type Ran = { readonly 'Actual Rows'?: number; readonly 'Actual Loops'?: number; readonly 'Rows Removed by Filter'?: number; readonly 'Rows Removed by Join Filter'?: number;
    readonly 'Temp Written Blocks'?: number; readonly Plans?: readonly Ran[] };
/**
 * What the statements of `run` do, whatever the machine and its load: the rows the steps of their plans hand on and drop, and the blocks written aside where a
 * step has room for 64 kB alone, those of the kernel it asks among them.
 */
async function workOf(run: (db: Database) => Promise<unknown>): Promise<{ readonly rows: number; readonly blocks: number }> {
    const steps = (step: Ran): readonly Ran[] => [step, ...(step.Plans ?? []).flatMap(steps)];
    let [rows, blocks] = [0, 0];
    for (const sent of await sentAllBy(s, run)) await s.sql.begin(async (q) => {
        await q`SET LOCAL work_mem = '64kB'`;
        const [ran] = await q.unsafe(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF, FORMAT JSON) ${sent.sql}`, [...sent.params] as never[]);
        const { Plan: plan } = (ran!['QUERY PLAN'] as Array<{ readonly Plan: Ran }>)[0]!;
        blocks += plan['Temp Written Blocks'] ?? 0;
        for (const step of steps(plan)) rows += ((step['Actual Rows'] ?? 0) + (step['Rows Removed by Filter'] ?? 0) + (step['Rows Removed by Join Filter'] ?? 0)) * (step['Actual Loops'] ?? 0);
    });
    return { rows, blocks };
}

// @lesson -- red with the kernel asked for the standings of a unit's row at the day it is read, each value in front beside every other (storeReads.ts, frontOfUnit's `alone` and `marking`), or
// with a history that looks for where each of those is written through the unit's every statement (readUnitHistory's `written`): the invoices of one supplier read in seconds, or in none.
test('@lesson a unit of two hundred values in front beside each other, amounts of as many writes, has a model\'s read of its page, another\'s change challenging each and one found wrong, or neither, and of its history write aside little more than a client\'s, and go over each two of them a few times at most', async () => {
    const COUNT = 200;
    const unit = async (name: string, n: number, more: ReadonlyArray<readonly [Memory, ...Rec[]]>) => {
        const c: HoldsCase = { name, reader: 'r', day: '2041-06-01', expect: {},
            memories: [...Array.from({ length: COUNT }, (_, n) => said(`m${n}`, PIER_C, nextDay('2040-03-01', n), n + 1, `Of the berth, ${n}.`, { said: false })), ...more.map(([memory]) => memory)],
            records: [...Array.from({ length: COUNT }, (_, n) => pierBerth(`s${n}`, `m${n}`, { status: amountOf(`[AMOUNT_write${n}_1]`) })), ...more.flatMap(([, ...records]) => records)] };
        const { project, recordOf } = await worldOf(c, 9 * CASES.length + 280 + n);
        return { read: readOf(c, project), now: () => Date.parse(`${c.day}T12:00:00Z`), first: [...recordOf.keys()][0]! };
    };
    const [alone, challenged] = [await unit('a unit of many values in front', 0, []),
        await unit('a unit of many values in front, each challenged and one found wrong', 1, [fact('x', '2041-01-01', 300, { status: 'none of them' }, undefined, { writer: PIER_A }, { type: 'survey_note', kind: 'changes' }),
            [said('w', PIER_C, '2041-01-02', 301, 'Never the fourth.', { replaces: { memory: 'm3', because: 'wrong' } })]])];
    const calls: ReadonlyArray<readonly [string, (db: Database, options: ToolOptions) => Promise<unknown>]> = [['its page', (db, options) => records(db, alone.read, { type: 'survey_note' }, { now: alone.now, ...options })],
        ['its page, each value challenged', (db, options) => records(db, challenged.read, { type: 'survey_note' }, { now: challenged.now, ...options })],
        ['its history', (db, options) => unitHistory(db, alone.read, { record: [SPACE, alone.first] }, { now: alone.now, ...options })]];
    for (const [what, call] of calls) {
        const work = async (options: ToolOptions) => workOf(async (db) => assert.ok(!('error' in (await call(db, options) as object)), what));
        const [client, model] = [await work({}), await work({ forModel: true, onShown: () => {} })];
        // Each two of the values once more is some thousand blocks, and each two looked for through the statements more than a million rows.
        assert.ok(model.blocks < 1.5 * client.blocks + 500 && model.rows < 10 * COUNT ** 2, `${what}: ${JSON.stringify({ client, model })}`);
    }
});

// @lesson -- red with a unit's words left to no statement on a page of its history that shows none of the record asked (storeReads.ts, readUnitHistory's `wordsIn`),
// or with what closed a statement or stands beside it, on another page, told of none (`marksIn`): an answer that gives them outlives them.
test('@lesson a page of a unit\'s history is told of the record asked, whose words it gives as the unit\'s, and of what closed each statement it shows, a statement of another page among them', async () => {
    const H = PIER_C;
    const count = 30;
    const c: HoldsCase = { name: 'a history of two pages', reader: 'r', day: '2041-01-01', expect: {},
        memories: Array.from({ length: count }, (_, n) => said(`m${n}`, H, nextDay('2040-03-01', n), n + 1, 'Of the berth.')),
        records: Array.from({ length: count }, (_, n) => pierBerth(`s${n}`, `m${n}`, { status: `state ${n}` }, { type: 'survey_item', kind: 'changes' })) };
    const { project, docs, recordOf } = await worldOf(c, 9 * CASES.length + 250);
    const asked = [...recordOf].find(([, record]) => record === `s${count - 1}`)![0];
    const page = (cursor?: unknown) => followed(c, docs, recordOf, (options) => unitHistory(s.db, readOf(c, project), { record: [SPACE, asked], ...(cursor === undefined ? {} : { cursor }) }, options));
    const first = await page();
    const { next_cursor, rows } = first.reply as HistoryReply;
    assert.ok(next_cursor !== undefined && rows.length < count, 'the control: two pages');
    const second = await page(next_cursor);
    const shown = (second.reply as HistoryReply).rows.map((row) => c.records.find((r) => r.id === recordOf.get(row.id[1]))!.memory);
    assert.deepEqual([(second.reply as HistoryReply).unit, shown.length + rows.length, shown.includes(`m${count - 1}`)], [{ berth: PIER }, count, false], 'the control: the unit\'s words on a page that shows no row of the record asked');
    assert.deepEqual([...second.told].sort(), [...shown, `m${count - rows.length}`, `m${count - 1}`].sort(), 'its rows, the one of the page before that closed the first of them, and the record asked');
    assert.deepEqual([...first.told].sort(), rows.map((row) => c.records.find((r) => r.id === recordOf.get(row.id[1]))!.memory).sort(), 'the first page: its rows alone');
});

// @lesson -- red with a mark that a record's own words do not say told of no memory that says it, by a unit's history, by a list, by the records nearest a question or by a search's
// row (storeReads.ts, frontOfUnit's `begun`, `stood` and `over`; markOf; displacementsOf's `valueIn` and `moved`), an answer that gives it outliving that memory; or told of one that says
// none of it; or with a value a line gives told in no write of its record; or, of a name, by the tag that its row writes it by alone.
test('@lesson each statement of a unit\'s history, each record of a list or nearest a question, and each row of a search is told of what says its marks where its own words do not, and of no other', async () => {
    const [H, state] = [PIER_C, { type: 'survey_note' }];
    // One writer's value, and another's change of it with no mandate to close it.
    const challenged = [fact('m1', '2040-01-01', 1, { status: 'open' }, undefined, { writer: PIER_A }, state), fact('m2', '2040-01-05', 2, { status: 'shut' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' })];
    const [reported, off] = [(id: string, writer: string, stated: string, ticket: number) => [said(id, writer, stated, ticket, `The survey is on 1 September, by ${id}.`), survey(id)] as const,
        (id: string, writer: string, stated: string, ticket: number, more: Partial<Memory> = {}) => [said(id, writer, stated, ticket, `The survey is off, by ${id}.`, more), survey(id, 'ends')] as const];
    const instead = (id: string, writer: string, stated: string, ticket: number, memory: string, because: 'changed' | 'wrong') => [said(id, writer, stated, ticket, `Not that, by ${id}.`, { replaces: { memory, because } })] as const;
    type Told = Readonly<Record<string, string>>;
    const cases: ReadonlyArray<readonly [name: string, facts: ReadonlyArray<readonly [Memory, ...Rec[]]>, history: Told, listed: Told, found: Told]> = [
        ['the day a correction holds from, by the statement whose place it takes, not by another field\'s of that day', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]), fact('m0', '2040-01-02', 2, { finding: 'a crack' }, ['2040-01-01', null], { writer: PIER_A }),
            fact('m2', '2040-02-01', 3, { status: 'shut' }, undefined, { replaces: { memory: 'm1', because: 'wrong' } })],
            { m0: 'm0', m1: 'm1 m2', m2: 'm1 m2' }, { m0: 'm0', m1: 'm1 m2', m2: 'm2' }, { m0: 'm0', m1: 'm1 m2', m2: 'm2' }],
        ['the day its own words say, by them alone, another of its value that starts it too', [fact('m1', '2040-01-01', 1, { status: 'open' }, ['2040-01-01', null]), fact('m2', '2040-01-02', 2, { status: 'open' }, ['2040-01-01', null])],
            { m1: 'm1', m2: 'm2' }, { m1: 'm1', m2: 'm2' }, { m1: 'm1', m2: 'm2' }],
        ['the day a covered period holds from, by the change within it', [fact('d1', '2040-01-05', 1, { status: 'shut' }, undefined, { said: false, covers: ['2040-01-01', '2041-01-01'] }), fact('m0', '2040-01-01', 2, { status: 'open' }, ['2040-01-01', null]),
            fact('m2', '2040-03-01', 3, { status: 'shut' }, ['2040-03-01', null], {}, { kind: 'changes' })],
            { d1: 'd1 m2', m0: 'm0 m2', m2: 'm2' }, { d1: 'd1', m0: 'm0 m2', m2: 'm2' }, { d1: 'd1', m0: 'm0 m2', m2: 'm2' }],
        ['the same, by the change to its value, said again since, not by another\'s value of that day', [fact('d1', '2040-01-05', 1, { status: 'shut' }, undefined, { said: false, covers: ['2040-01-01', '2041-01-01'] }), fact('m0', '2040-01-01', 2, { status: 'open' }, ['2040-01-01', null]),
            fact('m2', '2040-03-01', 3, { status: 'shut' }, ['2040-03-01', null], {}, { kind: 'changes' }), fact('m3', '2040-03-02', 4, { status: 'mended' }, ['2040-03-01', null], { writer: PIER_A }), fact('m4', '2040-04-01', 5, { status: 'shut' }, ['2040-04-01', null])],
            { d1: 'd1 m2', m0: 'm0 m3', m2: 'm2', m3: 'm3 m4', m4: 'm4' }, { d1: 'd1', m0: 'm0 m2 m3', m2: 'm2', m3: 'm2 m3 m4', m4: 'm4' }, { d1: 'd1', m0: 'm0 m3 m4', m2: 'm2', m3: 'm3 m4', m4: 'm4' }],
        ['the value of a challenger found wrong, by what took its place, closed since', [...challenged, fact('m3', '2040-01-08', 3, { status: 'mended' }, undefined, { writer: PIER_B, replaces: { memory: 'm2', because: 'wrong' } }, state),
            fact('m4', '2040-01-12', 4, { status: 'sold' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' })],
            { m1: 'm1 m2 m3 m4', m2: 'm1 m2 m3', m3: 'm2 m3 m4', m4: 'm1 m4' }, { m1: 'm1 m2 m3 m4', m2: 'm1 m2 m3 m4', m3: 'm1 m3 m4', m4: 'm1 m4' },
            { m1: 'm1 m2 m3 m4', m2: 'm1 m2 m3 m4', m3: 'm1 m3 m4', m4: 'm1 m4' }],
        ['the value of a challenger found wrong, by what took its place, not by one that gives it again', [...challenged, fact('m3', '2040-01-08', 3, { status: 'mended' }, undefined, { writer: PIER_B, replaces: { memory: 'm2', because: 'wrong' } }, state),
            fact('m4', '2040-01-12', 4, { status: 'sold' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' }), fact('m5', '2040-01-16', 5, { status: 'mended' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' })],
            { m1: 'm1 m2 m3 m5', m2: 'm1 m2 m3', m3: 'm2 m3 m4', m4: 'm4 m5', m5: 'm1 m5' }, { m1: 'm1 m2 m3 m5', m2: 'm1 m2 m3 m5', m3: 'm3 m4', m4: 'm1 m4 m5', m5: 'm1 m5' },
            { m1: 'm1 m2 m3 m5', m2: 'm1 m2 m3 m4 m5', m3: 'm1 m3 m4 m5', m4: 'm1 m4 m5', m5: 'm1 m5' }],
        ['the same corrected twice, by the correction that holds, not by the one that closed it', [...challenged, fact('m3', '2040-01-08', 3, { status: 'mended' }, undefined, { writer: PIER_B }, { ...state, kind: 'corrects', wrong: { status: 'shut' } }),
            fact('m4', '2040-01-10', 4, { status: 'sold' }, undefined, { writer: PIER_B }, { ...state, kind: 'corrects', wrong: { status: 'mended' } }), fact('m5', '2040-01-12', 5, { status: 'let' }, undefined, { writer: PIER_B }, { ...state, kind: 'changes' })],
            { m1: 'm1 m2 m4 m5', m2: 'm1 m2 m3', m3: 'm3 m4', m4: 'm2 m4 m5', m5: 'm1 m5' }, { m1: 'm1 m2 m4 m5', m2: 'm1 m2 m3 m5', m3: 'm1 m3 m4 m5', m4: 'm1 m4 m5', m5: 'm1 m5' },
            { m1: 'm1 m2 m4 m5', m2: 'm1 m2 m3 m4 m5', m3: 'm1 m3 m4 m5', m4: 'm1 m4 m5', m5: 'm1 m5' }],
        ['the value of a challenger that stands, by itself, not by another\'s of the same closed since', [...challenged, fact('m3', '2040-01-08', 3, { status: 'shut' }, undefined, {}, state), fact('m4', '2040-01-12', 4, { status: 'sold' }, undefined, {}, { ...state, kind: 'changes' })],
            { m1: 'm1 m2 m4', m2: 'm1 m2 m4', m3: 'm3 m4', m4: 'm1 m2 m4' }, { m1: 'm1 m2 m4', m2: 'm1 m2 m4', m3: 'm3 m4', m4: 'm1 m2 m4' }, { m1: 'm1 m2 m4', m2: 'm1 m2 m4', m3: 'm1 m2 m3 m4', m4: 'm1 m2 m4' }],
        ['a value of a record that holds another, and one of the words that displace a row', [fact('m1', '2040-01-01', 1, { status: 'open', finding: 'a crack' }), fact('m2', '2040-01-05', 2, { status: 'shut' }, undefined, {}, { kind: 'changes' }),
            fact('m3', '2040-01-01', 3, { status: 'wet' }, undefined, {}, state), fact('m4', '2040-01-05', 4, { status: 'dry', finding: 'a leak' }, undefined, {}, { ...state, kind: 'changes' }), fact('m5', '2040-01-08', 5, { finding: 'no fault' }, undefined, {}, { ...state, kind: 'changes' })],
            { m1: 'm1', m2: 'm2' }, { m1: 'm1 m2', m2: 'm2', m3: 'm3 m4', m4: 'm4 m5', m5: 'm5' }, { m1: 'm1 m2', m2: 'm2', m3: 'm3 m4 m5', m4: 'm4 m5', m5: 'm5' }],
        // A row of a search says nothing of an occurrence's end, which closes no report of it by name.
        ['an occurrence over, by the word that ended it, not by one known by its receipt alone', [reported('m1', H, '2040-01-05', 1), off('m2', H, '2040-01-15', 2), off('m3', H, '2040-01-20', 3, { said: false, statedAttested: false })],
            { m1: 'm1 m2', m2: 'm2', m3: 'm3' }, { m1: 'm1 m2', m2: 'm2', m3: 'm3' }, { m1: 'm1', m2: 'm2', m3: 'm3' }],
        ['an occurrence over, not by a memory that took the place of another report of it', [reported('m1', H, '2040-01-05', 1), reported('m2', H, '2040-01-06', 2), instead('m3', H, '2040-01-10', 3, 'm2', 'changed'), off('m4', H, '2040-01-15', 4)],
            { m1: 'm1 m4', m2: 'm2 m3', m4: 'm4' }, { m1: 'm1 m4', m2: 'm2 m3', m4: 'm4' }, { m1: 'm1', m2: 'm2 m3', m3: 'm3', m4: 'm4' }],
        ['an occurrence challenged, by another\'s word that it is off, not by a memory with no mandate in the place of one report of two', [reported('m1', PIER_A, '2040-01-05', 1), reported('m2', PIER_B, '2040-01-06', 2), instead('m3', H, '2040-01-10', 3, 'm2', 'changed'),
            off('m4', H, '2040-01-15', 4)], { m1: 'm1 m4', m2: 'm2 m4', m4: 'm4' }, { m1: 'm1 m4', m2: 'm2 m4', m4: 'm4' }, { m1: 'm1', m2: 'm2', m3: 'm3', m4: 'm4' }],
        ['an occurrence each report of which was replaced, by the memory with no mandate, not by the one that closed its own', [reported('m1', PIER_A, '2040-01-05', 1), reported('m2', PIER_B, '2040-01-06', 2), instead('m3', PIER_B, '2040-01-10', 3, 'm2', 'changed'),
            instead('m4', H, '2040-01-15', 4, 'm1', 'changed')], { m1: 'm1 m4', m2: 'm2 m3' }, { m1: 'm1 m4', m2: 'm2 m3' }, { m1: 'm1', m2: 'm2 m3', m3: 'm3', m4: 'm4' }],
        ['nothing of an occurrence one report of which was found wrong', [reported('m1', PIER_A, '2040-01-05', 1), reported('m2', PIER_B, '2040-01-06', 2), instead('m3', PIER_B, '2040-01-15', 3, 'm2', 'wrong')],
            { m1: 'm1', m2: 'm2 m3' }, { m1: 'm1', m2: 'm2 m3' }, { m1: 'm1', m2: 'm2 m3', m3: 'm3' }],
    ];
    for (const [n, [titled, facts, history, listed, found]] of cases.entries()) for (const [k, [c, name]] of asWrittenAndNamed({ name: `what marks a statement: ${titled}`, reader: 'r', day: '2040-07-01', expect: {},
        memories: facts.map(([memory]) => memory), records: facts.flatMap(([, ...records]) => records) }).entries()) {
        const { project, docs, recordOf } = await worldOf(c, 9 * CASES.length + 260 + n + k * 200_000);
        const [read, memoryOf] = [readOf(c, project), memoriesOf(docs)];
        const memory = (id: string) => c.records.find((r) => r.id === recordOf.get(id))!.memory;
        const of = (told: ReadonlyArray<readonly SaidIn[]>) => [...new Set(told.flat().map(([document]) => memoryOf.get(document)!))].sort().join(' ');
        const beside = { embeddingModel: EMBEDDING_SPACE_STAMP, vector: NEAR, day: c.day };
        const { statements } = await readUnitHistory(s.db, { ...read, saidIn: true, day: c.day, record: [SPACE, [...recordOf.keys()][0]!], rows: RECORDS_PAGE });
        assert.deepEqual(Object.fromEntries(statements.map((row) => [memory(row.memoryId), of([[row.saidIn], row.marksIn ?? []])])), history, `${name}: its history, ${JSON.stringify(statements.map((row) => row.standing))}`);
        const nearest = await searchRecords(s.db, { ...read, ...beside, moved: true });
        const { rows: ofIdentity } = await readCountedRecords(s.db, { ...read, mentions: PIER, standingsAt: c.day, moved: true });
        for (const [what, rows] of [['the records nearest', nearest], ['an identity\'s', ofIdentity]] as const) {
            assert.deepEqual(Object.fromEntries(rows.map((row) => [memory(row.memoryId), of([placesIn(recordFragments(row, { ownerKind: row.ownerKind, ownerId: row.ownerId, speaker: null }))])])), listed, `${name}: ${what}, ${JSON.stringify(rows.map((row) => row.standing))}`);
        }
        const rows = await searchPassages(s.db, { ...read, ...beside, question: c.memories.map((m) => m.text).join(' '), forModel: true });
        assert.deepEqual(Object.fromEntries(rows.map((row) => [memoryOf.get(row.documentId), of([placesIn(foundFragments([row]))])])), found, `${name}: a search's rows`);
        // Each value a line of a row gives, in the write of its record, by which the erasure of a person that record names finds it.
        const written = new Map([...recordOf.keys()].map((id) => [id.slice(-16), memory(id)]));
        for (const { documentId, moved } of rows) for (const line of moved) {
            const [document, , write] = line.saidIn!;
            assert.deepEqual([written.get(write!), memoryOf.get(document) === memoryOf.get(documentId)], [memoryOf.get(document), !line.displacing], `${name}: the record of the value ${line.value}, on the row of ${memoryOf.get(documentId)}`);
        }
        if (k === 0 && titled.startsWith('a value of a record')) assert.deepEqual(rows.flatMap((row) => row.moved.map((line) => [memoryOf.get(row.documentId), line.displacing, line.value])).sort(), [['m1', false, 'open'], ['m3', true, 'a leak'], ['m4', false, 'a leak']], 'the control: the lines');
    }
});

// @lesson -- red with a row, a record or a graph's edge left out of the model's reply for what it says no longer holds (answer/tools.ts, a search's rows;
// search/tools.ts, record_search's and the graph's; rows.ts, withRoom): shown to a client, and to a model that asks nothing of it, never to this one.
test('@lesson a reply to the model shows every row, record and edge it would show without what no longer holds, each with as much of that as fits and the names of the fields it leaves, within its bound', async () => {
    const long = (word: string, n: number) => `${word} ${'seen at low water by the crew of the pilot boat '.repeat(8)}${n}`;
    const names = Array.from({ length: 6 }, (_, n) => `Quay ${n + 1}`);
    const point = (id: string, memory: string, entity: string, office: string, more: Partial<Rec> = {}): Rec =>
        ({ id, memory, type: 'contact_point', key: { entity, purpose: 'desk' }, values: { office, phone: '555-1' }, ...more });
    const c: HoldsCase = { name: 'a reply with no room', reader: 'r', day: '2040-04-01', expect: {},
        memories: [said('one', 'ns-harbour/person', '2040-03-01', 1, 'The desks of the first quays.'), said('two', 'ns-harbour/person', '2040-03-01', 2, 'The desks of the last quays.'),
            said('later', 'ns-harbour/person', '2040-03-05', 3, 'Where they moved.')],
        records: names.flatMap((name, n) => [0, 1, 2].flatMap((k) => [
            { ...point(`o${n}${k}`, n < 3 ? 'one' : 'two', 'Arrowmill', long('room', n * 3 + k)), key: { entity: 'Arrowmill', purpose: `${name} ${k}` } },
            { ...point(`l${n}${k}`, 'later', 'Arrowmill', long('hall', n * 3 + k), { kind: 'changes' }), key: { entity: 'Arrowmill', purpose: `${name} ${k}` } }])) };
    const { project, docs } = await worldOf(c, 9 * CASES.length + 5);
    const read = readOf(c, project);
    const now = () => Date.parse(`${c.day}T12:00:00Z`);
    const weigh = (reply: unknown) => JSON.stringify(reply).length;
    const more = (shown: ReadonlyArray<Record<string, unknown>>) => shown.filter((one) => ((one.no_longer_holds_more as string[] | undefined) ?? []).length > 0).length;
    const [versions, shown] = [new Set<string>(), new Set<string>()];
    const agent = agentTools({ db: s.db, read, vectors: { embed: async () => NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, project: { id: project, incarnation: 'i' }, registryGeneration: 0 },
        computation: null as never, ledger: null as never, signal: new AbortController().signal, day: c.day, onVersions: (told) => { for (const [documentId] of told) versions.add(documentId); },
        onShown: (fragments) => { for (const [documentId] of placesIn(fragments)) shown.add(documentId); } });
    // The version of each document that says so is told of the agent's records nearest a question too, by which a kept answer falls with it.
    await agent.call('record_search', { query: 'the desks of the quays' }, []);
    assert.deepEqual([...versions], [docs.get('later')!.id], 'record_search, by the agent');
    shown.clear();
    const found = (await agent.call('search', { query: 'the desks of the quays' }, [])).reply as { readonly rows: Array<Record<string, unknown>>; readonly not_shown?: number };
    assert.deepEqual([...shown].sort(), [...docs.values()].map((d) => d.id).sort(), 'the agent\'s search is told of its rows and of what they name');
    const olds = found.rows.filter((row) => row.documentId !== docs.get('later')!.id);
    assert.deepEqual([olds.length, found.not_shown, more(olds) > 0, weigh(found) <= REPLY_CHARACTERS], [2, undefined, true, true], 'a search: both passages of nine facts moved');
    const nearest = async (forModel: { readonly forModel?: true }) => await recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, { now, ...forModel }) as RecordSearchReply;
    const [client, model] = [await nearest({}), await nearest({ forModel: true })];
    assert.deepEqual([model.returned >= client.returned, more(model.records) > 0, weigh(model) <= REPLY_CHARACTERS], [true, true, true], `record_search: ${model.returned} for ${client.returned}`);
    const edges = async (forModel: { readonly forModel?: true }) => ((await graph(s.db, read, { start: tagOf('ORGANIZATION', 'Arrowmill') }, { now, ...forModel })) as GraphReply);
    const [asked, told] = [await edges({}), await edges({ forModel: true })];
    assert.deepEqual([told.hops[0]!.shown.length >= asked.hops[0]!.shown.length, more(told.hops[0]!.shown) > 0, weigh(told) <= REPLY_CHARACTERS], [true, true, true],
        `the graph: ${told.hops[0]!.shown.length} for ${asked.hops[0]!.shown.length}`);
});

// @lesson -- red with a record of an identity's list given in parts for what of it no longer holds (search/tools.ts, entity's `fitting`): a page its client
// is given whole read by the model a piece at a time, each a step, the value it no longer holds in the first.
test('@lesson an identity\'s record of which a long value moved is given the model whole, as a client is, the name of the field standing for what has no room', async () => {
    const text = (word: string) => `${word} ${'seen at low water by the crew of the pilot boat '.repeat(135)}`;
    const desk = (id: string, memory: string, office: string, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'contact_point', key: { entity: 'Quay', purpose: 'desk' }, values: { office, phone: '555-1' }, ...more });
    const c: HoldsCase = { name: 'a long value moved', reader: 'r', day: '2040-04-01', expect: {},
        memories: [said('one', 'ns-harbour/person', '2040-03-01', 1, 'The desk.'), said('later', 'ns-harbour/person', '2040-03-05', 2, 'It moved.')],
        records: [desk('o', 'one', text('room')), desk('l', 'later', text('hall'), { kind: 'changes' })] };
    const { project, docs } = await worldOf(c, 9 * CASES.length + 6);
    type Page = { readonly records: ReadonlyArray<Record<string, unknown>>; readonly part?: unknown; readonly next_cursor?: unknown };
    // Every page of the list: its records, and whether any is given in parts.
    const list = async (forModel: { readonly forModel?: true }) => {
        const [records, parts]: [Array<Record<string, unknown>>, unknown[]] = [[], []];
        for (let cursor: unknown; ;) {
            const page = await entity(s.db, readOf(c, project), { tag: tagOf('ORGANIZATION', 'Quay'), list: 'records', ...(cursor === undefined ? {} : { cursor }) },
                { now: () => Date.parse(`${c.day}T12:00:00Z`), ...forModel }) as Page;
            records.push(...page.records);
            if (page.part !== undefined) parts.push(page.part);
            if (page.next_cursor === undefined) return { records, parts };
            cursor = page.next_cursor;
        }
    };
    const [client, model] = [await list({}), await list({ forModel: true })];
    const old = model.records.find((r) => r.document === docs.get('one')!.id);
    assert.deepEqual([client.records.length, client.parts, model.records.length, model.parts, old?.no_longer_holds, old?.no_longer_holds_more], [2, [], 2, [], undefined, ['office']]);
});
