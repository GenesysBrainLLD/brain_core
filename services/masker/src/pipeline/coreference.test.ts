import { test } from 'node:test';
import assert from 'node:assert/strict';
import { corefer, fullNames, personForm } from './coreference.ts';
import { nameWords } from '../tags/mentionLookup.ts';
import { canonicalName } from '../tags/normalize.ts';
import { Units } from '../../../../packages/identity-classes/src/paced.ts';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import { fullNamesApartWork } from '../tags/vetoes.ts';
import { COMMON_FIRST_NAMES } from '../detectors/words.ts';
import { Prng } from '../testing/corpus/prng.ts';

const person = (surface: string) => canonicalName(surface, 'PERSON');
/** The canonicals the mentions of a text take, in its order, from their surfaces as the NER and the propagation gave them. */
const take = (surfaces: readonly string[]) => corefer(surfaces.map(person)).canonicals;

test('@lesson a first name or a surname after the full name takes its identity, one answer for every writing', () => {
    assert.deepEqual(take(['Alice Walker', 'Robert Stone', 'Alice', 'Robert']), ['alice walker', 'robert stone', 'alice walker', 'robert stone']);
    assert.deepEqual(take(['Alice Walker', 'Walker', 'Walker']), ['alice walker', 'alice walker', 'alice walker']);
});

test('@lesson a partial name keeps its own identity where its page named its part before the full name, at every writing and in every form: a person a page names by a part before it names anyone in full is not known to be that one', () => {
    // A father named by his surname, then his daughter in full: the surname is his.
    const r = corefer(['Mr Whitfield', 'Dana Whitfield', 'Mr Whitfield'].map(person));
    assert.deepEqual(r.canonicals, ['mr whitfield', 'dana whitfield', 'mr whitfield']);
    assert.deepEqual(r.counts, { linked: 0, ambiguous: 0, unresolved: 0, later: 2, vetoed: 0 });
    // The control: the full name first, every writing after it linked.
    assert.deepEqual(take(['Dana Whitfield', 'Mr Whitfield', 'Mr Whitfield']), ['dana whitfield', 'dana whitfield', 'dana whitfield']);
    // His surname written again in another form, without the title or with an initial: the page named that surname before her, so his.
    assert.deepEqual(take(['Mr Whitfield', 'Dana Whitfield', 'Whitfield']), ['mr whitfield', 'dana whitfield', 'whitfield']);
    assert.deepEqual(take(['D. Whitfield', 'Dana Whitfield', 'Whitfield']), ['d whitfield', 'dana whitfield', 'whitfield']);
    assert.deepEqual(take(['Dana Whitfield', 'Mr Whitfield', 'Whitfield']), ['dana whitfield', 'dana whitfield', 'dana whitfield'], 'the control');
    // A first name the same way.
    assert.deepEqual(take(['Dana', 'Dana Whitfield']), ['dana', 'dana whitfield']);
});

test('@lesson an initial and a surname keeps its own identity where its page named that surname before the full name, titled or bare, in both orders', () => {
    // The father by title, his daughter in full, then the father by his initial: the surname was named first, so the initial is his.
    const r = corefer(['Mr Hart', 'Elena Hart', 'E. Hart'].map(person));
    assert.deepEqual(r.canonicals, ['mr hart', 'elena hart', 'e hart']);
    assert.deepEqual(r.counts, { linked: 0, ambiguous: 0, unresolved: 0, later: 2, vetoed: 0 });
    assert.deepEqual(take(['Hart', 'Elena Hart', 'E. Hart']), ['hart', 'elena hart', 'e hart'], 'the surname bare');
    // The other order, the initial first and the title last: both keep their own.
    assert.deepEqual(take(['E. Hart', 'Elena Hart', 'Mr Hart']), ['e hart', 'elena hart', 'mr hart']);
    // The control: the full name first, the initial after it linked though the title stands between.
    assert.deepEqual(take(['Elena Hart', 'Mr Hart', 'E. Hart']), ['elena hart', 'elena hart', 'elena hart']);
});

test('@lesson a partial name keeps its own identity where its join with its page\'s one full name is forbidden, counted vetoed, and never takes another', () => {
    const forbids = (partial: string, full: string) => partial === 'merton' && full === 'alice merton';
    const r = corefer(['Alice Merton', 'Merton', 'Walker', 'Dana Walker', 'Walker'].map(person), forbids);
    assert.deepEqual(r.canonicals, ['alice merton', 'merton', 'walker', 'dana walker', 'walker']);
    assert.deepEqual(r.counts, { linked: 0, ambiguous: 0, unresolved: 0, later: 2, vetoed: 1 });
    // The control: the same page with no veto, the surname linked.
    assert.deepEqual(take(['Alice Merton', 'Merton']), ['alice merton', 'alice merton']);
    // Two full names of the surname, one forbidden: still ambiguous, no link the veto would leave to the other.
    assert.deepEqual(corefer(['Alice Merton', 'Bruno Merton', 'Merton'].map(person), forbids).canonicals, ['alice merton', 'bruno merton', 'merton']);
});

