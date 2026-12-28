// A typed record's key written one way (recordKeys.ts), through the call that masks a typed write, on a model that reads a word by what
// stands beside it; the entries by which the vocabulary says how the rows write a key; and a filter's value asked as they write it
// (question.ts, maskFieldValue). Every name, code and place here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOCABULARY_MOST_IDS, escapeLiterals, parseTags } from '../../../../packages/gbtag/src/index.ts';
import { UNSET_PROFILE, type MaskingCategory, type TypedContract, type TypedField, type TypedKey } from '../../../../packages/masker-wire/src/index.ts';
import { maskWithoutEnvelope, type IngestCallDeps } from '../calls/ingestMask.ts';
import { createSessions } from '../calls/sessions.ts';
import { IDEMPOTENCY_KEY, MEMORY_ID, SPACE, WORKSPACE, random, sealedWorld, type World } from '../calls/testing/world.ts';
import { callTime, createTurns, type CallTime } from '../calls/turns.ts';
import type { Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import type { NerPort } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { alone, beside, modelBeside } from '../ner/testing/readBeside.ts';
import { identify } from '../tags/identity.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { entryOf, keyTagEntry, keyWordEntry, maskedTextEntries, PHRASE_MOST_UNITS } from '../tags/vocabulary.ts';
import type { MaskDeps } from './mask.ts';
import { modelValueCanonical } from './modelValues.ts';
import { productMaskDeps } from './product.ts';
import { maskFieldValue, type QuestionVocabulary } from './question.ts';

const signal = () => new AbortController().signal;
const NO_NAMES = nerDouble();

const FIELDS: readonly TypedField[] = [
    { name: 'zone', type: 'string', required: true }, { name: 'price', type: 'string', required: false }, { name: 'note', type: 'string', required: false },
    { name: 'stops', type: 'list', required: false }, { name: 'count', type: 'number', required: false },
];

type Written = { readonly records: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly entries: readonly string[]; readonly masked: string };

/** Records written in one call, as the edge writes them: their key's fields told with what the type's rows store. */
async function write(world: World, ner: NerPort, records: ReadonlyArray<Readonly<Record<string, unknown>>>, key: readonly TypedKey[] | undefined, over: { readonly time?: CallTime; readonly off?: readonly MaskingCategory[] } = {}): Promise<Written> {
    const type = { id: `typ_${'0'.repeat(24)}`, version: 1 };
    const contract: TypedContract = { typeId: type.id, version: 1, typeName: 'zone_price', fields: FIELDS, ...(key === undefined ? {} : { key }) };
    const deps: IngestCallDeps = {
        custody: world.custody, clock: world.clock, ner, random, turns: createTurns(1, 8), sessions: createSessions(world.clock), ...(over.time === undefined ? {} : { time: over.time }),
    };
    const { answer } = await maskWithoutEnvelope({
        workspace: WORKSPACE, space: SPACE, idempotencyKey: IDEMPOTENCY_KEY, operation: 'memory.write', payload: { memoryId: MEMORY_ID, content: '', typed: { type, records } }, copies: [],
        roots: [world.root], epochKeys: [world.epoch], currentEpoch: world.epoch.counter, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0,
        profile: over.off === undefined ? UNSET_PROFILE : { version: 1, off: over.off }, contract,
    }, deps, signal());
    return { records: answer.request.typed!.records, entries: answer.vocabulary.entries, masked: answer.masked };
}

const keysOf = (world: World): TagKeys => world.custody.openRoot(WORKSPACE, world.root);
const nameTag = (world: World, type: NameType, canonical: string) => `[${type}_${identify(keysOf(world), type, canonical).id}]`;
const valueTag = (world: World, category: Reading, value: string) => `[IDENTIFIER_${identify(keysOf(world), 'IDENTIFIER', modelValueCanonical(category, value)).id}]`;
const zones = (written: Written) => written.records.map((r) => r.zone);
/** The key's field told with what the rows store of it. */
const told = (...stored: string[]): TypedKey[] => [{ field: 'zone', stored }];

// @lesson -- red with a key's value left as each record's own reading has it (mask.ts, keysWritten): the word in one record and its tag in the
// next, two units of one zone; with the reading of it alone never asked, or asked where a record hides it already.
test('@lesson a key\'s value is written one way in every record of its write: hidden where one record\'s reading hides it, and where none does as it is read alone after its field\'s name; a word that neither hides stays', async () => {
    const world = await sealedWorld();
    // Read as a place in the text that holds both records, beside the second's note alone: one record's own reading.
    const ner = modelBeside([{ surface: 'zone: rose\nprice: 1040', as: 'city' }, { surface: 'Bertil', as: 'person', where: alone('zone: Bertil') }]);
    const one = await write(world, ner, [{ zone: 'rose', price: '1000' }, { zone: 'rose', price: '1040' }], told());
    assert.deepEqual(zones(one), Array(2).fill(nameTag(world, 'LOCATION', 'rose')), 'the tag of the one reading, in both');
    assert.ok(!ner.texts.includes('zone: rose'), 'not read alone: a record hides it');
    const alike = await write(world, ner, [{ zone: 'Bertil', price: '1000' }, { zone: 'harbour', price: '1040' }, { zone: 'Bertil', price: '7' }], told());
    assert.deepEqual(zones(alike), [nameTag(world, 'PERSON', 'bertil'), 'harbour', nameTag(world, 'PERSON', 'bertil')]);
    assert.deepEqual(ner.texts.filter((text) => text.startsWith('zone: ') && !text.includes('\n')).sort(), ['zone: Bertil', 'zone: harbour'], 'each value read alone once');
    // The control: the key's fields untold, each record as it reads it.
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'rose', price: '1000' }, { zone: 'rose', price: '1040' }], undefined)), ['rose', nameTag(world, 'LOCATION', 'rose')]);
});

