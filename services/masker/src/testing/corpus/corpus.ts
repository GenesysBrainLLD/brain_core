// The English corpus's shapes, and the strict reading of a corpus and of a prediction.
//
// The corpus is the yardstick the masker is measured with (generate.ts writes it, score.ts measures a prediction
// against it). A yardstick read loosely measures something else: a prediction with an id the corpus does not have, a
// document predicted twice, an offset past the text or two predicted spans over the same letters would each be scored
// as something, and the number would be wrong with nothing to say so. So each is refused, with the reason a test can
// name, and never scored. The gold is read as strictly, so that a corpus file damaged after it was frozen is refused
// rather than measured against.

import { TIER12_TYPES, TIER3_TYPES, type EntityType } from '../../entities.ts';

/** Every type a gold entity or a predicted span may carry: the closed set of entities.ts, in its order. */
export const ENTITY_TYPES: readonly EntityType[] = [...TIER12_TYPES, ...TIER3_TYPES, 'CARD'];

export const SPLITS = ['dev', 'test'] as const;
export type Split = (typeof SPLITS)[number];

/** What sits inside a name's span around its bare name: a title before a person, a generational suffix after one, a legal form after a company. */
export const AFFIX_KINDS = ['title', 'suffix', 'legal'] as const;
export type AffixKind = (typeof AFFIX_KINDS)[number];

/** The kinds of IDENTIFIER the corpus writes, in `detail`: the masker's two jurisdictions (US, UK) and the IBAN. */
export const IDENTIFIER_DETAILS = ['iban', 'ssn', 'nino', 'vat', 'routing', 'sortcode', 'account'] as const;

export type Affix = { readonly kind: AffixKind; readonly start: number; readonly end: number };

export type GoldEntity = {
    /** UTF-16 code units of the clear text, end exclusive. */
    readonly start: number;
    readonly end: number;
    readonly type: EntityType;
    /** PERSON and ORGANIZATION, always: the bare name, without its affixes; the whole span when it has none. */
    readonly core?: readonly [number, number];
    /** PERSON and ORGANIZATION, always, possibly empty: each affix inside the span, in the order of the text. */
    readonly affixes?: readonly Affix[];
    /** IDENTIFIER, always: which identifier it is. */
    readonly detail?: string;
};

export type CorpusDocument = {
    readonly id: string;
    readonly split: Split;
    readonly kind: string;
    readonly text: string;
    /** In the order of the text, never overlapping. */
    readonly entities: readonly GoldEntity[];
    /** What the document was written to hold, sorted; a name starting with `neg-` is a negative it plants. */
    readonly phenomena: readonly string[];
};

export type PredictedSpan = { readonly start: number; readonly end: number; readonly type: EntityType };

export type Prediction = {
    readonly id: string;
    /** Over the clear text, in UTF-16 code units, end exclusive; never two over the same position. */
    readonly spans: readonly PredictedSpan[];
    /** The document was refused or timed out: no spans, and the document is counted apart. */
    readonly failed?: string;
};

export type Refusal =
    | 'malformed'
    | 'duplicate_id'
    | 'unknown_id'
    | 'missing_prediction'
    | 'offset_out_of_range'
    | 'overlapping_spans'
    | 'unknown_type'
    | 'failed_with_spans'
    | 'bad_option';

/** An input the corpus's reader or the scorer will not take, with the reason, and what in the input it is. */
export class CorpusRefused extends Error {
    readonly reason: Refusal;
    constructor(reason: Refusal, detail: string) {
        super(`${reason}: ${detail}`);
        this.name = 'CorpusRefused';
        this.reason = reason;
    }
}

const NAMES_WITH_PARTS: ReadonlySet<EntityType> = new Set(['PERSON', 'ORGANIZATION']);

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keysWithin(value: Record<string, unknown>, allowed: readonly string[], required: readonly string[], where: string): void {
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) throw new CorpusRefused('malformed', `${where}: a key the shape does not have, ${JSON.stringify(key)}`);
    }
    for (const key of required) {
        if (!(key in value)) throw new CorpusRefused('malformed', `${where}: no ${JSON.stringify(key)}`);
    }
}

