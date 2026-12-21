// The runner of a set of hand-written cases -- the gold set, a part of the detection set (tools/gold/sets.ts) --, apart
// from where its masking comes from: every case masked, its outcome against the pinned one, the report CI reads and the
// outcomes to pin. run.ts gives it the real maskDetailed() over the NER's runtime, set after set; the suite gives it
// made-up maskings, so that its comparison and its exit codes are proved without the model.
//
// Exit 0 when no outcome changed, 1 when one did, 2 when the run could not be read: a case or a pinned outcome
// malformed, a masking that failed -- the runtime unreachable, its identity refused, a text refused -- or one the
// scorer cannot read. A case with no pinned outcome is refused with the rest, so that a set grown without its pins
// cannot pass; a run that records takes it as a change, its outcome then measured for the first time.

import type { Reading } from '../../categories.ts';
import type { EntityType } from '../../entities.ts';
import type { NerPort } from '../../ner/port.ts';
import {
    checkCases, checkPinned, FORMS, UNREVIEWED, type CaseOutcome, type GoldCase, type Pinned, type PinnedCase, type PinnedEntity,
} from './gold.ts';
import { changedFrom, classesOf, outcomeOf, type Classes, type Masking, type Scored } from './score.ts';

/** The report's file: every set run, each with its own report. */
export const REPORT_SCHEMA = 'gold-report/3';

/** One span the model gave for a case: its offsets on the case's text, which one window reads whole, its reading and its score. */
export type ScoredSpan = {
    readonly start: number; readonly end: number; readonly type: EntityType; readonly category: Reading; readonly score: number; readonly surface: string;
};

export type Measured = { readonly masking: Masking; readonly scores: readonly ScoredSpan[] };

export type Change = { readonly id: string; readonly expected: PinnedCase | null; readonly got: CaseOutcome };

/** One set's run. */
export type GoldReport = {
    readonly set: string;
    readonly identity: unknown;
    readonly cases: number;
    readonly unchanged: number;
    readonly changed: readonly Change[];
    readonly classes: Classes;
    readonly durationMs: number;
    /** The model's own score of every span it returned, case by case: the drift between two machines is read here. */
    readonly scores: Readonly<Record<string, readonly ScoredSpan[]>>;
    /** The masked text of each case, and its spans, which a change is read against. */
    readonly masked: Readonly<Record<string, string>>;
    readonly spans: Readonly<Record<string, Masking['spans']>>;
};

export type RunResult =
    | { readonly exitCode: 0 | 1; readonly report: GoldReport; readonly recorded: Pinned | null }
    | { readonly exitCode: 2; readonly error: string };

/** `record`: a directory each set's outcomes are written to, as its pinned file; `sets`: the sets to run, every one when empty. */
export type RunOptions = {
    readonly socket: string; readonly runtime: string; readonly report: string; readonly record: string | null; readonly sets: readonly string[];
};

/** The command line: --socket, --runtime and --report, each once; --record at most once; --set as often as sets are named, each once. */
export function parseArgs(argv: readonly string[]): RunOptions | { readonly error: string } {
    const seen = new Map<string, string>();
    const sets: string[] = [];
    for (let i = 0; i < argv.length; i += 2) {
        const name = argv[i];
        const value = argv[i + 1];
        if (!['--socket', '--runtime', '--report', '--record', '--set'].includes(name)) return { error: `unknown argument ${JSON.stringify(name)}` };
        if (value === undefined || value === '') return { error: `${name} needs a value` };
        if (name === '--set') {
            if (sets.includes(value)) return { error: `--set ${value} given twice` };
            sets.push(value);
            continue;
        }
        if (seen.has(name)) return { error: `${name} given twice` };
        seen.set(name, value);
    }
    for (const name of ['--socket', '--runtime', '--report']) if (!seen.has(name)) return { error: `${name} is required` };
    return { socket: seen.get('--socket')!, runtime: seen.get('--runtime')!, report: seen.get('--report')!, record: seen.get('--record') ?? null, sets };
}

/**
 * The port with every answer kept, so that the report can show the model's scores without one call more: every reading the runtime
 * gave, as it gave them, before the windows keep each one's own and merge them. take() gives what was asked since the last take: one
 * case's spans.
 */
export function recordingPort(port: NerPort): { readonly port: NerPort; take(): { scores: ScoredSpan[] } } {
    let scores: ScoredSpan[] = [];
    const recording: NerPort = {
        identity: port.identity,
        maxChars: port.maxChars,
        detect: async (texts, signal) => {
            const answer = await port.detect(texts, signal);
            answer.forEach((spans, k) => {
                for (const s of spans) scores.push({ start: s.start, end: s.end, type: s.type, category: s.category, score: s.score, surface: texts[k].slice(s.start, s.end) });
            });
            return answer;
        },
    };
    return {
        port: recording,
        take() {
            const taken = { scores };
            scores = [];
            return taken;
        },
    };
}

