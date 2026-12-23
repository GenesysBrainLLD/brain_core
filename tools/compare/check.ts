// GATE 17 -- the public documents of the tree against those of the last release's tag, and that release's own SDKs on every answer the
// tree's documents allow (gate.ts says what is held, docs/architecture/releases.md what each verdict means). This runs it on the tree and
// prints each problem with whom it breaks and what to do instead, then what passed. Red on any problem, and on a clone that cannot tell
// which release is the last.
//
//   tools/check-compare             the interpreter GENESYSBRAIN_PYTHON names reads the Python SDK's half

import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Json, JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { invokedAsScript } from '../script.ts';
import { answersOf } from './answers.ts';
import { DOCUMENT_FILES, compareDocuments, operationsOf, type Documents } from './documents.ts';
import { disagreements, judged, previewOf, questionsOf, some, type Read } from './gate.ts';
import { askedOf, readByPython, readByTypeScript, sdkOf, type Reading } from './readers.ts';
import { NotComparable, acceptedIn, lastRelease, namedVersion, numberOf, sectionsOf, takenOut, toldIn } from './release.ts';
import { RULES, lineOf, type Finding, type RuleId } from './rules.ts';

/** The repository this module is in. */
export const REPO = join(import.meta.dirname, '..', '..');

/** The public documents of a tree, or of a release taken out of git, with the refusals its SDKs hold. */
export async function documentsOf(folder: string): Promise<Documents> {
    const read = (file: string): JsonObject => JSON.parse(readFileSync(join(folder, 'packages', 'surface', 'emitted', file), 'utf8')) as JsonObject;
    const { core, edge, cli, mcp } = DOCUMENT_FILES;
    return { core: read(core), edge: read(edge), cli: read(cli), mcp: read(mcp), problems: JSON.parse(JSON.stringify((await sdkOf(folder)).PROBLEMS)) as JsonObject };
}

/** What passed, a line a rule: where, the first few and how many more. */
function passedLines(findings: readonly Finding[]): readonly string[] {
    const byRule = new Map<RuleId, Finding[]>();
    for (const finding of findings) byRule.set(finding.rule, [...(byRule.get(finding.rule) ?? []), finding]);
    const lines = [...byRule].map(([rule, found]) => {
        const { verdict, what } = RULES[rule];
        return `  ${verdict.padEnd(10)} ${what}${found.length === 1 ? '' : ` (${found.length})`}: ${some(found.map(({ place, detail }) => (detail === '' ? place : `${place} (${detail})`)), 3)}`;
    });
    return lines.sort();
}

/** What the readers were given and what they made of it, by the readings of one of them: the two are held to one another (gate.ts). */
export function readSaid(tag: string, readings: readonly Reading[], served: readonly string[], known: ReadonlySet<string>): string {
    const count = (one: Reading): number => readings.filter((reading) => reading === one).length;
    return `  ${readings.length} answers of the core read by both SDKs of ${tag}, ${count('refused')} refused, ${count('beside')} read up to the masker's part alone, which the gate does not write; `
        + `${served.filter((id) => !known.has(id)).length} operations of ${served.length} are not theirs to ask`;
}

/** The gate on a tree: its problems, and what it says of what it passed. */
export async function checkTree(repo: string, python: string): Promise<{ readonly problems: readonly string[]; readonly said: readonly string[] }> {
    const next = namedVersion(repo);
    const sections = sectionsOf(readFileSync(join(repo, 'CHANGELOG.md'), 'utf8'));
    const last = lastRelease(repo, next, sections);
    const accepted = acceptedIn(readFileSync(join(repo, 'tools', 'compare', 'accepted.json'), 'utf8'));
    const folder = takenOut(repo, last);
    try {
        const [before, after] = [await documentsOf(folder), await documentsOf(repo)];
        const findings = compareDocuments(before, after);
        const { problems, passed, accepted: taken } = judged(findings, { last, next, preview: previewOf(last.version, [before.core, before.edge]), section: toldIn(sections, next), accepted });

        const asked = await askedOf(folder);
        const served = [...operationsOf(after.core).keys()];
        const known = new Set(Object.keys((await sdkOf(folder)).OPERATIONS));
        const [{ answers, unwritten, refused }, questions] = [answersOf(after.core, new Set(asked.keys())), questionsOf(before.core, new Set(asked.keys()))];
        const all = [...answers, questions.empty, ...(questions.unknown === null ? [] : [questions.unknown])];
        const readOf = (name: string, readings: readonly Reading[]): Read => ({ name, readings: readings.slice(0, answers.length), empty: readings[answers.length] as Reading, unknown: readings[answers.length + 1] ?? null });
        const reads = await Promise.all([readByTypeScript(folder, asked, all).then((read) => readOf('TypeScript', read)), readByPython(folder, asked, all, python).then((read) => readOf('Python', read))]);
        const said = [
            `the tree, on its way to ${numberOf(next)}, against ${last.tag} (${last.commit.slice(0, 12)})`,
            ...passedLines(passed),
            ...taken.map((finding) => `  accepted   ${lineOf(finding)}`),
            readSaid(last.tag, reads[0].readings, served, known),
            ...(refused.length === 0 ? [] : [`  not all that ${some(refused, 6)} may answer is among them: some is of two forms at once where the document takes one alone, and refuses it`]),
        ];
        return { problems: [...problems, ...disagreements(findings, answers, reads, { unasked: served.filter((id) => known.has(id) && !asked.has(id)), unwritten })], said };
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

if (invokedAsScript(import.meta.filename)) {
    const [python] = process.argv.slice(2);
    if (python === undefined) {
        process.stderr.write('check-compare: no interpreter named for the Python SDK: ./tools/check-compare names it\n');
        process.exit(2);
    }
    try {
        const { problems, said } = await checkTree(REPO, python);
        process.stdout.write(`${[...said, ...problems, `check-compare: ${problems.length} problem(s)`].join('\n')}\n`);
        process.exit(problems.length === 0 ? 0 : 1);
    } catch (error) {
        if (!(error instanceof NotComparable)) throw error;
        process.stdout.write(`check-compare: ${error.message}\n`);
        process.exit(1);
    }
}
