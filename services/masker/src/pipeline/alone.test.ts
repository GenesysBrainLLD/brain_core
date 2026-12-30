// The names read alone (alone.ts): a reading's run of names read again by the model, the longer name it reads there taken whole, a run past
// the model's widest span, the longest text it takes or the tokens of one not read; a person's reading never held by another name's; the words
// taken for a card, with none's number in them, read again by themselves; each text asked once and counted, a document's cache answering a
// text read before. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAG_TYPE, type Reading } from '../categories.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { assertLinearAwaited } from '../testing/cost.ts';
import { MAX_MODEL_TOKENS, modelTokens } from '../ner/tokens.ts';
import { SPAN_WORDS, namesAlone, runOf } from './alone.ts';
import { SecondaryCache } from './secondaryCache.ts';

type Surfaces = ReadonlyArray<readonly [surface: string, category: Reading]>;

/** Each surface's readings in `text`, at every occurrence, as the model gives them. */
const readingsOf = (text: string, surfaces: Surfaces): NerSpan[] => surfaces.flatMap(([surface, category]) => {
    const out: NerSpan[] = [];
    for (let at = text.indexOf(surface); at >= 0; at = text.indexOf(surface, at + 1)) out.push({ start: at, end: at + surface.length, type: TAG_TYPE[category], category, score: 0.9 });
    return out;
}).sort((a, b) => a.start - b.start || a.end - b.end);

/** A model that reads each text it is sent as `alone` reads, every text it is sent kept. */
function model(alone: Surfaces): NerPort & { readonly sent: string[] } {
    const base = nerDouble();
    const sent: string[] = [];
    return { sent, identity: base.identity, maxChars: base.maxChars, detect: async (texts) => texts.map((t) => (sent.push(t), readingsOf(t, alone))) };
}

/** The names a text's context readings `context` leave once read alone by a model that reads `aloneReads`, what it was sent and the counts. */
async function alone(text: string, context: Surfaces, aloneReads: Surfaces, secondary?: SecondaryCache, longer = true) {
    const port = model(aloneReads);
    const count = { texts: 0, sent: 0 };
    const out = await namesAlone(port, text, readingsOf(text, context), new AbortController().signal, secondary, count, undefined, longer);
    return { names: out.map((s) => [text.slice(s.start, s.end), s.category] as const), sent: port.sent, count };
}

// @lesson -- red with a run that crosses a comma, a tab or two spaces, goes on past a word's full stop or a sentence's first word no reading
// covers, after any of its three ends, adds no word to its reading's own, runs past the model's widest span, or leaves out a titlecase
// capital (alone.ts, runOf, SENTENCE_END, opensWithCapital): a list's or a table's next name, or the next sentence's first word, read into
// an organization's; a line of names read whole; a run's own words dropped for small words past the span; "ǅuro Bank" read in part.
test('@lesson a reading\'s run is the words with a capital around it in its line, one space apart, and the small words between two of them, the whole within the model\'s widest span; a comma, a tab, two spaces, a word\'s full stop or a sentence\'s first word no reading covers ends it', () => {
    const run = (text: string, surface: string, covered: (w: { readonly start: number; readonly end: number }) => boolean = () => false) => {
        const at = text.indexOf(surface);
        const r = runOf(text, { start: at, end: at + surface.length }, covered);
        return r === null ? null : text.slice(r.start, r.end);
    };
    assert.equal(run('Paid the Guild of Canal Lock Keepers today.', 'Canal Lock'), 'Guild of Canal Lock Keepers');
    for (const text of ['Paid Kestrel, Holdings today.', 'Paid Kestrel\tHoldings today.', 'Paid Kestrel  Holdings today.']) assert.equal(run(text, 'Kestrel'), null, text);
    assert.equal(run('Paid Kestrel. Holdings today.', 'Kestrel'), null, 'a word\'s full stop');
    assert.equal(run('Paid Bristol\'s council today.', 'Bristol'), null, 'a word the reading stands inside');
    for (const end of ['.', '?', '!']) assert.equal(run(`Sales rose${end} Kestrel Holdings won.`, 'Holdings'), null, `a sentence's first word no reading covers, after ${end}`);
    assert.equal(run('Sales rose; Kestrel Holdings won.', 'Holdings'), 'Kestrel Holdings', 'the control: no sentence\'s end');
    assert.deepEqual([run('Paid Duro Bank today.', 'Bank'), run('Paid \u01C5uro Bank today.', 'Bank')], ['Duro Bank', '\u01C5uro Bank'],
        'a word that opens with an uppercase letter, or a titlecase one');
    assert.equal(run('Sales rose. Kestrel Holdings won.', 'Holdings', () => true), 'Kestrel Holdings', 'one a reading covers');
    const small = (n: number) => `Paid the Guild ${Array.from({ length: n }, () => 'of').join(' ')} Dales now.`;
    assert.equal(run(small(SPAN_WORDS - 2), 'Guild'), `Guild ${Array.from({ length: SPAN_WORDS - 2 }, () => 'of').join(' ')} Dales`);
    assert.equal(run(small(SPAN_WORDS - 1), 'Guild'), null, 'past the widest span');
    assert.equal(run(`Paid Kestrel Guild ${Array.from({ length: SPAN_WORDS - 1 }, () => 'of').join(' ')} Dales now.`, 'Guild'), 'Kestrel Guild',
        'small words the span leaves no room for end the run, its words before them kept');
    assert.equal(run('Paid the Guild of Canal Lock Keepers and Narrowboat Builders of the Northern Dales.', 'Canal Lock'), null, 'past the widest span');
    assert.equal(run('Paid Kestrel Holdings today.', 'Kestrel Holdings'), null, 'the reading\'s own words');
});

