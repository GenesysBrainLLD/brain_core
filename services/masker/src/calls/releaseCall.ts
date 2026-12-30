// The release (packages/masker-wire, ReleaseAdmitRequest and ReleaseRequest): a search's
// marked names shown at its last step to the release's destination alone. The admission names the tags they tie to (release.ts,
// admitted), no model called, and holds the request's one release (ReleaseLedger). The release, once the core wrote its audit line, ties
// them again, shows the prompt to the destination once with no tool, reads what its model wrote by the read ledger's rule
// (packages/masker-wire, ledger.ts), and where it answers seals it for the reader -- the frame's released place, one length whatever it
// holds (docs/architecture/formats/client.md, "The released answer") --, or at the edge for the masker's own edge; where it cannot, it answers that
// alone, one bit, and its request reads on, masked. A direct answer that leaves part of its question is such a one: what it found is kept,
// sealed, for its request's reply (replyRender.ts, edge/work.ts). The core relays what is sealed and reads nothing of it; a chat's thread
// keeps the answer sealed again under the Space's epoch (keptOf), which the core stores and cannot read either.

import { encodeBase64url, thumbprint } from '../../../../packages/anchor/src/index.ts';
import {
    ANSWER_FROM, CHAT_RELEASE_ANSWER_SCHEMA, CHAT_RELEASE_DIRECT_SCHEMA, DIRECT_ANSWER_SCHEMA, RELEASED_TEXT_BYTES, RELEASE_ANSWER_SCHEMA, listedIn, releasedAnswer, releasedFamiliesOf,
    restingVersions, type AnswerFrom,
    type ReleaseAdmitAnswer, type ReleaseAnswer, type ReleasedKept, type WrittenRow,
} from '../../../../packages/masker-wire/src/index.ts';
import {
    ENVELOPE_MAX_TTL_SECONDS, ENVELOPE_SKEW_SECONDS, encodeFrame, sealRendered, type FrameSection, type FrameSlot, type ReleasedPicks, type ReleasedTail,
} from '../../../../packages/seal/src/index.ts';
import { sealReleasedAnswer } from '../codec/gbc1.ts';
import type { ContinuationBody } from '../custody/gbcap.ts';
import { sealReleased } from '../custody/requestSealed.ts';
import { amountsFound, placed, requested, sourceHeld, tiedOf, writtenRow, type CompletionCall, type CompletionDeps } from './completion.ts';
import { refused } from './refusal.ts';
import { shownPrompt, type Shown } from './release.ts';
import { openEpochKeyToSeal, openRootHeld } from './wraps.ts';
import { answerSlots, familiesOut, rowSections } from './replyRender.ts';
import type { ReleaseCall, SealedReply } from './replyRenderCall.ts';
import { erasureKey } from '../tags/erasure.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';

/** What a release's line counts: the request sent its destination, the tags shown, the destination and its model; never what it came to. */
export type ReleaseCounts = { readonly asks: number; readonly released: number; readonly destination: string; readonly model: string; readonly releasedTags: string };

/** How much of a release's budget its model's call leaves the sealing: its failure answered in the call's time. */
const RELEASE_MARGIN_MS = 2_000;

/**
 * How long past its continuation's end a request's release is held: the envelope's longest life and its skew on either side, the span its
 * admission takes it in (envelope/admission.ts), within which the same envelope masked again mints a continuation of the same id that ends
 * that much later, and could release again.
 */
const RELEASE_HELD_PAST_S = ENVELOPE_MAX_TTL_SECONDS + 2 * ENVELOPE_SKEW_SECONDS;

/**
 * The tags a request's marked names tie to in the prompt its last step's model is to read, and how many names tie to none; where one ties,
 * the request's one release held for it. None where its request marks no name, where no destination is configured, or where the request
 * may hold its release already: this process's, or one before its start (calls/release.ts, ReleaseLedger).
 */
export function releaseAdmit(call: CompletionCall, deps: CompletionDeps): { readonly answer: ReleaseAdmitAnswer; readonly counts: { readonly released: number } } {
    const request = requested(call, deps);
    if (request.marks === undefined || deps.release === null || call.model.purpose === 'reason') refused('operation_mismatch');
    const destination = { destination: deps.release!.destination, retentionDays: deps.release!.retentionDays };
    const issued = request.issued!;
    if (deps.releases.held(request.mid, issued, deps.clock())) return { answer: { tags: [], marks: [], unused: request.marks!.length, ...destination }, counts: { released: 0 } };
    const tied = tiedOf(call, request, deps);
    if (tied.shown.length === 0 || !deps.releases.take(request.mid, issued, request.until + RELEASE_HELD_PAST_S, deps.clock(), tied.shown)) {
        return { answer: { tags: [], marks: [], unused: tied.unused, ...destination }, counts: { released: 0 } };
    }
    return { answer: { tags: tied.shown.map((s) => s.tag), marks: tied.marks, unused: tied.unused, ...destination }, counts: { released: tied.shown.length } };
}

