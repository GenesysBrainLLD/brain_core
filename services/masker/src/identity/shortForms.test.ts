// The short forms and the names each may stand for (shortForms.ts), on invented documents read as the step reads them: each condition on
// its own lesson -- a surname, a given name, an initial with a surname, a run of a longer name's units, a title of any language, a name of a
// script that writes no space between words, a suffix kept; the names a short form may stand for, the names that write it, its other
// writings, its initials; two at least; the relation read on no type --, and its work, paced by the nodes, units and names it reads. What
// the classes make of them is classes.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import { Units, paced } from '../../../../packages/identity-classes/src/paced.ts';
import type { NameType } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { nodeViews } from './nodes.ts';
import type { RebuiltPage } from './pages.ts';
import { PROPOSAL_QUESTION_UNITS } from './proposals.ts';
import { shortFormsWork } from './shortForms.ts';

const P = 'PERSON';
const O = 'ORGANIZATION';

/** A document's page: its text and its names, each a form standing where it is written, of the type read there. */
type Part = string | readonly [string, NameType];

const idOf = (form: string, type: NameType) => identify(TEST_KEYS, type, canonicalName(form, type)).id;

/** Documents of one page each, read as the step reads them: their views, canonicals and each node's first form. */
async function readingOf(documents: ReadonlyArray<readonly Part[]>) {
    const canonicals = new Map<string, string>();
    const formOf = new Map<string, string>();
    const pages = documents.map((parts, d): RebuiltPage => {
        const document = `doc_${String(d).padStart(32, '0')}`;
        let text = '';
        const mentions: Array<RebuiltPage['mentions'][number]> = [];
        const surfaces = new Map<string, string[]>();
        for (const part of parts) {
            if (typeof part === 'string') { text += part; continue; }
            const [form, type] = part;
            const id = idOf(form, type);
            canonicals.set(id, canonicalName(form, type));
            formOf.set(id, formOf.get(id) ?? form);
            mentions.push({ id, document, page: 1, start: text.length, end: text.length + form.length, surface: form, detected: type });
            surfaces.set(id, [...new Set([...(surfaces.get(id) ?? []), form])]);
            text += form;
        }
        return { document, version: 1, page: 1, write: String(d % 10).repeat(16), text, passages: [{ ordinal: 1, start: 0, end: text.length }], mentions, surfaces,
            short: new Map(), proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
    });
    const views = await nodeViews(pages);
    const ids = [...views.keys()];
    return { views, canonicals, formOf, forms: whole(shortFormsWork(views, canonicals, ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b] as const)))) };
}

/**
 * Each short form's names, every pair of the documents' names read as the judge's accepting it, as `form: names` by their first forms, in
 * order, as the classes read them on the types the documents read: a person's among persons, two at the least.
 */
async function namesOf(documents: ReadonlyArray<readonly Part[]>): Promise<string[]> {
    const r = await readingOf(documents);
    const typeOf = (id: string) => r.views.get(id)?.type;
    return r.forms.filter((f) => typeOf(f.id) === P).map((f) => [f.id, f.names.filter((n) => typeOf(n) === P)] as const)
        .filter(([, names]) => names.length >= 2).map(([id, names]) => `${r.formOf.get(id)}: ${names.map((n) => r.formOf.get(n)).sort().join(', ')}`).sort();
}

test('@lesson a surname written alone may stand for each person\'s name that writes it, its other short forms and its initials with it, a body read by no person\'s', async () => {
    // @lesson -- red with a holder read on no type: the Villaseca Holdings, a body, is one of the surname's persons; red with a short form's
    // other writings unread: "Mrs Villaseca" and "R. Villaseca", two persons it may be, are none of its. "R. Villaseca" is no one's short
    // form here: no whole name writes an R before the surname.
    assert.deepEqual(await namesOf([['Both ', ['Tadeo Villaseca', P], ' and ', ['Teodora Villaseca', P], ' came; ', ['Villaseca', P], ' spoke first.'],
        ['Then ', ['Mrs Villaseca', P], ' and ', ['R. Villaseca', P], ' wrote to ', ['Villaseca Holdings', O], ' and ', ['Ramona Ruiz', P], '.']]), [
        'Mrs Villaseca: R. Villaseca, Tadeo Villaseca, Teodora Villaseca, Villaseca',
        'Tadeo Villaseca: Mrs Villaseca, R. Villaseca, Teodora Villaseca, Villaseca',
        'Teodora Villaseca: Mrs Villaseca, R. Villaseca, Tadeo Villaseca, Villaseca',
        'Villaseca: Mrs Villaseca, R. Villaseca, Tadeo Villaseca, Teodora Villaseca',
    ], 'a whole name too, past its first unit, which no list tells from a title: the judge reads it apart from the other\'s');
});