// @lesson -- red with a run past the model's widest span left unread, its pieces' readings left apart, or a run that long no reading touches
// left unread (alone.ts, namesAlone, piecesOf, longRuns): "Confrérie des Charpentiers de Marine et des Voiliers de Boulogne", ten words,
// in clear, a society of thirteen words masked in part; red with a run past twice the span or the longest text the model takes read, or
// one a list's conjunction parts left unread (runOf): "Agencia Regional de Desarrollo de la Provincia" beside a cooperative in clear.
test('@lesson a run past the model\'s widest span is read in pieces of that span, each half the one before, the readings that meet joined, a seed of it or none; one past twice the span, or the longest text the model takes, is not read', async () => {
    const society = 'The Society for the Preservation of the Saltmarsh Oyster Fleet of the Blackwater Estuary met here.';
    const seeded = await alone(society, [['Saltmarsh Oyster Fleet', 'organization']],
        [['Society for the Preservation of the Saltmarsh', 'organization'], ['Saltmarsh Oyster Fleet of the Blackwater', 'organization'], ['Fleet of the Blackwater Estuary', 'organization']]);
    assert.deepEqual(seeded.names, [['Society for the Preservation of the Saltmarsh Oyster Fleet of the Blackwater Estuary', 'organization'],
        ['Saltmarsh Oyster Fleet', 'organization']]);
    assert.deepEqual(seeded.sent, ['Society for the Preservation of the Saltmarsh Oyster', 'of the Saltmarsh Oyster Fleet of the Blackwater', 'Fleet of the Blackwater Estuary']);
    const guild = 'From Confrérie des Charpentiers de Marine et des Voiliers de Boulogne today.';
    const unseeded = await alone(guild, [], [['Confrérie des Charpentiers de Marine et des', 'organization'], ['Marine et des Voiliers de Boulogne', 'organization']]);
    assert.deepEqual(unseeded.names, [['Confrérie des Charpentiers de Marine et des Voiliers de Boulogne', 'organization']], 'no seed');
    // A place's seed of a run read in pieces: the organizations its pieces read, joined, a name too.
    const instituto = 'Firmó con el Instituto Regional de Estudios y Cooperación Pesquera y Portuaria de la Provincia de Valdoria un acuerdo.';
    const placed = await alone(instituto, [['Valdoria', 'city']],
        [['Instituto Regional de Estudios y Cooperación Pesquera', 'organization'], ['Cooperación Pesquera y Portuaria de la Provincia', 'organization']]);
    assert.deepEqual(placed.names, [['Instituto Regional de Estudios y Cooperación Pesquera y Portuaria de la Provincia', 'organization'], ['Valdoria', 'city']], 'a place\'s seed');
    const short = await alone('From Confrérie des Charpentiers de Boulogne today.', [], [['Confrérie des Charpentiers de Boulogne', 'organization']]);
    assert.deepEqual([short.names, short.sent], [[], []], 'the control: a run the model reads whole in its context, and no seed of it, is not read');
    const past = `Paid the Guild ${Array.from({ length: 2 * SPAN_WORDS - 1 }, () => 'of').join(' ')} Dales now.`;
    assert.deepEqual((await alone(past, [['Guild', 'organization']], [['Guild', 'organization']])).sent, [], 'past twice the span');
    // A run of capitals alone: twice the span read in pieces, one word more not; one a person's reading touches is read by no seed.
    const trees = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir', 'Gum', 'Hazel', 'Ilex', 'Juniper', 'Kauri', 'Larch', 'Maple', 'Nutmeg', 'Oak', 'Pine', 'Quince'];
    const capitals = (n: number) => `Paid ${trees.slice(0, n).join(' ')} today.`;
    assert.equal((await alone(capitals(2 * SPAN_WORDS), [['Alder', 'organization']], [])).sent.length, 3, 'twice the span: three pieces');
    assert.deepEqual((await alone(capitals(2 * SPAN_WORDS + 1), [['Alder', 'organization']], [])).sent, [], 'one past twice the span');
    assert.deepEqual((await alone(capitals(10), [['Alder Birch', 'person']], [['Cedar Dogwood Elm', 'organization']])).sent, [], 'a run a person\'s reading touches');
    // Past twice the span, two names of a list: the part a conjunction of the list parts off that holds the seed, read.
    const agencia = 'Ayer firmaron la Cooperativa de Pescadores del Norte de Valdoria y la Agencia Regional de Desarrollo de la Provincia de Valdoria un acuerdo.';
    const listed = await alone(agencia, [['Valdoria', 'city']], [['Agencia Regional de Desarrollo de la Provincia', 'organization'], ['Cooperativa de Pescadores del Norte', 'organization']]);
    assert.deepEqual(listed.names, [['Cooperativa de Pescadores del Norte', 'organization'], ['Valdoria', 'city'], ['Agencia Regional de Desarrollo de la Provincia', 'organization'],
        ['Valdoria', 'city']], 'a list\'s two names past twice the span');
    const wide = `Paid Acme ${'Q'.repeat(nerDouble().maxChars)} today.`;
    const blob = await alone(wide, [['Acme', 'organization']], [['Acme', 'organization']]);
    assert.deepEqual([blob.names, blob.sent], [[['Acme', 'organization']], []]);
});

