// The units a computed value is written in (docs/architecture/formats/codec.md, "A computation's result"; docs/architecture/formats/client.md,
// "The frame"): none, `%`, a currency's ISO 4217 code, or `$` or `¥`, signs that name several currencies -- each its UTF-8 in 8 bytes,
// zeros after it. A unit's place is found from its text or its bytes by the same steps whatever unit it is: a key of its first three code
// units or bytes, each read within what holds it, into a table of places, then all it holds compared with that place's, by no map and no
// step that stops early; its bytes are copied from the table. So the time a unit takes tells nothing of which unit it is.

/** A unit's bytes in a layout: its UTF-8, zeros after it. */
export const UNIT_BYTES = 8;

/** The currencies of ISO 4217 a value names by its code, in capitals. */
export const CURRENCY_CODES: readonly string[] = Object.freeze(`AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB
    BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD
    HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU
    MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD
    SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG`.split(/\s+/u));

/** Every unit, by its place: none first, then `%`, the two signs, the codes. */
export const UNITS: readonly string[] = Object.freeze(['', '%', '$', '¥', ...CURRENCY_CODES]);

/**
 * The key of three code units or bytes: five bits of each -- a capital's letter, a sign's --, and the first's highest bit, which tells `¥`
 * from `%` and a lead byte from the one it leads. Distinct for every unit's text and bytes, as the table's making checks.
 */
const keyOf = (first: number, second: number, third: number): number => ((((first & 31) | ((first & 128) >> 2)) << 10) | ((second & 31) << 5) | (third & 31));

/** Where a text's code units are read: one 0 for a text that has none, the text itself, set in the second place at each read. */
const SOURCES: string[] = ['\u0000', ''];
/** The text last read: its first three code units, zeros past its end, and its length. */
const READ = new Uint32Array(4);

/** A text's first three code units and its length into READ, each code unit read at a place within its source, those past its end masked to 0. */
function readText(text: string): void {
    const length = text.length;
    SOURCES[1] = text;
    const source = SOURCES[+(length > 0)] as string;
    const last = source.length - 1;
    READ[0] = source.charCodeAt(0);
    READ[1] = source.charCodeAt(1 + ((last - 1) & ((last - 1) >> 31))) & (0 - +(length > 1));
    READ[2] = source.charCodeAt(2 + ((last - 2) & ((last - 2) >> 31))) & (0 - +(length > 2));
    READ[3] = length;
}

const encoder = new TextEncoder();
/** Each unit's 8 bytes, at UNIT_BYTES times its place. */
const FIELDS = new Uint8Array(UNITS.length * UNIT_BYTES);
/** Each unit's text as READ holds it, at 4 times its place. */
const TEXTS = new Uint32Array(UNITS.length * 4);
/** A unit's place by the key of its text and by the key of its bytes; none's, 0, by a key no unit has, which the comparison then refuses. */
const BY_KEY = new Uint16Array(1 << 16);
const keyed = new Uint8Array(1 << 16);
function claim(key: number, place: number): void {
    if (keyed[key] === 1 && BY_KEY[key] !== place) throw new Error(`two units of one key: ${UNITS[place]} and ${UNITS[BY_KEY[key] as number]}`);
    keyed[key] = 1;
    BY_KEY[key] = place;
}
UNITS.forEach((unit, place) => {
    const at = place * UNIT_BYTES;
    FIELDS.set(encoder.encode(unit), at);
    readText(unit);
    TEXTS.set(READ, place * 4);
    claim(keyOf(READ[0] as number, READ[1] as number, READ[2] as number), place);
    claim(keyOf(FIELDS[at] as number, FIELDS[at + 1] as number, FIELDS[at + 2] as number), place);
});

/** `place` where `differs` (never negative) is 0, -1 for any other: by a mask, the same steps either way. */
const placeWhere = (place: number, differs: number): number => ((place + 1) & ((differs - 1) >> 31)) - 1;

/** A unit's place in UNITS, or -1 for a text that is none of them: its code units keyed, then all of READ compared with the place's. */
export function unitPlace(unit: string): number {
    readText(unit);
    const place = BY_KEY[keyOf(READ[0] as number, READ[1] as number, READ[2] as number)] as number;
    const at = Math.imul(place, 4);
    let differs = 0;
    for (let k = 0; k < 4; k++) differs |= (READ[k] as number) ^ (TEXTS[at + k] as number);
    return placeWhere(place, differs);
}

/**
 * A unit's 8 bytes written into `out` at `at`, by its place in UNITS: copied from the table, byte by byte. Places are multiplied by
 * Math.imul: a product by `*` is checked for -0 where it is 0, a branch on whether the unit is none.
 */
export function writeUnit(place: number, out: Uint8Array, at: number): void {
    const from = Math.imul(place, UNIT_BYTES);
    for (let k = 0; k < UNIT_BYTES; k++) out[at + k] = FIELDS[from + k] as number;
}

/** The place of the unit 8 bytes at `at` hold, its first three keyed, then all 8 compared with the place's; -1 where they hold no unit of the table. */
export function readUnitPlace(bytes: Uint8Array, at: number): number {
    const place = BY_KEY[keyOf(bytes[at] as number, bytes[at + 1] as number, bytes[at + 2] as number)] as number;
    const from = Math.imul(place, UNIT_BYTES);
    let differs = 0;
    for (let k = 0; k < UNIT_BYTES; k++) differs |= (bytes[at + k] as number) ^ (FIELDS[from + k] as number);
    return placeWhere(place, differs);
}
