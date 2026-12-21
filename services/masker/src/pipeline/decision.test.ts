import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { CATEGORIES, FLOOR, profileOf, TAG_TYPE, type Category, type Profile, type Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { closedRead } from '../testing/detection/closedRead.ts';
import { privateTexts } from '../testing/privateTexts.ts';
import { decide, type Voter } from './decision.ts';
import { mask, maskDetailed, type MaskDeps, type MaskResult } from './mask.ts';

// The profile's decision through mask(), on readings a suite gives: the floor masked under every profile; a category switched off
// releasing what is read as it alone; one decision per identity, with the registry, the identity of a piece taken across the three name
// types; the containers deciding for what they hold by nature and for nothing else; the address from its parts; the second reading
// inside a switched-off container, and only there.

type Given = { readonly surface: string; readonly category: Reading; readonly score?: number; readonly nth?: number };

/** A port that reads, in each text it is given, the surfaces given -- at their nth occurrence, or at every one -- as the categories given. */
function port(given: readonly Given[], alone: (text: string) => readonly Given[] = () => []): NerPort & { readonly calls: string[][] } {
    const calls: string[][] = [];
    const base = nerDouble();
    const read = (text: string, list: readonly Given[]): NerSpan[] => list.flatMap((g) => {
        const out: NerSpan[] = [];
        let k = 0;
        for (let at = text.indexOf(g.surface); at >= 0; at = text.indexOf(g.surface, at + 1), k++) {
            if (g.nth !== undefined && g.nth !== k) continue;
            out.push({ start: at, end: at + g.surface.length, type: TAG_TYPE[g.category], category: g.category, score: g.score ?? 0.9 });
        }
        return out;
    }).sort((a, b) => a.start - b.start || a.end - b.end);
    return {
        calls, identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => {
            calls.push([...texts]);
            // The first call reads the windows; any call after it, a container's text alone.
            return texts.map((t) => (calls.length === 1 ? read(t, given) : read(t, alone(t))));
        },
    };
}

const signal = () => new AbortController().signal;
function deps(ner: NerPort, profile?: Profile, knownTypes?: ReadonlyMap<string, NameType>): MaskDeps {
    return {
        keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
        findNames: (p, text, s) => detectWindowed(p, text, WINDOW_PLAN, s),
        ...(profile === undefined ? {} : { profile }), ...(knownTypes === undefined ? {} : { knownTypes }),
    };
}
const run = (text: string, given: readonly Given[], profile?: Profile, knownTypes?: ReadonlyMap<string, NameType>) => mask(text, deps(port(given), profile, knownTypes), signal());
const off = (...categories: Category[]) => profileOf(categories);
/** Whether a surface stands in the masked text in clear, every one of its occurrences or the nth. */
const inClear = (result: MaskResult, surface: string) => result.masked.includes(surface);
const tags = (result: MaskResult) => parseTags(result.masked).map((t) => result.masked.slice(t.start, t.end));
const nameId = (canonical: string) => identify(TEST_KEYS, 'PERSON', canonical).id;

test('@lesson the floor is masked under a profile that switches off every other category: cards, IBANs, passports', async () => {
    const text = 'Alice Walker paid with card 4111 1111 1111 1111, IBAN GB82 WEST 1234 5698 7654 32, passport X1234567; call 020 7946 0958.';
    const given: Given[] = [{ surface: 'Alice Walker', category: 'person' }, { surface: 'X1234567', category: 'passport', score: 0.8 }, { surface: '020 7946 0958', category: 'phone', score: 0.9 }];
    const everything = off(...CATEGORIES.filter((c) => !FLOOR.has(c)));
    const result = await run(text, given, everything);
    for (const floor of ['4111', 'GB82', 'X1234567']) assert.ok(!inClear(result, floor), `${floor} masked: ${result.masked}`);
    for (const released of ['Alice Walker', '020 7946 0958']) assert.ok(inClear(result, released), `${released} in clear: ${result.masked}`);
    // The control: the default masks them all.
    const all = await run(text, given);
    for (const surface of ['Alice Walker', '020 7946 0958', '4111', 'GB82', 'X1234567']) assert.ok(!inClear(all, surface), surface);
});

test('@lesson a category switched off releases what is read as it alone: a piece read as a person and a city stays masked while either is', async () => {
    const text = 'Jordan met the mayor of Leeds.';
    const given: Given[] = [{ surface: 'Jordan', category: 'person' }, { surface: 'Jordan', category: 'city', score: 0.8 }, { surface: 'Leeds', category: 'city' }];
    const cities = await run(text, given, off('city'));
    assert.ok(!inClear(cities, 'Jordan') && inClear(cities, 'Leeds'), cities.masked);
    const persons = await run(text, given, off('person'));
    assert.ok(!inClear(persons, 'Jordan') && !inClear(persons, 'Leeds'), persons.masked);
    const both = await run(text, given, off('person', 'city'));
    assert.ok(inClear(both, 'Jordan') && inClear(both, 'Leeds'), both.masked);
});

test('@lesson every reading of one identity in one write has one decision: read a person here and a city there, it is masked at both', async () => {
    // One identity, its canonical in the class `name`: the city reading of the second occurrence takes the person's decision. One decision
    // a reading would leave the second in clear beside the first's tag.
    const text = 'Jordan called. Later Jordan was mentioned as a place.';
    const given: Given[] = [{ surface: 'Jordan', category: 'person', nth: 0 }, { surface: 'Jordan', category: 'city', nth: 1, score: 0.8 }];
    for (const profile of [off('city'), off('person')]) {
        const result = await run(text, given, profile);
        assert.ok(!inClear(result, 'Jordan'), result.masked);
        const [first, second] = tags(result);
        assert.equal(first, second, 'one identity, one tag');
    }
    const both = await run(text, given, off('person', 'city'));
    assert.equal(tags(both).length, 0, both.masked);
});

test('@lesson a name the registry knows was masked, and stays masked under a profile that switches its category off', async () => {
    const text = 'Acme Holdings signed the lease.';
    const given: Given[] = [{ surface: 'Acme Holdings', category: 'organization' }];
    const known = new Map([[nameId('acme holdings'), 'ORGANIZATION' as const]]);
    const result = await run(text, given, off('organization'), known);
    assert.ok(!inClear(result, 'Acme Holdings'), result.masked);
    assert.ok(tags(result)[0]!.startsWith('[ORGANIZATION_'), result.masked);
    // The control: unknown to the registry, it is released.
    assert.ok(inClear(await run(text, given, off('organization')), 'Acme Holdings'));
});

test('@lesson the identity of a piece is taken across the three name types: the registry asked under each, and one decision for every canonical', async () => {
    // "Smith, John" read as an organization canonicalizes as "smith john"; under the person's rules, as "john smith". The registry knows the
    // person (the person's canonical, saved by an earlier write): masked under the profile that switches organizations off, tagged as the
    // identity the project holds, never a new identity of the organization's canonical.
    const text = 'Smith, John signed.';
    const given: Given[] = [{ surface: 'Smith, John', category: 'organization' }];
    const known = new Map([[nameId('john smith'), 'PERSON' as const]]);
    const result = await run(text, given, off('organization'), known);
    assert.equal(result.masked, `[PERSON_${nameId('john smith')}] signed.`);
    // In one write too: "Dr. Ann Lee" read as a person at one place (canonical "ann lee", the title off) and as an organization alone at
    // another (canonical "dr ann lee") is one identity, by the canonicals the piece has under the three types: masked at both.
    const two = 'Dr. Ann Lee wrote. Dr. Ann Lee replied.';
    const read: Given[] = [{ surface: 'Dr. Ann Lee', category: 'person', nth: 0 }, { surface: 'Dr. Ann Lee', category: 'organization', nth: 1 }];
    const both = await run(two, read, off('organization'));
    assert.ok(!inClear(both, 'Ann Lee'), both.masked);
});

test('@lesson a switched-off organization decides for the places of its name, and they take its decision: released with it, masked when the identity is masked elsewhere', async () => {
    const text = 'Bank of Leeds opened a branch.';
    const given: Given[] = [{ surface: 'Bank of Leeds', category: 'organization' }, { surface: 'Leeds', category: 'city' }];
    // The city inside has no vote of its own: cities masked, organizations not, the name goes to clear whole.
    assert.equal((await run(text, given, off('organization'))).masked, text);
    // A place masked elsewhere in the write stays masked inside the name it holds.
    const twice = 'Bank of Leeds opened a branch in Leeds.';
    const result = await run(twice, [{ surface: 'Bank of Leeds', category: 'organization' }, { surface: 'Leeds', category: 'city' }], off('organization'));
    assert.ok(result.masked.startsWith('Bank of [LOCATION_') && !inClear(result, 'Leeds'), result.masked);
    // And one the registry knows, though the model does not read it inside: no clear twin undoes the project's tag.
    const known = new Map([[nameId('leeds'), 'LOCATION' as const]]);
    const held = await run(text, [{ surface: 'Bank of Leeds', category: 'organization' }], off('organization'), known);
    assert.equal(held.masked, `Bank of [LOCATION_${nameId('leeds')}] opened a branch.`);
});

test('@lesson the decision asks the registry for an identity a switched-off container decides for: a place of the name the project knows stays masked', () => {
    // The layer alone (pipeline/decision.ts): the scan of the words a switched-off container holds (pipeline/spans.ts) masks a known name
    // inside it too, and through mask() it would hide a decision that forgot the registry for the readings a container decides for.
    const org: Voter = { start: 0, end: 13, category: 'organization', keys: ['name|bank of leeds'], names: ['bank of leeds'], container: 'organization' };
    const city: Voter = { start: 8, end: 13, category: 'city', keys: ['name|leeds'], names: ['leeds'] };
    const asked: string[] = [];
    const known = (canonical: string): NameType | undefined => { asked.push(canonical); return canonical === 'leeds' ? 'LOCATION' : undefined; };
    const held = decide([org, city], off('organization'), known);
    assert.deepEqual(held.decidedFor, [false, true]);
    assert.deepEqual(held.on, [false, true], 'the place the registry knows is masked, its name released');
    // The control: unknown to the registry, the place goes with its name.
    assert.deepEqual(decide([org, city], off('organization'), () => undefined).on, [false, false]);
    // Under the default every identity is masked by its own vote, and nothing is asked.
    asked.length = 0;
    assert.deepEqual(decide([org, city], profileOf([]), known).on, [true, true]);
    assert.deepEqual(asked, []);
});

test('@lesson a switched-off organization never frees a person, a username, the floor or a value of another kind it holds', async () => {
    // The model's reading of an organization often runs past the name, over a number, a person, a heading ("STAFF MEALS 584213 RIVERSIDE
    // DEPOT"): what it swallows that is not of its nature keeps its own category's decision.
    const text = 'ACME LTD Mary Stone acme_ops GB82 WEST 1234 5698 7654 32 020 7946 0958 CENTRE';
    const given: Given[] = [
        { surface: text, category: 'organization', score: 0.6 }, { surface: 'Mary Stone', category: 'person' }, { surface: 'acme_ops', category: 'username' },
        { surface: '020 7946 0958', category: 'phone' },
    ];
    const result = await run(text, given, off('organization'));
    for (const kept of ['Mary Stone', 'acme_ops', 'GB82', '020 7946']) assert.ok(!inClear(result, kept), `${kept} masked: ${result.masked}`);
    assert.ok(inClear(result, 'ACME LTD') && inClear(result, 'CENTRE'), result.masked);
});

test('@lesson a switched-off e-mail decides for its domain, the organization and the places of its parts, never for a username nor a person', async () => {
    // The persons of a mail archive, which the model reads as usernames, stay masked.
    const text = 'Write to john.smith@acme-widgets.com or quillonr@acme-widgets.com today.';
    const given: Given[] = [{ surface: 'john.smith', category: 'person' }, { surface: 'quillonr', category: 'username' }, { surface: 'acme', category: 'organization' }];
    const result = await run(text, given, off('email'));
    assert.ok(!inClear(result, 'john.smith') && !inClear(result, 'quillonr'), result.masked);
    assert.ok(inClear(result, 'acme-widgets.com'), result.masked);
    // The control: switched off with the e-mails, the person goes too; the username stays while usernames are masked.
    const persons = await run(text, given, off('email', 'person'));
    assert.ok(inClear(persons, 'john.smith') && !inClear(persons, 'quillonr'), persons.masked);
});

test('@lesson for an organization\'s name inside a URL\'s host the domain decides; for a person it does not', async () => {
    // Switched off, the domains take with them the organization in their host ("quillon" of www.quillon.org); a person's name in a host
    // stays masked while persons are.
    const text = 'See https://www.quillon.org/about and www.janedoe.com now.';
    const given: Given[] = [{ surface: 'quillon', category: 'organization' }, { surface: 'janedoe', category: 'person' }];
    const result = await run(text, given, off('domain'));
    assert.ok(inClear(result, 'www.quillon.org'), result.masked);
    assert.ok(!inClear(result, 'janedoe'), result.masked);
    // The control: the domains masked, both hosts are.
    const all = await run(text, given);
    assert.ok(!inClear(all, 'quillon') && !inClear(all, 'janedoe'), all.masked);
});

test('@lesson an address is masked whole, as one tag, while the profile masks every part; else part by part, and what no part explains stays masked', async () => {
    const text = 'Send it to 1600 Pennsylvania Ave, Washington, DC 20535 by Friday.';
    const given: Given[] = [{ surface: '1600 Pennsylvania Ave', category: 'street' }, { surface: 'Washington', category: 'city' }, { surface: '20535', category: 'postcode', score: 0.95 }];
    const whole = await run(text, given);
    assert.equal(tags(whole).length, 1, whole.masked);
    assert.ok(whole.masked.startsWith('Send it to [ADDRESS_') && whole.masked.endsWith(' by Friday.'), whole.masked);
    // Cities off: the city alone in clear; "DC", which no reading explains, masked while a part of the address is.
    const cities = await run(text, given, off('city'));
    assert.ok(inClear(cities, 'Washington') && !inClear(cities, 'DC') && !inClear(cities, '20535') && !inClear(cities, 'Pennsylvania'), cities.masked);
    // Postcodes off: the postcode alone in clear.
    const postcodes = await run(text, given, off('postcode'));
    assert.ok(inClear(postcodes, '20535') && !inClear(postcodes, 'Washington') && !inClear(postcodes, 'Pennsylvania'), postcodes.masked);
    // Every part off: nothing of the address left masked.
    const none = await run(text, given, off('street', 'postcode', 'city', 'region', 'country'));
    assert.equal(none.masked, text);
});

test('@lesson a code of capitals joins an address\'s parts on their line alone: a form\'s label between a town and its postcode, a line each, is no state\'s code', async (t) => {
    // A form's label on a line of its own between a town and its postcode, taken for a state's code (the "DC" of "Washington, DC 20535"),
    // joined the town and the postcode into one address and masked the label. The form is a private dataset (tools/privateDatasets.txt).
    const form = closedRead(t, () => privateTexts().decision);
    if (form === null) return;
    const given: Given[] = [{ surface: form.town, category: 'city' }, { surface: form.postcode, category: 'postcode', score: 0.99 }];
    const result = await run(form.text, given);
    assert.ok(result.masked.includes(`\r\n${form.label}\r\n`), result.masked);
    assert.equal(tags(result).length, 2, result.masked);
    // The control: on one line, the code is the address's, one tag over the town, the code and the postcode.
    const line = await run(form.line, given);
    assert.equal(tags(line).length, 1, line.masked);
    assert.ok(line.masked.startsWith('Send it to [ADDRESS_') && line.masked.endsWith('] now.'), line.masked);
});

test('@lesson a part a longer name of another kind holds across the address\'s edge is that name\'s word: it joins no address beside it', async () => {
    // A region read beside a street and its postcode, the first word of a council's name the model read too: red with it taken into the
    // address, the council losing its first word to it, its name written as an address and "Council".
    const text = 'The Green Ashby ZX4 7QP Hollowmere Council will reply.';
    const given: Given[] = [{ surface: 'The Green Ashby ZX4 7QP', category: 'address', score: 0.95 }, { surface: 'ZX4 7QP', category: 'postcode', score: 0.95 },
        { surface: 'Hollowmere', category: 'region' }, { surface: 'Hollowmere Council', category: 'organization', score: 0.6 }];
    const result = await run(text, given);
    assert.equal(tags(result).length, 2, result.masked);
    assert.ok(tags(result)[1]!.startsWith('[ORGANIZATION_') && result.masked.endsWith('] will reply.'), result.masked);
    // The control: the region alone beside the address is the address's part.
    const alone = await run('The Green Ashby ZX4 7QP Hollowmere will reply.', given.slice(0, 3));
    assert.equal(tags(alone).length, 1, alone.masked);
});

test('@lesson a part a name of another kind reads over its whole stretch more surely is that name\'s: a person read weakly as a town below a street is no address', async () => {
    // "Sam Wetherby" read as a person at 0.976 and as a town at 0.235, on the line below a street read in a table's row: red with it taken
    // for the address's town, the person masked as an address, one tag with the street. The precedence writes that stretch by the surer reading, the person: so does the address.
    const text = 'Rep\tCity\tVisits\nJoan Pryce\tReading\t4\nSam Wetherby\tDeal\t2';
    const given: Given[] = [{ surface: 'Reading\t4', category: 'street', score: 0.96 }, { surface: 'Sam Wetherby', category: 'person', score: 0.976 },
        { surface: 'Sam Wetherby', category: 'city', score: 0.235 }];
    const result = await run(text, given);
    const [street, person] = tags(result);
    assert.ok(street!.startsWith('[ADDRESS_') && person!.startsWith('[PERSON_'), result.masked);
    assert.ok(result.masked.includes(`${street}\n${person}\t`), result.masked);
    // The control: read more surely as a town than as a person, it is the address's town, one tag with the street.
    const town = await run(text, [given[0]!, { ...given[1]!, score: 0.2 }, { ...given[2]!, score: 0.9 }]);
    assert.equal(tags(town).length, 1, town.masked);
});

test('@lesson within one category the rule\'s span is the value: the model\'s domain read over a whole URL gives way to the rule\'s host', async () => {
    // A rule reads a closed format with its check; the model's reading of the same category over it is the same value read worse (a URL
    // whole for its host): it gives way, and keeps no piece of the URL around the host.
    const text = 'Read https://www.quillon.org/about/licenses today.';
    const result = await run(text, [{ surface: 'https://www.quillon.org/about/licenses', category: 'domain', score: 0.95 }]);
    assert.ok(result.masked.startsWith('Read https://[DOMAIN_') && result.masked.endsWith(']/about/licenses today.'), result.masked);
    assert.equal(result.counts.ruled, 1);
});

test('@lesson a name\'s tag is the vote of its identity\'s masked readings, weighed by their scores: read a person surer than a company, a person', async () => {
    const text = 'Paid Hollis Grant for the survey; Hollis Grant replied.';
    const given: Given[] = [{ surface: 'Hollis Grant', category: 'organization', score: 0.35, nth: 0 }, { surface: 'Hollis Grant', category: 'person', score: 0.9, nth: 1 }];
    const result = await run(text, given);
    const [first, second] = tags(result);
    assert.equal(first, second, result.masked);
    assert.ok(first!.startsWith('[PERSON_'), `the vote, 0.9 against 0.35: ${result.masked}`);
    // The other way round, a company.
    const other = await run(text, [{ surface: 'Hollis Grant', category: 'organization', score: 0.9, nth: 0 }, { surface: 'Hollis Grant', category: 'person', score: 0.35, nth: 1 }]);
    assert.ok(tags(other)[0]!.startsWith('[ORGANIZATION_'), other.masked);
});

test('@lesson the propagation carries the surfaces of the names that write their stretch: a word read inside a longer name is no surface to carry', async () => {
    // Red with "CITY" read as a city inside a city council's name carried to every "City" of the contract: a word masked at each.
    const text = 'The CITY OF ASHVALE (hereinafter "City") and the City agree.';
    const result = await run(text, [{ surface: 'CITY OF ASHVALE', category: 'organization', score: 0.55, nth: 0 }, { surface: 'CITY', category: 'city', score: 0.24, nth: 0 }]);
    assert.ok(result.masked.includes('(hereinafter "City") and the City agree.'), result.masked);
    assert.equal(tags(result).length, 1, result.masked);
});

test('@lesson a postcode the model reads only inside an address read whole is masked where it stands again beside the address\'s parts', async () => {
    // Read once inside the whole address, at the other occurrences the model reads the street and the city, never the postcode, which a
    // reading of each occurrence alone leaves in clear.
    const text = 'Notice to J. Doe, 12 HIGH STREET LEEDS LS1 4AB. Reply to 12 HIGH STREET LEEDS LS1 4AB within 14 days.';
    const given: Given[] = [
        { surface: '12 HIGH STREET LEEDS LS1 4AB', category: 'address', nth: 0, score: 0.95 }, { surface: '12 HIGH STREET', category: 'street' },
        { surface: 'LEEDS', category: 'city' },
    ];
    const result = await run(text, given);
    assert.ok(!inClear(result, 'LS1 4AB'), result.masked);
    // A digit alone is any number's: "14", no rest of an address, stays where it stands.
    assert.ok(inClear(result, '14 days'), result.masked);
});

test('@lesson the second reading: the model reads a switched-off container alone, keeps the person it finds there and drops the place; only then', async () => {
    // The persons inside an organization's name the model does not read in context: the port reads "Smith Jones" as a person and "Leeds"
    // as a city only in the container's text alone.
    const text = 'Paid Smith Jones Leeds Associates for the survey.';
    const container = 'Smith Jones Leeds Associates';
    const alone = (t: string): Given[] => (t === container ? [{ surface: 'Smith Jones', category: 'person' }, { surface: 'Leeds', category: 'city' }] : []);
    const ner = port([{ surface: container, category: 'organization' }], alone);
    const result = await mask(text, deps(ner, off('organization')), signal());
    assert.equal(ner.calls.length, 2, 'one call more, for the switched-off container');
    assert.deepEqual(ner.calls[1], [container]);
    assert.ok(!inClear(result, 'Smith Jones'), result.masked);
    assert.ok(inClear(result, 'Leeds Associates'), `the place goes with its name: ${result.masked}`);
    // Under the default, and under a profile that switches no container off, no call more.
    for (const profile of [undefined, off('city', 'person')]) {
        const quiet = port([{ surface: container, category: 'organization' }], alone);
        await mask(text, deps(quiet, profile), signal());
        assert.equal(quiet.calls.length, 1, `one call under ${profile === undefined ? 'the default' : 'a profile with no container off'}`);
    }
});

test('@lesson the second reading drops a place where the model reads the whole container as one: the name is released, never masked as a place', async () => {
    // The second reading drops what its container decides for. A place read over the container's whole text is no reading inside it --
    // the container's rule holds what is shorter than it --: kept, its vote would mask the name the profile releases, under a place's tag.
    const text = 'We met at Kensington Palace today.';
    const container = 'Kensington Palace';
    const alone = (t: string): Given[] => (t === container ? [{ surface: container, category: 'site' }] : []);
    const ner = port([{ surface: container, category: 'organization' }], alone);
    const result = await mask(text, deps(ner, off('organization')), signal());
    assert.equal(ner.calls.length, 2, 'the container read again');
    assert.equal(result.masked, text);
    // The control: read as a site in the write itself, the name is one identity with the organization, masked while sites are.
    const read = await run(text, [{ surface: container, category: 'organization' }, { surface: container, category: 'site' }], off('organization'));
    assert.ok(!inClear(read, container), read.masked);
});

test('@lesson no id of a name left in clear leaves the masker: the write\'s identities and counts hold none', async () => {
    const text = 'Acme Holdings hired Mary Stone.';
    const given: Given[] = [{ surface: 'Acme Holdings', category: 'organization' }, { surface: 'Mary Stone', category: 'person' }];
    const result = await run(text, given, off('organization'));
    assert.deepEqual(result.identities.map((i) => i.id), [nameId('mary stone')]);
    assert.ok(!result.mentionLookup.some((p) => JSON.stringify(p).includes(nameId('acme holdings'))));
    assert.deepEqual(Object.keys(result.counts).sort(), ['aloneSent', 'aloneTexts', 'cards', 'coreference', 'dropped', 'emptyCanonical', 'extended', 'gated', 'propagated',
        'proposed', 'redactedLarge', 'remainders', 'residue', 'ruled', 'secondSent', 'secondTexts', 'valueless']);
    // The organization left in clear takes its erasure key and its words' keys (pipeline/clearNames.ts): none of them its id, nor holding it.
    assert.equal(result.erasureKeys.length, 1);
    assert.equal(result.pieceKeys.length, 2);
    for (const key of [...result.erasureKeys, ...result.pieceKeys]) assert.ok(!key.includes(nameId('acme holdings')), key);
    // The measures read them, by maskDetailed alone.
    const detailed = await maskDetailed(text, deps(port(given), off('organization')), signal());
    assert.deepEqual(detailed.clearNames.map((c) => c.ids), [[nameId('acme holdings')]]);
});

// The lessons of what a switched-off category could leave in clear, each red without the rule it holds.

test('@lesson a value the write masks elsewhere stays masked inside a switched-off container that holds it: a username, a bank account', async () => {
    // The scan of a switched-off container's words looks up every value masked elsewhere, a name's or not: a username masked at one place
    // in an e-mail's local part, and a bank account of the floor inside an organization's name.
    const mail = 'Ask quillonr on the forum, or write to quillonr@acme-widgets.com today.';
    const asked = await run(mail, [{ surface: 'quillonr', category: 'username', nth: 0 }], off('email'));
    assert.ok(!inClear(asked, 'quillonr'), asked.masked);
    const [first, second] = tags(asked);
    assert.equal(first, second, `one identity, one tag: ${asked.masked}`);
    const pay = 'Pay into account 40308669 by Friday. Ref: ACME LTD 40308669 TREASURY.';
    const paid = await run(pay, [{ surface: 'ACME LTD 40308669 TREASURY', category: 'organization', score: 0.6 }], off('organization'));
    assert.ok(!inClear(paid, '40308669') && inClear(paid, 'ACME LTD') && inClear(paid, 'TREASURY'), paid.masked);
});

test('@lesson one text read under two categories is one identity: a bank account read as a reference stays masked, a handle read as a person and as a username takes one decision', async () => {
    // One number is one identity whatever category reads it: an account and a reference of its digits, a handle that is a username at one
    // place and a person at another; a profile that switches references off keeps the floor's digits masked.
    const text = 'Account 40308669 was opened. See reference 40308669 in the ledger.';
    const refs = await run(text, [{ surface: '40308669', category: 'bank_account', nth: 0 }, { surface: '40308669', category: 'other_reference', nth: 1 }], off('other_reference'));
    assert.ok(!inClear(refs, '40308669'), refs.masked);
    const login = 'Login quillonr failed twice. Later quillonr called the help desk.';
    const read: Given[] = [{ surface: 'quillonr', category: 'username', nth: 0 }, { surface: 'quillonr', category: 'person', nth: 1 }];
    for (const profile of [off('person'), off('username')]) {
        const one = await run(login, read, profile);
        assert.ok(!inClear(one, 'quillonr'), one.masked);
    }
    // The control: both categories switched off, both places in clear.
    assert.equal((await run(login, read, off('person', 'username'))).masked, login);
});

test('@lesson a name masked elsewhere, or known to the registry, stays masked inside any reading a profile releases: a person inside a site\'s name', async () => {
    // The scan runs over every released reading, not the switched-off containers alone: with the sites switched off, a person masked at
    // one place is masked inside a site's name at another, and in a later write the registry's person too.
    const text = 'Edwin Marlow founded the collection. The Edwin Marlow Library opened in 1923.';
    const given: Given[] = [{ surface: 'Edwin Marlow', category: 'person', nth: 0 }, { surface: 'Edwin Marlow Library', category: 'site' }];
    const one = await run(text, given, off('site'));
    assert.ok(!inClear(one, 'Edwin Marlow') && inClear(one, 'Library'), one.masked);
    const known = new Map([[nameId('edwin marlow'), 'PERSON' as const]]);
    const later = await run('The Edwin Marlow Library opened in 1923.', [{ surface: 'Edwin Marlow Library', category: 'site' }], off('site'), known);
    assert.equal(later.masked, `The [PERSON_${nameId('edwin marlow')}] Library opened in 1923.`);
});

test('@lesson a person a switched-off organization holds is carried where it stands again: a reading of a category switched off writes no stretch', async () => {
    // The surfaces carried are chosen among the readings the profile masks: the person, masked with the organizations switched off, is
    // carried where it is written again, the organization that holds it writing no stretch.
    const text = 'Signed for ACME LTD Mary Stone DIVISION on Monday. Mary Stone called back on Tuesday.';
    const given: Given[] = [{ surface: 'ACME LTD Mary Stone DIVISION', category: 'organization', score: 0.6 }, { surface: 'Mary Stone', category: 'person', nth: 0 }];
    const result = await run(text, given, off('organization'));
    assert.ok(!inClear(result, 'Mary Stone'), result.masked);
    const [first, second] = tags(result);
    assert.equal(first, second, result.masked);
});

test('@lesson a piece a loser keeps is masked whatever a switched-off container decides: no container takes the vote that masks it', async () => {
    // A site's piece of a town's name, kept inside a switched-off organization, keeps its own vote: its identity is masked where the town is
    // written again.
    const text = 'Leeds Park Lane is new. Bank of Leeds Park Lane opened. We drove to Leeds.';
    const given: Given[] = [
        { surface: 'Leeds Park', category: 'site', score: 0.5 }, { surface: 'Bank of Leeds Park Lane', category: 'organization', score: 0.6 },
        { surface: 'Park Lane', category: 'person', score: 0.95, nth: 1 }, { surface: 'Leeds', category: 'city', score: 0.9, nth: 2 },
    ];
    const result = await run(text, given, off('organization', 'city'));
    const inside = /Bank of \[/.test(result.masked);
    assert.ok(!(inside && result.masked.endsWith('drove to Leeds.')), `masked inside the organization and in clear at its last place: ${result.masked}`);
});

test('@lesson a known rest of an address alone is no address: "4" beside no part stays as it is', async () => {
    // A rest is a part of an address where it stands beside another; a run of one rest is no address read whole.
    const text = 'Deliver to 4 Elm Road, Leeds LS1 4AB. The order has 4 boxes and 4 bags.';
    const given: Given[] = [{ surface: '4 Elm Road, Leeds LS1 4AB', category: 'address', score: 0.9 }, { surface: 'Elm Road', category: 'street' },
        { surface: 'Leeds', category: 'city' }, { surface: 'LS1 4AB', category: 'postcode' }];
    const result = await run(text, given);
    assert.ok(result.masked.endsWith('The order has 4 boxes and 4 bags.'), result.masked);
});

test('@lesson a model value over a rule\'s value of its category keeps what a number holds past it: two accounts read as one, a sum past the rule\'s', async () => {
    // The model's reading of a category a rule read gives way where the rule read, a number keeping its digits beyond: the account the rule
    // did not read and the sum past the rule's are masked; of another kind it keeps nothing (the URL's lesson).
    const accounts = await run('Account number: 12345678 / 87654321 for the refund.', [{ surface: '12345678 / 87654321', category: 'bank_account' }]);
    assert.ok(!inClear(accounts, '12345678') && !inClear(accounts, '87654321'), accounts.masked);
    const sums = await run('Pay $1,250.00 and 35.50 today.', [{ surface: '$1,250.00 and 35.50', category: 'amount' }]);
    // What no winner covers holding a digit is the piece, its words with it, as a value's piece is (the spans' lessons).
    assert.ok(!inClear(sums, '35.50') && sums.masked.startsWith('Pay [AMOUNT_') && sums.masked.endsWith('] today.'), sums.masked);
});

test('@lesson the second reading reads a switched-off e-mail\'s host with it, in its one call: the host inside it is never read again alone', async () => {
    const ner = port([]);
    await mask('Write to quillonr@acme-widgets.com today.', deps(ner, off('email')), signal());
    assert.deepEqual(ner.calls.slice(1), [['quillonr', 'acme widgets']], 'the e-mail\'s local part and its host, once each');
});

test('@lesson the second reading reads of a switched-off e-mail its local part, of a host its labels before the public suffix, their separators as spaces: a person kept where it stands, byte for byte', async () => {
    // Read whole, an e-mail or a host gives the model nothing it reads as a person (dev: 84 and 146 requests for no person and one; fresh
    // set 3: 41 local parts "first.last" in clear). Read as "first last", what the model reads as one. What the container decides for --
    // an e-mail's organization, a host's -- is left to it.
    const reads = (piece: string, person: string, org?: string) => (t: string): Given[] => (t === piece ? [{ surface: person, category: 'person' },
        ...(org === undefined ? [] : [{ surface: org, category: 'organization' as const }])] : []);
    const email = 'Write to lena.hartwick+invoices@acme-widgets.com today.';
    const mailNer = port([], reads('lena hartwick invoices', 'lena hartwick', 'invoices'));
    const mailed = await mask(email, deps(mailNer, off('email')), signal());
    assert.deepEqual(mailNer.calls.slice(1), [['lena hartwick invoices', 'acme widgets']]);
    assert.match(mailed.masked, /^Write to \[PERSON_[0-9a-f]{16}\]\+invoices@acme-widgets\.com today\.$/u);
    const host = 'Read https://www.lena-hartwick.co.uk/about today.';
    const hostNer = port([], reads('www lena hartwick', 'lena hartwick', 'www lena hartwick'));
    const hosted = await mask(host, deps(hostNer, off('domain')), signal());
    assert.deepEqual(hostNer.calls.slice(1), [['www lena hartwick']], 'the host\'s labels before ".co.uk"');
    assert.match(hosted.masked, /^Read https:\/\/www\.\[PERSON_[0-9a-f]{16}\]\.co\.uk\/about today\.$/u);
    // Only under its profile: under the default, and under a profile that switches no container off, one call (an e-mail's host is a host:
    // the domains switched off read it again).
    for (const [text, profile] of [[email, undefined], [host, undefined], [email, off('city', 'person')], [host, off('email')]] as const) {
        const quiet = port([], reads('lena hartwick invoices', 'lena hartwick'));
        await mask(text, deps(quiet, profile), signal());
        assert.equal(quiet.calls.length, 1, `${text} under ${profile === undefined ? 'the default' : 'a profile that keeps its container'}`);
    }
});

test('@lesson an address read whole with every part switched off is read again alone: a person the model reads only there is masked, the address\'s parts and the address released', async () => {
    // Every part switched off, an address read whole would be released with what the model read only inside it, "c/o Elena Hartwick" in
    // clear: the second reading reads it again, as a container.
    const text = 'Deliver to unit 8 c/o Elena Hartwick, 24 Willow Road, Ashvale AB1 2CD.';
    const address = 'unit 8 c/o Elena Hartwick, 24 Willow Road, Ashvale AB1 2CD';
    const alone = (t: string): Given[] => (t === address ? [{ surface: 'Elena Hartwick', category: 'person' }, { surface: '24 Willow Road', category: 'street' },
        { surface: 'Ashvale', category: 'city' }, { surface: 'AB1 2CD', category: 'postcode' }, { surface: address, category: 'address' }] : []);
    const everyPart = off('street', 'postcode', 'city', 'region', 'country');
    const ner = port([{ surface: address, category: 'address' }], alone);
    const result = await mask(text, deps(ner, everyPart), signal());
    assert.deepEqual(ner.calls.slice(1), [[address]]);
    assert.match(result.masked, /^Deliver to unit 8 c\/o \[PERSON_[0-9a-f]{16}\], 24 Willow Road, Ashvale AB1 2CD\.$/u);
    // No call more under the default, nor under a profile that keeps a part of the address: there the address is its parts.
    for (const profile of [undefined, off('street', 'postcode', 'city', 'region')]) {
        const quiet = port([{ surface: address, category: 'address' }], alone);
        await mask(text, deps(quiet, profile), signal());
        assert.equal(quiet.calls.length, 1, profile === undefined ? 'the default' : 'a part kept');
    }
});

test('@lesson an address released whole, every part switched off, still holds a value the write masks elsewhere: a username inside it', async () => {
    // The model's address read whole is released with every part switched off; a value is no surface the propagation carries, so the scan
    // masks a username masked at another place inside the address (a name is carried into it already).
    const text = 'Contact mstone99 for access. Ship to: unit 4 c/o mstone99, 12 High Street, Leeds LS1 4AB.';
    const given: Given[] = [{ surface: 'mstone99', category: 'username', nth: 0 }, { surface: 'unit 4 c/o mstone99, 12 High Street, Leeds LS1 4AB', category: 'address', score: 0.9 },
        { surface: '12 High Street', category: 'street' }, { surface: 'Leeds', category: 'city' }, { surface: 'LS1 4AB', category: 'postcode' }];
    const result = await run(text, given, off('street', 'postcode', 'city', 'region', 'country'));
    assert.ok(!inClear(result, 'mstone99') && inClear(result, '12 High Street, Leeds LS1 4AB'), result.masked);
    const [first, second] = tags(result);
    assert.equal(first, second, result.masked);
});

test('@lesson the second reading\'s readings mask where they stand, and are carried nowhere: read out of context, a legal form read as a person stays a word elsewhere', async () => {
    // Read alone, an organization's name may give its legal form as a person; that reading masks where it stands and is carried nowhere,
    // "LTD" a word at the ledger's other occurrences with the organizations switched off.
    const text = 'Paid Brannock Supplies LTD for paper. Paid Ostler Mews LTD for ink. LTD stands for limited.';
    const container = 'Brannock Supplies LTD';
    const alone = (t: string): Given[] => (t === container ? [{ surface: 'LTD', category: 'person', score: 0.3 }] : []);
    const ner = port([{ surface: container, category: 'organization' }, { surface: 'Ostler Mews LTD', category: 'organization' }], alone);
    const result = await mask(text, deps(ner, off('organization')), signal());
    assert.ok(result.masked.startsWith('Paid Brannock Supplies [PERSON_'), result.masked);
    assert.ok(result.masked.endsWith('Paid Ostler Mews LTD for ink. LTD stands for limited.'), result.masked);
});

test('@lesson an organization the write masks under a profile that switches organizations off is carried where it stands again: the registry keeps it masked there too', async () => {
    // The surfaces carried are chosen among every reading and those the profile masks: an organization the registry keeps masked is a
    // surface to carry, masked where it is written again.
    const text = 'Quillon Hollis paid the invoice. Quillon Hollis was thanked.';
    const known = new Map([[nameId('quillon hollis'), 'ORGANIZATION' as const]]);
    const result = await run(text, [{ surface: 'Quillon Hollis', category: 'organization', nth: 0 }], off('organization'), known);
    assert.ok(!inClear(result, 'Quillon Hollis'), result.masked);
    const [first, second] = tags(result);
    assert.equal(first, second, result.masked);
});

test('@lesson a value masked by its identity alone is written as the name that masks it: the registry learns it, and a later write masks it', async () => {
    // With the domains switched off, a company's name the host rule reads too is written as the organization the model reads: registered,
    // and masked inside a host in a later write.
    const registry = (result: MaskResult) => new Map(result.identities.filter((i) => i.class === 'name').map((i) => [i.id, i.type as NameType]));
    const one = await run('Kestrelhaus.com refunded the order on Monday.', [{ surface: 'Kestrelhaus.com', category: 'organization', score: 0.9 }], off('domain'));
    assert.ok(one.masked.startsWith('[ORGANIZATION_'), one.masked);
    const later = await run('For returns visit www.kestrelhaus.com/returns today.', [], off('domain'), registry(one));
    assert.ok(!inClear(later, 'kestrelhaus.com') && /www\.\[ORGANIZATION_/.test(later.masked), later.masked);
    // Under the default the host votes for itself, and keeps its own tag.
    assert.ok((await run('Kestrelhaus.com refunded the order on Monday.', [{ surface: 'Kestrelhaus.com', category: 'organization', score: 0.9 }])).masked.startsWith('[DOMAIN_'));
});

test('@lesson a value\'s text a released reading holds that is a masked name\'s too is held as the name: the registry learns it, and a later write masks it', async () => {
    // A domain the model reads as an organization inside an e-mail is held as the organization: registered, and masked on the document's
    // later pages with the domains switched off.
    const first = 'Write to sales@quillon-works.com or see https://www.quillon-works.com/catalog for prices.';
    const given: Given[] = [{ surface: 'quillon-works.com', category: 'organization', score: 0.6, nth: 0 }, { surface: 'quillon-works.com', category: 'domain', score: 0.9, nth: 0 }];
    const one = await run(first, given, off('domain'));
    assert.ok(!inClear(one, 'quillon-works.com'), one.masked);
    const known = new Map(one.identities.filter((i) => i.class === 'name').map((i) => [i.id, i.type as NameType]));
    assert.equal(known.size, 1, `the write proposes the name it masks: ${one.masked}`);
    const later = await run('The catalog is at https://www.quillon-works.com/catalog again.', [], off('domain'), known);
    assert.ok(!inClear(later, 'quillon-works.com') && /www\.\[ORGANIZATION_/.test(later.masked), later.masked);
});

test('@lesson under a profile, what a switched-off container holds by nature is no surface to carry: a town read inside a switched-off organization\'s name', async () => {
    // A town read inside a switched-off organization's name writes no stretch of its own: the organization decides for the place inside it,
    // and the word elsewhere is no surface carried (the lesson of a word read inside a longer name, with the organizations switched off).
    const council = 'The CITY OF ASHVALE (hereinafter "City") and the City agree.';
    const read: Given[] = [{ surface: 'CITY OF ASHVALE', category: 'organization', score: 0.55, nth: 0 }, { surface: 'CITY', category: 'city', score: 0.24, nth: 0 }];
    assert.equal((await run(council, read, off('organization'))).masked, council);
    const bank = 'Bank of Leeds opened a branch. Leeds is busy; the Leeds office called.';
    const given: Given[] = [{ surface: 'Bank of Leeds', category: 'organization', score: 0.9, nth: 0 }, { surface: 'Leeds', category: 'city', score: 0.8, nth: 0 }];
    assert.equal((await run(bank, given, off('organization'))).masked, bank);
    // A person the organization holds is carried all the same: no container decides for a person.
    const signed = 'Signed for ACME LTD Mary Stone DIVISION on Monday. Mary Stone called back on Tuesday.';
    const person: Given[] = [{ surface: 'ACME LTD Mary Stone DIVISION', category: 'organization', score: 0.6 }, { surface: 'Mary Stone', category: 'person', nth: 0 }];
    assert.ok(!inClear(await run(signed, person, off('organization')), 'Mary Stone'));
});

test('@lesson one number is one identity whatever separates its groups: an account and a reference, a sort code and an invoice, a handle and a person', async () => {
    // "40308669" and "4030 8669" are one identity, a sort code and an invoice of one number, a handle written "@quillonr" or "quillon_r" and
    // the person "quillonr" or "Quillon R": a profile that switches one category off keeps the other's text masked.
    for (const reference of ['4030 8669', '4030-8669']) {
        const text = `Account 40308669 was opened. See reference ${reference} in the ledger.`;
        const result = await run(text, [{ surface: '40308669', category: 'bank_account' }, { surface: reference, category: 'other_reference' }], off('other_reference'));
        assert.ok(!inClear(result, reference), result.masked);
    }
    const sort = await run('Sort code 20-00-00 on file. Invoice 20 00 00 is due.', [{ surface: '20-00-00', category: 'bank_code' }, { surface: '20 00 00', category: 'invoice_number' }], off('invoice_number'));
    assert.ok(!inClear(sort, '20 00 00'), sort.masked);
    const handle = await run('Ping @quillonr on the forum. Later quillonr called the help desk.', [{ surface: '@quillonr', category: 'username' }, { surface: 'quillonr', category: 'person', nth: 1 }], off('person'));
    assert.ok(!inClear(handle, 'quillonr called'), handle.masked);
    const spaced = await run('Login quillon_r failed twice. Later Quillon R called the help desk.', [{ surface: 'quillon_r', category: 'username' }, { surface: 'Quillon R', category: 'person' }], off('person'));
    assert.ok(!inClear(spaced, 'Quillon R'), spaced.masked);
    // The control: two numbers, one character apart, stay two.
    const two = 'Account 40308669 was opened. See reference 4030 8668 in the ledger.';
    assert.ok(inClear(await run(two, [{ surface: '40308669', category: 'bank_account' }, { surface: '4030 8668', category: 'other_reference' }], off('other_reference')), '4030 8668'));
});

test('@lesson what a released reading holds is found in every form the write masks it: but for case, but for separators, the longest first, a piece a loser kept, a name past six words', async () => {
    // The scan looks a masked value up in every form the write masks it, the longest first, a piece a loser kept and a name of any length:
    // each of these is masked inside a released reading.
    const org = (surface: string): Given => ({ surface, category: 'organization', score: 0.6 });
    const spaced = await run('Pay into account 40308669 by Friday. Ref: ACME LTD 4030 8669 TREASURY.', [{ surface: '40308669', category: 'bank_account', nth: 0 }, org('ACME LTD 4030 8669 TREASURY')], off('organization'));
    assert.ok(!inClear(spaced, '4030 8669') && inClear(spaced, 'ACME LTD'), spaced.masked);
    const cased = await run('Ask QuillonR on the forum, or write to quillonr@acme-widgets.com today.', [{ surface: 'QuillonR', category: 'username', nth: 0 }], off('email'));
    assert.ok(!inClear(cased, 'quillonr@'), cased.masked);
    const piece = await run('Account number: 12345678 / 87654321 for the refund. Ref: ACME LTD 87654321 TREASURY.',
        [{ surface: '12345678 / 87654321', category: 'bank_account', score: 0.8 }, org('ACME LTD 87654321 TREASURY')], off('organization'));
    assert.ok(!inClear(piece, 'LTD 87654321'), piece.masked);
    // Two identifiers sharing a first word, the shorter read first: the longer is the match (an age "40" would take the first two digits of
    // an account "40 308 669"; a value of Tier 3 that short is never looked up, so two identifiers hold the case).
    const longest = await run('Customer QX 4030 called. Case QX 4030 8669 opened. Ref: ACME LTD QX 4030 8669 TREASURY.',
        [{ surface: 'QX 4030', category: 'customer_number', nth: 0 }, { surface: 'QX 4030 8669', category: 'case_number', nth: 0 }, org('ACME LTD QX 4030 8669 TREASURY')], off('organization'));
    assert.ok(!inClear(longest, '8669 TREASURY') && inClear(longest, 'ACME LTD'), longest.masked);
    const [, wanted, inside] = tags(longest);
    assert.equal(inside, wanted, `the case's whole number, under its own tag: ${longest.masked}`);
    const seven = 'Jose Maria de la Santisima Trinidad Perez founded it. The Jose Maria de la Santisima Trinidad Perez Hospital opened.';
    const site = await run(seven, [{ surface: 'Jose Maria de la Santisima Trinidad Perez', category: 'person', nth: 0 }, { surface: 'Jose Maria de la Santisima Trinidad Perez Hospital', category: 'site', score: 0.7 }], off('site'));
    assert.ok(!inClear(site, 'Perez Hospital') && inClear(site, 'Hospital'), site.masked);
});

test('@lesson a rule\'s reading at a place the second reading also reads is the rule\'s: the floor value it holds is looked up inside every released reading', async () => {
    // A rule's reading of a stretch the second reading also reads is the rule's: an account the rule reads beside its label, the second
    // reading reading it too inside an organization's name, is looked up inside every other released name and masked there.
    const text = 'Ref: ACME LTD Account 40308669 TREASURY. Also BETA LTD 40308669 FUND.';
    const first = 'ACME LTD Account 40308669 TREASURY';
    const alone = (t: string): Given[] => (t === first ? [{ surface: '40308669', category: 'bank_account' }] : []);
    const ner = port([{ surface: first, category: 'organization', score: 0.6 }, { surface: 'BETA LTD 40308669 FUND', category: 'organization', score: 0.6 }], alone);
    const result = await mask(text, deps(ner, off('organization')), signal());
    assert.ok(!inClear(result, '40308669') && inClear(result, 'BETA LTD'), result.masked);
});

test('@lesson a model card over the rule\'s card keeps nothing past it: a card\'s tag is one way, and an expiry kept as a card was lost', async () => {
    // A ruled number keeps its digits beyond the rule's; a card's piece written as a card -- "exp 12/25", an order's number -- is no entry of
    // the card's dictionary, and the round trip gives it back as written, under the default.
    const text = 'Card 4111 1111 1111 1111 exp 12/25 was charged.';
    const result = await run(text, [{ surface: '4111 1111 1111 1111 exp 12/25', category: 'card', score: 0.9 }]);
    assert.ok(/^Card \[CARD_[^\]]*\] exp 12\/25 was charged\.$/.test(result.masked), result.masked);
    const order = await run('Card 4111 1111 1111 1111 order 55120934 shipped.', [{ surface: '4111 1111 1111 1111 order 55120934', category: 'card', score: 0.9 }]);
    assert.ok(order.masked.endsWith(' order 55120934 shipped.'), order.masked);
});

test('@lesson a value of Tier 3 of fewer than three letters or digits is no identity to look up inside a released reading: a house number\'s "9"', async () => {
    // A street that loses to a surer name keeps its house number, a value too short to look up: no "9" of the released amounts is masked
    // for it (with the amounts switched off).
    const text = 'Deliver to 9 Elm Road today. Paid 9.99 for it.';
    const given: Given[] = [{ surface: '9 Elm Road', category: 'street', score: 0.5 }, { surface: 'Elm Road', category: 'organization', score: 0.9 }, { surface: '9.99', category: 'amount' }];
    const result = await run(text, given, off('amount'));
    assert.ok(result.masked.endsWith(' today. Paid 9.99 for it.'), result.masked);
    // An identifier is no Tier 3 value: a username of two letters is looked up all the same.
    const handle = await run('Ask zq on the forum. Ref: ZQ TRADING LTD paid.', [{ surface: 'zq', category: 'username', nth: 0 }, { surface: 'ZQ TRADING LTD', category: 'organization', score: 0.6 }], off('organization'));
    assert.ok(!inClear(handle, 'ZQ TRADING') && inClear(handle, 'TRADING LTD'), handle.masked);
});

test('@lesson a BIC after its label is a bank code of the floor: masked under every profile, the usernames switched off too, where the model reads it only as a username', async () => {
    // A BIC after "SWIFT/BIC", read by the model only as a username at 0.479 (fresh set 3), is masked under the default and would go to
    // clear with the usernames switched off but for a rule: the BIC with its label is among the floor's. The codes are invented.
    const text = 'Wire the deposit to SWIFT/BIC: TROVDEFF500 by Friday.';
    const given: Given[] = [{ surface: 'TROVDEFF500', category: 'username', score: 0.479 }];
    for (const profile of [off('username'), off(...CATEGORIES.filter((c) => !FLOOR.has(c))), undefined]) {
        const result = await run(text, given, profile);
        assert.ok(!inClear(result, 'TROVDEFF500'), result.masked);
    }
    // One BIC written twice is one identity; two that differ in one character are two; a code of eight and the same with the branch "XXX"
    // are kept apart: a split costs a tag more, a merge would give one form back for the other.
    const result = await run('BIC HALQGB22 on the invoice; BIC: HALQGB22 again; BIC HALQGB23 and BIC HALQGB22XXX.', []);
    const [first, again, other, branch] = tags(result);
    assert.equal(first, again, result.masked);
    assert.notEqual(first, other, result.masked);
    assert.notEqual(first, branch, result.masked);
});

test('@lesson a BIC on the line under SWIFT alone is masked under every profile where the model reads it only as a username; a counterparty after a code keeps its own reading', async () => {
    // Red with no code of letters alone read under SWIFT on a line of its own: the code in clear with the usernames switched off; and with a
    // word in capitals after a code read as the list's next code: a counterparty the model read as a person a bank code of the floor, masked
    // under its tag with the persons switched off, split from its initial under the default. The codes are invented; GB82 WEST... is the
    // IBAN standard's own example.
    const text = 'IBAN\nGB82 WEST 1234 5698 7654 32\nSWIFT\nQUIRFRPP';
    for (const profile of [off('username'), off(...CATEGORIES.filter((c) => !FLOOR.has(c))), undefined]) {
        const result = await run(text, [{ surface: 'QUIRFRPP', category: 'username', score: 0.479 }], profile);
        assert.ok(!inClear(result, 'QUIRFRPP'), result.masked);
    }
    const listed = 'BIC: QUIRFRPP, LOVELACE A';
    const given: Given[] = [{ surface: 'LOVELACE A', category: 'person' }];
    const released = await run(listed, given, off('person'));
    assert.match(released.masked, /^BIC: \[IDENTIFIER_[0-9a-f]{16}\], LOVELACE A$/u);
    const kept = await run(listed, given);
    assert.match(kept.masked, /^BIC: \[IDENTIFIER_[0-9a-f]{16}\], \[PERSON_[0-9a-f]{16}\]$/u);
});

test('@lesson no module of the masker names a window\'s reduction to one span a stretch, nor a precedence by which a rule\'s value always wins', () => {
    // A reduction to one span a stretch (ner/windows.ts) and a precedence by which a rule's value always wins and a value that loses keeps
    // nothing: no caller of either, found by their call sites in every source of the masker.
    const root = join(import.meta.dirname, '..');
    const sources: string[] = [];
    const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory()) walk(join(dir, entry.name));
            else if (entry.name.endsWith('.ts')) sources.push(join(dir, entry.name));
        }
    };
    walk(root);
    assert.ok(sources.length > 100, `${sources.length} sources read`);
    // The module's path, with its suite's: a pointer to either is a reader sent to nothing.
    const deleted = ['one' + 'SpanPerStretch', 'resolve' + 'Precedence', 'pipeline/precedence' + '.'];
    for (const file of sources) {
        const text = readFileSync(file, 'utf8');
        for (const name of deleted) assert.ok(!text.includes(name), `${file} names ${name}`);
    }
});

