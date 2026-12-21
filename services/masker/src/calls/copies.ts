// A write's copied tags made their values (packages/masker-wire, copies.ts): each strict tag the write's
// clear holds is its value where the core found a writing the writer reads in clear that holds it and the writer's levels let its family
// out -- a name as that writing's page wrote it, a Tier 3 value as its dictionary holds it, each writing opened as a rendering opens it
// (edge/render.ts, materialOf) --, put in the clear in the tag's place before the masking, so that the Space written in masks it as its
// own. A card, a pending tag, a tag no writing held, one past its cap or of a family kept in: none, and the write is refused with each.

import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { familyExits, type CopiedMaterial, type ExitFamily } from '../../../../packages/masker-wire/src/index.ts';
import type { Custody } from '../custody/custody.ts';
import { materialOf } from '../edge/render.ts';

/** A tag made its value: the value, and whether it is a Tier 3 tag's, whose masked copy names it (the erasure's lineage). */
export type MadeValue = { readonly value: string; readonly tier3: boolean };

/** Each of `tags` made its value, by the material the core read for them; and those none was made for, in their order. */
export function madeValues(tags: readonly string[], copied: CopiedMaterial | undefined, custody: Custody, workspace: string): {
    readonly values: ReadonlyMap<string, MadeValue>; readonly unread: readonly string[];
} {
    const values = new Map<string, MadeValue>();
    if (copied === undefined || tags.length === 0) return { values, unread: [...tags] };
    const exits = familyExits(copied.policy);
    const out = new Set((Object.keys(exits) as ExitFamily[]).filter((family) => exits[family].exit === 'on_request'));
    const holders = new Map(copied.holders);
    const material = materialOf({ custody, workspace, spaces: [...new Set(copied.writings.map((w) => w.space))], out }, copied);
    try {
        for (const text of tags) {
            const tag = parseTags(text)[0];
            const holder = holders.get(text);
            if (tag === undefined || holder === undefined || (tag.kind !== 'tier12' && tag.kind !== 'tier3') || !out.has(tag.type)) continue;
            const dictionary = material.dictionary(holder, null);
            const value = tag.kind === 'tier12' ? dictionary?.forms.find((f) => f.id === tag.id)?.form
                : dictionary?.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value;
            if (typeof value === 'string' && value.length > 0) values.set(text, { value, tier3: tag.kind === 'tier3' });
        }
    } finally {
        material.forget();
    }
    return { values, unread: tags.filter((tag) => !values.has(tag)) };
}

/** A text with each tag `values` holds made its value: the text, and where each value stands in it, with the tag it was. */
export function madeText(text: string, values: ReadonlyMap<string, MadeValue>): {
    readonly text: string; readonly made: ReadonlyArray<{ readonly start: number; readonly end: number; readonly tag: string; readonly tier3: boolean }>;
} {
    let out = '';
    let at = 0;
    const made: Array<{ readonly start: number; readonly end: number; readonly tag: string; readonly tier3: boolean }> = [];
    for (const tag of parseTags(text)) {
        const written = text.slice(tag.start, tag.end);
        const value = values.get(written);
        if (value === undefined) continue;
        out += text.slice(at, tag.start);
        made.push({ start: out.length, end: out.length + value.value.length, tag: written, tier3: value.tier3 });
        out += value.value;
        at = tag.end;
    }
    return { text: out + text.slice(at), made };
}