// @lesson -- red with the rows' writing not taken (recordKeys.ts, keyWriting, heldWriting): a word turns into a tag in a project that shows it,
// and a tag into a word, or into another reading's tag, in one that hides it: a second unit each time.
test('@lesson a key\'s value is written as the project\'s rows write it: the word where they show it and hold no tag of it, until a record\'s own reading hides it; the tag wherever they hold it, whatever a record reads, of another type too, and beside what they show', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: 'Bertil', as: 'person', where: alone('zone: Bertil') }, { surface: 'rose', as: 'city', where: beside('1040') }, { surface: 'LB-1042', as: 'driving_licence', where: beside('licence') }]);
    const person = nameTag(world, 'PERSON', 'bertil'), organization = nameTag(world, 'ORGANIZATION', 'bertil');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Bertil', price: '7' }], told('Bertil', 'harbour'))), ['Bertil'], 'the word they show');
    assert.ok(!ner.texts.includes('zone: Bertil'), 'and the model not asked of it alone');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'rose', price: '1040' }], told('rose'))), [nameTag(world, 'LOCATION', 'rose')], 'until a record\'s own reading hides it');
    for (const stored of [[person], [person, 'Bertil'], ['Bertil', person]]) assert.deepEqual(zones(await write(world, ner, [{ zone: 'Bertil', price: '7' }], told(...stored))), [person], stored.join(' '));
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Bertil', price: '7' }], told(organization))), [organization], 'the type the rows hold');
    const firm = nameTag(world, 'ORGANIZATION', canonicalName('Varnholt Mills Limited', 'ORGANIZATION'));
    assert.notEqual(firm.slice(-17), nameTag(world, 'PERSON', canonicalName('Varnholt Mills Limited', 'PERSON')).slice(-17), 'the control: a body\'s name is keyed as a body\'s');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Varnholt Mills Limited', price: '7' }], told(firm))), [firm]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'rose', price: '1040' }], told(nameTag(world, 'PERSON', 'rose')))), [nameTag(world, 'PERSON', 'rose')], 'over the record\'s own reading of another');
    const code = valueTag(world, 'driving_licence', 'LB-1042');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'LB-1042', price: '7' }], told(code))), [code], 'a value\'s tag, by the reading that keys it');
    // Another word's tag tells nothing of this one, nor a tag beside words this one does not write.
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'harbour', price: '7' }], told(person, `gate ${person}`))), ['harbour']);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'gate Bertil', price: '7' }, { zone: 'gate Ada', price: '7' }], told(`gate ${person}`))), [`gate ${person}`, 'gate Ada'], 'the part they hide, in the words they show');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'dock Bertil', price: '7' }], told(`gate ${person}`))), ['dock Bertil'], 'in no other words');
});

