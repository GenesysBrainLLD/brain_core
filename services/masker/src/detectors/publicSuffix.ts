// The Public Suffix List, read once, and the one question the masker asks of it: under which public suffix a hostname sits, and whether
// a label of the hostname's own stands before it. With the list the detector takes a hostname whole, its subdomains and www with it, where
// one label and a top-level domain would read www.example.co.uk as example.co -- another domain, with .uk in clear.
// The list is data, versioned with the pipeline: services/masker/src/detectors/publicSuffixList.txt, a modified form under its own
// licence (its header says how: every rule in ASCII, the comments dropped), whole at its revision. Its revision and the sha256 of the file
// go into masked_by (services/masker/src/maskedBy.ts): a list updated is another masker. The algorithm is the list's own (publicsuffix.org,
// "Algorithm"): the longest matching rule wins, a wildcard rule matches any one label, an exception rule wins over the wildcard it excepts
// and makes the suffix one label shorter. Where no rule matches, the list's default is the top-level label alone; the masker does not take
// that default as a suffix (explicit: false), so a name such as "file.txt" is no domain.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { domainToASCII } from 'node:url';

const LIST_FILE = new URL('./publicSuffixList.txt', import.meta.url);
const LIST_TEXT = readFileSync(LIST_FILE, 'utf8');

/** The list's revision as its header names it, and the sha256 of the file as the masker reads it. */
export const PUBLIC_SUFFIX_LIST = Object.freeze({
    version: (LIST_TEXT.match(/^\/\/ The Public Suffix List, VERSION (\S+), COMMIT ([0-9a-f]{40}),/m) ?? [])[1] ?? '',
    commit: (LIST_TEXT.match(/^\/\/ The Public Suffix List, VERSION (\S+), COMMIT ([0-9a-f]{40}),/m) ?? [])[2] ?? '',
    sha256: createHash('sha256').update(LIST_TEXT, 'utf8').digest('hex'),
} as const);

const RULES = new Set<string>();
const WILDCARDS = new Set<string>();
const EXCEPTIONS = new Set<string>();
for (const raw of LIST_TEXT.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('//')) continue;
    if (line.startsWith('!')) EXCEPTIONS.add(line.slice(1));
    else if (line.startsWith('*.')) WILDCARDS.add(line.slice(2));
    else RULES.add(line);
}

/**
 * The most labels a candidate suffix the list matches holds: a rule's, an exception's, or a wildcard's with the label it stands for. No
 * longer candidate is a rule's, so a hostname's public suffix is that of its last so many labels (registrableSuffix).
 */
export const MOST_LABELS_MATCHED = (() => {
    const labels = (rule: string) => rule.split('.').length;
    let most = 0;
    for (const rule of RULES) most = Math.max(most, labels(rule));
    for (const rule of EXCEPTIONS) most = Math.max(most, labels(rule));
    for (const rule of WILDCARDS) most = Math.max(most, labels(rule) + 1);
    return most;
})();

/**
 * The labels of a hostname in the form the list is written in: lowercase ASCII, a non-ASCII label in its ACE form.
 * Undefined when a label is empty or will not convert. Label by label, because a numeric hostname given whole to
 * domainToASCII reads as an IPv4 address.
 */
export function asciiLabels(hostname: string): string[] | undefined {
    const labels = hostname.split('.');
    const out: string[] = [];
    for (const label of labels) {
        if (label === '' || label.length > 63) return undefined;
        if (/^[\x21-\x7e]+$/.test(label)) {
            const lower = label.toLowerCase();
            if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(lower)) return undefined;
            out.push(lower);
            continue;
        }
        const ace = domainToASCII(label.normalize('NFC'));
        if (!ace || ace.includes('.') || !/^[a-z0-9-]+$/.test(ace)) return undefined;
        out.push(ace);
    }
    return out;
}

export type SuffixMatch = {
    /** How many of the hostname's last labels the public suffix is. */
    readonly suffixLabels: number;
    /** Whether a rule of the list matched; false for the list's default, the top-level label alone. */
    readonly explicit: boolean;
};

/** The public suffix of a hostname given as its ASCII labels (asciiLabels). */
export function publicSuffix(labels: readonly string[]): SuffixMatch {
    for (let i = 0; i < labels.length; i++) {
        const candidate = labels.slice(i).join('.');
        if (EXCEPTIONS.has(candidate)) return { suffixLabels: labels.length - i - 1, explicit: true };
        if (RULES.has(candidate)) return { suffixLabels: labels.length - i, explicit: true };
        if (i + 1 < labels.length && WILDCARDS.has(labels.slice(i + 1).join('.'))) {
            return { suffixLabels: labels.length - i, explicit: true };
        }
    }
    return { suffixLabels: 1, explicit: false };
}

/**
 * Whether the hostname is one a person can own: its public suffix is a rule of the list, and at least one label of
 * its own stands before it. "example.co.uk" is; "co.uk", "file.txt" and "localhost" are not.
 */
export function isRegistrableHost(labels: readonly string[]): boolean {
    return registrableSuffix(labels) !== undefined;
}

/**
 * The public suffix of a hostname a person can own (isRegistrableHost), undefined for any other: one lookup where both are asked, of the
 * hostname's last MOST_LABELS_MATCHED labels alone -- no longer candidate is a rule's, so the answer is the whole hostname's, and the work
 * that of so many labels, however many it holds; the list, given every label, joins a candidate suffix for each, the square of their run.
 */
export function registrableSuffix(labels: readonly string[]): SuffixMatch | undefined {
    const match = publicSuffix(labels.length > MOST_LABELS_MATCHED ? labels.slice(-MOST_LABELS_MATCHED) : labels);
    return match.explicit && labels.length > match.suffixLabels ? match : undefined;
}
