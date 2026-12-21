// The runner of the sets the real model's job reads (tools/gold/sets.ts) as a command, for CI and by hand, against the
// NER's runtime already started:
//   ./tools/node services/masker/src/testing/gold/run.ts --socket <path> --runtime '<runtime string>' --report <file.json>
//       [--record <dir>] [--set <name>]...
//
// Every case of every set, or of the sets named, goes through the real maskDetailed() on one runtime, the adapter requiring the pinned
// NER_MODEL's configuration on every answer, so that a runtime started on another manifest is refused as in production; the suites' test
// keys and fixed random bytes, which no outcome reads, make a masked text the same at every run. A set the tree leaves out as a private
// dataset (tools/privateDatasets.ts) is said and not run. The report is runner.ts's; --record writes each set's outcomes as its pinned
// file into the directory given. Exit 2 when a set could not be run, else 1 when an outcome of any set changed, else 0.

import http from 'node:http';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { GOLD_SETS, goldSet, type GoldSet } from '../../../../../tools/gold/sets.ts';
import { leftOut } from '../../../../../tools/privateDatasets.ts';
import { createNer } from '../../ner/adapter.ts';
import { NER_CONFIGURATION, WINDOW_PLAN } from '../../ner/model.ts';
import type { NerPort } from '../../ner/port.ts';
import { detectWindowed } from '../../ner/windows.ts';
import { maskDetailed } from '../../pipeline/mask.ts';
import { TEST_KEYS } from '../../tags/testing/testKeys.ts';
import { readSetOrRefusal, type GoldCase } from './gold.ts';
import { parseArgs, pinnedText, recordingPort, REPORT_SCHEMA, runGold, type GoldReport, type Measured } from './runner.ts';

/** The bound of one request to the runtime: generous, for a runner with two cores. */
const REQUEST_TIMEOUT_MS = 120_000;

/** What the runtime says it is, read before the first case so that a refusal names what it found. */
function health(socketPath: string): Promise<unknown> {
    return new Promise((resolve) => {
        const request = http.request({ socketPath, path: '/health', method: 'GET', agent: false, timeout: 10_000 }, (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('end', () => {
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                } catch {
                    resolve(null);
                }
            });
            response.on('error', () => resolve(null));
        });
        request.on('timeout', () => request.destroy());
        request.on('error', () => resolve(null));
        request.end();
    });
}

function sha256(bytes: Buffer): string {
    return createHash('sha256').update(bytes).digest('hex');
}

async function main(): Promise<number> {
    const options = parseArgs(process.argv.slice(2));
    if ('error' in options) {
        process.stderr.write(`gold: ${options.error}\n`);
        return 2;
    }
    const answer = await health(options.socket);
    const reported = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>).identity : undefined;
    const r = typeof reported === 'object' && reported !== null ? (reported as Record<string, unknown>) : null;
    if (r === null) {
        process.stderr.write(`gold: no runtime answers on ${options.socket}\n`);
        return 2;
    }
    if (r.runtime !== options.runtime || r.configuration !== NER_CONFIGURATION) {
        process.stderr.write(`gold: the runtime's identity is refused: it reports ${JSON.stringify(reported)}\n`);
        return 2;
    }
    const recorder = recordingPort(createNer({ endpoint: { socketPath: options.socket }, runtime: options.runtime, timeoutMs: REQUEST_TIMEOUT_MS }));
    const deps: Parameters<typeof maskDetailed>[1] = {
        keys: TEST_KEYS,
        ner: recorder.port,
        windowPlan: WINDOW_PLAN, rootGeneration: 0,
        random: (n: number) => new Uint8Array(n).fill(1),
        findNames: (port: NerPort, text: string, signal: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, signal),
    };
    let stamp: unknown = null;
    const measure = async (c: GoldCase): Promise<Measured> => {
        recorder.take();
        const x = await maskDetailed(c.text, deps, new AbortController().signal);
        stamp ??= x.result.maskedBy;
        return { masking: { masked: x.result.masked, spans: x.spans }, ...recorder.take() };
    };
    let sets: readonly GoldSet[];
    let apart: readonly string[];
    try {
        sets = options.sets.length === 0 ? GOLD_SETS : options.sets.map(goldSet);
        apart = leftOut();
    } catch (error) {
        process.stderr.write(`gold: ${(error as Error).message}\n`);
        return 2;
    }
    const reports: GoldReport[] = [];
    let exit: 0 | 1 = 0;
    for (const set of sets) {
        if (apart.includes(set.cases)) {
            process.stdout.write(`gold set ${set.name}: not run, a private dataset this repository does not hold (tools/privateDatasets.txt)\n`);
            continue;
        }
        const files = readSetOrRefusal(set);
        if ('refused' in files) {
            process.stderr.write(`gold: ${set.name}: ${files.refused}\n`);
            return 2;
        }
        const identity = {
            runtime: reported,
            node: process.version,
            unicode: process.versions.unicode,
            cases: sha256(files.casesBytes),
            pinned: files.pinnedBytes === null ? null : sha256(files.pinnedBytes),
        };
        const result = await runGold({ raw: files.raw, pinnedRaw: files.pinnedRaw, record: options.record !== null, set }, measure,
            identity, () => performance.now());
        if (result.exitCode === 2) {
            process.stderr.write(`gold: ${set.name}: ${result.error}\n`);
            return 2;
        }
        const report = { ...result.report, identity: { ...identity, maskedBy: stamp } };
        reports.push(report);
        if (options.record !== null && result.recorded !== null) {
            writeFileSync(join(options.record, basename(set.pinned)), pinnedText(files.raw as GoldCase[], result.recorded));
        }
        const t = report.classes.total;
        const named = report.changed.slice(0, 20).map((c) => c.id).join(', ') + (report.changed.length > 20 ? `, and ${report.changed.length - 20} more` : '');
        process.stdout.write(`gold set ${set.name}: ${report.cases} cases, ${report.unchanged} unchanged, ${report.changed.length} changed`
            + `${report.changed.length > 0 ? ` (${named})` : ''}; ${t.entities} entities, ${t.clear} in clear, `
            + `${t.partial} partial; ${t.controlsMasked} of ${t.controls} controls masked; ${(report.durationMs / 1000).toFixed(1)} s\n`);
        if (result.exitCode === 1) exit = 1;
    }
    writeFileSync(options.report, JSON.stringify({ schema: REPORT_SCHEMA, sets: reports }, null, 1) + '\n');
    return exit;
}

process.exitCode = await main();
