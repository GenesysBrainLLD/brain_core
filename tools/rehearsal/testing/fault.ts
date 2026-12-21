// A wrong answer of the installation in memory, as plain data: which answer of its step it is, told by its door and its name; and what of
// it is another -- members at their places made others or taken away, a part of a text, the whole, the answer an earlier call had, or a
// refusal in its stead. A value the run alone knows is told by its name: "$beta" is the Space's id, "$Petra Lindqvist" her tag. What a
// fault makes of an answer is made here and nowhere else.

import { problemOf } from '../../../packages/surface/src/problems.ts';
import type { Json } from '../contracts.ts';
import { tagsOf, type Made } from '../rehearsal.ts';
import type { Code } from './core.ts';
import type { Outcome } from './world.ts';

/** What the run made, by the names a fault tells it by (namesOf). */
export type Names = Readonly<Record<string, string>>;

export type Wrong = {
    /**
     * The door and the command, the operation or the tool, and which one of that name in its step, the first where none is said: "cli gb
     * spaces list#2"; or some, all wrong the same way, where the installation says one thing in more than one answer.
     */
    readonly call: string | readonly string[];
    /** Every later answer of that name is as wrong, where it has the place. */
    readonly onward?: true;
    /** Members made others, each by its place as a JSON pointer writes it; a list's place "-" is the one past its end. */
    readonly set?: Readonly<Record<string, unknown>>;
    /** A part of the text at a place made another, wherever that text holds it. */
    readonly words?: Readonly<Record<string, readonly [string, string]>>;
    /** Members taken away, one after another. */
    readonly gone?: readonly string[];
    /** The whole answer instead; the one the call of that name and this number had; or the code it is refused with. */
    readonly answer?: unknown;
    readonly again?: number;
    readonly refuse?: Code;
};

/** A wrong answer an installation gives, and the run's names it is written by: those its step knows when it begins, what it takes away among them, and at its end, so that its first answer may name what the step reads later. */
export type Faulty = { readonly wrong: Wrong; readonly names: Names };

/** A fault of a condition: the wrong answer that turns it red, alone; or what else it turns red, each by its name, and why that falls too; and what harm a customer would have of it, where it stands for one. */
export type Fault = Wrong & { readonly harm?: string } & ({ readonly also?: never } | { readonly also: readonly string[]; readonly because: string });

/** What turns a condition red: a fault, or some, each of them alone, where the condition holds more than one thing. */
export type Broken = Fault | readonly Fault[];
export const faultsIn = (broken: Broken): readonly Fault[] => ('call' in broken ? [broken] : broken);

/** The faults of a step: by each of its checks, by each of that check's conditions. And those of some steps, by each step's name. */
export type Faults = Readonly<Record<string, Readonly<Record<string, Broken>>>>;
export type Table = Readonly<Record<string, Faults>>;

/** Whether `wrong` is made of the answer the `nth` call of a name was given. */
export const isOf = ({ call, onward }: Wrong, name: string, nth: number): boolean => [call].flat().some((one) => {
    const [, named, first = '1'] = /^(.*?)(?:#(\d+))?$/.exec(one) ?? [];
    return named === name && (nth === Number(first) || (onward === true && nth > Number(first)));
});

const stepsOf = (place: string): readonly string[] => place.split('/').slice(1).map((step) => step.replaceAll('~1', '/').replaceAll('~0', '~'));

/** The member of `value` at `place`. */
const heldAt = (value: unknown, place: string): unknown => stepsOf(place).reduce<unknown>((held, step) => (held as Record<string, unknown> | undefined)?.[step], value);

/** `value` with the member at `place` made `to`, or taken away where `to` is undefined; a list's place "-" is the one past its end. */
function placed(value: unknown, [step, ...rest]: readonly string[], to: unknown): unknown {
    if (step === undefined) return to;
    if (Array.isArray(value)) {
        const at = step === '-' ? value.length : Number(step);
        return rest.length === 0 && to === undefined ? value.toSpliced(at, 1) : value.toSpliced(at, 1, placed(value[at], rest, to));
    }
    const object = { ...(value as Record<string, unknown>) };
    const held = placed(object[step], rest, to);
    if (held === undefined) delete object[step];
    else object[step] = held;
    return object;
}

/** What the run made, by its names: each id, each document by its language and by its words, each person by her label, each tag and its identity by what it stands for. */
export const namesOf = (made: Made): Names => ({
    ...Object.fromEntries(Object.entries(made.own).map(([documentId, { words }]) => [words, documentId])),
    ...Object.fromEntries([...tagsOf(made)].flatMap(([tag, writings]) => writings.flatMap((writing) => [[writing, tag], [`the identity of ${writing}`, tag.replace(/^\[[A-Z]+_|\]$/g, '')]]))), ...made.ids,
    ...Object.fromEntries(Object.entries(made.documents).map(([language, { documentId }]) => [language, documentId])), ...Object.fromEntries(Object.entries(made.people).map(([label, { subject }]) => [label, subject])),
});

const DAY_MS = 86_400_000;
const aDayLater = (instant: string): string => instant.replace(/^\d{4}-\d{2}-\d{2}/, (day) => new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10));

/** A value as a fault writes it, read: "$" and a name of the run's, or a place in the answer; "$none", `own` made no one's; "$later", a day later; any other as it is. */
function read(value: unknown, own: unknown, answer: unknown, names: Names): unknown {
    if (Array.isArray(value)) return value.map((held) => read(held, own, answer, names));
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, held]) => [name, read(held, own, answer, names)]));
    if (typeof value !== 'string' || !value.startsWith('$')) return value;
    const name = value.slice(1);
    if (name.startsWith('/')) return heldAt(answer, name);
    if (name === 'none') return String(own).replace(/[0-9a-f]{8,}/g, (digits) => '0'.repeat(digits.length));
    if (name === 'later') return aDayLater(String(own));
    if (names[name] === undefined) throw new Error(`a fault names ${value}, which the run did not make`);
    return names[name];
}

/** What a call came to, once its wrong answer is made of it; `earlier` what the calls of its name came to before it. */
export function changedBy({ wrong, names }: Faulty, outcome: Outcome, earlier: readonly Outcome[]): Outcome {
    const { set = {}, words = {}, gone = [], answer, again, refuse } = wrong;
    if (refuse !== undefined) return { problem: problemOf(refuse) };
    if (again !== undefined) return earlier[again - 1] as Outcome;
    const of = 'problem' in outcome ? outcome.problem : outcome.answer;
    const given = (value: unknown, own: unknown): unknown => read(value, own, of, names);
    if (answer !== undefined) return { answer: given(answer, of) };
    const other = Object.entries(set).reduce<unknown>((value, [at, to]) => {
        if ((heldAt(value, at.slice(0, at.lastIndexOf('/'))) ?? null) !== null) return placed(value, stepsOf(at), given(to, heldAt(value, at)));
        if (wrong.onward !== true) throw new Error(`a fault of ${[wrong.call].flat().join(', ')} makes ${at} another, which its answer has no place for`);
        return value;
    }, of);
    const said = Object.entries(words).reduce<unknown>((value, [at, [part, to]]) => placed(value, stepsOf(at), String(heldAt(value, at)).replaceAll(String(given(part, null)), String(given(to, null)))), other);
    const left = gone.reduce<unknown>((value, at) => placed(value, stepsOf(at), undefined), said);
    return 'problem' in outcome ? { problem: left as Json } : { answer: left };
}