test('@lesson two persons\' full names with no word in common take no one identity through the page\'s coreference, a span over both or a partial name read as either\'s, whichever the page names first', () => {
    // A partial name the page links to a full name is one word, which is no full name, or an initial and a surname, which holds the full
    // name's surname: no identity holds two such names.
    const [span, partials] = ['Ivara Neld Osten Vark', ['I. Vark', 'Vark', 'O. Vark', 'Neld', 'I. Neld']];
    const orders = [['Ivara Neld', 'Osten Vark'], ['Osten Vark', 'Ivara Neld']].flatMap((two) => [[span, ...two, ...partials], [...two, span, ...partials]]);
    for (const order of orders) {
        const canonicals = order.map(person);
        const taken = corefer(canonicals).canonicals;
        const held = new Map<string, string[]>();
        taken.forEach((c, i) => held.set(c, [...(held.get(c) ?? []), canonicals[i]!]));
        for (const [identity, names] of held) for (const a of names) for (const b of names) assert.equal(whole(fullNamesApartWork(a, b, new Units())), false, `${identity}: ${a}, ${b}`);
        assert.notEqual(taken[order.indexOf('Ivara Neld')], taken[order.indexOf('Osten Vark')], 'the two their own');
        assert.ok(new Set(taken).size < taken.length, 'the control: partial names linked');
    }
});

test('two candidates is ambiguous, wherever the second stands: the mention keeps its own identity, counted, and the other reading is not tried', () => {
    const r = corefer(['Alice Walker', 'Alice Stone', 'Alice'].map(person));
    assert.deepEqual(r.canonicals, ['alice walker', 'alice stone', 'alice']);
    assert.deepEqual(r.counts, { linked: 0, ambiguous: 1, unresolved: 0, later: 0, vetoed: 0 });
    assert.deepEqual(take(['Alice Walker', 'Alice', 'Alice Stone']), ['alice walker', 'alice', 'alice stone'], 'the second full name after it');
    // "Grace" names the first name of two and the surname of one: ambiguous as a first name, not read as a surname.
    assert.deepEqual(take(['Grace Walker', 'Grace Lee', 'John Grace', 'Grace']), ['grace walker', 'grace lee', 'john grace', 'grace']);
});

test('a titled surname is read as a surname, and an initial with a surname as a full name with that initial', () => {
    assert.deepEqual(take(['Alice Walker', 'Mrs. Walker']), ['alice walker', 'alice walker']);
    assert.deepEqual(take(['Alice Walker', 'Mr Walker']), ['alice walker', 'alice walker']);
    assert.deepEqual(take(['John Smith', 'J. Smith']), ['john smith', 'john smith']);
    assert.deepEqual(take(['John Smith', 'MR J SMITH']), ['john smith', 'john smith']);
    // Two of that initial and surname: ambiguous.
    assert.deepEqual(take(['John Smith', 'Jane Smith', 'J. Smith']), ['john smith', 'jane smith', 'j smith']);
    // A titled first name is no surname: "Mr. Alice" takes nothing.
    assert.deepEqual(take(['Alice Walker', 'Mr. Alice']), ['alice walker', 'mr alice']);
});

test('@lesson a bare word is read one way: a common first name as a first name, any other word as a surname, so that a word standing before a surname is no first name', () => {
    assert.deepEqual(take(['Grace Walker', 'John Grace', 'Grace']), ['grace walker', 'john grace', 'grace walker']);
    assert.deepEqual(take(['Stone Phillips', 'Bob Stone', 'Stone']), ['stone phillips', 'bob stone', 'bob stone']);
    // An office before a surname, then the office alone: no one's first name, so its own identity; and a common first name is read as
    // a first name alone, where a full name holds it as its surname too.
    const r = corefer(['Warden Quennick', 'Warden'].map(person));
    assert.deepEqual([r.canonicals, r.counts.unresolved], [['warden quennick', 'warden'], 1]);
    assert.deepEqual(take(['Marlow Grace', 'Grace']), ['marlow grace', 'grace']);
});

test('an inverted name, a title before a full name and a suffix are the same full name by the canonical, not by the coreference', () => {
    assert.deepEqual(take(['Walker, Alice', 'Dr. Alice Walker', 'Alice']), ['alice walker', 'alice walker', 'alice walker']);
    assert.equal(personForm(person('John Smith Jr.')).kind, 'full');
    assert.deepEqual(take(['John Smith Jr.', 'Smith']), ['john smith jr', 'john smith jr']);
});

