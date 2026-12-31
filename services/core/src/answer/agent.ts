// An agent's answer: steps of one completion each, the masker's, of the purpose `reason`,
// each reading the masked question, its first context, the tools and the steps so far, the oldest left out past AGENT_HISTORY_CHARACTERS,
// and answering a tool's call or the answer, masked before the core reads it (packages/masker-wire, completion.ts). AGENT_MOST_STEPS steps
// at most, the last offering the answer alone, as every step does once the request's time left holds no tool's step beside the answer's.
// An answer is taken by where it says it comes from, never by its words: the memory's where its rows or handles hold it up, complete as
// the reads it rests on say (reads.ts); it goes back once for each reason -- forms no read showed, but the tags the masker wrote for words
// the sources hold, the memory's on nothing shown, before any read, partial after reads but on a point of its first context's list alone,
// beyond the memory before AGENT_LEAST_READS reads --, then stands where it holds. An end with no answer says why, the one check that ended
// it -- a step declined, no time, no step read, forms again, nothing shown again --, and what to do next, a kept answer standing. The
// asker is read nowhere.

import {
    AGENT_MOST_STEPS, AGENT_STEP_MS, AGENT_TOOL_MEMBERS, AGENT_TOOL_NAMES, NO_ANSWER_ACTIONS, NO_ANSWER_TEXTS, listedIn, restingRowsOf, type AgentToolName, type AnswerFrom,
    type CompletionModelCall, type CompletionStep, type NoAnswerCause, type PlacedStep,
} from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import type { ToolCall } from '../search/tools.ts';
import type { AnswerMember, RestingRow, ResultLedger } from './contract.ts';
import type { Complete } from './direct.ts';
import { agentPrompt, contextText, directLength, handlesIn, tagFormsIn, tagsIn, threadLength, writesAmount, type AnswerPrompt, type Classes, type FirstContext } from './prompts.ts';
import { identitiesOf } from '../search/lexical.ts';
import { leavesATag, stepsUntied, type NameShown, type ShownBefore, type ToolStep } from './releasedSteps.ts';
import { RESTS_ON_NO_READ, ReadLedger, type Completeness, type PartialRead, type ReadSets, type Resting, type ShownRows } from './reads.ts';

/** The characters of the steps so far a step's prompt holds at most: the oldest left out past them, a line saying how many. */
export const AGENT_HISTORY_CHARACTERS = 80_000;
/** The reads an agent makes before its answer beyond the memory is taken: calls that read the memory, a computation on plain numbers alone none. */
export const AGENT_LEAST_READS = 3;
/** What the reply keeps past the last step: provisional, as the deadline is. A step's budget is its completion's, AGENT_STEP_MS at the most. */
export const REPLY_MARGIN_MS = 2_000;
/** The note to an answer given before any read: the first search is never a whole set. */
export const FIRST_SEARCH_NOTE = 'You answer from the first search alone, which shows the passages nearest the question and never a whole set. '
    + 'Read the memory first: where the question asks for every item, a count, a total, a list, a highest, a comparison or a path, read the whole '
    + 'set, page after page, under every form of its entity; where it asks one fact the rows state, give the same answer again.';
/** The note to an answer of the memory that rests on nothing the request showed: its rows, or what it says of where it comes from. */
export const UNSUPPORTED_NOTE = 'Your answer says it comes from the memory, and lists no row a reply showed nor cites a handle of a computation that read the memory: '
    + 'list the rows it rests on, each as a reply showed it, then answer again; where the memory does not hold the answer, say so in "from".';
