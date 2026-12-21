// A short form and the names it may stand for, read off what the project's names write, in any language
// and script and with no word list: a name's units are its canonical's words, a word of a script that writes no space between words its
// letters each (packages/masker-wire, unitsOf), a letter alone of another script an initial. A name may stand for another that writes one
// of its units, a shorter run of its units opening or ending the other, or its initials before a unit, as it stands or past leading units
// of its own the other writes none of, a title of any language among them, its initials and its last units kept, so that a suffix parts two
// names. Read between two names the judge accepts alone, and on no type: the classes read it on a person's (classes.ts).

import { isUnspaced, unitsOf } from '../../../../packages/masker-wire/src/erasureText.ts';
import type { ShortFormInput } from '../../../../packages/identity-classes/src/classes.ts';
import { Units, ascending, mergeSorted, type Work } from '../../../../packages/identity-classes/src/paced.ts';
import type { NodeView } from './nodes.ts';

/** A unit of a name: its text, and whether it is an initial, a letter alone of a script that writes spaces between its words. */
type Unit = { readonly text: string; readonly initial: boolean };

const LETTER = /^\p{L}$/u;

/** A canonical's units, as the head of this file reads them. */
function unitsOfName(canonical: string): Unit[] {
    const out: Unit[] = [];
    for (const word of canonical.split(' ')) {
        if (word === '') continue;
        const parts = unitsOf(word).map((u) => u.word);
        for (const text of parts.length === 0 ? [word] : parts) {
            const bare = [...text.replace(/\p{M}/gu, '')];
            out.push({ text, initial: parts.length === 1 && bare.length === 1 && LETTER.test(bare[0]!) && !isUnspaced(bare[0]!) });
        }
    }
    return out;
}

const join = (units: readonly Unit[]): string => units.map((u) => u.text).join(' ');
const first = (u: Unit): string => String.fromCodePoint(u.text.codePointAt(0)!);

/**
 * The texts a name holds, by which a short form reads it: each of its units but an initial (`w|`); before each, the first letter of each unit
 * before it, and of all of them (`i|`); each run of its units shorter than all that opens or ends it (`r|`). A unit a unit, and a code unit of each run.
 */
function* heldTexts(units: readonly Unit[], counted: Units): Work<string[]> {
    const out = new Set<string>();
    for (let k = 0; k < units.length; k++) {
        if (counted.spent(1 + k)) yield;
        if (units[k]!.initial) continue;
        out.add(`w|${units[k]!.text}`);
        for (let j = 0; j < k; j++) out.add(`i|${first(units[j]!)}|${units[k]!.text}`);
        if (k > 1) out.add(`i|${units.slice(0, k).map(first).join(' ')}|${units[k]!.text}`);
    }
    for (let n = 2; n < units.length; n++) {
        for (const text of [join(units.slice(0, n)), join(units.slice(units.length - n))]) {
            out.add(`r|${text}`);
            if (counted.spent(1 + text.length)) yield;
        }
    }
    return [...out];
}

/**
 * The texts a name is written as, its units as they stand, the first the one it is read by as a short form: a unit alone; initials before a
 * unit, then that unit, which it writes as a unit alone does; else the run of them all.
 */
function shortTexts(units: readonly Unit[]): string[] {
    if (units.length === 0) return [];
    if (units.length === 1) return units[0]!.initial ? [] : [`w|${units[0]!.text}`];
    const last = units.at(-1)!;
    if (!last.initial && units.slice(0, -1).every((u) => u.initial)) return [`i|${units.slice(0, -1).map((u) => u.text).join(' ')}|${last.text}`, `w|${last.text}`];
    return [`r|${join(units)}`];
}

/** A name's readings as a short form: as its units stand, then past each leading unit that is no initial, with the units it leaves out. */
function readingsOf(units: readonly Unit[]): Array<{ readonly texts: readonly string[]; readonly left: readonly string[] }> {
    const out = [{ texts: shortTexts(units), left: [] as readonly string[] }];
    for (let k = 1; k < units.length && !units[k - 1]!.initial; k++) out.push({ texts: shortTexts(units.slice(k)), left: units.slice(0, k).map((u) => u.text) });
    return out;
}

/** What a name is read by as a short form, and what it holds, once read: its readings, its held texts, its units. */
type Read = { readonly readings: ReturnType<typeof readingsOf>; readonly held: ReadonlySet<string>; readonly units: ReadonlySet<string> };

/** Whether `x`, read as a short form, may stand for `y`: a reading of it `y` holds, `y` writing none of the units it leaves out. */
function standsFor(x: Read, y: Read): boolean {
    for (const { texts: [text], left } of x.readings) if (text !== undefined && y.held.has(text) && left.every((u) => !y.units.has(u))) return true;
    return false;
}

/**
 * The short forms of the nodes present, each with the names it may stand for among those `accepted` pairs it with, the judge's or the
 * documents', whatever their types, two at the least, as the head of this file says. Only a pair the judge accepts may make a short form no
 * one's (classes.ts), so no other is read. A unit each node, unit, text and pair read.
 */
export function* shortFormsWork(views: ReadonlyMap<string, NodeView>, canonicals: ReadonlyMap<string, string>, accepted: Iterable<readonly [string, string]>,
    units: Units = new Units()): Work<ShortFormInput[]> {
    const reads = new Map<string, Read | null>();
    const readOf = function* (id: string): Work<Read | null> {
        if (!reads.has(id)) {
            const canonical = views.has(id) ? canonicals.get(id) : undefined;
            if (canonical === undefined) {
                reads.set(id, null);
            } else {
                const own = unitsOfName(canonical);
                if (units.spent(own.length + canonical.length)) yield;
                reads.set(id, { readings: readingsOf(own), held: new Set(yield* heldTexts(own, units)), units: new Set(own.map((u) => u.text)) });
            }
        }
        return reads.get(id)!;
    };
    const names = new Map<string, Set<string>>();
    for (const [a, b] of accepted) {
        if (units.spent(1)) yield;
        const [x, y] = [yield* readOf(a), yield* readOf(b)];
        if (x === null || y === null) continue;
        for (const [f, h, from, to] of [[a, b, x, y], [b, a, y, x]] as const) if (standsFor(from, to)) names.set(f, (names.get(f) ?? new Set<string>()).add(h));
    }
    const out: ShortFormInput[] = [];
    for (const id of yield* mergeSorted([...names.keys()], ascending, units)) {
        const of = names.get(id)!;
        if (units.spent(1 + of.size)) yield;
        if (of.size >= 2) out.push({ id, names: yield* mergeSorted([...of], ascending, units) });
    }
    return out;
}
