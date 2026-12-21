// The texts the model's token count is held to (ner/tokens.test.ts), each with its real count and the library's words recorded once in
// the runtime's pinned environment (testing/tokens.recorded.json, by ner-runtime/tokens_record.py): the shapes that broke the words'
// bound -- marks, emoji, ideographs, U+2ADC, runs of U+FB2D and U+FB48 --, and texts generated from pieces of every kind the library
// splits or the tokenizer reads otherwise: prose, marks, URLs, e-mail addresses, handles, words joined by hyphens and underscores, digits,
// Latin with its accents, Greek, Cyrillic, ideographs, kana, Hangul, Arabic, Hebrew's presentation forms, Devanagari with its joiners,
// combining marks, emoji, letters NFC decomposes, letters NFKC decomposes and NFC keeps, control characters -- a NUL among them, inside a
// URL's word, where the library keeps it in the word --, Python's spaces that
// JavaScript reads as none and the reverse, the four letters Python's case folding takes for ASCII's, a final sigma, letters Unicode
// assigned after 14.0, unassigned and private code points. Every character past ASCII is written by its code point.
import { Prng } from '../../testing/corpus/prng.ts';

const cp = (...points: number[]) => String.fromCodePoint(...points);
const run = (unit: string, times: number) => unit.repeat(times);

/** The named shapes: each the shape at a few hundred tokens, so the recording reads it quickly. */
export const TOKEN_SHAPES: ReadonlyArray<readonly [string, string]> = [
    ['marks', run('!', 900)],
    ['marks spaced', run('! ', 500)],
    ['digits, one token a word', run('1 ', 600)],
    ['emoji', run(cp(0x1f600), 400)],
    ['emoji spaced', run(`${cp(0x1f44d)} `, 300)],
    ['ideographs', run(cp(0x738b, 0x5efa, 0x56fd, 0x7b7e, 0x7f72, 0x4e86, 0x5408, 0x540c, 0x3002), 60)],
    ['kana and Hangul', run(cp(0x3053, 0x3093, 0x306b, 0x3061, 0x306f, 0x20, 0xc548, 0xb155, 0xd558, 0xc138, 0xc694, 0x20), 40)],
    ['U+2ADC, a word of three tokens', run(cp(0x2adc), 300)],
    ['U+2ADC spaced', run(`${cp(0x2adc)} `, 200)],
    ['a run of U+FB2D', run(cp(0xfb2d), 400)],
    ['a run of U+FB48', run(cp(0xfb48), 400)],
    ['Hebrew presentation forms', run(cp(0xfb1d, 0xfb2a, 0xfb2c, 0xfb4b, 0xfb4e, 0x20), 80)],
    ['letters NFC decomposes', run(cp(0x0344, 0x1d160, 0x1d164, 0x2adc, 0x0958, 0x20), 60)],
    ['letters NFKC decomposes and NFC keeps', run(cp(0xfb01, 0x2460, 0x00bd, 0xff21, 0xff22, 0x2075, 0x3392, 0x20), 60)],
    ['combining marks', run(`a${cp(0x0300, 0x0301, 0x0302, 0x0323, 0x0331)}e${cp(0x0308)} `, 120)],
    ['a long run of combining marks', `x${run(cp(0x0301), 300)}`],
    ['mixed scripts', run(`Alice ${cp(0x0391, 0x03bb, 0x03af, 0x03ba, 0x03b7)} ${cp(0x0410, 0x043b, 0x0438, 0x0441, 0x0430)} ${cp(0x0623, 0x0644, 0x064a, 0x0633)} ${cp(0x0905, 0x0932, 0x093f, 0x0938)} `, 50)],
    ['Devanagari with joiners', run(cp(0x092e, 0x0947, 0x0930, 0x093e, 0x200c, 0x0928, 0x093e, 0x092e, 0x200d, 0x20), 60)],
    ['control characters', run(`a${cp(0x01)}${cp(0x02, 0x03)}b ${cp(0x7f)}c ${cp(0x0e, 0x1b)} `, 80)],
    // A NUL is ASCII, a character of no piece: the real tokenizer reads it as an unknown character and the letters after it without a word
    // start. Inside a URL's word the library keeps it in the word, and the count takes it for no word start there.
    ['a NUL inside a URL word', `http://x${run(`${cp(0x00)}sa`, 300)}`],
    ['NULs inside URL words, spaced', run(`https://x.org/${cp(0x00)}so `, 100)],
    ['a NUL inside a URL after prose', `${run('Alice Walker met Bob in Paris. ', 10)}www.example.com/${run(`${cp(0x00)}the`, 150)}`],
    ['Python spaces JavaScript reads as none', run(`a${cp(0x1c)}b${cp(0x1d)}c${cp(0x1e)}d${cp(0x1f)}e${cp(0x85)}f `, 80)],
    ['a byte-order mark, a word to the library', run(`Alice${cp(0xfeff)}Walker ${cp(0xfeff)} `, 80)],
    ['the case folding of the e-mail and URL patterns', run(`${cp(0x017f)}tate@example.com HTTP${cp(0x017f)}://x.org ${cp(0x212a)}im@ex.org ${cp(0x0130)}d@x.io ${cp(0x0131)}a@y.co `, 30)],
    ['a final sigma', run(`${cp(0x039f, 0x0394, 0x039f, 0x03a3)} ${cp(0x03c3, 0x03c3, 0x03a3, 0x03a3)} `, 80)],
    ['letters assigned after Unicode 14.0', run(`${cp(0x1c89, 0x1c8a)} x${cp(0x1c89)}y ${cp(0xa7cb, 0xa7cc)} ${cp(0x10d50, 0x10d51)} ${cp(0x13460, 0x13461)} a${cp(0x31350)}a `, 40)],
    ['unassigned, private and noncharacter code points', run(`${cp(0x0378)}${cp(0x0378)} x${cp(0x0378, 0x0378)}y ${cp(0xe000)} ${cp(0xfdd0)} ${cp(0x10ffff)} `, 60)],
    ['URLs', run('Visit https://example.org/a?b=c www.Example.com/path HTTP://X.ORG/ http:// www. https://a.b/c-d_e~f ', 30)],
    ['e-mail addresses and handles', run('clara.dubois@example.org a.b@c x@y.co.uk a..b@c.de @handle @@x a@b.c1 john_doe@x.com o-k@x-y.org. ', 30)],
    ['hyphens and underscores', run('state-of-the-art -a- a--b snake_case __init__ e-mail x_-y ', 60)],
    ['a long ASCII word', run('qzxv', 400)],
    ['a long URL', `https://x.org/${run('a/', 400)}`],
    ['prose', run('Alice Walker met Bob in Paris on 12 May 2024, and paid $1,234.56 to Acme Ltd. ', 40)],
    ['a table of numbers', run('1,240.50\t-37.10\t0.00\t$12\n', 120)],
    ['ends with a mark', 'Alice met Bob!'],
    ['ends with a question', 'Did Alice meet Bob?'],
    ['ends with a space', 'Alice met Bob '],
    ['ends with a URL', 'See http://x.org'],
    ['ends with an address', 'Write to a@b.co'],
    ['spaces alone', ' \n\t '],
    ['one word', 'Alice'],
];

