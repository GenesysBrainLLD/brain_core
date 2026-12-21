// A name's keys (names.ts) on invented documents, each read as the step reads it -- its nodes' views and each node's shape -- and
// published for the classes given: what a question reaches by the keys it sends. A person's surname with its initials, never a word the
// name does not say is its surname; a body's letters where every form writes them, its long name's where a document defines them so and
// the two are one class, never a long name's initials; a key two classes hold, none; and every class CLASS_KEYS keys, those its names
// give first, the rest keys no question sends, whatever its names write.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ENTITY_ANCHORS, NAME_KEYS_MOST, type NameKeyRow } from '../../../../packages/masker-wire/src/index.ts';
import type { NameType } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { definitionsOf } from './documents.ts';
import { PACE_UNITS, Units } from '../../../../packages/identity-classes/src/paced.ts';
import { CLASS_KEYS, askedText, nameKey, ownText, publishedNames, publishedTexts, shapeOf, shapeWork } from './names.ts';
import { nodeViews } from './nodes.ts';
import { assertLinear } from '../testing/cost.ts';
import type { RebuiltPage } from './pages.ts';
import { PROPOSAL_QUESTION_UNITS } from './proposals.ts';

const [P, O, L] = ['PERSON', 'ORGANIZATION', 'LOCATION'] as const;

/** A name a document writes: its form, its type, and the class it is published in, by number. */
type Name = readonly [form: string, type: NameType, cls: number];

/** A published generation of documents, each its text and the names written in it: its rows, and each node's class by its id. */
type Generation = {
    readonly at: number; readonly names: readonly NameKeyRow[]; readonly classOf: ReadonlyMap<string, number>; readonly definitions: ReadonlyArray<readonly [string, string]>;
};

const idOf = (form: string, type: NameType) => identify(TEST_KEYS, type, canonicalName(form, type)).id;