// @lesson -- red with a run's texts held to the units the model reads alone (alone.ts, namesAlone, ask): a run of words of a script the model
// reads in three tokens a unit, within 3,000 units, asked of the model in one text past the tokens of one.
test('@lesson a run whose text passes the tokens of one text is not read, though within the units the model takes; one within them is', async () => {
    // Seven words of U+FB2D, a letter of no case the model reads in three tokens, after an organization's seed: one piece, within 3,000 units.
    const run = (units: number) => `Paid Acme ${Array.from({ length: 7 }, () => String.fromCharCode(0xfb2d).repeat(units)).join(' ')} today.`;
    const past = await alone(run(420), [['Acme', 'organization']], []);
    const within = await alone(run(380), [['Acme', 'organization']], []);
    assert.equal(within.sent.length, 1, 'the control: a run within the tokens of one text is read');
    assert.ok(within.sent[0]!.length <= nerDouble().maxChars && modelTokens(within.sent[0]!) <= MAX_MODEL_TOKENS);
    const text = run(420).slice('Paid '.length, -' today.'.length);
    assert.ok(text.length <= nerDouble().maxChars && modelTokens(text) > MAX_MODEL_TOKENS, 'the case: within the units, past the tokens of one text');
    assert.deepEqual([past.sent, past.names], [[], [['Acme', 'organization']]], 'not read; the seed stands');
});

