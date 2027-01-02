// The catalog of types: core.record_types and the base vocabulary as data (BASE_VOCABULARY, from base-vocabulary.json), held on a
// database made from the delivered DDL. The ten base types install through every constraint and read back as the vocabulary writes
// them, each with an id of its own; each rule of the table and of core.type_contract_ok -- the fields, the key, the personal values,
// the period, the succession, the subject, an occurrence's reference, the id, the name, the version, the origin, the standard, the description,
// the project -- refuses by its own constraint's name, and admits its row with that constraint dropped, every constraint among them;
// NULL is no way around the function; a project's delete takes its catalog; no tag nor key reaches a type's text; and a writer's
// stages create types under its lock and within its bound, another writer's never waiting (documentStages.ts, insertTypes).
//
// @lesson -- a contract no rule holds whole is a unit no read can trust: each case below is red with its rule taken out of the function
// or its constraint dropped. Needs a server, as the suites of this directory (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type postgres from 'postgres';
import { isReservedFieldName } from '../../../../packages/kernel-authorization/src/index.ts';
import { contractFault } from '../catalog/contractFault.ts';
import { CONTRACT_ARGUMENTS, type ContractPart } from '../catalog/contractRule.ts';
import { BASE_VOCABULARY, TYPES_A_WRITER_CREATES, type TypeContract } from '../catalog/typeContract.ts';
import { recordTypes } from '../schema/core-hierarchy.ts';
import { StageTransaction, type StageJob, type TypeWriter } from './documentStages.ts';
import { postgresError } from './postgresError.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { within } from '../../../../tools/tests/testing/within.ts';
import { heldWaiters } from './testing/waits.ts';

