// The call reply.render: a reply asked in clear on the sealed path rendered by the edge's rules (edge/render.ts) and sealed for its reader's
// reply key (docs/architecture/formats/client.md, gbreply/1). It presents the request's continuation, which binds its consent, its scope, its reply
// key's thumbprint and, for an answer, its question's material and its results' namespace; a turn asked again, its envelope, admitted in
// its place, binding the same but no question's material, its results those its thread kept; a history's page and an opened tool's reply, their envelopes too. One that lets no family out, or binds another
// reply key, is the core's mix-up, refused before any key is opened. The families rendered are those it binds that the levels the core read
// again still let out. Each place of the masked result takes a section of the frame, each value at its family's cap, each handle at its
// kind's and size's width; a release's part what the release kept for the request, else nothing, at one width; the head binds the request
// and the masked result's text. Its line counts the frame's slots alone.

import { decodeBase64url, thumbprint } from '../../../../packages/anchor/src/index.ts';
import {
    EXIT_FAMILIES, SEALED_CLEAR, familyExits, toolRenders, type ClearRendering, type ExitFamily, type ExitPolicy, type KeptReleased, type ReleaseFamily, type ReleasedAnswerMember,
} from '../../../../packages/masker-wire/src/index.ts';
import { encodeFrame, sealRendered, slotOf, type FrameHandle, type FrameSection, type FrameSlot, type ReleasedPart, type ReleasedTail } from '../../../../packages/seal/src/index.ts';
import { CodecRefused, blobEpoch, openReleasedAnswer } from '../codec/gbc1.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import { openContinuation, type ContinuationBody } from '../custody/gbcap.ts';
import { openReleased } from '../custody/requestSealed.ts';
import { admitHistory, admitTool, admitTurn } from '../envelope/admission.ts';
import { boundConsent, exitsOf } from './exit.ts';
import type { ReleaseLedger } from './release.ts';
import { materialOf, renderAnswer, renderRows, type Rendered, type RenderScope } from '../edge/render.ts';
import { refused } from './refusal.ts';
import type { HistoryRenderCall, RenderedResult, ReplyRenderCall, ToolRenderCall } from './replyRenderCall.ts';

export type ReplyRenderDeps = { readonly custody: Custody; readonly clock: Clock; readonly releases: Pick<ReleaseLedger, 'part'> };

/** What the call's line counts: the frame's slots, which the masked result alone fixes. */
export type ReplyRenderCounts = { readonly slots: number };

/** A tag's value, a handle's result -- not defined, what it read --, or its reason as a frame's slot holds it, at its width. */
const slotFrom = (value: Rendered, handle?: FrameHandle): FrameSlot => slotOf(value.tag, value as Parameters<typeof slotOf>[1], handle);

/** The families a rendering lets out: those the continuation binds that the levels the core read again still let out, a later read only narrowing. */
export function familiesOut(bound: readonly ExitFamily[], policy: ExitPolicy): ReadonlySet<ExitFamily> {
    const exits = familyExits(policy);
    const held = new Set(bound);
    return new Set(EXIT_FAMILIES.filter((family) => held.has(family) && exits[family].exit === 'on_request'));
}

/**
 * Each row's text and brief a section of the frame, by the row's own writings (edge/render.ts, renderRows): every text's, then every brief's;
 * and apart, every displaced row's words of what displaces it, then every row's values beside its statement, places the frame holds after every other.
 */
export function rowSections(scope: RenderScope, data: RenderedResult['data'], rendering: ClearRendering): { readonly rows: FrameSection[]; readonly after: FrameSection[] } {
    const texts: FrameSection[] = [];
    const briefs: FrameSection[] = [];
    const nows: FrameSection[] = [];
    const besides: FrameSection[] = [];
    renderRows(scope, data, rendering).forEach((row, index) => {
        if (Array.isArray(row.values)) texts.push({ place: 'text', index, slots: (row.values as Rendered[]).map((v) => slotFrom(v)) });
        if (Array.isArray(row.briefValues)) briefs.push({ place: 'brief', index, slots: (row.briefValues as Rendered[]).map((v) => slotFrom(v)) });
        if (Array.isArray(row.nowValues)) nows.push({ place: 'now', index, slots: (row.nowValues as Rendered[]).map((v) => slotFrom(v)) });
        if (Array.isArray(row.besideValues)) besides.push({ place: 'beside', index, slots: (row.besideValues as Rendered[]).map((v) => slotFrom(v)) });
    });
    return { rows: [...texts, ...briefs], after: [...nows, ...besides] };
}

