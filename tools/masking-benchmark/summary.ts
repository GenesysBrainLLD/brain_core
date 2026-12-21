// The summary beside a run's results.json: the same numbers, as tables a reader takes in, with the run's runtime, commit and
// weights, and the instrument's controls first, so that every zero below stands beside a count the instrument made in that run.

import { lotSummary, type LotScore } from './lotScore.ts';
import { tablesSummary, type scoreTables } from './tables.ts';

type Line = { entities: number; masked: number; partial: number; clear: number; leaked: number; mistyped: number; joined: number };
type SetLike = {
    texts: number;
    refused: Record<string, number>;
    score: { cases: number; types: Record<string, Line>; total: Line; falsePositives: { total: number; controls: number; controlsMasked: number; spansOverNoEntity: Record<string, number>; controlsMaskedBy: Record<string, number> } };
    inkwell: {
        surfaces: number; surfacesOverEntities: number; surfacesLeaking: number; left: number; leftOverEntities: number; leftLeaking: number; byCauseLeaking: Record<string, number>; byType: Record<string, number>;
        byCause: Record<string, number>; surfacesMasked: number; occurrences: number; leftStretches: number; leakingStretches: number; leakingByGoldType: Record<string, number>;
        partsLeft: number; partsLeaking: number; partsLeakingByGoldType: Record<string, number>;
    };
    roundTrip: { texts: number; identical: number; escapeKept: number; byKind: Record<string, number>; byFirstForm: Record<string, number>; byDesign: number; defects: number; pastCap: number; largestPiece: number; pieces: Record<string, number> };
    types?: { names: number; mistyped: number; byOrigin: Record<string, number>; mistypedByOrigin: Record<string, number>; modelRight: number; asValue: Record<string, number> };
    dates?: { dates: number; datesByMasking: Record<string, number>; underAnAmount: number };
    msTotal: number;
};

const pct = (n: number, d: number) => (d === 0 ? '-' : `${((100 * n) / d).toFixed(1)}%`);
const pairs = (r: Record<string, number>) => Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';

function setSection(name: string, s: SetLike): string {
    const rows = Object.entries(s.score.types).map(([type, l]) => `| ${type} | ${l.entities} | ${l.leaked} (${pct(l.leaked, l.entities)}) | ${l.partial} | ${l.clear} | ${l.mistyped} | ${l.joined} |`);
    const t = s.score.total;
    const fp = s.score.falsePositives;
    const ink = s.inkwell;
    const rt = s.roundTrip;
    return [
        `## ${name}`,
        '',
        `${s.texts} texts, ${s.score.cases} scored, refused: ${pairs(s.refused)}; the model's and the pipeline's time ${(s.msTotal / 1000).toFixed(1)} s.`,
        '',
        '| Type | Entities | Leaked | Partial | Clear | Mistyped | Joined |',
        '|---|---:|---:|---:|---:|---:|---:|',
        ...rows,
        `| **all** | ${t.entities} | ${t.leaked} (${pct(t.leaked, t.entities)}) | ${t.partial} | ${t.clear} | ${t.mistyped} | ${t.joined} |`,
        '',
        `False positives: ${fp.total} -- spans over no entity: ${pairs(fp.spansOverNoEntity)}; controls masked ${fp.controlsMasked} of ${fp.controls} (by ${pairs(fp.controlsMaskedBy)}).`,
        '',
        `INKWELL, each stretch once: ${ink.leftStretches} left, ${ink.leakingStretches} leaking (by the ground truth's type: ${pairs(ink.leakingByGoldType)}). Beside it, a word of a masked name found alone (in no occurrence of a masked name, on no stretch of the class) and not masked whole: ${ink.partsLeft}, ${ink.partsLeaking} leaking (${pairs(ink.partsLeakingByGoldType)}).`,
        '',
        `INKWELL: ${ink.surfaces} surfaces of ${ink.surfacesMasked} masked (${ink.surfacesOverEntities} with a left occurrence over an entity, ${ink.surfacesLeaking} leaking one), ${ink.left} occurrences left of ${ink.occurrences} (${ink.leftOverEntities} over an entity, ${ink.leftLeaking} leaking a letter or digit of it); by type: ${pairs(ink.byType)}; by cause: ${pairs(ink.byCause)}; the leaking ones by cause: ${pairs(ink.byCauseLeaking)}.`,
        '',
        `Round trip: ${rt.identical} of ${rt.texts} identical byte for byte; the escape kept ${rt.escapeKept}; differences by kind: ${pairs(rt.byKind)} (${rt.byDesign} by design, ${rt.defects} defects, ${rt.pastCap} past their family's cap apart; the first forms by what they changed: ${pairs(rt.byFirstForm)}); pieces ${pairs(rt.pieces)}, the largest ${rt.largestPiece} bytes.`,
        '',
        ...(s.types === undefined ? [] : [
            `Types: ${s.types.names} names under a tag, ${s.types.mistyped} mistyped; the tags' types by origin ${pairs(s.types.byOrigin)}, the mistyped by origin ${pairs(s.types.mistypedByOrigin)}; mistyped where the model read the truth's type in context ${s.types.modelRight}; names under a value's tag ${pairs(s.types.asValue)}.`,
            '',
        ]),
        ...(s.dates === undefined ? [] : [
            `Dates: ${s.dates.dates}, by the masking over them ${pairs(s.dates.datesByMasking)}; under the amount rule's span ${s.dates.underAnAmount}.`,
            '',
        ]),
    ].join('\n');
}

