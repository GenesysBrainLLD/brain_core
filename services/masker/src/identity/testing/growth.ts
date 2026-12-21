// Invented projects for the identity step's growth (identity/growth.test.ts): persons whose surnames follow a Zipf law, the most
// common held by many, their first names opening with few initials; a partial form of some -- the surname alone, an initial and the
// surname, a titled surname --, a name of its own, standing in a document of its full name or, less often, in another; homonyms, two
// persons of one full name in documents apart, one name for both; an acronym of many expansions, one of them true and written beside
// it; organizations and places; and the truth, the entities each name stands for. Every word is drawn from syllables by the corpus's
// seeded generator, never taken from a corpus, so that a seed and a size give the same project; ids and canonicals are the masker's.

import { createHash } from 'node:crypto';
import { FUNCTION_WORDS } from '../../detectors/words.ts';
import type { NameType } from '../../entities.ts';
import { identify } from '../../tags/identity.ts';
import { GENERATIONAL_SUFFIXES, LEGAL_FORMS, SURNAME_PARTICLES, TITLES } from '../../tags/lexicon.ts';
import { canonicalName } from '../../tags/normalize.ts';
import { TEST_KEYS } from '../../tags/testing/testKeys.ts';
import { inventedName } from '../../testing/corpus/names.ts';
import { Prng } from '../../testing/corpus/prng.ts';
import type { RebuiltPage } from '../pages.ts';
import { PROPOSAL_QUESTION_UNITS } from '../proposals.ts';

/**
 * The shares of persons and organizations among the entities drawn, places the rest; a person's chance of a partial form, and a form's of
 * standing in a document of its full name; one person in `homonymEvery` a homonym; the expansions; each vocabulary to its persons or names.
 */
export const GROWTH_SHAPE = Object.freeze({
    persons: 0.75, organizations: 0.18, partial: 0.12, beside: 0.8, homonymEvery: 250, expansions: 40,
    firstNames: 0.25, surnames: 0.4, organizationWords: 0.2, placeWords: 0.1, initials: Object.freeze(['b', 'd', 'k', 'm', 'n', 'r', 's', 't']),
});

/** How an entity's second name is planted: a person's partial form, or the acronym beside its true expansion. */
export type PlantedForm = 'surname' | 'initial' | 'title' | 'acronym';

/** An entity: its kind, its names' ids, its full name first, and how its second name is planted, where it has one. */
export type GrowthEntity = { readonly kind: 'person' | 'organization' | 'place'; readonly names: readonly string[]; readonly form: PlantedForm | null };

export type GrowthProject = {
    readonly pages: readonly RebuiltPage[];
    /** Each name's canonical and the form its pages show, by id. */
    readonly canonicals: ReadonlyMap<string, string>;
    readonly forms: ReadonlyMap<string, string>;
    readonly entities: readonly GrowthEntity[];
    /** The entities a name stands for, by id: the two persons of a homonyms' full name, one entity for any other name. */
    readonly owners: ReadonlyMap<string, readonly number[]>;
    readonly acronym: { readonly id: string; readonly truth: string; readonly expansions: readonly string[] };
    /** The two persons of each full name planted twice, by entity. */
    readonly homonyms: ReadonlyArray<readonly [number, number]>;
};

/** The two names of one entity, its full name first, and how the second is planted. */
export type PlantedPair = { readonly a: string; readonly b: string; readonly entity: number; readonly form: PlantedForm };

const TITLED = ['Mr', 'Mrs', 'Ms', 'Dr', 'Prof'];
const RESERVED: ReadonlySet<string> = new Set([...TITLES, ...GENERATIONAL_SUFFIXES, ...SURNAME_PARTICLES,
    ...LEGAL_FORMS.flatMap((f) => [f.code, ...f.words.flatMap((w) => w.split(' '))])]);