/**
 * The slots of the tags and handles a text writes, each once in the order it first stands, as an answer's are rendered (edge/render.ts,
 * renderAnswer): a handle at its kind's and size's width, one no result of `handles` stands behind none.
 */
export function answerSlots(scope: RenderScope, text: string, rendering: ClearRendering, body: Pick<Bound, 'material' | 'rn'>,
    handles: ReplyRenderCall['handles']): FrameSlot[] {
    const kinds = new Map(handles.map((h) => [h.handle, { kind: h.kind, of: h.of }]));
    const question = { namespace: body.material.namespace, dictionary: body.material.dictionary, results: body.rn, long: body.material.long ?? [] };
    return renderAnswer(scope, { text }, rendering, question)
        .map((v) => (v.tag.startsWith('[RESULT_') ? slotFrom(kinds.has(v.tag) ? v : { tag: v.tag, reason: 'not_held' }, kinds.get(v.tag) ?? { kind: null, of: 0 }) : slotFrom(v)));
}

/** A release's part where none was kept: nothing, at the part's one width. */
const NO_PART: ReleasedPart = Object.freeze({ from: 'memory', text: '' });

/**
 * What the release of `mid` kept of its question (calls/releaseCall.ts, keepPart), opened by the continuation key it was sealed for, which
 * binds it to its request: where it comes from and its text, as the read ledger held them (releasedAnswer); nothing where none was kept or
 * its key is gone.
 */
export function openedPart(sealed: string | null, custody: Custody, mid: string): ReleasedPart {
    const bytes = sealed === null ? null : openReleased(sealed, (kid) => custody.continuationKey(kid), mid);
    if (bytes === null) return NO_PART;
    const { from, text } = JSON.parse(new TextDecoder().decode(bytes)) as ReleasedPart;
    bytes.fill(0);
    return { from, text };
}

/**
 * What binds a rendering of its consent, scope, reply key, request and question, as its continuation's body names them, a turn asked again's
 * no results' namespace; and a turn's conversation and its own id, as its envelope named them.
 */
type Bound = Pick<ContinuationBody, 'consent' | 'rpk_fp' | 'ws' | 'sp' | 'mid' | 'material' | 'cv' | 'mg'> & { readonly rn: string | null };

/**
 * A rendering's binding: its request's continuation, of its operation and its phase -- a turn's reply under a turn's, a search's under a
 * search's --; or a turn asked again, its envelope admitted, wanting an answer or rows as its result holds one or none, its consent bound as
 * turn.mask binds it, no question's material, each of its values a writing's, and its handles' results those its thread kept (QuestionMaterial).
 */
function boundOf(call: ReplyRenderCall, deps: ReplyRenderDeps, phase: 'answer' | 'rehydrate'): Bound {
    if ('continuation' in call) {
        const opened = openContinuation(call.continuation, (kid) => deps.custody.continuationKey(kid), deps.clock(), { op: call.operationId === 'sendMessage' ? 'chat' : 'search', ph: phase });
        if (!opened.ok) refused(opened.code);
        return opened.body;
    }
    const admitted = admitTurn(call, deps);
    if ((admitted.header.want === 'rows') !== (phase === 'rehydrate')) refused('operation_mismatch');
    const { consent } = boundConsent(exitsOf(admitted.consent.mode, call.context.policy, SEALED_CLEAR, true));
    return {
        consent, rpk_fp: thumbprint(admitted.header.rpk!), ws: admitted.workspace, sp: [admitted.space], mid: admitted.header.mid,
        material: { namespace: '', dictionary: { tier3: [], forms: [] } }, rn: null, cv: admitted.header.conv, mg: admitted.header.msg,
    };
}

/**
 * The released answer a turn's thread kept (gbc/1, kind 7), opened under its epoch's key where each family it showed still leaves: bound to its
 * conversation as the reader's envelope names it, to its turn as a turn's envelope or continuation does (a page's, the core's word), and to its
 * answer's id, owner and families as the core hands them; its released place as sealed, a pick for each candidate (releasedTailFor).
 */
