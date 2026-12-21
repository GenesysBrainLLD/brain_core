// The e-mail address: what RFC 5321 lets one be -- a local part of at most 64 characters, a domain of at most 253, the whole at most 254 --,
// and a longer run is no address at all: its domain is still the domain detector's (domain.ts), never a tail of the run taken as an address.
// The scan starts at each '@' and reads outwards, so its cost is linear in the text and no pattern can backtrack over a long local part.
// The local part takes the characters addresses are written with in prose: letters and digits of any script, . _ % + - and an inner
// apostrophe (o'neil@...); the rarer ones RFC 5322 allows (! # $ & * / = ? ^ ` { | } ~) end it, "a/b@example.com" read as b@example.com,
// and neither a quoted local part nor a domain literal ([192.0.2.1]) is read (declared limits). The domain needs two labels and a top-level
// label of letters or an ACE label: the '@' is evidence enough, so it is not held to the Public Suffix List as a bare domain is, and an
// address at a reserved name (example.test) is still one. An address whose dot is written defanged, "[.]", as a threat report writes a
// sender it does not mean to be mailed, is read whole, its defanged dots kept in its key (domainKey), an identity apart from the live one:
// read by no rule, the domain rule's span over its host would leave the local part in clear where the model reads the address.

import type { DetectorSpan } from './types.ts';
import { domainKey } from './domain.ts';

/**
 * An address an archive writes with the `@` as a word to keep it from harvesters, `orlenaq at example.org`: the same identity as
 * `orlenaq@example.org`. Read only where such archives put it, inside angle brackets and first on a header's line (AT_HEADER), so that prose
 * ("look at example.org", "meet Anna at Station Road") is never one; its host a domain the domain rule read, its local part an address's.
 */
const AT_LOCAL = /(?:^|[\s<(:])([\p{L}\p{M}\p{Nd}._%+'-]{1,64}) at $/iu;
const AT_HEADER = /(?:^|[\n\r\u000b\u000c\u0085\u2028\u2029])[ \t]*(?:>[ \t]*)*(?:From|To|Cc|Bcc|Reply-To|Sender|Return-Path|Delivered-To):[ \t]*$/iu;

export function detectEmailsWrittenAt(text: string, domains: readonly DetectorSpan[]): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    for (const d of domains) {
        const m = AT_LOCAL.exec(text.slice(Math.max(0, d.start - 80), d.start));
        if (m === null) continue;
        const local = m[1]!.replace(/^['.-]+/u, '');
        if (local === '' || local.endsWith('.') || local.includes('..')) continue;
        const start = d.start - ' at '.length - local.length;
        const bracketed = text[start - 1] === '<' && text[d.end] === '>';
        const headed = AT_HEADER.test(text.slice(Math.max(0, start - 40), start));
        if (!bracketed && !headed) continue;
        spans.push({ start, end: d.end, type: 'EMAIL', detector: 'email', canonical: `${local.normalize('NFC').toLowerCase()}@${d.canonical}` });
    }
    return spans;
}

export const EMAIL_MAX_LENGTH = 254;
export const EMAIL_LOCAL_MAX_LENGTH = 64;
export const EMAIL_DOMAIN_MAX_LENGTH = 253;

const LOCAL_CHAR = /[\p{L}\p{M}\p{Nd}._%+'-]/u;
const DOMAIN_CHAR = /[\p{L}\p{M}\p{Nd}.-]/u;

export function detectEmails(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    let at = text.indexOf('@');
    while (at !== -1) {
        const span = emailAt(text, at);
        if (span) spans.push(span);
        at = text.indexOf('@', span ? span.end : at + 1);
    }
    return spans;
}

function emailAt(text: string, at: number): DetectorSpan | undefined {
    let start = at;
    // A local part longer than RFC 5321 allows is no local part, and a shorter tail of it is not one either: the scan
    // stops one character past the bound, so a long run costs no more than a short one. A defanged dot, "[.]", is one of
    // its dots, read back over as the domain's is: read from its last segment alone, "anna[.]kowalczyk@..." would leave
    // "anna" in clear, its span evicting the model's reading of the name.
    let liveLocal = 0;
    while (start > 0 && liveLocal <= EMAIL_LOCAL_MAX_LENGTH) {
        if (LOCAL_CHAR.test(text[start - 1]!)) start--;
        else if (start >= 3 && text.startsWith('[.]', start - 3)) start -= 3;
        else break;
        liveLocal++;
    }
    if (liveLocal > EMAIL_LOCAL_MAX_LENGTH) return undefined;
    // Leading dots, apostrophes and hyphens are prose around the address, not its first character.
    for (;;) {
        if (start < at && /['.-]/.test(text[start]!)) start++;
        else if (start + 3 <= at && text.startsWith('[.]', start)) start += 3;
        else break;
    }
    let local = text.slice(start, at);
    const liveLocalPart = local.replaceAll('[.]', '.');
    if (liveLocalPart === '' || liveLocalPart.endsWith('.') || liveLocalPart.endsWith("'") || liveLocalPart.includes('..')) return undefined;
    // The domain's characters, a defanged dot among them, its length the live domain's.
    let scanned = at + 1;
    let live = 0;
    while (scanned < text.length && live <= EMAIL_DOMAIN_MAX_LENGTH + 1) {
        if (DOMAIN_CHAR.test(text[scanned]!)) scanned++;
        else if (text.startsWith('[.]', scanned)) scanned += 3;
        else break;
        live++;
    }
    if (live > EMAIL_DOMAIN_MAX_LENGTH + 1) return undefined;
    // The domain read to its end, and where that is no address's, back to the defanged dot before it: "x@host.tld[.]", a defanged full
    // stop after a live address, and "x@host.tld[.]x" are the address "x@host.tld": read whole to the bracket, they would be no address,
    // and the domain rule's span over the host would leave the local part in clear.
    for (let end = scanned; end > at + 1;) {
        // A sentence's full stop, defanged or not, or hyphens, after the domain are not part of it.
        for (;;) {
            if (end > at + 1 && /[.-]/.test(text[end - 1]!)) end--;
            else if (end - 3 > at + 1 && text.startsWith('[.]', end - 3)) end -= 3;
            else break;
        }
        const span = addressAt(text, start, at, end, local);
        if (span !== undefined) return span;
        const defanged = text.lastIndexOf('[.]', end - 1);
        if (defanged <= at) return undefined;
        end = defanged;
    }
    return undefined;
}

/** The address from `start` to `end`, its '@' at `at`, where it is one: its lengths, no word running on, its domain's labels and top. */
function addressAt(text: string, start: number, at: number, end: number, written: string): DetectorSpan | undefined {
    const domain = text.slice(at + 1, end);
    const liveDomain = domain.replaceAll('[.]', '.');
    const liveLocal = written.replaceAll('[.]', '.');
    if (liveDomain.length > EMAIL_DOMAIN_MAX_LENGTH || liveLocal.length + 1 + liveDomain.length > EMAIL_MAX_LENGTH) return undefined;
    // The address must not run on into a word: "a@b.com_x" or "a@b.comx@" is not this address.
    if (end < text.length && /[\p{L}\p{M}\p{Nd}_@]/u.test(text[end]!)) return undefined;
    const key = domainKey(domain);
    if (key === undefined || key.labels.length < 2) return undefined;
    const top = key.labels[key.labels.length - 1]!;
    if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(top)) return undefined;
    const local = written.normalize('NFC').toLowerCase();
    return { start, end, type: 'EMAIL', detector: 'email', canonical: `${local}@${key.canonical}` };
}
