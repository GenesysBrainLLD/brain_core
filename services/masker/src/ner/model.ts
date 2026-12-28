// The pinned NER model and how it is asked: the weights by revision and by the sha256 of every file, one label for each category the
// model reads with its own threshold, the runtime's limits, and the window plan. services/masker/src/ner/model.test.ts holds NER_MODEL
// equal to services/masker/ner-runtime/model.json, whose every file the runtime checks by its sha256 before it loads it. A change of any
// value of NER_MODEL that can change a span is another masker, which masked_by records through the port's NerIdentity and the configuration
// below. The model is pinned at its revision for its bytes: of the candidates measured it leaked the fewest names on the English corpus's
// dev split at a false-positive rate the masker can carry. Each label is read with the others in one pass, so the thresholds are tuned
// with the labels shipped, each off a grid by its category's F2.

import { canonicalJson, sha256Hex } from '../canonicalJson.ts';
import { isNameReading } from '../categories.ts';
import { SealedMap, sealedDeep } from '../sealed.ts';

/** A window's width and overlap in UTF-16 code units, and in the model's tokens (ner/tokens.ts): the shape of WINDOW_PLAN, below, which ner/windows.ts cuts by. */
export type WindowPlan = { readonly width: number; readonly overlap: number; readonly widthTokens: number; readonly overlapTokens: number };

export const NER_MODEL = sealedDeep({
    model: 'fastino/gliner2-privacy-filter-PII-multi',
    revision: 'e40819b10177c9b9cdea62a3ece5cfdebd921e01',
    licence: 'Apache-2.0',
    library: 'gliner2==2.2.0',
    files: [
        { path: 'config.json', sha256: '164f17362bcf9d114067d3465e7374bfdd79ce6b605acb745de5a49dabb9595c', bytes: 252 },
        { path: 'encoder_config/config.json', sha256: 'f27dd63cc43a248d2566f0b6ad7a115db353676ce0561dcbca45bac766464c1a', bytes: 895 },
        { path: 'model.safetensors', sha256: '0280f6f39f6012da50b6640bad438d9b7e763a1b0102094115d1b710c4dd79b6', bytes: 1228421964 },
        { path: 'tokenizer.json', sha256: 'f6df10ec83bea993035b2dd7c39345a3d4fcf23421c2adb6cb4ffc1e6d1bc4b5', bytes: 16020604 },
        { path: 'tokenizer_config.json', sha256: '233beed1f1095cccfc7907cde31a8d90a0c6aa4fdfaf6493f8e55fd162e81ae6', bytes: 711 },
    ],
    threshold: 0.02,
    labelsVersion: 'cat1',
    labels: [
        ['person name', 'person', 0.2],
        ['company, merchant or organization name', 'organization', 0.273],
        ['city', 'city', 0.2],
        ['state_or_region', 'region', 0.1],
        ['country', 'country', 0.4],
        ['building, venue, park or landmark name', 'site', 0.075],
        ['username', 'username', 0.03],
        ['street_address', 'street', 0.3],
        ['postal_code', 'postcode', 0.9],
        ['address', 'address', 0.9],
        ['email', 'email', 0.9],
        ['phone_number', 'phone', 0.6],
        ['website or domain', 'domain', 0.9],
        ['ip_address', 'ip_address', 0.5],
        ['date_of_birth', 'dob', 0.9],
        ['age of a person', 'age', 0.5],
        ['amount of money', 'amount', 0.02],
        ['payment_card', 'card', 0.5],
        ['account_number', 'bank_account', 0.5],
        ['bank_account', 'bank_account', 0.5],
        ['iban', 'iban', 0.5],
        ['routing_number', 'bank_code', 0.5],
        ['national_id_number', 'national_id', 0.5],
        ['tax_id', 'tax_id', 0.5],
        ['passport_number', 'passport', 0.5],
        ['drivers_license_number', 'driving_licence', 0.5],
    ],
    limits: { maxChars: 3000, maxTexts: 8, maxQueued: 8, threads: 5 },
} as const);

export const WINDOW_PLAN: WindowPlan = Object.freeze({ width: 3000, overlap: 384, widthTokens: 2304, overlapTokens: 384 });

