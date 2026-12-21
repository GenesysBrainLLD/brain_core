import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADDRESS_PARTS, CATEGORIES, DEFAULT_PROFILE, FLOOR, masks, NESTED_BY_NATURE, profileOf, type Category } from './categories.ts';
import { UNSET_PROFILE, WITHOUT_A_READER } from '../../../packages/masker-wire/src/index.ts';
import { DETECTOR_CATEGORY } from './detectors/types.ts';
import { NER_MODEL } from './ner/model.ts';
import { NerUnavailable } from './ner/port.ts';
import { nerDouble } from './ner/testing/nerDouble.ts';
import { maskDetailed } from './pipeline/mask.ts';
import { productMaskDeps } from './pipeline/product.ts';
import { TEST_KEYS } from './tags/testing/testKeys.ts';

test('@lesson the floor: cards, bank accounts, IBANs, bank codes, national and tax numbers, passports, driving licences', () => {
    assert.deepEqual([...FLOOR].sort(), ['bank_account', 'bank_code', 'card', 'driving_licence', 'iban', 'national_id', 'passport', 'tax_id']);
    assert.ok([...FLOOR].every((c) => (CATEGORIES as readonly string[]).includes(c)));
});

test('@lesson the default masks every category; a profile masks every category but those it switches off', () => {
    for (const c of CATEGORIES) assert.equal(masks(DEFAULT_PROFILE, c), true, c);
    const profile = profileOf(['city', 'organization']);
    assert.equal(masks(profile, 'city'), false);
    assert.equal(masks(profile, 'organization'), false);
    for (const c of CATEGORIES.filter((x) => x !== 'city' && x !== 'organization')) assert.equal(masks(profile, c), true, c);
});

test('@lesson a profile never switches the floor off: refused where it is made, and masked by the check if one is made by hand', () => {
    for (const c of FLOOR) assert.throws(() => profileOf([c]), RangeError, c);
    assert.throws(() => profileOf(['town']), RangeError);
    // A profile built without profileOf -- a literal, a deserialized one -- still masks the floor: the check is masks()'s own.
    const byHand = { version: 0, off: new Set<Category>([...FLOOR, 'city']) };
    for (const c of FLOOR) assert.equal(masks(byHand, c), true, c);
    assert.equal(masks(byHand, 'city'), false);
    // Every category outside the floor switched off: the floor alone masked.
    const all = profileOf(CATEGORIES.filter((c) => !FLOOR.has(c)));
    assert.deepEqual(CATEGORIES.filter((c) => masks(all, c)).sort(), [...FLOOR].sort());
});

test('@lesson a container decides for what it holds by nature, never for a person, a username or the floor', () => {
    assert.deepEqual([...NESTED_BY_NATURE.organization].sort(), ['city', 'country', 'region', 'site']);
    // The e-mail decides for its domain, the organization and the places of its parts, for no username.
    assert.deepEqual([...NESTED_BY_NATURE.email].sort(), ['city', 'country', 'domain', 'organization', 'region', 'site']);
    // A URL's host decides for the organization in it, never for a person.
    assert.deepEqual([...NESTED_BY_NATURE.domain].sort(), ['organization']);
    for (const [container, held] of Object.entries(NESTED_BY_NATURE)) {
        for (const never of ['person', 'username', ...FLOOR] as Category[]) assert.equal(held.has(never), false, `${container} decides for ${never}`);
    }
    assert.deepEqual([...ADDRESS_PARTS].sort(), ['city', 'country', 'postcode', 'region', 'street']);
});

test('@lesson a profile is sealed once made, the default above all: a cast that switches a category off throws', () => {
    // Red with Object.freeze reaching the profile, not its Set: a cast adds a category to the default every write shares ("Mary Stone signed."
    // in clear after it).
    assert.throws(() => (DEFAULT_PROFILE.off as Set<Category>).add('person'), TypeError);
    assert.throws(() => (profileOf(['city']).off as Set<Category>).delete('city'), TypeError);
    assert.throws(() => (profileOf(['city']).off as Set<Category>).clear(), TypeError);
    // A Set's own methods, called on it: red with a subclass's overrides alone, which do not reach them, Set.prototype.add.call switching
    // persons off in the default.
    assert.throws(() => Set.prototype.add.call(DEFAULT_PROFILE.off, 'person'), TypeError);
    assert.throws(() => Set.prototype.delete.call(profileOf(['city']).off, 'city'), TypeError);
    assert.throws(() => Set.prototype.clear.call(profileOf(['city']).off), TypeError);
    assert.equal(masks(DEFAULT_PROFILE, 'person'), true);
    assert.equal(masks(profileOf(['city']), 'city'), false);
});