// @lesson -- red with a writing of the rows', or of one record, taken over a wider one (recordKeys.ts, covers): a surname that a record hides
// left in clear in every row.
test('@lesson a key never shows what a record\'s own reading hides: the rows\' tag of a part gives way to a reading of the whole, and of two records\' readings the wider is written in both', async () => {
    const world = await sealedWorld();
    const whole = nameTag(world, 'PERSON', 'ada rosmond'), part = `${nameTag(world, 'PERSON', 'ada')} Rosmond`;
    const ner = modelBeside([{ surface: 'Ada Rosmond\nprice: 1040', as: 'person' }, { surface: 'Ada\u0020Rosmond', as: 'person', where: beside('whole') }, { surface: 'Ada', as: 'person' }]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Ada Rosmond', note: 'whole' }], told(part))), [whole]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Ada Rosmond', price: '1' }], told(part))), [part], 'the control: as they hold it');
    // Letters in circles are letters: a row that shows them hides less than the record does.
    const circled = `${[...'ADA'].map((letter) => String.fromCodePoint(letter.charCodeAt(0) - 65 + 0x24b6)).join('')} Rosmond`;
    const shown = `${circled.slice(0, 3)} ${nameTag(world, 'PERSON', 'rosmond')}`;
    assert.deepEqual(zones(await write(world, modelBeside([{ surface: circled, as: 'person' }]), [{ zone: circled }], told(shown))), [whole]);
    assert.deepEqual(zones(await write(world, NO_NAMES, [{ zone: circled }], told(shown))), [shown], 'the control: as they hold it');
});

// @lesson -- red with the word `self` read as any other in a key (ingestMask.ts, wordsOf and keysOf): under a tag, which every row then takes, the
// core reads no writer's own word there (storeReads.ts, keysSelf), and what two writers say of themselves is one thing's.
test('@lesson the word self in a key is the core\'s own, under no tag, whatever a record, the word alone or the rows read of it; in another case, a surname\'s too, it stays as its record reads it', async () => {
    const world = await sealedWorld();
    const handle = valueTag(world, 'username', 'self');
    const ner = modelBeside([{ surface: 'self', as: 'username' }, { surface: 'Bertil', as: 'person' }]);
    for (const stored of [[], [handle], ['self', handle]]) {
        const { records } = await write(world, ner, [{ zone: 'self', stops: ['self', 'Bertil'], note: 'of self' }, { zone: ' self ' }], [...told(...stored), { field: 'stops', stored }]);
        assert.deepEqual(records, [{ zone: 'self', stops: ['self', nameTag(world, 'PERSON', 'bertil')], note: `of ${handle}` }, { zone: ' self ' }], JSON.stringify(stored));
    }
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'self' }], undefined)), [handle], 'the control: in a field that is no key\'s');
    const surname = nameTag(world, 'PERSON', 'self');
    const beside7 = modelBeside([{ surface: 'Self\nprice: 7', as: 'person' }, { surface: 'Self', as: 'person', where: alone('zone: Self') }]);
    for (const [price, zone] of [['7', surname], ['40', 'Self']] as const) assert.deepEqual(zones(await write(world, beside7, [{ zone: 'Self', price }], told(surname))), [zone], `a surname as its record reads it, ${price}`);
});

// @lesson -- red with a key's own identity written where the rows hold the full name's (mask.ts, plan): a surname keyed beside its full name was
// written as the full name before the keys had one writing, and each such key would be two things from then on.
test('@lesson a surname that the rows hold under the full name\'s tag, and not under its own, takes it beside the full name; under its own from the first where they hold none', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: 'Ada Rosmond', as: 'person' }, { surface: 'Rosmond', as: 'person' }]);
    const full = nameTag(world, 'PERSON', 'ada rosmond'), own = nameTag(world, 'PERSON', 'rosmond');
    // The full name in the record before it, as in a note that the text writes before the key.
    const key = async (stored: string[] | null, note = 'Ada Rosmond came') => zones(await write(world, ner, [{ zone: 'harbour', note }, { zone: 'Rosmond' }], stored === null ? undefined : told(...stored)))[1];
    assert.equal(await key(null), full, 'the control: as it was written before');
    assert.equal(await key([full]), full);
    for (const stored of [[], [own], [full, own], [nameTag(world, 'PERSON', 'bo rosmond')]]) assert.equal(await key(stored), own, JSON.stringify(stored));
    assert.equal(await key([full], 'nobody came'), own, 'and beside no full name its own');
});

