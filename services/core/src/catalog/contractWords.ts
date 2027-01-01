// What each part of a type's contract requires, in words made once, at load, from the rule's one description (./contractRule.ts): a
// declaration refused at a part is told what the whole part requires. The walk reads the rule's steps: an object is said in braces, as the
// surface writes one, each member once with what the steps after its check ask of that member alone; a list the part fills as it walks
// says "named once" of what it holds before, a list it reads whole what it holds. The words of the primitives -- a number held, a date, a
// text's measure -- are written here, and lessons hold them to their predicates (./contractWords.test.ts). A form of the rule with no
// words here throws where the words are made, never said otherwise. Nothing the rule keeps is a requirement.

import { NUMBER_LEAST, NUMBER_MOST } from '../../../../packages/masker-wire/src/typed.ts';
import { REDACTED_PLACEHOLDER } from '../schema/columns.ts';
import { CONTRACT_RULE, type ContractPart, type RuleCheck, type RuleStep, type RuleValue, type TextList } from './contractRule.ts';

/** A part by the member of a declaration's body that holds it: what a refusal's issue points at. */
export const PART_MEMBERS: Readonly<Record<ContractPart, string>> = Object.freeze({
    fields: 'fields', unit_key: 'unitKey', personal_values: 'personalValues', period: 'period', succession: 'succession', subject: 'subject', reference: 'reference',
});

/** An element of a list the rule walks, by the loop's name. */
const ELEMENTS: Readonly<Record<string, string>> = Object.freeze({
    field: 'field', listed: 'element', personal: 'personal value', role: 'role', key_field: 'field', subject_group: 'group', group_field: 'field',
});

/** What a text of a list the part reads whole is. */
const HELD: Readonly<Partial<Record<TextList, string>>> = Object.freeze({
    field_names: "a field's name", key_names: 'a field of the key', days: 'a day the period names', period_words: "the period's within",
});

/** What a list the part reads whole holds where it is empty, and where it is not. */
const KEPT: Readonly<Partial<Record<TextList, readonly [string, string]>>> = Object.freeze({ key_names: ['no key', 'a key'] });

/** A JSON kind a check asks of a value, said. */
const KINDS: Readonly<Partial<Record<Extract<RuleCheck, { readonly json: unknown }>['json'], string>>> = Object.freeze({ array: 'a list', boolean: 'true or false' });

/** A number as numberDigits holds one (packages/masker-wire, typed.ts): zero, or a magnitude within its two bounds, either sign. */
const NUMBER_WORDS = `0 or of magnitude ${NUMBER_LEAST} to ${NUMBER_MOST}`;

/** A date as dateHolds takes one (typed.ts): a year from 0001, a month of it or a day of that month, no time. */
const DATE_WORDS = 'YYYY, YYYY-MM or YYYY-MM-DD from 0001';

const either = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);
const both = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const phrase = (...words: readonly string[]): string => words.filter((word) => word !== '').join(' ');

/** A form of the rule these words hold none of: thrown where the words are made, so that a rule grown one fails at load. */
function unsaid(form: unknown): never {
    throw new TypeError(`the contract's words hold no form ${JSON.stringify(form)}`);
}

/**
 * Where a check is said: the part, the lists it fills as it walks, a member the clause leaves unnamed -- its object's, or the one its
 * `with` names --, and whether the part's words said a text's measure yet.
 */
type At = { readonly part: ContractPart; readonly filled: ReadonlySet<TextList>; readonly implied?: string; readonly measure: { said: boolean } };

/** A value as the check's subject: none for the part, the element walked or the member left unnamed; a member by its name, another part's with that part; a part by its member. */
function subject(value: RuleValue, at: At, asType = false): string {
    if (at.implied === JSON.stringify(value)) return '';
    if ('arg' in value) return value.arg === at.part ? '' : PART_MEMBERS[value.arg];
    if ('item' in value) return '';
    if ('member' in value) {
        const { of, member } = value;
        if ('item' in of) return member;
        // A member of any value but the element walked and a part is a form of no words.
        if (!('arg' in of)) return unsaid(value);
        return of.arg === at.part ? member : `${PART_MEMBERS[of.arg]}'s ${member}`;
    }
    // A value read off a list is said only as a field's type, by the check that says it so ("of type"): any other is a form of no words.
    return asType && typed(value) ? subject(value.at, at) : unsaid(value);
}

/** Whether a value is a field's type, read off its name: what a check of it says as "of type". */
const typed = (value: RuleValue): value is Extract<RuleValue, { readonly at: RuleValue }> => 'at' in value && value.in === 'field_names' && value.take === 'field_types';

/** The keys a check asks to be present on one value: those of a `hasKey`, or of an `any` of them all on that value; null for any other check. */
function keysOn(check: RuleCheck): { readonly of: RuleValue; readonly keys: readonly string[] } | null {
    if ('hasKey' in check) return { of: check.of, keys: [check.hasKey] };
    if (!('any' in check)) return null;
    const each = check.any.map(keysOn);
    if (each.some((one) => one === null) || new Set(each.map((one) => JSON.stringify(one!.of))).size !== 1) return null;
    return { of: each[0]!.of, keys: each.flatMap((one) => one!.keys) };
}

