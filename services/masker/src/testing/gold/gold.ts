// The masker's gold set: short English texts written by hand, each for a form the corpus (services/masker/src/testing/corpus/) cannot hold
// -- its text is templated, with no CRLF, tab, P.O. box or typographic apostrophe --, with the spans a reader would mask, their types, and
// the stretches that must stay in clear; written neither from the corpus's templates nor from the patterns it measures, it measures the forms
// it was written for. What is gold: an entity is the stretch a reader would mask as one value -- an address whole, from its unit, P.O. box or
// street to its postcode or last line, without the addressee and the country; a person's name with a generational suffix of hers, not a
// title; an amount with its symbol, code or currency word; a phone, an identifier, a card or a date with its separators, never its label --;
// a control, a stretch the masking must leave in clear. The files, JSON read with fs, since CI counts the cases on disk: cases.json in the
// order written and pinned.json, the outcome measured for each by its id, both ASCII. This module, the scorer and the runner (run.ts, the
// real model) read every set the real model's job runs (tools/gold/sets.ts); gold.test.ts holds the cases and pins well formed without it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { goldSet, type GoldSet } from '../../../../../tools/gold/sets.ts';
import { REDACTED, TIER12_TYPES, TIER3_TYPES, type EntityType } from '../../entities.ts';
import { WINDOW_PLAN } from '../../ner/model.ts';

export const CASES_FILE = 'cases.json';
export const PINNED_FILE = 'pinned.json';

/** The gold set's forms, as the list of the sets the real model's job reads holds them (tools/gold/sets.ts). */
export const FORMS: readonly string[] = goldSet('gold').forms;
/** A case's form: one of its set's forms. */
export type Form = string;

export const ENTITY_TYPES: readonly EntityType[] = [...TIER12_TYPES, ...TIER3_TYPES, 'CARD'];

/** A value written `[REDACTED]` past 1,024 bytes, the package's: a mask, and a type of its own here. */
export { REDACTED };
export type TagType = EntityType | 'REDACTED';
export const TAG_TYPES: readonly TagType[] = [...ENTITY_TYPES, 'REDACTED'];

export type GoldEntity = { readonly start: number; readonly end: number; readonly type: EntityType; readonly surface: string };
export type GoldControl = { readonly start: number; readonly end: number; readonly surface: string };
export type GoldCase = {
    readonly id: string;
    readonly form: Form;
    readonly text: string;
    readonly shapes: readonly ShapeName[];
    readonly entities: readonly GoldEntity[];
    readonly controls: readonly GoldControl[];
};

export type EntityOutcome = 'masked' | 'partial' | 'clear';
export type ControlOutcome = 'clear' | 'masked';

/**
 * What a case's masking did, measured: per entity its coverage, the types of the tags over it and whether a span over it
 * runs on into another entity; per control its coverage; the spans over no entity.
 */
export type CaseOutcome = {
    readonly entities: readonly { readonly outcome: EntityOutcome; readonly types: readonly TagType[]; readonly joined?: true }[];
    readonly controls: readonly { readonly outcome: ControlOutcome }[];
    /** The tag types of the spans over no letter or digit of any entity, sorted. */
    readonly overNoEntity: readonly TagType[];
};

/**
 * An outcome pinned: what was measured, and why where it is not what a masker owes -- an entity not masked or joined to
 * another, or a control not clear, carries its residue, the reason written by hand. `typePinned`: a change of the tags' types over the entity
 * is a change of the case (Leeds' LOCATION is pinned so); `typeNote` says why a type is not the gold's.
 */
export type PinnedEntity = {
    readonly outcome: EntityOutcome;
    readonly types: readonly TagType[];
    readonly typePinned: boolean;
    /** Present, and true, when a span over the entity also covers a letter or digit of another entity: two values made one. */
    readonly joined?: true;
    readonly residue?: string;
    readonly typeNote?: string;
};
export type PinnedControl = { readonly outcome: ControlOutcome; readonly residue?: string };
/** `overNoEntity`, in a set that pins it: the tag types of the case's spans over no entity, sorted (score.ts, spansOverNoEntity). */
export type PinnedCase = { readonly entities: readonly PinnedEntity[]; readonly controls: readonly PinnedControl[]; readonly overNoEntity?: readonly TagType[] };
export type Pinned = Readonly<Record<string, PinnedCase>>;

/** The reason a recording gives a residue it has no reason for, which the suite refuses until it is written by hand. */
export const UNREVIEWED = 'unreviewed';