let s: ScratchDatabase;
const OWNER = 'owner-types';
/** The workspaces of the fixture: a holds the vocabulary's install, b another catalog, c the cases. */
const A = 'prj-types-a';
const B = 'prj-types-b';
const C = 'prj-types-c';
const ERASED = 'prj-types-erased';
/** The project of the writers' bound, and two of a stage's seeding. */
const BOUND = 'prj-types-bound';
const SEEDED = 'prj-types-seeded';

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                VALUES (${A}, ${OWNER}, 'Types a'), (${B}, ${OWNER}, 'Types b'), (${C}, ${OWNER}, 'Types c'), (${BOUND}, ${OWNER}, 'Types bound'),
                       (${SEEDED}, ${OWNER}, 'Types seeded')`;
});
after(async () => { await s?.drop(); });

class RolledBack extends Error {}

/** Runs `body` in a transaction that is always rolled back, and hands back what it returned. */
async function rolledBack<T>(body: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    let out: T | undefined;
    await s.sql.begin(async (tx) => {
        out = await body(tx);
        throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return out as T;
}

/** The SQLSTATE and the constraint a refused write names, or null for a write admitted. */
async function refusal(write: PromiseLike<unknown>): Promise<{ code: string; constraint: string | null } | null> {
    try {
        await write;
    } catch (error) {
        return postgresError(error) ?? { code: 'not Postgres\'s', constraint: String(error) };
    }
    return null;
}

/** A row as a writer by hand gives it, by its columns; personal_values and type_id left out take their DEFAULTs. */
type Row = {
    project_id: string; type_name: string; version: number; origin: string; standard: string | null; description: string;
    fields: unknown; unit_key: unknown; personal_values?: unknown; period: unknown; succession: unknown; subject: unknown; reference: unknown;
    type_id?: string; created_by_kind?: string; created_by?: string | null; created_by_document?: string; created_by_class?: string; state?: string; typed_writes_only?: boolean;
};

/** The JSON documents of a row, each bound as JSON: SQL's NULL for none. */
const DOCUMENTS = new Set(['fields', 'unit_key', 'personal_values', 'period', 'subject']);

/** Writes one row by hand, the columns it gives: what the schema itself admits or refuses, whoever the writer. */
function write(q: postgres.Sql | postgres.TransactionSql, r: Row) {
    const given = Object.fromEntries(Object.entries(r).filter(([, value]) => value !== undefined)
        .map(([column, value]) => [column, DOCUMENTS.has(column) && value !== null ? q.json(value as never) : value]));
    return q`INSERT INTO core.record_types ${q(given as never)}`;
}

/** A type of the vocabulary as a row of `project`. */
const rowOf = (project: string, t: TypeContract): Row => ({
    project_id: project, type_name: t.typeName, version: t.version, origin: t.origin, standard: t.standard, description: t.description,
    fields: t.fields, unit_key: t.unitKey, personal_values: t.personalValues, period: t.period, succession: t.succession, subject: t.subject, reference: t.reference,
});

/** Installs the vocabulary in `project`, a row at a time, through every constraint. */
async function install(q: postgres.Sql | postgres.TransactionSql, project: string): Promise<void> {
    for (const t of BASE_VOCABULARY) await write(q, rowOf(project, t));
}

/** How many versions of types `project`'s catalog holds. */
async function count(q: postgres.Sql | postgres.TransactionSql, project: string): Promise<number> {
    const [{ n }] = await q<{ n: number }[]>`SELECT count(*)::int AS n FROM core.record_types WHERE project_id = ${project}`;
    return n;
}

// ------------------------------------------------------------------------------------------------ the base vocabulary

/** The ten's schema.org types and their fields as name:type, written here apart from the vocabulary. */
const SEED: Record<string, [standard: string, fields: string]> = {
    organization_fact: ['schema.org/Organization', 'organization:entity attribute:string value:string as_of:date'],
    person_role: ['schema.org/OrganizationRole', 'holder:entity role:string organization:entity start_date:date end_date:date'],
    event: ['schema.org/Event', 'name:string date:date end_date:date location:entity participants:list outcome:string'],
    measurement: ['schema.org/QuantitativeValue', 'subject:string metric:string value:number unit:string period:string'],
    financial_item: ['schema.org/MonetaryAmount', 'item:string amount:amount currency:string period:string party:entity'],
    product: ['schema.org/Product', 'name:string identifier:identifier manufacturer:entity specifications:list price:amount'],
    requirement: ['schema.org/Legislation', 'party:string requirement:string condition:string deadline:date reference:identifier'],
    agreement: ['schema.org/TradeAction', 'parties:list object:string terms:string amount:amount date:date reference:identifier'],
    contact_point: ['schema.org/ContactPoint', 'entity:entity purpose:string email:entity phone:entity address:string'],
    finding: ['schema.org/Claim', 'topic:string finding:string method:string claimed_by:string'],
};

/** The ten's contracts, written here apart from the vocabulary: their keys, subjects and successions. */
type Members = Pick<TypeContract, 'unitKey' | 'personalValues' | 'period' | 'succession' | 'subject' | 'reference' | 'commonOrder'>;
const state = (members: Omit<Members, 'succession' | 'reference' | 'commonOrder'>): Members => ({ ...members, succession: 'state', reference: null, commonOrder: false });
const CONTRACTS: Record<string, Members> = {
    organization_fact: state({ unitKey: ['organization', 'attribute'], subject: [['organization']], personalValues: [], period: { at: 'as_of' } }),
    person_role: state({
        unitKey: ['holder', 'role', 'organization'], subject: [['holder']], personalValues: [],
        period: { from: 'start_date', to: 'end_date', roles: ['holder', 'organization'] },
    }),
    event: {
        unitKey: ['name', 'date', 'location', 'participants'], subject: [['name']], personalValues: [], period: { from: 'date', to: 'end_date' }, succession: 'each',
        reference: null, commonOrder: false,
    },
    measurement: state({ unitKey: ['subject', 'metric', 'unit', 'period'], subject: [['subject']], personalValues: [{ field: 'value', person: 'subject' }], period: { within: 'period' } }),
    financial_item: state({ unitKey: ['party', 'item', 'currency', 'period'], subject: [['party']], personalValues: [{ field: 'amount', person: 'party' }], period: { within: 'period' } }),
    product: state({ unitKey: ['manufacturer', 'identifier', 'name'], subject: [['identifier'], ['manufacturer', 'name']], personalValues: [], period: null }),
    requirement: state({ unitKey: ['party', 'requirement'], subject: [['party']], personalValues: [], period: { by: 'deadline' } }),
    agreement: {
        unitKey: ['parties', 'object', 'date'], subject: [['parties']], personalValues: [{ field: 'amount', person: 'parties' }], period: { at: 'date' }, succession: 'each',
        reference: 'reference', commonOrder: false,
    },
    contact_point: state({ unitKey: ['entity', 'purpose'], subject: [['entity']], personalValues: [{ field: 'address', person: 'entity' }], period: null }),
    finding: { unitKey: [], subject: [], personalValues: [], period: null, succession: 'each', reference: null, commonOrder: false },
};

/** A row of the table as the suite's own client reads it, its documents parsed. */
type Stored = {
    type_name: string; version: number; type_id: string; origin: TypeContract['origin']; standard: string | null; description: string;
    fields: TypeContract['fields']; unit_key: TypeContract['unitKey']; personal_values: TypeContract['personalValues']; period: TypeContract['period'];
    succession: TypeContract['succession']; subject: TypeContract['subject']; reference: string | null; common_order: boolean;
};

const contractOf = (r: Stored): TypeContract => ({
    typeName: r.type_name, version: r.version, origin: r.origin, standard: r.standard, description: r.description,
    fields: r.fields, unitKey: r.unit_key, personalValues: r.personal_values, period: r.period, succession: r.succession, subject: r.subject, reference: r.reference,
    commonOrder: r.common_order,
});

test('the ten base types install as rows of one project, through every constraint, each with an id of its own, and read back with their contracts', async () => {
    try {
        // Through the table's own properties: the vocabulary's keys are the table's, so a writer gives a type as it is.
        await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: A })));
        const rows = [...await s.sql<Stored[]>`
            SELECT type_name, version, type_id, origin, standard, description, fields, unit_key, personal_values, period, succession, subject, reference, common_order
              FROM core.record_types WHERE project_id = ${A} ORDER BY type_name COLLATE "C"`];
        // Each row is the vocabulary's type, whole, and the vocabulary holds the ten and nothing else.
        assert.deepEqual(rows.map(contractOf), [...BASE_VOCABULARY].sort((a, b) => (a.typeName < b.typeName ? -1 : 1)));
        // The vocabulary's names, standards and fields, at version 1 and of origin standard.
        assert.deepEqual(Object.fromEntries(rows.map((r) => [r.type_name, [r.standard, r.fields.map((f) => `${f.name}:${f.type}`).join(' ')]])), SEED);
        assert.deepEqual(rows.map((r) => `${r.version} ${r.origin}`), new Array(10).fill('1 standard'));
        assert.deepEqual(Object.fromEntries(rows.map((r) => [r.type_name, {
            unitKey: r.unit_key, personalValues: r.personal_values, period: r.period, succession: r.succession, subject: r.subject, reference: r.reference,
            commonOrder: r.common_order,
        }])), CONTRACTS);
        // Each type's id minted by the insert, of its form, one of its own: the vocabulary carries none.
        assert.ok(rows.every((r) => /^typ_[a-f0-9]{24}$/u.test(r.type_id)), 'each id of its form');
        assert.equal(new Set(rows.map((r) => r.type_id)).size, 10, 'ten ids');
        assert.ok(BASE_VOCABULARY.every((t) => !('typeId' in t)), 'the vocabulary holds no id');
    } finally {
        await s.sql`DELETE FROM core.record_types WHERE project_id = ${A}`;
    }
    // Read once and frozen to its leaves: no reader changes the vocabulary for the next. The walk meets 123 objects: the list, the ten
    // types, their ten lists of fields and 50 fields, ten keys, ten subjects and their ten groups, ten lists of personal values and their
    // four, seven periods and one list of roles.
    const objects = (v: unknown): object[] => (typeof v === 'object' && v !== null ? [v, ...Object.values(v).flatMap(objects)] : []);
    assert.equal(objects(BASE_VOCABULARY).length, 123);
    assert.deepEqual(objects(BASE_VOCABULARY).filter((o) => !Object.isFrozen(o)), [], 'every object of the vocabulary is frozen');
    assert.throws(() => { (BASE_VOCABULARY[0] as { typeName: string }).typeName = 'changed'; }, TypeError);
});

/** What a base type does not hold, and the base type that holds it, as its description names it. */
const ELSEWHERE: ReadonlyArray<readonly [string, string, string]> = [
    ['organization_fact', 'a role someone holds in it', 'person_role'], ['organization_fact', 'a sum for a period', 'financial_item'],
    ['organization_fact', 'a figure', 'measurement'], ['person_role', 'a fact about the organisation itself', 'organization_fact'],
    ['event', 'deadline', 'requirement'], ['event', 'a payment', 'agreement'], ['measurement', 'a sum of money', 'financial_item'],
    ['financial_item', 'a single payment', 'agreement'], ['financial_item', 'an amount in force until changed', 'organization_fact'],
    ['financial_item', 'a product\'s price', 'product'], ['requirement', 'something that happened', 'event'], ['agreement', 'a sum for a period', 'financial_item'],
    ['contact_point', 'a role someone holds', 'person_role'],
];

// @lesson -- one kind of fact with two homes in the base vocabulary is written under either, and its statements part into two fronts:
// each description says what it does not hold where another base type holds it. Red with any of these exclusions taken out of its
// description (base-vocabulary.json).
test('each base type\'s description says what it does not hold where another base type holds it, naming that type', () => {
    const byName = new Map(BASE_VOCABULARY.map((t) => [t.typeName, t] as const));
    for (const [name, what, home] of ELSEWHERE) {
        const description = byName.get(name)!.description;
        assert.ok(byName.has(home), `${home} is a base type`);
        assert.match(description, new RegExp(`Not [^.]*${what}[^.]*, which is (?:an? |the )?${home}`, 'u'), `${name}: ${what} is a ${home}`);
    }
    // A product stated with neither its identifier nor its maker and its name, and a finding, are said to stand alone.
    assert.match(byName.get('product')!.description, /known by its identifier, or by its maker and its name together: one stated with neither is a unit of its own/u);
    assert.match(byName.get('finding')!.description, /each record standing alone/u);
});

// @lesson -- a field the kernel reserves for an extracted field (packages/kernel-authorization, isReservedFieldName) is refused in a
// fact (reserved_field_name): a base type naming one could never have its records written.
test('no field of the base vocabulary is a name the kernel reserves for an extracted field', () => {
    const reserved = BASE_VOCABULARY.flatMap((t) => t.fields.filter((f) => isReservedFieldName(f.name)).map((f) => `${t.typeName}.${f.name}`));
    assert.deepEqual(reserved, []);
    // Not vacuous: the rule refuses a reserved name and admits finding's own.
    assert.deepEqual([isReservedFieldName('source'), isReservedFieldName('claimed_by')], [true, false]);
});

// ------------------------------------------------------------------------------------------------ each rule by its name

/** The fields of the type the cases vary: one of each of the eight types, none a record must state. */
const FIELDS = [
    { name: 'holder', type: 'entity', description: 'who holds it', required: false },
    { name: 'members', type: 'list', description: 'who else', required: false },
    { name: 'label', type: 'string', description: 'what it is called', required: false },
    { name: 'start_date', type: 'date', description: 'since when', required: false },
    { name: 'end_date', type: 'date', description: 'until when', required: false },
    { name: 'amount', type: 'amount', description: 'how much', required: false },
    { name: 'count', type: 'number', description: 'how many', required: false },
    { name: 'code', type: 'identifier', description: 'which one', required: false },
    { name: 'active', type: 'boolean', description: 'whether it holds', required: false },
];

/** The fields, the one at `at` changed by `patch`. */
const withField = (at: number, patch: Record<string, unknown>) => FIELDS.map((f, i) => (i === at ? { ...f, ...patch } : f));

/** A type every constraint admits, a state with a key, a subject, a personal value and a period with roles: what each case changes one thing of. */
const TYPE: Row = {
    project_id: C, type_name: 'holder_role', version: 1, origin: 'declared', standard: 'schema.org/Role',
    description: 'Someone holding a role, and what it pays.', fields: FIELDS, unit_key: ['holder', 'label'],
    personal_values: [{ field: 'amount', person: 'holder' }], period: { from: 'start_date', to: 'end_date', roles: ['holder', 'members'] },
    succession: 'state', subject: [['holder']], reference: null,
};
/** A type a write created: its writer's namespace, a subject's, that write's document and the class it showed. */
const CREATOR = { created_by_kind: 'subject', created_by: 'owner-types', created_by_document: `doc_${'1'.repeat(32)}`, created_by_class: 'person' } as const;
/** The same type as occurrences: each keyed by its day and its participants' list, its own number its reference. */
const EACH: Partial<Row> = { succession: 'each', unit_key: ['holder', 'start_date', 'members'], reference: 'code' };

const CONTRACT = 'record_types_contract_chk';
const NAME_FORMAT = 'record_types_type_name_format_chk';
const NO_PERSON = 'record_types_no_tag_or_key_chk';

/** A write the schema refuses, the constraint that refuses it, and what must be in the table first. */
type Refused = { what: string; row: Row; by: string; code: string; first?: Row[] };

const refusedBy = (by: string) => (what: string, row: Partial<Row>): Refused => ({ what, row: { ...TYPE, ...row }, by, code: '23514' });
const contract = refusedBy(CONTRACT);

const REFUSED: Refused[] = [
    contract('a field\'s type outside the eight', { fields: withField(2, { type: 'text' }) }),
    contract('a field\'s name twice', { fields: [...FIELDS, { name: 'label', type: 'string', description: 'what else it is called' }] }),
    contract('a key naming no field', { unit_key: ['holder', 'nobody'] }),
    contract('a key naming a field twice', { unit_key: ['holder', 'label', 'holder'] }),
    contract('a personal value naming no field', { personal_values: [{ field: 'salary', person: 'holder' }] }),
    contract('a personal value naming itself as its person', { personal_values: [{ field: 'label', person: 'label' }] }),
    contract('a personal value of an entity field', { personal_values: [{ field: 'holder', person: 'members' }] }),
    contract('a personal value of a list field', { personal_values: [{ field: 'members', person: 'holder' }] }),
    contract('a personal value of an identifier field', { personal_values: [{ field: 'code', person: 'holder' }] }),
    contract('a personal value of a boolean field', { personal_values: [{ field: 'active', person: 'holder' }] }),
    contract('a personal value whose person-field is an amount', { personal_values: [{ field: 'count', person: 'amount' }] }),
    contract('a personal value whose person-field is a date', { personal_values: [{ field: 'amount', person: 'start_date' }] }),
    contract('a personal value whose person-field is a number', { personal_values: [{ field: 'amount', person: 'count' }] }),
    contract('a personal value whose person-field is an identifier', { personal_values: [{ field: 'amount', person: 'code' }] }),
    contract('a personal value whose person-field is a boolean', { personal_values: [{ field: 'amount', person: 'active' }] }),
    contract('a personal value\'s field twice', { personal_values: [{ field: 'amount', person: 'holder' }, { field: 'amount', person: 'members' }] }),
    contract('a period of two forms', { period: { from: 'start_date', at: 'end_date' } }),
    contract('a period from a field that is no date', { period: { from: 'label' } }),
    contract('a period to a field that is no date', { period: { from: 'start_date', to: 'count' } }),
    contract('a period at a field that is no date', { period: { at: 'amount' } }),
    contract('a period within a field that is no string', { period: { within: 'start_date' } }),
    contract('roles on a period at a date', { period: { at: 'start_date', roles: ['holder'] } }),
    contract('a role field that is no entity and no list', { period: { from: 'start_date', roles: ['holder', 'label'] } }),
    contract('a field that does not say whether a record must state it', { fields: withField(2, { required: undefined }) }),
    contract('a field\'s required that is no boolean', { fields: withField(2, { required: 'yes' }) }),
    contract('a field with a fifth member', { fields: withField(2, { unit: 'x' }) }),
    contract('a default of a string field that is no string', { fields: withField(2, { default: 3 }) }),
    contract('a default of a number field that is no number', { fields: withField(6, { default: '3' }) }),
    contract('a default of a date field that is no date', { fields: withField(3, { default: 'May' }) }),
    contract('a default of a list that holds no strings', { fields: withField(1, { default: [1] }) }),
    contract('a default of an entity field', { fields: withField(0, { default: 'x' }) }),
    contract('a default of an amount field', { fields: withField(5, { default: 'x' }) }),
    contract('a succession outside the two', { succession: 'latest' }),
    contract('a key holding an amount', { unit_key: ['holder', 'amount'] }),
    contract('a key holding a number', { unit_key: ['holder', 'count'] }),
    contract('a key holding a boolean', { unit_key: ['holder', 'active'] }),
    contract('a state keyed by the day it holds from', { unit_key: ['holder', 'start_date'] }),
    contract('a state keyed by the day it holds to', { unit_key: ['holder', 'end_date'] }),
    contract('a state keyed by a list', { unit_key: ['holder', 'members'] }),
    contract('a state with no key', { unit_key: [], subject: [] }),
    contract('a subject outside the key', { subject: [['label'], ['code']] }),
    contract('a key with no subject', { subject: [] }),
    contract('a subject with no key', { ...EACH, unit_key: [], subject: [['holder']] }),
    contract('a subject that is a date', { ...EACH, subject: [['start_date']] }),
    contract('a reference of a state', { reference: 'code' }),
    contract('a reference that is no identifier', { ...EACH, reference: 'label' }),
    contract('a reference inside the key', { ...EACH, unit_key: ['holder', 'code'] }),
    refusedBy('record_types_type_id_chk')('an id of another form', { type_id: 'typ_ABC' }),
    refusedBy('record_types_created_by_chk')('a type a write created with no creator', { origin: 'auto' }),
    refusedBy('record_types_created_by_chk')('a declared type with a creator', { ...CREATOR }),
    refusedBy('record_types_created_by_chk')('a creator of no namespace\'s kind', { origin: 'auto', ...CREATOR, created_by_kind: 'key' }),
    refusedBy('record_types_created_by_chk')('an app\'s id of another form', { origin: 'auto', ...CREATOR, created_by_kind: 'app', created_by: 'app-1', created_by_class: `app_${'a'.repeat(24)}` }),
    refusedBy('record_types_created_by_chk')('an end user\'s namespace of another form', { origin: 'auto', ...CREATOR, created_by_kind: 'app_end_user', created_by: 'user-1' }),
    refusedBy('record_types_created_by_chk')('a creator\'s document of another form', { origin: 'auto', ...CREATOR, created_by_document: 'pdf_1' }),
    refusedBy('record_types_created_by_chk')('a class that is a subject\'s id', { origin: 'auto', ...CREATOR, created_by_class: 'owner-types' }),
    refusedBy('record_types_created_by_chk')('a creator\'s id with no kind', { created_by: 'owner-types' }),
    { what: 'an id another type holds at its version', row: { ...TYPE, type_name: 'other_role', type_id: `typ_${'a'.repeat(24)}` }, first: [{ ...TYPE, type_id: `typ_${'a'.repeat(24)}` }],
        by: 'record_types_id_uq', code: '23505' },
    refusedBy('record_types_type_name_reserved_chk')('the name table_line', { type_name: 'table_line' }),
    refusedBy(NAME_FORMAT)('a name in camel case', { type_name: 'holderRole' }),
    refusedBy(NAME_FORMAT)('a name with a hyphen', { type_name: 'holder-role' }),
    refusedBy(NAME_FORMAT)('a name with a digit first', { type_name: '2nd_role' }),
    refusedBy(NAME_FORMAT)('a name of two characters', { type_name: 'hr' }),
    refusedBy(NAME_FORMAT)('a name of 64 characters', { type_name: `h${'r'.repeat(63)}` }),
    refusedBy(NO_PERSON)('a tag in the description', { description: 'Someone holding a role for [PERSON_0123456789abcdef].' }),
    refusedBy(NO_PERSON)('a key in a field\'s description', { fields: withField(0, { description: `who holds it, ek1_${'a'.repeat(64)}` }) }),
    refusedBy('record_types_version_chk')('version 0', { version: 0 }),
    refusedBy('record_types_origin_chk')('an origin outside the three', { origin: 'seed' }),
    refusedBy('record_types_state_chk')('a state neither open nor closed', { state: 'retired' }),
    refusedBy('record_types_typed_writes_only_chk')('a type of the base vocabulary left to typed writes alone', { origin: 'standard', typed_writes_only: true }),
    refusedBy('record_types_standard_chk')('a standard that is no schema.org type', { standard: 'https://schema.org/Role' }),
    refusedBy('record_types_description_chk')('an empty description', { description: '' }),
    refusedBy('record_types_description_chk')('a description of 2,001 characters', { description: 'd'.repeat(2001) }),
    { what: 'a version taken', row: TYPE, first: [TYPE], by: 'record_types_pk', code: '23505' },
    { what: 'a project no row holds', row: { ...TYPE, project_id: 'prj-types-none' }, by: 'record_types_project_fk', code: '23503' },
];

test('each rule refuses by its own constraint\'s name, and the row it refuses is admitted with that one constraint dropped', async () => {
    // The positive control: the type each case changes one thing of passes every constraint.
    assert.equal(await rolledBack((tx) => refusal(tx.savepoint((sp) => write(sp, TYPE)))), null);
    const seen: string[] = [];
    for (const r of REFUSED) {
        const alone = await rolledBack(async (tx) => {
            for (const row of r.first ?? []) await write(tx, row);
            // Judged before the drop, so that a constraint gone from the schema is red here, by the row it admits.
            assert.deepEqual(await refusal(tx.savepoint((sp) => write(sp, r.row))), { code: r.code, constraint: r.by }, `${r.what}: refused by its own name`);
            // The key and the id's unique index, each with the records' key that leans on it, memories_type_fk and memories_type_id_fk:
            // that one goes too, in a transaction rolled back, and no other constraint has one.
            await tx.unsafe(r.by === 'record_types_id_uq' ? `DROP INDEX core.${r.by} CASCADE`
                : `ALTER TABLE core.record_types DROP CONSTRAINT ${r.by}${r.by === 'record_types_pk' ? ' CASCADE' : ''}`);
            return refusal(tx.savepoint((sp) => write(sp, r.row)));
        });
        assert.equal(alone, null, `${r.what}: admitted with ${r.by} dropped`);
        seen.push(r.by);
    }
    // Every constraint and unique index the catalog holds for the table is refused here by its name, and none is missed.
    const declared = await s.sql<{ name: string }[]>`
        SELECT conname AS name FROM pg_constraint WHERE conrelid = 'core.record_types'::regclass
        UNION SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indrelid = 'core.record_types'::regclass AND i.indisunique`;
    assert.deepEqual([...new Set(seen)].sort(), declared.map((d) => d.name).sort());
    assert.equal(declared.length, 15, 'the key, the foreign key, the id\'s unique index and twelve CHECKs');
});

// ------------------------------------------------------------------------------------------------ NULL

test('NULL is no way around the function: no period and no reference admitted, malformed fields beside them refused, a key and a succession never NULL; seen red with the function STRICT', async () => {
    const plain: Row = { ...TYPE, type_name: 'plain_note', personal_values: [], period: null, reference: null };
    const malformed: Row = { ...plain, type_name: 'malformed_note', fields: withField(2, { type: 'text' }) };
    const out = await rolledBack(async (tx) => {
        const admitted = await refusal(tx.savepoint((sp) => write(sp, plain)));
        const defaulted = await refusal(tx.savepoint((sp) => write(sp, { ...plain, type_name: 'defaulted_note', personal_values: undefined })));
        const stored = [...await tx<{ type_name: string; personal_values: unknown; period: unknown; reference: unknown; common_order: boolean }[]>`
            SELECT type_name, personal_values, period, reference, common_order FROM core.record_types WHERE project_id = ${C} ORDER BY type_name COLLATE "C"`];
        return {
            admitted, defaulted, stored,
            malformed: await refusal(tx.savepoint((sp) => write(sp, malformed))),
            noValues: await refusal(tx.savepoint((sp) => write(sp, { ...plain, type_name: 'no_values', personal_values: null }))),
            noKey: await refusal(tx.savepoint((sp) => write(sp, { ...plain, type_name: 'no_key', unit_key: null }))),
            noSuccession: await refusal(tx.savepoint((sp) => write(sp, { ...plain, type_name: 'no_succession', succession: null }))),
        };
    });
    assert.deepEqual(out, {
        admitted: null,
        defaulted: null,
        stored: [
            { type_name: 'defaulted_note', personal_values: [], period: null, reference: null, common_order: false },
            { type_name: 'plain_note', personal_values: [], period: null, reference: null, common_order: false },
        ],
        malformed: { code: '23514', constraint: CONTRACT },
        noValues: { code: '23502', constraint: null },
        noKey: { code: '23502', constraint: null },
        noSuccession: { code: '23502', constraint: null },
    });
    // Seen red: a STRICT function answers NULL on a NULL argument without reading the others, and a CHECK passes on NULL.
    const strict = await rolledBack(async (tx) => {
        await tx`ALTER FUNCTION core.type_contract_ok(jsonb, jsonb, jsonb, jsonb, text, jsonb, text) STRICT`;
        return refusal(tx.savepoint((sp) => write(sp, malformed)));
    });
    assert.equal(strict, null, 'with the function STRICT, malformed fields beside a NULL period and a NULL reference are admitted');
});

// ------------------------------------------------------------------------------------------------ the erasure

test('the erasure: a project\'s delete takes its catalog and leaves another project\'s; seen red with its key dropped', async () => {
    const erased = await rolledBack(async (tx) => {
        await tx`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${ERASED}, ${OWNER}, 'Types erased')`;
        await install(tx, ERASED);
        await install(tx, B);
        const before = await count(tx, ERASED);
        await tx`DELETE FROM core.projects WHERE project_id = ${ERASED}`;
        return { before, after: await count(tx, ERASED), other: await count(tx, B) };
    });
    assert.deepEqual(erased, { before: 10, after: 0, other: 10 });
    // Seen red: without the project's key, its catalog outlives it.
    const cut = await rolledBack(async (tx) => {
        await tx`ALTER TABLE core.record_types DROP CONSTRAINT record_types_project_fk`;
        await tx`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${ERASED}, ${OWNER}, 'Types erased')`;
        await install(tx, ERASED);
        await tx`DELETE FROM core.projects WHERE project_id = ${ERASED}`;
        return count(tx, ERASED);
    });
    assert.equal(cut, 10, 'with the project\'s key dropped, its types outlive it');
});

// ------------------------------------------------------------------------------------------------ no person

/** Each shape in which a person reaches a type's text: gbtag's four kinds of tag, two near forms its grammar leaves to text, the three keys. */
const SHAPES: Array<[what: string, shape: string]> = [
    ['a person\'s tag', '[PERSON_0123456789abcdef]'],
    ['an organization\'s tag', '[ORGANIZATION_fedcba9876543210]'],
    ['a Tier 3 tag', '[AMOUNT_0123456789abcdef_12]'],
    ['a card\'s tag', '[CARD_*4242]'],
    ['a pending person\'s tag', '[PERSON_PENDING_3]'],
    ['a tag with a note after a colon', '[ADDRESS_1:billing]'],
    ['a bare counter', '[AMOUNT_1]'],
    ['a partial-name lookup key', `ml1_${'0123456789abcdef'.repeat(4)}`],
    ['an erasure key', `ek1_${'a'.repeat(64)}`],
    ['the key of a piece of a name left in clear', `ec1_${'f'.repeat(64)}`],
];

/** Text that is neither, which the CHECK admits: gbtag's own constant, brackets that hold no run of capitals and an underscore, a key short of a character. */
const NEITHER = ['[REDACTED]', '[see section 2]', 'a [Person] or an [ORG]', `ek1_${'a'.repeat(63)}`];

test('the catalog holds no person, by contract: each shape of a tag and of a key refused by the CHECK\'s name, in the description, in a field\'s description, and in the name once its format is dropped', async () => {
    for (const [what, shape] of SHAPES) {
        const places: Array<[string, Row]> = [
            ['the description', { ...TYPE, description: `Someone holding a role: ${shape}.` }],
            ['a field\'s description', { ...TYPE, fields: withField(3, { description: `since ${shape}` }) }],
        ];
        for (const [where, row] of places) {
            const alone = await rolledBack(async (tx) => {
                assert.deepEqual(await refusal(tx.savepoint((sp) => write(sp, row))), { code: '23514', constraint: NO_PERSON }, `${what} in ${where}`);
                await tx.unsafe(`ALTER TABLE core.record_types DROP CONSTRAINT ${NO_PERSON}`);
                return refusal(tx.savepoint((sp) => write(sp, row)));
            });
            assert.equal(alone, null, `${what} in ${where}: admitted with ${NO_PERSON} dropped`);
        }
        // As the name, which its format refuses as well: with the format dropped, the CHECK refuses it alone, and with both it is admitted.
        const named = await rolledBack(async (tx) => {
            const row = { ...TYPE, type_name: shape };
            const both = await refusal(tx.savepoint((sp) => write(sp, row)));
            await tx.unsafe(`ALTER TABLE core.record_types DROP CONSTRAINT ${NAME_FORMAT}`);
            const formatDropped = await refusal(tx.savepoint((sp) => write(sp, row)));
            await tx.unsafe(`ALTER TABLE core.record_types DROP CONSTRAINT ${NO_PERSON}`);
            return { both, formatDropped, bothDropped: await refusal(tx.savepoint((sp) => write(sp, row))) };
        });
        assert.deepEqual(named, {
            both: { code: '23514', constraint: NO_PERSON }, formatDropped: { code: '23514', constraint: NO_PERSON }, bothDropped: null,
        }, `${what} as the name`);
    }
    const admitted = await rolledBack(async (tx) => {
        const out: Array<{ code: string; constraint: string | null } | null> = [];
        for (const [i, text] of NEITHER.entries()) {
            out.push(await refusal(tx.savepoint((sp) => write(sp, { ...TYPE, type_name: `plain_${i}`, description: `Someone holding a role: ${text}.` }))));
            out.push(await refusal(tx.savepoint((sp) => write(sp, { ...TYPE, type_name: `field_${i}`, fields: withField(3, { description: `since ${text}` }) }))));
        }
        return out;
    });
    assert.deepEqual(admitted, new Array(NEITHER.length * 2).fill(null));
});

// ------------------------------------------------------------------------------------------------ the writers' bound

/** Writers of the bound's project: a person's namespace and an app's, then two more for the lesson of one name. */
const writerOf = (kind: 'subject' | 'app', n: string): TypeWriter => (kind === 'subject'
    ? { kind, id: `TEST-writer-${n}`, document: `doc_${n.repeat(32)}`, class: 'person_agent' }
    : { kind, id: `app_${n.repeat(24)}`, document: `doc_${n.repeat(32)}`, class: `app_${n.repeat(24)}` });
const [X, Y, P, Q] = [writerOf('subject', 'a'), writerOf('app', 'b'), writerOf('subject', 'c'), writerOf('app', 'd')];

/** A type a schema step created, of one field. */
const created = (typeName: string): TypeContract => ({
    typeName, version: 1, origin: 'auto', standard: null, description: `TEST The type ${typeName}.`,
    fields: [{ name: 'label', type: 'string', description: 'TEST its label', required: false }], unitKey: [], personalValues: [], period: null,
    succession: 'each', subject: [], reference: null, commonOrder: false,
});
const named = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => created(`${prefix}_${i + 1}`));

/** `work` in a stage's transaction on a project, the bound's by default, as runStage hands one to a stage: its insertTypes needs the project alone. */
const inStage = <T>(work: (stage: StageTransaction) => Promise<T>, projectId = BOUND): Promise<T> =>
    s.db.transaction(async (tx) => work(new StageTransaction(tx, { projectId } as StageJob, () => new Date())));

/** A gate a transaction waits at until the lesson opens it, and the sign it reached it. */
function gate() {
    let open!: () => void;
    let reach!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    const reached = new Promise<void>((resolve) => { reach = resolve; });
    return { open: () => open(), reached, at: async () => { reach(); await opened; } };
}

/** Whether a backend of this database waits, within five seconds, on a lock of `locktype`: a writer's lock, or a row's transaction. */
async function waitsOn(locktype: 'advisory' | 'transactionid'): Promise<boolean> {
    for (let tries = 0; tries < 100; tries++) {
        if ((await heldWaiters(s.sql, s.name)).some((w) => w.locktype === locktype)) return true;
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
}

/** The types of the bound's project by their creator: a writer's own, and the base vocabulary's, which have none. */
async function creators(): Promise<Record<string, number>> {
    const rows = await s.sql<{ by: string; n: number }[]>`SELECT COALESCE(created_by, 'none') AS by, count(*)::int AS n FROM core.record_types
        WHERE project_id = ${BOUND} GROUP BY 1`;
    return Object.fromEntries(rows.map((row) => [row.by, row.n]));
}

// A writer's two stages at once, each creating types it read room for: the second waits on the writer's lock while the first holds it,
// then finds the bound reached, the room left admitting one of its four, the others handed back as past it; another writer's stage never
// waits, and neither its types nor the base vocabulary count. @lesson -- red with the lock out of insertTypes (documentStages.ts): the
// second never waited and the writer passed its bound; red with the lock's key of the project alone (catalogLock): the other writer waited;
// red with every creator's types counted (insertTypes, mine): no room.
test('a writer\'s creations queue on its lock and never pass its bound, those past it handed back as such; another writer\'s never wait; neither the base vocabulary nor another writer\'s types count', async () => {
    await inStage((stage) => stage.insertTypes([], named('test_x_own', TYPES_A_WRITER_CREATES - 5), X));
    const first = gate();
    const one = inStage(async (stage) => {
        const { inserted } = await stage.insertTypes(BASE_VOCABULARY, named('test_x_one', 4), X);
        await first.at();
        return inserted.length;
    });
    await first.reached;
    const two = inStage((stage) => stage.insertTypes([], named('test_x_two', 4), X)).then((written) => [written.inserted.length, written.bound.length, written.taken.length]);
    try {
        assert.equal(await waitsOn('advisory'), true, 'the writer\'s second stage waits on its lock');
        const other = await within(inStage(async (stage) => (await stage.insertTypes([], named('test_y', 4), Y)).inserted).catch((error: unknown) => error), 2_000, 'waited');
        assert.equal(Array.isArray(other) ? other.length : other, 4, 'another writer created its four while the lock was held');
    } finally {
        first.open();
    }
    assert.equal(await one.catch((error: unknown) => error), 14, 'the first: the ten base types it seeded and its four');
    assert.deepEqual(await two, [1, 3, 0], 'the second, once the first committed: its writer\'s nineteen, one admitted of four, three past the bound');
    const creating = (writer: TypeWriter, prefix: string) => inStage((stage) => stage.insertTypes([], named(prefix, 1), writer))
        .then((written) => [written.inserted.length, written.bound.length]);
    assert.deepEqual(await creating(X, 'test_x_three'), [0, 1], 'past the bound, none');
    assert.deepEqual(await creating(Y, 'test_y_more'), [1, 0], 'the other writer\'s room its own');
    assert.deepEqual(await creators(), { [X.id]: TYPES_A_WRITER_CREATES, [Y.id]: 5, none: 10 });
});

// Two writers creating one name at once: the second's insert waits on the first's row of the name -- the table's unique index, no
// lock --, and hands it back as taken once the first commits; once the first rolls back, it creates the type.
// @lesson -- red with a created type not handed back taken as inserted (documentStages.ts, insertTypes): the second stage went on.
test('two writers creating one name: the second waits on the first\'s row of it, hands the name back as taken once the first commits; once the first rolls back, it creates it', async () => {
    for (const [ending, name, expected] of [['commits', 'test_shared_a', 'taken'], ['rolls back', 'test_shared_b', 1]] as const) {
        const first = gate();
        const one = inStage(async (stage) => {
            await stage.insertTypes([], [created(name)], P);
            await first.at();
            if (ending === 'rolls back') throw new RolledBack();
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
        await first.reached;
        const two = inStage((stage) => stage.insertTypes([], [created(name)], Q))
            .then((written) => (written.taken.includes(name) ? 'taken' : written.inserted.length), (error: unknown) => error);
        try {
            assert.equal(await waitsOn('transactionid'), true, `the second waits on the first's row (${ending})`);
        } finally {
            first.open();
        }
        await one;
        assert.equal(await two, expected, ending);
    }
    const [{ by }] = await s.sql<{ by: string[] }[]>`SELECT pg_catalog.array_agg(created_by ORDER BY type_name) AS by FROM core.record_types
        WHERE project_id = ${BOUND} AND type_name LIKE 'test_shared_%'`;
    assert.deepEqual(by, [P.id, Q.id], 'each name its one creator');
});