/** What a release answers where it could not: the one bit its core reads of it, whatever its model wrote or failed to. */
const UNANSWERED: ReleaseAnswer = Object.freeze({ answered: false } as const);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * What a released answer's model wrote, of its schema's shape: its text, its rows held to their forms, where it says it comes from, at the
 * direct answer how many parts of its question it leaves unanswered, and at a chat's turn whether the turn asks to keep anything; else none.
 */
function writtenAnswer(answer: unknown, purpose: CompletionCall['model']['purpose'], spaces: ReadonlySet<string>, chat: boolean): {
    readonly text: string; readonly rows: readonly WrittenRow[]; readonly from: AnswerFrom; readonly left: number; readonly remembers: boolean;
} | null {
    const direct = purpose === 'answer';
    const members = [...(direct ? ['from', 'rows', 'text', 'unanswered'] : ['from', 'rows', 'text']), ...(chat ? ['remembers'] : [])].sort().join();
    if (!isRecord(answer) || Object.keys(answer).sort().join() !== members || typeof answer.text !== 'string'
        || !Array.isArray(answer.rows) || !(ANSWER_FROM as readonly unknown[]).includes(answer.from) || (chat && typeof answer.remembers !== 'boolean')) return null;
    const parts = direct ? answer.unanswered : [];
    if (!Array.isArray(parts) || !parts.every((part) => typeof part === 'string')) return null;
    const rows = (direct ? answer.rows.filter((row) => typeof row === 'number') : answer.rows)
        .flatMap((row) => { const held = writtenRow(row, spaces); return held === null ? [] : [held]; });
    return { text: answer.text, rows, from: answer.from as AnswerFrom, left: parts.filter((part) => part.trim() !== '').length, remembers: answer.remembers === true };
}

/** The schema a release's model answers under: the direct answer's or the last answer's, a chat's turn's with `remembers` where it is asked. */
const schemaOf = (purpose: CompletionCall['model']['purpose'], chat: boolean) => (purpose === 'answer'
    ? (chat ? CHAT_RELEASE_DIRECT_SCHEMA : DIRECT_ANSWER_SCHEMA) : (chat ? CHAT_RELEASE_ANSWER_SCHEMA : RELEASE_ANSWER_SCHEMA));

/**
 * A released answer as its frame holds it, by the read ledger's rule -- the memory's on rows shown, or what its model knows --, picked among the core's
 * candidates, a total only past the units it picks; none past its width, none by the rule, the memory's on nothing its reader still reads. Beside it, the
 * listed documents it rests on or names and the catalog's versions it picks (listedIn, restingVersions), the titles as `shown` showed them.
 */
function tailOf(call: ReleaseCall, written: NonNullable<ReturnType<typeof writtenAnswer>>, shown: readonly Shown[]):
    { readonly tail: ReleasedTail; readonly listed: readonly string[]; readonly versions: readonly string[] } | null {
    const { candidates, ledger } = call.release;
    if (new TextEncoder().encode(written.text).length > RELEASED_TEXT_BYTES) return null;
    const read = releasedAnswer(ledger, written, candidates.tags, new Set(candidates.handles));
    if (read === null) return null;
    const keyed = <T>(list: readonly T[]) => new Set(list.map((item) => JSON.stringify(item)));
    const [rows, reads, units, handles] = [keyed(read.restsOn), keyed(read.partialReads), keyed(read.unitsStatedTwice), new Set(read.handles)];
    const picks: ReleasedPicks = {
        rows: candidates.restsOn.map((row) => rows.has(JSON.stringify(row))), reads: candidates.partialReads.map((r) => reads.has(JSON.stringify(r))),
        units: candidates.unitsStatedTwice.map((u) => units.has(JSON.stringify(u))), handles: candidates.handles.map((h) => handles.has(h)),
    };
    const count = (list: readonly boolean[]) => list.filter((pick) => pick).length;
    const memory = read.from === 'memory';
    if (memory && count(picks.rows) + count(picks.handles) === 0) return null;
    const whole = count(picks.rows) === read.restsOn.length && count(picks.reads) === read.partialReads.length;
    const total = read.unitsStatedTwiceTotal ?? 0;
    return {
        tail: { from: read.from, complete: memory && read.complete && whole, total: count(picks.units) > 0 && total > count(picks.units) ? total : 0, text: written.text, picks },
        listed: listedIn(ledger, { text: written.text, rows: read.restsOn }, shown),
        versions: restingVersions(candidates.restsOn.filter((_, i) => picks.rows[i])),
    };
}

