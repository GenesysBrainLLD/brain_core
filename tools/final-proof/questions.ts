// The final proof's questions, as their file freezes them before any answer is read: each a person's question of one project's
// documents, the names and amounts it holds as the documents write them, the name a marked ask marks -- a person's of the documents, or
// a public name a model may know --, and the values of the documents that answer it, each with the other writings a right answer may use.
// The file is read whole and refused at its first fault, so that a run never counts against a question its file does not hold as written;
// its SHA-256 names it in every record.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** A value an answer should show: as a document writes it, its kind, the other writings a right answer may use, and where it stands. */
export type Expected = {
    readonly value: string;
    readonly kind: 'person' | 'organization' | 'place' | 'amount' | 'date' | 'other';
    readonly forms: readonly string[];
    readonly document: string;
    readonly line: number;
};

export type ProofQuestion = {
    readonly id: string;
    readonly project: string;
    readonly text: string;
    readonly asks: readonly string[];
    readonly names: ReadonlyArray<{ readonly name: string; readonly kind: 'person' | 'public'; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;
    readonly amounts: readonly string[];
    readonly mark: { readonly name: string; readonly kind: 'person' | 'public' };
    readonly expect: readonly Expected[];
    readonly documents: readonly string[];
};

const KINDS: ReadonlySet<string> = new Set(['person', 'organization', 'place', 'amount', 'date', 'other']);

/** The questions of `file` and the SHA-256 of its bytes; a question that does not hold what it says, refused by its id and why. */
export function readQuestions(file: string): { readonly questions: readonly ProofQuestion[]; readonly sha256: string } {
    const bytes = readFileSync(file);
    const { questions } = JSON.parse(bytes.toString('utf8')) as { readonly questions: readonly ProofQuestion[] };
    const ids = new Set<string>();
    for (const q of questions) {
        const refuse = (why: string): never => { throw new Error(`question ${q.id}: ${why}`); };
        if (typeof q.id !== 'string' || ids.has(q.id)) refuse('an id twice, or none');
        ids.add(q.id);
        if (typeof q.text !== 'string' || q.text.trim() === '') refuse('no text');
        for (const { name } of q.names) if (!q.text.includes(name)) refuse(`the name ${JSON.stringify(name)} is not in its text`);
        for (const amount of q.amounts) if (!q.text.includes(amount)) refuse(`the amount ${JSON.stringify(amount)} is not in its text`);
        if (!q.names.some(({ name }) => name === q.mark.name)) refuse('its mark is none of its names');
        if (q.expect.length === 0) refuse('no value it should show');
        for (const e of q.expect) {
            if (!KINDS.has(e.kind) || typeof e.value !== 'string' || e.value === '' || !Array.isArray(e.forms)) refuse(`a value of no kind or no text: ${JSON.stringify(e)}`);
            if (q.text.includes(e.value)) refuse(`a value it should show, ${JSON.stringify(e.value)}, is in its own text`);
        }
    }
    return { questions, sha256: createHash('sha256').update(bytes).digest('hex') };
}