// @lesson -- red with a reading across two cells taken as a seed (alone.ts, ACROSS_CELLS): a merchant's column read on into the next one's
// words, "HOOVER INSTRUMENT    Repair UV" masked as one organization.
test('@lesson a reading across two cells -- a tab, or two spaces -- is no seed: the words of the next cell are no more of its name', async () => {
    const statement = '9/30/25  HOOVER INSTRUMENT    Repair UV wiper controls';
    for (const gap of ['    ', '  ', '\t']) {
        const text = statement.replace('    ', gap);
        const seed = `HOOVER INSTRUMENT${gap}Repair`;
        const read = await alone(text, [[seed, 'organization']], [[`${seed} UV`, 'organization']]);
        assert.deepEqual([read.names, read.sent], [[[seed, 'organization']], []], JSON.stringify(gap));
    }
    const control = await alone('Paid Hoover Instrument UV today.', [['Hoover Instrument', 'organization']], [['Hoover Instrument UV', 'organization']]);
    assert.deepEqual(control.names, [['Hoover Instrument', 'organization'], ['Hoover Instrument UV', 'organization']], 'the control: one space apart');
});

// @lesson -- red with a run past the span taking a span's small words in a row (alone.ts, PIECE_STRETCH): a sentence's prose between two
// capitals read in pieces as a name's run; red with a run within the span held to a piece's (namesAlone): a guild's name of five small
// words in a row read in part.
test('@lesson a run past the span takes no more small words in a row than one piece reads whole with its two capitals; a run within the span as many as the span leaves room for', async () => {
    const prose = 'The Swordfish General Commercial permit retention limits for the Northwest Atlantic rose.';
    const read = await alone(prose, [['Northwest Atlantic', 'region']], [['Swordfish General Commercial permit retention limits for the Northwest Atlantic', 'organization']]);
    assert.deepEqual([read.names, read.sent], [[['Northwest Atlantic', 'region']], []], 'prose between two capitals');
    const four = await alone('The Swordfish General Commercial permit limits for the Northwest Atlantic rose.', [['Northwest Atlantic', 'region']], []);
    assert.deepEqual(four.sent, [], 'four small words in a row: one more than a piece reads with its two capitals');
    const three = await alone('Paid the Guild of Lock Keepers and of the Narrowboat Builders of the Dales.', [['Narrowboat Builders', 'organization']], []);
    assert.deepEqual(three.sent, ['Guild of Lock Keepers and of the Narrowboat', 'and of the Narrowboat Builders of the Dales.'], 'three: read in pieces');
    const guild = await alone('Paid Kestrel Guild of the old and the Dales now.', [['Guild', 'organization']], [['Kestrel Guild of the old and the Dales', 'organization']]);
    assert.deepEqual(guild.names, [['Kestrel Guild of the old and the Dales', 'organization'], ['Guild', 'organization']], 'within the span');
});

// @lesson -- red with a run's words held to a capital (alone.ts, opensWithCapital): an Arabic organization's seed, in a script that writes
// none, never read again with its words, its name masked in part.
test('@lesson a run takes the words of a script that writes no capital as it takes capitalized ones', async () => {
    const text = 'منح العقد إلى مؤسسة بحوث التقنيات البحرية في العقبة في يناير.';
    const read = await alone(text, [['مؤسسة بحوث', 'organization']], [['مؤسسة بحوث التقنيات البحرية', 'organization']]);
    assert.deepEqual(read.names, [['مؤسسة بحوث', 'organization'], ['مؤسسة بحوث التقنيات البحرية', 'organization']]);
});