const SAYS = ['{} signed the lease for the north yard.', 'The minutes record that {} spoke about the budget.', 'A letter from {} reached the council on Monday.',
    '{} asked the board to examine the contract.', 'The report names {} among the trustees.', 'Payment went out once {} confirmed the invoice.',
    '{} met the auditors in the afternoon.', 'The committee thanked {} for the summary.', 'According to the file, {} opened the account in spring.',
    'Questions about the survey went to {} first.', '{} declined to comment on the delay.', 'The tenants wrote to {} about the heating.'];
const FILLER = ['The meeting closed after a short discussion of the schedule.', 'Several members raised questions about the maintenance plan.',
    'The figures for the quarter were circulated in advance.', 'A second vote passed the amended proposal.', 'Copies of the agreement were filed with the registry.',
    'The hearing adjourned until the following week.', 'Repairs to the roof were scheduled for the summer.', 'Nobody objected to the revised timetable.'];

/** The planted pairs of a project: each entity's full name and its second name. */
export function plantedPairs(project: GrowthProject): PlantedPair[] {
    return project.entities.flatMap((e, entity) => (e.form === null ? [] : [{ a: e.names[0]!, b: e.names[1]!, entity, form: e.form }]));
}

/** Whether two names stand for one entity, as the truth says: a homonyms' full name for either of its persons. */
export function oneEntity(project: GrowthProject, x: string, y: string): boolean {
    const mine = project.owners.get(x) ?? [];
    return (project.owners.get(y) ?? []).some((e) => mine.includes(e));
}

/** A rank from 0 drawn by the running sums of its weights. */
function drawn(r: Prng, sums: Float64Array): number {
    const point = (r.next() / 2 ** 32) * sums[sums.length - 1]!;
    let [low, high] = [0, sums.length - 1];
    while (low < high) {
        const middle = (low + high) >> 1;
        if (sums[middle]! > point) high = middle;
        else low = middle + 1;
    }
    return low;
}

/** The running sums of a Zipf law's weights over `n` ranks, the k-th's 1 / (k + 1). */
function zipf(n: number): Float64Array {
    const sums = new Float64Array(n);
    for (let k = 0, total = 0; k < n; k++) sums[k] = total += 1 / (k + 1);
    return sums;
}

