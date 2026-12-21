// A corpus document written left to right, with its gold written by the same hand: every entity is appended as its
// parts, so its span, its bare name and its affixes are known by construction and never found afterwards.
//
// The case of a document or of a line (a chat all in lowercase, a statement's lines in uppercase) is applied to each
// piece as it is appended, and the offsets are counted on what was appended: a transform that changes a length (the
// dotted capital I lowercases to two code units) moves the gold with it, since nothing is measured before it.
//
// build() refuses a document whose gold would be ambiguous to score, a defect of a template and never of a prediction:
// two entities touching (a shift by one character would make them overlap), an entity that ends the text, an entity
// glued to a letter outside it, an edge of whitespace, a line break in anything but an address.

import type { EntityType } from '../../entities.ts';
import type { Affix, AffixKind, CorpusDocument, GoldEntity, Split } from './corpus.ts';

export type CaseMode = 'as-written' | 'lower' | 'upper';

/** A piece of a name's span: its bare name (one per name), an affix, or what separates them (a space, a comma). */
export type Part = { readonly text: string; readonly role: 'core' | AffixKind | 'gap' };

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const HAS_WORD_CHAR = /[\p{L}\p{N}]/u;

export class DocumentBuilder {
    #chunks: string[] = [];
    #length = 0;
    #entities: GoldEntity[] = [];
    #phenomena = new Set<string>();
    #mode: CaseMode;

    constructor(mode: CaseMode = 'as-written') {
        this.#mode = mode;
    }

    get length(): number {
        return this.#length;
    }

    get mode(): CaseMode {
        return this.#mode;
    }

    /** Runs `write` with the case `mode`, then puts the case back. */
    cased(mode: CaseMode, write: () => void): void {
        const before = this.#mode;
        this.#mode = mode;
        try {
            write();
        } finally {
            this.#mode = before;
        }
    }

    #append(piece: string): string {
        const out = this.#mode === 'lower' ? piece.toLowerCase() : this.#mode === 'upper' ? piece.toUpperCase() : piece;
        this.#chunks.push(out);
        this.#length += out.length;
        return out;
    }

    /** Text that is no entity. */
    text(piece: string): this {
        this.#append(piece);
        return this;
    }

    /** An entity with no parts: an e-mail, an amount, an address, a place... `detail` for an IDENTIFIER. */
    entity(type: EntityType, value: string, detail?: string): this {
        if (type === 'PERSON' || type === 'ORGANIZATION') throw new Error(`builder: a ${type} is appended as parts, by name()`);
        const start = this.#length;
        this.#append(value);
        this.#entities.push(detail === undefined ? { start, end: this.#length, type } : { start, end: this.#length, type, detail });
        return this;
    }

    /** A person or a company, as its parts: exactly one core, titles before it, suffixes or legal forms after it. */
    name(type: 'PERSON' | 'ORGANIZATION', parts: readonly Part[]): this {
        const cores = parts.filter((p) => p.role === 'core').length;
        if (cores !== 1) throw new Error(`builder: a ${type} has one core, not ${cores}`);
        if (parts[0].role === 'gap' || parts[parts.length - 1].role === 'gap') throw new Error(`builder: a ${type} starts and ends with a part of itself`);
        const start = this.#length;
        let core: [number, number] | null = null;
        const affixes: Affix[] = [];
        for (const part of parts) {
            const at = this.#length;
            const written = this.#append(part.text);
            if (written.length === 0) throw new Error(`builder: an empty part of a ${type}`);
            if (part.role === 'core') core = [at, this.#length];
            else if (part.role !== 'gap') {
                const allowed = type === 'PERSON' ? (part.role === 'title' && core === null) || (part.role === 'suffix' && core !== null)
                    : part.role === 'legal' && core !== null;
                if (!allowed) throw new Error(`builder: a ${part.role} cannot sit there in a ${type}`);
                affixes.push({ kind: part.role, start: at, end: this.#length });
            }
        }
        this.#entities.push({ start, end: this.#length, type, core: core as [number, number], affixes });
        return this;
    }

    phenomenon(...names: string[]): this {
        for (const n of names) this.#phenomena.add(n);
        return this;
    }

    /** The finished document; throws when its gold would be ambiguous (the header says which cases). */
    build(id: string, split: Split, kind: string): CorpusDocument {
        const text = this.#chunks.join('');
        const entities = this.#entities;
        for (const [i, e] of entities.entries()) {
            const surface = text.slice(e.start, e.end);
            const where = `${id}, entity ${i} (${e.type} ${JSON.stringify(surface)})`;
            if (i > 0 && e.start <= entities[i - 1].end) throw new Error(`builder: ${where} touches the entity before it`);
            if (e.start > 0 && WORD_CHAR.test(text[e.start - 1])) throw new Error(`builder: ${where} is glued to a letter before it`);
            if (e.end < text.length && WORD_CHAR.test(text[e.end])) throw new Error(`builder: ${where} is glued to a letter after it`);
            if (/^\s|\s$/u.test(surface)) throw new Error(`builder: ${where} has whitespace at an edge`);
            if (!HAS_WORD_CHAR.test(surface)) throw new Error(`builder: ${where} has no letter or digit`);
            if (e.type !== 'ADDRESS' && surface.includes('\n')) throw new Error(`builder: ${where} spans a line break`);
        }
        if (entities.length > 0 && entities[entities.length - 1].end >= text.length) throw new Error(`builder: ${id} ends inside an entity`);
        return { id, split, kind, text, entities: [...entities], phenomena: [...this.#phenomena].sort() };
    }
}
