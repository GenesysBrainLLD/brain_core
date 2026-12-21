// The values the corpus writes, each in the shapes a detector meets in English text, and none of them anyone's.
//
// Phones are drawn from the ranges reserved for fiction: NANP's 555-0100 to 555-0199, and Ofcom's drama numbers (020
// 7946 0xxx, 0113 496 0xxx and the other area codes' 496 0xxx, mobile 07700 900xxx). Cards are the published test
// numbers of the card networks, Luhn-valid, checked at load. Identifiers carry their real check digits (the IBAN's mod
// 97, the UK VAT number's weighted mod 97, the US routing number's ABA checksum) on random bases, so a detector that
// validates them meets valid ones; their shapes are the US and UK ones the masker takes, and the IBAN.

import type { Prng } from './prng.ts';
import { POSTCODE_INWARD_LETTERS, STREET_NAMES, UK_STREET_TYPES, UK_TOWNS, US_STREET_TYPES, US_TOWNS } from './places.ts';

export const POUND = String.fromCodePoint(0xa3);
export const EURO = String.fromCodePoint(0x20ac);
export const YEN = String.fromCodePoint(0xa5);
export const RUPEE = String.fromCodePoint(0x20b9);

/** Letters NFD does not take apart, and what an address writes for them. */
const FOLDS: readonly (readonly [string, string])[] = [[0xf8, 'o'], [0xd8, 'o'], [0x131, 'i'], [0xdf, 'ss'], [0xe6, 'ae'], [0x142, 'l']]
    .map(([cp, ascii]) => [String.fromCodePoint(cp as number), ascii as string] as const);