/** What a partial read lacks, as the note to a partial answer names it: by why it is partial and its tool, a graph's in its own words. */
function lackOf(read: PartialRead): string {
    if (read.why === 'ranked') return 'a search shows the nearest rows alone, never a whole set: read the set they belong to whole';
    if (read.tool === 'private') return 'its reply shows a part of its rows ("rows_total"): narrow its rows -- their filters, "lines", "from", "to" -- to read them whole';
    if (read.why === 'cut' && read.tool === 'records') {
        return 'it lists a part of the documents you may read, and no tool lists those past it: "search" finds them, each row with its document\'s '
            + 'brief, and "records" with "doc", and "read", take any of them by its id';
    }
    if (read.why === 'cut') {
        return 'its summary shows a part of its lists: read its records and passages with "list", a person\'s candidates with "list": "candidates"; '
            + 'no tool lists its roles and forms past those shown';
    }
    if (read.tool === 'graph') return 'its reply says "complete": false: read the rest as its "how_to_read_the_rest" says';
    return 'its set was not read from its first page to a reply that says "complete": read its next pages, each from the "next_cursor" the one before gave';
}
/** A partial read as the note names it: the first search, the first context's list of documents or its summary of an entity, or a step's tool. */
const readName = (read: PartialRead): string => (read.step > 0 ? `step ${read.step}'s "${read.tool}"`
    : read.tool === 'search' ? 'the first search' : read.tool === 'records' ? 'the first context\'s list of documents'
        : `the first context's summary of ${String(read.call?.tag)}`);
/** The note to a partial answer after reads: each read it rests on that is not whole, and what it lacks; or that it rests on no read. */
export function partialNote(reads: readonly PartialRead[]): string {
    const again = 'then answer again; where no tool holds more, give the same answer again.';
    if (reads.length === 0) return `Your answer rests on no read of the memory: no reply showed its rows, and no computation its handles read. Read the memory, ${again}`;
    const named = reads.map((read) => `${readName(read)}: ${lackOf(read)}`).join('; ');
    return `Your answer rests on reads that did not read their set whole -- ${named}. Read what each lacks, ${again}`;
}

/** The refusal a step's model declined with, as the request's outcome names it. */
export type Declined = 'model_refused';

/** An agent's answer: its text, whether it is stated, whether it is complete and its partial reads, its rows and handles, its steps and calls. */
export type AgentAnswer<R = unknown> = Completeness & {
    readonly text: string; readonly stated: boolean; readonly restsOn: readonly RestingRow[]; readonly handles: readonly string[];
    readonly steps: number; readonly toolCalls: number;
    /** Where its model says it comes from, where an answer came. */
    readonly from?: AnswerFrom;
    /** Each unit two documents state in a computation the answer rests on; absent where there is none. */
    readonly unitsStatedTwice?: Resting['unitsStatedTwice'];
    /** How many such units in all, where those computations count more than they show; absent otherwise. */
    readonly unitsStatedTwiceTotal?: number;
    /** The refusal a step's model declined with, which ended the agent with its kept answer or none; absent where none did. */
    readonly declined?: Declined;
    /** Where its last answer is a release that answered (serve.ts, releaseAt): the release, which ends the request. */
    readonly released?: R;
    /** Why no answer came, where none did: its text NO_ANSWER_TEXTS' (packages/masker-wire, answer.ts). */
    readonly noAnswer?: NoAnswerCause;
};

/** The answer member of an agent's answer (contract.ts): its members, its units stated twice and how many in all where any, why none came. */
export function memberOf(want: AnswerMember['want'], agent: AgentAnswer): AnswerMember {
    return {
        want, text: agent.text, stated: agent.stated, ...(agent.from === undefined ? {} : { from: agent.from }), complete: agent.complete, partialReads: agent.partialReads,
        reasoned: true, steps: agent.steps, restsOn: agent.restsOn, handles: agent.handles, ...(agent.unitsStatedTwice === undefined ? {} : { unitsStatedTwice: agent.unitsStatedTwice }),
        ...(agent.unitsStatedTwiceTotal === undefined ? {} : { unitsStatedTwiceTotal: agent.unitsStatedTwiceTotal }),
        ...(agent.noAnswer === undefined ? {} : { noAnswer: { cause: agent.noAnswer, action: NO_ANSWER_ACTIONS[agent.noAnswer] } }),
    };
}

/**
 * What a release asks its model, the marked names' tags in place: its prompt, its steps as written, its amounts' place. Whole, as its names are tied
 * by; and once they are, for the release itself, its steps with nothing that ties one of them to a tag it leaves (releasedSteps.ts).
 */
export type ReleaseModel = Pick<CompletionModelCall, 'prompt' | 'written' | 'amountsAt'> & Pick<AnswerPrompt, 'maskedAt'>;
export type ReleaseAsked = (shown?: readonly NameShown[]) => ReleaseModel;
/**
 * The release at the agent's last answer, `asked` what it asks its model, `reads` the agent's reads and `steps` its steps with it: the release,
 * which the request serves, or none where no marked name ties or it could not answer, the agent asking its last step on.
 */