// ---------------------------------------------------------------------------------------------------------------------
// The shapes a text holds, in the order a case lists them: each is a form of pasted, PDF or OCR text that the corpus does
// not hold. Code points by number, so that this source holds none of the characters it names.

const UNICODE_SPACES = new Set([0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009,
    0x200a, 0x202f, 0x205f, 0x3000]);

function anyCodePoint(text: string, test: (code: number) => boolean): boolean {
    for (const ch of text) if (test(ch.codePointAt(0)!)) return true;
    return false;
}

export const SHAPES = [
    ['crlf', (t: string) => t.includes('\r\n')],
    ['cr', (t: string) => /\r(?!\n)/.test(t)],
    // a line break, then nothing but spaces or tabs, then another: CR LF is one break
    ['blank-line', (t: string) => /(\r\n|\n|\r(?!\n))[ \t]*(\r\n|\n|\r)/.test(t)],
    ['tab', (t: string) => t.includes('\t')],
    ['space-run', (t: string) => t.includes('  ')],
    ['nbsp', (t: string) => anyCodePoint(t, (c) => c === 0xa0)],
    ['unicode-space', (t: string) => anyCodePoint(t, (c) => UNICODE_SPACES.has(c))],
    ['zero-width', (t: string) => anyCodePoint(t, (c) => c >= 0x200b && c <= 0x200d)],
    ['direction-mark', (t: string) => anyCodePoint(t, (c) => c === 0x200e || c === 0x200f)],
    ['bom', (t: string) => anyCodePoint(t, (c) => c === 0xfeff)],
    ['arabic-indic-digit', (t: string) => anyCodePoint(t, (c) => c >= 0x660 && c <= 0x669)],
    ['fullwidth-digit', (t: string) => anyCodePoint(t, (c) => c >= 0xff10 && c <= 0xff19)],
    ['line-separator', (t: string) => anyCodePoint(t, (c) => c === 0x2028)],
    ['paragraph-separator', (t: string) => anyCodePoint(t, (c) => c === 0x2029)],
    ['emoji', (t: string) => anyCodePoint(t, (c) => c >= 0x1f300 && c <= 0x1faff)],
    ['left-single-quote', (t: string) => anyCodePoint(t, (c) => c === 0x2018)],
    ['right-single-quote', (t: string) => anyCodePoint(t, (c) => c === 0x2019)],
] as const;
export type ShapeName = (typeof SHAPES)[number][0];
export const SHAPE_NAMES: readonly ShapeName[] = SHAPES.map(([name]) => name);

export function shapesOf(text: string): ShapeName[] {
    return SHAPES.filter(([, test]) => test(text)).map(([name]) => name);
}

// ---------------------------------------------------------------------------------------------------------------------

/**
 * The brackets of a tag form and the escape's own character, none of which a case holds: the masker escapes them before
 * anything reads the text (docs/architecture/formats/tags.md), and an escape that grew a text would move every span
 * after it off the case's offsets. Also the forms a model normalizes a bracket into, which a later escape may take.
 */
const BRACKETS = new Set([0x5b, 0xff3b, 0x3014, 0x3010, 0x27e6, 0x3018, 0xfe5d]);
function hasLoneSurrogate(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
            if (next >= 0xdc00 && next <= 0xdfff) i++;
            else return true;
        } else if (code >= 0xdc00 && code <= 0xdfff) return true;
    }
    return false;
}
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
    const own = Object.keys(value);
    return own.length === keys.length && keys.every((k) => own.includes(k));
}

function stretchProblem(text: string, s: unknown, typed: boolean): string | null {
    if (!isRecord(s) || !sameKeys(s, typed ? ['start', 'end', 'type', 'surface'] : ['start', 'end', 'surface'])) return 'not a stretch';
    const { start, end, surface } = s;
    if (!Number.isInteger(start) || !Number.isInteger(end) || typeof surface !== 'string') return 'not a stretch';
    if (!((start as number) >= 0 && (start as number) < (end as number) && (end as number) <= text.length)) return `offsets ${start}-${end} outside the text`;
    if (text.slice(start as number, end as number) !== surface) {
        const found = text.indexOf(surface);
        return `offsets ${start}-${end} do not hold ${JSON.stringify(surface)}${found >= 0 ? ` (found at ${found})` : ''}`;
    }
    if (!LETTER_OR_DIGIT.test(surface)) return `${JSON.stringify(surface)} holds no letter or digit`;
    if (typed && !(ENTITY_TYPES as readonly unknown[]).includes(s.type)) return `type ${String(s.type)} is not a type of the masker`;
    return null;
}