/** The documents read and published as the step does at generation `at`, each node in the class its names give it, its least id its root. */
async function generation(documents: ReadonlyArray<readonly [string, readonly Name[]]>, at = 1): Promise<Generation> {
    const classOf = new Map<string, number>();
    const canonicals = new Map<string, string>();
    const pages: RebuiltPage[] = documents.map(([text, names], d) => {
        const document = `doc_${String(d).padStart(32, '0')}`;
        const mentions: Array<RebuiltPage['mentions'][number]> = [];
        const surfaces = new Map<string, string[]>();
        for (const [form, type, cls] of names) {
            const id = idOf(form, type);
            classOf.set(id, cls);
            canonicals.set(id, canonicalName(form, type));
            surfaces.set(id, [...new Set([...(surfaces.get(id) ?? []), form])]);
            for (let at = text.indexOf(form); at >= 0; at = text.indexOf(form, at + form.length)) {
                mentions.push({ id, document, page: 1, start: at, end: at + form.length, surface: form, detected: type });
            }
        }
        mentions.sort((x, y) => x.start - y.start);
        return { document, version: 1, page: 1, write: String(d % 10).repeat(16), text, passages: [{ ordinal: 1, start: 0, end: text.length }], mentions, surfaces, short: new Map(),
            proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
    });
    const views = await nodeViews(pages);
    const shapes = new Map([...views.values()].map((v) => [v.id, shapeOf(canonicals.get(v.id)!, v.type, v.forms)] as const));
    const definitions = await definitionsOf(pages, views, canonicals, (node) => shapes.get(node) === 1);
    const roots = new Map<number, string>();
    for (const [id, cls] of classOf) if (!roots.has(cls) || id < roots.get(cls)!) roots.set(cls, id);
    const names = await publishedNames(TEST_KEYS, at, [...views.values()].map((v) => ({ id: v.id, type: v.type, shape: shapes.get(v.id)! })), canonicals,
        (id) => roots.get(classOf.get(id)!)!);
    return { at, names, classOf, definitions };
}

/** The text of the key a question's name sends, as its own identity's: what it writes alone, or its own. */
const askedOf = (question: string, type: NameType): string | null =>
    askedText(identify(TEST_KEYS, type, canonicalName(question, type)).id, canonicalName(question, type), type, [question]);

/** The classes a question's name reaches by the key it sends under generation `at`, the generation's by default, by number. */
function reached(g: Generation, question: string, type: NameType, at = g.at): number[] {
    const text = askedOf(question, type);
    const sent = new Set(text === null ? [] : [nameKey(TEST_KEYS, at, text)]);
    return [...new Set(g.names.filter((n) => sent.has(n.key)).map((n) => g.classOf.get(n.entity)!))].sort();
}

/** One document that names each name once, each its own class. */
const listed = (...names: ReadonlyArray<readonly [string, NameType]>) => generation([[names.map(([form]) => form).join('. '), names.map(([form, type], i) => [form, type, i])]]);

test('@lesson a person\'s surname reaches its class, with its first initial or with all its initials; a full name sends its own key, which its class publishes for its node, a first name alone reaches none', async () => {
    // @lesson -- red with the keys unpublished or unsent: "Mr Halvey" and "T. Quenby" reach no document's Orrin Halvey and Tomas Quenby; or
    // with a common first name written alone read as a surname: "Mr Arthur" reaches the Arthur who signs a letter; or with a node's own key
    // unpublished: a full name's key meets no class, a short one's does, and the core tells the two apart.
    const g = await listed(['Orrin Halvey', P], ['Tomas Quenby', P], ['J.R.R. Tolkien', P], ['John Michael Smith', P]);
    assert.deepEqual(reached(g, 'Mr Halvey', P), [0]);
    assert.deepEqual(reached(g, 'T. Quenby', P), [1]);
    assert.deepEqual([reached(g, 'J. R. R. Tolkien', P), reached(g, 'J. Tolkien', P), reached(g, 'J. R. Tolkien', P)], [[2], [2], []], 'every initial it writes');
    assert.deepEqual(reached(g, 'John Smith', P), [], 'a full name sends its own: its tag reaches its class, and a longer name may be another\'s');
    assert.deepEqual(reached(g, 'Orrin Halvey', P), [0], 'a full name of the project: its own key, its node\'s, meets its class');
    assert.equal(askedOf('Orrin Halvey', P), ownText(identify(TEST_KEYS, P, 'orrin halvey').id));
    assert.deepEqual(reached(await listed(['Arthur', P]), 'Mr Arthur', P), [], 'a common first name written alone is no surname');
});

test('@lesson a person\'s keys only where the name says which word is its surname: a word between its first and its last, or a comma, gives none', async () => {
    // @lesson -- red with a middle word read as a given name: "M. López" reaches Miguel García López by a second surname.
    const g = await listed(['Miguel García López', P], ['Emil Farrow Strand', P], ['Pell-Ostrin, Nora', P], ['John R. Smith', P]);
    for (const q of ['M. López', 'López', 'Mr Strand', 'E. Strand', 'Mr Ostrin', 'Nora']) assert.deepEqual(reached(g, q, P), [], q);
    assert.deepEqual(reached(g, 'J. Smith', P), [3], 'a middle initial keeps the surname');
    assert.deepEqual(reached(g, 'J. García López', P), [], 'a question\'s middle word sends nothing either');
});

test('@lesson a form a line\'s break parts is read as the masking read it, joined where its joined writing is the name\'s, else with its hyphen alone: her surname still gives her keys', () => {
    // @lesson -- red with a form read as written: "Zel-" and "vian" read as her first name and a middle word, her shape 0, and a question
    // by her surname or her initial reaches nothing; red with a compound's line break kept: "Anna-Maria Rossi" broken at her hyphen gives
    // her class no key.
    assert.equal(shapeOf('zelvian okoro', P, ['Zelvian Okoro', 'Zel-\nvian Okoro', 'Zel\u00AD\nvian Okoro']), 1);
    assert.deepEqual(publishedTexts('zelvian okoro', P, 1), ['P|s|okoro', 'P|i|z|okoro']);
    assert.deepEqual([shapeOf('zel vian okoro', P, ['Zel-\nvian Okoro']), shapeOf('zel vian okoro', P, ['Zel-vian Okoro'])], [1, 1],
        'a name the hyphen\'s writing is reads its hyphen alone, a line\'s break after it or not');
    assert.deepEqual([shapeOf('anna maria rossi', P, ['Anna-Maria Rossi', 'Anna-\nMaria Rossi']), shapeOf('wren ostby kole', P, ['Wren Ostby-\nKole'])], [1, 2],
        'a compound broken at its own hyphen across a line: the keys of its writing on one line');
    assert.equal(shapeOf('zel vian okoro', P, ['Zel vian Okoro']), 0, 'the control: a word between its first and its last read as a middle word');
});

// @lesson -- red with the first line's end alone read: a name whose given name and surname a line breaks each at its own hyphen gives its
// surname of one word, and the hyphened surname's keys go.
test('@lesson a form a line\'s end breaks twice, each time at a compound\'s own hyphen, is read with both hyphens: its surname of two words', () => {
    const canonical = canonicalName('Anna-Maria Silva-Mora', P);
    assert.deepEqual(['Anna-\nMaria Silva-\nMora', 'Anna-\nMaria Silva-Mora', 'Anna-Maria Silva-Mora'].map((form) => shapeOf(canonical, P, [form])), [2, 2, 2]);
});

test('@lesson a hyphened surname is read whole, on both sides: half of it reaches nothing', async () => {
    // @lesson -- red with the canonical's last word for a surname: "Mr Kole" reaches Wren Ostby-Kole.
    const g = await listed(['Wren Ostby-Kole', P], ['Ilse Marrow-Velt', P]);
    for (const q of ['Mr Kole', 'W. Kole', 'Mr Velt']) assert.deepEqual(reached(g, q, P), [], q);
    assert.deepEqual([reached(g, 'Ms Ostby-Kole', P), reached(g, 'I. Marrow-Velt', P)], [[0], [1]]);
});

test('@lesson a key two classes hold reaches neither, whatever their bodies\' types', async () => {
    // @lesson -- red with a shared key kept: "Mr Halvey" asks no one in particular, and the letters of a place and a body are one word.
    const g = await listed(['Orrin Halvey', P], ['Edda Halvey', P], ['UN', O], ['U.N.', L]);
    assert.notEqual(idOf('UN', O), idOf('U.N.', L), 'the control: two nodes, one an organization\'s and one a place\'s, of the same letters');
    assert.deepEqual([reached(g, 'Mr Halvey', P), reached(g, 'UN', O), reached(g, 'U.N.', L)], [[], [], []]);
    const one = await listed(['Orrin Halvey', P], ['UN', O]);
    assert.deepEqual([reached(one, 'Mr Halvey', P), reached(one, 'UN', O)], [[0], [1]], 'the control: one class each');
});

test('@lesson a body\'s letters are keyed under its type: a question naming a place reaches a place\'s letters, never an organization\'s alone', async () => {
    // @lesson -- red with a place's letters keyed as an organization's: "AVR" read as a place reaches the one organization that writes it.
    assert.deepEqual([reached(await listed(['AVR', O]), 'AVR', L), reached(await listed(['AVR', O]), 'AVR', O)], [[], [0]], 'only an organization writes it');
    assert.deepEqual([reached(await listed(['AVR', L]), 'AVR', L), reached(await listed(['AVR', L]), 'AVR', O)], [[0], []], 'a place writes it');
});

test('@lesson a name claims a surname with the one initial its other words give: two classes of "V. Naren", neither reached; one, reached', async () => {
    // @lesson -- red with a claim of one initial left out: Naren Vale's "V. Naren" stays Vera Naren's, though it may be either.
    assert.deepEqual(reached(await listed(['Vera Naren', P], ['Naren Vale', P]), 'V. Naren', P), []);
    assert.deepEqual(reached(await listed(['Vera Naren', P], ['Ines Vale', P]), 'V. Naren', P), [0], 'the control: Naren Vale absent, Vera Naren reached');
});

test('@lesson a name claims a surname of two words its own words write as a run: "García-López" reaches neither beside María García López', async () => {
    // @lesson -- red with a name's runs of one word alone: Ana García-López's surname stays hers, though the question may mean María.
    assert.deepEqual(reached(await listed(['Ana García-López', P], ['María García López', P]), 'García-López', P), []);
    assert.deepEqual(reached(await listed(['Ana García-López', P], ['María Ruiz', P]), 'García-López', P), [0], 'the control: María García López absent');
});

test('@lesson past the steps the bodies count, every letters are claimed: a long name whose initials are not all walked might spell them', async () => {
    // @lesson -- red with the letters read as their class's own though the walk stopped short: a long name left unread could be the one asked.
    const long = (n: number) => Array.from({ length: n }, (_, k) => `Zarn${String.fromCharCode(97 + (k % 26))}`).join(' ');
    const asked = async (n: number) => { const g = await listed(['AB', O], [long(n), O], ['Orrin Halvey', P]); return [reached(g, 'AB', O), reached(g, 'Mr Halvey', P)]; };
    assert.deepEqual(await asked(4), [[0], [2]], 'the control: a long name of four words, walked whole');
    assert.deepEqual(await asked(160), [[], [2]], 'one of 160 words: the letters no class\'s, a person\'s key its own');
});

test('@lesson past the steps the persons count, every surname is claimed: a name whose runs are not all read might be the one asked', async () => {
    // @lesson -- red with the surnames read as their class's own though the persons' walk stopped short: an unread name could hold the one asked.
    const many = (n: number) => Array.from({ length: n }, (_, k) => `Vel${String.fromCharCode(97 + (k % 26))}ra`).join(' ');
    const asked = async (n: number) => { const g = await listed(['Orrin Halvey', P], [many(n), P], ['AB', O]); return [reached(g, 'Mr Halvey', P), reached(g, 'AB', O)]; };
    assert.deepEqual(await asked(3), [[0], [2]], 'the control: a name of three words, read whole');
    assert.deepEqual(await asked(11), [[], [2]], 'one of eleven words: the surnames no class\'s, a body\'s letters its own');
});

test('@lesson a body\'s letters are a key of eight letters at the most, written as one word or as words of one letter each', async () => {
    // @lesson -- red with words of one letter each read to any length: the walk of the long names' initials lays eight letters a body.
    // Asked as one word, a writing of the class's letters its own key never meets.
    assert.deepEqual([reached(await listed(['A B C D E F G H', O]), 'ABCDEFGH', O), reached(await listed(['A B C D E F G H I', O]), 'ABCDEFGHI', O)], [[0], []]);
});

test('@lesson a body\'s letters are a key only where every form of it writes them: a legal form coded is no letters', async () => {
    // @lesson -- red with the canonical's letters read alone: "the Company", coded "co", is reached by a question on CO.
    const g = await generation([['The Company paid. The CO said so.', [['Company', O, 0], ['CO', O, 0]]], ['The GKV said.', [['GKV', O, 1]]]]);
    assert.equal(idOf('Company', O), idOf('CO', O), 'the control: one node of both');
    assert.deepEqual([reached(g, 'CO', O), reached(g, 'GKV', O)], [[], [1]]);
});

test('@lesson letters reach a long name only where the documents define them and the two are one class, never letters another class writes; a long name\'s own key reaches none', async () => {
    // @lesson -- red with a long name's derived initials for keys: "UN" reaches the Union of Netmakers, written alone; or with its initials
    // unclaimed: a veto, or the judge, parts the letters from the long name they stand for, and the letters reach their class still.
    const alone = await listed(['Union of Netmakers', O], ['Westmarch Pottery League', O]);
    assert.deepEqual([reached(alone, 'UN', O), reached(alone, 'WPL', O)], [[], []]);
    const text = 'The Westmarch Pottery League (WPL) met. The WPL said so.';
    const one = await generation([[text, [['Westmarch Pottery League', O, 0], ['WPL', O, 0]]]]);
    assert.deepEqual(one.definitions.length, 1, 'the control: the text defines WPL');
    assert.deepEqual([reached(one, 'WPL', O), reached(one, 'W.P.L.', O), reached(one, 'Westmarch Pottery League', O)], [[0], [0], [0]],
        'one class; the long name by its own key, its node\'s, as by its tag');
    const two = await generation([[text, [['Westmarch Pottery League', O, 0], ['WPL', O, 1]]]]);
    assert.deepEqual([reached(two, 'WPL', O), reached(two, 'Westmarch Pottery League', O)], [[], [0]], 'two classes: neither by the other\'s name, the long name its own');
    const dotted = await generation([['La Universidad Ostral (U.O.) abrió. La UO aprobó ayudas.', [['Universidad Ostral', O, 0], ['U.O.', O, 0], ['UO', O, 2]]]]);
    assert.deepEqual(reached(dotted, 'UO', O), [], 'the same letters another class writes: neither the definition\'s key nor its own');
});

test('@lesson a key reaches a class only where no other class\'s name writes it: a homonym\'s middle name, comma or order, a first name, a body\'s initials', async () => {
    // @lesson -- red with a key's holders counted by what they publish alone: "Mr Brannick" reaches Corvel Brannick where Ostrin Amadeo
    // Brannick, whose middle name gives no key, is as much the one asked, "C. Brannick" where Cira Amadeo Brannick is; "AMQ" a body its
    // letters define where another writes them long.
    const asked = async (other: string, question = 'Mr Brannick') => reached(await listed(['Corvel Brannick', P], [other, P]), question, P);
    assert.deepEqual(await asked('Tobin Olvar'), [0], 'the control: one class writes the surname');
    for (const other of ['Ostrin Amadeo Brannick', 'Brannick, Edda', 'Brannick Olvar']) assert.deepEqual(await asked(other), [], other);
    assert.deepEqual([await asked('Ostrin Amadeo Brannick', 'C. Brannick'), await asked('Cira Amadeo Brannick', 'C. Brannick')], [[0], []], 'the initials another writes');
    const defined = ['The Arden Mill Quarters (A.M.Q.) met.', [['Arden Mill Quarters', O, 0], ['A.M.Q.', O, 0]]] as const;
    assert.deepEqual(reached(await generation([defined]), 'AMQ', O), [0], 'the control: the letters its documents define');
    assert.deepEqual(reached(await generation([defined, ['The Avon Mill Quarters said so.', [['Avon Mill Quarters', O, 1]]]]), 'AMQ', O), [], 'another body\'s initials');
    // A body's initials with its function words, without them, and without words no list of a language holds.
    const alone = await Promise.all(['UN', 'UOT', 'VB'].map(async (l) => reached(await listed([l, O]), l, O)));
    assert.deepEqual(alone, [[0], [0], [0]], 'the controls: letters alone');
    const beside = [['UN', 'Union of Netmakers'], ['UOT', 'Union of Tides'], ['VB', 'Verband der Bergbauern']] as const;
    assert.deepEqual(await Promise.all(beside.map(async ([l, long]) => reached(await listed([l, O], [long, O]), l, O))), [[], [], []]);
});

test('@lesson a name claims each key it could be asked by but a common first name written alone: a second given name and a hyphened surname\'s half claim', async () => {
    // @lesson -- red with a bare common first name's claim: "Mrs Arthur" reaches no Ines Arthur beside a document's bare Arthur, which the
    // keys read as no surname; or with a claim only against another first name: "Mr Brannick" reaches Corvel Brannick beside a Corvel Amadeo
    // Brannick the judge holds apart, another person as like as not, as "Mr Kole" Ilse Kole beside Wren Ostby-Kole.
    const asked = async (mine: string, other: string, question: string) => reached(await listed([mine, P], [other, P]), question, P);
    assert.deepEqual(await asked('Ines Arthur', 'Arthur', 'Mrs Arthur'), [0]);
    assert.deepEqual([await asked('Corvel Brannick', 'Corvel Amadeo Brannick', 'Mr Brannick'), await asked('Ilse Kole', 'Wren Ostby-Kole', 'Mr Kole'),
        await asked('Ines Arthur', 'Mr Arthur', 'Mrs Arthur')], [[], [], []], 'a second given name, a half of a hyphened surname, a titled one');
});

test('@lesson every class publishes CLASS_KEYS keys, whatever its names write: those they give first, by rank, the rest keys no question sends; and each of its nodes\' own', async () => {
    // @lesson -- red with a class's rows counted by its names: one with a middle name, one of three initials, one defined, one alone, each
    // another count, which the core would read; red with a node's own key unpublished.
    const g = await generation([
        ['The Department for Harbour and Tides (DHT) wrote to Miguel García López, J. R. R. Tolkien and Ines Varga. The DHT and the UK agreed.', [
            ['Department for Harbour and Tides', O, 0], ['DHT', O, 0], ['Miguel García López', P, 1], ['J. R. R. Tolkien', P, 2], ['Ines Varga', P, 3], ['UK', L, 4]]],
        ['Bill Clinton met William Clinton and William J. Clinton.', [['Bill Clinton', P, 5], ['William Clinton', P, 5], ['William J. Clinton', P, 5]]],
    ]);
    const byClass = new Map<number, NameKeyRow[]>();
    for (const n of g.names) byClass.set(g.classOf.get(n.entity)!, [...(byClass.get(g.classOf.get(n.entity)!) ?? []), n]);
    assert.deepEqual([...byClass.keys()].sort(), [0, 1, 2, 3, 4, 5]);
    const own = (id: string) => nameKey(TEST_KEYS, g.at, ownText(id));
    for (const [cls, rows] of byClass) {
        const nodes = [...g.classOf].filter(([, c]) => c === cls).map(([id]) => own(id));
        assert.deepEqual([rows.length, rows.filter((n) => nodes.includes(n.key)).length], [CLASS_KEYS + nodes.length, nodes.length], `class ${cls}`);
    }
    assert.equal(new Set(g.names.map((n) => n.key)).size, g.names.length, 'each key once');
    assert.ok(g.names.every((n) => /^nk1_[0-9a-f]{64}$/u.test(n.key)) && [...g.names].sort((a, b) => (a.key < b.key ? -1 : 1)).every((n, i) => n === g.names[i]), 'sorted by key');
    // Four texts of the third class, the surname and the single initials first: the one of all its initials left out.
    const clinton = new Set(byClass.get(5)!.map((n) => n.key));
    for (const text of ['P|s|clinton', 'P|i|b|clinton', 'P|i|w|clinton']) assert.ok(clinton.has(nameKey(TEST_KEYS, g.at, text)), text);
    assert.ok(!clinton.has(nameKey(TEST_KEYS, g.at, 'P|i|w j|clinton')), 'past CLASS_KEYS, the last by rank');
    // What fills a class no question sends: no name's text is its key.
    const asked = new Set(['Mr López', 'M. López', 'Mr Tolkien', 'J. Tolkien', 'Mr Varga', 'I. Varga', 'UK', 'DHT', 'Department for Harbour and Tides']
        .flatMap((q) => [P, O, L].flatMap((t) => askedOf(q, t) ?? [])).map((text) => nameKey(TEST_KEYS, g.at, text)));
    assert.deepEqual(byClass.get(1)!.filter((n) => asked.has(n.key)), [], 'a class whose name says no surname: its keys none a question sends');
});

test('@lesson every key of a class names its root, and its keys no question sends are its own, apart from every other class\'s', async () => {
    // @lesson -- red with one filling key for every class: two classes would share it, and the core would read them as one; or with a key
    // named by the name that gives it: which keys a name gives, and so what it writes, its rows would tell.
    const g = await listed(['Miguel García López', P], ['Andrés Molina Ruiz', P]);
    const [a, b] = [g.names.filter((n) => g.classOf.get(n.entity) === 0), g.names.filter((n) => g.classOf.get(n.entity) === 1)];
    assert.ok(a.length === CLASS_KEYS + 1 && b.length === CLASS_KEYS + 1 && a.every((x) => !b.some((y) => y.key === x.key)));
    assert.deepEqual([new Set(a.map((n) => n.entity)), new Set(b.map((n) => n.entity))], [new Set([idOf('Miguel García López', P)]), new Set([idOf('Andrés Molina Ruiz', P)])]);
    const [root, giver] = [idOf('Miguel García López', P), idOf('Ines Varga', P)];
    assert.ok(root < giver, 'the control: the class\'s root, the least id, gives no key');
    const both = await generation([['Miguel García López and Ines Varga met.', [['Miguel García López', P, 0], ['Ines Varga', P, 0]]]]);
    assert.deepEqual(both.names.map((n) => n.entity), [root, root, root, root, root], 'Ines Varga\'s surname and its initial, the filling key and the two nodes\' own, all the root\'s');
});

test('@lesson a class\'s keys are its generation\'s: the same names at two generations share no key, and a question reaches by those of the one it reads', async () => {
    // @lesson -- red with a key of its text alone: a key a name gives would stand in every generation and one of none would not, so that two
    // generations would tell them apart.
    const documents = [['Corvin Halsey met the board.', [['Corvin Halsey', P, 0]]]] as const;
    const [one, two] = [await generation(documents, 1), await generation(documents, 2)];
    assert.deepEqual(one.names.filter((n) => two.names.some((m) => m.key === n.key)), [], 'no key in both');
    assert.deepEqual([reached(one, 'Mr Halsey', P), reached(two, 'Mr Halsey', P), reached(two, 'Mr Halsey', P, 1)], [[0], [0], []]);
});

test('@lesson a question\'s name sends one key whatever it writes, its own where it writes no other a class publishes, so that the wire\'s bound is the anchors\' and how many keys it sends tells nothing of how its names are written', () => {
    // @lesson -- red with a name that writes no key's text sending none: a full name, a long one, a surname of one code point, a common
    // first name alone or a body's nine letters would each tell the core so by a key fewer.
    const forms: ReadonlyArray<readonly [string, NameType]> = [['UN', O], ['UK', L], ['Mr Halvey', P], ['T. Quenby', P], ['J. R. R. Tolkien', P], ['Westmarch Pottery League', O],
        ['Orrin Halvey', P], ['Mr Q', P], ['Arthur', P], ['A B C D E F G H I', O]];
    for (const [form, type] of forms) assert.equal(typeof askedOf(form, type), 'string', form);
    for (const [form, type] of forms.slice(6)) assert.equal(askedOf(form, type), ownText(identify(TEST_KEYS, type, canonicalName(form, type)).id), form);
    assert.equal(askedText('0'.repeat(16), 'quellmore', 'EMAIL', ['x']), null, 'a value of no name\'s type sends none');
    assert.equal(NAME_KEYS_MOST, MAX_ENTITY_ANCHORS);
    assert.deepEqual(publishedTexts('orrin halvey', P, shapeOf('orrin halvey', P, ['Orrin Halvey'])), ['P|s|halvey', 'P|i|o|halvey']);
});

test('@lesson a form\'s last word with a run of closers inside it gives its keys in time linear in the run', () => {
    // @lesson -- red with rule 7b's tail found by a pattern that reads from each closer of a run to its end: a question's name written with
    // 200,000 semicolons inside its surname holds the masker for minutes.
    const form = (n: number) => `John Smith${';'.repeat(n)}x`;
    assert.equal(askedText('0'.repeat(16), 'john smith', 'PERSON', [form(1_000)]), 'P|s|john smith', 'the surname of two words, read whole');
    assertLinear('a surname with a run of closers inside', (f: string) => askedText('0'.repeat(16), 'john smith', 'PERSON', [f]), form, 40_000, Infinity);
});

/** `n` writings of `name` its canonical reads as one: each letter small or capital, in full width or not, which NFKC reads as the letter. */
const writingsOf = (name: string, n: number): string[] => Array.from({ length: n }, (_, i) => {
    let k = i;
    return [...name].map((c) => {
        if (c === ' ') return c;
        const small = c.toLowerCase().charCodeAt(0) - 0x61;
        const way = [c.toLowerCase(), c.toUpperCase(), String.fromCodePoint(0xff41 + small), String.fromCodePoint(0xff21 + small)][k % 4]!;
        k = Math.floor(k / 4);
        return way;
    }).join('');
});

/** A name's shape read checkpoint by checkpoint: its answer, its units in all, its checkpoints and the most units between two of them. */
function shapedPaced(canonical: string, type: string, forms: readonly string[]) {
    let total = 0;
    const units = new (class extends Units {
        override spent(n: number): boolean {
            total += n;
            return super.spent(n);
        }
    })();
    const work = shapeWork(canonical, type, forms, units);
    let [checkpoints, widest, before] = [0, 0, 0];
    for (let step = work.next(); ; step = work.next(), checkpoints += 1) {
        [widest, before] = [Math.max(widest, total - before), total];
        if (step.done === true) return { shape: step.value, units: total, checkpoints, widest };
    }
}

// @lesson -- red with a name's shape read in one stretch, or counted a unit a form (identity/names.ts, shapeWork): a node of thousands of
// forms one stretch no question cuts, or its checkpoints too few for its letters.
test('@lesson a name\'s shape reads each form once, a unit a code unit and a checkpoint every PACE_UNITS of them, as shapeOf reads them at once: a person of 4,096 forms and a body of 4,096; a person\'s comma ends the reading at its form', () => {
    const person = writingsOf('Kalo Mine', 4_096);
    const body = writingsOf('Arvel Holding', 4_096);
    assert.deepEqual([new Set(person).size, new Set(body).size], [4_096, 4_096], 'the control: as many forms');
    for (const [canonical, type, forms] of [['kalo mine', 'PERSON', person], ['arvel holding', 'ORGANIZATION', body]] as const) {
        const run = shapedPaced(canonical, type, forms);
        assert.equal(run.shape, shapeOf(canonical, type, forms), `${type}: the shape at once`);
        assert.equal(run.units, forms.reduce((n, form) => n + form.length, 0), `${type}: a unit a code unit of each form`);
        let [checkpoints, counted] = [0, 0];
        for (const form of forms) if ((counted += form.length) >= PACE_UNITS) [checkpoints, counted] = [checkpoints + 1, 0];
        assert.equal(run.checkpoints, checkpoints, `${type}: a checkpoint each time PACE_UNITS of them are counted`);
        assert.ok(run.widest <= PACE_UNITS + Math.max(...forms.map((form) => form.length)), `${type}: ${run.widest} units between two checkpoints`);
    }
    const comma = [...person.slice(0, 10), 'Mine, Kalo', ...person.slice(10)];
    const ended = shapedPaced('kalo mine', 'PERSON', comma);
    assert.deepEqual([ended.shape, ended.units], [0, comma.slice(0, 11).reduce((n, form) => n + form.length, 0)], 'read to the comma\'s form, 0');
});
