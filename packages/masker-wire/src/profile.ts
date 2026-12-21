// A project's masking profile, as both sides read it: the privacy categories it offers, those masked under every profile, those offered
// without a reader in this version, and a profile, the categories a project's administrators switch off with the version its changes are
// counted by. The core keeps it on the project's row, reads it in each masking request's first statement and hands it to every masking
// call; the masker masks under it and stamps it, reading these lists as its own (services/masker/src/categories.ts).

/** The privacy categories, in the masker's order. */
export const MASKING_CATEGORIES = Object.freeze([
    'person', 'username', 'organization', 'country', 'region', 'city', 'site', 'street', 'postcode', 'email', 'phone', 'domain',
    'ip_address', 'dob', 'personal_date', 'age', 'amount', 'card', 'bank_account', 'iban', 'bank_code', 'national_id', 'tax_id',
    'passport', 'driving_licence', 'case_number', 'invoice_number', 'customer_number', 'cheque_number', 'other_reference',
] as const);
export type MaskingCategory = (typeof MASKING_CATEGORIES)[number];

/** The floor: masked under every profile, never switched off. */
export const MASKED_ALWAYS = Object.freeze(['card', 'bank_account', 'iban', 'bank_code', 'national_id', 'tax_id', 'passport', 'driving_licence'] as const);

/**
 * The categories offered without a reader in this version: the model is asked for none of them and no rule writes one, so a value is
 * masked as one of them by nothing, and only where another reading masks it. A profile may switch them off, stamped as any other.
 */
export const WITHOUT_A_READER = Object.freeze(['personal_date', 'case_number', 'invoice_number', 'customer_number', 'cheque_number', 'other_reference'] as const);

/** The categories a profile may switch off, in MASKING_CATEGORIES' order. */
export const SWITCHABLE_CATEGORIES: readonly MaskingCategory[] = Object.freeze(MASKING_CATEGORIES.filter((c) => !(MASKED_ALWAYS as readonly string[]).includes(c)));

/** The largest version: the column's, an int4. */
export const PROFILE_VERSION_MOST = 2_147_483_647;

/**
 * A profile: the categories it switches off, in MASKING_CATEGORIES' order, each once, none of the floor; and its version, 0 for a project
 * whose administrators never set one, which switches nothing off, then one more at each change.
 */
export type MaskingProfile = { readonly version: number; readonly off: readonly MaskingCategory[] };

/** The profile of a project no administrator set: every category masked. */
export const UNSET_PROFILE: MaskingProfile = Object.freeze({ version: 0, off: Object.freeze([]) });

/** The categories `named` in MASKING_CATEGORIES' order, each once: what a change writes and the core reads back. */
export const inCategoryOrder = (named: readonly string[]): MaskingCategory[] => MASKING_CATEGORIES.filter((c) => named.includes(c));

/**
 * Whether `value` is a profile of the wire's form: a version from 0 to the column's largest, and its categories as MaskingProfile says --
 * each switchable, each past the one before it in MASKING_CATEGORIES' order, so each once. Read as it is, never put in order here.
 */
export function isMaskingProfile(value: unknown): value is MaskingProfile {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    if (keys.length !== 2 || !keys.includes('version') || !keys.includes('off')) return false;
    const { version, off } = value as { version: unknown; off: unknown };
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0 || version > PROFILE_VERSION_MOST) return false;
    if (!Array.isArray(off) || (version === 0 && off.length > 0)) return false;
    let before = -1;
    for (const c of off) {
        const at = typeof c === 'string' && SWITCHABLE_CATEGORIES.includes(c as MaskingCategory) ? MASKING_CATEGORIES.indexOf(c as MaskingCategory) : -1;
        if (at <= before) return false;
        before = at;
    }
    return true;
}
