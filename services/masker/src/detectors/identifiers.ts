// The identifiers of the United States and the United Kingdom, and the IBAN and the BIC, which are international: each an IDENTIFIER, its
// canonical prefixed by its kind -- "iban:", "ssn:", "nino:", "vat:", "routing:", "sortcode:", "bic:", "account:" -- so that two kinds
// sharing their digits are two identities. The shape alone decides where it is strong enough: an IBAN by its country's length and its check
// digits, an SSN joined by hyphens in its valid ranges, a National Insurance number of an allocated prefix (and QQ, HMRC's documentation
// prefix: its examples are what people copy), a VAT number after GB that passes HMRC's check. A trigger word must stand before the rest: a
// routing number and a sort code have the shapes of an order number and of a date (12-03-85), a BIC that of many a word of eight capitals
// ("BALANCES"), an account any number's. The account and the sort code hold the floor, which the model's labels alone do not: without them
// an account after "a/c", and sort codes and accounts under a table's header, stand in clear. Wherever a number is read in groups, or a
// trigger's words, a space is any separator of a pasted text (separators.ts); and a separator joins a row's cells as it joins a
// value's groups, so that a value never runs on into the next one: an account is read around the values detectAll hands it (accountsOf).

import { BREAK_CHAR, cellsOf, hasSpace, isSpace, NEXT_NUMBER, NOT_SPACE, SPACE, toItsValue } from './separators.ts';
import { coverageOf, type DetectorSpan, type Taken } from './types.ts';
import { abaRoutingValid, ibanValid, ukVatValid } from './checksums.ts';
import { ukNumberAt } from './ukNumber.ts';
import { SealedSet } from '../sealed.ts';

/** The IBAN registry's length for each country that issues one. */
export const IBAN_LENGTHS: Readonly<Record<string, number>> = Object.freeze({
    AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BR: 29, BY: 28, CH: 21, CR: 22,
    CY: 28, CZ: 24, DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FK: 18, FO: 18, FR: 27, GB: 22,
    GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30,
    KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MN: 20, MR: 27,
    MT: 31, MU: 30, NI: 28, NL: 18, NO: 15, OM: 23, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33,
    SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29,
    VA: 22, VG: 24, XK: 20, YE: 30,
});

const WINDOW = 48;
const ALNUM = /[A-Za-z0-9]/;

/**
 * The words that may stand between a trigger and its number, and nothing else: "VAT Reg No: 123 4567 89", "His SSN is 123-45-6789",
 * "Account No. 12345678", "Account numbers", a row's cells after it. A trigger further back, with other words between, is another number's:
 * "SSN 122-10-5155; routing 122105155" has one SSN and one routing number. Across as many line breaks as a label reaches (toItsValue).
 */