function isOffset(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value);
}

/** Whether every surrogate of the text is half of a pair: a lone one is no character, and no offset around it means anything. */
function wellFormed(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        if (unit >= 0xd800 && unit <= 0xdbff) {
            const next = text.charCodeAt(i + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
            i++;
        } else if (unit >= 0xdc00 && unit <= 0xdfff) {
            return false;
        }
    }
    return true;
}

/** Whether an offset falls between the two halves of a surrogate pair, where no span may begin or end. */
function splitsAPair(text: string, offset: number): boolean {
    if (offset <= 0 || offset >= text.length) return false;
    const before = text.charCodeAt(offset - 1);
    const after = text.charCodeAt(offset);
    return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

function checkRange(text: string, start: unknown, end: unknown, where: string): void {
    if (!isOffset(start) || !isOffset(end)) throw new CorpusRefused('malformed', `${where}: offsets that are not integers`);
    if (start < 0 || end > text.length || start >= end) {
        throw new CorpusRefused('offset_out_of_range', `${where}: [${start}, ${end}) in a text of ${text.length}`);
    }
    if (splitsAPair(text, start) || splitsAPair(text, end)) {
        throw new CorpusRefused('offset_out_of_range', `${where}: [${start}, ${end}) splits a surrogate pair`);
    }
}

function checkType(type: unknown, where: string): asserts type is EntityType {
    if (typeof type !== 'string' || !(ENTITY_TYPES as readonly string[]).includes(type)) {
        throw new CorpusRefused('unknown_type', `${where}: ${JSON.stringify(type)}`);
    }
}

function checkEntity(text: string, raw: unknown, where: string): GoldEntity {
    if (!isObject(raw)) throw new CorpusRefused('malformed', `${where}: not an object`);
    keysWithin(raw, ['start', 'end', 'type', 'core', 'affixes', 'detail'], ['start', 'end', 'type'], where);
    checkRange(text, raw.start, raw.end, where);
    checkType(raw.type, where);
    const start = raw.start as number;
    const end = raw.end as number;
    const type = raw.type;
    if (NAMES_WITH_PARTS.has(type)) {
        if (!Array.isArray(raw.core) || raw.core.length !== 2) throw new CorpusRefused('malformed', `${where}: a ${type} has a core of two offsets`);
        const [c0, c1] = raw.core as unknown[];
        checkRange(text, c0, c1, `${where}, its core`);
        if ((c0 as number) < start || (c1 as number) > end) throw new CorpusRefused('malformed', `${where}: its core is not inside its span`);
        if (!Array.isArray(raw.affixes)) throw new CorpusRefused('malformed', `${where}: a ${type} has a list of affixes`);
        const affixes: Affix[] = [];
        let previousEnd = start;
        for (const [i, a] of (raw.affixes as unknown[]).entries()) {
            const at = `${where}, affix ${i}`;
            if (!isObject(a)) throw new CorpusRefused('malformed', `${at}: not an object`);
            keysWithin(a, ['kind', 'start', 'end'], ['kind', 'start', 'end'], at);
            if (!(AFFIX_KINDS as readonly unknown[]).includes(a.kind)) throw new CorpusRefused('malformed', `${at}: kind ${JSON.stringify(a.kind)}`);
            checkRange(text, a.start, a.end, at);
            const kind = a.kind as AffixKind;
            const aStart = a.start as number;
            const aEnd = a.end as number;
            if (aStart < previousEnd || aEnd > end) throw new CorpusRefused('malformed', `${at}: not inside the span, after the affix before it`);
            const before = aEnd <= (c0 as number);
            const after = aStart >= (c1 as number);
            const fits = type === 'PERSON' ? (kind === 'title' && before) || (kind === 'suffix' && after) : kind === 'legal' && after;
            if (!fits) throw new CorpusRefused('malformed', `${at}: a ${kind} cannot sit there in a ${type}`);
            affixes.push({ kind, start: aStart, end: aEnd });
            previousEnd = aEnd;
        }
        if (raw.detail !== undefined) throw new CorpusRefused('malformed', `${where}: a detail on a ${type}`);
        return { start, end, type, core: [c0 as number, c1 as number], affixes };
    }
    if (raw.core !== undefined || raw.affixes !== undefined) throw new CorpusRefused('malformed', `${where}: a core or affixes on a ${type}`);
    if (type === 'IDENTIFIER') {
        if (typeof raw.detail !== 'string' || !(IDENTIFIER_DETAILS as readonly string[]).includes(raw.detail)) {
            throw new CorpusRefused('malformed', `${where}: an IDENTIFIER's detail, ${JSON.stringify(raw.detail)}`);
        }
        return { start, end, type, detail: raw.detail };
    }
    if (raw.detail !== undefined) throw new CorpusRefused('malformed', `${where}: a detail on a ${type}`);
    return { start, end, type };
}

/** A corpus as the scorer takes it: every document of the shape, ids unique, its entities in order and apart. Throws CorpusRefused. */
export function checkCorpus(raw: readonly unknown[]): CorpusDocument[] {
    const seen = new Set<string>();
    return raw.map((doc, n) => {
        const where = `gold document ${n + 1}`;
        if (!isObject(doc)) throw new CorpusRefused('malformed', `${where}: not an object`);
        keysWithin(doc, ['id', 'split', 'kind', 'text', 'entities', 'phenomena'], ['id', 'split', 'kind', 'text', 'entities', 'phenomena'], where);
        if (typeof doc.id !== 'string' || doc.id === '') throw new CorpusRefused('malformed', `${where}: an id is a string`);
        if (seen.has(doc.id)) throw new CorpusRefused('duplicate_id', `${where}: ${JSON.stringify(doc.id)} again`);
        seen.add(doc.id);
        const at = `gold ${doc.id}`;
        if (!(SPLITS as readonly unknown[]).includes(doc.split)) throw new CorpusRefused('malformed', `${at}: split ${JSON.stringify(doc.split)}`);
        if (typeof doc.kind !== 'string' || doc.kind === '') throw new CorpusRefused('malformed', `${at}: a kind is a string`);
        if (typeof doc.text !== 'string' || !wellFormed(doc.text)) throw new CorpusRefused('malformed', `${at}: a text is well-formed UTF-16`);
        if (!Array.isArray(doc.phenomena) || doc.phenomena.some((p) => typeof p !== 'string' || p === '')
            || new Set(doc.phenomena).size !== doc.phenomena.length) {
            throw new CorpusRefused('malformed', `${at}: phenomena are distinct strings`);
        }
        if (!Array.isArray(doc.entities)) throw new CorpusRefused('malformed', `${at}: entities are a list`);
        const text = doc.text;
        const entities = doc.entities.map((e, i) => checkEntity(text, e, `${at}, entity ${i}`));
        for (let i = 1; i < entities.length; i++) {
            if (entities[i].start < entities[i - 1].end) {
                throw new CorpusRefused('overlapping_spans', `${at}: entities ${i - 1} and ${i} overlap, or are out of order`);
            }
        }
        return { id: doc.id, split: doc.split as Split, kind: doc.kind, text, entities, phenomena: [...doc.phenomena] as string[] };
    });
}

/**
 * Predictions as the scorer takes them, against the corpus they predict: ids the corpus has, each once; spans of the
 * shape, inside their text and apart; a failed document with no span. The spans come back sorted. Throws CorpusRefused.
 */
export function checkPredictions(raw: readonly unknown[], corpus: ReadonlyMap<string, CorpusDocument>): Prediction[] {
    const seen = new Set<string>();
    return raw.map((p, n) => {
        const where = `prediction ${n + 1}`;
        if (!isObject(p)) throw new CorpusRefused('malformed', `${where}: not an object`);
        keysWithin(p, ['id', 'spans', 'failed'], ['id', 'spans'], where);
        if (typeof p.id !== 'string') throw new CorpusRefused('malformed', `${where}: an id is a string`);
        const doc = corpus.get(p.id);
        if (doc === undefined) throw new CorpusRefused('unknown_id', `${where}: ${JSON.stringify(p.id)} is no document of the corpus`);
        if (seen.has(p.id)) throw new CorpusRefused('duplicate_id', `${where}: ${JSON.stringify(p.id)} predicted again`);
        seen.add(p.id);
        const at = `prediction ${p.id}`;
        if (!Array.isArray(p.spans)) throw new CorpusRefused('malformed', `${at}: spans are a list`);
        if (p.failed !== undefined) {
            if (typeof p.failed !== 'string' || p.failed === '') throw new CorpusRefused('malformed', `${at}: failed is a reason, a string`);
            if (p.spans.length > 0) throw new CorpusRefused('failed_with_spans', `${at}: failed, with ${p.spans.length} spans`);
            return { id: p.id, spans: [], failed: p.failed };
        }
        const spans = p.spans.map((s, i) => {
            const sat = `${at}, span ${i}`;
            if (!isObject(s)) throw new CorpusRefused('malformed', `${sat}: not an object`);
            keysWithin(s, ['start', 'end', 'type'], ['start', 'end', 'type'], sat);
            checkRange(doc.text, s.start, s.end, sat);
            checkType(s.type, sat);
            return { start: s.start as number, end: s.end as number, type: s.type };
        }).sort((a, b) => a.start - b.start || a.end - b.end);
        for (let i = 1; i < spans.length; i++) {
            if (spans[i].start < spans[i - 1].end) {
                throw new CorpusRefused('overlapping_spans', `${at}: [${spans[i - 1].start}, ${spans[i - 1].end}) and [${spans[i].start}, ${spans[i].end}) overlap`);
            }
        }
        return { id: p.id, spans };
    });
}

/** The values of a JSONL text: one JSON value a line, every line ended by a newline, no blank line. Throws CorpusRefused. */
export function parseJsonl(text: string, what: string): unknown[] {
    if (text === '') return [];
    if (!text.endsWith('\n')) throw new CorpusRefused('malformed', `${what}: the last line has no newline`);
    return text.slice(0, -1).split('\n').map((line, i) => {
        if (line.trim() === '') throw new CorpusRefused('malformed', `${what}, line ${i + 1}: blank`);
        try {
            return JSON.parse(line) as unknown;
        } catch (error) {
            throw new CorpusRefused('malformed', `${what}, line ${i + 1}: not JSON (${(error as Error).message})`);
        }
    });
}

function entityJson(e: GoldEntity): string {
    const parts = [`"start":${e.start}`, `"end":${e.end}`, `"type":${JSON.stringify(e.type)}`];
    if (e.core !== undefined) parts.push(`"core":[${e.core[0]},${e.core[1]}]`);
    if (e.affixes !== undefined) {
        parts.push(`"affixes":[${e.affixes.map((a) => `{"kind":${JSON.stringify(a.kind)},"start":${a.start},"end":${a.end}}`).join(',')}]`);
    }
    if (e.detail !== undefined) parts.push(`"detail":${JSON.stringify(e.detail)}`);
    return `{${parts.join(',')}}`;
}

/** The corpus as JSONL, a document a line, every key in one fixed order, so that the same corpus is the same bytes. */
export function corpusJsonl(docs: readonly CorpusDocument[]): string {
    return docs.map((d) => `{"id":${JSON.stringify(d.id)},"split":${JSON.stringify(d.split)},"kind":${JSON.stringify(d.kind)},`
        + `"text":${JSON.stringify(d.text)},"entities":[${d.entities.map(entityJson).join(',')}],`
        + `"phenomena":${JSON.stringify(d.phenomena)}}\n`).join('');
}