function sameTypes(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * The outcomes measured, as a pinned file: a reason already written is kept where its outcome is the same, a type's pin
 * and note where its types are; a residue with no reason is marked UNREVIEWED, which the suite refuses until it is
 * written by hand. In a set that pins them, the spans over no entity.
 */
export function recordPinned(cases: readonly GoldCase[], outcomes: ReadonlyMap<string, CaseOutcome>, old: Pinned, pinsSpurious = false): Pinned {
    const out: Record<string, PinnedCase> = {};
    for (const c of cases) {
        const got = outcomes.get(c.id)!;
        const before = old[c.id];
        const entities = got.entities.map((e, k): PinnedEntity => {
            const prev = before?.entities[k];
            const keptTypes = prev !== undefined && sameTypes(prev.types, e.types);
            const joined = e.joined === true;
            const residue = e.outcome === 'masked' && !joined ? undefined
                : prev?.outcome === e.outcome && (prev.joined === true) === joined && prev.residue !== undefined ? prev.residue
                    : `${UNREVIEWED}: measured ${e.outcome}${joined ? ', joined' : ''}`;
            return {
                outcome: e.outcome, types: e.types, typePinned: prev?.typePinned ?? true,
                ...(e.joined === true ? { joined: true as const } : {}),
                ...(keptTypes && prev?.typeNote !== undefined ? { typeNote: prev.typeNote } : {}),
                ...(residue !== undefined ? { residue } : {}),
            };
        });
        const controls = got.controls.map((k, i) => {
            const prev = before?.controls[i];
            if (k.outcome === 'clear') return { outcome: k.outcome };
            return { outcome: k.outcome, residue: prev?.outcome === 'masked' && prev.residue !== undefined ? prev.residue : `${UNREVIEWED}: measured masked` };
        });
        out[c.id] = pinsSpurious ? { entities, controls, overNoEntity: got.overNoEntity } : { entities, controls };
    }
    return out;
}

const NON_ASCII = /[^\x00-\x7f]/g;

function ascii(text: string): string {
    return text.replace(NON_ASCII, (ch) => String.fromCharCode(92) + 'u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** A pinned file's text: one case a line, in the cases' order, ASCII. */
export function pinnedText(cases: readonly GoldCase[], pinned: Pinned): string {
    return '{\n' + cases.filter((c) => pinned[c.id] !== undefined).map((c) => `${JSON.stringify(c.id)}: ${ascii(JSON.stringify(pinned[c.id]))}`).join(',\n') + '\n}\n';
}

/** What a set is to the runner: its name, its forms, whether it pins its spans over no entity (tools/gold/sets.ts). */
export type SetShape = { readonly name: string; readonly forms: readonly string[]; readonly pinsSpurious: boolean };

/** The gold set's shape, the default. */
export const GOLD_SHAPE: SetShape = { name: 'gold', forms: FORMS, pinsSpurious: false };

/** Every case of a set through `measure`, scored against the pinned outcomes; `record` also gives the outcomes to pin. */
export async function runGold(input: { readonly raw: unknown; readonly pinnedRaw: unknown; readonly record: boolean; readonly set?: SetShape },
    measure: (c: GoldCase) => Promise<Measured>, identity: unknown, clock: () => number): Promise<RunResult> {
    const started = clock();
    const set = input.set ?? GOLD_SHAPE;
    const caseProblems = checkCases(input.raw, set.forms);
    if (caseProblems.length > 0) return { exitCode: 2, error: `the cases are malformed: ${caseProblems.join('; ')}` };
    const cases = input.raw as GoldCase[];
    const pinnedRaw = input.pinnedRaw ?? (input.record ? {} : null);
    const pinnedProblems = checkPinned(cases, pinnedRaw, input.record, set.pinsSpurious);
    if (pinnedProblems.length > 0) return { exitCode: 2, error: `the pinned outcomes are malformed: ${pinnedProblems.join('; ')}` };
    const pinned = pinnedRaw as Pinned;
    const scored: Scored[] = [];
    const outcomes = new Map<string, CaseOutcome>();
    const changed: Change[] = [];
    const scores: Record<string, readonly ScoredSpan[]> = {};
    const masked: Record<string, string> = {};
    const spans: Record<string, Masking['spans']> = {};
    for (const c of cases) {
        let measured: Measured;
        let outcome: CaseOutcome;
        try {
            measured = await measure(c);
            outcome = outcomeOf(c, measured.masking);
        } catch (error) {
            const name = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
            return { exitCode: 2, error: `${c.id} could not be measured: ${name}` };
        }
        scored.push({ case: c, outcome, overNoEntity: outcome.overNoEntity });
        outcomes.set(c.id, outcome);
        scores[c.id] = measured.scores;
        masked[c.id] = measured.masking.masked;
        spans[c.id] = measured.masking.spans.map((s) => ({ start: s.start, end: s.end, tag: s.tag }));
        const expected = pinned[c.id];
        if (expected === undefined || changedFrom(expected, outcome)) changed.push({ id: c.id, expected: expected ?? null, got: outcome });
    }
    const report: GoldReport = {
        set: set.name, identity, cases: cases.length, unchanged: cases.length - changed.length, changed,
        classes: classesOf(scored, set.forms), durationMs: Math.round(clock() - started), scores, masked, spans,
    };
    return { exitCode: changed.length > 0 ? 1 : 0, report, recorded: input.record ? recordPinned(cases, outcomes, pinned, set.pinsSpurious) : null };
}
