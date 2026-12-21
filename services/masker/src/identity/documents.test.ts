// What the documents prove of an organization's short form (documents.ts), on invented texts read as the step reads them: a definition,
// "Long Name (LETTERS)", and each of its conditions on its own lesson -- the whole name the text sets before the brackets, from a word's
// start; the letters bracketed after no other word, a bracket that holds no name aside, a partner the name it stands for; the long name
// the document's only one of those initials, written before, of the short form's type, on one line; every form of the short written as
// its letters; every document that writes it proving the same --, and the pairs the definitions make one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { NameType } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { assertLinearAwaited } from '../testing/cost.ts';
import { definedPairs, definitionsOf } from './documents.ts';
import { pairKey } from './keys.ts';
import { shapeOf } from './names.ts';
import { nodeViews } from './nodes.ts';
import type { RebuiltPage } from './pages.ts';
import { PROPOSAL_QUESTION_UNITS } from './proposals.ts';

const [O, L] = ['ORGANIZATION', 'LOCATION'] as const;
const idOf = (form: string, type: NameType = O) => identify(TEST_KEYS, type, canonicalName(form, type)).id;

/** Documents, each its pages' texts and the names written there, as the step reads them: its pages, views, canonicals and lettered nodes. */
async function readingOf(documents: ReadonlyArray<readonly [readonly string[], ReadonlyArray<readonly [string, NameType]>]>) {
    const canonicals = new Map<string, string>();
    const formOf = new Map<string, string>();
    const pages: RebuiltPage[] = documents.flatMap(([texts, names], d) => texts.map((text, p): RebuiltPage => {
        const document = `doc_${String(d).padStart(32, '0')}`;
        const mentions: Array<RebuiltPage['mentions'][number]> = [];
        const surfaces = new Map<string, string[]>();
        for (const [form, type] of names) {
            const id = idOf(form, type);
            canonicals.set(id, canonicalName(form, type));
            formOf.set(id, formOf.get(id) ?? form);
            for (let at = text.indexOf(form); at >= 0; at = text.indexOf(form, at + form.length)) {
                mentions.push({ id, document, page: p + 1, start: at, end: at + form.length, surface: form, detected: type });
                surfaces.set(id, [...new Set([...(surfaces.get(id) ?? []), form])]);
            }
        }
        mentions.sort((x, y) => x.start - y.start);
        return { document, version: 1, page: p + 1, write: String(d % 10).repeat(16), text, passages: [{ ordinal: p + 1, start: 0, end: text.length }], mentions, surfaces, short: new Map(),
            proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
    }));
    const views = await nodeViews(pages);
    const lettered = (node: string) => shapeOf(canonicals.get(node)!, views.get(node)!.type, views.get(node)!.forms) === 1;
    return { pages, views, canonicals, lettered, formOf };
}
type Read = Awaited<ReturnType<typeof readingOf>>;
const definitionsRead = (r: Read) => definitionsOf(r.pages, r.views, r.canonicals, r.lettered);

/** Documents, each its pages' texts and the names written there, read as the step reads them: the definitions they prove, as forms. */
async function defined(documents: ReadonlyArray<readonly [readonly string[], ReadonlyArray<readonly [string, NameType]>]>): Promise<string[]> {
    const r = await readingOf(documents);
    return (await definitionsRead(r)).map(([short, long]) => `${r.formOf.get(short)} = ${r.formOf.get(long)}`);
}
const one = (text: string, ...names: ReadonlyArray<readonly [string, NameType]>) => defined([[[text], names]]);
const CFAP = 'Coastal Fisheries Advisory Panel';

// @lesson -- red with a mention counted by its surface's length alone (documents.ts, writtenTogether): the tails of a name of 400 words,
// their text growing as the square of its words, are written in one stretch.
test('@lesson the writings a name of the project writes together are counted by the text they write: a name of 400 words yields as its tails ask', async () => {
    const long = Array.from({ length: 400 }, (_, i) => `W${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]}`).join(' ');
    const r = await readingOf([[[`We met ${long}.`], [[long, O]]]]);
    let paces = 0;
    await definitionsOf(r.pages, r.views, r.canonicals, r.lettered, async () => { paces += 1; });
    // A tail at the most between two checkpoints, each tail its text: 397 tails of some 300,000 code units in all.
    assert.equal(paces, 239);
});

test('@lesson a long name, then its letters between brackets, defines them: the two are one entity\'s', async () => {
    // @lesson -- red with no definition read: the step asks the judge of every such pair, and a question on the letters reaches one side.
    assert.deepEqual(await one(`The ${CFAP} (CFAP) met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [`CFAP = ${CFAP}`]);
    assert.deepEqual(await one(`The ${CFAP} met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [], 'the control: written apart, nothing');
});

test('@lesson the white space between a long name and its brackets is any: several spaces define the letters as one does', async () => {
    // @lesson -- red with one space read before the brackets: a text that sets the letters a few spaces after their name loses the definition.
    for (const gap of [' ', '   ', ' \t ']) assert.deepEqual(await one(`The ${CFAP}${gap}(CFAP) met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [`CFAP = ${CFAP}`], JSON.stringify(gap));
});

test('@lesson a bracket\'s group holds what it holds but the white space, one quote and the white space next to either bracket', async () => {
    // @lesson -- red with any of the group's readings taken out: a bracket kind, the run that closes at the next bracket, the white space
    // or the one quote at either end, an opening quote read at the end or a closing one at the start: the letters lose their definition.
    const defined = [`CFAP = ${CFAP}`];
    for (const group of ['(CFAP)', '[CFAP]', '(CFAP]', '( CFAP )', '(“CFAP”)', '( « CFAP » )', '(\nCFAP\n)', '( "CFAP )', '(CFAP" )']) {
        assert.deepEqual(await one(`The ${CFAP} ${group} met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), defined, group);
    }
    assert.deepEqual(await one(`The (note on the ${CFAP} [CFAP] met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), defined, 'a bracket a later one leaves open');
    for (const group of ['(»CFAP«)', '(“ “CFAP” ”)', '(CFAP', 'CFAP)', '([CFAP)']) {
        assert.deepEqual(await one(`The ${CFAP} ${group} met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [], group);
    }
});

test('@lesson a bracket\'s group is read in a time the text\'s length bounds: a run of white space no bracket closes is read once', { timeout: 20_000 }, async () => {
    // @lesson -- red, or never ending, with a group's text read by a pattern that tries each split of a run of white space: a page that
    // opens a bracket before 100,000 spaces and line ends, closed or not, holds the masker for hours.
    const run = Array.from({ length: 100_000 }, (_, i) => (i % 64 === 63 ? '\n' : ' ')).join('');
    for (const open of ['(', '[', '("']) {
        assert.deepEqual(await one(`The ${CFAP} ${open}${run}x. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [], `${open} and no closing bracket`);
        const close = open === '[' ? ']' : open === '(' ? ')' : '")';
        assert.deepEqual(await one(`The ${CFAP} ${open}${run}CFAP${run}${close} met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [`CFAP = ${CFAP}`],
            `${open} closed: the group read as one`);
    }
});

test('@lesson a name a run of glued text writes again and again is read in time linear in the run: the run read once for its places', async () => {
    // @lesson -- red with the token before each place read anew: 20,000 names glued after a lead to ask hold the masker for minutes, and
    // their tokens' copies its memory for gigabytes.
    const names = [[CFAP, O], ['CFAP', O], ['Solaris', O], ['AS', O]] as const;
    const text = (n: number) => `The ${CFAP} (CFAP) met. Ships sail. Nueva Solaris (AS) firma x${'Solaris'.repeat(n)} end. The CFAP said so.`;
    assert.deepEqual(await one(text(1_000), ...names), [`CFAP = ${CFAP}`]);
    const made = new Map(await Promise.all([1_000, 4_000].map(async (n) => [n, await readingOf([[[text(n)], names]])] as const)));
    await assertLinearAwaited('a name glued again and again after a lead', definitionsRead, (n) => made.get(n)!, 4_000, Infinity);
});

test('@lesson brackets glued one after another are read in time linear in the text: the word before each read back to the last one\'s', async () => {
    // @lesson -- red with the word before each bracket read back to the text's last white space: 40,000 glued brackets hold the masker for
    // minutes, and their words, each kept as a partner, its memory for gigabytes.
    const names = [[CFAP, O], ['CFAP', O], ['MRC', O]] as const;
    const text = (n: number) => `The ${CFAP} (CFAP) met. x${'(MRC)x'.repeat(n)} The CFAP said so.`;
    assert.deepEqual(await one(text(1_000), ...names), [`CFAP = ${CFAP}`]);
    const made = new Map(await Promise.all([4_000, 16_000].map(async (n) => [n, await readingOf([[[text(n)], names]])] as const)));
    await assertLinearAwaited('brackets glued one after another', definitionsRead, (n) => made.get(n)!, 16_000, Infinity);
});

test('@lesson an unseen mark outside the first plane is set aside wherever it stands, a stretch the reader scans at once ending inside it', async () => {
    // @lesson -- red with a stretch cut between a pair's two units: a page whose mark there is read as a character of the word before the
    // name loses the name's definition.
    const text = (n: number) => `${'x'.repeat(n)}. The\u{E0001} ${CFAP} (CFAP) met. The CFAP said so.`;
    for (const n of [100, 65_530, 65_531]) assert.deepEqual(await one(text(n), [CFAP, O], ['CFAP', O]), [`CFAP = ${CFAP}`], `${n} characters before`);
});

test('@lesson a lead is the token the text writes before the name, never one that only hashes like it', async () => {
    // @lesson -- red with the places' tokens matched by their hash alone: Rfkbam and Bouzjc hash alike, and Rfkbam, a lead to ask, is read
    // as written before the name where Bouzjc is, so that its definition is lost.
    const text = (other: string) => `Rain fell. Rfkbam Agencia Solar (AS) firma. Ships sail and ${other} Agencia Solar went.`;
    assert.deepEqual(await one(text('Bouzjc'), ['Agencia Solar', O], ['AS', O]), ['AS = Agencia Solar']);
    assert.deepEqual(await one(text('Rfkbam'), ['Agencia Solar', O], ['AS', O]), [], 'the control: the lead itself written before the name elsewhere');
});

test('@lesson letters define the whole name the text sets before their brackets, from a word\'s start: never a tail of it nor a piece of a word', async () => {
    // @lesson -- red with every surface that ends before the brackets credited, or with one that starts inside a word: the Marine Research
    // Council takes the MRC of the National, the BioMarine or the Bio-Marine Research Council, in any language and script.
    const apart = (short: string, long: string, other: string) => `The ${long} works inland. The ${other} (${short}) works offshore. ${short} signed.`;
    const cases = [['MRC', 'Marine Research Council', ['National Marine Research Council', 'BioMarine Research Council', 'Bio-Marine Research Council']],
        ['AS', 'Agencia Solar', ['Nueva Agencia Solar', 'BioAgencia Solar', 'Bio-Agencia Solar']], ['МС', 'Морской Совет', ['Национальный Морской Совет', 'БиоМорской Совет', 'Агро-Морской Совет']]] as const;
    for (const [short, long, others] of cases) {
        for (const other of others) assert.deepEqual(await one(apart(short, long, other), [long, O], [other, O], [short, O]), [], `${other}, read whole`);
        for (const other of others) assert.deepEqual(await one(apart(short, long, other), [long, O], [short, O]), [], `${other}, never read whole`);
        assert.deepEqual(await one(apart(short, long, long), [long, O], [short, O]), [`${short} = ${long}`], `the control: ${long} itself`);
    }
    // The longest name the text sets is the whole one, though a shorter one inside it follows a word in lower case.
    assert.deepEqual(await one(apart('MRC', 'Marine Research Council', 'Atlantic and Marine Research Council'), ['Marine Research Council', O],
        ['Atlantic and Marine Research Council', O], ['MRC', O]), [], 'Atlantic and Marine Research Council');
    // The controls: the whole name after an elided article or a quote starts a word.
    assert.deepEqual(await one('L\'accord de l\'Agence Solaire (AS) tient. AS signe.', ['Agence Solaire', O], ['AS', O]), ['AS = Agence Solaire']);
    assert.deepEqual(await one('They cite «Marine Research Council (MRC)». MRC signed.', ['Marine Research Council', O], ['MRC', O]), ['MRC = Marine Research Council']);
});

test('@lesson a word a quote, a bracket or another mark sets off right before the name is part of it: the shorter name the NER read there defines nothing', async () => {
    // @lesson -- red with a set-off word read as the end of a run, or a bracket closed in it as a list's mark: the Marine Research Council
    // takes the MRC of the "Atlantic" or the (North Atlantic) one, with any marks, in a sentence or first in one, where the NER leaves it out.
    const cases = [['MRC', 'Marine Research Council', ['“Atlantic”', '"Atlantic"', '‘Atlantic’', '\'Atlantic\'', '(Atlantic)', '[Atlantic]', '*Atlantic*',
        '(North Atlantic)', '[North Atlantic]', '(the North Atlantic)', '“North Atlantic”', '( Atlantic )', '“U.S.”', '“members’”']],
        ['AS', 'Agencia Solar', ['«Gran»', '«\u00a0Grande\u00a0»', '_Gran_', '(Gran Canaria)']], ['DW', 'Deutscher Wetterdienst', ['„Neuer“', '(Neuer Bund)', '„Neuer “']],
        ['МС', 'Морской Совет', ['«Северный»', '(Северный флот)']]] as const;
    for (const [short, long, marked] of cases) {
        for (const before of marked.flatMap((word) => [`The ${word}`, word])) {
            const text = `The ${long} works inland. ${before} ${long} (${short}) works offshore. ${short} signed.`;
            assert.deepEqual(await one(text, [long, O], [short, O]), [], before);
        }
    }
});

test('@lesson the name before the brackets is whole only where what stands right before it cannot be of it: else the shorter name the NER read defines nothing', async () => {
    // @lesson -- red with any of the rule's readings taken out: a piece of a word, a capital's word inside a run or an abbreviation's period
    // read as the name's start gives the Marine Research Council the MRC of a longer name; a start, a clause's end in a quote or not, a
    // list's mark, a number, an opening mark, an elided article, an em dash or an unseen mark, read as the name's, loses the definition.
    const MRC = 'Marine Research Council';
    const read = (text: string, long = MRC, short = 'MRC') => one(text, [long, O], [short, O]);
    const apart = (before: string) => `The ${MRC} works inland. ${before}${MRC} (MRC) works offshore. MRC signed.`;
    for (const before of ['Bio', 'Bio-', 'Bio/', 'Bio.', 'Bio+', 'Bio&', 'Bio·', 'Bio−', 'Bio–', 'Bio_', 'Bio\u200d', 'Bio\u00ad', 'Bioe\u0301',
        'The \u{1d505}', 'the \u200d', 'the \u00ad', 'the \u2060', 'The National ', 'The Atlantic ', 'The National\u200f ', 'The U.S. ', 'Its Q3 ', 'The “Atlantic” \u200e ']) {
        assert.deepEqual(await read(apart(before)), [], JSON.stringify(before));
    }
    assert.deepEqual(await read('La Agenzia Spaziale lavora. La Nuova Agenzia Spaziale (AS) firma. AS approva.', 'Agenzia Spaziale', 'AS'), [], 'La Nuova');
    // Read whole: the name after what cannot be of it.
    const defined = [`MRC = ${MRC}`];
    const unseen = ['\u200e', '\u200f', '\u202a', '\u2066', '\ufeff'].flatMap((u) => [`Members: ${u}`, `Members:${u} `, `Members: ${u} `]);
    const dashes = ['—', '―', '⸺', '⸻', '︱', '﹘'].map((d) => `Two councils${d}`);
    for (const before of ['', 'Funds went to the ', 'In 2024 ', 'Funds went to the 2030 ', 'Councils met, ', 'Councils met. ', 'Two met: ', '• ', '- ',
        '1) ', '(a) The ', 'Councils met.\n(b) The ', 'Councils met. The ', 'They cite «', 'They cite "', 'Its arm (', '“', '(“', '«“', 'The Board ( ', 'Members:\u200b',
        '“We will act,” ', 'The members’ ', 'Sie nennen „Neue“, dann 1) ', ...unseen, ...dashes]) assert.deepEqual(await read(`${before}${MRC} (MRC) met. MRC signed.`), defined, JSON.stringify(before));
    assert.deepEqual(await read(`The ${MRC} (MRC) met. Two councils—${MRC} (MRC) and another—agreed. MRC signed.`), defined, 'twice, the same name');
    for (const [text, long, short] of [['L’accord de l’Agence Solaire (AS) tient. AS signe.', 'Agence Solaire', 'AS'],
        ['La entidad —Agencia Solar (AS)— firmó. AS aprobó.', 'Agencia Solar', 'AS'], ['Отчёт для Морской Совет (МС) готов. МС подписал.', 'Морской Совет', 'МС'],
        ['Nel 2024 Agenzia Spaziale Italiana (ASI) firma. ASI approva.', 'Agenzia Spaziale Italiana', 'ASI']] as const) {
        assert.deepEqual(await read(text, long, short), [`${short} = ${long}`], text);
    }
});

test('@lesson a document\'s pages are one text, and a line\'s end is white space: what ends the line before stands right before the name', async () => {
    // @lesson -- red with a line's or a page's start read as nothing before it: a word set off, a word's piece before a hyphen, a capital's
    // word inside a run or one that joins after it, ending the line or the page before, gives the Marine Research Council the MRC of the
    // longer name; a capital's word ending the page before does too, the NER having read the two pages apart.
    const MRC = 'Marine Research Council';
    const names = [[MRC, O], ['MRC', O]] as const;
    const lines = (before: string, end = '\n') => one(`The ${MRC} works inland. ${before}${end}${MRC} (MRC) works offshore. MRC signed.`, ...names);
    for (const before of ['“Atlantic”', '"Atlantic"', '‘Atlantic’', '(Atlantic)', '«Atlantic»', 'Bio-', 'The (North Atlantic)', 'The Atlantic &', 'The Atlantic', 'led by the Atlantic']) {
        for (const end of ['\n', '\r\n', '\v', '\f', '\u2028', '\u2029', '\n  ']) assert.deepEqual(await lines(before, end), [], JSON.stringify(before + end));
    }
    for (const before of ['The Atlantic\n&', 'The Atlantic\n+', 'Partners of the Atlantic\n•', 'Partners of the Atlantic\n\u200e•', 'Surveys are led by the\nAtlantic']) {
        assert.deepEqual(await lines(before, ' '), [], `a joining mark or a lead beginning the line: ${JSON.stringify(before)}`);
    }
    const pages = (first: string) => defined([[[`The ${MRC} works inland. ${first}`, `${MRC} (MRC) works offshore. MRC signed.`], names]]);
    for (const first of ['“Atlantic”', 'Bio-', 'Surveys are led by the Atlantic', 'Atlantic', '«Северный»', 'Atlantic &']) assert.deepEqual(await pages(first), [], `page: ${first}`);
    assert.deepEqual(await defined([[['Councils met.', 'Funds went to the X', `${MRC} (MRC) works offshore. MRC signed.`], names]]), [], 'page: a letter ending the page before');
    // The controls: what ends a run there, a heading alone on its line, and the letters set after a name on the line before, whole or not.
    for (const before of ['Councils met.', 'Funds went to the', 'Members:', 'Partners', 'Partners of the Atlantic\n• Coastal Board\n•', 'Partners of the Atlantic\n\u200e• Coastal Board\n\u200e•',
        'The Coastal Board (CB)', 'Members of the Atlantic Coastal Board (CB)', 'Councils met—\nthe']) {
        assert.deepEqual(await one(`The ${MRC} works inland. The Coastal Board works too.\n${before}\n${MRC} (MRC) works offshore. MRC signed.`, ...names, ['Coastal Board', O],
            ['CB', O]), before === 'The Coastal Board (CB)' ? [`CB = Coastal Board`, `MRC = ${MRC}`] : [`MRC = ${MRC}`], `line: ${before}`);
    }
    for (const first of ['Councils met.', 'Funds went to the']) assert.deepEqual(await pages(first), [`MRC = ${MRC}`], `page: ${first}`);
});

test('@lesson a capital\'s word first in its run or its line is the name\'s where the document writes it right before the same name inside a run', async () => {
    // @lesson -- red with that word read as its sentence's wherever it stands: "la Nueva Agencia Solar" written inside a sentence, the
    // Nueva that starts or ends a line before the same name, which the NER leaves out of it, gives the Agencia Solar its AS.
    const AS = 'Agencia Solar';
    const first = `La ${AS} y la Nueva ${AS} son distintas. La ${AS} trabaja en Madrid.`;
    for (const text of [`${first} La\nNueva ${AS} (AS) firma. AS aprueba.`, `${first} La Nueva\n${AS} (AS) firma. AS aprueba.`, `${first} Nueva ${AS} (AS) firma. AS aprueba.`]) {
        assert.deepEqual(await one(text, [AS, O], ['AS', O]), [], text);
    }
    // The document writes it so, whatever the NER read there: the longer name whole.
    assert.deepEqual(await one(`${first} Nueva  ${AS} (AS) firma. AS aprueba.`, [AS, O], [`Nueva ${AS}`, O], ['AS', O]), [], 'the longer name read whole elsewhere');
    for (const text of [`La ${AS} trabaja en Madrid.\nNueva ${AS} (AS) firma. AS aprueba.`, `Nueva ${AS} trabaja en Madrid.\nNueva ${AS} (AS) firma. AS aprueba.`]) {
        assert.deepEqual(await one(text, [AS, O], ['AS', O]), [`AS = ${AS}`], `the control: ${text}`);
    }
});

test('@lesson a word a hyphen splits at a line\'s end is one word: its second piece before the name may be of a longer name, in any case and script', async () => {
    // @lesson -- red with the piece after the line's end read as a word of its own: "La Nue-/va Agencia Solar (AS)" gives the Agencia
    // Solar the AS of the Nueva Agencia Solar, and a split capital's word first in its run, which the NER never reads whole, does too.
    for (const [text, long, short] of [['The Agencia Solar works inland. La Nue-\nva Agencia Solar (AS) works offshore. AS signed.', 'Agencia Solar', 'AS'],
        ['The Marine Research Council works inland. The Atlan-\ntic Marine Research Council (MRC) works offshore. MRC signed.', 'Marine Research Council', 'MRC'],
        ['Морской Совет работает на суше. Север-\nный Морской Совет (МС) работает в море. МС подписал.', 'Морской Совет', 'МС'],
        ['The Marine Research Council works inland. The North\u00ad\nern Marine Research Council (MRC) works offshore. MRC signed.', 'Marine Research Council', 'MRC'],
        ['The Marine Research Council works inland. The \u{1e900}\u{1e923}\u{1e924}-\n\u{1e925}\u{1e926} Marine Research Council (MRC) works offshore. MRC signed.',
            'Marine Research Council', 'MRC']] as const) {
        assert.deepEqual(await one(text, [long, O], [short, O]), [], text);
    }
    for (const text of ['The survey was pro-\nvided by the Marine Research Council (MRC). MRC signed.', 'Councils met –\nthe Marine Research Council (MRC) led. MRC signed.',
        'Councils met—\nthe Marine Research Council (MRC) led. MRC signed.', 'They praised the well-\nknown Marine Research Council (MRC). MRC signed.',
        'Councils met –\nThe Marine Research Council (MRC) led. MRC signed.']) {
        assert.deepEqual(await one(text, ['Marine Research Council', O], ['MRC', O]), ['MRC = Marine Research Council'], `the control: ${text}`);
    }
});

test('@lesson an apostrophe touching the name is an elided article only where its word opened no single quote: a closing quote there sets a word off', async () => {
    // @lesson -- red with every apostrophe after a letter read as an elision, or with none: 'Atlantic'Marine Research Council gives its
    // tail the quoted name's MRC; l'Agence and dell'Agenzia, read as quotes, lose the definitions their texts write.
    const MRC = 'Marine Research Council';
    for (const word of ['‘Atlantic’', '\'Atlantic\'', '‚Neue‘', '„Neue“', '“Atlantic”', '»Atlantic«', '‘North Atlantic’', 'the (new)\'']) {
        for (const before of [`The ${word}`, word]) {
            assert.deepEqual(await one(`The ${MRC} works inland. ${before}${MRC} (MRC) works offshore. MRC signed.`, [MRC, O], ['MRC', O]), [], before);
        }
    }
    for (const [text, long, short] of [['L\'Agence Solaire (AS) travaille. AS signe.', 'Agence Solaire', 'AS'], ['L’accord de l’Agence Solaire (AS) tient. AS signe.', 'Agence Solaire', 'AS'],
        ['Il bilancio dell\'Agenzia Spaziale (AS) cresce. AS approva.', 'Agenzia Spaziale', 'AS'], ['“L’Agence Solaire (AS)” signe. AS approuve.', 'Agence Solaire', 'AS'],
        ['Il bilancio dell´Agenzia Spaziale (AS) cresce. AS approva.', 'Agenzia Spaziale', 'AS'], ['Il bilancio dellʼAgenzia Spaziale (AS) cresce. AS approva.', 'Agenzia Spaziale', 'AS'],
        ['Le rapport de l`Agence Solaire (AS) tient. AS signe.', 'Agence Solaire', 'AS']] as const) {
        assert.deepEqual(await one(text, [long, O], [short, O]), [`${short} = ${long}`], text);
    }
});

test('@lesson a quote opens the name by where it stands, whatever its typography: French, German or Swedish, spaced or not', async () => {
    // @lesson -- red with a quote's side read by its code point alone: « followed by a space, »…« and ”…” lose the definitions their
    // texts write; a closing quote alone before the name still sets the word before it off.
    for (const [text, long, short] of [['Ils citent « Agence Solaire (AS) ». AS signe.', 'Agence Solaire', 'AS'],
        ['Ils citent «\u202fAgence Solaire (AS)\u202f». AS signe.', 'Agence Solaire', 'AS'], ['Sie zitieren »Deutscher Wetterdienst (DW)«. DW unterschreibt.', 'Deutscher Wetterdienst', 'DW'],
        ['De citerar ”Svenska Sjöfartsverket (SS)”. SS skriver under.', 'Svenska Sjöfartsverket', 'SS'], ['They cite “ Marine Research Council (MRC) ”. MRC signed.', 'Marine Research Council', 'MRC'],
        ['Ils citent " Agence Solaire (AS) ". AS signe.', 'Agence Solaire', 'AS'], ['Sie zitieren » Deutscher Wetterdienst (DW) «. DW unterschreibt.', 'Deutscher Wetterdienst', 'DW'],
        ['L’accord cite « Agence Solaire (AS) ». AS signe.', 'Agence Solaire', 'AS'], ['Il a dit « oui ».\nIls citent « Agence Solaire (AS) ». AS signe.', 'Agence Solaire', 'AS']] as const) {
        assert.deepEqual(await one(text, [long, O], [short, O]), [`${short} = ${long}`], text);
    }
    assert.deepEqual(await one('Agence Solaire travaille. Ils citent « Nouvelle » Agence Solaire (AS). AS signe.', ['Agence Solaire', O], ['AS', O]), [], '« Nouvelle »');
});

test('@lesson a word in lower case, a number or a dash is its sentence\'s; a joining mark is too, but after a capital\'s word inside a run, where the name may go on through it', async () => {
    // @lesson -- red with a joining mark read as a run's end whatever stands before it: the Atlantic & Marine Research Council gives its
    // tail the letters; red with a word in lower case, a number or a spaced dash read as the name's, "Chair of", "In 2024" or a list's
    // "Ray Smith – " loses the definition its text writes.
    const MRC = 'Marine Research Council';
    for (const before of ['The Atlantic & ', 'The Atlantic + ', 'The Atlantic / ', 'The Atlantic · ', 'The Atlantic &\n', 'Partners:\n• Coastal Board\n• Fisheries Panel\nThe Atlantic • ']) {
        assert.deepEqual(await one(`The ${MRC} works inland. ${before}${MRC} (MRC) works offshore. MRC signed.`, [MRC, O], ['MRC', O]), [], before);
    }
    for (const before of ['Funded by ', 'In 2024 ', 'Councils met – ', 'Funds went to the ', 'She is Chair of ', 'Ray Smith – ', 'Ray Smith - ', 'Ray Smith | ', '3.2C Dashboards\n3.3 ',
        'Its board & ', 'Les Partenaires : ']) {
        assert.deepEqual(await one(`${before}${MRC} (MRC) met. MRC signed.`, [MRC, O], ['MRC', O]), [`MRC = ${MRC}`], before);
    }
});

test('@lesson a capital\'s word first in its run on the name\'s page is its sentence\'s; inside a run, a possessive among them, it may be the name\'s, and parts the letters', async () => {
    // @lesson -- red with a run's first capital read as the name's: "The Marine Research Council (MRC)" at a sentence's start loses its
    // definition; red with a capital's possessive read as its sentence's, Lloyd's Marine Research Council gives its tail the letters, and
    // a document that defines them elsewhere then proves nothing, its letters bracketed after two names.
    const MRC = 'Marine Research Council';
    for (const before of ['Councils met. The ', '• Coastal Board\n• The ', 'Two met: The ', 'The ']) {
        assert.deepEqual(await one(`${before}${MRC} (MRC) led. MRC signed.`, [MRC, O], ['MRC', O]), [`MRC = ${MRC}`], before);
    }
    for (const text of [`Funds went to Lloyd’s ${MRC} (MRC). MRC signed.`, `The ${MRC} (MRC) met. Later the UK’s ${MRC} (MRC) agreed. MRC signed.`]) {
        assert.deepEqual(await one(text, [MRC, O], ['MRC', O]), [], text);
    }
});

// @lesson -- red with a page's first mention alone read for what the project writes together: "National" written with the council as a page's
// second name is read as the sentence's, and the council takes the longer name's letters; red with a line's end read as no sentence's start:
// the council's name first on its line under a heading writes "National" with it, and the definition goes.
test('@lesson what a name of the project writes together is read of every mention of a page, and a name first on its line, under a heading, writes its first word first in its sentence', async () => {
    const MRC = 'Marine Research Council';
    const names = [[MRC, O], ['MRC', O]] as const;
    const definition = `Councils met. National ${MRC} (MRC) works offshore. MRC signed.`;
    assert.deepEqual(await defined([[[`The Coastal Board met. The National ${MRC} works inland.`], [['Coastal Board', O], [`National ${MRC}`, O]]], [[definition], names]]), []);
    assert.deepEqual(await defined([[[`Report\nNational ${MRC} works inland.`], [[`National ${MRC}`, O]]], [[definition], names]]), [`MRC = ${MRC}`]);
});

test('@lesson a capital\'s word first in its sentence is the name\'s before its brackets where a name of the project writes the two together; a word in lower case, an article or a role\'s stays the sentence\'s', async () => {
    // @lesson -- red with the project's names unread, or read as written alone: "National" first in its sentence is read as the sentence's,
    // and the Marine Research Council takes the letters of a longer name; red with every name of the project read before a bracket, or a
    // name read with its first word first in its sentence: an article or a role read elsewhere takes the letters from the names defined.
    const MRC = 'Marine Research Council';
    const names = [[MRC, O], ['MRC', O]] as const;
    const definition = `Councils met. National ${MRC} (MRC) works offshore. MRC signed.`;
    assert.deepEqual(await defined([[[`The National ${MRC} works inland.`], [[`National ${MRC}`, O]]], [[definition], names]]), []);
    assert.deepEqual(await defined([[[`The Coastal Board works inland.`], [['Coastal Board', O]]], [[definition], names]]), [`MRC = ${MRC}`],
        'the control: no name of the project writes "National" with it');
    for (const [text, form] of [[`Then the NATIONAL MARINE RESEARCH COUNCIL wrote.`, 'NATIONAL MARINE RESEARCH COUNCIL'], [`The Royal National ${MRC} met.`, `Royal National ${MRC}`],
        [`Then the National\n${MRC} wrote.`, `National\n${MRC}`]] as const) {
        assert.deepEqual(await defined([[[text], [[form, O]]], [[definition], names]]), [], `in any case and white space, or inside a longer name: ${JSON.stringify(form)}`);
    }
    assert.deepEqual(await defined([[[`Funding rose. National ${MRC} wrote.`], [[`National ${MRC}`, O]]], [[definition], names]]), [`MRC = ${MRC}`],
        'the control: a name of the project that writes "National" first in its sentence there tells nothing');
    assert.deepEqual(await defined([[[`Funding rose. The ${MRC} wrote back.`], [[`The ${MRC}`, O]]], [[`The ${MRC} (MRC) works offshore. MRC signed.`], names]]), [`MRC = ${MRC}`],
        'an article first in its sentence, read with the name where it is first in its sentence too, stays the sentence\'s');
    for (const [article, name, letters] of [['The', 'University of Edinburgh', 'UoE'], ['The', 'Health and Safety Executive', 'HSE'], ['El', 'Banco de España', 'BdE'],
        ['La', 'Banque de France', 'BdF']] as const) {
        const text = `${article} ${name} (${letters}) was founded long ago. ${letters} signed.`;
        assert.deepEqual(await defined([[[text], [[name, O], [letters, O]]], [[`${article} ${name} wrote.`], [[`${article} ${name}`, O]]]]), [`${letters} = ${name}`],
            `an article first in its text, read with the name at another text's start: ${article} ${name}`);
    }
    for (const [text, name, letters, elsewhere] of [[`Funds went to the Atlantic and ${MRC} (MRC). MRC signed.`, MRC, 'MRC', `Atlantic and ${MRC}`],
        ['Funding came from the University of Edinburgh (UoE). UoE signed.', 'University of Edinburgh', 'UoE', 'the University of Edinburgh'],
        ['She wrote to the Chair of the Audit Committee (AC). AC met.', 'Audit Committee', 'AC', 'Chair of the Audit Committee']] as const) {
        assert.deepEqual(await defined([[[`Then ${elsewhere} wrote.`], [[elsewhere, O]]], [[text], [[name, O], [letters, O]]]]), [`${letters} = ${name}`], elsewhere);
    }
});

// @lesson -- red with a definition withdrawn where another long name of the project spells its letters: a second body of those letters, of
// any language or case, takes the defined body's join from its letters, which the judge may not give back; a conflict the judge reads is
// the step's and the classes' (step.ts, standing; packages/identity-classes/src/classes.ts, the letters read as no one's).
test('@lesson a definition joins letters to its long name whatever other long names of the project spell them, in any language and case', async () => {
    const defining = [['The Health and Safety Executive (HSE) inspected the site. HSE wrote.'], [['Health and Safety Executive', O], ['HSE', O]]] as const;
    assert.deepEqual(await defined([defining]), ['HSE = Health and Safety Executive'], 'the control: one long name of those letters');
    for (const [text, name] of [['The Health Service Executive runs hospitals.', 'Health Service Executive'], ['Das Hauptamt f\u00fcr Schiffe und Eisbrecher tagt.',
        'Hauptamt f\u00fcr Schiffe und Eisbrecher'], ['the health service executive runs hospitals.', 'health service executive'],
        ['The Health & Safety Executives met.', 'Health & Safety Executives'], ['Hollow Spring Estate lies north.', 'Hollow Spring Estate']] as const) {
        assert.deepEqual(await defined([defining, [[text], [[name, O]]]]), ['HSE = Health and Safety Executive'], name);
    }
});

test('@lesson a soft hyphen, a joiner or a word joiner is no quote: a quote alone after one on its line opens the name', async () => {
    // @lesson -- red with every format character but the unseen marks read as a quote's mark: a quote alone after one is read as closing
    // it, of the name, and the letters lose their definition.
    for (const mark of ['­', '‍', '⁠']) {
        assert.deepEqual(await one(`Members ${mark} “ ${CFAP} (CFAP) met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [`CFAP = ${CFAP}`], JSON.stringify(mark));
    }
});

test('@lesson a mark begins a line where it stands first on it past the line\'s own white space, white space after it', async () => {
    // @lesson -- red with a mark glued to its word counted as beginning its line, or with a line's white space read past its end: a mark
    // that begins one line only is read as a list's bullet, and a long name it joins loses its first words.
    for (const text of [`&x is here.\nThe Ocean\n& ${CFAP} (CFAP) met.`, `The Ocean\n\n& ${CFAP} (CFAP) met.`]) {
        assert.deepEqual(await one(`${text} The CFAP said so.`, [CFAP, O], ['CFAP', O]), [], JSON.stringify(text));
    }
    assert.deepEqual(await one(`& one.\nThe Ocean\n& ${CFAP} (CFAP) met. The CFAP said so.`, [CFAP, O], ['CFAP', O]), [`CFAP = ${CFAP}`],
        'the control: a list\'s bullet, which joins nothing');
});

test('@lesson a place a name is written after its lead leaves the run once the group before the lead is read as a definition', async () => {
    // @lesson -- red with each place's run read once, when its name is first asked of: a group defined after that still reads as part of
    // the run before the lead, and the lead's later definition is lost.
    const names = [['Agencia Solar', O], ['AS', O], ['ZZ', O], ['XY', O], ['Word', O]] as const;
    const text = (between: string) => `Rain fell. Lead Agencia Solar (ZZ) firma. Then ${between} Lead Agencia Solar went. Snow fell. Lead Agencia Solar (AS) firma. The AS said so.`;
    assert.deepEqual(await one(text('Word (XY)'), ...names), ['AS = Agencia Solar']);
    assert.deepEqual(await one(text('Word (XY) Lead Agencia Solar went. And y'), ...names), [], 'a place after a word stays in its run beside it');
    assert.deepEqual(await one(text('Word XY'), ...names), [], 'the control: no group before the lead, which stays in its run');
});

test('@lesson the name set before a bracket is the longest surface that ends there: a shorter one where a longer one does not', async () => {
    // @lesson -- red with only the longest surface that ends with the word tried: where the text writes the shorter one before the
    // bracket, the letters lose their definition.
    const names = [['Nueva Agencia Solar', O], ['Agencia Solar', O], ['AS', O]] as const;
    assert.deepEqual(await one('The Nueva Agencia Solar met. The Agencia Solar (AS) met. The AS said so.', ...names), ['AS = Agencia Solar']);
});

test('@lesson the name set before a bracket fits before it: a surface that holds the bracket it stands before defines nothing there', async () => {
    // @lesson -- red with a surface longer than the text before the bracket matched from the text's start: the bracket's own letters, inside
    // the name, are read as that name's definition, whatever else the text holds.
    for (const end of ['in the hall', 'in the halls', '(in the hall']) {
        assert.deepEqual(await one(`Bank (BBB) Bank met there. The BBB said so ${end}`, ['Bank (BBB) Bank', O], ['BBB', O]), [], end);
    }
});

test('@lesson a lead asked again, or one that hashes like another token\'s places, is read in time linear in the text', async () => {
    // @lesson -- red with each ask reading again every place of its hash: a lead asked at thousands of brackets, whose hash a token
    // written before the name thousands of times shares, holds the masker for seconds.
    const names = [['Agencia Solar', O], ['AS', O]] as const;
    const text = (n: number) => `${'y Bouzjc Agencia Solar went. '.repeat(n)}${'x. Rfkbam Agencia Solar (AS) firma. '.repeat(n)}`;
    const made = new Map(await Promise.all([500, 2_000].map(async (n) => [n, await readingOf([[[text(n)], names]])] as const)));
    await assertLinearAwaited('a lead asked again among places of its hash', definitionsRead, (n) => made.get(n)!, 2_000, Infinity);
});

test('@lesson letters bracketed after two words are a code many names share, never a definition', async () => {
    // @lesson -- red with each bracket read alone: a province's code after its towns, or one letters after two banks, joins them.
    const banks = 'La Cassa Rurale (CR) apre. La Banca Lodigiana (CR) chiude.';
    assert.deepEqual(await one(banks, ['Cassa Rurale', O], ['Banca Lodigiana', O], ['CR', O]), []);
    assert.deepEqual(await one('La Cassa Rurale (CR) apre. La CR conferma.', ['Cassa Rurale', O], ['CR', O]), ['CR = Cassa Rurale'], 'the control');
});

test('@lesson a bracket that holds no name is no other word: a note after the letters keeps their definition, a name there still parts it', async () => {
    // @lesson -- red with every bracket counted: "FSG (2022-present)" reads FSG as a code and loses the definition the text writes.
    const rsb = 'The Ferncliff Society of Glass (FSG) accredits courses. FSG (2022-present) chairs the panel.';
    assert.deepEqual(await one(rsb, ['Ferncliff Society of Glass', O], ['FSG', O]), ['FSG = Ferncliff Society of Glass']);
    const coded = 'The Ferncliff Society of Glass (FSG) accredits courses. FSG (Tarvonia) chairs the panel.';
    assert.deepEqual(await one(coded, ['Ferncliff Society of Glass', O], ['FSG', O], ['Tarvonia', L]), [], 'a name in the other bracket: a code');
});

test('@lesson a bracket\'s partner is the name it stands for: a definition written in both orders, or with two forms of its long name, stands', async () => {
    // @lesson -- red with a partner read as the word before the bracket: the long name's last word and the long name are two partners of
    // the letters, which read as a code many names share.
    const LONG = 'Lantern Society of Botany';
    assert.deepEqual(await one(`The ${LONG} (LSB) accredits courses. LSB (${LONG}) chairs the panel.`, [LONG, O], ['LSB', O]), [`LSB = ${LONG}`]);
    assert.deepEqual(await one(`The ${LONG} (LSB) met. LSB (${LONG.toUpperCase()}) said so.`, [LONG, O], [LONG.toUpperCase(), O], ['LSB', O]), [`LSB = ${LONG}`],
        'two forms of one name');
    assert.deepEqual(await one(`The ${LONG} (LSB) met. LSB (Marsh Guild) said so.`, [LONG, O], ['LSB', O], ['Marsh Guild', O]), [], 'the control: another name');
});

test('@lesson the long name is the document\'s only one of those initials, whatever its type: two names of the letters\' initials prove neither', async () => {
    // @lesson -- red with the first long name of those initials taken: "NI" defined by Novak Institute beside North Isles.
    const text = 'Novak Institute (NI) wrote. North Isles replied.';
    assert.deepEqual(await one(text, ['Novak Institute', O], ['NI', O], ['North Isles', L]), []);
    assert.deepEqual(await one('Novak Institute (NI) wrote. The NI replied.', ['Novak Institute', O], ['NI', O]), ['NI = Novak Institute'], 'the control');
});

test('@lesson the long name is written before its letters, and is of their type: letters first, or a place\'s, prove nothing', async () => {
    // @lesson -- red with either side read first, or any type: "Palazzo Adriano (PA)" makes a province's code its town.
    assert.deepEqual(await one(`The CFAP (${CFAP}) met.`, [CFAP, O], ['CFAP', O]), [], 'the letters first');
    assert.deepEqual(await one('Palazzo Adriano (PA) - la sagra.', ['Palazzo Adriano', L], ['PA', L]), [], 'a place');
    assert.deepEqual(await one('The Coastal Fisheries Advisory Panel (CFAP) met.', [CFAP, L], ['CFAP', O]), [], 'a long name of another type');
});

test('@lesson a long name across a line\'s end proves nothing: a list or a signature writes two names there', async () => {
    // @lesson -- red with a broken surface read as one name: a list's last name and the next line's first become a long name.
    const broken = 'Coastal Fisheries\nAdvisory Panel';
    assert.deepEqual(await one(`The ${broken} (CFAP) met.`, [broken, O], ['CFAP', O]), []);
});

test('@lesson letters every form of which writes them: a node one of whose forms is a word its canonical codes as letters proves nothing', async () => {
    // @lesson -- red with the canonical's letters read alone: "the Company", coded "co", becomes the Cartwright Observatory's.
    const text = 'The Cartwright Observatory (CO) met. The Company paid.';
    assert.equal(idOf('CO'), idOf('Company'), 'the control: one node of both forms');
    assert.deepEqual(await one(text, ['Cartwright Observatory', O], ['CO', O], ['Company', O]), []);
    assert.deepEqual(await one('The Cartwright Observatory (CO) met.', ['Cartwright Observatory', O], ['CO', O]), ['CO = Cartwright Observatory'], 'the control');
});

test('@lesson a short form is its long form\'s only where every document that writes it proves it so', async () => {
    // @lesson -- red with one document's definition taken for the project: the letters another document writes for another body become its.
    const uk = 'The Mines and Quarries Inspectorate (MQI) fined a builder. The MQI said so.';
    const ie = 'The MQI opened two care centres in Tralden.';
    const names = [['Mines and Quarries Inspectorate', O], ['MQI', O]] as const;
    assert.deepEqual(await defined([[[uk], names], [[ie], [['MQI', O]]]]), []);
    assert.deepEqual(await defined([[[uk], names], [[uk], names]]), ['MQI = Mines and Quarries Inspectorate'], 'the control: both documents define it');
});

test('the pairs the definitions make one: each long name\'s with its short forms, and theirs among them, each node in its long name\'s group', async () => {
    const [long, a, b, other, c] = ['01', '02', '03', '04', '05'].map((n) => n.repeat(8)) as [string, string, string, string, string];
    const { pairs, groups } = await definedPairs([[a, long], [b, long], [c, other]]);
    assert.deepEqual([...pairs].sort(), [pairKey(a, long), pairKey(b, long), pairKey(a, b), pairKey(c, other)].sort());
    assert.deepEqual([groups.get(long) === groups.get(a), groups.get(a) === groups.get(b), groups.get(c) === groups.get(a)], [true, true, false]);
});
