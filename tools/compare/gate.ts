// GATE 17 -- what this tree would change for whoever runs, calls or reads the last release, held to the policy of releases
// (docs/architecture/releases.md). Two halves, each its own reading. The comparison takes the four public documents of the two releases
// and says of each difference what it is worth (documents.ts, schemas.ts, rules.ts). The readers are the last release's own SDKs, which
// read every answer the tree's document allows (answers.ts, readers.ts). Where the two say different things of an answer one of them is
// wrong, and the gate refuses that too: a comparison that calls nothing what an SDK in use refuses would pass a break, and an SDK that
// was not really asked would pass everything. An answer nobody could write is a refusal as well: no SDK has read it.
//
// What it does not see: what no document says (a case answered with another code, an exit status, a setting, a stored form), and whether
// a text that stays the same still says the truth. The answers of the edge and those of the sign-in's five operations, which no SDK
// reads, are the comparison's alone.

import type { Json, JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { isObject, resolverOf } from '../../packages/surface/src/jsonSchema.ts';
import { Values, type Answer } from './answers.ts';
import { answerOf, operationsOf } from './documents.ts';
import type { Reading } from './readers.ts';
import { numberOf, tells, type Accepted, type Release, type Section, type Version } from './release.ts';
import { RULES, TOLD, lineOf, refusable, verdictOf, type Finding } from './rules.ts';
import { membersOf, nodeOf, refuses, requiredOf } from './schemas.ts';

/**
 * Whether the policy refuses a difference on the way from one release to another. A major may break. A minor may let an answer grow, and
 * may change an operation the last release served as preview, which promised less; 1.0.0 called so most of what it served, and promised
 * it all.
 */
export function refused(finding: Finding, last: Version, next: Version, preview: ReadonlySet<string>): boolean {
    const verdict = verdictOf(finding);
    if (verdict === 'grows') return next.major === 1 && next.minor === 0;
    if ((verdict !== 'break' && verdict !== 'person') || next.major > last.major) return false;
    const promised = finding.operations.length === 0 || finding.operations.some((operation) => !preview.has(operation));
    return promised || next.minor === last.minor;
}

/** The operations the last release served as preview: none of 1.0.0's, whose guide promised the same of both marks. */
export function previewOf(last: Version, documents: readonly JsonObject[]): ReadonlySet<string> {
    if (numberOf(last) === '1.0.0') return new Set();
    return new Set(documents.flatMap((document) => [...operationsOf(document).values()]).filter(({ said }) => said['x-gb-stability'] === 'preview').map(({ id }) => id));
}

export type Judged = {
    /** What the gate refuses, a problem in several lines. */
    readonly problems: readonly string[];
    readonly passed: readonly Finding[];
    readonly accepted: readonly Finding[];
};

/** The first few of a list, and how many more. */
export const some = (list: readonly string[], most: number): string => `${list.slice(0, most).join(', ')}${list.length > most ? ` and ${list.length - most} more` : ''}`;

const meets = ({ operations }: Finding): string => (operations.length === 0 ? '' : `\n    met by   ${some(operations, 6)}`);

/** Problems of one kind one after the other, what all of them ask said once, at the last. */
function grouped(problems: ReadonlyArray<{ readonly said: string; readonly asks: string }>): readonly string[] {
    const groups = new Map<string, string[]>();
    for (const { said, asks } of problems) groups.set(asks, [...(groups.get(asks) ?? []), said]);
    return [...groups].flatMap(([asks, said]) => said.map((one, at) => (at === said.length - 1 ? `${one}\n${asks}` : one)));
}

/** The findings held to the policy, to the changelog and to what a person accepted. */
export function judged(findings: readonly Finding[], { last, next, preview, section, accepted }: {
    readonly last: Release; readonly next: Version; readonly preview: ReadonlySet<string>; readonly section: Section; readonly accepted: readonly Accepted[];
}): Judged {
    const problems: Array<{ readonly said: string; readonly asks: string }> = [];
    const passed: Finding[] = [];
    const taken: Finding[] = [];
    const answered = new Set<Accepted>();
    const flat = (text: string): string => text.replaceAll(/\s+/g, ' ').trim();
    for (const finding of findings) {
        const line = lineOf(finding);
        if (refused(finding, last.version, next, preview)) {
            const entry = accepted.find(({ change }) => change === line);
            if (entry === undefined) {
                const { whom, instead } = RULES[finding.rule] as { readonly whom?: string; readonly instead?: string };
                problems.push({ said: `REFUSED  ${line}${meets(finding)}`, asks: `    breaks   ${whom}\n    instead  ${instead}` });
                continue;
            }
            answered.add(entry);
            taken.push(finding);
            if (!flat(section.text).includes(flat(entry.changelog))) problems.push({ said: `UNTOLD   ${line}`, asks: `    instead  accepted.json says that CHANGELOG.md tells it under [${section.name}], in words that are not there: ${JSON.stringify(entry.changelog)}` });
            continue;
        }
        passed.push(finding);
        if (TOLD.has(verdictOf(finding)) && !tells(section, finding.names)) {
            problems.push({ said: `UNTOLD   ${line}${meets(finding)}`, asks: `    instead  say it in CHANGELOG.md under [${section.name}], in the words of who meets it, naming ${[...new Set(finding.names)].slice(0, 4).map((name) => `\`${name}\``).join(' or ')}` });
        }
    }
    for (const entry of accepted) {
        if (!answered.has(entry)) problems.push({ said: `ACCEPTED ${entry.change}`, asks: `    instead  take it out of tools/compare/accepted.json: since ${last.tag} nothing changes so, or what does needs no one's leave` });
    }
    return { problems: grouped(problems), passed, accepted: taken };
}

/** Two answers the last release's own document settles, asked beside the tree's: an empty one, off any schema that requires a member, and one with a member its closed object does not declare. */
export type Questions = { readonly empty: Answer; readonly unknown: Answer | null };

export function questionsOf(document: JsonObject, asked: ReadonlySet<string>): Questions {
    const [values, resolve] = [new Values(document), resolverOf(document)];
    const roots = [...operationsOf(document).values()].filter(({ id }) => asked.has(id)).flatMap(({ id, said }) => Object.entries(isObject(said.responses) ? said.responses : {}).flatMap(([status, response]) => {
        const { schema, encrypted } = answerOf(isObject(response) ? response : {});
        const node = /^2/.test(status) && !encrypted && schema !== undefined ? nodeOf(schema, resolve) : false;
        return node === false || Object.keys(membersOf(node)).length === 0 ? [] : [{ operationId: id, status: Number(status), encrypted, node, body: values.least(schema).value as JsonObject }];
    }));
    const answer = ({ operationId, status, encrypted }: (typeof roots)[number], body: Json): Answer => ({ operationId, status, encrypted, body, marks: new Set() });
    const [required, closed] = [roots.find(({ node }) => requiredOf(node).size > 0), roots.find(({ node }) => refuses(node))];
    if (required === undefined) throw new Error('no answer of the last release requires a member: nothing it must refuse');
    return { empty: answer(required, {}), unknown: closed === undefined ? null : answer(closed, { ...closed.body, notDeclared: 'x' }) };
}

/** How one of the last release's SDKs read the tree's answers, and the two questions. */
export type Read = { readonly name: string; readonly readings: readonly Reading[]; readonly empty: Reading; readonly unknown: Reading | null };

const saidOf = (reading: Reading): string => (typeof reading === 'string' ? reading : reading.unread);

/** What the readers were not asked: an operation the tree still serves that the release's SDKs know, and an answer nobody can write. */
export type Unread = { readonly unasked?: readonly string[]; readonly unwritten?: ReadonlyMap<string, readonly string[]> };

/**
 * Where the comparison and the readers say different things, or the readers do, or one was not asked: each a problem no one can accept,
 * since nothing would be said of an answer.
 */
export function disagreements(findings: readonly Finding[], answers: readonly Answer[], reads: readonly Read[], { unasked = [], unwritten = new Map() }: Unread = {}): readonly string[] {
    const problems: string[] = [];
    const place = ({ operationId, status, body }: Answer): string => `${operationId} ${status}, ${JSON.stringify(body ?? null).slice(0, 160)}`;
    const said = (problem: string, instead: string) => problems.push(`READERS  ${problem}\n    instead  ${instead}`);
    const WRONG = 'one half of the gate is wrong: find which, in tools/compare/, before anything else';
    const explained = new Set(findings.filter(refusable).flatMap(({ marks }) => marks));
    const unexplained: string[] = [];
    if (unasked.length > 0) said(`the SDKs of the last release send no request for ${some(unasked, 6)}, which the tree serves`, 'see how an operation is asked, in tools/compare/readers.ts (askedOf)');
    for (const [what, operations] of unwritten) said(`no answer is written of ${some(operations, 6)}: ${what}`, 'teach it to tools/compare/answers.ts: until then no SDK has read it');
    for (const { name, readings, empty } of reads) {
        if (empty !== 'refused') said(`the ${name} SDK takes an empty answer: ${saidOf(empty)}`, 'nothing it says of the others is worth anything: see how it is asked, in tools/compare/readers.ts');
        for (const [at, reading] of readings.entries()) {
            const answer = answers[at] as Answer;
            if (typeof reading !== 'string') said(`the ${name} SDK was not asked ${place(answer)}: ${reading.unread}`, 'see how it is asked, in tools/compare/readers.ts, or what the core answers otherwise than the release did');
            else if (reading === 'refused' && ![...answer.marks].some((one) => explained.has(one))) unexplained.push(`the ${name} SDK refuses an answer the comparison finds nothing in: ${place(answer)}`);
        }
        const opened = new Map<string, boolean>();
        for (const [at, { operationId, encrypted }] of answers.entries()) if (encrypted && readings[at] !== 'refused') opened.set(operationId, (opened.get(operationId) ?? false) || readings[at] === 'taken');
        for (const [operationId, whole] of opened) if (!whole) said(`the ${name} SDK opens no encrypted answer of ${operationId}`, 'the core encrypts an answer otherwise than the release did: a format keeps its number only while every reader of it reads it');
    }
    for (const one of unexplained.slice(0, 5)) said(one, WRONG);
    if (unexplained.length > 5) said(`${unexplained.length - 5} more answers refused so`, WRONG);
    const [first, second] = reads as readonly [Read, Read];
    const apart = answers.filter((_, at) => saidOf(first.readings[at] as Reading) !== saidOf(second.readings[at] as Reading));
    if (apart.length > 0) said(`the ${first.name} SDK and the ${second.name} one read ${apart.length} answers otherwise than each other, the first ${place(apart[0] as Answer)}`, WRONG);
    const [one, other] = [first, second].map(({ unknown }) => unknown && saidOf(unknown));
    if (one !== other) said(`the ${first.name} SDK and the ${second.name} one read a member the last release does not declare otherwise than each other: ${one}, and ${other}`, WRONG);
    // A reader that takes a member it does not know takes every growth: what grows is then no refusal of its own.
    if (reads.every(({ unknown }) => unknown === 'refused')) {
        for (const finding of findings.filter((grown) => verdictOf(grown) === 'grows' && refusable(grown))) {
            const shows = [...answers.entries()].filter(([, { marks }]) => marks.has(finding.marks[0] as string)).map(([at]) => at);
            if (shows.length > 0 && shows.every((at) => first.readings[at] !== 'refused')) said(`the comparison says that an answer grows, and the SDKs take it: ${lineOf(finding)}`, WRONG);
        }
    }
    return problems;
}
