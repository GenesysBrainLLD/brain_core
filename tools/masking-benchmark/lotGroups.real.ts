// A lot's projects through the sealed route with the identity step and its judge, on the real models, run by hand and never by the CI's
// runner, which takes *.test.ts alone: a server (DATABASE_URL) holding nothing but what initdb made, the NER's runtime and the judge's
// started (with-runtime.sh, tools/identity-bench/with-judge.sh), the judge's answers kept in GB_JUDGE_MEMO outside the repository. Each
// project in its order, a world of its own, its run a line of <out>/groups.jsonl; then the report (lotGroups.ts) in groups.json, which
// `run.ts groups` makes again from the lines alone. GB_LOT_ONLY names some projects.

import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createJudge } from '../../services/masker/src/judge/adapter.ts';
import { createNer } from '../../services/masker/src/ner/adapter.ts';
import { driveProject } from '../identity-bench/drive.ts';
import { memoJudge, type JudgeSpent } from '../identity-bench/judgeMemo.ts';
import { readLot } from './lot.ts';
import { projectOf, projectsNamed, runLine, truthOf } from './lotGroups.ts';
import { checkedRuntime, groupsCommandFiles } from './run.ts';

const env = (name: string): string => {
    const value = process.env[name];
    if (value === undefined || value === '') throw new Error(`${name} is not set`);
    return value;
};
const OUT = env('GB_BENCH_OUT');
mkdirSync(OUT, { recursive: true });
const lot = readLot(env('GB_MASKING_LOT'));
const ids = projectsNamed(lot, process.env.GB_LOT_ONLY);
const { truth } = truthOf(lot, ids);
const ner = createNer({ endpoint: { socketPath: env('GB_BENCH_SOCKET') }, runtime: env('GB_BENCH_RUNTIME'), timeoutMs: 600_000 });
const spent: JudgeSpent = { asked: 0, answered: 0, ms: 0, scores: new Set() };
const judge = memoJudge(createJudge({ endpoint: { socketPath: env('GB_JUDGE_SOCKET') }, fingerprint: env('GB_JUDGE_FINGERPRINT'), timeoutMs: 600_000 }), env('GB_JUDGE_MEMO'), spent);
const configured = await judge.identity(AbortSignal.timeout(600_000));
const nerIdentity = await checkedRuntime(env('GB_BENCH_SOCKET'), env('GB_BENCH_RUNTIME'));
const ROOT = join(import.meta.dirname, '..', '..');
writeFileSync(join(OUT, 'groups-run.json'), `${JSON.stringify({
    commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), runtime: env('GB_BENCH_RUNTIME'), ner: nerIdentity,
    judge: { fingerprint: configured.fingerprint, threshold: configured.threshold }, projects: ids,
}, null, 1)}\n`);
const file = join(OUT, 'groups.jsonl');
writeFileSync(file, '');
writeFileSync(join(OUT, 'groups-judge.jsonl'), '');

for (const id of ids) {
    test(`${id}, forward`, { timeout: 4 * 3_600_000 }, async (t) => {
        const before = { asked: spent.asked, answered: spent.answered, ms: spent.ms };
        const run = await driveProject(t, projectOf(lot, id), 'forward', { ner, truth, judge, scores: spent.scores });
        appendFileSync(file, `${runLine(run)}\n`);
        appendFileSync(join(OUT, 'groups-judge.jsonl'), `${JSON.stringify({ project: id, asked: spent.asked - before.asked, answered: spent.answered - before.answered, ms: Math.round(spent.ms - before.ms) })}\n`);
    });
}

test('the groups\' report, from the lines alone', () => {
    groupsCommandFiles(lot, OUT);
});
