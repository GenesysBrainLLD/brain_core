// The reporter of a run (way.ts): the account's own (tools/tests/reporter.ts), and beside it a line for each lesson, to the file LESSONS_FILE
// names -- its suite, its name and those above it, what Node counts it as, and, where it did not pass, what it said and where, with each
// difference of the two values it compared (differences.ts) --, and what a suite's process said on its stderr where the suite itself
// failed: one that did not load ran no lesson, and says why there alone.
//
// THE RELEASE'S NUMBER IS EACH RELEASE'S OWN: a lesson that holds what a client or a server says of itself to its own release's fails on the
// other's by the number alone. That is asked of the assertion itself, made again on its two values with the newer number written as the
// older's: it holds then, or the failure is another, whose differences are told the same way, the number none of them.

import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import type { TestEvent } from 'node:test/reporters';
import { fileURLToPath } from 'node:url';
import fileEvents, { kind } from '../../tests/reporter.ts';
import { differences, type Difference } from './differences.ts';

/** The variable that names the file. */
export const LESSONS_FILE = 'GENESYSBRAIN_RELEASE_LESSONS';
/** The variable that holds the two releases' numbers, the newer first, a space between them. */
export const NUMBERS = 'GENESYSBRAIN_RELEASE_NUMBERS';

/** A line of that file: a lesson, or, with no name, a suite that failed as a whole. */
export type Told = {
    readonly suite: string;
    readonly name: string | null;
    /** What Node counts it as (tools/tests/reporter.ts). */
    readonly kind: string;
    /** Of what it failed, where of no difference of its own: of its parts alone, each told by itself, or of the release's number alone. */
    readonly of?: 'parts' | 'number';
    /** What the failure said, and where: a frame of the stack, `file:line`. */
    readonly says?: string;
    readonly at?: string;
    /** Where it compared two values, each thing they differ in, and what it said first, where those are the lesson's own words. */
    readonly things?: readonly Difference[];
};

type Cause = { readonly message?: string; readonly generatedMessage?: boolean; readonly stack?: string; readonly operator?: string; readonly actual?: unknown; readonly expected?: unknown };
type Failure = { readonly message?: string; readonly stack?: string; readonly failureType?: string; readonly cause?: Cause | string };
type Data = { readonly nesting?: number; readonly name?: string; readonly file?: string; readonly entryFile?: string; readonly message?: string; readonly details?: { readonly error?: Failure } };

/** The most a suite's stderr is kept of, from its end. */
const STDERR_MOST = 4_000;

/** The assertions made again: those of two values, one held to the other. */
const COMPARISONS: Readonly<Record<string, (actual: unknown, expected: unknown) => void>> = {
    strictEqual: (actual, expected) => assert.strictEqual(actual, expected),
    deepStrictEqual: (actual, expected) => assert.deepStrictEqual(actual, expected),
    match: (actual, expected) => assert.match(actual as string, expected as RegExp),
};
/** Those that hold two values to be the same. */
const SAME: readonly string[] = ['strictEqual', 'deepStrictEqual'];

/** A value whose texts say one number as another: what is no text, list or plain object stays as it is. */
export function renumbered(value: unknown, from: string, to: string): unknown {
    if (typeof value === 'string') return value.replaceAll(from, to);
    if (Array.isArray(value)) return value.map((one) => renumbered(one, from, to));
    if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value;
    return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, renumbered(one, from, to)]));
}

/** Whether an assertion failed of the number alone: it fails on its two values as they came, and holds once they say one number. */
function ofTheNumber({ operator = '', actual, expected }: Cause, [newer = '', older = '']: readonly string[]): boolean {
    const compared = Object.hasOwn(COMPARISONS, operator) ? COMPARISONS[operator] : undefined;
    if (compared === undefined) return false;
    const held = (one: unknown, other: unknown): boolean => {
        try {
            compared(one, other);
            return true;
        } catch {
            return false;
        }
    };
    return !held(actual, expected) && held(renumbered(actual, newer, older), renumbered(expected, newer, older));
}