test('the canonical is not idempotent, and the components are read without canonicalizing it again', () => {
    // "MR TOM JONES" keeps its title (three capitals read as an initial), "mr tom jones"; canonicalized again it would be "tom jones",
    // another identity, which no full name of the write is.
    const live = person('MR TOM JONES');
    assert.equal(live, 'mr tom jones');
    assert.notEqual(canonicalName(live, 'PERSON'), live, 'not idempotent');
    assert.deepEqual(nameWords(live), ['tom', 'jones']);
    assert.deepEqual(personForm(live), { kind: 'full', first: 'tom', surname: 'jones' });
    assert.deepEqual(take(['MR TOM JONES', 'Jones']), ['mr tom jones', 'mr tom jones']);
});

test('the full names are one per canonical; a full name keeps its own, and a partial name of none its own', () => {
    assert.deepEqual(fullNames(['alice walker', 'alice walker', 'walker', 'j smith']), ['alice walker']);
    assert.deepEqual(corefer(['stone']), { canonicals: ['stone'], open: [true], counts: { linked: 0, ambiguous: 0, unresolved: 1, later: 0, vetoed: 0 } });
    assert.deepEqual(corefer(['alice walker']), { canonicals: ['alice walker'], open: [false], counts: { linked: 0, ambiguous: 0, unresolved: 0, later: 0, vetoed: 0 } });
});

test('a mention resolves as a direct reading of the write\'s full names does, each read for each mention: on random mentions', () => {
    // The direct reading: what the index of the full names and the parts first named must answer, whatever a text names. The index is
    // the cost alone (pipeline/cost.test.ts).
    function direct(mentions: readonly string[], i: number): { outcome: string; target?: string } {
        const canonical = mentions[i]!;
        const form = personForm(canonical);
        if (form.kind === 'full' || form.kind === 'none') return { outcome: 'full' };
        const names = fullNames(mentions).map((e) => ({ e, form: personForm(e) as Extract<ReturnType<typeof personForm>, { kind: 'full' }> }));
        const found = form.kind === 'initial' ? names.filter((n) => n.form.surname === form.surname && n.form.first.startsWith(form.initial))
            : !form.titled && COMMON_FIRST_NAMES.has(form.word) ? names.filter((n) => n.form.first === form.word) : names.filter((n) => n.form.surname === form.word);
        if (found.length > 1) return { outcome: 'ambiguous' };
        if (found.length === 0) return { outcome: 'unresolved' };
        const target = found[0]!.e;
        // The first mention that names the part this one is read by: an initial and a surname by that pair alone; a surname by a word read
        // as a surname or by an initial with it; a first name by a word read as a first name.
        const readAsFirst = (f: { titled: boolean; word: string }) => !f.titled && COMMON_FIRST_NAMES.has(f.word);
        const named = (c: string): boolean => {
            const f = personForm(c);
            if (form.kind === 'initial') return f.kind === 'initial' && f.initial === form.initial && f.surname === form.surname;
            if (readAsFirst(form)) return f.kind === 'word' && readAsFirst(f) && f.word === form.word;
            return (f.kind === 'word' && !readAsFirst(f) && f.word === form.word) || (f.kind === 'initial' && f.surname === form.word);
        };
        const first = mentions.findIndex(named);
        return mentions.indexOf(target) < first ? { outcome: 'linked', target } : { outcome: 'later' };
    }
    const prng = new Prng('the coreference against a direct reading');
    const pick = <T>(list: readonly T[]) => list[prng.next() % list.length]!;
    const firsts = ['alice', 'bob', 'grace', 'john', 'j', 'a', 'mary ann', '\u{1d41b}ob', '\u{1d41b}', 'émile', 'e'];
    const lasts = ['walker', 'stone', 'grace', 'john', 'smith jr', 'de la cruz', 'alice'];
    const titles = ['', '', '', 'mrs ', 'dr '];
    const mention = () => {
        const kind = prng.next() % 4;
        if (kind === 0) return `${pick(titles)}${pick(firsts)} ${pick(lasts)}`;
        if (kind === 1) return `${pick(titles)}${pick(lasts)}`;
        if (kind === 2) return pick(firsts);
        return `${pick(firsts)} ${pick(firsts)} ${pick(lasts)}`;
    };
    const outcomes = new Set<string>();
    for (let round = 0; round < 2_000; round++) {
        const mentions = Array.from({ length: 1 + (prng.next() % 7) }, mention);
        const got = corefer(mentions);
        const expected = mentions.map((_, i) => direct(mentions, i));
        expected.forEach((e) => outcomes.add(e.outcome));
        assert.deepEqual(got.canonicals, expected.map((e, i) => e.target ?? mentions[i]), JSON.stringify(mentions));
        const count = (o: string) => expected.filter((e) => e.outcome === o).length;
        assert.deepEqual(got.counts, { linked: count('linked'), ambiguous: count('ambiguous'), unresolved: count('unresolved'), later: count('later'), vetoed: 0 }, JSON.stringify(mentions));
    }
    assert.deepEqual([...outcomes].sort(), ['ambiguous', 'full', 'later', 'linked', 'unresolved'], 'the comparison reads every outcome');
});