/** A name's letters as an e-mail or a domain writes them: no diacritic, no apostrophe, lowercase ASCII. */
export function asciiFold(s: string): string {
    let out = s.normalize('NFD').replace(/\p{M}/gu, '');
    for (const [letter, ascii] of FOLDS) out = out.split(letter).join(ascii);
    return out.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// ---------------------------------------------------------------- phones

const US_AREA_CODES = ['212', '312', '415', '617', '206', '303', '512', '404', '305', '713', '214', '602', '503', '702', '801',
    '919', '615', '612', '216', '412', '646', '718', '510', '408', '202'];

export function usPhone(r: Prng): string {
    const area = r.pick(US_AREA_CODES);
    const line = `01${r.digits(2)}`;
    return r.weighted<string>([
        [`(${area}) 555-${line}`, 6], [`${area}-555-${line}`, 5], [`${area}.555.${line}`, 2], [`+1 ${area} 555 ${line}`, 5],
        [`+1 (${area}) 555-${line}`, 3], [`1-${area}-555-${line}`, 2], [`+1-${area}-555-${line}`, 2], [`${area} 555 ${line}`, 2],
    ]);
}

const UK_GEOGRAPHIC: readonly (readonly [string, string])[] = [['20', '7946 0'], ['113', '496 0'], ['161', '496 0'], ['121', '496 0'],
    ['141', '496 0'], ['117', '496 0'], ['131', '496 0'], ['114', '496 0'], ['115', '496 0'], ['118', '496 0']];

export function ukPhone(r: Prng): string {
    if (r.chance(0.35)) {
        const rest = `900${r.digits(3)}`;
        return r.weighted<string>([[`07700 ${rest}`, 5], [`+44 7700 ${rest}`, 4], [`+44 (0)7700 ${rest}`, 1], [`07700${rest}`, 1]]);
    }
    const [code, prefix] = r.pick(UK_GEOGRAPHIC);
    const local = `${prefix}${r.digits(3)}`;
    return r.weighted<string>([[`0${code} ${local}`, 6], [`+44 ${code} ${local}`, 4], [`+44 (0)${code} ${local}`, 2],
        [`(0${code}) ${local}`, 1]]);
}

export function phone(r: Prng): string {
    return r.chance(0.5) ? usPhone(r) : ukPhone(r);
}

// ---------------------------------------------------------------- e-mails and domains

export const MAIL_DOMAINS = ['example.com', 'example.org', 'example.net', 'mail.example.com', 'example.co.uk'];
const TLDS: readonly (readonly [string, number])[] = [['com', 8], ['co.uk', 6], ['io', 3], ['org', 2], ['net', 2], ['uk', 1],
    ['ai', 1], ['dev', 1], ['eu', 1], ['us', 1]];

/** A company's own domain, from the words of its name. */
export function companyDomain(r: Prng, nameWords: readonly string[]): string {
    const words = nameWords.map(asciiFold).filter((w) => w !== '');
    const stem = r.chance(0.5) || words.length === 1 ? words[0] : words.slice(0, 2).join(r.chance(0.5) ? '-' : '');
    return `${stem}.${r.weighted(TLDS)}`;
}

/** A domain as a text writes it standing alone. */
export function domainMention(r: Prng, domain: string): string {
    return r.weighted<string>([[`www.${domain}`, 5], [domain, 4], [`portal.${domain}`, 1], [`support.${domain}`, 1]]);
}

/** An e-mail of a person at a domain. `accept` may refuse a form, and another is drawn. */
export function email(r: Prng, first: string, last: string, domain: string, accept: (address: string) => boolean): string {
    const f = asciiFold(first);
    const l = asciiFold(last);
    for (let attempt = 0; attempt < 20; attempt++) {
        const local = r.weighted<string>([[`${f}.${l}`, 8], [`${f[0]}.${l}`, 3], [`${f}${l[0]}`, 2], [`${f}_${l}`, 2], [`${f[0]}${l}`, 3],
            [f, 2], [`${f}.${l}${r.between(1, 99)}`, 1], [`${l}.${f}`, 1]]);
        const address = `${local}@${domain}`;
        if (accept(address)) return address;
    }
    throw new Error(`values: no e-mail for ${first} ${last} that is accepted`);
}

/** A mailbox that is no person's: a role at a domain. */
export function roleEmail(r: Prng, domain: string): string {
    return `${r.pick(['info', 'accounts', 'support', 'billing', 'hr', 'sales', 'hello', 'payroll', 'office', 'admin'])}@${domain}`;
}

// ---------------------------------------------------------------- identifiers

function letters(r: Prng, n: number): string {
    let out = '';
    for (let i = 0; i < n; i++) out += String.fromCharCode(65 + r.int(26));
    return out;
}

function mod97(numeric: string): number {
    let rest = 0;
    for (const ch of numeric) rest = (rest * 10 + Number(ch)) % 97;
    return rest;
}

/** The IBAN's check digits for a country and its BBAN (ISO 13616: rearranged, letters as 10 to 35, 98 minus mod 97). */
export function ibanCheck(country: string, bban: string): string {
    const rearranged = `${bban}${country}00`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    return String(98 - mod97(rearranged)).padStart(2, '0');
}

export function ibanValid(compact: string): boolean {
    const rearranged = `${compact.slice(4)}${compact.slice(0, 4)}`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    return /^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(compact) && mod97(rearranged) === 1;
}

const IBAN_BBAN: readonly (readonly [string, (r: Prng) => string, number])[] = [
    ['GB', (r) => `${letters(r, 4)}${r.digits(14)}`, 8], ['IE', (r) => `${letters(r, 4)}${r.digits(14)}`, 2],
    ['DE', (r) => r.digits(18), 3], ['FR', (r) => r.digits(23), 2], ['ES', (r) => r.digits(20), 2],
    ['NL', (r) => `${letters(r, 4)}${r.digits(10)}`, 2], ['BE', (r) => r.digits(12), 1],
];

/** An IBAN that checks: of `country`, nine times in ten, when one is given (a UK document's is mostly GB); in groups of four or compact. */
export function iban(r: Prng, country?: string): string {
    const pool = country !== undefined && r.chance(0.9) ? IBAN_BBAN.filter(([c]) => c === country) : IBAN_BBAN;
    if (pool.length === 0) throw new Error(`values: no IBAN of ${String(country)}`);
    const [code, bban] = r.weighted(pool.map(([c, f, w]) => [[c, f] as const, w] as const));
    const b = bban(r);
    const compact = `${code}${ibanCheck(code, b)}${b}`;
    if (!ibanValid(compact)) throw new Error(`values: an IBAN that does not check, ${compact}`);
    return r.chance(0.7) ? compact.replace(/(.{4})/g, '$1 ').trim() : compact;
}

export function ssn(r: Prng): string {
    let area = r.between(1, 899);
    if (area === 666) area = 667;
    const a = String(area).padStart(3, '0');
    const g = String(r.between(1, 99)).padStart(2, '0');
    const s = String(r.between(1, 9999)).padStart(4, '0');
    return r.weighted<string>([[`${a}-${g}-${s}`, 8], [`${a} ${g} ${s}`, 2], [`${a}${g}${s}`, 1]]);
}

const NINO_FIRST = 'ABCEGHJKLMNOPRSTWXYZ';
const NINO_SECOND = 'ABCEGHJKLMNPRSTWXYZ';
const NINO_REFUSED = new Set(['BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ']);

export function nino(r: Prng): string {
    let prefix: string;
    do prefix = r.pick([...NINO_FIRST]) + r.pick([...NINO_SECOND]); while (NINO_REFUSED.has(prefix));
    const d = r.digits(6);
    const suffix = r.pick(['A', 'B', 'C', 'D']);
    return r.weighted<string>([[`${prefix} ${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4)} ${suffix}`, 5], [`${prefix}${d}${suffix}`, 4],
        [`${prefix} ${d} ${suffix}`, 1]]);
}

/** The UK VAT number's nine digits: seven, then the two that make the weighted sum (8 to 2) a multiple of 97. */
export function ukVatDigits(r: Prng): string {
    const head = r.digits(7);
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += Number(head[i]) * (8 - i);
    return head + String((97 - (sum % 97)) % 97).padStart(2, '0');
}

export function ukVat(r: Prng): string {
    const d = ukVatDigits(r);
    return r.weighted<string>([[`GB ${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}`, 5], [`GB${d}`, 4], [`${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}`, 2]]);
}

/** A US routing number: two digits of a Federal Reserve district, six, and the ABA check digit. */
export function routing(r: Prng): string {
    const district = r.chance(0.5) ? r.between(1, 12) : r.between(21, 32);
    const head = String(district).padStart(2, '0') + r.digits(6);
    const w = [3, 7, 1, 3, 7, 1, 3, 7];
    let sum = 0;
    for (let i = 0; i < 8; i++) sum += Number(head[i]) * w[i];
    return head + String((10 - (sum % 10)) % 10);
}

export function routingValid(n: string): boolean {
    if (!/^[0-9]{9}$/.test(n)) return false;
    const d = [...n].map(Number);
    return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8])) % 10 === 0;
}

