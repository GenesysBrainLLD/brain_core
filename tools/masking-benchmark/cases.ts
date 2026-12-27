// The class cases of the masking benchmark: texts written for the classes, each by its parts, so that its ground truth is the parts' own
// and never what the masker found. A file a class, `classes/<class>.json`, ASCII, every other character a JSON escape, as the gold set's
// files are written: gate 11 refuses a raw control byte, and an escape says which character it is. A file's `row` is the title its
// class is filed under; a case's `role`, a positive control (the same values in a form that is read) or a comparison (the same content in
// another language or script), is read apart from it: a field, so that no wording of a note moves a case. `registry` masks its pages as
// the sealed route masks a document's, each with the types its earlier pages' identities were claimed under, the first claim kept. An
// entity is the stretch a reader masks as one value, by the gold set's convention (services/masker/src/testing/gold/gold.ts), `same`
// joining the writings of one value or one person, whose tags say what the masker made of them; a control, a stretch the masking must
// leave in clear; a page, a write of its own. The layouts are held to the case's text, so that "measured with a tab" is a fact about the
// case; a class with no case of a layout says why in `notApplicable`.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TIER12_TYPES, TIER3_TYPES, type EntityType } from '../../services/masker/src/entities.ts';
import { WINDOW_PLAN } from '../../services/masker/src/ner/model.ts';
import { windowsOf } from '../../services/masker/src/ner/windows.ts';

export const CLASSES_DIR = join(import.meta.dirname, 'classes');

/** Every class the benchmark has cases for, in the order it reads and reports them: the INKWELL class first. */
export const CLASSES = [
    'inkwell', 'identity-forms', 'cjk-coarse',
    'tier3-scripts', 'tier3-separators', 'tier3-forms', 'second-writing', 'first-form-cells',
    'dob-direction-marks', 'tab-table-header', 'astral-digit-sum', 'json-money-key', 'csv-comma-sum', 'csv-sheet-header',
    'negative-sum-signs', 'dob-other-calendar', 'dob-word-before', 'malay-cycle-year',
    'sheet-separators', 'sheet-header-lines', 'fullwidth-names', 'type-without-context', 'detector-wins',
    'digitless-numbers', 'asked-words', 'percentages',
] as const;
export type ClassName = (typeof CLASSES)[number];

export const LAYOUTS = [
    'plain', 'crlf', 'tab', 'nbsp', 'zero-width', 'direction-mark', 'fullwidth-digits', 'start', 'end', 'page-edge', 'window-edge',
] as const;
export type Layout = (typeof LAYOUTS)[number];

const ENTITY_TYPES: readonly EntityType[] = [...TIER12_TYPES, ...TIER3_TYPES, 'CARD'];

export type CaseEntity = { readonly start: number; readonly end: number; readonly type: EntityType; readonly surface: string; readonly same?: string };
export type CaseControl = { readonly start: number; readonly end: number; readonly surface: string };
/** A page: a text masked alone, with its entities and controls over it. */
export type CasePage = { readonly text: string; readonly entities: readonly CaseEntity[]; readonly controls: readonly CaseControl[] };
export const ROLES = ['control', 'comparison'] as const;
export type Role = (typeof ROLES)[number];
export type ClassCase = {
    readonly id: string; readonly class: ClassName; readonly layout: Layout; readonly note?: string; readonly pages: readonly CasePage[];
    readonly role?: Role; readonly form?: string; readonly registry?: true;
};

/** A case's part of its class: the row's own form, or a control or a comparison beside it. */
export function roleOf(c: Pick<ClassCase, 'role'>): Role | 'row' {
    return c.role ?? 'row';
}
export type ClassFile = { readonly class: ClassName; readonly row: string; readonly notApplicable: Readonly<Partial<Record<Layout, string>>>; readonly cases: readonly ClassCase[] };

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

const anyCodePoint = (text: string, test: (code: number) => boolean): boolean => {
    for (const ch of text) if (test(ch.codePointAt(0)!)) return true;
    return false;
};

