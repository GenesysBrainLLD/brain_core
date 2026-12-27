// The values the model reads -- an e-mail, a phone, a domain, an identifier, an amount, a date of birth, an address or a part of one --,
// each a value as a detector's is: written under its reading's tag type (categories.ts, TAG_TYPE), never gated, propagated or extended as
// a name is, and, where its type has an identity (EMAIL, PHONE, DOMAIN, IDENTIFIER), keyed by a canonical read from its own text, the
// rule's where a rule reads that form, so that one value the model reads in one place and a rule in another is one identity: a host as
// detectors/domain.ts keys it (domainKey), a number of the floor under its rule's key where the rule's shape and check hold, else its
// letters and digits under "id:"; a phone by every token past its label (phoneKey, THE KEY'S MAP). Every digit is read as the detectors
// read it (detectors/separators.ts, readDigits): a phone or an identifier is one identity in any script. An IP address keeps its
// separators, which tell two apart; a handle, a leading "@", is lowercase, the "@" aside, and another username keeps its case: the model
// reads a case-sensitive code as one. A surface loses at its edges only what is not its own -- blanks, enclosing quotes and brackets, at its
// end a sentence's closing mark --, never a handle's underscore or an IPv6 address's colons.

import { TAG_TYPE, type Reading } from '../categories.ts';
import { isARate } from '../detectors/amount.ts';
import { abaRoutingValid, ibanValid } from '../detectors/checksums.ts';
import { detectDomains, domainKey } from '../detectors/domain.ts';
import { detectNinos, detectSsns, detectUkVat, IBAN_LENGTHS } from '../detectors/identifiers.ts';
import { FUNCTION_WORDS } from '../detectors/words.ts';
import { ipv4Canonical, ipv6Canonical } from '../detectors/ip.ts';
import { INERT, readDigits, withoutMarks } from '../detectors/separators.ts';
import { detectAll } from '../detectors/index.ts';
import { DETECTOR_CATEGORY } from '../detectors/types.ts';
import { SealedSet } from '../sealed.ts';
import { codePointBefore } from './candidate.ts';
import { asFolded, holdsAsFolded } from './fold.ts';

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const LEADING = /^[\s"'\u201C\u2018\u00AB(\[{<]+/u;
/** A character a value loses at its end: a blank, a closing quote or bracket, a sentence's mark. Each is one UTF-16 unit. */
const TRAILING_MARK = /[\s"'\u201D\u2019\u00BB)\]}>.,;!?]/u;

/**
 * A surface less its trailing marks, read back from its end: linear. A pattern of a repeated class anchored at the end alone, used to
 * replace, is tried again from each of a run's characters that does not end the text: "A", 3,000 dots and "Z" read the run's square,
 * 4 ms a call.
 */
function withoutTrailingMarks(surface: string): string {
    let end = surface.length;
    while (end > 0 && TRAILING_MARK.test(surface[end - 1]!)) end--;
    return surface.slice(0, end);
}
/**
 * A value's text as its canonical reads it, for its digits, its number words and a phone's key: the digits' view, then NFKC (as
 * modelValueCanonical reads an identifier), so that a superscript, a circled or a mathematical digit is its digit and a card or a phone
 * written so holds its kind. No offset of it is read back into the text.
 */
const digitsView = (surface: string): string => readDigits(surface).normalize('NFKC');
const digitsOf = (surface: string): string => digitsView(surface).replace(/[^0-9]/g, '');

/**
 * A table of a text's words with no prototype, so that a word is looked up as an own key alone: read from a plain object, "constructor"
 * finds Object's constructor, a number word to the key, whose repeat throws before any write.
 */
function wordTable(entries: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
    return Object.freeze(Object.assign(Object.create(null) as Record<string, string>, entries));
}

/** The digits of each number word a phone is spoken in. */
const NUMBER_WORDS = wordTable({
    zero: '0', oh: '0', nought: '0', naught: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
});

/**
 * The national shapes read where no "+" says a phone's region, disjoint: NANP's ten digits, a leading 1 optional, no 0 or 1 opening the area
 * code or the exchange, under +1; the UK's trunk 0 and nine or ten digits, never 04 or 06, under +44; neither, "noregion:" and the key. No
 * default region: a number of another plan is two identities with and without its "+", and written nationally may read as a UK or US one.
 */
export function nationalCanonical(key: string): string {
    if (/^1?[2-9]\d{2}[2-9]\d{6}$/.test(key)) return `+1${key.slice(-10)}`;
    if (/^0[1235789]\d{8,9}$/.test(key)) return `+44${key.slice(1)}`;
    return `noregion:${key}`;
}

/** A spoken number: the digits it holds, and its key -- the digits, and in its place each repetition no digit follows. */
type Spoken = { readonly digits: string; readonly key: string };

/** The two digits of a teen or a tens word: before a colon such a word is two digits, as "12:" is (indexWithColon). */
const TEENS_AND_TENS = wordTable({
    ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18',
    nineteen: '19', twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90',
});

/**
 * The marks that only group a number's digits, dropped from its key; a line break only at the reading's edges, as two groups on two lines may
 * be two values. Any other mark stays in its place (numberWords): a slash, a comma, a hash, a star, an inner "+" can tell two numbers apart.
 */
/** A line break, of any of the kinds a text writes one with. */
const LINE_BREAK = /[\n\r\v\f\x85\u2028\u2029]/u;
const GROUPING = /[\t\p{Zs}\p{Cf}\p{Pd}\u2212.:\p{Ps}\p{Pe}]/u;

/**
 * The digits a surface holds, written or spoken, in order, as a phone is read out; a repetition repeats the digit after it, or a written
 * group's first ("double 12" is 112). Strict, a word of no number makes the surface none; else, in a phone's key, what is no digit -- a word
 * or a numeric character, an index, a mark grouping none, a repetition no digit follows -- stays in its place: it may tell two numbers apart.
 */
function numberWords(surface: string, strict: boolean): Spoken | undefined {
    let digits = '';
    let key = '';
    let times = 1;
    const read = (value: string) => {
        digits += value;
        key += value;
        times = 1;
    };
    const unapplied = () => {
        if (times > 1) key += `x${times}`;
        times = 1;
    };
    // Not strict, the marks of a gap that group no digits stay in the key in their place (GROUPING); a line break only between two tokens,
    // at the reading's edges it encloses the value.
    const marks = (gap: string, inner: boolean) => {
        for (const ch of gap) {
            if (GROUPING.test(ch) || (!inner && LINE_BREAK.test(ch))) continue;
            unapplied();
            key += `(${ch})`;
        }
    };
    const text = digitsView(surface).toLowerCase();
    // Each token with the next one's start, the gap between them read once (indexWithColon, marks), no token kept past the next.
    const tokens = text.matchAll(strict ? /\p{L}+|[0-9]+/gu : /\p{L}+|[0-9]+|\p{N}/gu);
    let before: string | undefined;
    let next = tokens.next();
    if (!strict) marks(text.slice(0, next.done ? text.length : next.value.index), false);
    while (!next.done) {
        const token = next.value[0];
        const end = next.value.index + token.length;
        next = tokens.next();
        const to = next.done ? text.length : next.value.index;
        const indexed = !strict && indexWithColon(token, before, text, end, to);
        before = token;
        if (indexed) {
            unapplied();
            key += `(${NUMBER_WORDS[token] ?? TEENS_AND_TENS[token] ?? token}:)`;
        } else if (/^[0-9]+$/.test(token)) {
            read(token[0]!.repeat(times) + token.slice(1));
        } else if (NUMBER_WORDS[token] !== undefined) {
            read(NUMBER_WORDS[token]!.repeat(times));
        } else if (token === 'double' || token === 'triple') {
            unapplied();
            times = token === 'double' ? 2 : 3;
        } else if ((token === 'hundred' || token === 'thousand') && digits !== '') {
            unapplied();
            read(token === 'hundred' ? '00' : '000');
        } else {
            if (strict) return undefined;
            unapplied();
            key += `(${token})`;
        }
        if (!strict) marks(text.slice(end, to), !next.done);
    }
    unapplied();
    // A key of words and numeric characters alone still names its number: a surface of digits past the BMP keyed as none would be the
    // key of every such surface.
    return digits === '' && (strict || key === '') ? undefined : { digits, key };
}

/** The words that begin a spoken number besides a digit's: a teen or a tens word, and "o" for a zero, each kept as a word. */
const NUMBER_BEGINNINGS: ReadonlySet<string> = new Set([...Object.keys(TEENS_AND_TENS), 'o']);

/**
 * The words a phone's label is made of besides its colon: a call or a line named, "Tel", "Phone", "Mobile", "Fax", "Call", "Ring", and
 * the words of a number's own label, "number", "No.", "contact".
 */
const LABEL_WORDS: ReadonlySet<string> = new Set([
    'phone', 'phones', 'telephone', 'tel', 'ph', 'mobile', 'mob', 'cell', 'cellphone', 'landline', 'fax', 'call', 'ring', 'dial', 'text',
    'sms', 'whatsapp', 'number', 'numbers', 'no', 'nr', 'num', 'contact', 'home', 'work', 'office', 'direct', 'line', 'option', 'extension',
    'ext',
]);

/**
 * A label's index at its colon, "Tel 1:", "Line two:", the label's and no digit of the number: one digit from 1 to 9, written or spoken, as
 * an area code holds its trunk digit, two digits at least. Two digits before a colon, "06:" or "twenty:", may be an area code as well as an
 * index, and a zero a national number's trunk digit ("0: 20 7946 0958" may be London's): they stay in the key (indexWithColon).
 */
const isLabelIndex = (token: string) => /^[1-9]$/.test(token) || (NUMBER_WORDS[token] !== undefined && NUMBER_WORDS[token] !== '0');

const LETTERS = /^\p{L}+$/u;
const ONE_OR_TWO_DIGITS = /^[0-9]{1,2}$/;

/** Whether a token is one a spoken number begins with: a digit, a numeric character, a number word, a repetition, a teen or a tens word, "o". */
const opensANumber = (token: string) => !LETTERS.test(token) || NUMBER_WORDS[token] !== undefined || token === 'double' || token === 'triple'
    || NUMBER_BEGINNINGS.has(token);

/**
 * Whether a token is an index with its colon, kept in a phone's key in its place, never a digit: one or two written digits, a number word or
 * a teen or a tens word ("twenty:" marked "(20:)" as "20:" is), after no token of a number (`before`), a colon in its gap to the next token
 * (`from` to `to`, read once). The last word of a number spoken whole follows a number's: "oh two oh: 7946 0958" keeps its area code.
 */
function indexWithColon(token: string, before: string | undefined, text: string, from: number, to: number): boolean {
    let colon = false;
    for (let k = from; k < to && !colon; k++) colon = text.charCodeAt(k) === 0x3a;
    if (!colon || (!ONE_OR_TWO_DIGITS.test(token) && NUMBER_WORDS[token] === undefined && TEENS_AND_TENS[token] === undefined)) return false;
    return before === undefined || !(opensANumber(before) || before === 'hundred' || before === 'thousand');
}

const TOKENS = /\p{L}+|[0-9]+|\p{N}/gu;

/**
 * Where a phone's label ends: past the last colon a number follows among a call's or a line's words, one at least, and function words from
 * the start, an index after them at most ("Tel 1:", "Call me on:"), or past an index opening the reading with a colon and a blank, the real
 * model's span "1: 555 0100"; 0 where none. A colon after any other word, or any token after a "+", is the number's ("Tel +one: 555 0100").
 */
function labelEnd(text: string, tokens: readonly RegExpExecArray[]): number {
    let named = false;
    let end = 0;
    // A number follows a token where the last token that opens one stands after it: read once, so the label costs its length.
    const lastOpening = tokens.findLastIndex((t) => opensANumber(t[0].toLowerCase()));
    for (let i = 0; i < tokens.length; i++) {
        const written = tokens[i]![0];
        const word = written.toLowerCase();
        const opening = i === 0 && tokens[0]!.index === 0;
        // An index after a "+" is a country code's, never a label's, after the label's words as alone: "Line +3: 555 0100" is no
        // "555 0100".
        const plusBefore = i > 0 && text.slice(tokens[i - 1]!.index + tokens[i - 1]![0].length, tokens[i]!.index).includes('+');
        // A word after a "+" is the number's, never the label's: "Tel +one: 555 0100" is +1's, though "one" is a function word too, which
        // the label would take with its "+".
        if (plusBefore) break;
        const index = (named || opening) && isLabelIndex(word);
        if (!index && !LABEL_WORDS.has(word) && !FUNCTION_WORDS.has(word)) break;
        named ||= LABEL_WORDS.has(word);
        const after = tokens[i]!.index + written.length;
        const gap = text.slice(after, tokens[i + 1]?.index ?? text.length);
        const colon = gap.lastIndexOf(':');
        // An index that opens the reading is a label's where a colon and a blank follow it: "9:30" is no label's.
        if (colon >= 0 && lastOpening > i && (named || (index && /^\s*:\s/u.test(gap)))) end = after + colon + 1;
        // An index ends the label, at its colon or nowhere.
        if (index) break;
    }
    return end;
}

/**
 * E.164's country codes of two digits: "1" and "7" are of one, and every other code of three (ITU-T E.164, its list of assigned codes,
 * which no code prefixes another). A country code's length is read off its leading digits (countryCodeLength).
 */
const TWO_DIGIT_COUNTRY_CODES: ReadonlySet<string> = new Set([
    '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49', '51', '52', '53', '54', '55',
    '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98',
]);

/** The length of the country code an international number's digits open with: 1, 2 or 3; 0 for digits no code opens, a 0's. */
function countryCodeLength(digits: string): number {
    if (!/^[1-9]/.test(digits)) return 0;
    if (digits[0] === '1' || digits[0] === '7') return 1;
    return TWO_DIGIT_COUNTRY_CODES.has(digits.slice(0, 2)) ? 2 : 3;
}

/**
 * An international number less its trunk "(0)" where it stands right after the country code -- the digits read before it, past the "00"
 * that opens the number where one does, are the whole code --; any other "(0)" is a digit of the number, and stays: dropped, it would make
 * "0049 30 123(0)4567" and "0049 30 1234567" one identity.
 */
function withoutTrunk(number: string, afterDoubleZero: boolean): string {
    const at = number.indexOf('(0)');
    if (at < 0) return number;
    const before = numberWords(number.slice(0, at), false)?.key ?? '';
    const code = !afterDoubleZero ? before : before.startsWith('00') ? before.slice(2) : '';
    if (TRUNK_KEPT.has(code)) return number;
    return /^[0-9]+$/.test(code) && code.length === countryCodeLength(code) ? `${number.slice(0, at)}${number.slice(at + 3)}` : number;
}

/**
 * The country codes whose numbers keep their leading 0 from abroad: Italy's landlines (+39), San Marino's (+378) and the Vatican's (+379),
 * which follow them, and Côte d'Ivoire's (+225). After these a "(0)" is the number's 0: "+39 (0)342 ..." is the landline "+39 0342 ...",
 * never the mobile "+39 342 ...". After another code it is a trunk: a country of the kind left out has one number under two keys, no merge.
 */
const TRUNK_KEPT: ReadonlySet<string> = new Set(['39', '378', '379', '225']);

/** A word whose first two letters are capitals: an exchange's name ("TO", "PEnnsylvania") or a number's letters, never a sentence's word. */
const CAPITALS = /^\p{Lu}\p{Lu}/u;

/**
 * THE KEY'S MAP, what a phone's key drops or normalizes: 1 the edges, 2 the scripts (readDigits), 3 the letters' case, 4 the marks (GROUPING),
 * 5 the label (labelEnd), 6 the words before the number (CAPITALS), 7 the index (indexWithColon), 8 the trunk (withoutTrunk, TRUNK_KEPT), 9 the
 * international prefix, 10 the spoken digits and 11 a word of no number (numberWords), 12 the national shape (nationalCanonical).
 */
function phoneKey(read: string): string {
    // The tokens as written: their letters' case is a mark before the number (6), and each is read lowercase where a list is asked.
    const tokens = [...read.matchAll(TOKENS)];
    let from = labelEnd(read, tokens);
    // The words of a call, a line or a sentence at the label's start, and what stands between them, where written as a sentence's words.
    for (const t of tokens) {
        if (t.index < from) continue;
        const word = t[0].toLowerCase();
        if (opensANumber(word) || !(LABEL_WORDS.has(word) || FUNCTION_WORDS.has(word)) || CAPITALS.test(t[0]) || /[\p{L}\p{N}+]/u.test(read.slice(from, t.index))) break;
        from = t.index + t[0].length;
    }
    const rest = read.slice(from);
    const first = [...rest.matchAll(TOKENS)].find((t) => opensANumber(t[0].toLowerCase()))?.index;
    if (first === undefined) return numberWords(rest, false)?.key ?? '';
    // The international prefix: the "+" whatever stands between it and the number but a letter or a digit -- a format character, a
    // bracket -- or spoken, "plus", and a leading "00". The "+" read only before blanks would make "+", a zero-width space and a Danish
    // number the key of the American number of its digits. Its mark is no word of the key.
    const marker = /(?:\+|(?:^|(?<=[^\p{L}]))plus)[^\p{L}\p{N}]*$/iu.exec(rest.slice(0, first));
    const words = numberWords(rest.slice(0, marker === null ? first : marker.index), false)?.key ?? '';
    let number = rest.slice(first);
    const doubleZero = marker === null && /^00[0-9]/.test(numberWords(number, false)?.key ?? '');
    const international = marker !== null || doubleZero;
    if (international) number = withoutTrunk(number, doubleZero);
    const key = numberWords(number, false)?.key ?? '';
    return international ? `+${words}${doubleZero ? key.slice(2) : key}` : `${words}${key}`;
}

/**
 * The digits of a number spoken in words, as a phone is read out; digits beside the words count as written. Undefined when a word is no
 * number's, or nothing holds a digit.
 */
export function spokenDigits(surface: string): string | undefined {
    return numberWords(surface, true)?.digits;
}

/** A token of a spoken number: digits, a number word, "double" or "triple", "hundred" or "thousand". */
function isNumberToken(token: string): boolean {
    return /^[0-9]+$/.test(token) || NUMBER_WORDS[token] !== undefined || ['double', 'triple', 'hundred', 'thousand'].includes(token);
}

/** What may stand between two tokens of one spoken number: blanks, commas, dots and hyphens. */
const JOIN = /^[\s,.-]*$/u;

/** Whether a surface holds a number as English reads it out, two of its words in a row at least: "eighty nine", "four zero seven". */
export function holdsSpokenNumber(surface: string): boolean {
    const text = digitsView(surface).toLowerCase();
    let end = -1;
    for (const { 0: word, index } of text.matchAll(/\p{L}+/gu)) {
        if (!isNumberToken(word) && TEENS_AND_TENS[word] === undefined) continue;
        if (end >= 0 && JOIN.test(text.slice(end, index))) return true;
        end = index + word.length;
    }
    return false;
}
/** How far, in UTF-16 units, the spoken number a reading stands in is read on either side of it. */
const RUN_REACH = 256;

/**
 * The shortest phone number, seven digits. A phone the model reads in words alone holds its kind where the spoken number it stands in is as
 * long (spokenRun): a shorter one is a count or a menu's choice, "Dial nine for an outside line"; one the model reads in groups, "one eight
 * hundred, five five five, oh one nine nine", is a phone in each group.
 */
const SHORTEST_PHONE = 7;

/** The spoken number the span [start, end) of the text stands in: the span and the number's tokens on either side of it. */
function spokenRun(text: string, start: number, end: number): string {
    const before = digitsView(text.slice(Math.max(0, start - RUN_REACH), start)).toLowerCase();
    const after = digitsView(text.slice(end, end + RUN_REACH)).toLowerCase();
    let from = before.length;
    for (const t of [...before.matchAll(/\p{L}+|[0-9]+/gu)].reverse()) {
        if (!JOIN.test(before.slice(t.index + t[0].length, from)) || !isNumberToken(t[0])) break;
        from = t.index;
    }
    let to = 0;
    for (const t of after.matchAll(/\p{L}+|[0-9]+/gu)) {
        if (!JOIN.test(after.slice(to, t.index)) || !isNumberToken(t[0])) break;
        to = t.index + t[0].length;
    }
    return `${before.slice(from)} ${text.slice(start, end)} ${after.slice(0, to)}`;
}

/**
 * The readings a rate is mistaken for: a number's that the text names beside it as it does a rate's -- "paid 5%", "VAT 20%", "Age: 38 %". Any
 * other keeps what the model read, a login, a house's number or a passport's among them, whatever a percentage is written with in it.
 */
const A_RATE_READS_AS: SealedSet<Reading> = new SealedSet<Reading>(['amount', 'tax_id', 'age']);

/**
 * Whether a span the model read as a value holds what its reading must: a letter or a digit; an amount, a tax's number or an age, more than a
 * rate (detectors/amount.ts, isARate); a phone, a digit or a spoken number as long as the shortest phone; a card, the four digits its tag
 * keeps. One that does not, "Tel." as a phone, "Visa" as a card, "18%" as an amount, is no value: dropped, it never evicts a span that is one
 * (ner/windows.ts, readingMasks), and a losing piece is kept only where it holds it (pipeline/readings.ts).
 */
export function holdsItsKind(reading: Reading, text: string, span: { readonly start: number; readonly end: number }): boolean {
    const surface = text.slice(span.start, span.end);
    // Its letters and digits as the fold reads its code points (pipeline/fold.ts), its digits as its canonical reads them (digitsOf): a handle
    // in circled letters, a phone or a card in superscript or circled digits hold their kind, as their NFKC spellings do.
    if (!holdsAsFolded(surface, LETTER_OR_DIGIT) || (A_RATE_READS_AS.has(reading) && isARate(text, span.start, span.end))) return false;
    if (reading === 'phone') {
        if (digitsOf(surface).length > 0) return true;
        return spokenDigits(surface) !== undefined && (spokenDigits(spokenRun(text, span.start, span.end))?.length ?? 0) >= SHORTEST_PHONE;
    }
    return reading !== 'card' || digitsOf(surface).length >= 4;
}

/** A card's last four digits, as its tag keeps them, read as the detectors read digits. */
export function lastFourOf(surface: string): string {
    return digitsOf(surface).slice(-4);
}

/** The one span a rule reads over a whole compact value, or undefined. */
function wholeOf(spans: ReadonlyArray<{ readonly start: number; readonly end: number; readonly canonical?: string }>,
    length: number): string | undefined {
    return spans.length === 1 && spans[0]!.start === 0 && spans[0]!.end === length ? spans[0]!.canonical : undefined;
}

/** A number of the floor under its rule's key, where the rule's shape and check hold; else its letters and digits under "id:". */
function numberKey(reading: Reading, read: string): string {
    const compact = read.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
    const digits = /^[0-9]+$/.test(compact) ? compact : undefined;
    const ibanShaped = /^[A-Z]{2}[0-9]{2}/.test(compact) && IBAN_LENGTHS[compact.slice(0, 2)] === compact.length;
    if (ibanShaped && ibanValid(compact)) return `iban:${compact}`;
    if (reading === 'national_id') {
        const nino = wholeOf(detectNinos(compact), compact.length);
        if (nino !== undefined) return nino;
        if (digits?.length === 9) {
            const grouped = `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
            const ssn = wholeOf(detectSsns(grouped), grouped.length);
            if (ssn !== undefined) return ssn;
        }
    }
    if (reading === 'tax_id') {
        const vat = wholeOf(detectUkVat(compact), compact.length);
        if (vat !== undefined) return vat;
    }
    if (reading === 'bank_code' && digits?.length === 6) return `sortcode:${digits}`;
    if (reading === 'bank_code' && digits?.length === 9 && abaRoutingValid(digits)) return `routing:${digits}`;
    if (reading === 'bank_account' && digits !== undefined && digits.length >= 6 && digits.length <= 17) return `account:${digits}`;
    return `id:${compact}`;
}

/** The domain the domain rule reads over a whole host, or undefined. */
const wholeHost = (host: string) => detectDomains(host).find((d) => d.start === 0 && d.end === host.length);

/** An address written with "at" for its "@": its local part, and its host. */
const AT_FORM = /^([\p{L}\p{M}\p{Nd}._%+'-]{1,64})\s+at\s+([^\s@]+)$/iu;
/**
 * An IP address with its port: four dotted octets and a port, or an IPv6 address in brackets, its zone inside them, and its port, its
 * opening bracket read as a mark: "[fe80::1%eth0]:22" is keyed as "fe80::1" is.
 */
const IP_WITH_PORT = /^(?:(\d{1,3}(?:(?:\.|\[\.\])\d{1,3}){3}):\d{1,5}|\[?([0-9A-Fa-f:.]+(?:%[\p{L}\p{N}._-]+)?)\](?::\d{1,5})?)$/u;
/** What an IP address carries after it: its prefix's length, its zone. */
const IP_SUFFIX = /(?:\/\d{1,3}|%[\p{L}\p{N}._-]+)+$/u;

/**
 * A value's text as every detector reads it, its marks left out (detectors/separators.ts, withoutMarks and readDigits), trimmed as the
 * canonical trims a value: a full-width at sign, dot or letter, a superscript digit, is the character the rule reads, so that an address or
 * a host the model reads and the rule reads is one identity.
 */
const detectorsView = (surface: string): string =>
    withoutTrailingMarks(readDigits(withoutMarks(surface)).normalize('NFC').replace(LEADING, ''));

/** The canonical of a value the model read whose type has an identity: EMAIL, PHONE, DOMAIN or IDENTIFIER. */
export function modelValueCanonical(reading: Reading, surface: string): string {
    const type = TAG_TYPE[reading];
    const trimmed = withoutTrailingMarks(surface.normalize('NFC').replace(LEADING, ''));
    switch (type) {
        case 'EMAIL': {
            // Keyed as the rule keys an address (detectors/email.ts), on the detectors' view: its host by domainKey, a defanged dot kept in
            // its place; written with "at" for its "@", the same identity as with its "@", its host a domain the domain rule reads whole.
            const read = detectorsView(surface);
            const at = read.lastIndexOf('@');
            const domain = at > 0 ? domainKey(read.slice(at + 1)) : undefined;
            if (domain !== undefined) return `${read.slice(0, at).toLowerCase()}@${domain.canonical}`;
            const written = AT_FORM.exec(read);
            const host = written === null ? undefined : wholeHost(written[2]!);
            return host?.canonical === undefined ? read.toLowerCase() : `${written![1]!.toLowerCase()}@${host.canonical}`;
        }
        case 'DOMAIN': {
            // Keyed as the rule keys a hostname, written or defanged (detectors/domain.ts, domainKey), on the detectors' view: one value the
            // model reads and the rule reads is one identity, and a defanged one never the plain one's.
            const read = detectorsView(surface);
            return domainKey(read)?.canonical ?? read.toLowerCase();
        }
        case 'PHONE': {
            // Keyed by every token past its label, a digit written or spoken and, in its place, a word, a numeric character, an index or a
            // mark that groups no digit (phoneKey): a token is dropped only where the number is one with and without it, as a merge gives
            // one number back for another where a split costs a tag more. No rule reads a phone: the key is the model's alone, in E.164
            // where its "+" or its national shape says the region (nationalCanonical).
            const key = phoneKey(digitsView(trimmed));
            // Read on the digits' view, then NFKC (digitsView): a number in superscript or circled digits, a vanity number in circled,
            // full-width or mathematical letters, is keyed as its ASCII spelling -- the NFKC step THE KEY'S MAP's item 2 leaves unnamed.
            return key.startsWith('+') ? key : nationalCanonical(key);
        }
        case 'IDENTIFIER': {
            const read = readDigits(trimmed).normalize('NFKC');
            // An IP address the rule reads is keyed as the rule keys it, its octets' or its groups' values, so that one address the model
            // reads in one place and the rule in another is one identity (detectors/ip.ts); any other, as written in lowercase.
            if (reading === 'ip_address') {
                // Its port, its prefix's length and its zone are no part of the address: "10.0.0.1:8080", "2001:db8::1/64" and
                // "fe80::1%eth0" are the addresses the rule keys bare, one identity with them.
                const port = IP_WITH_PORT.exec(read);
                const bare = (port === null ? read : port[1] ?? port[2]!).replace(IP_SUFFIX, '');
                return ipv4Canonical(bare) ?? ipv6Canonical(bare) ?? `ip:${read.toLowerCase()}`;
            }
            if (reading === 'username') return `username:${read.startsWith('@') ? read.slice(1).toLowerCase() : read}`;
            return numberKey(reading, read);
        }
        default:
            throw new RangeError(`a reading of no identity: ${reading}`);
    }
}

/** The readings a rule reads (detectors/types.ts, DETECTOR_CATEGORY): their own reader is the rule. */
const RULED: ReadonlySet<Reading> = new Set(Object.values(DETECTOR_CATEGORY));

/**
 * The key a sign glued before a piece of a value gives it, where the sign opens the value so: the key reads the value otherwise with the sign
 * than without it, and otherwise than with a sign of no value in its place (a sign the key keeps, as written or marked, read folded as the key
 * reads it); else null. A sign NFKC writes with a letter or a digit is a word's.
 */
function gluedKey(reading: Reading, sign: string, piece: string): string | null {
    if (LETTER_OR_DIGIT.test(sign.normalize('NFKC'))) return null;
    const read = modelValueCanonical(reading, sign + piece);
    if (read === '' || read === modelValueCanonical(reading, piece)) return null;
    return read === modelValueCanonical(reading, INERT + piece).replace(INERT, () => sign.normalize('NFKC')) ? null : read;
}

/**
 * The sign each key reads as a value's start, as NFKC writes it: a phone's "+" (phoneKey), a handle's "@". A number's key reads its letters
 * and digits alone, and no sign opens its value.
 */
const KEY_MARK: Readonly<Partial<Record<Reading, string>>> = Object.freeze({ phone: '+', username: '@' });

const BLANK = /^\s$/u;

/**
 * Where a piece of a value read from `start` to `end` begins: at the furthest sign before it, back to `floor` and past no letter or digit,
 * that its own reader reads as the value's start (a phone's "+", a currency's sign), else at `start`. The run is read once, however long:
 * a rule reads it with the piece in one call, a key asks its own mark alone (keyOpening).
 */
export function openingAt(reading: Reading, text: string, floor: number, start: number, end: number): number {
    const ruled = RULED.has(reading);
    const mark = KEY_MARK[reading];
    if (!ruled && mark === undefined) return start;
    // The run, the nearest sign first: back to the floor, past no letter or digit.
    const run: Array<{ readonly at: number; readonly sign: string }> = [];
    for (let at = start; at > floor;) {
        const sign = codePointBefore(text, at);
        if (LETTER_OR_DIGIT.test(asFolded(sign))) break;
        at -= sign.length;
        if (at < floor) break;
        run.push({ at, sign });
    }
    if (!ruled) return keyOpening(reading, mark!, run, text, start, end);
    const isSign = (s: { readonly sign: string }) => !BLANK.test(s.sign);
    if (!run.some(isSign)) return start;
    // The rule reads the run and the piece in one call: the furthest sign it reads the value from, a span of its own to the piece's end.
    const from = run[run.length - 1]!.at;
    const value = text.slice(from, end);
    const signs = new Set(run.filter(isSign).map((s) => s.at - from));
    let opening = start - from;
    for (const s of detectAll(value)) {
        if (s.end === value.length && s.start < opening && signs.has(s.start) && (s.category ?? DETECTOR_CATEGORY[s.detector]) === reading) opening = s.start;
    }
    return from + opening;
}

/**
 * A key's opening: the furthest sign NFKC writes as its mark that opens the piece glued to it (gluedKey) and from which the key reads the
 * whole value as glued, short of a sign NFKC writes with a letter or a digit, a word no sign is read across. Any other sign the key keeps,
 * as written or marked, opens nothing. Each kind of mark is asked once, the value read from its furthest place, else from the nearest out.
 */
function keyOpening(reading: Reading, mark: string, run: ReadonlyArray<{ readonly at: number; readonly sign: string }>, text: string, start: number, end: number): number {
    const places = new Map<string, number[]>();
    for (const { at, sign } of run) {
        const written = sign.normalize('NFKC');
        if (LETTER_OR_DIGIT.test(written)) break;
        if (written !== mark) continue;
        const list = places.get(sign);
        if (list === undefined) places.set(sign, [at]);
        else list.push(at);
    }
    const piece = text.slice(start, end);
    let opening = start;
    for (const [sign, at] of places) {
        const glued = gluedKey(reading, sign, piece);
        if (glued === null) continue;
        // The places read as glued are the nearest up to the furthest that is: asked by doubling out from the nearest, then by halves.
        const reads = (k: number) => modelValueCanonical(reading, text.slice(at[k]!, end)) === glued;
        let found = at.length - 1;
        if (!reads(found)) {
            let lo = -1;
            let hi = found;
            for (let step = 1; lo + step < hi; step *= 2) {
                if (!reads(lo + step)) {
                    hi = lo + step;
                    break;
                }
                lo += step;
            }
            while (hi - lo > 1) {
                const mid = (lo + hi) >> 1;
                if (reads(mid)) lo = mid;
                else hi = mid;
            }
            if (lo < 0) continue;
            found = lo;
        }
        opening = Math.min(opening, at[found]!);
    }
    return opening;
}
