// What each part of a type's contract requires, in the words a refusal of it carries (./contractWords.ts), made from the rule's one
// description: every name a part's checks hold said in its words, and every part's words whole; the words of a number, a date and a text's
// length held to the predicates the rule's validator calls, on both sides of each bound they name; and the walk on other rules -- an
// object's members, a run of cases, a name with its type --, each form it holds no words for thrown where the words are made.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUMBER_LEAST, NUMBER_MOST } from '../../../../packages/masker-wire/src/typed.ts';
import { REDACTED_PLACEHOLDER } from '../schema/columns.ts';
import { contractFault } from './contractFault.ts';
import { CONTRACT_RULE, type ContractPart, type RuleCheck, type RuleStep, type RuleValue } from './contractRule.ts';

/** The words' module, loaded here so that each lesson asserts its load: the rule's words are made there, and a form with none throws. */
const loaded = await import('./contractWords.ts').then((module) => ({ module }), (failure: unknown) => ({ failure }));
const wording = (): typeof import('./contractWords.ts') => ('module' in loaded ? loaded.module : assert.fail(`the contract's words, made at load: ${String(loaded.failure)}`));

/** The names a check holds -- a list's members, an object's keys, a pattern --, at any depth. */
const namesOf = (check: RuleCheck): string[] => ('among' in check ? [...check.among] : 'keys' in check ? [...check.required, ...check.allowed]
    : 'oneKeyOf' in check ? [...check.oneKeyOf] : 'hasKey' in check ? [check.hasKey] : 'matches' in check ? [check.matches]
        : 'not' in check ? namesOf(check.not) : 'all' in check ? check.all.flatMap(namesOf) : 'any' in check ? check.any.flatMap(namesOf) : []);

/** The names a part's steps hold, at any depth. */
const stepNames = (steps: readonly RuleStep[]): string[] => steps.flatMap((step) => ('require' in step ? namesOf(step.require)
    : 'when' in step ? [...namesOf(step.when), ...stepNames(step.then)] : 'each' in step ? stepNames(step.do) : []));

/** Every part's words, as the rule's checks say them: written here, never computed by a second renderer, so that a change shows as the part it turns. */
const WORDS: Readonly<Record<ContractPart, string>> = {
    fields: 'fields: 1 to 64; each field {name: matching ^[a-z][a-z0-9_]{0,62}$, named once; type: string, number, date, entity, amount, identifier, boolean or list; description: 1 to 500 code points, [REDACTED] as one; required: true or false; default?: type (string or identifier: 1 to 500 code points; date: YYYY, YYYY-MM or YYYY-MM-DD from 0001; number: 0 or of magnitude 0.000001 to 9007199254740991; boolean: true or false; list: (0 to 64, each element 1 to 500 code points); entity or amount: never)}',
    personal_values: 'personalValues: a list; each personal value ({field, person}, field a field\'s name and person a field\'s name, field and person apart, field named once, field of type amount, date, string or number, person of type entity, list or string)',
    period: 'period: where given, ({from?, within?, at?, by?, to?, roles?}, with exactly one of from, within, at or by, to only with from, roles only with from or within, with from: a date field, with within: a string field, with at: a date field, with by: a date field, with to: a date field, from and to apart, with roles: (not empty, each role (an entity or list field, named once)))',
    succession: 'succession: state or each',
    unit_key: 'unitKey: a list; each field (a field\'s name, named once, of no type amount, number or boolean, succession state: (of no type list, not a day the period names)); succession state: not empty',
    subject: 'subject: (empty and no key) or (not empty and a key); each group (not empty, each field (a field of the key, named once, of type entity, list, string or identifier, not the period\'s within), holding no group before it, nor held by one)',
    reference: 'reference: where given, (succession each, an identifier field, not a field of the key)',
};