/** Each thing two values that were to be the same differ in, each release's number written as the other's, under Node's words of it or the lesson's own, which are one of them: without the two values that Node writes below either. */
function differing({ operator = '', message = '', generatedMessage = true, actual, expected }: Cause, [newer = '', older = '']: readonly string[]): Pick<Told, 'says' | 'things'> {
    const found = SAME.includes(operator) ? differences(renumbered(actual, newer, older), renumbered(expected, newer, older)) : [];
    if (found.length === 0) return {};
    const { message: generated } = new assert.AssertionError({ operator, actual, expected });
    const first = generated.indexOf('\n');
    if (generatedMessage) return { says: generated.slice(0, first), things: found };
    const below = generated.slice(first);
    const says = (message.endsWith(below) ? message.slice(0, -below.length) : message).trim();
    return { says, things: [{ at: '', what: says }, ...found] };
}

/** What a failure says: its words, the frame it came from, the first in the suite where one is, and of what it is. */
function failure(error: Failure | undefined, suite: string, numbers: readonly string[]): Pick<Told, 'says' | 'at' | 'of' | 'things'> {
    if (error?.failureType === 'subtestsFailed') return { of: 'parts' };
    const cause = typeof error?.cause === 'object' ? error.cause : undefined;
    const frames = [...(cause?.stack ?? error?.stack ?? '').matchAll(/(?<=[\s(])(file:\/\/)?(\/[^\s():]+):(\d+):\d+/g)].map(([, url, file = '', line]) => `${url === undefined ? file : fileURLToPath(`${url}${file}`)}:${line}`);
    const at = frames.find((frame) => frame.startsWith(`${suite}:`)) ?? frames[0];
    return {
        says: (cause?.message ?? (typeof error?.cause === 'string' ? error.cause : error?.message ?? '')).trim(), ...(at === undefined ? {} : { at }),
        ...(cause === undefined ? {} : ofTheNumber(cause, numbers) ? { of: 'number' } : differing(cause, numbers)),
    };
}

async function* told(source: AsyncIterable<TestEvent>, to: string, numbers: readonly string[]): AsyncGenerator<TestEvent> {
    const above = new Map<string, string[]>();
    const stderr = new Map<string, string>();
    const say = (line: Told): void => appendFileSync(to, `${JSON.stringify(line)}\n`);
    for await (const event of source) {
        const data = event.data as Data;
        const suite = data.entryFile ?? data.file ?? '';
        if (event.type === 'test:start' && data.entryFile !== undefined) {
            const names = above.get(suite) ?? [];
            above.set(suite, [...names.slice(0, data.nesting), data.name ?? '']);
        } else if (event.type === 'test:stderr') {
            stderr.set(suite, `${stderr.get(suite) ?? ''}${data.message ?? ''}`.slice(-STDERR_MOST));
        } else if (event.type === 'test:pass' || event.type === 'test:fail') {
            const counted = kind(event.type, event.data as Parameters<typeof kind>[1]);
            const failed = event.type === 'test:fail' ? failure(data.details?.error, suite, numbers) : {};
            if (data.entryFile !== undefined) {
                const name = [...(above.get(suite) ?? []).slice(0, data.nesting), data.name ?? ''].join(' > ');
                say({ suite, name, kind: counted, ...failed });
            } else if (event.type === 'test:fail' && failed.of !== 'parts') {
                say({ suite, name: null, kind: counted, says: `${failed.says ?? ''}\n${stderr.get(suite) ?? ''}`.trim() });
            }
        }
        yield event;
    }
}

export default async function* lessonEvents(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
    const to = process.env[LESSONS_FILE];
    if (to === undefined || to === '') throw new Error(`${LESSONS_FILE} names no file for the lessons (tools/release/clients/way.ts)`);
    yield* fileEvents(told(source, to, (process.env[NUMBERS] ?? '').split(' ')));
}
