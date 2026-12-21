// The families' caps, in a module of their own that imports nothing: a masking decision reads them (services/masker/src/codec/content.ts,
// through services/masker/src/pipeline/mask.ts) without the forms beside them in formats.ts, which the decision's boundary would walk too
// (tools/boundaries/policyObjects.test.ts).

/**
 * Each family's cap, the bytes of UTF-8 a value takes in a frame whatever it is, one past it its tag, too_long: of the gold sets' values
 * (tools/clients/caps.test.ts), the least power of two at least twice the longest, 64 at the least; a family none holds, the least power
 * of two over its standard's bound; a card, its digits as shown.
 */
export const FAMILY_CAPS: Readonly<Record<string, number>> = Object.freeze({
    PERSON: 64, ORGANIZATION: 128, LOCATION: 64, EMAIL: 256, PHONE: 128, IDENTIFIER: 128, DOMAIN: 256, AMOUNT: 64, ADDRESS: 128, DOB: 64, CARD: 9,
});
