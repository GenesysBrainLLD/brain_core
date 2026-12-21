// The rule of a type's contract, written once, as data: ./tools/emit-ddl renders it as core.type_contract_ok
// (services/core/db/type_contract_ok.sql), which record_types_contract_chk calls, and as the validator the schema step holds a proposal
// to before the masker (./contractFault.ts), each a file gate 15 holds to its rendering (tools/ddl/contract.ts). Its vectors are one
// set for both, ./contract-vectors.json, each argument SQL's NULL or a JSON value: tools/db/type-contract.sql calls the function on
// each, ./contractRule.test.ts the validator. The language is the rule's: checks of a JSON document's shape and of the names a
// contract's documents read, the lists of names it keeps, a loop over a list; never NULL, false where SQL would read NULL.

import { FIELD_TYPES, PERIOD_FORMS, PERIOD_ROLES, SUCCESSIONS } from './typeContract.ts';

/** A document or a member of a type's contract, by the name a refusal gives it. */
export type ContractPart = 'fields' | 'unit_key' | 'personal_values' | 'period' | 'succession' | 'subject' | 'reference';

/** The function's arguments, in its order: each a document, jsonb, or a member, text. */
export const CONTRACT_ARGUMENTS = [
    { name: 'fields', sql: 'jsonb' }, { name: 'unit_key', sql: 'jsonb' }, { name: 'personal_values', sql: 'jsonb' }, { name: 'period', sql: 'jsonb' },
    { name: 'succession', sql: 'text' }, { name: 'subject', sql: 'jsonb' }, { name: 'reference', sql: 'text' },
] as const satisfies ReadonlyArray<{ readonly name: ContractPart; readonly sql: 'jsonb' | 'text' }>;

/**
 * The lists of texts the rule keeps, each from empty: the fields' names and types, the days a period names, the field whose words name
 * it, the key's names, those seen.
 */
export type TextList = 'field_names' | 'field_types' | 'days' | 'period_words' | 'key_names' | 'seen';

/**
 * A value: an argument; a list's element, by its loop's name; an object's member; the element of a list at the place of a text in
 * another -- a field's type by its name --; a list of lists kept, the groups.
 */
export type RuleValue =
    | { readonly arg: ContractPart }
    | { readonly item: string }
    | { readonly member: string; readonly of: RuleValue }
    | { readonly at: RuleValue; readonly in: TextList; readonly take: TextList };

/** A check of the values, true or false, never unknown; a text one false where its value is no string. */
export type RuleCheck =
    | { readonly isNull: RuleValue }
    | { readonly json: 'array' | 'object' | 'string' | 'number' | 'boolean'; readonly of: RuleValue }
    | { readonly numberHeld: RuleValue }
    /** A date as a date field writes it: a year from 0001, a month of it, or a day of that month (packages/masker-wire, typed.ts, dateHolds). */
    | { readonly dateHeld: RuleValue }
    | { readonly length: RuleValue; readonly from: number; readonly to?: number }
    | { readonly keys: RuleValue; readonly required: readonly string[]; readonly allowed: readonly string[] }
    | { readonly hasKey: string; readonly of: RuleValue }
    | { readonly oneKeyOf: readonly string[]; readonly of: RuleValue }
    | { readonly matches: string; readonly of: RuleValue }
    | { readonly among: readonly string[]; readonly of: RuleValue }
    | { readonly erasable: readonly [number, number]; readonly of: RuleValue }
    | { readonly inList: TextList; readonly of: RuleValue }
    | { readonly emptyList: TextList }
    | { readonly same: readonly [RuleValue, RuleValue] }
    | { readonly not: RuleCheck }
    | { readonly all: readonly RuleCheck[] }
    | { readonly any: readonly RuleCheck[] };

/**
 * A step: a check the contract fails without; a failure; steps where a check holds; steps for each element of a list; a text kept in a
 * list; a list emptied; a list of texts neither holding a group kept nor held by one, then kept among the groups.
 */
export type RuleStep =
    | { readonly require: RuleCheck }
    | { readonly fail: true }
    | { readonly when: RuleCheck; readonly then: readonly RuleStep[] }
    | { readonly each: RuleValue; readonly as: string; readonly do: readonly RuleStep[] }
    | { readonly add: RuleValue; readonly to: TextList }
    | { readonly empty: TextList }
    | { readonly apartFromGroups: RuleValue };

const arg = (name: ContractPart): RuleValue => ({ arg: name });
const item = (name: string): RuleValue => ({ item: name });
const member = (of: RuleValue, name: string): RuleValue => ({ member: name, of });
/** The type of the field a text names: field_types at its place among field_names. */
const typeOf = (name: RuleValue): RuleValue => ({ at: name, in: 'field_names', take: 'field_types' });
const never = (check: RuleCheck): RuleStep => ({ require: { not: check } });