// A writer with room for one creating a name another writer holds and a name of its own: the held one is handed back taken and spends
// no room, the other created. @lesson -- red with the insert's admission reading no name held (documentStages.ts, insertTypes, `named`):
// the held name took the room, the writer's own handed back past the bound.
test('a name another writer holds is handed back taken and spends none of the writer\'s room, which a name of its own takes', async () => {
    const R = { kind: 'subject', id: 'writer-room-one', document: `doc_${'9'.repeat(32)}`, class: 'person' } as const;
    await inStage((stage) => stage.insertTypes([], named('test_room_own', TYPES_A_WRITER_CREATES - 1), R));
    await inStage((stage) => stage.insertTypes([], [created('test_room_held')], P));
    const written = await inStage((stage) => stage.insertTypes([], [created('test_room_held'), created('test_room_fresh')], R));
    assert.deepEqual([written.inserted.map((t) => t.typeName), written.taken, written.bound], [['test_room_fresh'], ['test_room_held'], []]);
});

// A stage seeds the base vocabulary its catalog read lacked; meanwhile another stage seeded one of its types: that base type is left as it is,
// the others seeded. @lesson -- red with a seeded name's row written again where the base type stands (documentStages.ts, insertTypes, ON
// CONFLICT): the stage refused, or the base type written twice.
test('a stage\'s seeding leaves a base type another stage seeded as it is, and seeds the others', async () => {
    const EVENT = BASE_VOCABULARY.find((t) => t.typeName === 'event')!;
    await write(s.sql, rowOf(SEEDED, EVENT));
    const written = await inStage((stage) => stage.insertTypes(BASE_VOCABULARY, [], X), SEEDED);
    assert.deepEqual([written.inserted.length, written.taken, written.bound], [9, [], []], 'the base event stored: the nine others seeded');
    assert.equal(await count(s.sql, SEEDED), 10, 'the ten base types, each once');
});