const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** A project of `size` names, from `seed`: see the head of this file. */
export function growthProject(seed: string, size: number): GrowthProject {
    if (!Number.isInteger(size) || size < 100) throw new RangeError('a project of 100 names at least');
    const r = new Prng(`identity-growth/${seed}/${size}`);
    const shape = GROWTH_SHAPE;
    const taken = new Set<string>();
    const word = (accept: (w: string) => boolean = () => true) => inventedName(r, (w) => {
        const lower = w.toLowerCase();
        if (taken.has(lower) || RESERVED.has(lower) || FUNCTION_WORDS.has(lower) || !accept(lower)) return false;
        taken.add(lower);
        return true;
    });
    const canonicals = new Map<string, string>();
    const forms = new Map<string, string>();
    const byCanonical = new Map<string, string>();
    const owners = new Map<string, number[]>();
    const entities: Array<{ kind: GrowthEntity['kind']; names: string[]; form: PlantedForm | null }> = [];
    /** A name of `entity`, or null where its canonical is another name's already. */
    const named = (form: string, type: NameType, entity: number): string | null => {
        const canonical = canonicalName(form, type);
        if (byCanonical.has(canonical)) return null;
        const { id } = identify(TEST_KEYS, type, canonical);
        if (owners.has(id)) throw new Error(`two canonicals of one id: ${id}`);
        byCanonical.set(canonical, id);
        canonicals.set(id, canonical);
        forms.set(id, form);
        owners.set(id, [entity]);
        return id;
    };
    const types = new Map<string, NameType>();
    const entity = (kind: GrowthEntity['kind']) => entities.push({ kind, names: [], form: null }) - 1;
    const add = (e: number, form: string, type: NameType, planted: PlantedForm | null = null): boolean => {
        const id = named(form, type, e);
        if (id === null) return false;
        types.set(id, type);
        entities[e]!.names.push(id);
        entities[e]!.form ??= planted;
        return true;
    };

    // The acronym and its expansions: organizations whose three first words open with its letters, from five words a letter, and a
    // fourth closes, so that the acronym is the initials of a run of each and of none whole.
    const letters = r.sample(shape.initials, 3);
    const pools = [...letters.map((l) => Array.from({ length: 5 }, () => capital(word((w) => w[0] === l)))), Array.from({ length: 3 }, () => capital(word()))];
    const expansions: string[] = [];
    while (expansions.length < shape.expansions) {
        const e = entity('organization');
        if (!add(e, pools.map((pool) => r.pick(pool)).join(' '), 'ORGANIZATION')) { entities.pop(); continue; }
        expansions.push(entities[e]!.names[0]!);
    }
    const truth = r.int(expansions.length);
    const acronymEntity = entities.findIndex((e) => e.names[0] === expansions[truth]);
    add(acronymEntity, letters.join('').toUpperCase(), 'ORGANIZATION', 'acronym');
    const acronym = { id: entities[acronymEntity]!.names[1]!, truth: expansions[truth]!, expansions };

    // The vocabularies, to the persons and names of the project: first names of few initials, drawn alike; surnames and organizations'
    // words by a Zipf law, each made once drawn; places' words drawn alike.
    const persons = Math.round((size * shape.persons) / (1 + shape.persons * shape.partial));
    const firstNames = Array.from({ length: Math.max(40, Math.round(persons * shape.firstNames)) }, () => capital(word((w) => shape.initials.includes(w[0]!))));
    const lazily = (n: number) => {
        const words = new Map<number, string>();
        const sums = zipf(n);
        return () => {
            const k = drawn(r, sums);
            if (!words.has(k)) words.set(k, capital(word()));
            return words.get(k)!;
        };
    };
    const surname = lazily(Math.max(40, Math.round(persons * shape.surnames)));
    const orgWord = lazily(Math.max(60, Math.round(size * shape.organizationWords)));
    const places = Array.from({ length: Math.max(30, Math.round(size * shape.placeWords)) }, () => capital(word()));

    // The entities, until the names are `size`: a person's partial form one of the three, titles among them, no other person's.
    const people: Array<{ readonly entity: number; readonly first: string; readonly last: string }> = [];
    const homonyms: Array<readonly [number, number]> = [];
    const partial = (p: (typeof people)[number]) => {
        if (byCanonical.size >= size) return;
        const kinds = r.shuffle(['surname', 'initial', 'title'] as const);
        for (const kind of kinds) {
            const candidates = kind === 'surname' ? [p.last] : kind === 'initial' ? [`${p.first[0]}. ${p.last}`] : r.shuffle(TITLED).map((t) => `${t} ${p.last}`);
            for (const form of candidates) if (add(p.entity, form, 'PERSON', kind)) return;
        }
    };
    const paired = new Set<number>();
    while (byCanonical.size < size) {
        const draw = r.next() / 2 ** 32;
        if (draw < shape.persons) {
            const e = entity('person');
            if ((people.length + 1) % shape.homonymEvery === 0) {
                const open = people.filter((p) => !paired.has(p.entity));
                const original = open[r.int(open.length)]!;
                const shared = entities[original.entity]!.names[0]!;
                entities[e]!.names.push(shared);
                owners.get(shared)!.push(e);
                const p = { entity: e, first: original.first, last: original.last };
                people.push(p);
                [original.entity, e].forEach((x) => paired.add(x));
                homonyms.push([original.entity, e]);
                if (entities[original.entity]!.names.length === 1) partial(original);
                partial(p);
                continue;
            }
            let p: (typeof people)[number] | null = null;
            for (let tries = 0; p === null; tries++) {
                const [first, last] = [r.pick(firstNames), surname()];
                if (add(e, `${first} ${last}`, 'PERSON')) p = { entity: e, first, last };
                if (tries > 1_000) throw new Error('no full name left to draw');
            }
            people.push(p);
            if (r.chance(shape.partial)) partial(p);
        } else if (draw < shape.persons + shape.organizations) {
            const e = entity('organization');
            while (!add(e, Array.from({ length: r.between(2, 3) }, orgWord).join(' '), 'ORGANIZATION'));
        } else {
            const e = entity('place');
            while (!add(e, Array.from({ length: r.between(1, 2) }, () => r.pick(places)).join(' '), 'LOCATION'));
        }
    }
    return { pages: pagesOf(r, seed, entities, types, forms), canonicals, forms, entities, owners, acronym, homonyms };
}