// @lesson -- red with a record's reading taken over another's of another type (recordKeys.ts, covers): the name that one record hides leaves in
// clear to whoever may read codes and no names.
test('@lesson of two records\' readings of a key the wider is written in both only under a tag of the same type: each family of tags has its own exit in clear', async () => {
    const world = await sealedWorld();
    const read = async (as: Reading) => zones(await write(world, modelBeside([{ surface: 'Rosmond\nnote: left', as: 'person' }, { surface: 'Ada.Rosmond\nnote: clerk', as }]),
        [{ zone: 'Ada.Rosmond', note: 'left' }, { zone: 'Ada.Rosmond', note: 'clerk' }], told()));
    const part = `Ada.${nameTag(world, 'PERSON', 'rosmond')}`, handle = valueTag(world, 'username', 'Ada.Rosmond');
    assert.deepEqual(await read('username'), [part, handle], 'a name and a handle: each as its record reads it');
    const whole = nameTag(world, 'PERSON', canonicalName('Ada.Rosmond', 'PERSON'));
    assert.deepEqual(await read('person'), [whole, whole], 'the control: two readings of a name, the wider');
    assert.deepEqual(zones(await write(world, modelBeside([{ surface: 'Rosmond', as: 'person' }]), [{ zone: 'Ada.Rosmond' }], told(handle))), [handle], 'and the tag the rows hold, of any type');
    // The type is the tag's, which its identity's readings in the text decide, and not that of the reading there: a firm's here, a person's in the notes.
    const small = modelBeside([{ surface: 'rosmond\nnote: left', as: 'person' }, { surface: 'ada.rosmond\nnote: clerk', as: 'organization' }, { surface: 'note: ada.rosmond', as: 'person' }]);
    const notes = [{ zone: 'ada.rosmond', note: 'left' }, { zone: 'ada.rosmond', note: 'clerk' }, { zone: 'quay', note: 'ada.rosmond' }, { zone: 'quay', note: 'ada.rosmond' }];
    assert.deepEqual(zones(await write(world, small, notes, told())), [whole, whole, 'quay', 'quay']);
});

// @lesson -- red with a counted tag, a card's or a URL's writing taken for every record (recordKeys.ts, steady): its number is the write's own,
// so that each write would still be a unit of its own, and an amount would leave under another family's exit; red with a counted reading of the
// value alone taken: a word of `main`'s hidden under a tag that is another in every write.
test('@lesson a key that a record reads as a sum, an address, a birth date, a card or a link stays as each record reads it, whatever the rows hold, and a word that is an address only alone stays a word', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: '77120', as: 'amount', where: beside('1040') }, { surface: 'Quay', as: 'street', where: alone('zone: Quay') }]);
    const [first, second] = zones(await write(world, ner, [{ zone: '77120', price: '1040' }, { zone: '77120', price: '3' }], told('77120'))) as string[];
    assert.match(first!, /^\[AMOUNT_[0-9a-f]{16}_\d+\]$/u);
    assert.equal(second, first, 'one text, one value: its number the write\'s own');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Quay', price: '3' }], told())), ['Quay'], 'an address alone: the word');
    assert.ok(ner.texts.includes('zone: Quay'), 'the control: read alone');
    const berth = modelBeside([{ surface: 'Quay', as: 'street', where: beside('1040') }]);
    const [kept] = zones(await write(world, berth, [{ zone: 'Quay', price: '1040' }], told(nameTag(world, 'PERSON', 'quay')))) as string[];
    assert.match(kept!, /^\[ADDRESS_[0-9a-f]{16}_\d+\]$/u, 'an address under no name\'s exit, though the rows hold a name\'s tag of it');
    assert.deepEqual(zones(await write(world, modelBeside([]), [{ zone: '4111 1111 1111 1111', price: '3' }], told())), ['[CARD_*1111]']);
    const link = 'https://intranet/staff/ada-rosmond';
    const named = modelBeside([{ surface: 'Ada Rosmond', as: 'person' }]);
    // The rows hold the person's own tag in the link; beside her name the link keeps its writing's, by which it comes back as it was written.
    const ada = nameTag(world, 'PERSON', 'ada rosmond');
    const beforeHer = (await write(world, named, [{ zone: link, note: 'Ada Rosmond' }], undefined)).records[0]!;
    assert.deepEqual([beforeHer.note, /^https:\/\/intranet\/staff\/\[PERSON_[0-9a-f]{16}\]$/u.test(String(beforeHer.zone)), String(beforeHer.zone).endsWith(ada)], [ada, true, false], 'the control');
    for (const stored of [link, `https://intranet/staff/${ada}`]) assert.deepEqual((await write(world, named, [{ zone: link, note: 'Ada Rosmond' }], told(stored))).records, [beforeHer], stored);
});