// @lesson -- red with a person's reading taken as a seed, a run read where it can say nothing more, a name over a person's reading taken,
// the organizations that meet an organization's seed left apart, or two the context read apart joined across a conjunction alone (alone.ts,
// namesAlone, widened, CONJUNCTIONS): a text sent for nothing; "Anna Weber Kestrel" as a company; two firms of a list as one.
test('@lesson a run is read where it may say more -- a word with a capital no reading covers, or another organization -- and never for a person\'s reading; the organizations it reads that meet an organization\'s seed are joined to it, never two the context read apart with a conjunction alone between them, and a place or an organization holding the seed is taken, none that holds a person\'s reading', async () => {
    const person = await alone('Signed by Anna Weber Kestrel today.', [['Anna Weber', 'person']], [['Anna Weber Kestrel', 'organization']]);
    assert.deepEqual([person.names, person.count], [[['Anna Weber', 'person']], { texts: 0, sent: 0 }], 'a person is no seed');
    const covered = await alone('Paid Leeds Kestrel today.', [['Leeds', 'city'], ['Kestrel', 'organization']], [['Leeds Kestrel', 'organization']]);
    assert.deepEqual(covered.count, { texts: 0, sent: 0 }, 'every word a reading\'s, no other organization: nothing to read');
    const another = await alone('Paid Leeds Kestrel today.', [['Leeds', 'organization'], ['Kestrel', 'organization']], [['Leeds Kestrel', 'organization']]);
    assert.deepEqual(another.names, [['Leeds', 'organization'], ['Leeds Kestrel', 'organization'], ['Kestrel', 'organization']], 'another organization inside: read');
    const parts = await alone('Paid the Guild of Canal Lock Keepers today.', [['Canal Lock', 'organization']], [['Guild of Canal', 'organization'], ['Lock Keepers', 'organization']]);
    assert.deepEqual(parts.names, [['Guild of Canal Lock Keepers', 'organization'], ['Canal Lock', 'organization']], 'two parts that meet the seed, joined');
    const place = await alone('The Leeds Crown Court ruled.', [['Leeds', 'city']], [['Leeds Crown Court', 'organization']]);
    assert.deepEqual(place.names, [['Leeds', 'city'], ['Leeds Crown Court', 'organization']]);
    const region = await alone('Moved to Leeds City Region last year.', [['Leeds', 'city']], [['Leeds City Region', 'region']]);
    assert.deepEqual(region.names, [['Leeds', 'city'], ['Leeds City Region', 'region']]);
    const firms = await alone('Paid Banco Ribera y Seguros Almendral today.', [['Banco Ribera', 'organization'], ['Seguros Almendral', 'organization']],
        [['Banco Ribera y Seguros Almendral', 'organization']]);
    assert.deepEqual(firms.names, [['Banco Ribera', 'organization'], ['Seguros Almendral', 'organization']], 'two firms a conjunction alone joins: apart');
    const group = await alone('Paid Kestrel Holdings and its Associated Companies today.', [['Kestrel Holdings', 'organization'], ['Associated Companies', 'organization']],
        [['Kestrel Holdings and its Associated Companies', 'organization']]);
    assert.deepEqual(group.names.map(([name]) => name), ['Kestrel Holdings', 'Kestrel Holdings and its Associated Companies', 'Associated Companies'], 'more than a conjunction: one name');
    const over = await alone('Paid Kestrel Anna Weber Lock today.', [['Kestrel', 'organization'], ['Anna Weber', 'person']], [['Kestrel Anna Weber Lock', 'organization']]);
    assert.deepEqual(over.names, [['Kestrel', 'organization'], ['Anna Weber', 'person']], 'a name over a person\'s reading');
});

// @lesson -- red with the words that the model took for a card left as they stand (alone.ts, cardWords): a shop's name on a statement's line goes out in
// clear, since its reading, with no card's number in it, is dropped; red with what is no name there hidden, a card that is one asked, or a word
// that another reading masks already, whose name the context settled.
test('@lesson words taken for a card with no card\'s number in them are read again by themselves, beside no run: the names read there are names, each at its place, and what is read as none stays; a card\'s number, and a word that another reading masks, are not asked', async () => {
    const line = 'DEBIT CARD PURCHASE ZORVANE LEEDS 12.50';
    const reads: Surfaces = [['ZORVANE', 'organization'], ['LEEDS', 'city']], [card, both] = [['DEBIT CARD', 'card'], ['ZORVANE LEEDS', 'card']] as const;
    const read = await alone(line, [card, both], reads);
    assert.deepEqual([read.names, read.sent, read.count], [[card, both, ...reads].toSorted((a, b) => line.indexOf(a[0]) - line.indexOf(b[0]) || a[0].length - b[0].length), ['DEBIT CARD', 'ZORVANE LEEDS'], { texts: 2, sent: 2 }]);
    assert.deepEqual((await alone(line, [both], reads, undefined, false)).sent, ['ZORVANE LEEDS'], 'where no run is read too');
    const twice = await alone(`${line}\n${line}`, [both], reads);
    assert.deepEqual([twice.sent.length, twice.names.filter(([name]) => name === 'ZORVANE').length], [1, 2], 'one text, asked once, a name at each of its places');
    for (const [text, context, why] of [
        ['PAID BY VISA 4444 TODAY', [['VISA 4444', 'card']], 'a card\'s number'],
        [line, [both, ['ZORVANE LEEDS 12.50', 'organization']], 'held whole by a reading that masks'],
        ['PAID 3.50 TODAY', [['3.50', 'card']], 'of no letter'],
    ] as const) assert.deepEqual((await alone(text, context, [['VISA 4444', 'organization'], ...reads], undefined, false)).sent, [], why);
    // A word that the context read is no part of what is asked, and parts it; so do a line's end and a cell's.
    const three = 'DEBIT ZORVANE LEEDS ZENITH OUTLET  OSTRELLE\tVELDT\nNORRIS 3';
    assert.deepEqual((await alone(three, [[three, 'card'], ['LEEDS', 'city']], reads, undefined, false)).sent, ['DEBIT ZORVANE', 'ZENITH OUTLET', 'OSTRELLE', 'VELDT', 'NORRIS 3']);
    // What the model reads there as no name -- an amount, a card again -- names nothing.
    assert.deepEqual((await alone(line, [both], [['ZORVANE', 'card'], ['LEEDS', 'amount']])).names, [both]);
    // Past the tokens of one text, no reading of the model's: not asked.
    const [within, past] = [380, 420].map((units) => Array.from({ length: 7 }, () => String.fromCharCode(0xfb2d).repeat(units)).join(' ')) as [string, string];
    assert.ok(past.length <= nerDouble().maxChars && modelTokens(past) > MAX_MODEL_TOKENS && modelTokens(within) <= MAX_MODEL_TOKENS, 'the case');
    assert.deepEqual([(await alone(`TO ${within}`, [[within, 'card']], [], undefined, false)).sent, (await alone(`TO ${past}`, [[past, 'card']], [], undefined, false)).sent], [[within], []]);
});

