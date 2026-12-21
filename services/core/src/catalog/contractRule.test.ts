// The rule of a type's contract, one description rendered twice (./contractRule.ts, tools/ddl/contract.ts): its TypeScript validator held
// to the rule's vectors, the one set tools/db/type-contract.sql holds core.type_contract_ok to, a JSON null and SQL's NULL apart in them;
// the base vocabulary admitted, its requirement's deadline by; and a value of no text where the function takes text, which no SQL argument
// can be, the validator's alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contractFault } from './contractFault.ts';
import { CONTRACT_ARGUMENTS, CONTRACT_RULE, type ContractPart, type RuleStep } from './contractRule.ts';
import { BASE_VOCABULARY } from './typeContract.ts';

type Vector = { readonly what: string; readonly args: Readonly<Record<ContractPart, 'NULL' | { readonly json: unknown }>>; readonly fault: ContractPart | null };
const VECTORS = JSON.parse(readFileSync(join(import.meta.dirname, 'contract-vectors.json'), 'utf8')) as Vector[];

/** A vector's arguments in the function's order, SQL's NULL undefined. */
const argumentsOf = (v: Vector) => CONTRACT_ARGUMENTS.map((a) => { const given = v.args[a.name]; return given === 'NULL' ? undefined : given.json; }) as
    [unknown, unknown, unknown, unknown, unknown, unknown, unknown];

// @lesson -- a rule kept twice by hand, the function's and the validator's, admits in one what the other refuses: a proposal the step keeps
// fails the stage's insert, or one the function admits is never sent. Red with any check of the validator's rendering changed alone
// (tools/ddl/contract.ts): the vectors of that check. And a deadline read as when its record holds, no form telling it from a point: red
// with by out of the rule's forms (contractRule.ts), of no date field, beside to or roles, or out of its days: the deadline's vectors.
test('the validator answers each of the rule\'s vectors as the vector says, the part it refuses first or none, a period\'s JSON null refused and its SQL NULL none', () => {
    assert.ok(VECTORS.length >= 333, `the control: ${VECTORS.length} vectors read`);
    const wrong = VECTORS.flatMap((v) => {
        const got = contractFault(...argumentsOf(v));
        return got === v.fault ? [] : [`${v.what}: ${String(got)}, where it is ${String(v.fault)}`];
    });
    assert.deepEqual(wrong, []);
    const named = (what: string) => VECTORS.find((v) => v.what === what)!;
    assert.deepEqual([named('occurrences of the fields alone, each standing alone').args.period, named('a period JSON\'s null').args.period], ['NULL', { json: null }]);
    assert.deepEqual([named('occurrences of the fields alone, each standing alone').fault, named('a period JSON\'s null').fault], [null, 'period']);
});

test('the ten base types are one contract each, their period and reference none where null', () => {
    for (const t of BASE_VOCABULARY) assert.equal(contractFault(t.fields, t.unitKey, t.personalValues, t.period ?? undefined, t.succession, t.subject, t.reference ?? undefined), null, t.typeName);
});

// @lesson -- a requirement's deadline read as the day it starts to hold: a rule stated on 2 March, due by 1 April, read as holding from
// April. Red with the base requirement's period its deadline at (base-vocabulary.json), as a fact's as of is.
test('the base requirement\'s deadline is a value of it, its period by, where a fact\'s as of, the day it holds, is its period at', () => {
    const periodOf = (name: string) => BASE_VOCABULARY.find((t) => t.typeName === name)?.period;
    assert.deepEqual([periodOf('requirement'), periodOf('organization_fact')], [{ by: 'deadline' }, { at: 'as_of' }]);
});

// A succession or a reference no text, which a model's answer may hold and no SQL argument of text can: refused by the validator, never
// sent. @lesson -- red with a text check passing a value of no string (tools/ddl/contract.ts, tsOnText): both numbers admitted.
test('a value of no text where the function takes text is refused by the validator', () => {
    const t = BASE_VOCABULARY.find((one) => one.typeName === 'agreement')!;
    assert.equal(contractFault(t.fields, t.unitKey, t.personalValues, t.period, 1, t.subject, t.reference), 'succession');
    assert.equal(contractFault(t.fields, t.unitKey, t.personalValues, t.period, t.succession, t.subject, 3), 'reference');
    assert.equal(contractFault(t.fields, t.unitKey, t.personalValues, t.period, t.succession, t.subject, t.reference), null, 'the control');
});

/** The types the rule's steps refuse a value of, by its field's type, at any depth: a `not` of a field's type among a list. */
const refusedTypes = (steps: readonly RuleStep[]): string[] => steps.flatMap((step): string[] => {
    if ('require' in step) {
        const check = step.require;
        return 'not' in check && 'among' in check.not && 'at' in check.not.of && check.not.of.take === 'field_types' ? [...check.not.among] : [];
    }
    return 'when' in step ? refusedTypes(step.then) : 'each' in step ? refusedTypes(step.do) : [];
});

// @lesson -- red with the surface's description of a type's unit key naming none of the types a key may not have (packages/surface, the
// type's schemas): a writer declaring a key of a number field learns it only from the refusal.
test('@lesson the surface\'s description of a type\'s unitKey names every type the rule refuses a key\'s field, as emitted', () => {
    const emitted = JSON.parse(readFileSync(join(import.meta.dirname, '../../../../packages/surface/emitted/openapi-core.json'), 'utf8')) as {
        components: { schemas: Record<string, { properties: Record<string, { description?: string }> }> };
    };
    const description = emitted.components.schemas.TypeDeclaration!.properties.unitKey!.description ?? '';
    const refused = refusedTypes(CONTRACT_RULE.find((part) => part.part === 'unit_key')!.steps);
    assert.deepEqual(refused, ['amount', 'number', 'boolean', 'list'], 'the control: the types the rule refuses a key\'s field, read off it');
    assert.deepEqual(refused.filter((type) => !new RegExp(`\\b${type}\\b`, 'u').test(description)), [], `each named: ${description}`);
});