const CONNECTORS = `${toItsValue(String.raw`(?:${SPACE}*(?:no\.?|nr\.?|numbers?|num\.?|#|code|reg\.?|registration|registered|under|is|was|:|-|/))*${SPACE}*`)}$`;

/** Whether `trigger` (a pattern over lowercase text) ends right before `start`, but for the connectors. */
function triggeredBy(text: string, start: number, trigger: string, connectors: string = CONNECTORS): boolean {
    const before = text.slice(Math.max(0, start - WINDOW), start).toLowerCase();
    return new RegExp(String.raw`(?:^|[^\p{L}\p{N}])(?:${trigger})${connectors}`, 'u').test(before);
}

const SSN_TRIGGERS = String.raw`ssn|ss#|social${SPACE}security|social${SPACE}sec\.?`;
const VAT_TRIGGERS = String.raw`vat`;
const ROUTING_TRIGGERS = String.raw`routing|aba|rtn|transit|routing/transit`;
/** A BIC's long names. */
const BIC_LONG = String.raw`bank${SPACE}identifi(?:er|cation)${SPACE}code|business${SPACE}identifier${SPACE}code`;
/** A BIC's labels as a table's header writes them: a column named "SWIFT" holds codes (table.ts reads its cells after "SWIFT: "). */
const BIC_HEADER = String.raw`\(?(?:swift|bic)\)?|${BIC_LONG}`;
/**
 * A BIC's labels in the text: the code's own name, "BIC", alone or with the IBAN it labels too ("BIC/IBAN", "BIC & IBAN"), "BIC/SWIFT", the
 * long names, the plural of a list ("BICs"); and SWIFT where a word or a mark after it names its code ("SWIFT code", "SWIFT:", "SWIFT/BIC").
 * SWIFT alone names the network, "SWIFT TRANSFER": detectBics reads the code after it where the code's place says it is one (SWIFT_ALONE).
 */
const BIC_TRIGGERS = String.raw`\(?bics?\)?(?:${SPACE}*(?:/|&|,|and)${SPACE}*(?:iban|swift|aba|routing))?|swift-?bics?|${BIC_LONG}`
    + String.raw`|\(?swift\)?(?=${SPACE}*(?::|#|[-/(]|(?:codes?|bic|id|identifier|address|no|nr|numbers?)(?![\p{L}\p{N}])))`;
/**
 * What stands between a BIC's label and its code: the connectors of a number's label ("The BIC was ..."), and a BIC's own -- its ID, its
 * address, a bracket after the label ("BIC (SWIFT code)", "BIC (8 or 11 characters)"), the bank it is of ("BIC of the beneficiary bank").
 */
const BIC_CONNECTORS = `${toItsValue(String.raw`(?:${SPACE}*(?:no\.?|nr\.?|numbers?|num\.?|#|codes?|id|identifier|address|reg\.?|registration|registered|under|is|was|:|-|/|\([^()\n]{0,40}\)`
    + String.raw`|of${SPACE}+(?:(?:the|your|our|their|his|her|my)${SPACE}+)?(?:[\p{L}'\u2019]+${SPACE}+){0,2}?bank(?:['\u2019]s)?))*${SPACE}*`)}$`;
/** SWIFT alone before the code, only spaces and line breaks between. */
const SWIFT_ALONE = new RegExp(String.raw`(?:^|[^\p{L}\p{N}])\(?swift\)?${toItsValue(`${SPACE}*`)}$`, 'u');
/**
 * SWIFT alone written in capitals, as a compact line of bank details or a sentence writes its label ("Halq Trading | SWIFT QUIRFRPP |
 * Frankfurt"): a word of a code's shape and a country's letters after it is read as a code; the words a statement writes there are listed
 * (NOT_A_BIC), a list that ends.
 */
const SWIFT_CAPITALS = new RegExp(String.raw`(?:^|[^\p{L}\p{N}])\(?SWIFT\)?${toItsValue(`${SPACE}*`)}$`, 'u');
/** The marks that part the fields of a line of bank details: a list's, a sentence's, a middle dot, a bullet, a slash, a dash. */
const FIELD_MARK = String.raw`[,;:.|)\]/\u00B7\u2022\u2013\u2014]|-(?![\p{L}\p{N}])`;
/** Another bank detail's label after a code: "SWIFT QUIRFRPP, IBAN ...", "SWIFT QUIRFRPP / IBAN ...". */
const DETAIL_AFTER = new RegExp(String.raw`^${SPACE}*(?:${FIELD_MARK}|and)?${SPACE}*(?:iban|bic|account|acct|a/c|sort${SPACE}code)(?![\p{L}\p{N}])`, 'iu');
/** A code that ends its field: the line's end, a tab, a mark that parts fields. */
const FIELD_END = new RegExp(String.raw`^(?:\t|${SPACE}*(?:$|[\r\n]|${FIELD_MARK}))`, 'u');
/** A bank detail near a code, on its line or the lines around it: an IBAN's, an account's or a sort code's label, a bank, its beneficiary. */
const BANK_WORD = new RegExp(String.raw`(?:^|[^\p{L}\p{N}])(?:iban|account|acct|a/c|sort${SPACE}code|bank|beneficiary)(?![\p{L}\p{N}])`, 'iu');
/** How far around a code a bank detail is looked for, before it and after it. */
const NEAR_BEFORE = 160;
const NEAR_AFTER = 80;
/** Between two codes of a list after one label: one mark of a list, a few spaces at most (a longer gap is read nowhere: the cost). */
const ONE_MARK = new RegExp(String.raw`^${SPACE}*(?:[/,;&|]|and|or)${SPACE}*$`, 'iu');
const LIST_GAP_MOST = 12;
/** A label that names a list: "BICs", "SWIFT codes". */
const PLURAL = new RegExp(String.raw`(?:^|[^\p{L}\p{N}])(?:bics|swift-?bics|(?:swift|bic)${SPACE}*codes)(?![\p{L}\p{N}])`, 'iu');
/** Between an IBAN and its BIC: spaces and line breaks, one mark of a list at most, a few units at most. */
const IBAN_GAP = new RegExp(String.raw`^(?:${SPACE}|[\r\n])*(?:(?:[/,;&|]|and)(?:${SPACE}|[\r\n])*)?$`, 'iu');
const IBAN_GAP_MOST = 24;
/** A label before an IBAN that names its BIC too, the two in one label: "IBAN/BIC", "(IBAN, BIC)", "IBAN & SWIFT", "BIC/IBAN". */
const NAMES_BOTH = new RegExp(String.raw`(?:^|[^\p{L}\p{N}])(?:iban${SPACE}*(?:/|&|,|\+|and|und)${SPACE}*(?:bic|swift)|(?:bic|swift)${SPACE}*(?:/|&|,|\+|and|und)${SPACE}*iban)(?![\p{L}\p{N}])`, 'iu');
const SORT_CODE_TRIGGERS = String.raw`sort(?:${SPACE}|-)?code|s/c`;
const ACCOUNT_TRIGGERS = String.raw`account|acct\.?|a/c|acc\.?|savings|checking|chequing`;
/** Every identifier's trigger, in any case: a table's header reads them too (table.ts). */
export const IDENTIFIER_LABEL = `(?:${[SSN_TRIGGERS, VAT_TRIGGERS, ROUTING_TRIGGERS, SORT_CODE_TRIGGERS, BIC_HEADER, ACCOUNT_TRIGGERS].join('|')})`;

/** A dash of any kind, or a soft hyphen: what a document or a paste writes between an IBAN's groups. */
const DASH_OR_SOFT_HYPHEN = new RegExp(String.raw`[\p{Pd}\u00AD]`, 'u');
/**
 * The IBAN in any grouping a PDF's or a scan's text writes, its country's length and check digits kept: up to three blanks, dashes or soft
 * hyphens between two of its characters, one line break in all, and in its first four only where its letters are capitals ("No 93860111179"
 * is an account's number). Declared: a dot or a slash between groups, or a BBAN opening after a gap as another IBAN's head, makes no IBAN.
 */
export function detectIbans(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    const separator = (at: number) => isSpace(text[at]!) || DASH_OR_SOFT_HYPHEN.test(text[at]!) || LINE_BREAK.test(text[at]!);
    // A head after no letter: after a number's digits too, as a bank's line glues an IBAN onto a sum ("€1,250.00DE89…").
    for (const head of text.matchAll(/(?<![A-Za-z])[A-Za-z]/g)) {
        const start = head.index;
        let compact = '';
        let length: number | undefined;
        let parted = false;
        let breaks = 0;
        let i = start;
        let end = start;
        while (i < text.length && (length === undefined || compact.length < length)) {
            const c = text[i]!;
            if (ALNUM.test(c)) {
                // Two letters, the country's; two digits, the check's; then its BBAN.
                if (compact.length < 2 ? !/[A-Za-z]/.test(c) : compact.length < 4 && !/[0-9]/.test(c)) break;
                compact += c;
                i++;
                end = i;
                if (compact.length === 2 && (length = IBAN_LENGTHS[compact.toUpperCase()]) === undefined) break;
            } else if (compact.length > 0 && separator(i)) {
                // A run of at most three separators, one line break at most in the whole reading ("\r\n" one), then a character of the
                // IBAN -- never the head of another IBAN, two capitals of a country the registry names and two digits: read on over a
                // gap into the next IBAN, a short one before it takes that IBAN's first group, the glued reading passes the check one
                // time in 97, and the IBAN after it loses its span, its account in clear.
                let j = i;
                while (j < text.length && j - i < 3 && separator(j)) {
                    if (LINE_BREAK.test(text[j]!) && !(text[j] === '\n' && text[j - 1] === '\r')) breaks++;
                    j++;
                }
                if (breaks > 1 || j >= text.length || !ALNUM.test(text[j]!)) break;
                if (compact.length >= 4 && /^[A-Z]{2}[0-9]{2}/.test(text.slice(j, j + 4)) && IBAN_LENGTHS[text.slice(j, j + 2)] !== undefined) break;
                if (compact.length < 4) parted = true;
                i = j;
            } else {
                break;
            }
        }
        if (length === undefined || compact.length !== length || (end < text.length && ALNUM.test(text[end]!))) continue;
        if (parted && !/^[A-Z]{2}/.test(compact)) continue;
        compact = compact.toUpperCase();
        if (!ibanValid(compact)) continue;
        spans.push({ start, end, type: 'IDENTIFIER', detector: 'iban', canonical: `iban:${compact}` });
    }
    return spans;
}

/** Three groups joined alike: by two hyphens, by two spaces, or by nothing; the middle group is the one caught. */
const groupsOf = (first: string, middle: string, last: string) =>
    new RegExp(String.raw`(?<![\d-])(${first})(?:-(${middle})-|${SPACE}(${middle})${SPACE}|(${middle}))(${last})(?![\d-])`, 'gu');
const SSN = groupsOf(String.raw`\d{3}`, String.raw`\d{2}`, String.raw`\d{4}`);
const SORT_CODE = groupsOf(String.raw`\d{2}`, String.raw`\d{2}`, String.raw`\d{2}`);

export function detectSsns(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    for (const m of text.matchAll(SSN)) {
        const [whole, area, , , , serial] = m as unknown as [string, string, string, string, string, string];
        const group = m[2] ?? m[3] ?? m[4]!;
        if (area === '000' || area === '666' || area[0] === '9' || group === '00' || serial === '0000') continue;
        if (m[2] === undefined && !triggeredBy(text, m.index, SSN_TRIGGERS)) continue;
        spans.push({ start: m.index, end: m.index + whole.length, type: 'IDENTIFIER', detector: 'ssn', canonical: `ssn:${area}${group}${serial}` });
    }
    return spans;
}

/** The prefixes HMRC does not allocate, and the letters neither position takes. */
const NINO_FIRST = /[A-CEGHJ-PR-TW-Z]/;
const NINO_SECOND = /[A-CEGHJ-NPR-TW-Z]/;
const NINO_UNALLOCATED = new Set(['BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ']);
const NINO = new RegExp(String.raw`(?<![A-Za-z0-9])([A-Za-z]{2})${SPACE}?(\d{2})${SPACE}?(\d{2})${SPACE}?(\d{2})${SPACE}?([A-Da-d])(?![A-Za-z0-9])`, 'gu');

export function detectNinos(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    for (const m of text.matchAll(NINO)) {
        if (hasSpace(m[0]) && m[0] !== m[0].toUpperCase()) continue;
        const prefix = m[1]!.toUpperCase();
        const allocated = NINO_FIRST.test(prefix[0]!) && NINO_SECOND.test(prefix[1]!) && !NINO_UNALLOCATED.has(prefix);
        if (!allocated && prefix !== 'QQ') continue;
        const canonical = `nino:${prefix}${m[2]}${m[3]}${m[4]}${m[5]!.toUpperCase()}`;
        spans.push({ start: m.index, end: m.index + m[0].length, type: 'IDENTIFIER', detector: 'nino', canonical });
    }
    return spans;
}

/** A VAT number; its branch is never a group another value took, an amount's ("84 500.00 GBP"). */
export function detectUkVat(text: string, taken: Taken = []): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    const takenIn = coverageOf(text.length, taken);
    const pattern = new RegExp(String.raw`(?<![A-Za-z0-9])(GB${SPACE}?)?(?:(GD|HA)${SPACE}?(\d{3})|(\d{3})${SPACE}?(\d{4})(${SPACE}?)(\d{2})(?:\6(\d{3})(?!${NEXT_NUMBER}))?)(?![A-Za-z0-9])`, 'gi');
    for (const m of text.matchAll(pattern)) {
        const gb = m[1] !== undefined;
        const triggered = triggeredBy(text, m.index, VAT_TRIGGERS);
        let digits: string;
        if (m[2] !== undefined) {
            if (!gb) continue;
            const n = Number(m[3]);
            const kind = m[2].toUpperCase();
            if ((kind === 'GD' && n >= 500) || (kind === 'HA' && n < 500)) continue;
            digits = `${kind}${m[3]}`;
        } else {
            const branch = m[8] !== undefined && !takenIn(m.index + m[0].length - 3, m.index + m[0].length) ? m[8] : '';
            digits = `${m[4]}${m[5]}${m[7]}${branch}`;
            const checked = ukVatValid(digits.slice(0, 9));
            if (!triggered && !(gb && checked)) continue;
            if (m[8] !== undefined && branch === '') {
                spans.push({ start: m.index, end: m.index + m[0].length - 3 - m[6]!.length, type: 'IDENTIFIER', detector: 'vat', canonical: `vat:GB${digits}` });
                continue;
            }
        }
        spans.push({ start: m.index, end: m.index + m[0].length, type: 'IDENTIFIER', detector: 'vat', canonical: `vat:GB${digits}` });
    }
    return spans;
}

export function detectRoutingNumbers(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    for (const m of text.matchAll(/(?<![\d-])\d{9}(?![\d-])/g)) {
        if (!abaRoutingValid(m[0]) || !triggeredBy(text, m.index, ROUTING_TRIGGERS)) continue;
        spans.push({ start: m.index, end: m.index + 9, type: 'IDENTIFIER', detector: 'routing', canonical: `routing:${m[0]}` });
    }
    return spans;
}

/**
 * A BIC's shape (ISO 9362): eight or eleven capitals and digits, its first six letters, a whole word in any script -- no letter, digit or
 * mark beside it, nor a soft hyphen after it. A zero-width space is a space to every rule (separators.ts) and parts two words.
 */
const BIC = /(?<![\p{L}\p{N}\p{M}])[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?(?![\p{L}\p{N}\p{M}\u00AD])/gu;
/** ISO 3166-1's two letters of every country, and XK, which SWIFT writes for Kosovo: a BIC's fifth and sixth characters. */
const BIC_COUNTRIES: SealedSet<string> = new SealedSet(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR '
    + 'BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM '
    + 'FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE '
    + 'KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX '
    + 'MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH '
    + 'SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN '
    + 'VU WF WS YE YT ZA ZM ZW XK').split(' '));
/** The words a form writes in a code's place, of a code's shape and a country's letters fifth and sixth (REQUIRED's IR): no code. */
const NOT_A_BIC: SealedSet<string> = new SealedSet(['REQUIRED', 'VERIFIED', 'PROVIDED', 'ATTACHED', 'ACCEPTED', 'DECLINED', 'DISABLED', 'UNAVAILABLE',
    'UNSPECIFIED', 'UNDISCLOSED', 'UNCONFIRMED', 'SUPPLIED', 'ASSIGNED', 'RESOLVED', 'MISMATCH', 'TRANSACTION', 'MESSAGES', 'CUSTOMER', 'BENEFICIARY',
    'OVERSEAS', 'PLATFORM', 'REVERSAL', 'CREDITED', 'DELIVERY', 'HOLDINGS', 'PARTNERS', 'PROPERTY', 'INDUSTRY', 'INSTRUCTION', 'CONNECTIONS']);

/** Whether letters of a BIC's shape are one: a country's fifth and sixth, and no word a form writes in its place. */
const isABic = (code: string): boolean => BIC_COUNTRIES.has(code.slice(4, 6)) && !NOT_A_BIC.has(code);

/** Whether a stretch is written as a BIC and nothing else. */
export function writtenAsABic(surface: string): boolean {
    return surface !== '' && surface.replace(BIC, '') === '' && isABic(surface);
}

/** Whether a bank detail stands near a code: a bank's word on its line or the lines around it, or an IBAN the rule read. */
function bankNear(text: string, start: number, end: number, ibans: readonly DetectorSpan[], iban: number): boolean {
    if (BANK_WORD.test(text.slice(Math.max(0, start - NEAR_BEFORE), start)) || BANK_WORD.test(text.slice(end, end + NEAR_AFTER))) return true;
    const before = ibans[iban];
    const after = ibans[iban + 1];
    return (before !== undefined && start - before.end <= NEAR_BEFORE) || (after !== undefined && after.start - end <= NEAR_AFTER);
}

/**
 * The BIC after its label: a bank code, in the floor, which the model may read only as a username, in clear with the usernames switched off.
 * A code and the same with the branch "XXX" are two identities: a split costs a tag more, a merge would give one form back for the other.
 * A code costs a window: the list and the IBAN's neighbour read the few units between, never the stretch back to the last code or IBAN.
 */
export function detectBics(text: string, ibans: readonly DetectorSpan[] = detectIbans(text)): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    let last = -1;
    let plural = false;
    let iban = -1;
    for (const m of text.matchAll(BIC)) {
        const code = m[0];
        if (!isABic(code)) continue;
        const start = m.index;
        const end = start + code.length;
        // The IBAN that ends last before the code; the spans stand in the text's order.
        while (iban + 1 < ibans.length && ibans[iban + 1]!.end <= start) iban++;
        const before = ibans[iban];
        const window = text.slice(Math.max(0, start - WINDOW), start).toLowerCase();
        const after = text.slice(end, end + WINDOW);
        const named = triggeredBy(text, start, BIC_TRIGGERS, BIC_CONNECTORS);
        const labelled = named
            // SWIFT alone, the network's name: written in capitals, the label of a compact line of bank details; else before a code that holds
            // a digit, one another bank detail follows, or one that ends its field with a bank detail near it ("IBAN ... Swift QUIRFRPP." on a
            // line or the lines around it). "Taylor Swift CONCERTS" is no label; a statement's words after SWIFT are no code (NOT_A_BIC).
            || (SWIFT_ALONE.test(window) && (SWIFT_CAPITALS.test(text.slice(Math.max(0, start - WINDOW), start)) || /[0-9]/.test(code)
                || DETAIL_AFTER.test(after) || (FIELD_END.test(after) && bankNear(text, start, end, ibans, iban))))
            // The next code of a list after one label: after a label that names a list, or one that holds a digit -- a word after a code
            // ("BIC: QUIRFRPP, LOVELACE A") is no code.
            || (last >= 0 && start - last <= LIST_GAP_MOST && ONE_MARK.test(text.slice(last, start)) && (plural || /[0-9]/.test(code)))
            // Beside its IBAN under one label that names both: "IBAN/BIC: GB82 ... / QUIRFRPP", across a line break too.
            || (before !== undefined && start - before.end <= IBAN_GAP_MOST && IBAN_GAP.test(text.slice(before.end, start))
                && NAMES_BOTH.test(text.slice(Math.max(0, before.start - WINDOW), before.start)));
        if (!labelled) continue;
        if (named || last < 0 || start - last > LIST_GAP_MOST) plural = PLURAL.test(window);
        spans.push({ start, end, type: 'IDENTIFIER', detector: 'bic', canonical: `bic:${code}` });
        last = end;
    }
    return spans;
}

export function detectSortCodes(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    for (const m of text.matchAll(SORT_CODE)) {
        if (!triggeredBy(text, m.index, SORT_CODE_TRIGGERS)) continue;
        spans.push({ start: m.index, end: m.index + m[0].length, type: 'IDENTIFIER', detector: 'sortcode', canonical: `sortcode:${m[1]}${m[2] ?? m[3] ?? m[4]}${m[5]}` });
    }
    return spans;
}

/** An account's run: 6 to 17 digits, compact or in groups, never ending on a group that opens another number. */
const ACCOUNT = new RegExp(String.raw`(?<![\d-])\d(?:(?:${SPACE}|-)?\d){5,16}(?!\d|${NEXT_NUMBER})`, 'gu');
const ACCOUNT_GROUP = new RegExp(`${NOT_SPACE}+`, 'gu');

/**
 * Whether a UK number begins at a position of the text with its trunk zero: a phone's area code beside an account (ukNumber.ts). A NANP
 * shape, or a "00", is too easily read out of an account's own groups: "1234 5678 90 2024" or "20 00 00 31926819" read so would leave the
 * account whole in clear.
 */
function opensPhone(text: string, at: number): boolean {
    return ukNumberAt(text, at);
}

/**
 * A date written with hyphens and its year of four digits, which is never an account's group: "2024-01-05",
 * "14-03-1985". Read in the text, where the account's pattern may have stopped inside it at seventeen digits.
 */
const DATE_AT = /^(?:(?:19|20)\d{2}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}-(?:19|20)\d{2})(?!\d)/;

/**
 * The accounts of a run, its groups what stands between two of its spaces, of any size ("1234 56789"): each stretch between the groups
 * another value took -- a card, an amount written with its currency, another identifier -- is one account, up to the first group past
 * its own first that a UK phone or a date begins with, left out of it ("4417 1234 5678" beside "020 7946 0959", "2024-01-05" in a row's next cell).
 */
function accountsOf(raw: string, start: number, takenIn: (from: number, to: number) => boolean, endsBefore: (at: number) => boolean): Array<{ readonly start: number; readonly end: number }> {
    const accounts: Array<{ start: number; end: number }> = [];
    let first = -1, end = -1, cut = false;
    const close = () => {
        if (first !== -1) accounts.push({ start: first, end });
        first = -1;
        cut = false;
    };
    for (const g of raw.matchAll(ACCOUNT_GROUP)) {
        const at = start + g.index;
        if (takenIn(at, at + g[0].length)) close();
        else if (!cut && first !== -1 && endsBefore(at)) cut = true;
        else if (!cut) {
            if (first === -1) first = g.index;
            end = g.index + g[0].length;
        }
    }
    close();
    return accounts;
}

/** The fewest digits an account holds. */
const ACCOUNT_LEAST = 6;
/** A line break, to read the run's line and the lines above it. */
const LINE_BREAK = new RegExp(BREAK_CHAR, 'u');
const YEAR = /^(?:19|20)\d{2}$/;

/**
 * Whether the run at `at` opens its line under a table's header: no letter before it on its line, and the nearest line
 * above that holds anything holds a tab or a pipe. Read over the 200 characters before the run, a label's reach.
 */
function underAHeader(text: string, at: number): boolean {
    const lines = text.slice(Math.max(0, at - 200), at).split(LINE_BREAK);
    if (/\p{L}/u.test(lines.at(-1)!)) return false;
    for (let k = lines.length - 2; k >= 0; k--) if (lines[k]!.trim() !== '') return /[\t|]/u.test(lines[k]!);
    return false;
}

export function detectAccountNumbers(text: string, taken: Taken = []): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    const takenIn = coverageOf(text.length, taken);
    for (const m of text.matchAll(ACCOUNT)) {
        if (!triggeredBy(text, m.index, ACCOUNT_TRIGGERS)) continue;
        // A row's cells are two values (separators.ts, cellsOf): each cell of the run is read as an account of its own, so that a tab
        // never makes two numbers one identity, nothing the run held whole left in clear but a later cell too short for an account. A
        // first cell too short goes on into the next as the space joins them, "Account no.", a tab, "4417", a tab, "1234567" one account,
        // its label on its line or the line above, never "4417" in clear; under a table's header (underAHeader) it is its own column's,
        // "Year", a tab, "Account" over "2021", a tab, "52867430" a year and an account; and a first cell that is a year never goes on into the next.
        const endsBefore = (at: number) => DATE_AT.test(text.slice(at, at + 11)) || opensPhone(text, at);
        const cells = [...cellsOf(m[0])];
        const first = m[0].slice(cells[0]!.start, cells[0]!.end);
        if (cells.length > 1 && first.replace(/\D/g, '').length < ACCOUNT_LEAST && !YEAR.test(first) && !underAHeader(text, m.index)
            && !endsBefore(m.index + cells[1]!.start)) {
            cells.splice(0, 2, { start: cells[0]!.start, end: cells[1]!.end });
        }
        for (const cell of cells) {
            const raw = m[0].slice(cell.start, cell.end);
            const start = m.index + cell.start;
            // A later cell that opens with a date or a UK number is that value, as such a group ends the run's account.
            if (cell.start > 0 && endsBefore(start)) continue;
            for (const account of accountsOf(raw, start, takenIn, endsBefore)) {
                const digits = raw.slice(account.start, account.end).replace(/\D/g, '');
                if (digits.length < ACCOUNT_LEAST) continue;
                spans.push({ start: start + account.start, end: start + account.end, type: 'IDENTIFIER', detector: 'account', canonical: `account:${digits}` });
            }
        }
    }
    return spans;
}

/** Every identifier: the account read around the others and around what `taken` holds (detectAll's cards and amounts written as money). */
export function detectIdentifiers(text: string, taken: Taken = []): DetectorSpan[] {
    const ibans = detectIbans(text);
    const fixed = [...ibans, ...detectSsns(text), ...detectNinos(text), ...detectUkVat(text, taken), ...detectRoutingNumbers(text), ...detectSortCodes(text),
        ...detectBics(text, ibans)];
    return [...fixed, ...detectAccountNumbers(text, [...taken, ...fixed])];
}
