// What a deterministic detector of the masker hands the pipeline. A detector reads the clear text and finds a type by
// its form -- an e-mail, an IBAN, a card, an amount -- where the NER finds names by reading. Each is pure and
// synchronous, reads the whole text (the NER alone goes by windows), and may give spans that overlap another
// detector's: the pipeline's precedence decides which writes the tag (services/masker/src/pipeline/readings.ts).
//
// The Tier 2 canonical is the detector's own: each detector says what its canonical is. No detector reads a name -- a
// company, a place, a speaker, a payee, a merchant -- nor an address: they are the model's to read, each with its own
// label (index.ts). A card carries its last four digits and nothing else of the number.

import type { Category } from '../categories.ts';
import type { EntityType } from '../entities.ts';

/** The detectors, by name: the precedence ranks them, and masked_by's detectors' version names what they read. */
export const DETECTORS = Object.freeze(['email', 'domain', 'iban', 'ssn', 'nino', 'vat', 'routing', 'sortcode', 'bic', 'account', 'card', 'amount', 'ip'] as const);
export type DetectorName = (typeof DETECTORS)[number];

/** The category a rule's value is of (categories.ts): a rule reads one closed format, each under the category it names. */
export const DETECTOR_CATEGORY: Readonly<Record<DetectorName, Category>> = Object.freeze({
    email: 'email', domain: 'domain', iban: 'iban', ssn: 'national_id', nino: 'national_id', vat: 'tax_id', routing: 'bank_code', sortcode: 'bank_code', bic: 'bank_code',
    account: 'bank_account', card: 'card', amount: 'amount', ip: 'ip_address',
});

/** Where a value stands: what a detector that reads around other values is given of them. */
export type Taken = ReadonlyArray<{ readonly start: number; readonly end: number }>;

/**
 * Whether a span taken covers a character of [from, to), in constant time: the coverage of a text's length counted once,
 * so a detector reading every group of every run against every value taken never costs their product (an account
 * beside each SSN of a long text).
 */
export function coverageOf(length: number, taken: Taken): (from: number, to: number) => boolean {
    if (taken.length === 0) return () => false;
    const depth = new Int32Array(length + 1);
    for (const t of taken) {
        depth[t.start] += 1;
        depth[t.end] -= 1;
    }
    const covered = new Int32Array(length + 1);
    for (let i = 0, d = 0; i < length; i++) {
        d += depth[i]!;
        covered[i + 1] = covered[i]! + (d > 0 ? 1 : 0);
    }
    return (from, to) => covered[Math.min(to, length)]! > covered[Math.max(from, 0)]!;
}

export type DetectorSpan = {
    /** UTF-16 code units of the text the detector was given, end exclusive. */
    readonly start: number;
    readonly end: number;
    readonly type: EntityType;
    readonly detector: DetectorName;
    /** The identity's canonical, for EMAIL, IDENTIFIER and DOMAIN. */
    readonly canonical?: string;
    /** A card's last four digits, the one part of its number the masker keeps. */
    readonly last4?: string;
    /** The category of its value, its rule's (DETECTOR_CATEGORY), which detectAll gives every span it hands on. */
    readonly category?: Category;
    /**
     * A sum read by where it stands, not by its writing: a bare number under a money column, a short row's among them (index.ts). A number
     * reads as a sum only where nothing reads it better as another family: the model's reading of it whole as a value of another family, whose
     * tag hides it and which the profile masks, takes it (pipeline/spans.ts).
     */
    readonly guess?: true;
    /**
     * A sum its column's free label may name, in any language (index.ts): the text the model is asked -- the label and the column's first such
     * value, "<label>: <value>" -- and where its value starts there. Kept only where the model reads that value as an amount (pipeline/mask.ts).
     */
    readonly ask?: { readonly text: string; readonly from: number };
};