/** The problems of a cases file, read as JSON: none for a set the runner and the suite can read, its cases of `forms`. */
export function checkCases(raw: unknown, forms: readonly string[] = FORMS): string[] {
    if (!Array.isArray(raw)) return ['the cases are not an array'];
    const problems: string[] = [];
    const ids = new Set<string>();
    raw.forEach((c, k) => {
        const where = isRecord(c) && typeof c.id === 'string' ? c.id : `case ${k}`;
        if (!isRecord(c) || !sameKeys(c, ['id', 'form', 'text', 'shapes', 'entities', 'controls'])) {
            problems.push(`${where}: not a case`);
            return;
        }
        if (typeof c.id !== 'string' || !ID.test(c.id)) problems.push(`${where}: its id is not lower-case words joined by hyphens`);
        else if (ids.has(c.id)) problems.push(`${where}: its id is not unique`);
        else ids.add(c.id);
        if (!(forms as readonly unknown[]).includes(c.form)) problems.push(`${where}: form ${String(c.form)} is not a form`);
        const text = c.text;
        if (typeof text !== 'string' || text.length === 0) {
            problems.push(`${where}: no text`);
            return;
        }
        if (text.length > WINDOW_PLAN.width) problems.push(`${where}: longer than one window of the NER`);
        if (hasLoneSurrogate(text)) problems.push(`${where}: a lone surrogate`);
        if (anyCodePoint(text, (code) => BRACKETS.has(code))) problems.push(`${where}: a bracket the masker escapes`);
        if (!Array.isArray(c.shapes) || JSON.stringify(c.shapes) !== JSON.stringify(shapesOf(text))) {
            problems.push(`${where}: shapes ${JSON.stringify(c.shapes)}, its text holds ${JSON.stringify(shapesOf(text))}`);
        }
        if (!Array.isArray(c.entities) || !Array.isArray(c.controls)) {
            problems.push(`${where}: no entities or controls`);
            return;
        }
        const stretches: { start: number; end: number }[] = [];
        for (const [list, typed] of [[c.entities, true], [c.controls, false]] as const) {
            for (const s of list) {
                const problem = stretchProblem(text, s, typed);
                if (problem) problems.push(`${where}: ${problem}`);
                else stretches.push(s as { start: number; end: number });
            }
        }
        stretches.sort((a, b) => a.start - b.start);
        for (let i = 1; i < stretches.length; i++) {
            if (stretches[i].start < stretches[i - 1].end) problems.push(`${where}: two stretches overlap at ${stretches[i].start}`);
        }
        if (c.entities.length === 0 && c.controls.length === 0) problems.push(`${where}: neither an entity nor a control`);
    });
    return problems;
}

const ENTITY_OUTCOMES: readonly unknown[] = ['masked', 'partial', 'clear'];
const CONTROL_OUTCOMES: readonly unknown[] = ['clear', 'masked'];

function residueProblem(value: Record<string, unknown>, owed: boolean): string | null {
    if (!owed) return 'residue' in value ? 'a residue on an outcome that is none' : null;
    if (typeof value.residue !== 'string' || value.residue.trim() === '') return 'a residue without its reason';
    if (value.residue.startsWith(UNREVIEWED)) return 'a residue whose reason is not written yet';
    return null;
}

/**
 * The problems of a pinned file against the cases: every case pinned, nothing else, each residue with its reason; in a
 * set that pins them (`pinsSpurious`), every case's spans over no entity.
 */