// @lesson -- red with a list taken as one value (recordKeys.ts and ingestMask.ts, keysOf), with a field's rows told for another's, or with a
// field that is no key's written as one: each item one writing, each field its own rows.
test('@lesson each item of a key\'s list takes its one writing, each field by its own rows, and a field that is none of the key\'s stays as its record reads it', async () => {
    const world = await sealedWorld();
    const person = nameTag(world, 'PERSON', 'bertil');
    const ner = modelBeside([{ surface: 'Bertil', as: 'person', where: alone('stops: Bertil') }]);
    const { records } = await write(world, ner, [{ zone: 'harbour', stops: ['Bertil', 'quay'], note: 'Bertil' }, { zone: 'harbour', stops: ['quay', 'Bertil'] }],
        [{ field: 'zone', stored: [] }, { field: 'stops', stored: [] }]);
    assert.deepEqual(records.map((r) => r.stops), [[person, 'quay'], ['quay', person]]);
    assert.equal(records[0]!.note, person, 'the name a key hides is hidden where the text writes it again');
    const rows = await write(world, ner, [{ zone: 'Bertil', stops: ['Bertil'] }], [{ field: 'zone', stored: ['Bertil'] }, { field: 'stops', stored: [person] }]);
    assert.deepEqual([rows.records[0]!.stops, rows.records[0]!.zone], [[person], person], 'the rows of one field hide it, and so the text does');
    const shown = modelBeside([{ surface: 'Bertil', as: 'person', where: alone('zone: Bertil') }]);
    assert.deepEqual(zones(await write(world, shown, [{ zone: 'Bertil' }], [{ field: 'zone', stored: [] }, { field: 'stops', stored: ['Bertil'] }])), [person], 'the word another field\'s rows show tells nothing of this one');
    assert.deepEqual((await write(world, ner, [{ zone: 'harbour', note: 'Bertil' }], told())).records[0]!.note, 'Bertil', 'no field of the key: as it is read');
});

// @lesson -- red with what a key hides left where the write writes it again (recordKeys.ts, writtenAgain; mask.ts, keysWritten): a record whose
// key is a tag and whose note says the word tells whose tag it is, and unmasks it wherever else it stands.
test('@lesson what a key hides is hidden wherever else its write\'s words write it, whole and in any case: in another field, in a list, in another record; a longer word, a number, a part of another key and a hidden name\'s small letters stay', async () => {
    const world = await sealedWorld();
    const code = valueTag(world, 'driving_licence', 'LB-1042');
    const records = [
        { zone: 'LB-1042', note: 'Lift LB-1042 is out: (lb-1042), not LB-10421 nor XLB-1042', stops: ['quay', 'LB-1042', 'gate LB-1042'] },
        { zone: 'gate LB-1042', price: 'LB-1042', count: 1042 }, { zone: 'lb-1042', note: 'harbour' },
    ];
    const hidden = [
        { zone: code, note: `Lift ${code} is out: (${code}), not LB-10421 nor XLB-1042`, stops: ['quay', code, `gate ${code}`] },
        { zone: 'gate LB-1042', price: code, count: 1042 }, { zone: code, note: 'harbour' },
    ];
    const readAlone = modelBeside([{ surface: 'LB-1042', as: 'driving_licence', where: alone('zone: LB-1042') }]);
    for (const [ner, stored, how] of [[readAlone, [], 'read alone'], [NO_NAMES, [code], 'as the rows hold it']] as const) {
        assert.deepEqual((await write(world, ner, records, told(...stored))).records, hidden, how);
    }
    // Whatever the project leaves in clear: its rows hold the tag from before.
    const username = valueTag(world, 'username', 'LB-1042');
    const handles = modelBeside([{ surface: 'LB-1042', as: 'username' }]);
    const kept = async (stored: string[]) => (await write(world, handles, [{ zone: 'LB-1042', note: 'LB-1042 is out' }], told(...stored), { off: ['username'] })).records;
    assert.deepEqual(await kept([username]), [{ zone: username, note: `${username} is out` }]);
    assert.deepEqual(await kept([]), [{ zone: 'LB-1042', note: 'LB-1042 is out' }], 'the control');
    // A place that a longer reading hides already stays as it is hidden.
    const street = modelBeside([{ surface: 'LB-1042 Quay Lane', as: 'street' }]);
    assert.match(String((await write(world, street, [{ zone: 'LB-1042', note: 'at LB-1042 Quay Lane' }], told(code))).records[0]!.note), /^at \[ADDRESS_[0-9a-f]{16}_1\]$/u);
    // The control: a code that nothing hides, and the key's fields untold.
    for (const key of [told('LB-1042', 'gate LB-1042', 'lb-1042'), undefined]) assert.deepEqual((await write(world, readAlone, records, key)).records, records);
    // A name is carried as in any text: its small letters are a word's, unless its key writes it so.
    const person = nameTag(world, 'PERSON', 'bertil');
    const notes = async (...zones: string[]) => (await write(world, NO_NAMES, zones.map((zone) => ({ zone, note: 'Bertil, bertil' })), told(person))).records.map((r) => r.note);
    assert.deepEqual(await notes('Bertil'), [`${person}, bertil`]);
    for (const zones of [['bertil'], ['Bertil', 'bertil'], ['bertil', 'Bertil']]) assert.deepEqual(await notes(...zones), zones.map(() => `${person}, ${person}`), zones.join(' '));
    // A copy is no reading that carries the name: its small letters, first in the text, would be all the places it is looked for in.
    const city = nameTag(world, 'LOCATION', canonicalName('\u0130zmir', 'LOCATION')), small = 'i\u0307zmir';
    const cities = modelBeside(['\u0130zmir', small].map((surface) => ({ surface, as: 'city' as const, where: alone(`zone: ${surface}`) })));
    assert.deepEqual(zones(await write(world, cities, [{ zone: 'gate \u0130zmir', note: small }, { zone: '\u0130zmir' }, { zone: small }], told())), [`gate ${city}`, city, city]);
    // A number that a key hides: its digits in words, and none of a field of numbers.
    const number = valueTag(world, 'driving_licence', '1042');
    assert.deepEqual((await write(world, NO_NAMES, [{ zone: '1042', note: 'Bay 1042', count: 1042 }], told(number))).records, [{ zone: number, note: `Bay ${number}`, count: 1042 }]);
});

