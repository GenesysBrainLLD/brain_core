// The masker of the installation in memory: what it finds in the run's own texts (material.ts) and the tag it writes in the place of each,
// by the product's rule -- a name, a place or an address one tag in the whole project, an amount one of its own in each write --, but for
// what the project's profile leaves in clear; and what stands behind a tag, for a reader it may be let out to.

import { parseTags } from '../../../packages/gbtag/src/index.ts';
import { oneLine } from '../checks.ts';
import { AMOUNT, PEOPLE } from '../material.ts';
import { sixteen, type Project, type Row } from './state.ts';

/** What the masker finds by itself, by the family of its tag, and the profile's category that masks it. */
const FOUND: ReadonlyArray<readonly [string, string, readonly string[]]> = [
    ['PERSON', 'person', PEOPLE],
    ['ORGANIZATION', 'organization', ['Corvane Logistics', 'Meridale Foods', 'Brückenwerk GmbH', 'Kranbau Seidel', 'Astilleros del Norte', 'Navieras Ortega']],
    ['LOCATION', 'city', ['Rotterdam', 'Antwerp', 'Leipzig', 'Elsterbrücke', 'Vigo']],
    ['AMOUNT', 'amount', [AMOUNT.writing, '312.000 Euro', '2.400.000 euros']],
];
const ADDRESS = '[\\w.]+@[\\w-]+(?:\\.[\\w-]+)+';

const writingOf = (writing: string): string => writing.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
const ANY = new RegExp([...FOUND.map(([family, , writings]) => `(?<${family}>${writings.map(writingOf).join('|')})`), `(?<EMAIL>${ADDRESS})`].join('|'), 'gu');

/** A text as the memory keeps it: each thing found behind its tag, which the project from then on knows the value of; `write` the write it is of. */
export function masked(project: Project, text: string, write: string): string {
    let amounts = 0;
    return text.replace(ANY, (found, ...groups) => {
        const [family = '', writing] = Object.entries(groups.at(-1) as Record<string, string | undefined>).find(([, held]) => held !== undefined) ?? [];
        const category = FOUND.find(([name]) => name === family)?.[1] ?? 'email';
        if (project.masking.off.includes(category)) return found;
        const value = oneLine(writing ?? '');
        const tag = family === 'AMOUNT' ? `[AMOUNT_${sixteen(`${project.projectId} ${write}`)}_${amounts += 1}]` : `[${family}_${sixteen(`${project.projectId} ${family} ${value}`)}]`;
        project.values[tag] = value;
        return tag;
    });
}

/** The tags a text writes, each once, in their order; and a tag's family. */
export const tagsOf = (text: string): readonly string[] => [...new Set(parseTags(text).map((tag) => text.slice(tag.start, tag.end)))];
export const familyOf = (tag: string): string => /^\[([A-Z]+)_/.exec(tag)?.[1] ?? '';

/** A text with each of its tags the value it stands for: what a copy of it is masked again from. */
export const unmasked = (project: Project, text: string): string => tagsOf(text).reduce((read, tag) => read.replaceAll(tag, project.values[tag] ?? tag), text);

/** What a reader in clear is given beside each tag of a text: its value, or why it stays a tag, the text not being one it holds in clear among the reasons. */
export const valuesOf = (project: Project, families: Readonly<Record<string, Row>>, held: boolean, text: string): readonly Row[] => tagsOf(text).map((tag) => (!held ? { tag, reason: 'not_held' }
    : families[familyOf(tag)]?.exit !== 'on_request' ? { tag, reason: 'not_output' } : { tag, value: project.values[tag] }));