/** The rule's vectors (catalog/contract-vectors.json): each argument SQL's NULL or a JSON value. */
const VECTORS = JSON.parse(readFileSync(join(import.meta.dirname, '../catalog/contract-vectors.json'), 'utf8')) as
    Array<{ readonly args: Readonly<Record<ContractPart, 'NULL' | { readonly json: unknown }>> }>;

/** A seeded draw, the same contracts every run: mulberry32. */
function draws(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// The rule's two renderings on contracts no vector holds: each argument drawn from another vector's, the base types among them; each read
// by the function, in one statement, and by the validator. @lesson -- red with a check of one rendering changed alone (tools/ddl/contract.ts):
// the contracts that check decides, admitted by one and refused by the other.
test('core.type_contract_ok and the validator, rendered of one rule, answer alike on 4,000 contracts drawn of the vectors\' arguments and the base types\'', async () => {
    const draw = draws(96);
    const pools = CONTRACT_ARGUMENTS.map((a) => [
        ...VECTORS.map((v) => v.args[a.name]),
        ...BASE_VOCABULARY.map((t) => {
            const value = ({ fields: t.fields, unit_key: t.unitKey, personal_values: t.personalValues, period: t.period, succession: t.succession, subject: t.subject, reference: t.reference })[a.name];
            return value === null ? 'NULL' as const : { json: value };
        }),
    ]);
    const contracts = Array.from({ length: 4_000 }, () => pools.map((pool) => pool[Math.floor(draw() * pool.length)]!));
    // Each argument as the statement reads it: SQL's NULL a JSON null; a document its JSON as a text, cast; a text itself.
    const rows = contracts.map((c, n) => ({ n, ...Object.fromEntries(CONTRACT_ARGUMENTS.map((a, k) => {
        const given = c[k]!;
        return [a.name, given === 'NULL' ? null : a.sql === 'jsonb' ? JSON.stringify(given.json) : given.json];
    })) }));
    const answers = await s.sql<Array<{ n: number; ok: boolean | null }>>`SELECT x.n, core.type_contract_ok(x.fields::jsonb, x.unit_key::jsonb, x.personal_values::jsonb,
        x.period::jsonb, x.succession, x.subject::jsonb, x.reference) AS ok
        FROM jsonb_to_recordset((${JSON.stringify(rows)}::text)::jsonb) AS x(n int, fields text, unit_key text, personal_values text, period text, succession text, subject text, reference text)
        ORDER BY x.n`;
    const apart = answers.flatMap((row) => {
        const c = contracts[row.n]!;
        const fault = contractFault(...(c.map((given) => (given === 'NULL' ? undefined : given.json)) as [unknown, unknown, unknown, unknown, unknown, unknown, unknown]));
        return row.ok === (fault === null) ? [] : [`${row.n}: the function ${String(row.ok)}, the validator ${String(fault)}`];
    });
    assert.equal(answers.length, contracts.length);
    assert.deepEqual(apart, []);
    const admitted = answers.filter((row) => row.ok).length;
    assert.ok(admitted > 20 && admitted < contracts.length - 20, `the control: ${admitted} admitted of ${contracts.length}, both answers drawn`);
});