/** The pieces a generated text is made of, each a function of the generator: one kind each. */
const PIECES: ReadonlyArray<(g: Prng) => string> = [
    (g) => ['the', 'Alice', 'Walker', 'report', 'paid', 'London', 'and', 'of', 'Ltd', 'Inc.', 'Dr.', "O'Brien", 'naive'][g.int(13)]!,
    (g) => ['!', '?', '.', ',', ';', ':', '(', ')', '"', "'", '#', '$', '%', '&', '*', '+', '/', '<', '>', '=', '@', '[', ']', '^', '`', '{', '|', '}', '~', '-', '_'][g.int(31)]!,
    (g) => String(g.int(100000)),
    (g) => `${g.int(10)},${String(g.int(1000)).padStart(3, '0')}.${String(g.int(100)).padStart(2, '0')}`,
    (g) => ['https://example.org/a?b=c', 'www.example.com', 'HTTP://X.ORG/p', `https://h${g.int(99)}.io/x-y_z`, 'http://', 'www.'][g.int(6)]!,
    (g) => [`a${g.int(99)}.b@example.org`, 'x@y.co.uk', 'a@b', 'a@b.c1', `@user${g.int(9)}`, '@@x', 'o-k@x-y.org'][g.int(7)]!,
    (g) => ['state-of-the-art', 'snake_case', '-a-', 'a--b', '__init__', 'e-mail', 'x_-y'][g.int(7)]!,
    (g) => cp(...Array.from({ length: g.between(1, 8) }, () => [0xe9, 0xe8, 0xfc, 0xf1, 0xe7, 0xf8, 0xe5, 0x0101, 0x0142, 0x00df][g.int(10)]!)),
    (g) => cp(...Array.from({ length: g.between(1, 8) }, () => 0x03b1 + g.int(25))),
    (g) => cp(...Array.from({ length: g.between(1, 8) }, () => 0x0430 + g.int(32))),
    (g) => cp(...Array.from({ length: g.between(1, 6) }, () => 0x4e00 + g.int(0x5000))),
    (g) => cp(...Array.from({ length: g.between(1, 6) }, () => 0x3041 + g.int(80))),
    (g) => cp(...Array.from({ length: g.between(1, 6) }, () => 0xac00 + g.int(11000))),
    (g) => cp(...Array.from({ length: g.between(1, 6) }, () => 0x0621 + g.int(26))),
    (g) => cp(...Array.from({ length: g.between(1, 6) }, () => [0xfb1d, 0xfb2a, 0xfb2b, 0xfb2c, 0xfb2d, 0xfb48, 0xfb4b, 0xfb4e][g.int(8)]!)),
    (g) => cp(...Array.from({ length: g.between(1, 6) }, () => [0x0915, 0x093e, 0x0930, 0x200c, 0x200d, 0x094d][g.int(6)]!)),
    (g) => `${['a', 'e', 'o', 'n'][g.int(4)]!}${cp(...Array.from({ length: g.between(1, 4) }, () => 0x0300 + g.int(0x70)))}`,
    (g) => cp(0x1f300 + g.int(0x300)),
    (g) => cp([0x2adc, 0x0344, 0x1d160, 0x1d164, 0x0958, 0x2126][g.int(6)]!),
    (g) => cp([0xfb01, 0x2460, 0x00bd, 0xff21, 0x2075, 0x3392, 0xfe33][g.int(7)]!),
    (g) => cp([0x00, 0x01, 0x02, 0x07, 0x0e, 0x1b, 0x7f][g.int(7)]!),
    (g) => `x${cp([0x1c, 0x1d, 0x1e, 0x1f, 0x85, 0xfeff, 0x00a0, 0x2028, 0x3000][g.int(9)]!)}y`,
    (g) => [`${cp(0x017f)}tate@ex.com`, `${cp(0x212a)}@x.org`, `${cp(0x0130)}stanbul`, `${cp(0x0131)}x`, `${cp(0x039f, 0x0394, 0x039f, 0x03a3)}`][g.int(5)]!,
    (g) => cp([0x1c89, 0xa7cb, 0x10d50, 0x13460, 0x31350, 0x0378, 0xe000, 0xfdd0][g.int(8)]!),
];
const SEPARATORS = [' ', ' ', ' ', '  ', '\n', '\t', '', ' \n '];
const ENDINGS = ['', '.', '!', '?', ' ', '\n'];