/** What each layout requires of a case's pages. */
const HOLDS: Readonly<Record<Layout, (c: Omit<ClassCase, 'id' | 'class' | 'layout'>) => boolean>> = {
    plain: () => true,
    crlf: (c) => c.pages.some((p) => p.text.includes('\r\n')),
    tab: (c) => c.pages.some((p) => p.text.includes('\t')),
    nbsp: (c) => c.pages.some((p) => anyCodePoint(p.text, (x) => x === 0xa0 || x === 0x202f)),
    'zero-width': (c) => c.pages.some((p) => anyCodePoint(p.text, (x) => (x >= 0x200b && x <= 0x200d) || x === 0x2060 || x === 0xfeff)),
    'direction-mark': (c) => c.pages.some((p) => anyCodePoint(p.text, (x) => x === 0x200e || x === 0x200f || x === 0x61c)),
    'fullwidth-digits': (c) => c.pages.some((p) => anyCodePoint(p.text, (x) => x >= 0xff10 && x <= 0xff19)),
    start: (c) => c.pages.some((p) => p.entities.some((e) => e.start === 0)),
    end: (c) => c.pages.some((p) => p.entities.some((e) => e.end === p.text.length)),
    'page-edge': (c) => c.pages.length > 1 && c.pages.some((p, k) => (k > 0 && p.entities.some((e) => e.start === 0))
        || (k < c.pages.length - 1 && p.entities.some((e) => e.end === p.text.length))),
    // An entity a cut of the NER's windows crosses: no window but one that ends inside it holds its start, the next its end.
    'window-edge': (c) => c.pages.some((p) => windowsOf(p.text, WINDOW_PLAN).slice(0, -1).some((w) => p.entities.some((e) => e.start < w.end && w.end < e.end))),
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean =>
    required.every((k) => k in value) && Object.keys(value).every((k) => required.includes(k) || optional.includes(k));

/** A case's pages from its parts, or the problem that refuses it. */
export function pagesOf(parts: unknown): CasePage[] | string {
    if (!Array.isArray(parts) || parts.length === 0) return 'no parts';
    const pages: { text: string; entities: CaseEntity[]; controls: CaseControl[] }[] = [{ text: '', entities: [], controls: [] }];
    for (const part of parts) {
        const page = pages[pages.length - 1]!;
        if (typeof part === 'string') {
            if (part === '') return 'an empty string part';
            page.text += part;
        } else if (isRecord(part) && onlyKeys(part, ['e', 't'], ['same'])) {
            const { e, t, same } = part;
            if (!(ENTITY_TYPES as readonly unknown[]).includes(e)) return `${JSON.stringify(e)} is not a type of the masker`;
            if (typeof t !== 'string' || !LETTER_OR_DIGIT.test(t)) return `the entity ${JSON.stringify(t)} holds no letter or digit`;
            if (same !== undefined && (typeof same !== 'string' || same === '')) return `the entity ${JSON.stringify(t)}'s "same" is not a key`;
            page.entities.push({ start: page.text.length, end: page.text.length + t.length, type: e as EntityType, surface: t, ...(same === undefined ? {} : { same: same as string }) });
            page.text += t;
        } else if (isRecord(part) && onlyKeys(part, ['c'])) {
            if (typeof part.c !== 'string' || !LETTER_OR_DIGIT.test(part.c)) return `the control ${JSON.stringify(part.c)} holds no letter or digit`;
            page.controls.push({ start: page.text.length, end: page.text.length + part.c.length, surface: part.c });
            page.text += part.c;
        } else if (isRecord(part) && onlyKeys(part, ['page']) && part.page === true) {
            pages.push({ text: '', entities: [], controls: [] });
        } else {
            return `${JSON.stringify(part)} is not a part`;
        }
    }
    if (pages.some((p) => p.text === '')) return 'an empty page';
    if (pages.some((p) => LONE_SURROGATE.test(p.text))) return 'a page holds a lone surrogate';
    if (pages.every((p) => p.entities.length === 0 && p.controls.length === 0)) return 'neither an entity nor a control';
    return pages;
}

/** A class file read and checked: the file, or every problem it has. `seen` holds the ids of the files read before it. */
export function readClassFile(name: string, raw: unknown, seen: Set<string> = new Set()): ClassFile | { readonly problems: readonly string[] } {
    const problems: string[] = [];
    if (!isRecord(raw) || !onlyKeys(raw, ['class', 'row', 'cases'], ['notApplicable'])) return { problems: [`${name}: not a class file`] };
    const cls = raw.class as ClassName;
    if (!(CLASSES as readonly unknown[]).includes(cls)) problems.push(`${name}: ${JSON.stringify(raw.class)} is not a class`);
    else if (name !== `${cls}.json`) problems.push(`${name}: the file of class ${cls} is ${cls}.json`);
    if (typeof raw.row !== 'string' || raw.row.trim() !== raw.row || raw.row === '') problems.push(`${name}: no row`);
    const notApplicable = (raw.notApplicable ?? {}) as Record<string, unknown>;
    if (!isRecord(notApplicable)) problems.push(`${name}: notApplicable is not an object`);
    if (!Array.isArray(raw.cases) || raw.cases.length === 0) return { problems: [...problems, `${name}: no cases`] };
    const cases: ClassCase[] = [];
    for (const [k, c] of raw.cases.entries()) {
        const where = `${name}: ${isRecord(c) && typeof c.id === 'string' ? c.id : `case ${k}`}`;
        if (!isRecord(c) || !onlyKeys(c, ['id', 'layout', 'parts'], ['note', 'role', 'form', 'registry'])) { problems.push(`${where}: not a case`); continue; }
        if (typeof c.id !== 'string' || !ID.test(c.id)) { problems.push(`${where}: its id is not lowercase words joined by hyphens`); continue; }
        if (seen.has(c.id)) { problems.push(`${where}: an id already used`); continue; }
        seen.add(c.id);
        if (!(LAYOUTS as readonly unknown[]).includes(c.layout)) { problems.push(`${where}: ${JSON.stringify(c.layout)} is not a layout`); continue; }
        if (c.note !== undefined && typeof c.note !== 'string') { problems.push(`${where}: its note is not text`); continue; }
        if (c.role !== undefined && !(ROLES as readonly unknown[]).includes(c.role)) { problems.push(`${where}: ${JSON.stringify(c.role)} is not a role`); continue; }
        if (c.form !== undefined && (typeof c.form !== 'string' || c.form.trim() === '' || c.form.trim() !== c.form)) { problems.push(`${where}: its form is not a name`); continue; }
        if (c.registry !== undefined && c.registry !== true) { problems.push(`${where}: its registry is true or absent`); continue; }
        const pages = pagesOf(c.parts);
        if (typeof pages === 'string') { problems.push(`${where}: ${pages}`); continue; }
        if (c.registry === true && pages.length < 2) { problems.push(`${where}: a registry needs a page after the first`); continue; }
        const built: ClassCase = {
            id: c.id, class: cls, layout: c.layout as Layout, ...(c.note === undefined ? {} : { note: c.note as string }), pages,
            ...(c.role === undefined ? {} : { role: c.role as Role }), ...(c.form === undefined ? {} : { form: c.form as string }),
            ...(c.registry === undefined ? {} : { registry: true as const }),
        };
        if (!HOLDS[built.layout](built)) { problems.push(`${where}: its text does not hold its layout, ${built.layout}`); continue; }
        cases.push(built);
    }
    for (const layout of LAYOUTS) {
        const has = cases.some((c) => c.layout === layout);
        const why = notApplicable[layout];
        if (has && why !== undefined) problems.push(`${name}: ${layout} has cases and a reason it has none`);
        if (!has && (typeof why !== 'string' || why === '')) problems.push(`${name}: no case of the layout ${layout}, and no reason`);
    }
    for (const key of Object.keys(notApplicable)) if (!(LAYOUTS as readonly string[]).includes(key)) problems.push(`${name}: ${key} is not a layout`);
    if (problems.length > 0) return { problems };
    return { class: cls, row: raw.row as string, notApplicable: notApplicable as Partial<Record<Layout, string>>, cases };
}

/** Every class file of the directory, each checked; throws with every problem of every file. */
export function readClassFiles(dir: string = CLASSES_DIR): ClassFile[] {
    const seen = new Set<string>();
    const files: ClassFile[] = [];
    const problems: string[] = [];
    for (const name of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
        const read = readClassFile(name, JSON.parse(readFileSync(join(dir, name), 'utf8')) as unknown, seen);
        if ('problems' in read) problems.push(...read.problems);
        else files.push(read);
    }
    if (problems.length > 0) throw new Error(problems.join('\n'));
    return CLASSES.flatMap((cls) => files.filter((f) => f.class === cls));
}