/** A model's description, the shape of NER_MODEL and of the runtime's manifest. */
export type NerDescription = {
    readonly model: string;
    readonly revision: string;
    readonly licence: string;
    readonly library: string;
    readonly files: ReadonlyArray<{ readonly path: string; readonly sha256: string; readonly bytes: number }>;
    /** The lowest of the labels' thresholds: the library is called at it, and each label's own decides. */
    readonly threshold: number;
    readonly labelsVersion: string;
    /** [label, reading, threshold], in the order the model is asked them. */
    readonly labels: ReadonlyArray<readonly [string, string, number]>;
    readonly limits: { readonly maxChars: number; readonly maxTexts: number; readonly maxQueued: number; readonly threads: number };
};

/**
 * What of a description can change a span, and so tells two maskers apart: the threads too (a score moves up to 2.6e-5 between 1 and 10),
 * the labels as a list, since the model reads them with the text in their order (as an object, sorted, two orders would share a digest).
 * Not the licence, nor the limits that refuse or queue a call: each text is read alone, so a stamp moved by them would tell apart two
 * maskers that mask alike.
 */
export function spanConfiguration(d: NerDescription) {
    return {
        model: d.model, revision: d.revision, files: d.files, library: d.library, labelsVersion: d.labelsVersion,
        labels: d.labels.map((l) => [...l]), threshold: d.threshold, threads: d.limits.threads,
    };
}

/** The sha256 of a description's span configuration in canonical JSON: what the runtime reports, and masked_by stamps. */
export function configurationOf(d: NerDescription): string {
    return sha256Hex(canonicalJson(spanConfiguration(d)));
}

/** The pinned model's configuration: the adapter refuses a runtime that reports another. */
export const NER_CONFIGURATION: string = configurationOf(NER_MODEL);

/**
 * The lowest threshold of each reading the manifest names: a span of a reading the manifest does not name, or under its reading's own
 * threshold, is a runtime gone wrong, which the adapter refuses and the NER's double refuses alike. Two labels may read one category
 * ("account_number" and "bank_account"): its threshold is the lower.
 */
export const READING_THRESHOLD: SealedMap<string, number> = (() => {
    const out = new Map<string, number>();
    for (const [, reading, threshold] of NER_MODEL.labels) out.set(reading, Math.min(out.get(reading) ?? Infinity, threshold));
    return new SealedMap(out);
})();

/** The plural of a value's label in English, by its last letters: "addresses", "usernames". */
const plural = (words: string): string => (/(?:s|x|ch|sh)$/u.test(words) ? `${words}es` : `${words}s`);

/** What a value's label asks for, in its own words: the label whole, each thing of one that lists ("website or domain"), what an "of" parts ("amount of money"). */
function askedBy(label: string): string[] {
    const whole = label.replaceAll('_', ' ');
    return [whole, ...whole.split(/ or | of (?:a )?/u)];
}

/** Words as a label writes them: letters alone, blanks between two, or one underscore, hyphen or apostrophe ("passport_number", "E-mail", "Driver's license number"). */
const AS_WORDS = /^\p{L}+(?:(?:\s+|[_'\u2019\u2010-])\p{L}+)*$/u;

/** The letters of words alone: what parts them makes no difference, nor does their case, which those who ask fold. */
const lettersOf = (words: string): string => words.replace(/\P{L}/gu, '');

/** Of each reading of a value, the words its labels ask for it by, one or many of the thing: their letters alone. */
const ASKED_BY: ReadonlyMap<string, ReadonlySet<string>> = (() => {
    const out = new Map<string, Set<string>>();
    for (const [label, reading] of NER_MODEL.labels) {
        if (isNameReading(reading)) continue;
        const words = out.get(reading) ?? new Set<string>();
        for (const asked of askedBy(label)) for (const form of [asked, plural(asked)]) words.add(lettersOf(form.toLowerCase()));
        out.set(reading, words);
    }
    return out;
})();

/**
 * Whether a surface read as a value is the very words the value is asked by. A text that names the kind of a value ("Which IBAN do we use?", a
 * form's "Account number:") is read as holding one, since the model marks what is nearest to each label it is given: the kind's name is
 * nobody's value. One with a digit, or with a sign that parts no words, is somebody's ("username72", "@username", "user.name"). A name's
 * reading is never one: people, companies and places are called by a label's word ("Park", "Merchants", "Landmark").
 */
export function saysItsLabel(reading: string, surface: string): boolean {
    const words = surface.normalize('NFKC').toLowerCase();
    return AS_WORDS.test(words) && ASKED_BY.get(reading)?.has(lettersOf(words)) === true;
}
