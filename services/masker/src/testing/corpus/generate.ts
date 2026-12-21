// The English corpus: generateCorpus(seed) gives the same documents, byte for byte, for the same seed, with the gold written as
// each text was (builder.ts). The yardstick the masker's pipeline and its NER are measured on, so it is built from the kinds and
// conventions written here, and never from what a detector finds. THE SPLIT: each kind in pairs drawn with the same variant
// (kinds.ts), the first to dev and the second to test, 50/50 by document, stratified by kind and variant. WHAT IT REFUSES TO EMIT:
// a text gate 8 would flag -- the corpus is data no gate reads, generated at run time, so the generator holds itself to the gate's
// own scanner, imported --, and a corpus its own strict reader would refuse (corpus.ts), so that what the scorer takes is what was
// emitted. As a script: ./tools/node services/masker/src/testing/corpus/generate.ts <seed> <out.jsonl>, which writes the corpus as
// JSONL and prints its sha256 and its size.

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { scanText } from '../../../../../tools/english/check.ts';
import { invokedAsScript } from '../../../../../tools/script.ts';
import { DocumentBuilder } from './builder.ts';
import { SPLITS, checkCorpus, corpusJsonl, type CorpusDocument } from './corpus.ts';
import { KINDS, writeProof } from './kinds.ts';
import { Prng } from './prng.ts';
import { Scene } from './scene.ts';

/** The lengths that make a document long and very long: a window of the NER is cut inside one of them. */
export const LONG = 4_000;
export const VERY_LONG = 12_000;

/** The kinds written to be long or very long, and the length each must reach. */
const LENGTH_FLOORS: Readonly<Record<string, number>> = {
    'email-thread': LONG, report: LONG, 'multi-page-statement': VERY_LONG, 'long-thread': VERY_LONG, 'long-report': VERY_LONG,
};

/** A title right before a name, outside its span: the template wrote it as text, and the gold would leave it out. Never glued to a digit (a postcode's 7DR). */
const TITLE_BEFORE = /(?:^|[^\p{L}\p{N}])(?:mr|mrs|ms|miss|mx|dr|prof|sir|dame)\.?[ \t]*$/iu;
/** A generational suffix right after a name, outside its span; not the `Sr.` of a job title. */
const SUFFIX_AFTER = /^,?[ \t](?:jr|sr|ii|iii|iv)(?:\.|(?![\p{L}\p{N}.]))(?![ \t,]*(?:vp|director|manager|analyst|associate|developer)(?![\p{L}]))/iu;
/** A legal form right after a company, outside its span. */
const LEGAL_AFTER = /^,?[ \t](?:inc|llc|l\.l\.c|ltd|limited|plc|llp|co|corp|corporation|company)(?![\p{L}\p{N}])/iu;

/**
 * The gold of a document read back against its text, for what a template can get wrong and the builder cannot see: an
 * affix the convention puts inside a name's span written outside it, and one name written as two spans side by side.
 */
export function goldMistakes(doc: CorpusDocument): string[] {
    const out: string[] = [];
    const t = doc.text;
    doc.entities.forEach((e, i) => {
        const surface = JSON.stringify(t.slice(e.start, e.end));
        if (e.type === 'PERSON' && TITLE_BEFORE.test(t.slice(Math.max(0, e.start - 8), e.start))) out.push(`a title before ${surface}, outside it`);
        if (e.type === 'PERSON' && SUFFIX_AFTER.test(t.slice(e.end, e.end + 40))) out.push(`a suffix after ${surface}, outside it`);
        if (e.type === 'ORGANIZATION' && LEGAL_AFTER.test(t.slice(e.end, e.end + 16))) out.push(`a legal form after ${surface}, outside it`);
        const next = doc.entities[i + 1];
        if (next !== undefined && next.type === e.type && (e.type === 'PERSON' || e.type === 'ORGANIZATION') && /^[ \t]+$/.test(t.slice(e.end, next.start))) {
            out.push(`${surface} and the ${e.type} after it are one name split in two`);
        }
    });
    return out;
}

/** Whether a text passes gate 8 as its own scanner reads it. */
export function cleanText(text: string): boolean {
    return scanText('corpus', text).length === 0;
}

export function generateCorpus(seed: string): CorpusDocument[] {
    const docs: CorpusDocument[] = [];
    for (const spec of KINDS) {
        for (let pair = 0; pair < spec.pairs; pair++) {
            for (const split of SPLITS) {
                const index = pair * 2 + (split === 'dev' ? 0 : 1);
                const id = `${spec.kind}-${String(index + 1).padStart(3, '0')}`;
                const b = new DocumentBuilder(spec.mode(pair));
                const s = new Scene(new Prng(`${seed}/${spec.kind}/${index}`), b, cleanText);
                if (spec.kind === 'proof1') writeProof(s, pair, split);
                else spec.write(s, pair);
                if (b.length >= LONG) b.phenomenon('long');
                if (b.length >= VERY_LONG) b.phenomenon('very-long');
                const doc = b.build(id, split, spec.kind);
                const floor = LENGTH_FLOORS[spec.kind];
                if (floor !== undefined && doc.text.length < floor) throw new Error(`generate: ${id} is ${doc.text.length} long, under ${floor}`);
                const mistakes = goldMistakes(doc);
                if (mistakes.length > 0) throw new Error(`generate: ${id}: ${mistakes[0]}`);
                const findings = scanText(id, doc.text);
                if (findings.length > 0) throw new Error(`generate: ${id} carries what gate 8 refuses: ${JSON.stringify(findings[0])}`);
                docs.push(doc);
            }
        }
    }
    return checkCorpus(docs);
}

if (invokedAsScript(import.meta.filename)) {
    const [seed, out] = process.argv.slice(2);
    if (seed === undefined || out === undefined) {
        process.stderr.write('usage: generate.ts <seed> <out.jsonl>\n');
        process.exit(2);
    }
    const jsonl = corpusJsonl(generateCorpus(seed));
    writeFileSync(out, jsonl);
    process.stdout.write(`${JSON.stringify({ seed, documents: jsonl.split('\n').length - 1, bytes: Buffer.byteLength(jsonl), sha256: createHash('sha256').update(jsonl).digest('hex') })}\n`);
}
