// The check digits the identifiers carry, each the standard's own: what lets a detector tell a number of the right
// shape from one that only looks like it. Pure; digits in, a verdict out.

/** ISO/IEC 7812's Luhn check, the card's (and only the card's here). */
export function luhnValid(digits: string): boolean {
    if (!/^\d+$/.test(digits)) return false;
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
        let d = digits.charCodeAt(digits.length - 1 - i) - 48;
        if (i % 2 === 1) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
    }
    return sum % 10 === 0;
}

/** ISO 13616's check of an IBAN, compact and in upper case: the first four characters moved to the end, mod 97 is 1. */
export function ibanValid(compact: string): boolean {
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(compact)) return false;
    const rearranged = compact.slice(4) + compact.slice(0, 4);
    let remainder = 0;
    for (const ch of rearranged) {
        const value = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
        for (const digit of value) remainder = (remainder * 10 + (digit.charCodeAt(0) - 48)) % 97;
    }
    return remainder === 1;
}

/** The ABA routing number's check: 3, 7 and 1 as weights, the sum a multiple of 10. */
export function abaRoutingValid(digits: string): boolean {
    if (!/^\d{9}$/.test(digits)) return false;
    const d = [...digits].map(Number);
    return (3 * (d[0]! + d[3]! + d[6]!) + 7 * (d[1]! + d[4]! + d[7]!) + (d[2]! + d[5]! + d[8]!)) % 10 === 0;
}

/**
 * HMRC's check of a nine-digit UK VAT number: weights 8 to 2 on the first seven digits, the last two added; valid when
 * the sum is a multiple of 97, or, for the numbers issued since 2010, when the sum and 55 are.
 */
export function ukVatValid(digits: string): boolean {
    if (!/^\d{9}$/.test(digits)) return false;
    const d = [...digits].map(Number);
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += d[i]! * (8 - i);
    sum += 10 * d[7]! + d[8]!;
    return sum % 97 === 0 || (sum + 55) % 97 === 0;
}