function keptTail(kept: KeptReleased, scope: RenderScope, rendering: Pick<ClearRendering, 'policy' | 'writings' | 'wraps'>, member: ReleasedAnswerMember,
    turn: { readonly conversation: string; readonly message: string | null }): ReleasedTail {
    if (turn.message !== null && turn.message !== kept.message) refused('material_unauthentic');
    if (!kept.families.every((family) => scope.out.has(family) && rendering.policy.released.includes(family as ReleaseFamily))) refused('capability_scope_mismatch');
    const material = materialOf(scope, rendering);
    try {
        const blob = decodeBase64url(kept.blob) ?? refused('material_unauthentic');
        const space = scope.spaces[0]!;
        const context = { workspace: scope.workspace, space, family: kept.answer, conversation: turn.conversation, message: kept.message, owner: kept.owner, families: kept.families };
        let tail: ReleasedTail | undefined;
        try {
            tail = openReleasedAnswer(material.keyOf(space, blobEpoch(blob)), context, blob);
        } catch (error) {
            if (error instanceof CodecRefused) refused('material_unauthentic');
            throw error;
        }
        return releasedTailFor(tail, member);
    } finally {
        material.forget();
    }
}

/** A released answer's place as it was sealed, held to its member: its picks one for each of the candidates, else the core's mix-up. */
export function releasedTailFor(tail: ReleasedTail | undefined, member: ReleasedAnswerMember): ReleasedTail {
    const { restsOn, partialReads, unitsStatedTwice, handles } = member.released;
    if (tail === undefined || tail.picks.rows.length !== restsOn.length || tail.picks.reads.length !== partialReads.length || tail.picks.units.length !== unitsStatedTwice.length
        || tail.picks.handles.length !== handles.length) refused('material_unauthentic');
    return tail!;
}

/** The slots of a turn's text, by its own write's writing as a row's (renderRows), and each handle it writes, which no result stands behind. */
const turnSlots = (rendered: Readonly<Record<string, unknown>>, text: string): FrameSlot[] => {
    const values = (rendered.values ?? []) as Rendered[];
    const handles = [...new Set([...text.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9][0-9]{0,5}\]/gu)].map((m) => m[0]))];
    return [...values.map((v) => slotFrom(v)), ...handles.map((tag) => slotFrom({ tag, reason: 'not_held' }, { kind: null, of: 0 }))];
};

/**
 * A history's page in clear, under its envelope admitted in place of a continuation, its consent and its reply key bound as a turn asked
 * again binds them, no question's material: each message a text section at its place in the page -- a turn's or a note's by its own
 * writing, as a row's; an answer's as a turn asked again renders it --, each released answer it opens its released place at its own.
 */
function historyRender(call: HistoryRenderCall, deps: ReplyRenderDeps): { readonly answer: { readonly head: string; readonly piece: string }; readonly counts: ReplyRenderCounts } {
    const admitted = admitHistory(call, deps);
    const { consent } = boundConsent(exitsOf(admitted.consent.mode, call.context.policy, SEALED_CLEAR, true));
    if (consent.mode !== 'clear') refused('capability_scope_mismatch');
    const rpk = thumbprint(admitted.header.rpk!);
    if (rpk !== thumbprint(call.replyKey)) refused('reply_key_mismatch');
    const body = { material: { namespace: '', dictionary: { tier3: [], forms: [] } }, rn: null };
    const { rendering } = call;
    const scope = { custody: deps.custody, workspace: admitted.workspace, spaces: [admitted.space], out: familiesOut(consent.families, rendering.policy) };
    const data = call.read.data;
    // A turn by its own write alone, a note by none: no other writing of the page gives it a value.
    const rows = rendering.messages.map((m, index) => ('answer' in m ? null : renderRows(scope, [{ text: data[index]!.text }], {
        ...rendering, writings: rendering.writings.filter((w) => w.namespace === m.text), rows: [m.text === null ? null : { space: admitted.space, text: m.text, brief: null, now: null, beside: [] }],
    })[0]!));
    const texts: FrameSection[] = [];
    const releasedPlaces: FrameSection[] = [];
    rendering.messages.forEach((m, index) => {
        const message = data[index]!;
        if (!('answer' in m)) {
            texts.push({ place: 'text', index, slots: turnSlots(rows[index]!, message.text) });
            return;
        }
        // An answer by the writings its own names read alone, as a turn asked again renders it: a name of the page's other writings none of its.
        const writings = new Set(m.writings);
        const own = { ...rendering, writings: rendering.writings.filter((w) => writings.has(w.namespace)), rows: [], answer: m.answer };
        texts.push({ place: 'text', index, slots: answerSlots(scope, message.text, own, body, m.handles) });
        if (message.answer !== undefined && 'released' in message.answer) {
            if (m.kept === undefined) refused('operation_mismatch');
            releasedPlaces.push({
                place: 'released', index, slots: answerSlots(scope, message.answer.released.tags.join(' '), own, body, m.handles),
                released: keptTail(m.kept!, scope, own, message.answer, { conversation: admitted.header.conv!, message: null }),
            });
        }
    });
    const sections = [...texts, ...releasedPlaces];
    const frame = encodeFrame(sections);
    const sealed = sealRendered({ replyKey: call.replyKey, operationId: call.operationId, proof: call.proof, result: call.result, frame }, deps.custody.currentReplySigner());
    frame.fill(0);
    return { answer: sealed, counts: { slots: sections.reduce((n, section) => n + section.slots.length, 0) } };
}