// @lesson -- red with a text asked twice, or the counts left untold (alone.ts, namesAlone): a page's runs that read one text sent once each,
// and a document's later page sending what its cache holds.
test('@lesson each text a run asks is sent once and counted, asked and sent; a document\'s cache answers a text its earlier pages read', async () => {
    const text = 'Paid Kestrel Holdings Group, then Kestrel Holdings Group again.';
    const context: Surfaces = [['Kestrel', 'organization']];
    const reads: Surfaces = [['Kestrel Holdings Group', 'organization']];
    const once = await alone(text, context, reads);
    assert.deepEqual([once.sent, once.count], [['Kestrel Holdings Group'], { texts: 1, sent: 1 }]);
    const cache = new SecondaryCache();
    await alone(text, context, reads, cache);
    const again = await alone(text, context, reads, cache);
    assert.deepEqual([again.sent, again.count, again.names.map(([name]) => name)], [[], { texts: 1, sent: 0 }, ['Kestrel', 'Kestrel Holdings Group', 'Kestrel', 'Kestrel Holdings Group']]);
});

test('a page\'s names are read alone in time linear in its length, a line of names in capitals among them, and one line of many readings', async () => {
    const page = (length: number) => {
        const line = 'Paid the Guild of Canal Lock Keepers, Kestrel Holdings and Leeds.\n' + 'Quarry Lane Kestrel Mills Ltd Harbour Board '.repeat(40) + '\n';
        const text = line.repeat(Math.max(1, Math.floor(length / line.length)));
        return { text, context: readingsOf(text, [['Canal Lock', 'organization'], ['Kestrel', 'organization'], ['Leeds', 'city'], ['Mills Ltd', 'organization']]) };
    };
    const port = model([['Guild of Canal Lock Keepers', 'organization'], ['Kestrel Holdings', 'organization']]);
    const read = ({ text, context }: ReturnType<typeof page>) => namesAlone(port, text, context, new AbortController().signal, undefined, { texts: 0, sent: 0 });
    await assertLinearAwaited('names read alone', read, page, 200_000, 400);
    // One line of a text's whole length, a reading every few words: each reading's line found by halves, never searched for again; and one
    // line of capitalized names, each reading's run stopped once past the span from its other end.
    const line = (unit: string, surface: string) => (length: number) => {
        const text = unit.repeat(Math.max(1, Math.floor(length / unit.length)));
        return { text, context: readingsOf(text, [[surface, 'organization']]) };
    };
    await assertLinearAwaited('one line of many readings', read, line('paid Kestrel, ', 'Kestrel'), 18_000, 400);
    await assertLinearAwaited('one line of capitalized names', read, line('Quarry Lane Kestrel Mills Ltd Harbour Board ', 'Mills Ltd'), 18_000, 400);
});