test('@lesson a given name written alone is a short form as a surname is', async () => {
    // @lesson -- red with a short form read only as a surname: "John" alone, a common given name, may stand for neither John.
    assert.deepEqual(await namesOf([['Both ', ['John Villaseca', P], ' and ', ['John Ruiz', P], ' came; ', ['John', P], ' spoke first.']]),
        ['John: John Ruiz, John Villaseca']);
});

test('@lesson an initial with a surname may stand for a whole name writing the surname after a word opening with the initial, and for its own other writings', async () => {
    // @lesson -- red with an initial and a surname read as no short form; red with its persons every whole name of its surname: Ramona,
    // whose name no T opens, is one of them.
    assert.deepEqual(await namesOf([['Both ', ['Tadeo Villaseca', P], ', ', ['Teodora Villaseca', P], ' and ', ['Ramona Villaseca', P], ' came; ',
        ['T. Villaseca', P], ' spoke, then ', ['Dr T. Villaseca', P], '.']]).then((all) => all.filter((line) => /^(Dr )?T\. /u.test(line))), [
        'Dr T. Villaseca: T. Villaseca, Tadeo Villaseca, Teodora Villaseca',
        'T. Villaseca: Dr T. Villaseca, Tadeo Villaseca, Teodora Villaseca',
    ]);
});

test('@lesson a run of a longer whole name\'s words is a short form of it, a surname of two words written alone; a whole name no longer one holds is none', async () => {
    // @lesson -- red with a short form read by one word at most: "da Silva" and "Garcia Marquez", each written alone for two persons, are
    // whole names of their own, and the classes give them by the margin; red with a run held by none read as short: a name's own writings
    // stand for one another.
    assert.deepEqual(await namesOf([['Both ', ['Maria da Silva', P], ' and ', ['Joao da Silva', P], ' came; ', ['da Silva', P], ' spoke. Then ',
        ['Gabriel Garcia Marquez', P], ' and ', ['Eligio Garcia Marquez', P], ' wrote; ', ['Garcia Marquez', P], ' signed. ', ['Ruben Castillejo', P], '.']]), [
        'Garcia Marquez: Eligio Garcia Marquez, Gabriel Garcia Marquez',
        'da Silva: Joao da Silva, Maria da Silva',
    ]);
    assert.deepEqual(await namesOf([['Then ', ['da Silva', P], ' and ', ['Ruben Castillejo', P], ' wrote.']]), [], 'a name of two words no longer name holds: no short form');
    assert.deepEqual(await namesOf([['Then ', ['da Silva', P], ', ', ['Mr da Silva', P], ' and ', ['Dr da Silva', P], ' wrote.']]), ['da Silva: Dr da Silva, Mr da Silva'],
        'a title of no list is a unit: the name of two words a run ending each titled writing');
});

test('@lesson a short form of one person\'s name alone is none the classes read, and an initial with a surname holds no word: a letter alone is no short form of it', async () => {
    // @lesson -- red with a short form listed beside its one name: one the classes can never read as two persons'; red with a short form
    // holding its words: "R", a letter alone, would stand for R. Villaseca and R. Ruiz.
    assert.deepEqual((await readingOf([['The letter of ', ['Marisol Quintanar', P], ' came; ', ['Quintanar', P], ' signed it.']])).forms, [],
        'each of the two may stand for the other alone: none listed');
    assert.deepEqual(await namesOf([['Both ', ['R. Villaseca', P], ' and ', ['R. Ruiz', P], ' came; ', ['R', P], ' spoke.']]), []);
});