/** A text's length as the rule measures it, in code points with each placeholder one: the measure said once, at the part's first length. */
function measured([from, to]: readonly [number, number], at: At): string {
    const first = !at.measure.said;
    at.measure.said = true;
    return `${from} to ${to} code points${first ? `, ${REDACTED_PLACEHOLDER} as one` : ''}`;
}

/** A list's size: a range, empty, or not empty. */
function sized(check: Extract<RuleCheck, { readonly length: RuleValue }>): string {
    if (check.to === undefined) return check.from === 1 ? 'not empty' : unsaid(check);
    if (check.to === check.from) return check.from === 0 ? 'empty' : unsaid(check);
    return `${check.from} to ${check.to}`;
}

/** A check as what its value must be. */
function said(check: RuleCheck, at: At): string {
    if ('not' in check) return saidNot(check.not, at);
    if ('all' in check) return both(check.all.map((one) => said(one, at)));
    if ('any' in check) {
        const present = keysOn(check);
        return present !== null ? phrase(subject(present.of, at), 'with', either(present.keys)) : check.any.map((one) => `(${said(one, at)})`).join(' or ');
    }
    if ('hasKey' in check) return phrase(subject(check.of, at), 'with', check.hasKey);
    if ('json' in check) return phrase(subject(check.of, at), KINDS[check.json] ?? unsaid(check));
    if ('numberHeld' in check) return phrase(subject(check.numberHeld, at), NUMBER_WORDS);
    if ('dateHeld' in check) return phrase(subject(check.dateHeld, at), DATE_WORDS);
    if ('length' in check) return phrase(subject(check.length, at), sized(check));
    if ('oneKeyOf' in check) return phrase(subject(check.of, at), `with exactly one of ${either(check.oneKeyOf)}`);
    if ('matches' in check) return phrase(subject(check.of, at), `matching ${check.matches}`);
    if ('among' in check) return phrase(subject(check.of, at, true), typed(check.of) ? 'of type' : '', either(check.among));
    if ('erasable' in check) return phrase(subject(check.of, at), measured(check.erasable, at));
    if ('inList' in check) return phrase(subject(check.of, at), at.filled.has(check.inList) ? unsaid(check) : HELD[check.inList] ?? unsaid(check));
    if ('emptyList' in check) return at.filled.has(check.emptyList) ? unsaid(check) : KEPT[check.emptyList]?.[0] ?? unsaid(check);
    // An object is said by its step, its members grouped (required); a value's absence and two values' sameness have no words.
    if ('keys' in check || 'isNull' in check || 'same' in check) return unsaid(check);
    const left: never = check;
    return unsaid(left);
}

/** A check as what its value must not be. */
function saidNot(check: RuleCheck, at: At): string {
    if ('isNull' in check) return phrase(subject(check.isNull, at), 'given');
    if ('inList' in check) return phrase(subject(check.of, at), at.filled.has(check.inList) ? 'named once' : `not ${HELD[check.inList] ?? unsaid({ not: check })}`);
    if ('among' in check && typed(check.of)) return phrase(subject(check.of, at, true), 'of no type', either(check.among));
    if ('emptyList' in check) return at.filled.has(check.emptyList) ? 'not empty' : KEPT[check.emptyList]?.[1] ?? unsaid({ not: check });
    if ('same' in check) return `${subject(check.same[0], at)} and ${subject(check.same[1], at)} apart`;
    if ('all' in check) {
        // Never a key without another: the one only with the other.
        const [first, second] = check.all;
        if (check.all.length === 2 && first !== undefined && 'hasKey' in first && second !== undefined && 'not' in second) {
            return phrase(subject(first.of, at), first.hasKey, 'only', said(second.not, at));
        }
    }
    return unsaid({ not: check });
}

/** A step's check where the step is a `require`, read by destructuring: a member read `.require` is a module's require to the core's loader law. */
function requiredCheck(step: RuleStep | undefined): RuleCheck | null {
    if (step === undefined || !('require' in step)) return null;
    const { require: check } = step;
    return check;
}

/** The member of `of` a step asks something of, alone: a check of that member, or a `with` of it; null for any other step. */
function memberAsked(step: RuleStep | undefined, of: RuleValue): string | null {
    const owner = JSON.stringify(of);
    if (step !== undefined && 'when' in step) return 'hasKey' in step.when && JSON.stringify(step.when.of) === owner ? step.when.hasKey : null;
    const check = requiredCheck(step);
    const read = check !== null && 'not' in check ? check.not : check;
    return read !== null && 'of' in read && 'member' in read.of && JSON.stringify(read.of.of) === owner ? read.of.member : null;
}

/** Clauses said together: one alone, several between brackets, so that what follows is its parent's. */
const block = (clauses: readonly string[]): string => (clauses.length === 1 ? clauses[0]! : `(${clauses.join(', ')})`);