type Item = { readonly id: string; readonly type: NameType };

/**
 * The pages: each entity's full name in one to three documents of four to eight names, a document naming a name once; each partial form
 * ahead of its full name in one of its person's documents, or in a document of neither of its persons; the acronym ahead of its true expansion.
 */
function pagesOf(r: Prng, seed: string, entities: ReadonlyArray<GrowthEntity>, types: ReadonlyMap<string, NameType>, forms: ReadonlyMap<string, string>): RebuiltPage[] {
    const documents: Array<{ readonly items: Item[]; readonly ids: Set<string> }> = [];
    const of = new Map<number, number[]>();
    let waiting: number[] = [];
    let room = 0;
    const fits = (e: number) => room > 0 && !documents[documents.length - 1]!.ids.has(entities[e]!.names[0]!);
    const put = (e: number) => {
        const id = entities[e]!.names[0]!;
        const doc = documents[documents.length - 1]!;
        doc.items.push({ id, type: types.get(id)! });
        doc.ids.add(id);
        of.set(e, [...(of.get(e) ?? []), documents.length - 1]);
        room -= 1;
    };
    const open = () => {
        documents.push({ items: [], ids: new Set() });
        room = r.between(4, 8);
        const queued = waiting;
        waiting = [];
        for (const e of queued) if (fits(e)) put(e); else waiting.push(e);
    };
    for (const k of r.shuffle(entities.flatMap((_, k) => Array.from({ length: r.weighted([[1, 6], [2, 3], [3, 1]] as const) }, () => k)))) {
        if (room === 0) open();
        if (fits(k)) put(k); else waiting.push(k);
    }
    while (waiting.length > 0) open();
    const place = (d: number, item: Item, ahead: string | null) => {
        const { items, ids } = documents[d]!;
        items.splice(ahead === null ? r.int(items.length + 1) : items.findIndex((i) => i.id === ahead), 0, item);
        ids.add(item.id);
    };
    entities.forEach((e, k) => {
        if (e.form === null) return;
        const [full, id] = e.names as [string, string];
        const item = { id, type: types.get(id)! };
        if (e.form === 'acronym' || r.chance(GROWTH_SHAPE.beside)) { place(r.pick(of.get(k)!), item, full); return; }
        for (;;) {
            const d = r.int(documents.length);
            if (!documents[d]!.ids.has(full)) { place(d, item, null); return; }
        }
    });
    return documents.flatMap((doc, d) => {
        const document = `doc_${String(d).padStart(32, '0')}`;
        const write = createHash('sha256').update(`identity-growth/${seed}/${d}`, 'utf8').digest('hex').slice(0, 16);
        const count = Math.min(3, Math.ceil(doc.items.length / 4));
        return Array.from({ length: count }, (_, p): RebuiltPage => {
            let text = '';
            const mentions: Array<RebuiltPage['mentions'][number]> = [];
            const surfaces = new Map<string, string[]>();
            for (const { id, type } of doc.items.slice(Math.floor((p * doc.items.length) / count), Math.floor(((p + 1) * doc.items.length) / count))) {
                const form = forms.get(id)!;
                for (let n = r.between(1, 2); n > 0; n--) {
                    const says = r.pick(SAYS);
                    const start = text.length + says.indexOf('{}');
                    text += `${says.replace('{}', form)} ${Array.from({ length: r.between(1, 3) }, () => r.pick(FILLER)).join(' ')} `;
                    mentions.push({ id, document, page: p + 1, start, end: start + form.length, surface: form, detected: type });
                }
                surfaces.set(id, [form]);
            }
            text = text.trimEnd();
            return { document, version: 1, page: p + 1, write, text, passages: [{ ordinal: p + 1, start: 0, end: text.length }], mentions, surfaces, short: new Map(),
                proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
        });
    });
}