test('@lesson a title of any language and no list before a surname is read as a short form of the persons it may stand for: a leading unit no such name writes left out, never an initial', async () => {
    // @lesson -- red with a short form read only as its units stand: "Herr Behr", "Señor Serrano", "Monsieur Laurent", a run no longer name
    // holds, stand for no one, and the classes give each by the margin; red with initials left out: "R. Neris" stands for both Nerises, whose
    // names no R opens; red with a unit left out that the other name writes: "Anton Behr" stands for "Herr Anton Behr".
    for (const [title, a, b] of [['Herr Behr', 'Ludwig Behr', 'Anton Behr'], ['Se\u00F1or Serrano', 'Manuel Serrano', 'Marcos Serrano'],
        ['Monsieur Laurent', 'Emile Laurent', 'Hugo Laurent'], ['Mr Neris', 'Alma Neris', 'Alan Neris']] as const) {
        const all = await namesOf([['Both ', [a, P], ' and ', [b, P], ' came; ', [title, P], ' spoke.']]);
        assert.ok(all.includes(`${title}: ${[a, b].sort().join(', ')}`), `${title}: ${all.join('; ')}`);
    }
    const initial = await namesOf([['Both ', ['Alma Neris', P], ' and ', ['Alan Neris', P], ' came; ', ['R. Neris', P], ' spoke.']]);
    assert.ok(!initial.some((line) => line.startsWith('R. Neris:')), `an initial no name opens: ${initial.join('; ')}`);
    assert.deepEqual(await namesOf([['Both ', ['Herr Anton Behr', P], ' and ', ['Anton Behr', P], ' came.']]), [], 'a unit the other writes: no title of it');
    const titled = await namesOf([['Both ', ['Alma Neris', P], ' and ', ['Herr Alan Neris', P], ' came; ', ['Herr Neris', P], ' spoke.']]);
    assert.ok(!titled.some((line) => line.startsWith('Herr Neris:')), `a name that writes the unit left out is none of its names: ${titled.join('; ')}`);
});

test('@lesson a surname of a script that writes no space between words, written alone, is a short form of the names it opens, written with or without a space, its letters each a unit', async () => {
    // @lesson -- red with a word of such a script read whole: the surname alone is no word of a name written whole, and the classes give it
    // by the margin to one of the two persons it opens.
    for (const [short, a, b] of [['\u8d75', '\u8d75\u84c9', '\u8d75\u5cf0'], ['\u8d75', '\u8d75 \u84c9', '\u8d75 \u5cf0'], ['\u5c71\u5d0e', '\u5c71\u5d0e\u52dd', '\u5c71\u5d0e\u7fd4'],
        ['\uae40', '\uae40\ud558\ub298', '\uae40\ub3c4\uc724']] as const) {
        assert.deepEqual(await namesOf([[[a, P], ', ', [b, P], ', ', [short, P], '.']]), [`${short}: ${[a, b].sort().join(', ')}`], short);
    }
    assert.deepEqual(await namesOf([[['\u8d75\u84c9', P], ' and ', ['\u738b\u5cf0', P], '.']]), [], 'the control: two whole names, none the other\'s');
});

test('@lesson a suffix after a surname is a unit kept: a name written with it stands for the names that write it, not for one without', async () => {
    // @lesson -- red with the units after a surname left out as the leading ones are: "Parker Jr." stands for the father's name too.
    assert.deepEqual(await namesOf([['Both ', ['Ian Parker Jr.', P], ' and ', ['Ian Parker Sr.', P], ' came; ', ['Parker Jr.', P], ' spoke.']]), []);
    assert.deepEqual(await namesOf([['Both ', ['Ian Parker Jr.', P], ' and ', ['Ian Parker Sr.', P], ' came; ', ['Parker', P], ' spoke.']]),
        ['Parker: Ian Parker Jr., Ian Parker Sr.'], 'the control: the surname alone stands for both');
});

test('@lesson the relation reads no type: a name read as an organization stands among a surname\'s names, for the classes to read on theirs', async () => {
    // @lesson -- red with the relation read on the types the step reads: an operation that makes Alan Neris, read as an organization, a
    // person reads the surname with Alma's name alone, and the classes give it to her (classes.test.ts).
    const r = await readingOf([['Both ', ['Alma Neris', P], ' and ', ['Alan Neris', O], ' came; ', ['Neris', P], ' spoke.']]);
    assert.deepEqual(r.forms.map((f) => `${r.formOf.get(f.id)}: ${f.names.map((n) => r.formOf.get(n)).sort().join(', ')}`).sort(),
        ['Alan Neris: Alma Neris, Neris', 'Alma Neris: Alan Neris, Neris', 'Neris: Alan Neris, Alma Neris']);
});