/**
 * An opened tool's reply in clear, under its call's envelope admitted again, its consent and its reply key bound as a history's: every tag of
 * the masked reply one section, a name by the first row it shows whose writing holds it, a Tier 3 value by the writing its tag names, as an
 * answer's text; no question's material, no result of a computation.
 */
function toolRender(call: ToolRenderCall, deps: ReplyRenderDeps): { readonly answer: { readonly head: string; readonly piece: string }; readonly counts: ReplyRenderCounts } {
    const admitted = admitTool(call, deps, call.tool);
    const { consent } = boundConsent(exitsOf(admitted.consent.mode, call.context.policy, SEALED_CLEAR, toolRenders(admitted.tool)));
    if (consent.mode !== 'clear') refused('capability_scope_mismatch');
    if (thumbprint(admitted.header.rpk!) !== thumbprint(call.replyKey)) refused('reply_key_mismatch');
    const scope = { custody: deps.custody, workspace: admitted.workspace, spaces: admitted.payload.spaces, out: familiesOut(consent.families, call.rendering.policy) };
    const slots = answerSlots(scope, call.tags.join(' '), call.rendering, { material: { namespace: '', dictionary: { tier3: [], forms: [] } }, rn: null }, []);
    const frame = encodeFrame([{ place: 'text', index: 0, slots }]);
    const sealed = sealRendered({ replyKey: call.replyKey, operationId: call.operationId, proof: call.proof, result: call.result, frame }, deps.custody.currentReplySigner());
    frame.fill(0);
    return { answer: sealed, counts: { slots: slots.length } };
}

export function replyRender(call: ReplyRenderCall | HistoryRenderCall | ToolRenderCall, deps: ReplyRenderDeps): { readonly answer: { readonly head: string; readonly piece: string }; readonly counts: ReplyRenderCounts } {
    if ('tool' in call) return toolRender(call, deps);
    if (call.operationId === 'readHistory') return historyRender(call, deps);
    const { answer, released } = call.read;
    const body = boundOf(call, deps, answer === undefined && released === undefined ? 'rehydrate' : 'answer');
    if (body.consent.mode !== 'clear') refused('capability_scope_mismatch');
    if (body.rpk_fp === undefined || body.rpk_fp !== thumbprint(call.replyKey)) refused('reply_key_mismatch');
    const out = familiesOut(body.consent.families, call.rendering.policy);
    const scope = { custody: deps.custody, workspace: body.ws, spaces: body.sp, out };
    const { rows, after } = rowSections(scope, call.read.data, call.rendering);
    const sections = [...rows];
    if (answer !== undefined) sections.push({ place: 'answer', index: 0, slots: answerSlots(scope, answer.text, call.rendering, body, call.handles) });
    // Beside the answer, a release's part where the direct answer's release came to none of the whole question: its slots the tags of the
    // prompt its model was shown, what it kept for the request, or nothing -- one length whatever it holds, which the core's member fixes.
    if (answer?.part !== undefined) {
        const part = openedPart(deps.releases.part(body.mid, body.rpk_fp, deps.clock()), deps.custody, body.mid);
        sections.push({ place: 'part', index: 0, slots: answerSlots(scope, answer.part.tags.join(' '), call.rendering, body, call.handles), part });
    }
    // A turn asked again whose answer was released: its released place as its release sealed it, the slots its candidates' tags as then.
    if (released !== undefined) {
        if (!('kept' in call) || call.kept === undefined || body.cv === undefined || body.mg === undefined) refused('operation_mismatch');
        const tail = keptTail(call.kept!, scope, call.rendering, released, { conversation: body.cv!, message: body.mg! });
        sections.push({ place: 'released', index: 0, slots: answerSlots(scope, released.released.tags.join(' '), call.rendering, body, call.handles), released: tail });
    }
    sections.push(...after);
    const frame = encodeFrame(sections);
    const sealed = sealRendered({ replyKey: call.replyKey, operationId: call.operationId, proof: call.proof, result: call.result, frame }, deps.custody.currentReplySigner());
    frame.fill(0);
    return { answer: sealed, counts: { slots: sections.reduce((n, section) => n + section.slots.length, 0) } };
}