// @lesson -- red with a key's second reading, beside what the write's other keys hide, taken for its first (recordKeys.ts, keyWriting): the first
// name that another key hides, carried into the whole name, leaves its surname in clear.
test('@lesson a key read again beside what another key hides hides no less than before', async () => {
    const world = await sealedWorld();
    const whole = nameTag(world, 'PERSON', 'ada rosmond'), first = nameTag(world, 'PERSON', 'ada');
    const ner = modelBeside([{ surface: 'Ada Rosmond', as: 'person', where: alone('zone: Ada Rosmond') }, { surface: 'Ada', as: 'person', where: alone('zone: Ada') }]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Ada Rosmond' }, { zone: 'Ada' }], told())), [whole, first]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Ada Rosmond' }, { zone: 'Ada' }], told('Ada Rosmond'))), [`${first} Rosmond`, first], 'the control: the first name is carried into it');
    const berth = modelBeside([{ surface: 'Ada 77-B', as: 'driving_licence', where: alone('zone: Ada 77-B') }, { surface: 'Ada', as: 'person', where: alone('zone: Ada') }]);
    assert.deepEqual(zones(await write(world, berth, [{ zone: 'Ada 77-B' }, { zone: 'Ada' }], told())), [valueTag(world, 'driving_licence', 'Ada 77-B'), first], 'a code that holds the name');
});

// @lesson -- red with a key read alone whatever time is left of the call (ingestMask.ts, spareOf): a write of many new keys outlives its route.
test('@lesson a key is read alone only while more than half of its call\'s time is left: past it, it stays as its record reads it', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: 'Bertil', as: 'person', where: alone('zone: Bertil') }]);
    const timeOf = (left: number) => callTime(() => 0, left, left, 1_000);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Bertil', price: '7' }], told(), { time: timeOf(501) })), [nameTag(world, 'PERSON', 'bertil')]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Bertil', price: '7' }], told(), { time: timeOf(500) })), ['Bertil']);
});