/** A field's name: snake case, 1 to 63 characters. */
const FIELD_NAME = '^[a-z][a-z0-9_]{0,62}$';
/** The bounds of a text a contract holds, by the erasure's measure: a description, a default and a list default's element; the list's elements. */
const TEXT: readonly [number, number] = [1, 500];
const MOST_FIELDS = 64;

const field = item('field');
const fallback = member(field, 'default');
const typed = (types: readonly string[]): RuleCheck => ({ among: types, of: member(field, 'type') });

/** The rule, part by part, each refused by its name at the first of its steps that fails, the parts in the function's order. */
export const CONTRACT_RULE: ReadonlyArray<{ readonly part: ContractPart; readonly steps: readonly RuleStep[] }> = [
    {
        // The fields: 1 to 64 objects of a name, a type, a description and whether a record must state it, and perhaps a default; the name
        // in snake case and no two alike; the type one of the eight; the description of 1 to 500 code points, [REDACTED] one; the default of
        // its type's JSON kind, none for an entity or an amount, a write's own value.
        part: 'fields',
        steps: [
            { require: { length: arg('fields'), from: 1, to: MOST_FIELDS } },
            {
                each: arg('fields'), as: 'field', do: [
                    { require: { keys: field, required: ['name', 'type', 'description', 'required'], allowed: ['name', 'type', 'description', 'required', 'default'] } },
                    { require: { json: 'boolean', of: member(field, 'required') } },
                    { require: { matches: FIELD_NAME, of: member(field, 'name') } },
                    never({ inList: 'field_names', of: member(field, 'name') }),
                    { require: { among: FIELD_TYPES, of: member(field, 'type') } },
                    { require: { erasable: TEXT, of: member(field, 'description') } },
                    {
                        when: { hasKey: 'default', of: field }, then: [
                            { when: typed(['string', 'identifier']), then: [{ require: { erasable: TEXT, of: fallback } }] },
                            { when: typed(['date']), then: [{ require: { dateHeld: fallback } }] },
                            { when: typed(['number']), then: [{ require: { numberHeld: fallback } }] },
                            { when: typed(['boolean']), then: [{ require: { json: 'boolean', of: fallback } }] },
                            {
                                when: typed(['list']), then: [
                                    { require: { length: fallback, from: 0, to: MOST_FIELDS } },
                                    { each: fallback, as: 'listed', do: [{ require: { erasable: TEXT, of: item('listed') } }] },
                                ],
                            },
                            { when: typed(['entity', 'amount']), then: [{ fail: true }] },
                        ],
                    },
                    { add: member(field, 'name'), to: 'field_names' },
                    { add: member(field, 'type'), to: 'field_types' },
                ],
            },
        ],
    },
    {
        // The personal values: objects of exactly a field and a person, each a field's name, the two apart; the field each once, of type
        // amount, date, string or number; the person of type entity, list or string.
        part: 'personal_values',
        steps: [
            { require: { json: 'array', of: arg('personal_values') } },
            { empty: 'seen' },
            {
                each: arg('personal_values'), as: 'personal', do: [
                    { require: { keys: item('personal'), required: ['field', 'person'], allowed: ['field', 'person'] } },
                    { require: { all: [{ inList: 'field_names', of: member(item('personal'), 'field') }, { inList: 'field_names', of: member(item('personal'), 'person') }] } },
                    never({ same: [member(item('personal'), 'field'), member(item('personal'), 'person')] }),
                    never({ inList: 'seen', of: member(item('personal'), 'field') }),
                    { require: { among: ['amount', 'date', 'string', 'number'], of: typeOf(member(item('personal'), 'field')) } },
                    { require: { among: ['entity', 'list', 'string'], of: typeOf(member(item('personal'), 'person')) } },
                    { add: member(item('personal'), 'field'), to: 'seen' },
                ],
            },
        ],
    },
    {
        // The period: NULL, none; or one form -- from, and perhaps to; within; at; by, a deadline, a value of the record and never when it
        // holds -- with nothing else but roles, which only from and within carry; each bound a field of the type its place fixes, a date but
        // for within's string; from and to two; the roles a non-empty list of distinct entity or list fields. Its from, to, at and by are the
        // days it names, which the key's rule reads; within's words, no subject.
        part: 'period',
        steps: [
            {
                when: { not: { isNull: arg('period') } }, then: [
                    { require: { keys: arg('period'), required: [], allowed: [...PERIOD_FORMS, 'to', PERIOD_ROLES] } },
                    { require: { oneKeyOf: PERIOD_FORMS, of: arg('period') } },
                    never({ all: [{ hasKey: 'to', of: arg('period') }, { not: { hasKey: 'from', of: arg('period') } }] }),
                    never({ all: [{ hasKey: PERIOD_ROLES, of: arg('period') }, { not: { any: [{ hasKey: 'from', of: arg('period') }, { hasKey: 'within', of: arg('period') }] } }] }),
                    ...([...PERIOD_FORMS, 'to'] as const).map((bound): RuleStep => ({
                        when: { hasKey: bound, of: arg('period') }, then: [
                            { require: { inList: 'field_names', of: member(arg('period'), bound) } },
                            { require: { among: [bound === 'within' ? 'string' : 'date'], of: typeOf(member(arg('period'), bound)) } },
                            { add: member(arg('period'), bound), to: bound === 'within' ? 'period_words' : 'days' },
                        ],
                    })),
                    never({ same: [member(arg('period'), 'from'), member(arg('period'), 'to')] }),
                    {
                        when: { hasKey: PERIOD_ROLES, of: arg('period') }, then: [
                            { require: { length: member(arg('period'), PERIOD_ROLES), from: 1 } },
                            { empty: 'seen' },
                            {
                                each: member(arg('period'), PERIOD_ROLES), as: 'role', do: [
                                    { require: { inList: 'field_names', of: item('role') } },
                                    { require: { among: ['entity', 'list'], of: typeOf(item('role')) } },
                                    never({ inList: 'seen', of: item('role') }),
                                    { add: item('role'), to: 'seen' },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
    },
    // The succession: a state holds one value at a time, a later one replacing it; each record of `each` is an occurrence of its own.
    { part: 'succession', steps: [{ require: { among: SUCCESSIONS, of: arg('succession') } }] },
    {
        // The unit's key: exactly the fields it names, each once, [] no unit; never a value that changes -- an amount, a number, a boolean,
        // and for a state its period's days, when its value holds or is due by, and a list, whose values held together are a unit each --;
        // a state has one.
        part: 'unit_key',
        steps: [
            { require: { json: 'array', of: arg('unit_key') } },
            {
                each: arg('unit_key'), as: 'key_field', do: [
                    { require: { inList: 'field_names', of: item('key_field') } },
                    never({ inList: 'key_names', of: item('key_field') }),
                    never({ among: ['amount', 'number', 'boolean'], of: typeOf(item('key_field')) }),
                    {
                        when: { among: ['state'], of: arg('succession') }, then: [
                            never({ among: ['list'], of: typeOf(item('key_field')) }),
                            never({ inList: 'days', of: item('key_field') }),
                        ],
                    },
                    { add: item('key_field'), to: 'key_names' },
                ],
            },
            { when: { among: ['state'], of: arg('succession') }, then: [never({ emptyList: 'key_names' })] },
        ],
    },
    {
        // The subject: groups of the key's fields, each whole enough, every field of a group needed: a group the key's fields of a type that
        // names a thing, never one the period reads, each once, holding no other group nor held by one; a key has one group at least, no key none.
        part: 'subject',
        steps: [
            { require: { any: [{ all: [{ length: arg('subject'), from: 0, to: 0 }, { emptyList: 'key_names' }] }, { all: [{ length: arg('subject'), from: 1 }, { not: { emptyList: 'key_names' } }] }] } },
            {
                each: arg('subject'), as: 'subject_group', do: [
                    { require: { length: item('subject_group'), from: 1 } },
                    { empty: 'seen' },
                    {
                        each: item('subject_group'), as: 'group_field', do: [
                            { require: { inList: 'key_names', of: item('group_field') } },
                            never({ inList: 'seen', of: item('group_field') }),
                            { require: { among: ['entity', 'list', 'string', 'identifier'], of: typeOf(item('group_field')) } },
                            never({ inList: 'period_words', of: item('group_field') }),
                            { add: item('group_field'), to: 'seen' },
                        ],
                    },
                    { apartFromGroups: item('subject_group') },
                ],
            },
        ],
    },
    {
        // An occurrence's own identifier, its reference: NULL, none; or an identifier field outside the key, which joins it where a record states it.
        part: 'reference',
        steps: [
            {
                when: { not: { isNull: arg('reference') } }, then: [
                    { require: { among: ['each'], of: arg('succession') } },
                    { require: { inList: 'field_names', of: arg('reference') } },
                    { require: { among: ['identifier'], of: typeOf(arg('reference')) } },
                    never({ inList: 'key_names', of: arg('reference') }),
                ],
            },
        ],
    },
];