// @lesson -- red with a part's words that leave out a name its checks hold, or say a check other than the rule holds it (contractWords.ts):
// a refused type as admitted, a list read whole as one filled, a member's checks under another, a name and its type apart, a group's clause out.
test('@lesson every part\'s words name each name its checks hold, by the member a declaration holds the part in; each part\'s words whole, as the rule holds each check', () => {
    assert.equal(CONTRACT_RULE.length, Object.keys(wording().PART_MEMBERS).length, 'the control: every part of the rule has its member');
    for (const { part, steps } of CONTRACT_RULE) {
        const words = wording().partRequires(part);
        assert.ok(words.startsWith(`${wording().PART_MEMBERS[part]}: `), `${part}: by its member: ${words}`);
        const names = stepNames(steps);
        assert.ok(names.length > 0, `${part}: the control, names read off its checks`);
        assert.deepEqual(names.filter((name) => !words.includes(name)), [], `${part}: each name its checks hold said: ${words}`);
    }
    for (const { part } of CONTRACT_RULE) assert.equal(wording().partRequires(part), WORDS[part], `${part}'s words whole`);
    assert.throws(() => wording().partRequires('no_part' as ContractPart), TypeError);
});

/** A contract of one field, as the validator reads it: the part it refuses first, or null where it holds. */
const faultOf = (field: Readonly<Record<string, unknown>>) => contractFault([{ name: 'held', description: 'What is held.', required: false, ...field }], [], [], undefined, 'each', [], undefined);

/** The double next to a positive `value`, above it or below it: its binary64 neighbour. */
function neighbour(value: number, way: 1 | -1): number {
    const bits = new DataView(new ArrayBuffer(8));
    bits.setFloat64(0, value);
    bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(way));
    return bits.getFloat64(0);
}

// @lesson -- red with a number default's words other than the rule's (contractWords.ts, NUMBER_WORDS): "a number", which 1e-7 and 1e16
// are and the rule refuses, bounds not numberDigits's own constants, or the upper bound said where the lower is.
test("@lesson a number default's words say 0 or a magnitude from NUMBER_LEAST to NUMBER_MOST, read off the two constants: the rule admits each value they say, either sign, and refuses one a double past either bound", () => {
    const words = wording().partRequires('fields');
    const said = /number: 0 or of magnitude (\S+) to (\S+?)[;)]/u.exec(words);
    assert.ok(said !== null, `a number's words: ${words}`);
    const [least, most] = [Number(said[1]), Number(said[2])];
    assert.deepEqual([least, most], [NUMBER_LEAST, NUMBER_MOST], 'the lower bound, then the upper, the two constants');
    const number = (value: unknown) => faultOf({ type: 'number', default: value });
    for (const held of [0, -0, least, -least, 1e-6, most, -most, 250.5]) assert.equal(number(held), null, `${held} admitted`);
    const past = [neighbour(least, -1), -neighbour(least, -1), 9.99e-7, 1e-7, neighbour(most, 1), -neighbour(most, 1), 1e16, String(least)];
    assert.deepEqual(past.slice(4, 5), [most + 1], "the control: the double past the upper bound, 2^53");
    for (const value of past) assert.equal(number(value), 'fields', `${value} refused`);
});

// @lesson -- red with a text's length said in characters a writer counts otherwise (contractWords.ts, measured): 500 [REDACTED], 5,000
// characters, admitted and 501 letters refused; or the measure said nowhere, or at each length.
test("@lesson a text's length is said in code points with [REDACTED] as one, once in a part's words: the rule admits a description, a text default and a list default's element at each bound by that measure and refuses one a code point past it", () => {
    const words = wording().partRequires('fields');
    assert.equal(words.split(`${REDACTED_PLACEHOLDER} as one`).length - 1, 1, `the measure said once: ${words}`);
    const lengths = [...words.matchAll(/(\d+) to (\d+) code points/gu)].map((one) => [Number(one[1]), Number(one[2])] as const);
    const texts = [
        ['a description', (text: string) => faultOf({ type: 'string', description: text })],
        ['a text default', (text: string) => faultOf({ type: 'string', default: text })],
        ["a list default's element", (text: string) => faultOf({ type: 'list', default: [text] })],
    ] as const;
    assert.equal(lengths.length, texts.length, `a length each: ${words}`);
    texts.forEach(([what, fault], i) => {
        const [from, to] = lengths[i]!;
        // A letter, the placeholder and a character past the first plane, two UTF-16 code units: one code point each.
        for (const character of ['x', REDACTED_PLACEHOLDER, '\u{1D400}']) {
            assert.deepEqual([fault(character.repeat(from)), fault(character.repeat(to))], [null, null], `${what}: ${from} and ${to} of ${character} admitted`);
            assert.equal(fault(character.repeat(to + 1)), 'fields', `${what}: ${to + 1} of ${character} refused`);
        }
        assert.equal(fault('x'.repeat(from - 1)), 'fields', `${what}: ${from - 1} refused`);
    });
});

