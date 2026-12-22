// The front's configuration (deploy/kubernetes/front.cfg) as HAProxy reads it, on machines that have no HAProxy: each of its frontends that speaks HTTP takes
// HTTP/1.1 alone. Two of its words decide it: the option that refuses a connection opened by HTTP/2's preface, which HAProxy takes otherwise whatever the ALPN
// settled, and the ALPN of a bind that ends TLS, whose default offers h2 where the bind names none (HAProxy 3.4, doc/configuration.txt).
//
// @lesson -- red where the front would take HTTP/2: the option gone, commented out or taken back, h2 in the ALPN, or no ALPN named.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO } from './testing/manifests.ts';

const FRONT = readFileSync(join(REPO, 'deploy/kubernetes/front.cfg'), 'utf8');

/** A line's words, its comment aside; a quoted one whole, its quotes kept. */
const wordsOf = (line: string): string[] => /^(?:[^#"'\\]|\\.|"(?:[^"\\]|\\.)*"|'[^']*')*/.exec(line)![0].match(/(?:[^\s"'\\]|\\.|"(?:[^"\\]|\\.)*"|'[^']*')+/g) ?? [];

type Section = { readonly kind: string; readonly name: string; readonly lines: string[][] };

/** The configuration's sections, each opened by a line that starts at the margin. */
function sectionsOf(configuration: string): Section[] {
    const sections: Section[] = [];
    for (const line of configuration.split('\n')) {
        const words = wordsOf(line);
        if (words.length === 0) continue;
        if (/^\S/.test(line)) sections.push({ kind: words[0]!, name: words[1] ?? '', lines: [] });
        else sections.at(-1)!.lines.push(words);
    }
    return sections;
}

/** The frontends that speak HTTP, each line of the defaults before its own; and what of them would have the front take HTTP/2. */
function readFront(configuration: string): { readonly http: string[]; readonly findings: string[] } {
    const [http, findings]: [string[], string[]] = [[], []];
    let defaults: readonly string[][] = [];
    for (const { kind, name, lines } of sectionsOf(configuration)) {
        if (kind === 'defaults') defaults = lines;
        if (kind !== 'frontend' && kind !== 'listen') continue;
        const all = [...defaults, ...lines];
        if (all.findLast(([word]) => word === 'mode')?.[1] !== 'http') continue;
        http.push(name);
        if (all.findLast((words) => words.slice(-2).join(' ') === 'option disable-h2-upgrade')?.length !== 2) findings.push(`${name} takes a connection opened by HTTP/2's preface`);
        for (const bind of lines.filter(([word]) => word === 'bind')) {
            const alpn = bind.includes('alpn') ? bind[bind.lastIndexOf('alpn') + 1] : 'h2,http/1.1';
            if (bind.includes('ssl') && alpn !== 'http/1.1') findings.push(`${name} offers ${alpn}`);
        }
    }
    return { http, findings };
}

test('the open port takes HTTP/1.1 alone: the core\'s frontend refuses HTTP/2\'s preface and its TLS offers http/1.1 and nothing else', () => {
    assert.deepEqual(readFront(FRONT), { http: ['core'], findings: [] });
    // The negative controls, in the same run: each word of the two gone or turned.
    const [option, alpn] = ['    option disable-h2-upgrade\n', ' alpn http/1.1'];
    const preface = 'core takes a connection opened by HTTP/2\'s preface';
    for (const [from, to, finding] of [
        [option, '', preface], [option, `    # ${option.trim()}\n`, preface], [option, `    no ${option.trim()}\n`, preface],
        [alpn, ' alpn h2,http/1.1', 'core offers h2,http/1.1'], [alpn, ' alpn h2', 'core offers h2'], [alpn, '', 'core offers h2,http/1.1'],
    ] as const) {
        assert.equal(FRONT.split(from).length, 2, `the control: ${from.trim()} stands once`);
        assert.deepEqual(readFront(FRONT.replace(from, to)).findings, [finding], `${from.trim()} written ${to.trim() || 'nowhere'}`);
    }
    // In the defaults the option holds for every frontend after them, and a frontend's own word over it.
    const inDefaults = FRONT.replace(option, '').replace('\ndefaults\n', `\ndefaults\n${option}`);
    assert.deepEqual(readFront(inDefaults).findings, []);
    assert.deepEqual(readFront(inDefaults.replace('frontend core\n', `frontend core\n    no ${option.trim()}\n`)).findings, [preface]);
});