export type Released<R = unknown> = (asked: ReleaseAsked, reads: ReadLedger, steps: number) => Promise<R | null>;

export type AgentInput<R = unknown> = {
    /** A step's completion, its source the rows shown so far (serve.ts). */
    readonly complete: Complete;
    readonly context: FirstContext;
    readonly tools: { call(name: string, call: ToolCall, nameKeys: readonly string[]): Promise<{ readonly reply: unknown } & ReadSets>; readonly shown: ShownRows };
    readonly ledger: ResultLedger;
    readonly signal: AbortSignal;
    /** The milliseconds left before the request's deadline. */
    readonly timeLeft: () => number;
    /** Whether its request marks names none was shown yet: each step offers the answer they are shown to (answer_with_values). */
    readonly values?: boolean;
    /** Whether a chat's turn offers each step's model the remember tool (prompts.ts, REMEMBER_RULES). */
    readonly remember?: boolean;
    /** The release a step that asks for it ends the agent with. */
    readonly release?: Released<R>;
    /** The classes of the identities a step's prompt shows (serve.ts); absent, no step is told which of its tags are one thing. */
    readonly classes?: (ids: readonly string[]) => Promise<Classes>;
    /** A direct answer of the memory that leaves parts of its question: kept from the start, as an answer a note sent back is. */
    readonly kept?: Omit<AgentAnswer<R>, 'steps' | 'toolCalls'>;
};

/** A step's completion that failed as another try may pass: its model's call, or its time, run out. */
const retryable = (error: unknown): error is MaskerRefused => error instanceof MaskerRefused && (error.refusal === 'model_unavailable' || error.refusal === 'deadline_passed');

/** What a call the completion held back is told, a tool's error: a member no entry names by its name, masked; one of no form, or naming no catalog's name, by its path. */
function heldError(step: Extract<CompletionStep, { kind: 'held' }>): string {
    const takes = step.tool === 'private' ? 'the keys its "op" reads' : Object.keys(AGENT_TOOL_MEMBERS[step.tool]).map((member) => `"${member}"`).join(', ');
    if (step.strays.length > 0) return `unknown key "${step.strays[0]}": ${step.tool} takes ${takes}`;
    if (step.malformed.length > 0) return `${step.malformed.map((path) => `"${path}"`).join(', ')} of "${step.tool}" holds none of its forms: it takes ${takes}, each as the tools say`;
    return `${step.uncatalogued.map((path) => `"${path}"`).join(', ')} names no type or field the catalog holds: name one the first context's catalog lists`;
}

/**
 * A step of the history: its line as a prompt holds it; its size, a step its model wrote counted as its masked form, which the core reads;
 * where that step stands, its place in the line and its index among the steps sealed, the line holding nothing there; and what the line is made of,
 * its number, the step masked and, of a tool's, the tool and its reply.
 */
type HistoryLine = { readonly line: string; readonly size: number; readonly place?: { readonly at: number; readonly step: number };
    readonly of?: { readonly step: number; readonly masked: string; readonly read?: ToolStep } };
type HeldSteps = { readonly lines: readonly string[]; readonly places: ReadonlyArray<{ readonly line: number; readonly at: number; readonly step: number }>; readonly whole: boolean; readonly kept: readonly HistoryLine[] };

/**
 * The steps so far as a prompt holds them, a line each: the newest whole, the oldest left out past the bound, a line saying how many; and
 * whether none is left out, for a step left out moves every one after it, and no later prompt repeats them where they stood.
 */
function keptSteps(history: readonly HistoryLine[]): HeldSteps {
    const kept: HistoryLine[] = [];
    let size = 0;
    for (const line of [...history].reverse()) {
        if (size + line.size + 1 > AGENT_HISTORY_CHARACTERS) break;
        kept.unshift(line);
        size += line.size + 1;
    }
    const dropped = history.length - kept.length;
    return heldAs(kept, dropped === 0 ? [] : [`(${dropped} earlier step${dropped === 1 ? ' is' : 's are'} left out here, the oldest first)`]);
}