/**
 * The sealing a release answers by where it answers: on the sealed door the frame of its reply's rows and of its released place, every
 * slot rendered before a value opens, sealed for the reply key and signed (gbreply/1); at the edge its released place alone, sealed for the
 * masker's edge (gbrel/1).
 */
function sealing(call: ReleaseCall, deps: CompletionDeps, body: ContinuationBody): (tail: ReleasedTail) => ReleaseAnswer {
    const { reply, candidates } = call.release;
    if ('edge' in reply) {
        return (tail) => {
            const key = deps.custody.currentContinuationKey();
            try {
                return { sealed: sealReleased(key, body.mid, encodeFrame([{ place: 'released', index: 0, slots: [], released: tail }]), deps.random) };
            } finally {
                key.key.fill(0);
            }
        };
    }
    const sealed = reply as SealedReply;
    if (body.consent.mode !== 'clear') refused('capability_scope_mismatch');
    if (body.rpk_fp === undefined || body.rpk_fp !== thumbprint(sealed.replyKey)) refused('reply_key_mismatch');
    const scope = { custody: deps.custody, workspace: body.ws, spaces: body.sp, out: familiesOut(body.consent.families, sealed.rendering.policy) };
    const { rows, after } = rowSections(scope, sealed.read.data, sealed.rendering);
    const slots: FrameSlot[] = answerSlots(scope, candidates.tags.join(' '), sealed.rendering, body, sealed.handles);
    return (tail) => {
        const sections: FrameSection[] = [...rows, { place: 'released', index: 0, slots, released: tail }, ...after];
        const frame = encodeFrame(sections);
        try {
            return { rendered: sealRendered({ replyKey: sealed.replyKey, operationId: sealed.operationId, proof: sealed.proof, result: sealed.result, frame }, deps.custody.currentReplySigner()) };
        } finally {
            frame.fill(0);
        }
    };
}

/** What a direct answer that leaves part of its question found, sealed for this process's continuation key and kept for its request's reply. */
function keepPart(deps: CompletionDeps, mid: string, reader: string | undefined, tail: ReleasedTail): void {
    const key = deps.custody.currentContinuationKey();
    try {
        deps.releases.keep(mid, reader, sealReleased(key, mid, new TextEncoder().encode(JSON.stringify({ from: tail.from, text: tail.text })), deps.random));
    } finally {
        key.key.fill(0);
    }
}

/**
 * A released answer as a chat's thread keeps it: its released place whole, as its reply's frame holds it, sealed under the Space's epoch
 * (gbc/1, object kind 7), bound to the answer's id, conversation, turn, owner and families shown, which the core keeps and cannot read and a
 * reply asked again or rendered again or a history's page opens (replyRender.ts); and the erasure key of each marked name shown.
 */
export function keptOf(call: ReleaseCall, deps: Pick<CompletionDeps, 'custody' | 'random'>, keep: NonNullable<ReleaseCall['release']['keep']>, tail: ReleasedTail,
    shown: readonly Shown[], body: Pick<ContinuationBody, 'cv' | 'mg'>): ReleasedKept {
    // Its conversation and its turn as the turn's envelope named them, which its continuation holds: a release of no turn keeps nothing.
    if (body.cv === undefined || body.mg === undefined) refused('operation_mismatch');
    const { keys } = openRootHeld(deps.custody, call.workspace, call.roots);
    const { reply, tags } = call.release;
    try {
        const { key, epoch } = openEpochKeyToSeal(deps.custody, call.workspace, call.space, keep.epochKeys, keep.currentEpoch);
        try {
            const context = {
                workspace: call.workspace, space: call.space, family: keep.answerId, conversation: body.cv!, message: body.mg!, owner: keep.owner,
                families: releasedFamiliesOf(tags, 'edge' in reply ? [] : (reply as SealedReply).rendering.names),
            };
            const blob = sealReleasedAnswer(key, epoch, context, tail, deps.random);
            // A name shown is one its admission tied by its canonical (release.ts): never blank.
            return { blob: encodeBase64url(blob), erasureKeys: [...new Set(shown.map((s) => erasureKey(keys, canonicalName(s.name, s.type))))] };
        } finally {
            key.fill(0);
        }
    } finally {
        forgetTagKeys(keys);
    }
}

