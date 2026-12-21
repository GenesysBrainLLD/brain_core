import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardCandidates, detectCards, issuedRange } from './card.ts';
import { luhnValid } from './checksums.ts';

const found = (text: string) => detectCards(text).map((s) => [text.slice(s.start, s.end), s.last4]);

test('a card of each scheme, compact or in groups, gives its last four and nothing else of the number', () => {
    assert.deepEqual(found('My card is 4111 1111 1111 1111.'), [['4111 1111 1111 1111', '1111']]);
    assert.deepEqual(found('mc 5555-5555-5555-4444 ok'), [['5555-5555-5555-4444', '4444']]);
    assert.deepEqual(found('amex 3782 822463 10005'), [['3782 822463 10005', '0005']]);
    assert.deepEqual(found('6011111111111117'), [['6011111111111117', '1117']]);
    assert.deepEqual(found('jcb 3530 1113 3330 0000'), [['3530 1113 3330 0000', '0000']]);
    assert.deepEqual(found('2-series 2223 0031 2200 3222'), [['2223 0031 2200 3222', '3222']]);
    for (const span of detectCards('4111 1111 1111 1111')) {
        assert.deepEqual(Object.keys(span).sort(), ['detector', 'end', 'last4', 'start', 'type'], 'no canonical, no number');
    }
});

test('a Diners Club card of fourteen digits, in its 4-6-4 grouping', () => {
    assert.deepEqual(found('card 3852 000002 3237 ok'), [['3852 000002 3237', '3237']]);
    assert.deepEqual(found('CARD NUMBER 38520000023237'), [['38520000023237', '3237']]);
});

test('a group of something else beside the card does not hide it', () => {
    assert.deepEqual(found('ref 12 4111 1111 1111 1111 2024'), [['4111 1111 1111 1111', '1111']]);
    assert.deepEqual(found('4111 1111 1111 1111 12'), [['4111 1111 1111 1111', '1111']]);
});

test('@lesson no card without Luhn\'s check and an issued range: a German mobile in international form is no Visa', () => {
    // Thirteen digits from 4, a Visa's shape. Luhn refuses nine in ten of them; one that passes is a card to this detector, a rule's value,
    // which goes before any reading of the model over its digits (services/masker/src/pipeline/readings.ts).
    const mobile = '4917612345678';
    assert.equal(issuedRange(mobile), true, 'the shape alone is a Visa');
    assert.deepEqual(detectCards(`+49 176 12345678 and ${mobile}`), [], 'Luhn refuses it');
    assert.equal(detectCards('4915112345678').length, 1, 'one that passes Luhn is a card to this detector');
    for (const text of ['4111 1111 1111 1112', '1234 5678 9012 3456', '9111 1111 1111 1111', '4111 1111-1111 1111', '41111111111111111111']) {
        assert.deepEqual(detectCards(text), [], text);
    }
});

// @lesson -- red with a card's run kept from starting after any minus or plus, or a plus's fifteen digits and fewer read as a phone's
// (card.ts, RUN): a card written signed, or an Amex or a Diners after a plus, stood in clear, in a typed record's text and in prose alike.
test('@lesson a card after a minus no digit precedes, a sign, is read; after a dash that follows a digit, a number\'s separator, the run reads its groups as ever; after a plus, a card of any length -- an Amex\'s fifteen digits, a Diners\' fourteen --, a phone of a card\'s shape and check read as one', () => {
    for (const text of ['-4111111111111111', 'note: -4111111111111111', 'x \u20134111111111111111', 'a-4111111111111111', '+4111111111111111']) {
        assert.deepEqual(found(text), [['4111111111111111', '1111']], text);
    }
    assert.deepEqual(found('4111-1111-1111-1111'), [['4111-1111-1111-1111', '1111']], 'a dash between groups, one card');
    assert.deepEqual([found('+378282246310005'), found('pay +30569309025904 now')], [[['378282246310005', '0005']], [['30569309025904', '5904']]], 'an Amex and a Diners after a plus');
    assert.deepEqual(found('call +4915112345678 now'), [['4915112345678', '5678']], 'a phone of a card\'s shape, Luhn passing: masked as a card');
});

test('a card written with tabs or with dots between its groups, one separator character throughout', () => {
    // Pasted and scanned text carries such cards, one separator character throughout: each is read whole. Two spaces are a table's
    // cells (the lesson below).
    assert.deepEqual(found('Card: 4111  1111 1111 1111 exp 12/27'), []);
    assert.deepEqual(found('Card: 4111.1111.1111.1111'), [['4111.1111.1111.1111', '1111']]);
    assert.deepEqual(found('card\t4111\t1111\t1111\t1111 ok'), [['4111\t1111\t1111\t1111', '1111']]);
    assert.deepEqual(found('No.4111 1111 1111 1111'), [['4111 1111 1111 1111', '1111']]);
    for (const text of ['4111.1111 1111 1111', '4111-1111.1111-1111', '4111 1111-1111 1111']) {
        assert.deepEqual(detectCards(text), [], `${text}: two kinds of separator`);
    }
});

