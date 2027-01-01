// What the CLI prints, and the status it exits with. JSON by
// default, even on a terminal -- its first user is an agent --, one value and a newline; NDJSON for a list's items and a wait's states,
// one a line; text for a person. Data on the stdout, a diagnostic on the stderr (POSIX). A refusal is the command's structured result:
// the problem on the stdout, its code and action there for a program, one line on the stderr for a person, and the exit status of its
// class, the one thing a script reads off the process: POSIX guarantees 0 alone, the shell owns 126, 127 and above 128, and 1 to 7 are
// the CLI's. A RESPONSE THAT CARRIES A SECRET IS NEVER PRINTED AS IT CAME, but as the projection the declaration declares for it
// (x-gb-cli-output): the members the view's stdout schema names, held to it before a byte is printed, and of what a later release's holds
// beside, which may be a secret, how many members alone (printProjection). WHAT THE CLI PRINTS IS REDACTED, BOUNDED AND
// PRINTABLE: every string redacted of each secret the process knows (packages/sdk/src/secret.ts), and before it is cut, so that no head
// of a secret survives a cut inside it; a peer's text bounded, the next step of its refusal among it (stepSaid); every line on the stderr
// printDiagnostic's, the one way the CLI writes there; a character a terminal acts on written as its escape, as JSON writes its own.

import { deref, isObject, resolverOf, validate, type Json, type JsonObject, type Resolver } from '../../../packages/surface/src/jsonSchema.ts';
import { opened } from '../../../packages/surface/src/opened.ts';
import { wordsHeld } from '../../../packages/surface/src/heldWords.ts';
import { nesting } from '../../../packages/client/src/anchor.ts';
import { SEARCH_BESIDE } from '../../../packages/masker-wire/src/edge.ts';
import { EXIT_LEVELS } from '../../../packages/masker-wire/src/policy.ts';
import { CLEAR_STEPS, CLIENT_STEPS, FAILED_HERE } from '../../../packages/surface/src/problems.ts';
import { ANSWER_MOST_DEPTH } from '../../../packages/seal/src/formats.ts';
import { GenesysBrainError, SCHEMAS, Secret, redact, refusedHere, shownText, type CliOutput, type TagValue } from '../../../packages/sdk/src/index.ts';
import { saidInstead } from '../../../packages/sdk/src/errors.ts';
import type { Stored } from './store.ts';
import { platformCodeOf } from '../../../packages/sdk/src/client.ts';

/**
 * The most characters the CLI prints of one text a peer wrote: each value of a line on the stderr, and each text of a problem past its code
 * and action. The core's titles and details are a sentence, its next steps a few, shorter than this each, and an issue's message 200
 * characters at most by the declaration: a longer text is a peer's, or a failure's message main.ts hands over whole, which an agent's
 * transcript should not take whole.
 */
export const PRINTED_TEXT_MAX = 500;

/**
 * The most items the CLI prints of one list a peer wrote, and the most members of one object, each text cut at PRINTED_TEXT_MAX and the cut
 * said: more than any list the core answers -- a request names 50 Spaces at most, a problem's issues are 16 --, and a bound at each level,
 * so that a list of lists prints as many times as much; the declared problem nests none.
 */
export const PRINTED_ITEMS_MAX = 64;

/**
 * The most lists and objects deep a value the CLI and the local MCP print, its own the first: as deep as a client reads a text of the
 * core's, so that every answer taken prints in text, JSON, NDJSON and the MCP; a value handed them deeper is output_too_deep.
 */
export const PRINTED_DEPTH_MAX = ANSWER_MOST_DEPTH;

/** `value` held to PRINTED_DEPTH_MAX before a byte of it is printed, whatever the format: output_too_deep past it, never internal. */
export function heldToPrintedDepth(value: unknown): void {
    if (nesting(value, PRINTED_DEPTH_MAX) > PRINTED_DEPTH_MAX) {
        throw refusedHere('output_too_deep', 'none', 'The value is nested deeper than the CLI prints', `past ${PRINTED_DEPTH_MAX} lists and objects`);
    }
}

