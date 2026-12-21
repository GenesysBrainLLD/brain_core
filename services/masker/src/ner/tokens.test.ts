// The model's tokens (ner/tokens.ts): the count one text's bound and the windows read, held to the real tokenizer -- the model's own
// count for every text whose words are ASCII once lowercased, never fewer for any other -- on the shapes that broke the words' bound and on
// 2,642 texts, each recorded once in the runtime's pinned environment (testing/tokens.recorded.json, ner-runtime/tokens_record.py); the
// library's words, as its splitter reads them at every code point and in every recorded text; the pieces read whole from the pinned
// tokenizer; the count linear in its text; and every document of the corpus within the bound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MAX_CONTENT_UNITS } from '../../../../packages/masker-wire/src/index.ts';
import { generateCorpus } from '../testing/corpus/generate.ts';
import { assertLinear } from '../testing/cost.ts';
import { NER_MODEL } from './model.ts';
import { TOKEN_SHAPES, tokenTexts } from './testing/tokenTexts.ts';
import { contentTokens, isRead, libraryWords, MAX_MODEL_TOKENS, modelTokens, PIECES, wordTokens } from './tokens.ts';

const RECORDED = JSON.parse(readFileSync(new URL('./testing/tokens.recorded.json', import.meta.url), 'utf8')) as {
    readonly recorded: string; readonly tokenizer: string; readonly texts: number; readonly textsSha256: string;
    readonly tokens: readonly number[]; readonly words: readonly string[];
};
const TEXTS = tokenTexts();
const ASCII = /^[\x00-\x7f]*$/;
/** The text the library splits: a text ended with its period where it ends with none, nor with "!" or "?". */
const asRead = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const wordsOf = (text: string) => libraryWords(asRead(text)).map(([s, e]) => asRead(text).slice(s, e));
const digest = (parts: readonly string[]) => createHash('sha256').update(parts.join('\u0000'), 'utf8').digest('hex');

test('the pieces are the pinned tokenizer\'s: the file as written from the tokenizer.json the manifest pins, every piece read', () => {
    const file = readFileSync(new URL('./pieces.txt', import.meta.url));
    assert.equal(createHash('sha256').update(file).digest('hex'), '02f4e3464278d8e037f9c1d0286430f46fdcd344ac8e1f7bb316dfc3c02cb94d');
    const tokenizer = NER_MODEL.files.find((f) => f.path === 'tokenizer.json')!.sha256;
    assert.ok(file.toString('utf8').split('\n', 2)[1]!.includes(tokenizer), 'its header names the pinned tokenizer.json');
    assert.deepEqual(PIECES, { pieces: 86_953, unknownScore: -30.28014755249023 });
    assert.equal(RECORDED.tokenizer, tokenizer, 'the counts were recorded with the pinned tokenizer');
});

test('@lesson the count is the real tokenizer\'s for every text whose words are ASCII, and never fewer for any other: the shapes that broke the words\' bound, a NUL inside a URL\'s word, and 2,642 recorded texts', () => {
    // The texts the recording read are these: a generator changed without a new recording is red here, never a count held to other texts.
    assert.equal(RECORDED.texts, TEXTS.length);
    assert.equal(digest(TEXTS), RECORDED.textsSha256);
    let ascii = 0;
    TEXTS.forEach((text, i) => {
        const here = modelTokens(text);
        const real = RECORDED.tokens[i]!;
        const name = i < TOKEN_SHAPES.length ? TOKEN_SHAPES[i]![0] : `generated text ${i - TOKEN_SHAPES.length}`;
        assert.ok(here >= real, `${name}: ${here} counted, ${real} in the model, never fewer`);
        if (wordsOf(text).every((w) => ASCII.test(w.toLowerCase()))) {
            ascii++;
            assert.equal(here, real, `${name}: the model's own count, its words ASCII`);
        }
    });
    assert.ok(ascii >= 600, `${ascii} texts of ASCII words held to the exact count`);
    // The shapes that broke the words' bound, each its real tokens: a word of one mark is two (the word start and the mark), U+2ADC three, a
    // run of U+FB2D three a unit and U+FB48 two (NFC decomposes them; the word start joins the run's first letter), an emoji two.
    const real = (name: string) => RECORDED.tokens[TOKEN_SHAPES.findIndex(([n]) => n === name)]!;
    assert.deepEqual([real('marks'), real('U+2ADC, a word of three tokens'), real('a run of U+FB2D'), real('a run of U+FB48'), real('emoji')], [1_800, 902, 1_202, 803, 802]);
});

test('the library\'s words: each recorded text split as the library split it, and every code point a word character, a space or neither as it reads it', () => {
    TEXTS.forEach((text, i) => assert.equal(digest(wordsOf(text)).slice(0, 16), RECORDED.words[i], `text ${i}`));
    // A character twice: no word if a space, one if a word character, two if neither -- the library's census (gliner2 2.1.0's splitter on
    // Python 3.11, Unicode 14.0, read in the runtime's environment). Another Unicode on either side moves a count.
    const census = [0, 0, 0];
    for (let c = 0; c <= 0x10ffff; c++) {
        if (c >= 0xd800 && c <= 0xdfff) continue;
        const ch = String.fromCodePoint(c);
        census[libraryWords(ch + ch).length]! += 1;
    }
    assert.deepEqual(census, [29, 135_958, 976_077]);
});

test('a text of spaces alone is not read, so no token; the library\'s period is counted where it adds one; a lone surrogate is counted, never thrown at', () => {
    assert.deepEqual([modelTokens(''), modelTokens(' \n\t'), isRead(' '), isRead(String.fromCodePoint(0x85))], [0, 0, false, false]);
    // "The" is one token, lowercased ("\u2581the"), and the period two: the word start and the mark.
    assert.deepEqual([modelTokens('The'), modelTokens('The.'), modelTokens('The!'), modelTokens('The ')], [3, 3, 3, 3]);
    assert.equal(wordTokens('The'), 1);
    const lone = `a${String.fromCharCode(0xd800)}b`;
    assert.ok(modelTokens(lone) >= 3);
});

test('the count reads a text in time linear in its length: the e-mail pattern\'s run read once, the shapes of the bound among the texts', () => {
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    const shapes = {
        'e-mail characters, no @': fill('a.b-c_d%e+f'), 'local parts before an @ each, no domain': fill('a.b@'), marks: fill('!'), ideographs: fill('\u738B\u5EFA\u56FD\u3002'),
        prose: fill('Alice Walker met Bob in Paris. '), 'one run': fill('a'), 'one URL': (n: number) => `https://x.org/${fill('a/')(n - 14)}`,
    };
    for (const [name, make] of Object.entries(shapes)) assertLinear(name, modelTokens, make, MAX_CONTENT_UNITS, 40);
});

test('every document of the corpus is within the content\'s bounds, in UTF-16 units and in the model\'s tokens', () => {
    const docs = generateCorpus('h1-corpus-v1');
    const longest = Math.max(...docs.map((d) => d.text.length));
    const densest = Math.max(...docs.map((d) => contentTokens(d.text)));
    assert.deepEqual([docs.length, longest, densest], [878, 18_978, 7_081], 'the corpus as measured');
    assert.ok(longest <= MAX_CONTENT_UNITS && densest <= MAX_MODEL_TOKENS);
});