// @lesson -- red with no entry of how a row writes its key (recordKeys.ts, keyEntries), with one that ties a hidden key to its word, or with the
// entries of another type's or field's key taken for this one's: a filter asks what no row holds, or the core learns whose word a tag is.
test('@lesson a typed write\'s vocabulary says how its rows write each field of their key: the word where they show it, the identity\'s tag where they hold one, never both of one row, none of a sum or of a value masked in part', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const person = identify(keys, 'PERSON', 'bertil').id;
    const of = { type: 'zone_price', field: 'zone' };
    const ner = modelBeside([{ surface: 'Bertil', as: 'person' }, { surface: '77120', as: 'amount' }]);
    const own = (written: Written) => { const text = new Set(maskedTextEntries(keys, written.masked).vocabulary.entries); return written.entries.filter((entry) => !text.has(entry)); };
    const both = await write(world, ner, [{ zone: 'Bertil', price: '7' }, { zone: 'LB [1042]', price: '7' }, { zone: 'LB [1042]', price: '8' }], told());
    assert.deepEqual(own(both).sort(), [keyTagEntry(keys, of, { type: 'PERSON', id: person }), keyWordEntry(keys, of, 'LB [1042]')].sort(), 'the tag, and the word as it was written, each once');
    assert.ok(!both.entries.includes(keyWordEntry(keys, of, 'Bertil')) && !both.entries.includes(entryOf(keys, 'bertil')), 'nothing of the word the tag hides');
    assert.deepEqual(both.entries, [...both.entries].sort(), 'in their order');
    assert.deepEqual(own(await write(world, ner, [{ zone: '77120', price: '7' }, { zone: 'gate Bertil', price: '7' }], told())), [], 'none of a sum, nor of a part');
    assert.deepEqual(own(await write(world, ner, [{ zone: 'LB 1042', price: '7' }], undefined)), [], 'none of a field that is no key\'s');
    const literal = `[PERSON_${'0'.repeat(16)}]`;
    assert.deepEqual(own(await write(world, ner, [{ zone: literal, price: '7' }], told())), [keyWordEntry(keys, of, literal)], 'a text\'s letters, as they were written and not as the text escapes them');
    const lists = await write(world, ner, [{ zone: 'quay', stops: ['Bertil', 'quay'] }], [{ field: 'stops', stored: [] }]);
    assert.deepEqual(own(lists).sort(), [keyTagEntry(keys, { ...of, field: 'stops' }, { type: 'PERSON', id: person }), keyWordEntry(keys, { ...of, field: 'stops' }, 'quay')].sort(), 'a list\'s, item by item');
    const names = [of, { ...of, field: 'stops' }, { ...of, type: 'lamp' }];
    assert.equal(new Set(names.flatMap((name) => [keyWordEntry(keys, name, 'quay'), keyTagEntry(keys, name, { type: 'PERSON', id: person }), keyTagEntry(keys, name, { type: 'LOCATION', id: person })])).size, 9, 'each type\'s and field\'s own');
});

/** The masker's dependencies of a question, as a tool's call reads it. */
function questionDeps(world: World, ner: NerPort = NO_NAMES, known: ReadonlyArray<readonly [string, NameType]> = []): MaskDeps {
    return productMaskDeps({ ner, keys: keysOf(world), rootGeneration: 0, random, knownTypes: new Map(known), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE, registryGeneration: 0 });
}
const vocabularyOf = (entries: Iterable<string>, ids: Iterable<string> = []): QuestionVocabulary => ({ entries: new Set(entries), ids: new Set(ids) });
const idOf = (tag: string) => { const [read] = parseTags(tag); return read?.kind === 'tier12' ? read.id : ''; };

// @lesson -- red with a filter's value masked as a question of it alone (question.ts, maskFieldValue): `LB-1042` reads as a licence's number, so
// the filter asks a tag no row holds while every row shows the code; and a key the rows hide is asked in clear, or under another reading's tag.
test('@lesson a filter asks a key as its rows write it: under the tag they hold, of whichever reading, else in clear where they show the word, whatever tag of it other texts hold; and by another field, or another type, as before', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const ner = modelBeside([{ surface: 'LB-1042', as: 'driving_licence' }, { surface: 'Bertil', as: 'organization' }]);
    const licence = valueTag(world, 'driving_licence', 'LB-1042'), person = nameTag(world, 'PERSON', 'bertil'), organization = nameTag(world, 'ORGANIZATION', 'bertil');
    const ask = async (value: string, vocabulary: QuestionVocabulary, by = of, known: ReadonlyArray<readonly [string, NameType]> = []) => (await maskFieldValue(by, value, questionDeps(world, ner, known), vocabulary, signal())).masked;
    const word = keyWordEntry(keys, of, 'LB-1042');
    assert.equal(await ask('LB-1042', vocabularyOf([word])), 'LB-1042');
    assert.equal(await ask('lb-1042', vocabularyOf([word], [idOf(licence)])), 'lb-1042', 'a page\'s tag of it no matter');
    for (const by of [{ ...of, field: 'note' }, { ...of, type: 'lamp' }]) assert.equal(await ask('LB-1042', vocabularyOf([word]), by), licence, JSON.stringify(by));
    assert.equal(await ask('LB-1042', vocabularyOf([word, keyTagEntry(keys, of, { type: 'IDENTIFIER', id: idOf(licence) })])), licence, 'the tag, which every later row takes, over the word');
    // The tag the rows hold, of another reading than the question's; both held, the question's own.
    const held = (tag: string, type: NameType) => keyTagEntry(keys, of, { type, id: idOf(tag) });
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'PERSON')], [idOf(organization)])), person);
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'PERSON'), held(organization, 'ORGANIZATION')])), organization, 'both held: the question\'s own');
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'LOCATION')])), `[LOCATION_${idOf(person)}]`, 'under the type the rows hold it');
    // Brackets asked in clear are escaped as a text's: what a person writes as a tag is a text's letters, and no tag.
    for (const written of ['LB [1042]', person]) assert.equal(await ask(written, vocabularyOf([keyWordEntry(keys, of, written)], [idOf(person)])), escapeLiterals(written));
    assert.notEqual(escapeLiterals(person), person, 'the control');
});