/** The steps `kept`, a line each past `head`, which says how many before them are left out. */
const heldAs = (kept: readonly HistoryLine[], head: readonly string[]): HeldSteps => ({
    lines: [...head, ...kept.map(({ line }) => line)], places: kept.flatMap(({ place }, i) => (place === undefined ? [] : [{ line: head.length + i, ...place }])), whole: head.length === 0, kept,
});

const replied = (reply: unknown): string => `\nIts reply: ${JSON.stringify(reply)}`;
/**
 * The steps a release's prompt holds once its names are tied (releasedSteps.ts): a tool's as it ties none, its reply told to answer the whole of a call that stands
 * there in part or not at all; and an answer that its model wrote before, whose words name a tag of theirs left, by why it was sent back. `before`, what the prompt shows before them.
 */
function stepsReleased(held: HeldSteps, names: readonly NameShown[], before: ShownBefore): HeldSteps {
    const read = held.kept.flatMap(({ of }) => of?.read ?? []), untied = stepsUntied(read, names, before);
    const lines = held.kept.flatMap((line): HistoryLine[] => {
        if (line.of === undefined) return [line];
        const { step, masked, read: asked } = line.of, tail = line.line.slice(line.place!.at);
        if (asked === undefined) return leavesATag(masked, names) ? [{ line: `Step ${step}. Your words, left out here.${tail}`, size: 0 }] : [line];
        const told = untied[read.indexOf(asked)]!;
        if (told === null) return [];
        const { call, reply } = told;
        if (call === 'as written') return [reply === asked.reply ? line : { ...line, line: `${line.line.slice(0, line.place!.at)}${replied(reply)}` }];
        return [{ line: `Step ${step}. ${call === null ? 'Your call, left out here.' : `Your call, "..." where a part of it is left out: ${JSON.stringify(call)}`}\nIts reply, to the whole call: ${JSON.stringify(reply)}`, size: 0 }];
    });
    return heldAs(lines, held.lines.slice(0, held.lines.length - held.kept.length));
}

/**
 * An agent from its first step to its answer, on the request's time; beside it, where any, the documents of its first context's list the
 * answer rests on or names (packages/masker-wire, listedIn), which its sources take.
 */
export async function runAgent<R = unknown>(input: AgentInput<R>): Promise<AgentAnswer<R> & { readonly listed?: readonly string[] }> {
    const ledger = new ReadLedger(input.context.rows, input.context.entities, input.context);
    const answer = await stepsOf(input, ledger);
    const listed = listedIn(ledger.summary([]), { text: answer.text, rows: answer.restsOn });
    return listed.length === 0 ? answer : { ...answer, listed };
}

