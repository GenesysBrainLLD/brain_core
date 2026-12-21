// The release, the selective clear's last step: which of a request's tags its marked names are shown in place of, and the prompt that
// shows them. A marked name ties to a tag where a form of that tag in the request's own dictionaries -- the question's, sealed in its
// continuation, and the writes of the rows its model was shown -- has its canonical under a type the tag stands as; never through the
// registry nor a link of the coreference. A tag is admitted where it is a person's, an organization's or a place's, its family is one the
// request's consent lets out, and it stands in the prompt outside the parts it keeps masked; each is shown there as the asker wrote its name.
// One release a request (ReleaseLedger), the tags its admission tied kept for it by the places of their names: its release ties none again.

import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import type { CompletionModelCall, ExitFamily } from '../../../../packages/masker-wire/src/index.ts';
import { ENVELOPE_SKEW_SECONDS } from '../../../../packages/seal/src/index.ts';
import { NAME_TYPES, type DisplayForm, type NameType } from '../entities.ts';
import { canonicalName } from '../tags/normalize.ts';

/** A tag admitted, the type it stands as, the marked name shown in its place and that name's place among the request's marked names. */
export type Shown = { readonly tag: string; readonly type: NameType; readonly name: string; readonly mark: number };

/** A tag admitted as the book holds it for its release: the marked name by its place alone, never the name. */
export type Tied = Omit<Shown, 'name'>;

/** The parts of a release's prompt it shows as written, in order and apart (CompletionModelCall, keptMasked). */
export type KeptMasked = NonNullable<CompletionModelCall['keptMasked']>;

/** A prompt cut at the parts it keeps masked: what stands outside them, each at its place, then each kept part, by turns. */
function cut(prompt: string, kept: KeptMasked | undefined): { readonly outside: readonly string[]; readonly inside: readonly string[] } {
    const outside: string[] = [];
    const inside: string[] = [];
    let from = 0;
    for (const part of kept ?? []) {
        outside.push(prompt.slice(from, part.from));
        inside.push(prompt.slice(part.from, part.to));
        from = part.to;
    }
    outside.push(prompt.slice(from));
    return { outside, inside };
}

/** A prompt's parts its release shows names in: all of it, or what stands outside the parts it keeps masked. */
const shownParts = (prompt: string, kept: KeptMasked | undefined): readonly string[] => cut(prompt, kept).outside;

/**
 * The tags the marked names are shown in place of, each once in the order the names are marked, and how many names show none: those that
 * tie to no tag of `texts` (the masked question and the source's texts) by a form of `forms`, whose family `families` does not let out, or
 * whose tags stand nowhere in `prompt` but in the parts `kept` masked.
 */
export function admitted(marks: readonly string[], forms: readonly DisplayForm[], texts: readonly string[], prompt: string, families: readonly ExitFamily[], kept?: KeptMasked): {
    readonly shown: readonly Shown[]; readonly unused: number;
    /** Beside each tag shown, in its order, the places of every marked name that ties to it: two writings of one name both shown. */
    readonly marks: ReadonlyArray<readonly number[]>;
} {
    const types = new Map<string, Set<NameType>>();
    for (const text of texts) {
        for (const tag of parseTags(text)) {
            if (tag.kind !== 'tier12' || !(NAME_TYPES as readonly string[]).includes(tag.type) || !families.includes(tag.type as ExitFamily)) continue;
            types.set(tag.id, (types.get(tag.id) ?? new Set()).add(tag.type as NameType));
        }
    }
    // Each form's canonical under each type its tag stands as in the prompt, and each name's under a type, prepared once.
    const parts = shownParts(prompt, kept);
    const standing = forms.flatMap((form) => [...types.get(form.id) ?? []].flatMap((type) => {
        const tag = `[${type}_${form.id}]`;
        return parts.some((part) => part.includes(tag)) ? [{ tag, type, canonical: canonicalName(form.form, type) }] : [];
    }));
    const shown = new Map<string, Shown>();
    const tying = new Map<string, number[]>();
    let unused = 0;
    marks.forEach((name, mark) => {
        const canonicals = new Map<NameType, string>();
        let tied = false;
        for (const { tag, type, canonical } of standing) {
            if (!canonicals.has(type)) canonicals.set(type, canonicalName(name, type));
            if (canonicals.get(type) !== canonical) continue;
            tied = true;
            if (!shown.has(tag)) shown.set(tag, { tag, type, name, mark });
            const places = tying.get(tag) ?? [];
            if (places.at(-1) !== mark) tying.set(tag, [...places, mark]);
        }
        if (!tied) unused += 1;
    });
    return { shown: [...shown.values()], unused, marks: [...shown.keys()].map((tag) => tying.get(tag)!) };
}