export function summaryOf(run: { readonly runtime: unknown; readonly commit: string | null; readonly weights: string | null; readonly controls: ReadonlyArray<{ name: string; expected: number; got: number }>; readonly sets: readonly string[] }, results: Record<string, unknown>): string {
    const out = [
        '# The masking benchmark: a run',
        '',
        `Runtime: \`${JSON.stringify(run.runtime)}\``,
        `Commit: \`${run.commit ?? 'not given'}\`; weights: \`${run.weights ?? 'not given'}\`.`,
        '',
        '## The instrument\'s controls, in this run',
        '',
        '| Control | Planted | Counted |',
        '|---|---:|---:|',
        ...run.controls.map((c) => `| ${c.name} | ${c.expected} | ${c.got} |`),
        '',
    ];
    for (const name of run.sets) out.push(name === 'lot' || name === 'lot-read' ? lotSummary(results[name] as LotScore, name === 'lot-read') : setSection(name, results[name] as SetLike));
    if (results.tables !== undefined) out.push(tablesSummary(results.tables as ReturnType<typeof scoreTables>));
    const corpus = results['corpus-scorer'] as { splits: Record<string, { types: Record<string, { gold: number; exact: { f1: number | null }; core: { f1: number | null }; overlap: { precision: number | null; recall: number | null; f1: number | null }; leaks: { leaked: number; rate: number | null; coreLeaked: number } }>; spurious: { predicted: number } }> } | undefined;
    if (corpus !== undefined) {
        out.push('## The corpus, by its own scorer', '');
        for (const [split, s] of Object.entries(corpus.splits)) {
            out.push(`### ${split}`, '', '| Type | Gold | Exact F1 | Core F1 | Overlap P | Overlap R | Overlap F1 | Leaked | Core leaked |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|');
            for (const [type, t] of Object.entries(s.types)) out.push(`| ${type} | ${t.gold} | ${t.exact.f1 ?? '-'} | ${t.core.f1 ?? '-'} | ${t.overlap.precision ?? '-'} | ${t.overlap.recall ?? '-'} | ${t.overlap.f1 ?? '-'} | ${t.leaks.leaked} | ${t.leaks.coreLeaked} |`);
            out.push('', `Spurious spans: ${s.spurious.predicted}.`, '');
        }
    }
    type Part = { pages: number; entities: number; leaked: number; mistyped: number; controls: number; controlsMasked: number; byType: Record<string, { entities: number; leaked: number }> };
    const classes = results['classes-by-class'] as Record<string, { result: SetLike; again: { again: number; oneTag: number; counters: number; nameTags: number; notAllMasked: number }; joins: unknown[]; beyond: { beyond: number; entityUnits: number }; spans: { overTwo: number; overTwoPersons: number }; parts?: Record<string, Part> }> | undefined;
    if (classes !== undefined) {
        out.push('## The classes', '',
            'A value or a person written again, every writing masked whole: under one tag (one counter or identity), under Tier 3 counters, under name tags; or a writing not masked whole. Two values joined: two keys of one case under one tag. Spans over two entities or more, and over two persons or more.', '',
            '| Class | Pages | Entities | Leaked | False positives | Mistyped | Written again | One tag | Counters | Name tags | Not masked whole | Two values joined | Spans over two (persons) | Beyond the entities |',
            '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
        for (const [name, c] of Object.entries(classes)) {
            const t = c.result.score.total;
            out.push(`| ${name} | ${c.result.texts} | ${t.entities} | ${t.leaked} | ${c.result.score.falsePositives.total} | ${t.mistyped} | ${c.again.again} | ${c.again.oneTag} | ${c.again.counters} | ${c.again.nameTags} | ${c.again.notAllMasked} | ${c.joins.length} | ${c.spans.overTwo} (${c.spans.overTwoPersons}) | ${c.beyond.beyond} of ${c.beyond.entityUnits} |`);
        }
        out.push('', 'By part: the row\'s own cases, the positive controls and the comparisons apart (a case\'s role), leaked of entities by type.', '',
            '| Class | Part | Pages | Entities | Leaked | Mistyped | Controls masked | By type (leaked/entities) |', '|---|---|---:|---:|---:|---:|---:|---|');
        for (const [name, c] of Object.entries(classes)) {
            for (const [part, p] of Object.entries(c.parts ?? {})) {
                out.push(`| ${name} | ${part} | ${p.pages} | ${p.entities} | ${p.leaked} | ${p.mistyped} | ${p.controlsMasked} of ${p.controls} | ${Object.entries(p.byType).map(([type, x]) => `${type} ${x.leaked}/${x.entities}`).join(', ')} |`);
            }
        }
        out.push('');
    }
    return `${out.join('\n')}\n`;
}