/**
 * What a terminal acts on rather than shows: the C0 and C1 controls and DEL, which move the cursor, rewrite a line or a window's title;
 * the bidirectional marks, embeddings, overrides and isolates, which reorder what is shown; the separators of lines and paragraphs.
 */
const UNPRINTABLE = /[\p{Cc}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu;

/** A character as JSON's escape writes it: `\u` and four hexadecimal digits. */
const escapeOf = (character: string): string => `\\u${(character.codePointAt(0) as number).toString(16).padStart(4, '0')}`;

/** `text` cut at `max` characters, a mark where it was cut. */
function cut(text: string, max: number): string {
    const characters = Array.from(text);
    return characters.length <= max ? text : `${characters.slice(0, max).join('')}\u2026`;
}

/** A text as the CLI shows it a person: redacted, each character a terminal acts on written as its escape, cut at `max` if given. */
export function printable(text: string, max?: number): string {
    const shown = redact(text).replace(UNPRINTABLE, escapeOf);
    return max === undefined ? shown : cut(shown, max);
}

/** The mark of what a cut left out of a list or an object, its last item: the ellipsis a cut text ends with, and how many. */
const cutMark = (left: number): string => `\u2026 ${left} more`;

/**
 * A JSON value a peer wrote, as the CLI prints it -- a refusal's members, past the stop of a document a program resumes from --: every string
 * in it, a member's name among them, redacted and only then cut at PRINTED_TEXT_MAX, so that no head of a secret survives a cut inside it; each
 * list and object cut at its first PRINTED_ITEMS_MAX items, a last item counting what the cut left out.
 */
function bounded(value: unknown): unknown {
    if (typeof value === 'string') return cut(redact(value), PRINTED_TEXT_MAX);
    if (Array.isArray(value)) {
        const kept = value.slice(0, PRINTED_ITEMS_MAX).map((item) => bounded(item));
        return value.length > PRINTED_ITEMS_MAX ? [...kept, cutMark(value.length - PRINTED_ITEMS_MAX)] : kept;
    }
    if (value !== null && typeof value === 'object' && !(value instanceof Secret)) {
        const members = Object.entries(value);
        const kept = members.slice(0, PRINTED_ITEMS_MAX).map(([name, member]) => [bounded(name), bounded(member)]);
        return Object.fromEntries(members.length > PRINTED_ITEMS_MAX ? [...kept, ['\u2026', cutMark(members.length - PRINTED_ITEMS_MAX)]] : kept);
    }
    return value;
}

/**
 * The members of a printed problem a peer could have written: the declared problem's, which are all a client keeps of a peer's
 * (packages/sdk/src/client.ts, problemOf), and the request's id, off the answer's header. None of the members the client adds of its own
 * is among them (a document's stop; a credential its store did not take or confirm, what it replaced, that store and its recovery).
 */
const PEER_MEMBERS: ReadonlySet<string> = new Set([...Object.keys((SCHEMAS.Problem as { readonly properties: Readonly<Record<string, unknown>> }).properties), 'requestId']);

/** A refusal's problem as the CLI prints it and the MCP tool's result carries it, but for its next step, which each puts in (stepOf): each member a peer could have written redacted, then bounded. */
export function printedProblem(error: GenesysBrainError): Readonly<Record<string, unknown>> {
    return Object.fromEntries(Object.entries(error.toProblem()).map(([name, member]) => [name, PEER_MEMBERS.has(name) ? bounded(member) : member]));
}

export type Format = 'json' | 'ndjson' | 'text';

/** The exit statuses of the CLI, by the class of the outcome. */
export const EXIT = Object.freeze({
    ok: 0,
    other: 1,
    usage: 2,
    authenticate: 3,
    askAdmin: 4,
    notFound: 5,
    conflict: 6,
    retryable: 7,
});

/** The actions of exit status 3: the credential, the proof or the session's use. */
const AUTHENTICATE_ACTIONS: ReadonlySet<string> = new Set(['reauthenticate', 'restart_login', 'sign_request', 'seal_request', 'use_edge', 'use_admin_session', 'use_data_session']);

/** The actions of exit status 6: a conflict a retry does not answer, or one left after the retries. */
const CONFLICT_ACTIONS: ReadonlySet<string> = new Set(['use_new_idempotency_key', 'reseal', 'refresh_certificates']);

/**
 * The exit status of a refusal, by its action; by whether a retry may answer it, which a later release's says beside an action the CLI reads
 * as none; and by its status for what is not found.
 */
export function exitStatusOf(error: GenesysBrainError): number {
    if (error.action === 'fix_request') return EXIT.usage;
    if (AUTHENTICATE_ACTIONS.has(error.action)) return EXIT.authenticate;
    if (error.action === 'ask_admin') return EXIT.askAdmin;
    if (CONFLICT_ACTIONS.has(error.action)) return EXIT.conflict;
    if (error.action === 'retry' || error.retryable) return EXIT.retryable;
    if (error.status === 404) return EXIT.notFound;
    return EXIT.other;
}

/** Where the CLI writes: the process's two streams, or a suite's. */
export type Streams = { readonly out: (text: string) => void; readonly err: (text: string) => void };

/** A value of a diagnostic printed whole (whole()). */
class Whole {
    readonly text: string;

    constructor(text: string) {
        this.text = text;
    }
}

/**
 * `text` put in a diagnostic whole: an address to sign in at, a command that recovers, a path the person named, a refusal's next step,
 * whoever wrote it, the CLI's own words -- redacted and printable as every value is, never cut, since a part of it is another address,
 * command, path or step.
 */
export const whole = (text: string): Whole => new Whole(text);

/** What a terminal acts on rather than shows, but the line's end: what a diagnostic's own words write as its escape, their line breaks kept. */
const UNPRINTABLE_BUT_LINE_END = new RegExp(`(?!\\n)${UNPRINTABLE.source}`, 'gu');

/**
 * A diagnostic on the stderr, and THE ONE WAY THE CLI WRITES THERE, so that no value reaches it raw -- a session's expiry, a logout's
 * failure, an answer's key id -- (tools/clients/printed.test.ts reads apps/cli/src for a write anywhere else). Written as a template, its
 * words the CLI's own and its values not; a newline ends it.
 */
export function printDiagnostic(streams: Pick<Streams, 'err'>): (words: TemplateStringsArray, ...values: readonly unknown[]) => void {
    return (words, ...values) => {
        // Each value redacted of the secrets the process knows, each character a terminal acts on written as its escape -- a line's end
        // among them, so that no value makes a line of its own --, and cut at PRINTED_TEXT_MAX, but for one that whole() hands over; the
        // words keep their own line breaks, any other character a terminal acts on in them written as its escape too.
        const parts = words.map((word, i) => {
            const value: unknown = values[i];
            const put = i >= values.length ? '' : value instanceof Whole ? printable(value.text) : printable(String(value), PRINTED_TEXT_MAX);
            return word.replace(UNPRINTABLE_BUT_LINE_END, escapeOf) + put;
        });
        // The line redacted once more whole, so that no secret survives across its parts.
        streams.err(`${redact(parts.join(''))}\n`);
    };
}

/**
 * Why replies asked in clear came masked by a level, and what opens each: on the stderr their reasons and the levels that forbid their
 * families (each family's `by`), then each level's next step (CLEAR_STEPS), each said once however many the replies -- a walk's pages.
 * None for a presentation rendered, asked masked, or whose path renders none of it (MODE_UNSUPPORTED).
 */
export function printClearSteps(streams: Pick<Streams, 'err'>, presentations: readonly unknown[]): void {
    const reasons: string[] = [];
    const forbidding = new Set<unknown>();
    for (const presentation of presentations) {
        // Read member by member, never held to this release's form of one: a later release's may hold more, and still says why.
        if (!isObject(presentation) || presentation.effective !== 'masked' || presentation.requested === 'masked') continue;
        const { degradedReason, families } = presentation;
        if (typeof degradedReason !== 'string' || degradedReason === 'MODE_UNSUPPORTED') continue;
        if (!reasons.includes(degradedReason)) reasons.push(degradedReason);
        for (const exit of isObject(families) ? Object.values(families) : []) {
            if (isObject(exit) && exit.exit === 'forbidden' && Array.isArray(exit.by)) for (const level of exit.by) forbidding.add(level);
        }
    }
    if (reasons.length === 0) return;
    const levels = EXIT_LEVELS.filter((level) => forbidding.has(level));
    const others = [...forbidding].filter((level) => !(EXIT_LEVELS as readonly unknown[]).includes(level));
    const say = printDiagnostic(streams);
    say`gb: the reply is masked, ${reasons.join(', ')}${levels.length + others.length === 0 ? '' : `: the clear is forbidden by ${[...levels, ...others].join(', ')}`}`;
    for (const level of levels) say`gb: next step: ${whole(CLEAR_STEPS[level])}`;
    // A level a later release has, or a reason no level gives: what opens the clear is in that release's CLI.
    if (levels.length === 0 || others.length > 0) say`gb: next step: ${whole(TO_ITS_RELEASE)}.`;
}

/** A reply's step in text (printClearSteps); none in JSON or NDJSON, whose program reads the reply's presentation itself. */
export function printMaskedStep(streams: Pick<Streams, 'err'>, format: Format, reply: unknown): void {
    if (format === 'text') printClearSteps(streams, [(reply as { readonly presentation?: unknown } | null)?.presentation]);
}

/** The banner (banner.ts) on the stderr, through its one printer as the CLI's own words: whole, its line breaks kept. */
export function printBanner(streams: Pick<Streams, 'err'>, banner: string): void {
    printDiagnostic(streams)(Object.assign([banner], { raw: [banner] }));
}

/**
 * An object whose members' names hold a secret the process knows, made again with each name redacted; any other as it is. JSON.stringify
 * hands its replacer a member's name and lets it change none, so a name a peer wrote -- an answer of an open schema, a member named by
 * the bearer -- is redacted where its object is handed over.
 */
function namesRedacted(member: object): object {
    const entries = Object.entries(member);
    return entries.some(([name]) => redact(name) !== name) ? Object.fromEntries(entries.map(([name, item]) => [redact(name), item])) : member;
}

/**
 * A value as JSON, a Secret printed as its redaction and every string, and every member's name, redacted of the secrets the process knows:
 * a secret never leaves a value printed here. JSON escapes the C0 controls; the others a terminal acts on it writes as they are, so they
 * are written here as their escapes, which read as the same JSON.
 */
export const jsonText = (value: unknown): string => JSON.stringify(value, (_key, member: unknown) => (member instanceof Secret ? member.toJSON()
    : typeof member === 'string' ? redact(member)
        : member !== null && typeof member === 'object' && !Array.isArray(member) ? namesRedacted(member) : member))
    .replace(UNPRINTABLE, escapeOf);

/** A value as a person reads it: one member a line, nested values as JSON; each text printable and, given `max`, cut at it. */
function textOf(value: unknown, max?: number): string {
    if (value === null || typeof value !== 'object') return printable(String(value), max);
    return Object.entries(value as Record<string, unknown>)
        .map(([key, member]) => `${printable(key)}: ${typeof member === 'object' && member !== null ? jsonText(member) : printable(String(member), max)}`).join('\n');
}

/**
 * A reply rendered in clear as a person reads it, in text: each tag and handle beside a value shown in its place -- a row's text, its
 * brief's texts, the words of what displaces it and the values beside its statement, an answer's text and what a release found beside it, a
 * plan's steps --, every other as it stands, the lists of values dropped; another reply as it came.
 */
export function inPlace(result: unknown): unknown {
    if (result === null || typeof result !== 'object' || Array.isArray(result)) return result;
    const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
    const valuesOf = (list: unknown): TagValue[] => (Array.isArray(list) ? list.filter((v): v is TagValue => isObject(v) && typeof v.tag === 'string') : []);
    const shown = (member: unknown, values: readonly TagValue[]): unknown => (typeof member === 'string' ? shownText(member, values)
        : Array.isArray(member) ? member.map((m) => shown(m, values)) : isObject(member) ? Object.fromEntries(Object.entries(member).map(([k, v]) => [k, shown(v, values)])) : member);
    const r = result as Readonly<Record<string, unknown>>;
    const out: Record<string, unknown> = { ...r };
    if (Array.isArray(r.data)) {
        out.data = r.data.map((row) => {
            if (!isObject(row) || (row.values === undefined && row.briefValues === undefined && row.nowValues === undefined && row.besideValues === undefined)) return row;
            const { values, briefValues, nowValues, besideValues, ...rest } = row;
            return { ...rest, text: shown(rest.text, valuesOf(values)), ...(rest.brief === undefined ? {} : { brief: shown(rest.brief, valuesOf(briefValues)) }),
                ...(isObject(rest.displaced) && nowValues !== undefined ? { displaced: { ...rest.displaced, now: shown(rest.displaced.now, valuesOf(nowValues)) } } : {}),
                ...(besideValues === undefined ? {} : Object.fromEntries(SEARCH_BESIDE.flatMap((why) => (rest[why] === undefined ? [] : [[why, shown(rest[why], valuesOf(besideValues))]])))) };
        });
    }
    if (isObject(r.answer) && r.answer.values !== undefined) {
        const { values, ...answer } = r.answer;
        out.answer = { ...answer, text: shown(answer.text, valuesOf(values)) };
    }
    const answered = out.answer;
    if (isObject(answered) && isObject(answered.releasedPart)) {
        const { values, ...part } = answered.releasedPart;
        out.answer = { ...answered, releasedPart: { ...part, text: shown(part.text, valuesOf(values)) } };
    }
    if (isObject(r.data) && r.data.values !== undefined) {
        const { values, ...data } = r.data;
        out.data = shown(data, valuesOf(values));
    }
    return out;
}

/** A command's result printed in its format: a list's items one a line in NDJSON. */
export function printResult(streams: Streams, format: Format, value: unknown): void {
    if (value === null || value === undefined) return;
    heldToPrintedDepth(value);
    if (format === 'ndjson') {
        const items = typeof value === 'object' && value !== null && Array.isArray((value as { data?: unknown }).data) ? (value as { data: unknown[] }).data : [value];
        for (const item of items) streams.out(`${jsonText(item)}\n`);
        return;
    }
    streams.out(format === 'text' ? `${textOf(value)}\n` : `${jsonText(value)}\n`);
}

/** The lines of a help as a person reads it (help.ts), on the stdout, each printable. */
export function printLines(streams: Pick<Streams, 'out'>, lines: readonly string[]): void {
    streams.out(`${lines.map((line) => printable(line)).join('\n')}\n`);
}

/** A system call's name as the runtime writes it on the error of one, `open`, `rename`, `getaddrinfo`: one word of lowercase letters. */
const SYSTEM_CALL = /^[a-z]+$/;

/**
 * A failure of the CLI's own as a refusal says it, of what it admits alone, the error's or its cause's: a system call's by the call and
 * its code, one of a code alone by the code (packages/sdk/src/client.ts, platformCodeOf); any other by nothing, null. Never its message, which quotes what it
 * was handed -- a path, a host, a library's or a peer's words --, nor a field of another form.
 */
export function failureOf(error: unknown): string | null {
    for (const failed of [error, (error as { readonly cause?: unknown } | null)?.cause]) {
        const code = platformCodeOf(failed);
        if (code === null) continue;
        const call = (failed as { readonly syscall?: unknown }).syscall;
        return typeof call === 'string' && SYSTEM_CALL.test(call) ? `${call} failed: ${code}` : code;
    }
    return null;
}

/** A failure that is none of the client's refusals, as the refusal that says it: by what failureOf admits of it, and the step of a failure of the CLI's own. */
export const failedHere = (error: unknown): GenesysBrainError => refusedHere('internal', 'none', 'The CLI failed', failureOf(error) ?? undefined, { nextStep: FAILED_HERE });

/**
 * A failure a diagnostic names: a refusal by its code and its words, the CLI's or the core's, its step the outcome's, said apart; any other
 * as failureOf says it, or as the CLI's own.
 */
export const failureSaid = (error: unknown): string => (error instanceof GenesysBrainError ? `${error.code}: ${error.detail ?? error.title}` : failureOf(error) ?? 'a failure of the CLI\'s own');

/** The causes of a refusal made here that the caller fixes in what it gave: a line the CLI does not read, an input the client cannot send. */
const OF_WHAT_WAS_GIVEN: ReadonlySet<string> = new Set(['usage', 'invalid_request', 'malformed_idempotency_key']);

/**
 * A refusal's next step as the SDK gives it, of which what the core wrote is cut as any text of a peer's, redacted before (GenesysBrainError):
 * what the SDK says after it, that a write may have been made, is the client's own word, and whole.
 */
export function stepSaid({ nextStep, problem }: GenesysBrainError): string | null {
    const core = problem?.nextStep;
    return nextStep === null || typeof core !== 'string' || !nextStep.startsWith(core) ? nextStep : `${cut(core, PRINTED_TEXT_MAX)}${nextStep.slice(core.length)}`;
}

/** What a command line says of a write it may have made: what to do, and whether the line given again so is the same write; where it is another, that alone is the step. */
export type Written = { readonly said: string; readonly again: boolean };

/**
 * A refusal on its way to where it is printed, with what printing it takes (printRefusal): what its line sent, and what is said of a write it
 * may have made. Thrown where the command knows both, and printed past the command's end, once all it opened is closed: a refusal is the last
 * thing said, its next step the last line.
 */
export class Refusal extends Error {
    readonly error: GenesysBrainError;
    readonly sent: unknown;
    readonly written: Written | null;

    constructor(error: GenesysBrainError, sent: unknown = undefined, written: Written | null = null) {
        super(error.message);
        this.error = error;
        this.sent = sent;
        this.written = written;
    }
}

/** Whether what was thrown is a refusal, whether or not its command says more of it: anything else is a failure. */
export const isRefusal = (thrown: unknown): thrown is GenesysBrainError | Refusal => thrown instanceof Refusal || thrown instanceof GenesysBrainError;

/**
 * The next step of a refusal, by its cause: what was given here, given again as `given` says, the door's own words; any other, the one
 * the SDK gives it, the core's refusals' among them (stepSaid). Never the operation's, which its help and gb describe say. `written`, of a write that
 * may have been made: said where the SDK says what its error holds, or after the core's own step; of a line that is another write, alone, since
 * any other step has the same one asked again.
 */
export function stepOf(error: GenesysBrainError, given: string, written: Written | null = null): string | null {
    if (written?.again === false) return written.said;
    const step = error.status === null && OF_WHAT_WAS_GIVEN.has(error.code) ? given : stepSaid(error);
    return written === null ? step : saidInstead(step, CLIENT_STEPS.written_under, written.said) ?? (step === null ? written.said : `${step} ${written.said}`);
}

/**
 * The step of a failure a diagnostic quoted (failureSaid), once, on a line of its own after it as a refusal's step is printed: a refusal's,
 * where it has one; none of any other, which says none.
 */
export function printStepOf(streams: Pick<Streams, 'err'>, error: unknown): void {
    const step = error instanceof GenesysBrainError ? stepSaid(error) : null;
    if (step !== null) printDiagnostic(streams)`gb: next step: ${whole(step)}`;
}

/** What a command line gives again: what the help of the command it names, `gb memories ingest`, prints; with none, every command's. */
const lineGiven = (command: string | null): string => (command === null ? 'gb --help lists every command, and gb <command> --help prints what each takes: give the line again by them.'
    : `${command} --help prints what the command takes: give the line again by it.`);

/** What a JSON Pointer leads to in what was sent, or nothing. */
function sentAt(sent: unknown, pointer: string): unknown {
    return pointer.split('/').slice(1).reduce<unknown>((held, name) => (held !== null && typeof held === 'object' ? (held as Readonly<Record<string, unknown>>)[name.replaceAll('~1', '/').replaceAll('~0', '~')] : undefined), sent);
}

/**
 * A refusal printed: the problem on the stdout, a line on the stderr, each bounded and printable; and in the JSON and on a line of its own,
 * past that bound where the client's own words are, the command that recovers, which no peer writes and a person runs, and last the next step
 * of its cause (stepOf); `command` the one the refused line names, as its help is asked, or null. Of what the line sent the stderr alone says,
 * to the person who wrote it, the words a declared type is refused for; and the key and the ids of a write perhaps made are held only where
 * they make the line the same write again.
 */
export function printRefusal(streams: Streams, format: Format, refused: GenesysBrainError | Refusal, command: string | null = null): number {
    const { error, sent, written } = refused instanceof Refusal ? refused : new Refusal(refused);
    const step = stepOf(error, lineGiven(command), written);
    const { write, ...said } = printedProblem(error);
    const problem: Readonly<Record<string, unknown>> = { ...said, ...(write === undefined || written?.again === false ? {} : { write }), ...(step === null ? {} : { nextStep: step }) };
    streams.out(format === 'text' ? `${textOf(problem, PRINTED_TEXT_MAX)}\n` : `${jsonText(problem)}\n`);
    const say = printDiagnostic(streams);
    say`gb: ${error.code}: ${error.detail ?? error.title}`;
    // Each issue, whatever the status, by where it stands -- a parameter's name, a body's pointer; a name the operation does not declare by
    // its place, which its message says -- its code and its message, the schema's or the core's words, and the words of the person's own it is
    // about where it tells their place in a text: what a person fixes, whatever the command.
    const issues = Array.isArray(problem.issues) ? problem.issues : [];
    for (const issue of issues as ReadonlyArray<Readonly<Record<string, unknown>>>) {
        if (issue === null || typeof issue !== 'object' || typeof issue.code !== 'string') continue;
        const message = typeof issue.message === 'string' ? `: ${issue.message}` : '';
        // A later release's issue may say its place otherwise than by either: its code and its words, no place.
        const place = typeof issue.name === 'string' ? [issue.in, issue.name].filter((part) => typeof part === 'string' && part !== '').join(' ')
            : typeof issue.path === 'string' ? `body ${issue.path}` : '';
        // Of a version declared by its type's id, the name read is the catalog's, which the line did not write: the id is none of the words.
        const words = error.code === 'type_holds_data' && typeof issue.path === 'string' && issue.path !== '/typeId' ? wordsHeld(issue.message, sentAt(sent, issue.path)) : null;
        say`gb: issue: ${place === '' ? '' : `${place}: `}${issue.code}${message}${words === null ? '' : `: "${words}"`}`;
    }
    // The request it answers, whose line whoever runs the installation finds by this id: the SDK's reading of GB-Request-Id.
    if (error.requestId !== null) say`gb: to report it, this request's id: ${error.requestId}`;
    if (typeof problem.recovery === 'string') say`gb: to recover: ${whole(problem.recovery)}`;
    else if (typeof problem.recoveryTemplate === 'string') say`gb: to recover, <path> a new file of yours: ${whole(problem.recoveryTemplate)}`;
    if (step !== null) say`gb: next step: ${whole(step)}`;
    return exitStatusOf(error);
}

/**
 * A call an opened tool refused (packages/surface, TOOL_REFUSALS), said on the stderr as a refusal is, its code, its words and its next step,
 * beside the reply the stdout holds whole; one of a core of 1.0.x, which says neither code nor step, by its words alone.
 */
export function printToolRefusal(streams: Pick<Streams, 'err'>, data: unknown): void {
    const { error, code, nextStep } = (data ?? {}) as { readonly error?: unknown; readonly code?: unknown; readonly nextStep?: unknown };
    if (typeof error !== 'string') return;
    const say = printDiagnostic(streams);
    say`gb: the tool refused the call: ${typeof code === 'string' ? `${code}: ` : ''}${error}`;
    if (typeof nextStep === 'string') say`gb: next step: ${nextStep}`;
}

/** A schema's forms: itself, or a union's, each of theirs in turn. */
const formsOf = (schema: Json | undefined, resolve: Resolver): JsonObject[] => {
    const form = deref(schema, resolve);
    if (!isObject(form)) return [];
    const forms = [form.oneOf, form.anyOf].flatMap((union) => (Array.isArray(union) ? union : []));
    return forms.length === 0 ? [form] : forms.flatMap((one) => formsOf(one, resolve));
};

/** `value` with the members alone that one of its schema's forms names, at every depth, and how many it leaves out. */
function known(value: unknown, schemas: ReadonlyArray<Json | undefined>, resolve: Resolver): { readonly value: unknown; readonly left: number } {
    const forms = schemas.flatMap((schema) => formsOf(schema, resolve));
    if (Array.isArray(value)) {
        const items = value.map((item) => known(item, forms.map((form) => form.items), resolve));
        return { value: items.map((item) => item.value), left: items.reduce((sum, item) => sum + item.left, 0) };
    }
    if (value === null || typeof value !== 'object') return { value, left: 0 };
    let left = 0;
    const kept: Array<readonly [string, unknown]> = [];
    for (const [name, member] of Object.entries(value)) {
        const named = forms.flatMap((form) => (isObject(form.properties) && Object.hasOwn(form.properties, name) ? [form.properties[name]] : []));
        if (named.length === 0) {
            left += 1;
            continue;
        }
        const held = known(member, named, resolve);
        left += held.left;
        kept.push([name, held.value]);
    }
    return { value: Object.fromEntries(kept), left };
}

/**
 * The projection of a response that carried a secret, as its command's output declares it: the members of the response the declared stdout
 * names but the ones it omits, and `stored`; held to that schema as an answer is to its own (opened.ts), never printed when it does not hold
 * it. `left` counts the members, at any depth, that a later release's answer holds and this CLI does not know: any of them may be a secret.
 */
export function projectionOf(output: CliOutput, response: Readonly<Record<string, unknown>>, stored: Stored | null): { readonly printed: Readonly<Record<string, unknown>>; readonly left: number } {
    if (output.kind !== 'projection' || output.stdout === undefined) throw refusedHere('projection_invalid', 'none', 'The output is no projection');
    const omitted = new Set(output.omit ?? []);
    const stdout = output.stdout as Json;
    const resolve = resolverOf(stdout);
    const { value, left } = known(Object.fromEntries(Object.entries(response).filter(([name, member]) => !omitted.has(name) && !(member instanceof Secret))), [stdout], resolve);
    const printed = { ...(value as Readonly<Record<string, unknown>>), stored };
    // Its own components resolved in the opened schema, not in the closed one it was made of.
    const read = opened(stdout, { resolve });
    const errors = validate(printed as unknown as Json, read, resolverOf(read));
    if (errors.length > 0) {
        throw refusedHere('projection_invalid', 'none', 'The projection does not hold the stdout the view declares', errors.slice(0, 3).join('; '));
    }
    return { printed, left };
}

/** What brings the CLI to what it does not know of an answer: the release the installation runs, which the document it serves names. */
export const TO_ITS_RELEASE = 'bring the CLI to the release the installation runs, the version gb describe prints under info';

/** A projection printed (projectionOf), and on the stderr how many members of the answer it leaves out, never their names nor their values. */
export function printProjection(streams: Streams, format: Format, output: CliOutput, response: Readonly<Record<string, unknown>>, stored: Stored | null): void {
    const { printed, left } = projectionOf(output, response, stored);
    printResult(streams, format, printed);
    if (left === 0) return;
    const say = printDiagnostic(streams);
    say`gb: ${left} ${left === 1 ? 'member' : 'members'} of the answer left out of what it printed: this CLI does not know ${left === 1 ? 'it' : 'them'}, and what it does not know may be a secret`;
    say`gb: next step: ${whole(TO_ITS_RELEASE)}.`;
}