export function checkPinned(cases: readonly GoldCase[], raw: unknown, partial = false, pinsSpurious = false): string[] {
    if (!isRecord(raw)) return ['the pinned outcomes are not an object'];
    const problems: string[] = [];
    const ids = new Set(cases.map((c) => c.id));
    for (const id of Object.keys(raw)) if (!ids.has(id)) problems.push(`${id}: pinned, and no case`);
    for (const c of cases) {
        const p = raw[c.id];
        if (p === undefined) {
            if (!partial) problems.push(`${c.id}: not pinned`);
            continue;
        }
        if (!isRecord(p) || !sameKeys(p, pinsSpurious ? ['entities', 'controls', 'overNoEntity'] : ['entities', 'controls'])
            || !Array.isArray(p.entities) || !Array.isArray(p.controls)
            || p.entities.length !== c.entities.length || p.controls.length !== c.controls.length) {
            problems.push(`${c.id}: not one outcome per entity and per control${pinsSpurious ? ', and the spans over no entity' : ''}`);
            continue;
        }
        if (pinsSpurious) {
            const over = p.overNoEntity as unknown[];
            if (!Array.isArray(over) || !over.every((t) => (TAG_TYPES as readonly unknown[]).includes(t))
                || JSON.stringify(over) !== JSON.stringify([...over].sort())) {
                problems.push(`${c.id}: its spans over no entity are not tag types, sorted`);
            }
        }
        p.entities.forEach((e: unknown, k: number) => {
            const where = `${c.id}: entity ${k}`;
            if (!isRecord(e) || !ENTITY_OUTCOMES.includes(e.outcome) || !Array.isArray(e.types) || typeof e.typePinned !== 'boolean'
                || ('joined' in e && e.joined !== true)
                || Object.keys(e).some((key) => !['outcome', 'types', 'typePinned', 'joined', 'residue', 'typeNote'].includes(key))) {
                problems.push(`${where}: not an entity's outcome`);
                return;
            }
            const types = e.types as unknown[];
            if (!types.every((t) => (TAG_TYPES as readonly unknown[]).includes(t)) || JSON.stringify(types) !== JSON.stringify([...new Set(types)].sort())) {
                problems.push(`${where}: its types are not tag types, sorted and unique`);
            }
            if ((e.outcome === 'clear') !== (types.length === 0)) problems.push(`${where}: types and coverage disagree`);
            if ('typeNote' in e && (typeof e.typeNote !== 'string' || e.typeNote.trim() === '')) problems.push(`${where}: an empty type note`);
            // A join owes its reason as a leak does: two values under one span are one identity, whatever it covers.
            const residue = residueProblem(e, e.outcome !== 'masked' || e.joined === true);
            if (residue) problems.push(`${where}: ${residue}`);
        });
        p.controls.forEach((k: unknown, i: number) => {
            const where = `${c.id}: control ${i}`;
            if (!isRecord(k) || !CONTROL_OUTCOMES.includes(k.outcome) || Object.keys(k).some((key) => !['outcome', 'residue'].includes(key))) {
                problems.push(`${where}: not a control's outcome`);
                return;
            }
            const residue = residueProblem(k, k.outcome !== 'clear');
            if (residue) problems.push(`${where}: ${residue}`);
        });
    }
    return problems;
}

/** The root of the repository, which the list of sets names their files from. */
export const REPOSITORY = join(import.meta.dirname, '../../../../..');

/** The gold set as its files hold it, unchecked: the runner and the suite check it before anything reads it. */
export function readGold(dir: string = import.meta.dirname): { raw: unknown; pinnedRaw: unknown; casesBytes: Buffer; pinnedBytes: Buffer | null } {
    return readFiles(join(dir, CASES_FILE), join(dir, PINNED_FILE));
}

/** A set of the list (tools/gold/sets.ts) as its files hold it, unchecked, read from the repository at `root`. */
export function readSet(set: GoldSet, root: string = REPOSITORY): { raw: unknown; pinnedRaw: unknown; casesBytes: Buffer; pinnedBytes: Buffer | null } {
    return readFiles(join(root, set.cases), join(root, set.pinned));
}

/**
 * A set's files as readSet reads them, or why they cannot be read -- a cases file missing, a file that is no JSON --: a
 * refusal, which the runner gives as exit 2 as it gives a malformed case, where a pinned file of no JSON would leave the
 * runner with an uncaught SyntaxError, exit 1 and no report.
 */
export function readSetOrRefusal(set: GoldSet, root: string = REPOSITORY): ReturnType<typeof readSet> | { readonly refused: string } {
    try {
        return readSet(set, root);
    } catch (error) {
        return { refused: (error as Error).message };
    }
}

function readFiles(casesFile: string, pinnedFile: string): { raw: unknown; pinnedRaw: unknown; casesBytes: Buffer; pinnedBytes: Buffer | null } {
    const casesBytes = readFileSync(casesFile);
    let pinnedBytes: Buffer | null = null;
    try {
        pinnedBytes = readFileSync(pinnedFile);
    } catch {
        pinnedBytes = null;
    }
    return {
        raw: JSON.parse(casesBytes.toString('utf8')),
        pinnedRaw: pinnedBytes === null ? null : JSON.parse(pinnedBytes.toString('utf8')),
        casesBytes,
        pinnedBytes,
    };
}