/** A value of each category a reader reads, invented: what a reading of it masks. */
const READ: Readonly<Partial<Record<Category, string>>> = {
    person: 'Wendeline Corrbrook', username: 'wcorr_77', organization: 'Larchmere Yard', country: 'Portugal', region: 'Valdoria Province', city: 'Quillonford',
    site: 'Saltmarsh Pavilion', street: '14 Quillon Row', postcode: 'QX4 7RT', email: 'w.c@larchmere.example', phone: '+44 20 7946 0123',
    domain: 'larchmere.example', ip_address: '192.0.2.44', dob: '4 March 1981', age: '41 years', amount: '1,250.00 EUR', card: '4929 1357 0246 8137',
    bank_account: '31926819', iban: 'DE92 7654 3210 1029 3847 56', bank_code: '20-41-77', national_id: 'QQ 12 34 56 C', tax_id: 'GB980780684',
    passport: 'X4R2K9L71', driving_licence: 'CORRB812046WC9AB',
};

/** The categories a value read as it is masked of, on a text that writes it, under the default profile, the model's double reading it so. */
async function maskedAs(text: string, surface: string | null, category: string): Promise<string[]> {
    const ner = nerDouble({ names: surface === null ? [] : [{ surface, category: category as Category }] });
    const { spans } = await maskDetailed(text, productMaskDeps({ keys: TEST_KEYS, ner, random: (n) => new Uint8Array(n), rootGeneration: 0, knownTypes: new Map(),
        vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), new AbortController().signal);
    return [...new Set(spans.flatMap((s) => s.cats ?? []))];
}

// @lesson -- red with a category the profile offers that no reader reads and no declaration names, or one declared that a reader reads
// (packages/masker-wire/src/profile.ts, WITHOUT_A_READER): a project's choice of a category that masks nothing, undeclared, or a reader
// read past its declaration.
test('@lesson every category a profile offers has a reader -- a label the model is asked or a rule -- whose reading of a value masks it as it, and a text without it masked as nothing of it; or it is declared by its name without one, the model asked for nothing of it', async () => {
    const readers = new Set<string>([...NER_MODEL.labels.map(([, reading]) => reading), ...Object.values(DETECTOR_CATEGORY)]);
    for (const category of CATEGORIES) {
        const declared = (WITHOUT_A_READER as readonly string[]).includes(category);
        assert.notEqual(readers.has(category), declared, `${category}: a reader, or declared without one`);
        if (declared) {
            // No runtime answers a reading of it: its label is none the manifest asks, and the model's double refuses it as the adapter does.
            await assert.rejects(maskedAs('Recorded: QJ-3728-R.', 'QJ-3728-R', category), NerUnavailable, category);
            continue;
        }
        const value = READ[category];
        assert.ok(value !== undefined, `a value of ${category}`);
        assert.ok((await maskedAs(`Recorded: ${value}.`, value, category)).includes(category), `${category}: read, masked as it`);
        assert.ok(!(await maskedAs('Recorded: nothing to note.', value, category)).includes(category), `${category}: none read, none masked as it`);
    }
});

// @lesson -- red with the guide's pages naming other categories as offered without a reader than the masker declares (WITHOUT_A_READER):
// a user told of a gap the code does not have, or not told of one it has.
test('@lesson the guide names as offered without a reader the categories the masker declares so, by the names a profile gives them, in their order', () => {
    for (const page of ['masking.md', 'limits.md']) {
        const text = readFileSync(new URL(`../../../docs/guide/${page}`, import.meta.url), 'utf8');
        const at = text.indexOf('offered without a reader in this version');
        assert.ok(at >= 0, `${page} declares them`);
        // Its paragraph, or its item of a list: to the next blank line or the next item.
        const ends = ['\n\n', '\n- '].map((end) => text.indexOf(end, at)).filter((i) => i >= 0);
        const named = [...text.slice(at, Math.min(...ends, text.length)).matchAll(/`([a-z_]+)`/g)].map((m) => m[1]);
        assert.deepEqual(named, [...WITHOUT_A_READER], page);
    }
});