/**
 * The prompt its model is shown: each admitted tag, wherever it stands but in the parts `kept` masked, the marked name it was admitted for,
 * as its asker wrote it; those parts as written.
 */
export function shownPrompt(prompt: string, shown: readonly Shown[], kept?: KeptMasked): string {
    const show = (text: string) => {
        let out = text;
        for (const { tag, name } of shown) out = out.split(tag).join(name);
        return out;
    };
    const { outside, inside } = cut(prompt, kept);
    return outside.map((part, n) => show(part) + (inside[n] ?? '')).join('');
}

/** A request taken: its envelope's id, the end it is held to in seconds, the tags its admission tied until its release, and the request taken after it. */
type Taken = { readonly mid: string; readonly until: number; tied: readonly Tied[] | null; part: { readonly sealed: string; readonly reader: string | undefined } | null; next: Taken | null };

/**
 * The requests whose marked names were shown, by their envelope's id, each until its end, in this process's memory alone; and the
 * process's start: an envelope issued before it and the skew, a process before it may have admitted (envelope/admission.ts). A request
 * sent again, a continuation presented again, or one of such an envelope, shows them no second time. Looked up by id, swept from the oldest.
 */
export class ReleaseLedger {
    /** The earliest iat, in milliseconds, of an envelope no process before this one admitted: its start and the skew. */
    readonly #issuedFrom: number;
    readonly #taken = new Map<string, Taken>();
    /** The takes in their order, the oldest first, the ended swept from the front: an end within a continuation's life of its take, none outlives it by more. */
    #oldest: Taken | null = null;
    #newest: Taken | null = null;
    /** The book of a process started at `started`, milliseconds on its clock. */
    constructor(started: number) {
        this.#issuedFrom = started + ENVELOPE_SKEW_SECONDS * 1000;
    }
    /**
     * Whether `mid`, its envelope issued at `issued` (seconds), may show its marked names now, held so until `until` (seconds): true once,
     * the tags its admission `tied` kept for its release.
     */
    take(mid: string, issued: number, until: number, now: number, tied: readonly Tied[]): boolean {
        if (this.held(mid, issued, now)) return false;
        const taken: Taken = { mid, until, tied: tied.map(({ tag, type, mark }) => ({ tag, type, mark })), part: null, next: null };
        this.#taken.set(mid, taken);
        if (this.#newest === null) this.#oldest = taken;
        else this.#newest.next = taken;
        this.#newest = taken;
        return true;
    }
    /** The tags the admission of `mid` tied, its release sent now: once for a request this process took, none after and for any other. */
    claim(mid: string): readonly Tied[] | null {
        const taken = this.#taken.get(mid);
        if (taken === undefined || taken.tied === null) return null;
        const { tied } = taken;
        taken.tied = null;
        return tied;
    }
    /**
     * What the release of `mid` found of its question at the direct answer where it left a part, sealed for this process's continuation key
     * (custody/requestSealed.ts, gbrel/1), kept until the request's end for its reply, the reply key's thumbprint its continuation names
     * (`reader`): a release this process took, and none for any other.
     */
    keep(mid: string, reader: string | undefined, sealed: string): void {
        const taken = this.#taken.get(mid);
        if (taken !== undefined) taken.part = { sealed, reader };
    }
    /**
     * The part kept for `mid`, sealed, for the reply its continuation names (`reader`); none where its release kept none, its request ended,
     * or another continuation of the same id asks with another reply key.
     */
    part(mid: string, reader: string | undefined, now: number): string | null {
        const taken = this.#taken.get(mid);
        return taken === undefined || taken.until * 1000 < now || taken.part === null || taken.part.reader !== reader ? null : taken.part.sealed;
    }
    /** Whether `mid`, its envelope issued at `issued`, may have shown its marked names: taken and not ended, or issued before the start and the skew. */
    held(mid: string, issued: number, now: number): boolean {
        for (let oldest = this.#oldest; oldest !== null && oldest.until * 1000 < now; oldest = oldest.next) {
            if (this.#taken.get(oldest.mid) === oldest) this.#taken.delete(oldest.mid);
            this.#oldest = oldest.next;
            if (this.#oldest === null) this.#newest = null;
        }
        const taken = this.#taken.get(mid);
        return issued * 1000 < this.#issuedFrom || (taken !== undefined && taken.until * 1000 >= now);
    }
}
