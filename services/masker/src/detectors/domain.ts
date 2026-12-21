// A hostname written in the text: www.example.co.uk whole, subdomains and www kept, never as example.co, another domain with .uk in clear.
// It is a domain when the Public Suffix List (publicSuffix.ts) has a rule for its suffix and a label of its own stands before it; its labels
// are letters, digits and hyphens of any script, at most 63 each and 253 in all (RFC 1035), an IDN label read in its ACE form. After an '@'
// it is still a domain: inside an address, a span the address contains, which loses to it at the precedence (pipeline/readings.ts) and
// decides with it when e-mails are switched off; after a run that is no address, a local part past RFC 5321's bound, the run's one part
// masked. A '/' or '\' right before it, but a URL's '//', makes it a path's step ("src/main.rs"), a top-level label in mixed case ("it.It",
// "now.Gov") a sentence that lost its space, and a final full stop is the sentence's. A URL's hostname is the span: a name the write masks
// or the registry knows, in its path and query or in a host's own labels where the domains are switched off, is the pipeline's
// (pipeline/urls.ts). A file name whose extension is a top-level domain ("notes.md") is still taken: a declared limit, the price of reading
// a bare name. The canonical is the hostname in lowercase ASCII, whole, keeping every distinction that can separate two entities.

import type { DetectorSpan } from './types.ts';
import { asciiLabels, isRegistrableHost } from './publicSuffix.ts';

export const HOSTNAME_MAX_LENGTH = 253;

/** A label's dot, written or defanged in brackets ("evil-example[.]com"), as a threat report writes a host it does not mean to be followed. */
const DOT = String.raw`(?:\.|\[\.\])`;
const LABEL = String.raw`[\p{L}\p{M}\p{Nd}](?:[\p{L}\p{M}\p{Nd}-]{0,61}[\p{L}\p{M}\p{Nd}])?`;
const HOSTNAME = new RegExp(String.raw`(?<![\p{L}\p{M}\p{Nd}_.-])(?<!\[\.\])(?:${LABEL}${DOT})+${LABEL}(?![\p{L}\p{M}\p{Nd}_@-]|${DOT}[\p{L}\p{M}\p{Nd}])`, 'gu');

/**
 * A hostname's labels in lowercase ASCII, and its canonical: the labels joined by its dots as written, a defanged one, "[.]", kept in its
 * place -- "evil-example[.]com" is an identity apart from "evil-example.com", given back defanged, never live. The model's reading of a
 * domain is keyed so too (pipeline/modelValues.ts). Undefined where a label is none.
 */
export function domainKey(hostname: string): { readonly labels: string[]; readonly canonical: string } | undefined {
    const dots = hostname.match(/\.|\[\.\]/g) ?? [];
    const labels = asciiLabels(hostname.replaceAll('[.]', '.'));
    if (labels === undefined || labels.length !== dots.length + 1) return undefined;
    return { labels, canonical: labels.map((label, i) => `${i === 0 ? '' : dots[i - 1]}${label}`).join('') };
}

export function detectDomains(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    for (const match of text.matchAll(HOSTNAME)) {
        const start = match.index;
        const hostname = match[0];
        const end = start + hostname.length;
        if (hostname.length > HOSTNAME_MAX_LENGTH) continue;
        const before = text.slice(Math.max(0, start - 2), start);
        if (/[/\\]$/.test(before) && before !== '//') continue;
        const key = domainKey(hostname);
        if (!key || !isRegistrableHost(key.labels)) continue;
        const written = hostname.split(/\.|\[\.\]/);
        const top = written[written.length - 1]!;
        if (top !== top.toLowerCase() && top !== top.toUpperCase()) continue;
        spans.push({ start, end, type: 'DOMAIN', detector: 'domain', canonical: key.canonical });
    }
    return spans;
}