// @lesson -- red with the stores' own words not heard where no row says how it writes a key (question.ts, maskFieldValue): rows written before, and
// the fields that are no key, asked under a tag nobody holds beside a word that everybody reads; red with a tag they hold given up for the word.
test('@lesson where no row says how it writes a value, a filter asks what the stores hold: the question\'s own tag held, the tag; else the value where they show it whole, or on its field\'s line; else another reading\'s tag that they hold; else the question\'s', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    // A sum's sign after a number, letters in circles and a word past its bound: none is a word of the vocabulary's.
    const circled = [...'bertil'].map((letter) => String.fromCodePoint(letter.charCodeAt(0) - 97 + 0x24d0)).join('');
    const unread = [{ surface: '435 €', as: 'amount' }, { surface: '435$', as: 'amount' }, { surface: circled, as: 'person' }, { surface: '7'.repeat(PHRASE_MOST_UNITS + 1), as: 'driving_licence' }] as const;
    const ner = modelBeside([{ surface: 'LB-1042', as: 'driving_licence' }, { surface: '#435', as: 'username' }, { surface: 'Bertil', as: 'organization' }, ...unread]);
    const licence = valueTag(world, 'driving_licence', 'LB-1042');
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    const ask = async (value: string, vocabulary: QuestionVocabulary, known: ReadonlyArray<readonly [string, NameType]> = []) => (await maskFieldValue(of, value, questionDeps(world, ner, known), vocabulary, signal())).masked;
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-1042 is out'))), 'LB-1042', 'shown whole');
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-1042 is out'), [idOf(licence)])), licence, 'its tag held');
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-10 is out'))), licence, 'not shown');
    const handle = await ask('#435', vocabularyOf(shows('Bay 435 is out')));
    assert.match(handle, /^\[IDENTIFIER_[0-9a-f]{16}\]$/u, 'a value that begins with a sign, its number alone shown');
    assert.equal(await ask('#435', vocabularyOf(shows('zone: #435'))), '#435', 'shown on its field\'s line');
    assert.equal(await ask('#435', vocabularyOf(shows('zone: #435'), [idOf(handle)])), handle, 'and its tag held');
    for (const { surface } of unread) assert.match(await ask(surface, vocabularyOf([...shows('zone: 435'), ...shows(`zone: ${surface}`)])), /^\[(?:[A-Z]+_[0-9a-f]{16}(?:_1)?|REDACTED)\]$/u, surface);
    // Another reading's tag that the stores hold, a name's of the type the registry saved for it.
    const code = valueTag(world, 'username', 'LB-1042');
    assert.equal(await ask('LB-1042', vocabularyOf([], [idOf(code)])), code, 'the tag they hold, of another reading');
    assert.equal(await ask('quay', vocabularyOf([], [identify(keys, 'PERSON', 'quay').id]), [[identify(keys, 'PERSON', 'quay').id, 'LOCATION']]), nameTag(world, 'LOCATION', 'quay'));
    assert.equal(await ask('quay', vocabularyOf([], [])), 'quay');
    // The ids at their bound: a tag may be among those cut, so that none is dropped.
    const many = Array.from({ length: VOCABULARY_MOST_IDS }, (_, n) => n.toString(16).padStart(16, '0'));
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-1042 is out'), many)), licence);
});