// @lesson -- red with a date default's words other than dateHolds's (contractWords.ts, DATE_WORDS): "a calendar date", which names no form,
// or forms or a first year the rule does not hold.
test("@lesson a date default's words name its three forms and its first year: the rule admits a value of each form from that year and refuses one before it, a day the calendar does not hold, a time and another form", () => {
    const words = wording().partRequires('fields');
    const said = /date: (YYYY), (YYYY-MM) or (YYYY-MM-DD) from (\d{4});/u.exec(words);
    assert.ok(said !== null, `a date's words: ${words}`);
    const date = (value: unknown) => faultOf({ type: 'date', default: value });
    const first = said[4]!;
    const before = String(Number(first) - 1).padStart(4, '0');
    const of = (form: string, year: string, day = '01') => form.replace('YYYY', year).replace('MM', '02').replace('DD', day);
    for (const form of said.slice(1, 4)) {
        assert.deepEqual([date(of(form, first)), date(of(form, '2020', '29'))], [null, null], `${form}: ${of(form, first)} and ${of(form, '2020', '29')} admitted`);
        assert.equal(date(of(form, before)), 'fields', `${form}: ${of(form, before)}, before the first year, refused`);
    }
    for (const value of ['2021-02-29', '2020-04-31', '2020-13', '2020-02-29T00:00', '2020-02-29 00:00', '20200229', '2020-2', 2020]) assert.equal(date(value), 'fields', `${value} refused`);
});

/** The contract's rule with one part's steps in place of its own. */
const ruled = (part: ContractPart, steps: readonly RuleStep[]) => CONTRACT_RULE.map((one) => (one.part === part ? { part, steps } : one));
const OWN: RuleValue = { arg: 'reference' };
const OTHER: RuleValue = { arg: 'succession' };
const member = (of: RuleValue, name: string): RuleValue => ({ member: name, of });