export function sortCode(r: Prng): string {
    const d = r.digits(6);
    return r.chance(0.85) ? `${d.slice(0, 2)}-${d.slice(2, 4)}-${d.slice(4)}` : `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4)}`;
}

export function ukAccount(r: Prng): string {
    return r.digits(8);
}

export function usAccount(r: Prng): string {
    return r.digits(r.between(9, 12));
}

// ---------------------------------------------------------------- cards

/** The networks' published test numbers: Visa, Mastercard, American Express, Discover, JCB, Diners. */
export const TEST_CARDS: readonly string[] = ['4111111111111111', '4242424242424242', '4012888888881881', '4000056655665556',
    '5555555555554444', '5105105105105100', '5200828282828210', '2223003122003222', '378282246310005', '371449635398431',
    '378734493671000', '6011111111111117', '6011000990139424', '3530111333300000', '3566002020360505', '30569309025904',
    '38520000023237'];

export function luhnValid(digits: string): boolean {
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
        let d = Number(digits[digits.length - 1 - i]);
        if (i % 2 === 1) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
    }
    return /^[0-9]{12,19}$/.test(digits) && sum % 10 === 0;
}

for (const c of TEST_CARDS) if (!luhnValid(c)) throw new Error(`values: a test card that fails Luhn, ${c}`);