/**
 * A release: its one release claimed, the names its admission tied (the book keeps them), each a tag the core wrote its audit line of,
 * shown in the prompt sent to the destination once, with no tool; its answer sealed, or that it could not answer. A deadline passed once
 * they were sent answers that it could not (`lastWord`); a release claimed before, or a tag of no line, sends none and answers so too.
 */
export async function release(call: ReleaseCall, deps: CompletionDeps, signal: AbortSignal, budgetMs: number,
    lastWord: (answered: { readonly answer: ReleaseAnswer; readonly counts: ReleaseCounts }) => void): Promise<{ readonly answer: ReleaseAnswer; readonly counts: ReleaseCounts }> {
    const request = requested(call, deps);
    const port = deps.release;
    if (request.marks === undefined || port === null || call.model.purpose === 'reason') refused('operation_mismatch');
    const seal = sealing(call, deps, request.body);
    // A chat's turn its asker may keep facts at: its model says whether the turn asks to, a chat's thread's turn on the sealed door alone.
    const remembers = call.release.remembers === true && call.release.keep !== undefined;
    const confirmed = new Set(call.release.tags);
    const shown = (deps.releases.claim(request.mid) ?? []).filter((t) => confirmed.has(t.tag)).map((t) => ({ ...t, name: request.marks![t.mark]! }));
    const counts: ReleaseCounts = { asks: 0, released: 0, destination: port!.destination, model: port!.model, releasedTags: '' };
    if (shown.length === 0) return { answer: UNANSWERED, counts };
    const sent: ReleaseCounts = { ...counts, asks: 1, released: shown.length, releasedTags: shown.map((s) => s.tag).join(' ') };
    lastWord({ answer: UNANSWERED, counts: sent });
    let answered: Awaited<ReturnType<NonNullable<CompletionDeps['release']>['complete']>>;
    try {
        const amounts = call.model.amountsAt === undefined ? '' : amountsFound(request.values, sourceHeld(call, deps), call.source.texts);
        const prompt = placed(call.model, request.mid, deps, amounts);
        answered = await port!.complete({
            prompt: shownPrompt(prompt.prompt, shown, prompt.kept), schema: schemaOf(call.model.purpose, remembers),
            timeoutMs: Math.max(1, budgetMs - RELEASE_MARGIN_MS), signal,
        });
    } catch (error) {
        if (signal.aborted) throw error;
        answered = { failed: 'unavailable' };
    }
    // Its answer sealed; a refusal, a failure, no answer of its form, or a throw reading or sealing it on what the core composed, that it
    // could not answer: one bit, whatever the model wrote.
    try {
        const written = 'failed' in answered || !answered.json ? null : writtenAnswer(answered.answer, call.model.purpose, new Set(request.spaces), remembers);
        const read = written === null ? null : tailOf(call, written, shown);
        if (read === null) return { answer: UNANSWERED, counts: sent };
        const { tail } = read;
        // A direct answer that leaves part of its question answers it not: what it found kept, sealed, for its request's reply.
        if (written!.left > 0) {
            keepPart(deps, request.mid, request.body.rpk_fp, tail);
            return { answer: UNANSWERED, counts: sent };
        }
        const sealed = { ...seal(tail), ...(read.listed.length === 0 ? {} : { listed: read.listed }), ...(read.versions.length === 0 ? {} : { versions: read.versions }) };
        // A chat's turn's thread keeps the released answer beside the reply it completes: a turn's on the sealed door alone (readRelease); and
        // where the turn asks to keep anything, the core is told so, its masked completion to keep it.
        const keep = call.release.keep;
        if (keep === undefined || !('rendered' in sealed)) return { answer: sealed, counts: sent };
        return { answer: { ...sealed, kept: keptOf(call, deps, keep, tail, shown, request.body), ...(written!.remembers ? { remembers: true as const } : {}) }, counts: sent };
    } catch {
        return { answer: UNANSWERED, counts: sent };
    }
}