// @lesson -- red with a form of the rule said where the words hold none for it (contractWords.ts, unsaid): a failure alone as "never", a
// refused kind or size as its opposite, none of, never together, a list filled as one read whole, an element of no name, a member of a value
// neither walked nor a part's; or never thrown.
test("@lesson a form of the rule the words hold none of throws where they are made, never said: the contract's own rule said whole, each other form thrown", () => {
    assert.doesNotThrow(() => wording().contractWords(CONTRACT_RULE), "the control: the contract's rule said");
    const not = (check: RuleCheck): RuleStep => ({ require: { not: check } });
    const forms: ReadonlyArray<readonly [string, readonly RuleStep[]]> = [
        ['a failure alone', [{ fail: true }]],
        ['a failure beside a case\'s other steps', [{ when: { among: ['each'], of: OTHER }, then: [{ require: { json: 'array', of: OWN } }, { fail: true }] }]],
        ['a where whose steps fail', [{ when: { not: { isNull: OWN } }, then: [{ fail: true }] }]],
        ['none of several checks', [not({ any: [{ json: 'array', of: OWN }, { json: 'boolean', of: OWN }] })]],
        ['never two checks together', [not({ all: [{ json: 'array', of: OWN }, { json: 'boolean', of: OWN }] })]],
        ['never a check without another', [not({ all: [{ json: 'array', of: OWN }, { not: { json: 'boolean', of: OWN } }] })]],
        ['never a key with another check', [not({ all: [{ hasKey: 'a', of: OWN }, { json: 'array', of: OWN }] })]],
        ['never a key without another, a third check beside', [not({ all: [{ hasKey: 'a', of: OWN }, { not: { hasKey: 'b', of: OWN } }, { json: 'array', of: OWN }] })]],
        ['a value absent', [{ require: { isNull: OWN } }]],
        ['two values the same', [{ require: { same: [OWN, OTHER] } }]],
        ['an object inside a check', [{ require: { all: [{ keys: OWN, required: [], allowed: ['a'] }] } }]],
        ['a kind of no words', [{ require: { json: 'string', of: OWN } }]],
        ['a kind refused', [not({ json: 'array', of: OWN })]],
        ['a number refused', [not({ numberHeld: OWN })]],
        ['a date refused', [not({ dateHeld: OWN })]],
        ['a size refused', [not({ length: OWN, from: 1 })]],
        ['an object refused', [not({ keys: OWN, required: [], allowed: ['a'] })]],
        ['a key refused alone', [not({ hasKey: 'a', of: OWN })]],
        ['exactly one refused', [not({ oneKeyOf: ['a', 'b'], of: OWN })]],
        ['a pattern refused', [not({ matches: '^a$', of: OWN })]],
        ['a value of a list refused', [not({ among: ['a'], of: OWN })]],
        ['a text refused', [not({ erasable: [1, 5], of: OWN })]],
        ['a size of one', [{ require: { length: OWN, from: 2, to: 2 } }]],
        ['a size of two or more', [{ require: { length: OWN, from: 2 } }]],
        ['a list of no words, held', [{ require: { inList: 'field_types', of: OWN } }]],
        ['a list of no words, not held', [not({ inList: 'seen', of: OWN })]],
        ['a list the part fills, held', [{ require: { inList: 'seen', of: OWN } }, { add: OWN, to: 'seen' }]],
        ['a list the part fills, empty', [{ require: { emptyList: 'seen' } }, { add: OWN, to: 'seen' }]],
        ['a list of no words, empty', [{ require: { emptyList: 'days' } }]],
        ['a list of no words, not empty', [not({ emptyList: 'days' })]],
        ['an element of no name', [{ each: OWN, as: 'nameless', do: [{ require: { json: 'boolean', of: { item: 'nameless' } } }] }]],
        ["an element of a list not the part's", [{ each: member(OWN, 'a'), as: 'field', do: [{ require: { json: 'boolean', of: { item: 'field' } } }] }]],
        ['a loop of no words', [{ each: OWN, as: 'field', do: [{ add: { item: 'field' }, to: 'seen' }] }]],
        ['a with of no words', [{ when: { hasKey: 'a', of: OWN }, then: [{ add: OWN, to: 'seen' }] }]],
        ['a case of no words', [{ when: { among: ['each'], of: OTHER }, then: [{ add: OWN, to: 'seen' }] }]],
        ['a part of no words', [{ add: OWN, to: 'seen' }]],
        ['a member the object does not allow', [{ require: { keys: OWN, required: [], allowed: ['a'] } }, { require: { json: 'boolean', of: member(OWN, 'b') } }]],
        ['a member of no words', [{ require: { keys: OWN, required: [], allowed: ['a'] } }, { when: { hasKey: 'a', of: OWN }, then: [{ add: OWN, to: 'seen' }] }]],
        ["a kind of a field's type", [{ require: { json: 'array', of: { at: OWN, in: 'field_names', take: 'field_types' } } }]],
        ["a text's length of a field's type", [{ require: { erasable: [1, 5], of: { at: OWN, in: 'field_names', take: 'field_types' } } }]],
        ["a pattern of a field's type", [{ require: { matches: '^x$', of: { at: OWN, in: 'field_names', take: 'field_types' } } }]],
        ["a list holding a field's type", [{ require: { inList: 'field_names', of: { at: OWN, in: 'field_names', take: 'field_types' } } }]],
        ['a value of another list, read off a list', [{ require: { among: ['x'], of: { at: OWN, in: 'key_names', take: 'days' } } }]],
        ['a type read off another list than the fields\'', [{ require: { among: ['x'], of: { at: OWN, in: 'key_names', take: 'field_types' } } }]],
        ['a value of another list, read off the fields\' names', [{ require: { among: ['x'], of: { at: OWN, in: 'field_names', take: 'days' } } }]],
        ['a member of a value read off a list', [{ require: { json: 'boolean', of: member({ at: OWN, in: 'key_names', take: 'days' }, 'a') } }]],
        ['a member of a member', [{ require: { json: 'boolean', of: member(member(OWN, 'a'), 'b') } }]],
    ];
    for (const [what, steps] of forms) assert.throws(() => wording().contractWords(ruled('reference', steps)), /^TypeError: the contract's words hold no form /u, what);
    assert.throws(() => wording().contractWords(CONTRACT_RULE.filter((one) => one.part !== 'reference')), /^TypeError: the contract's words hold no form \{"part":"reference"\}$/u,
        'a part the rule lacks');
});

// @lesson -- red with the walk joining what the rule holds apart, or parting what it holds together (contractWords.ts, required): a check of
// another value's member said as the object's, or as this part's own (subject), the members out of the object's order, a run of cases on past
// its value or cut within it, a name said as the field of another value's type.
test('@lesson the walk on other rules: an object holds the checks right after it of its own members alone, in its order; another part\'s member is said with that part; a run of cases holds one value; a name pairs with its own type', () => {
    const words = (steps: readonly RuleStep[]): string => {
        try {
            return wording().contractWords(ruled('reference', steps)).reference;
        } catch (error) {
            return String(error);
        }
    };
    const object: RuleStep = { require: { keys: OWN, required: ['a'], allowed: ['a', 'b'] } };
    const a: RuleStep = { require: { json: 'boolean', of: member(OWN, 'a') } };
    const withB: RuleStep = { when: { hasKey: 'b', of: OWN }, then: [{ require: { json: 'array', of: member(OWN, 'b') } }] };
    assert.equal(words([object, a, withB]), 'reference: {a: true or false; b?: a list}', "the control: each member with its own checks");
    assert.equal(words([object, withB, a]), 'reference: {a: true or false; b?: a list}', "in the object's order");
    assert.equal(words([object, { require: { json: 'boolean', of: member(OTHER, 'a') } }]), "reference: {a, b?}; succession's a true or false", "another value's member");
    assert.equal(words([{ require: { not: { same: [member(OWN, 'a'), member({ arg: 'personal_values' }, 'a')] } } }]), "reference: a and personalValues's a apart", 'its own by its name alone, and another part\'s with that part');
    assert.equal(words([object, { when: { hasKey: 'b', of: OTHER }, then: [{ require: { json: 'array', of: OWN } }] }]), 'reference: {a, b?}; succession with b: a list',
        "a with of another value");
    const when = (of: RuleValue, among: string, kind: 'array' | 'boolean'): RuleStep => ({ when: { among: [among], of }, then: [{ require: { json: kind, of: OWN } }] });
    assert.equal(words([when(OTHER, 'state', 'array'), when(OTHER, 'each', 'boolean')]), 'reference: succession (state: a list; each: true or false)', 'the control: a run of one value');
    assert.equal(words([when(OTHER, 'state', 'array'), when(OWN, 'each', 'boolean')]), 'reference: succession state: a list; each: true or false', 'two runs, each its value');
    const named: RuleStep = { require: { inList: 'field_names', of: OWN } };
    const typedOf = (value: RuleValue): RuleStep => ({ require: { among: ['identifier'], of: { at: value, in: 'field_names', take: 'field_types' } } });
    assert.equal(words([named, typedOf(OWN)]), 'reference: an identifier field', 'the control: a name with its own type');
    assert.equal(words([named, typedOf(OTHER)]), "reference: a field's name; succession of type identifier", "a name, then another value's type");
});