test('@lesson a run of numbers costs at most 19 candidates a group, never every pair of its groups', () => {
    // A list of years or a table is one run of digit groups. A card is at most 19 digits and a group at least one, so
    // no candidate spans more than 19 groups. Every pair would cost a run of G groups G^3: 18,000 characters of "1 "
    // would hold the event loop for minutes, and a caller's deadline could not fire.
    const lengths = new Array<number>(2000).fill(1);
    const candidates = cardCandidates(lengths);
    assert.ok(candidates.length <= 19 * lengths.length, `${candidates.length} candidates for ${lengths.length} groups`);
    assert.ok(candidates.every(([i, j]) => j >= i && j - i < 19));
    assert.deepEqual(cardCandidates([4, 4, 4, 4, 4]).slice(0, 5), [[0, 3], [0, 2], [0, 1], [0, 0], [1, 4]], 'the longest first, never past 19 digits');
    assert.deepEqual(detectCards('1 '.repeat(9000)), []);
    assert.deepEqual(detectCards(`${'2024 '.repeat(3000)}4111 1111 1111 1111`).map((s) => s.last4), ['1111'], 'a card after a long run is found');
});

test('on groups joined by one space or one hyphen it reads what trying every pair of groups read', () => {
    // The search with no bound, as the oracle: every start, every end from the run's last group.
    const everyPair = (text: string) => {
        const out: string[] = [];
        for (const run of text.matchAll(/(?<![\d-])\d+(?:[ -]\d+)*(?![\d])/g)) {
            const groups = [...run[0].matchAll(/\d+/g)].map((g) => ({ start: run.index + g.index, end: run.index + g.index + g[0].length, digits: g[0] }));
            let i = 0;
            while (i < groups.length) {
                let taken = 0;
                for (let j = groups.length - 1; j >= i && taken === 0; j--) {
                    const slice = groups.slice(i, j + 1);
                    const digits = slice.map((g) => g.digits).join('');
                    if (digits.length < 13 || digits.length > 19) continue;
                    if (new Set(slice.slice(1).map((g) => text[g.start - 1])).size > 1) continue;
                    if (!issuedRange(digits) || !luhnValid(digits)) continue;
                    out.push(`${slice[0]!.start}-${slice[slice.length - 1]!.end}`);
                    taken = j - i + 1;
                }
                i += taken > 0 ? taken : 1;
            }
        }
        return out;
    };
    let seed = 0x9e3779b9;
    const next = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return seed; };
    const cards = ['4111111111111111', '5555555555554444', '378282246310005', '6011111111111117', '3530111333300000', '38520000023237'];
    let withCards = 0;
    for (let n = 0; n < 2000; n++) {
        const parts: string[] = [];
        const groups = 1 + (next() % 30);
        for (let g = 0; g < groups; g++) {
            if (next() % 9 === 0) {
                const card = cards[next() % cards.length]!;
                const size = [4, 4, 6, 5][next() % 4]!;
                parts.push(card.match(new RegExp(`.{1,${size}}`, 'g'))!.join(next() % 2 ? ' ' : '-'));
            } else {
                parts.push(String(next() % 10 ** (1 + (next() % 6))));
            }
            parts.push(next() % 7 === 0 ? ' and ' : next() % 2 ? ' ' : '-');
        }
        const text = parts.join('');
        const ours = detectCards(text).map((s) => `${s.start}-${s.end}`);
        assert.deepEqual(ours, everyPair(text), text);
        if (ours.length > 0) withCards++;
    }
    assert.ok(withCards > 200, `${withCards} texts with a card: the comparison is not vacuous`);
});

test('a card joined by a no-break, figure, thin or narrow no-break space or an en dash', () => {
    // Pasted web pages and statements join a card's groups with these spaces and dashes, not the ASCII space and hyphen alone: each
    // card is read whole. A spaced hyphen or en dash is three characters, a table's cells (the lesson below).
    for (const sep of ['\u00a0', '\u2007', '\u2009', '\u202f', '\u2013']) {
        const card = ['4111', '1111', '1111', '1111'].join(sep);
        assert.deepEqual(found(`Card number: ${card}, expiry 12/27.`), [[card, '1111']], JSON.stringify(sep));
    }
    assert.deepEqual(detectCards('4111\u00a01111-1111 1111'), [], 'a space and a dash: two kinds of separator');
});

test('@lesson a card\'s groups are joined by one separator character, the same between every two groups: two spaces or a spaced hyphen are a table\'s cells', () => {
    // A client's text joins a table's cells with runs of spaces, and a card read over them would join two cells.
    const cards = (text: string) => detectCards(text).map((s) => text.slice(s.start, s.end));
    const nbsp = String.fromCodePoint(0xa0);
    for (const card of ['4111 1111 1111 1111', '4111-1111-1111-1111', '4111.1111.1111.1111', '4111\t1111\t1111\t1111', `4111${nbsp}1111${nbsp}1111${nbsp}1111`, '4111111111111111']) {
        assert.deepEqual(cards(`Card ${card} ok`), [card], JSON.stringify(card));
    }
    for (const cells of ['4111  1111 1111 1111', '4111 - 1111 - 1111 - 1111', '4111 1111-1111 1111', `4111${nbsp}1111 1111 1111`, '4111 \t1111 1111 1111']) {
        assert.deepEqual(cards(`Card ${cells} ok`), [], JSON.stringify(cells));
    }
});