/**
 * The steps' requirements, in their order: an object's check as the object, each member it allows -- `?` where it may lack it -- with what
 * the steps right after it ask of that member alone; a name a field's then its type, said as that type's field; a run of `when`s on one
 * value's list as its cases; a `with`, a `where` and an `each` with what they hold; nothing the rule keeps. Any other form throws.
 */
function required(steps: readonly RuleStep[], at: At): string[] {
    const out: string[] = [];
    for (let i = 0; i < steps.length; i++) {
        const step = steps[i]!;
        if ('require' in step) {
            const { require: check } = step;
            if ('keys' in check) {
                const asked = new Map<string, RuleStep[]>();
                for (let member = memberAsked(steps[i + 1], check.keys); member !== null; member = memberAsked(steps[i + 1], check.keys)) {
                    i += 1;
                    asked.set(member, [...(asked.get(member) ?? []), steps[i]!]);
                }
                if ([...asked.keys()].some((member) => !check.allowed.includes(member))) return unsaid(check);
                const members = check.allowed.map((member) => {
                    const label = check.required.includes(member) ? member : `${member}?`;
                    const of = asked.get(member);
                    if (of === undefined) return label;
                    const words = required(of.flatMap((one) => ('when' in one ? one.then : [one])), { ...at, implied: JSON.stringify({ member, of: check.keys }) });
                    return words.length > 0 ? `${label}: ${words.join(', ')}` : unsaid(of);
                });
                out.push(phrase(subject(check.keys, at), `{${members.join(asked.size === 0 ? ', ' : '; ')}}`));
                continue;
            }
            const next = requiredCheck(steps[i + 1]);
            if ('inList' in check && check.inList === 'field_names' && next !== null && 'among' in next && typed(next.of) && JSON.stringify(next.of.at) === JSON.stringify(check.of)) {
                out.push(phrase(subject(check.of, at), `${/^[aeiou]/u.test(next.among[0] ?? '') ? 'an' : 'a'} ${either(next.among)} field`));
                i += 1;
                continue;
            }
            out.push(said(check, at));
            continue;
        }
        if ('when' in step) {
            const { when } = step;
            if ('among' in when) {
                const cases: string[] = [];
                for (let one = steps[i]; one !== undefined && 'when' in one && 'among' in one.when && JSON.stringify(one.when.of) === JSON.stringify(when.of); one = steps[++i]) {
                    const then = one.then.length === 1 && 'fail' in one.then[0]! ? ['never'] : required(one.then, at);
                    cases.push(`${either(one.when.among)}: ${then.length > 0 ? block(then) : unsaid(one)}`);
                }
                i -= 1;
                out.push(phrase(subject(when.of, at), cases.length === 1 ? cases[0]! : `(${cases.join('; ')})`));
                continue;
            }
            const then = required(step.then, 'hasKey' in when ? { ...at, implied: JSON.stringify({ member: when.hasKey, of: when.of }) } : at);
            if (then.length === 0) return unsaid(step);
            out.push('hasKey' in when ? `${phrase(subject(when.of, at), 'with', when.hasKey)}: ${block(then)}` : `where ${said(when, at)}, ${block(then)}`);
            continue;
        }
        if ('each' in step) {
            const each = required(step.do, at);
            if (each.length === 0 || subject(step.each, at) !== '') return unsaid(step);
            out.push(`each ${ELEMENTS[step.as] ?? unsaid(step)} ${block(each)}`);
            continue;
        }
        if ('apartFromGroups' in step) {
            out.push('holding no group before it, nor held by one');
            continue;
        }
        if ('add' in step || 'empty' in step) continue;
        if ('fail' in step) return unsaid(step);
        const left: never = step;
        return unsaid(left);
    }
    return out;
}

/** The lists a part's steps fill, at any depth. */
function filledBy(steps: readonly RuleStep[]): TextList[] {
    return steps.flatMap((step): TextList[] => ('add' in step ? [step.to] : 'when' in step ? filledBy(step.then) : 'each' in step ? filledBy(step.do) : []));
}

/** Each part's words, of a rule: its member, then its checks, one clause each. A part the rule lacks, or one of no words, throws. */
export function contractWords(rule: typeof CONTRACT_RULE): Readonly<Record<ContractPart, string>> {
    const words: Partial<Record<ContractPart, string>> = {};
    for (const { part, steps } of rule) {
        const clauses = required(steps, { part, filled: new Set(filledBy(steps)), measure: { said: false } });
        words[part] = clauses.length > 0 ? `${PART_MEMBERS[part]}: ${clauses.join('; ')}` : unsaid({ part, steps });
    }
    for (const part of Object.keys(PART_MEMBERS) as ContractPart[]) if (words[part] === undefined) unsaid({ part });
    return Object.freeze(words as Record<ContractPart, string>);
}

/** The words of the contract's one rule, made at load: a form with no words fails the core's start, never a refusal. */
const WORDS = contractWords(CONTRACT_RULE);

/** What `part` requires, in the rule's words. */
export function partRequires(part: ContractPart): string {
    return Object.hasOwn(WORDS, part) ? WORDS[part] : unsaid({ part });
}