/** The agent's steps to its answer, each read kept in `ledger`. */
async function stepsOf<R>(input: AgentInput<R>, ledger: ReadLedger): Promise<AgentAnswer<R>> {
    const context = contextText(input.context);
    // A question that writes an amount: each prompt leaves the place the masker writes the rows' amounts equal to it at (prompts.ts).
    const amounts = writesAmount(input.context.question);
    // Every tag the agent read, its first context's and its replies': what an answer may write.
    const read = new Set(tagsIn(context));
    const history: HistoryLine[] = [];
    const noted = (line: string) => { history.push({ line, size: line.length }); };
    // Each step its model wrote that the history shows, as the masker sealed it for the request: a prompt holds nothing where it stands, and
    // the masker writes it there as its model wrote it before the model reads the prompt, so that no form of it tells the model of the memory.
    const written: string[] = [];
    let sealed: string | undefined;
    const placed = (step: number, head: string, masked: string, tail: string, read?: ToolStep) => {
        if (sealed === undefined) throw new MaskerUnavailable();
        written.push(sealed);
        const start = `Step ${step}. ${head}`;
        history.push({ line: `${start}${tail}`, size: start.length + masked.length + tail.length, place: { at: start.length, step: written.length - 1 },
            of: { step, masked, ...(read === undefined ? {} : { read }) } });
    };
    /** The steps a prompt shows, each sealed at its place: where its line starts in the prompt, and its place in the line. */
    const placedIn = (held: ReturnType<typeof keptSteps>, stepsAt: readonly number[]): PlacedStep[] =>
        held.places.map(({ line, at, step }) => ({ at: stepsAt[line]! + at, step: written[step]! }));
    let notes: string[] = [];
    const tried = new Set<AgentToolName>();
    const sentBack = { written: false, unsupported: false, unread: false, partial: false };
    // The answer a note sent back, its forms held, its rows or handles holding it up and its completeness as its reads were then, else the
    // direct answer it was given: where the agent ends with no answer of its own, it stands, the memory's before the model's own.
    let kept: Omit<AgentAnswer<R>, 'steps' | 'toolCalls'> | null = input.kept ?? null;
    let keptBeyond: Omit<AgentAnswer<R>, 'steps' | 'toolCalls'> | null = null;
    // The failure of the latest step's completion, where another try may pass: the request's, where no answer follows it.
    let failed: MaskerRefused | null = null;
    let toolCalls = 0;
    let steps = 0;
    // Why the agent ends with no answer, where nothing it kept stands: a step of no answer read, unless the request's time runs out first.
    let cause: NoAnswerCause = 'no_usable_step';
    const ended = (why: NoAnswerCause): AgentAnswer<R> => {
        const standing = kept ?? keptBeyond;
        return standing === null ? { text: NO_ANSWER_TEXTS[why], stated: false, ...RESTS_ON_NO_READ, restsOn: [], handles: [], steps, toolCalls, noAnswer: why }
            : { ...standing, steps, toolCalls };
    };
    // Whether a step may still ask for the answer its request's marked names are shown to: once asked with no name tying, never again, and
    // the next step is the last.
    let values = input.values === true && input.release !== undefined;
    let lastAsked = false;
    for (let step = 1; step <= AGENT_MOST_STEPS; step++) {
        const held = keptSteps(history);
        // Read before the step's budget is taken, so that its time is the request's and not the model's.
        const classes = await input.classes?.(identitiesOf([context, ...held.lines, ...notes].join('\n'))) ?? null;
        const toolTime = input.timeLeft() - AGENT_STEP_MS - REPLY_MARGIN_MS;
        const last = step === AGENT_MOST_STEPS || toolTime < 1 || lastAsked;
        const budget = Math.floor(last ? Math.min(AGENT_STEP_MS, input.timeLeft() - REPLY_MARGIN_MS) : Math.min(AGENT_STEP_MS, toolTime));
        if (budget < 1) {
            cause = 'time_ran_out';
            break;
        }
        // The breaks are where the next step's prompt repeats this one's, the provider's cache read back there: the last step and the
        // first to leave a step out repeat fewer (prompts.ts).
        const { prompt, breaks, stepsAt, amountsAt } = agentPrompt({ context, steps: held.lines, whole: held.whole, notes, last, amounts, values, remember: input.remember === true, classes });
        notes = [];
        steps += 1;
        let answered: CompletionStep;
        try {
            const completed = await input.complete({
                purpose: 'reason', prompt, cacheBreaks: breaks, written: placedIn(held, stepsAt), ...(values ? { values: true } : {}), ...(amountsAt === undefined ? {} : { amountsAt }),
            }, budget);
            answered = completed.step;
            sealed = completed.written;
            failed = null;
        } catch (error) {
            // A refusal that lasts, the model declining this step, ends the agent and the request is answered, the answer a note sent back
            // standing; a configuration, a model the address does not serve or a stop is the deployment's, and stays the request's failure.
            if (error instanceof MaskerRefused && error.refusal === 'model_refused') return { ...ended('model_declined'), declined: 'model_refused' };
            // A failure another try may pass: the answer a note sent back stands; else the next step, its guards as every step's, and where
            // no answer follows, the request's 503: no answer came, and the client may ask again.
            if (retryable(error) && !input.signal.aborted) {
                if (kept !== null || keptBeyond !== null) return ended('time_ran_out');
                if (!last) {
                    failed = error;
                    noted(`Step ${step}. No reply came back within the step's time.`);
                    continue;
                }
            }
            throw error;
        }
        if (answered.kind === 'unusable') {
            noted(answered.why === 'length' ? `Step ${step}. You wrote a step too long to be read. It was refused: write a shorter one.`
                : answered.why === 'text' ? `Step ${step}. You wrote a step whose words could not be read. It was refused: write it again in other words.`
                    : `Step ${step}. You wrote no step of the shape asked. It was refused: write one JSON object of that shape and nothing else.`);
            continue;
        }
        if (answered.kind === 'values' && values) {
            // The agent's last answer, its request's marked names shown in clear in place of their tags: a release, which ends the agent
            // where it answers; where no name ties, or it could not answer, the next step is the last, asked as any.
            const shown = keptSteps(history), opening = contextText(input.context, true);
            const asking = (held: HeldSteps): ReleaseModel => {
                const final = agentPrompt({
                    context: opening, steps: held.lines, whole: true, notes: [], last: true, amounts, released: true, remembers: input.remember === true, threadLength: threadLength(input.context.thread ?? []),
                    directLength: directLength(input.context),
                });
                return {
                    prompt: final.prompt, written: placedIn(held, final.stepsAt), ...(final.amountsAt === undefined ? {} : { amountsAt: final.amountsAt }),
                    ...(final.maskedAt === undefined ? {} : { maskedAt: final.maskedAt }),
                };
            };
            const whole = asking(shown);
            // Where no tag of theirs is left, in the prompt or in a step's own words, which stand in it sealed, nothing of it can tie one.
            const all = [whole.prompt, ...shown.kept.map((line) => line.of?.masked ?? '')].join('\n');
            const released = await input.release!((names) => (names === undefined || !leavesATag(all, names) ? whole : asking(stepsReleased(shown, names, input.context))), ledger, steps + 1);
            if (released !== null) return { ...ended('no_usable_step'), steps: steps + 1, released };
            values = false;
            lastAsked = true;
            continue;
        }
        if (answered.kind === 'answer') {
            const { text, from } = answered;
            const masked = JSON.stringify({ tool: 'answer', call: null, answer: { text, rows: answered.rows, from } });
            if (text.trim() === '') {
                placed(step, 'Your answer: ', masked, '\nIt was refused: an answer has a "text".');
                continue;
            }
            const memory = from === 'memory';
            const reads = ledger.reads;
            // The memory's where its rows resolve to rows a reply showed -- a computation a step answered in clear among them -- or its handles
            // name computations of this request that read the memory: what holds it up. Its words never decide where it comes from.
            const restsOn = memory ? restingRowsOf(answered.rows, {
                first: (n) => input.context.rows[n - 1], shown: (row) => input.tools.shown.has(row), inClear: (step) => ledger.answeredInClear(step),
            }) : [];
            const handles = handlesIn(text).filter((handle) => input.ledger.results.has(handle));
            const { holding, resting } = memory ? ledger.heldUp({ text, rows: restsOn }, handles) : { holding: [], resting: null };
            // Every form close to a handle's or a tag's grammar is held to what was returned or read, exactly as written; the masker's text
            // holds REDACTED where it held one of them no source shows, each named by its faults, a form copied wrong counted.
            const forms = tagFormsIn(text);
            const faults = answered.faults;
            const unheld = [...new Set([...faults.handles, ...forms.handles.filter((handle) => !input.ledger.results.has(handle))])];
            // A tag the masker wrote for the model's own words in clear is no fault of the model's: in an answer beyond the memory, which
            // reads no row, any; in the memory's, one of words the request's sources hold (`sourced`), whose answer is the sources'.
            const sourced = new Set(answered.sourced ?? []);
            const unread = [...new Set([...faults.tags, ...(memory ? forms.tags.filter((tag) => !read.has(tag) && !sourced.has(tag)) : [])])];
            const clean = unheld.length + unread.length + faults.forms === 0;
            let back: string | null = null;
            if (!clean) {
                // Never taken: on the last step, or sent back once already, the agent ends with no answer of its own -- but for an answer beyond
                // the memory, which ends as the masker handed it, each form at fault [REDACTED] in it, where nothing the agent kept stands.
                if ((last || sentBack.written) && !memory && kept === null && keptBeyond === null) {
                    return { text, stated: false, from, ...RESTS_ON_NO_READ, restsOn: [], handles, steps, toolCalls };
                }
                if (last || sentBack.written) return ended('unheld_forms');
                sentBack.written = true;
                back = `Your answer writes ${[...unheld.map((h) => `${h}, which no computation of this question returned`), ...unread.map((t) => `${t}, which no text you were shown holds`),
                    ...(faults.forms === 0 ? [] : [`${faults.forms} form${faults.forms === 1 ? '' : 's'} of a tag copied wrong, written [REDACTED] in it`])].join('; ')}. `
                    + 'Write only the tags you were shown and the handles a computation returned.';
            } else if (memory && resting === null) {
                if (last || sentBack.unsupported) return ended('no_supported_answer');
                sentBack.unsupported = true;
                back = UNSUPPORTED_NOTE;
            } else if (!memory && reads < AGENT_LEAST_READS && !last) {
                const untried = AGENT_TOOL_NAMES.filter((tool) => !tried.has(tool));
                back = `You answered that the memory does not hold it after ${reads} read${reads === 1 ? '' : 's'} of the memory: read it at least ${AGENT_LEAST_READS} times before. `
                    + `${untried.length === 0 ? 'You have tried every tool: try another call of them.' : `You have not tried: ${untried.map((t) => `"${t}"`).join(', ')}.`}`;
            } else if (resting !== null && reads === 0 && !sentBack.unread && !last) {
                sentBack.unread = true;
                back = FIRST_SEARCH_NOTE;
            } else if (resting !== null && !resting.complete && !resting.point && reads > 0 && !sentBack.partial && !last) {
                sentBack.partial = true;
                back = partialNote(resting.partialReads);
            }
            const said = resting === null ? null : {
                complete: resting.complete, partialReads: resting.partialReads,
                ...(resting.unitsStatedTwice.length === 0 ? {} : { unitsStatedTwice: resting.unitsStatedTwice, ...(resting.unitsStatedTwiceTotal === undefined ? {} : { unitsStatedTwiceTotal: resting.unitsStatedTwiceTotal }) }),
            };
            if (back !== null) {
                if (said !== null && clean) kept = { text, stated: true, from, ...said, restsOn, handles };
                if (from === 'knowledge' && clean) keptBeyond = { text, stated: false, from, ...RESTS_ON_NO_READ, restsOn: [], handles };
                placed(step, 'Your answer: ', masked, `\nIt was sent back: ${back}`);
                notes = [back];
                continue;
            }
            // Beyond the memory: what the model knows, or that it does not -- an answer kept standing before the latter --, as the masker
            // handed it; resting on no row.
            const standing = kept ?? keptBeyond;
            if (from === 'unknown' && standing !== null) return { ...standing, steps, toolCalls };
            if (said === null) return { text, stated: false, from, ...RESTS_ON_NO_READ, restsOn: [], handles, steps, toolCalls };
            return { text, stated: true, from, ...said, restsOn, handles, steps, toolCalls };
        }
        // A tool's call where the answer alone was offered: no tool runs, and no step is left; an action offered never, as a tool of no entry.
        if (last || answered.kind === 'values') break;
        if (answered.kind === 'unknown_tool') {
            const why = `unknown tool "${answered.tool}": the tools are ${AGENT_TOOL_NAMES.map((t) => `"${t}"`).join(', ')}, and "answer"`;
            placed(step, 'Your call: ', JSON.stringify({ tool: answered.tool }), replied({ error: why }));
            continue;
        }
        const name = answered.tool;
        toolCalls += 1;
        tried.add(name);
        if (answered.kind === 'held') {
            noted(`Step ${step}. Your call: ${JSON.stringify({ tool: name })}\nIts reply: ${JSON.stringify({ error: heldError(answered) })}`);
            continue;
        }
        const asked = answered.call;
        const { reply, ...sets } = await input.tools.call(name, asked, answered.nameKeys);
        // The guards count the calls that read the memory; a tag the reply's data writes is read, though the call named it too.
        const { data } = ledger.keep(step, name, asked, reply, sets);
        for (const tag of tagsIn(JSON.stringify(data) ?? '')) read.add(tag);
        placed(step, 'Your call: ', JSON.stringify({ tool: name, ...asked }), replied(reply), { tool: name, call: asked, reply });
    }
    if (kept === null && keptBeyond === null && failed !== null) throw failed;
    return ended(cause);
}