/** How many texts the generator makes, and its seed: tokens.recorded.json holds a count for each. */
export const GENERATED = { count: 2_000, seed: 'u2-model-tokens/1' } as const;

/** The generated texts, the same on every machine: a text of 1 to 120 pieces, each of a kind drawn at random, with a separator between. */
export function generatedTokenTexts(): string[] {
    const g = new Prng(GENERATED.seed);
    const texts: string[] = [];
    for (let i = 0; i < GENERATED.count; i++) {
        const pieces = g.between(1, 120);
        let text = '';
        for (let k = 0; k < pieces; k++) {
            if (k > 0) text += SEPARATORS[g.int(SEPARATORS.length)]!;
            text += PIECES[g.int(PIECES.length)]!(g);
        }
        texts.push(text + ENDINGS[g.int(ENDINGS.length)]!);
    }
    return texts;
}

/** The ASCII pieces: where the count must be the model's own, word for word. Random runs of printable ASCII among them. */
const ASCII_PIECES: ReadonlyArray<(g: Prng) => string> = [
    PIECES[0]!, PIECES[1]!, PIECES[2]!, PIECES[3]!, PIECES[4]!, PIECES[5]!, PIECES[6]!,
    (g) => Array.from({ length: g.between(1, 20) }, () => String.fromCharCode(0x21 + g.int(94))).join(''),
    (g) => Array.from({ length: g.between(1, 12) }, () => String.fromCharCode(0x61 + g.int(26))).join(''),
    (g) => `x${String.fromCharCode([0x00, 0x01, 0x02, 0x07, 0x0e, 0x1b, 0x7f][g.int(7)]!)}y`,
    (g) => `${['http://x', 'www.example.com/', 'https://h.io/p'][g.int(3)]!}${String.fromCharCode(0)}${['sa', 'so', 'the', '--'][g.int(4)]!}`,
];

/** How many ASCII texts the generator makes, and their seed. */
export const GENERATED_ASCII = { count: 600, seed: 'u2-model-tokens-ascii/1' } as const;

/** Texts of ASCII pieces alone, the same on every machine: where the count is the real tokenizer's, exactly. */
export function generatedAsciiTokenTexts(): string[] {
    const g = new Prng(GENERATED_ASCII.seed);
    const texts: string[] = [];
    for (let i = 0; i < GENERATED_ASCII.count; i++) {
        const pieces = g.between(1, 120);
        let text = '';
        for (let k = 0; k < pieces; k++) {
            if (k > 0) text += SEPARATORS[g.int(SEPARATORS.length)]!;
            text += ASCII_PIECES[g.int(ASCII_PIECES.length)]!(g);
        }
        texts.push(text + ENDINGS[g.int(ENDINGS.length)]!);
    }
    return texts;
}

/** Every text the count is held to, in the order tokens.recorded.json records them: the named shapes, the generated texts, the ASCII ones. */
export function tokenTexts(): string[] {
    return [...TOKEN_SHAPES.map(([, text]) => text), ...generatedTokenTexts(), ...generatedAsciiTokenTexts()];
}