export function card(r: Prng): string {
    const n = r.pick(TEST_CARDS);
    const style = r.weighted<'space' | 'dash' | 'compact'>([['space', 6], ['dash', 2], ['compact', 3]]);
    if (style === 'compact') return n;
    const sep = style === 'space' ? ' ' : '-';
    if (n.length === 15) return [n.slice(0, 4), n.slice(4, 10), n.slice(10)].join(sep);
    if (n.length === 14) return [n.slice(0, 4), n.slice(4, 10), n.slice(10)].join(sep);
    return n.replace(/(.{4})/g, `$1${sep}`).slice(0, -1);
}

// ---------------------------------------------------------------- amounts

function grouped(n: number): string {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export type Scale = 'small' | 'medium' | 'large';

/** A sum as written: grouped, with cents or not. */
export function sum(r: Prng, scale: Scale = r.weighted<Scale>([['small', 3], ['medium', 6], ['large', 1]]), cents = r.chance(0.6)): string {
    const whole = scale === 'small' ? r.between(2, 99) : scale === 'medium' ? r.between(100, 9_999) : r.between(10_000, 950_000);
    return cents ? `${grouped(whole)}.${r.digits(2)}` : grouped(whole);
}

export type Currency = 'USD' | 'GBP' | 'EUR';

/**
 * An amount with its currency. `prose` writes it in any of the ways English text does (a symbol, a code before or
 * after, a word, slang); `ledger` as a statement's or an invoice's column does, a symbol and cents, a code after now and
 * then.
 */
export function amount(r: Prng, currency?: Currency, scale?: Scale, style: 'prose' | 'ledger' = 'prose'): string {
    const c = currency ?? r.weighted<Currency | 'other'>([['USD', 5], ['GBP', 5], ['EUR', 2], ['other', style === 'prose' ? 1 : 0]]);
    if (c === 'other') {
        const s = sum(r, scale);
        return r.weighted<string>([[`${YEN}${grouped(r.between(500, 900_000))}`, 2], [`JPY ${grouped(r.between(500, 900_000))}`, 1],
            [`CHF ${s}`, 2], [`AUD ${s}`, 1], [`CAD ${s}`, 1], [`${RUPEE}${grouped(r.between(100, 900_000))}`, 1], [`INR ${grouped(r.between(100, 900_000))}`, 1]]);
    }
    const symbol = c === 'USD' ? '$' : c === 'GBP' ? POUND : EURO;
    if (style === 'ledger') {
        const s = sum(r, scale ?? r.weighted<Scale>([['small', 5], ['medium', 5]]), true);
        return r.chance(0.9) ? `${symbol}${s}` : `${s} ${c}`;
    }
    const s = sum(r, scale);
    const word = c === 'USD' ? 'dollars' : c === 'GBP' ? 'pounds' : 'euros';
    return r.weighted<string>([[`${symbol}${s}`, 12], [`${c} ${s}`, 4], [`${s} ${c}`, 2], [`${s} ${word}`, 2],
        [c === 'USD' ? `${r.between(5, 900)} bucks` : c === 'GBP' ? `${r.between(5, 900)} quid` : `${symbol}${s}`, 1]]);
}

/** A sum of money as a ledger writes it: the symbol, the thousands grouped, the cents. */
export function ledger(value: number, currency: Currency): string {
    const cents = Math.round(value * 100);
    const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? POUND : EURO;
    return `${symbol}${grouped(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- dates

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export type DateValue = { readonly y: number; readonly m: number; readonly d: number };

export function dateBetween(r: Prng, fromYear: number, toYear: number): DateValue {
    const y = r.between(fromYear, toYear);
    const m = r.between(1, 12);
    const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    return { y, m, d: r.between(1, days) };
}

const two = (n: number): string => String(n).padStart(2, '0');

/** A date as English text writes it: named (the month in words, the year possibly left out), named with its year, or numeric. */
export function dateText(r: Prng, v: DateValue, style?: 'named' | 'named-year' | 'numeric'): string {
    const mon = MONTHS[v.m - 1];
    const withYear: readonly (readonly [string, number])[] = [[`${v.d} ${mon} ${v.y}`, 5], [`${mon} ${v.d}, ${v.y}`, 5],
        [`${v.d}-${mon.slice(0, 3)}-${v.y}`, 1]];
    const numeric: readonly (readonly [string, number])[] = [[`${two(v.d)}/${two(v.m)}/${v.y}`, 4], [`${two(v.m)}/${two(v.d)}/${v.y}`, 4],
        [`${v.y}-${two(v.m)}-${two(v.d)}`, 3], [`${two(v.d)}.${two(v.m)}.${v.y}`, 1], [`${two(v.m)}-${two(v.d)}-${v.y}`, 1]];
    const s = style ?? (r.chance(0.5) ? 'named' : 'numeric');
    if (s === 'numeric') return r.weighted(numeric);
    if (s === 'named' && r.chance(0.15)) return r.pick([`${mon} ${v.d}`, `${v.d} ${mon}`]);
    return r.weighted(withYear);
}

/** A date of birth: an adult's, as a form or a text writes it, always with its year. */
export function dob(r: Prng): string {
    return dateText(r, dateBetween(r, 1945, 2004), r.chance(0.5) ? 'numeric' : 'named-year');
}

// ---------------------------------------------------------------- addresses

export function postcode(r: Prng, area?: string, district?: string): string {
    const [, a, ds] = area === undefined ? r.pick(UK_TOWNS) : ['', area, [district ?? '1']];
    const d = district ?? r.pick(ds);
    return `${a}${d} ${r.between(1, 9)}${r.pick([...POSTCODE_INWARD_LETTERS])}${r.pick([...POSTCODE_INWARD_LETTERS])}`;
}

/** A UK address: one line, or one line a part (multi-line); with a flat or not. */
export function ukAddress(r: Prng, multiLine = false): string {
    const [town, area, districts] = r.pick(UK_TOWNS);
    const street = `${r.between(1, 240)} ${r.pick(STREET_NAMES)} ${r.pick(UK_STREET_TYPES)}`;
    const flat = r.chance(0.2) ? r.pick([`Flat ${r.between(1, 40)}`, `Flat ${r.between(1, 9)}${r.pick(['A', 'B', 'C'])}`, `Unit ${r.between(1, 30)}`]) : null;
    const pc = postcode(r, area, r.pick(districts));
    if (multiLine) return [...(flat === null ? [] : [flat]), street, town, pc].join('\n');
    return `${flat === null ? '' : `${flat}, `}${street}, ${town} ${pc}`;
}

/** A US address: one line, or the lines of an envelope; with a unit or not; ZIP or ZIP+4. */
export function usAddress(r: Prng, multiLine = false): string {
    const [town, state, zip3] = r.pick(US_TOWNS);
    const street = `${r.between(10, 9800)} ${r.pick(STREET_NAMES)} ${r.pick(US_STREET_TYPES)}`;
    const unit = r.chance(0.25) ? r.pick([`Apt ${r.between(1, 40)}${r.pick(['', 'A', 'B'])}`, `Suite ${r.between(100, 900)}`, `Unit ${r.between(1, 60)}`, `#${r.between(2, 30)}`]) : null;
    const zip = `${zip3}${r.digits(2)}${r.chance(0.15) ? `-${r.digits(4)}` : ''}`;
    if (multiLine) return [street, ...(unit === null ? [] : [unit]), `${town}, ${state} ${zip}`].join('\n');
    return `${street}${unit === null ? '' : `, ${unit}`}, ${town}, ${state} ${zip}`;
}

export function address(r: Prng, multiLine = false): string {
    return r.chance(0.5) ? ukAddress(r, multiLine) : usAddress(r, multiLine);
}