// @lesson -- red with a name's opening runs unheld: "Alan Miles" stands for neither longer name; red with initials read where a word follows
// one: "A. Peter Neris", a run of the two titled names, stands for neither; red with an initial read as one code unit: a letter outside the
// basic plane, written alone before a surname, stands for no name it opens.
test('@lesson a run that opens a longer name is a short form of it as one that ends it is, a run that holds a word after an initial too, an initial outside the basic plane read whole', async () => {
    assert.deepEqual(await namesOf([['Both ', ['Alan Miles Preston', P], ' and ', ['Alan Miles Fraser', P], ' came; ', ['Alan Miles', P], ' spoke.']])
        .then((all) => all.filter((line) => line.startsWith('Alan Miles:'))), ['Alan Miles: Alan Miles Fraser, Alan Miles Preston']);
    assert.deepEqual(await namesOf([['Both ', ['Dr A. Peter Neris', P], ' and ', ['Prof A. Peter Neris', P], ' came; ', ['A. Peter Neris', P], ' spoke.']])
        .then((all) => all.filter((line) => line.startsWith('A. Peter Neris:'))), ['A. Peter Neris: Dr A. Peter Neris, Prof A. Peter Neris']);
    const [d, e] = ['\uD801\uDC00', '\uD801\uDC01'];
    assert.deepEqual(await namesOf([['Both ', [`${d}lma Neris`, P], ' and ', [`${d}var Neris`, P], ' came; ', [`${d}. Neris`, P], ' spoke, not ', [`${e}lan Neris`, P], '.']])
        .then((all) => all.filter((line) => line.startsWith(`${d}. Neris:`))), [`${d}. Neris: ${[`${d}lma Neris`, `${d}var Neris`].sort().join(', ')}`]);
});

test('@lesson its work paces by the nodes, the words and the names it reads: a surname of 400 persons and its short forms yield in a slice', async () => {
    // @lesson -- red with the names read counted as nothing: 400 persons' names of each of its short forms read in one stretch.
    const names = Array.from({ length: 400 }, (_, i) => [`${['Kalo', 'Mire', 'Rune', 'Tova'][i % 4]}${'abcdefghijklmnopqrstuvwxy'[Math.floor(i / 16)]}${'abcdefghijklmnop'[i % 16]} Villaseca`, P] as const);
    const r = await readingOf([[...names.flatMap((n) => [n, ', ']), ['Villaseca', P], ', ', ['Mr Villaseca', P], ' spoke.']]);
    const [short, titled] = [idOf('Villaseca', P), idOf('Mr Villaseca', P)];
    const accepted = [[short, titled] as const, ...names.flatMap(([n]) => [[short, idOf(n, P)] as const, [titled, idOf(n, P)] as const])];
    let paces = 0;
    const forms = await paced(shortFormsWork(r.views, r.canonicals, accepted, new Units()), async () => { paces += 1; });
    assert.deepEqual(forms.filter((f) => f.names.length === 401).map((f) => f.id).sort(), [short, titled].sort(), 'the control: two short forms of 401 names each');
    assert.equal(forms.length, 402, 'the control: and each person\'s name of the two');
    assert.equal(paces, 22);
});

test('@lesson a run keeps a generational suffix, and initials are read all: "John Smith Jr." is no run of Mary John Smith, "J. R. Smith" no initial of Jane Smith', async () => {
    // @lesson -- red with the runs read by the words of a first name and a surname: the son's name is a short form of another person's;
    // red with the first initial alone read: "J. R. Smith" may stand for Jane Smith.
    const son = await namesOf([['Then ', ['Mary John Smith', P], ' and ', ['Peter John Smith', P], ' met ', ['John Smith Jr.', P], '.']]);
    assert.ok(!son.some((line) => line.startsWith('John Smith Jr.:')), `the son's name stands for neither: ${son.join('; ')}`);
    assert.ok((await namesOf([['Then ', ['Mary John Smith', P], ' and ', ['Peter John Smith', P], ' met ', ['John Smith', P], '.']]))
        .includes('John Smith: Mary John Smith, Peter John Smith'), 'the control: written with no suffix, a run of both');
    assert.ok((await namesOf([['Then ', ['John Robert Smith', P], ', ', ['Jane Smith', P], ' and ', ['Jim Ray Smith', P], ' met ', ['J. R. Smith', P], '.']]))
        .includes('J. R. Smith: Jim Ray Smith, John Robert Smith'));
});

test('@lesson a whole name\'s runs are read a unit a code unit: a name of 340 words yields as the length of its runs asks', async () => {
    // @lesson -- red with a run counted as one unit: the runs of a long name, their code units growing as its words' square, read in one
    // stretch.
    const long = Array.from({ length: 340 }, (_, i) => `W${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]}`).join(' ');
    const r = await readingOf([[[long, P], ' and ', ['Wab', P], ' wrote.']]);
    let paces = 0;
    await paced(shortFormsWork(r.views, r.canonicals, [[idOf('Wab', P), idOf(long, P)]], new Units()), async () => { paces += 1; });
    assert.equal(paces, 401);
});
