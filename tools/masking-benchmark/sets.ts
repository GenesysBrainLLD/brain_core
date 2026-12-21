// The sets the benchmark measures, each from where its ground truth is written:
//   - corpus: the English corpus, generateCorpus with the seed its suites read (services/masker/src/pipeline/mask.corpus.test.ts,
//     services/masker/src/testing/corpus/generate.test.ts): 878 documents, their gold written by the generator as each text was;
//   - gold, detection-dev, detection-held-out: the sets the real model's job reads (tools/gold/sets.ts), each case's entities and
//     controls written by hand, read and checked by the gold set's own reader; the held-out part is reported apart;
//   - classes: the class cases (cases.ts), a page a text;
//   - literals: texts holding what the escape rewrites -- a user's tag form, the escape's own character, the brackets a model copies as
//     one --, beside entities, so that the round trip's first step is read on the real model (literals.json, parts as the class files
//     write them; its suite holds every text to a change by the escape).
// The documents of many pages go through the sealed route instead (documents.ts).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkCases, readSet, type GoldCase } from '../../services/masker/src/testing/gold/gold.ts';
import type { CorpusDocument } from '../../services/masker/src/testing/corpus/corpus.ts';
import { generateCorpus } from '../../services/masker/src/testing/corpus/generate.ts';
import { goldSet } from '../gold/sets.ts';
import { pagesOf, readClassFiles, type ClassCase, type ClassName } from './cases.ts';

/** The seed of the English corpus, as its suites generate it. */
export const CORPUS_SEED = 'h1-corpus-v1';

export const SET_NAMES = ['corpus', 'gold', 'detection-dev', 'detection-held-out', 'classes', 'literals'] as const;
export type SetName = (typeof SET_NAMES)[number];

/** One text a set measures, with the ground truth its scorer reads. */
export type SetText = { readonly id: string; readonly text: string; readonly gold: GoldCase };

export function corpusDocuments(): CorpusDocument[] {
    return generateCorpus(CORPUS_SEED);
}

/** A set of the real model's job, read with the gold set's reader and refused whole on any problem; its cases and the sha256 of its file. */
export function goldLike(name: 'gold' | 'detection-dev' | 'detection-held-out'): { readonly cases: readonly GoldCase[]; readonly file: string; readonly sha256: string } {
    const set = goldSet(name);
    const { raw, casesBytes } = readSet(set);
    const problems = checkCases(raw, set.forms);
    if (problems.length > 0) throw new Error(`${name}: ${problems.slice(0, 5).join('; ')}`);
    return { cases: raw as GoldCase[], file: set.cases, sha256: createHash('sha256').update(casesBytes).digest('hex') };
}

/** A class case's page, as a text the scorers read: its id is the case's and the page's number. */
export type ClassPage = SetText & { readonly class: ClassName; readonly case: ClassCase; readonly page: number };

export function classPages(): ClassPage[] {
    return readClassFiles().flatMap((file) => file.cases.flatMap((c) => c.pages.map((p, k) => ({
        id: `${c.id}/p${k + 1}`, text: p.text, class: file.class, case: c, page: k,
        gold: { id: `${c.id}/p${k + 1}`, form: '', text: p.text, shapes: [], entities: p.entities.map(({ start, end, type, surface }) => ({ start, end, type, surface })), controls: p.controls },
    }))));
}

/** The literals set's texts, a page each, from literals.json. */
export function literalTexts(): SetText[] {
    const raw = JSON.parse(readFileSync(join(import.meta.dirname, 'literals.json'), 'utf8')) as { cases: Array<{ id: string; parts: unknown }> };
    return raw.cases.map((c) => {
        const pages = pagesOf(c.parts);
        if (typeof pages === 'string' || pages.length !== 1) throw new Error(`literals: ${c.id}: ${typeof pages === 'string' ? pages : 'one page'}`);
        const [page] = pages as [(typeof pages)[number]];
        return { id: c.id, text: page.text, gold: { id: c.id, form: '', text: page.text, shapes: [], entities: page.entities.map(({ start, end, type, surface }) => ({ start, end, type, surface })), controls: page.controls } };
    });
}

/** Every text of a set, with its ground truth. */
export function textsOf(name: SetName): SetText[] {
    if (name === 'corpus') {
        return corpusDocuments().map((d) => ({
            id: d.id, text: d.text,
            gold: { id: d.id, form: '', text: d.text, shapes: [], entities: d.entities.map((e) => ({ start: e.start, end: e.end, type: e.type, surface: d.text.slice(e.start, e.end) })), controls: [] },
        }));
    }
    if (name === 'classes') return classPages();
    if (name === 'literals') return literalTexts();
    return goldLike(name).cases.map((c) => ({ id: c.id, text: c.text, gold: c }));
}