test('@lesson an e-mail switched off is read in its host too, and inside a released organization in its own pieces; a defanged dot is a space; a masked e-mail\'s host is read no more', async () => {
    // With the e-mails switched off, an e-mail read in its local part alone leaves its host unread -- the domain inside an e-mail is a
    // container the e-mail decides for --, so that a person written in a host would go to clear with it; and an e-mail inside a released
    // organization's name, read only in the name's whole text, would too.
    const person = (piece: string) => (t: string): Given[] => (t.includes(piece) ? [{ surface: piece, category: 'person' }] : []);
    const hostNer = port([], person('lena hartwick'));
    const hosted = await mask('Write to info@lena-hartwick.co.uk today.', deps(hostNer, off('email')), signal());
    assert.deepEqual(hostNer.calls.slice(1), [['info', 'lena hartwick']]);
    assert.match(hosted.masked, /^Write to info@\[PERSON_[0-9a-f]{16}\]\.co\.uk today\.$/u);
    const both = port([], person('lena hartwick'));
    const bothOff = await mask('Write to info@lena.hartwick.example.com today.', deps(both, off('email', 'domain')), signal());
    assert.match(bothOff.masked, /^Write to info@\[PERSON_[0-9a-f]{16}\]\.example\.com today\.$/u);
    // An e-mail inside a released organization's name: its local part read as words, the person kept where it stands.
    const org = 'Acme Widgets Ltd lena.hartwick@acme-widgets.com';
    const nested = port([{ surface: org, category: 'organization' }], person('lena hartwick'));
    const inOrg = await mask(`Contact ${org} for the invoice.`, deps(nested, off('organization', 'email')), signal());
    assert.match(inOrg.masked, /^Contact Acme Widgets Ltd \[PERSON_[0-9a-f]{16}\]@acme-widgets\.com for the invoice\.$/u);
    // A defanged dot read as three spaces, one unit for one.
    const defanged = port([], person('lena   hartwick'));
    const fanged = await mask('Write to lena[.]hartwick@acme-widgets.com today.', deps(defanged, off('email')), signal());
    assert.deepEqual(defanged.calls.slice(1), [['lena   hartwick', 'acme widgets']]);
    assert.match(fanged.masked, /^Write to \[PERSON_[0-9a-f]{16}\]@acme-widgets\.com today\.$/u);
    // The domains switched off, the e-mails masked: the host inside a masked e-mail is not read again.
    const masked = port([], person('lena hartwick'));
    const whole = await mask('Write to info@lena-hartwick.co.uk today.', deps(masked, off('domain')), signal());
    assert.equal(masked.calls.length, 1);
    assert.match(whole.masked, /^Write to \[EMAIL_[0-9a-f]{16}\] today\.$/u);
});
