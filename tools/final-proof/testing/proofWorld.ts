// TEST MATERIAL ONLY. The final proof's program run whole on the doubles, as its lessons run it (run.test.ts, runPython.test.ts): a corpus
// of one invented project laid out as its procedure lays one out, a question of it frozen in its file, OpenAI's double behind the proof's
// relay answering as the suites do (tools/product/testing/modelAnswers.ts), the NER's double and the judge's on sockets, and the product
// turned on by ./tools/up on a database of the lesson's own, made and taken away as the product's lesson does it.

import type { TestContext } from 'node:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openaiDouble } from '../../../packages/model-client/src/testing/openaiDouble.ts';
import { DATABASE_NAME_VARIABLE } from '../../product/database.ts';
import { DELIVERED_ROLES, clusterLock, createScratchDatabase, maintenanceUrl } from '../../../services/core/src/repositories/testing/scratchDatabase.ts';
import { judgeDouble } from '../../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import { MASKER_ENV } from '../../../services/masker/src/server/compose.ts';
import { judgeOnSocket } from '../../product/testing/judgeSocket.ts';
import { MODELS, RELEASE, answersOf } from '../../product/testing/modelAnswers.ts';
import { nerOnSocket } from '../../product/testing/nerSocket.ts';
import { takeDown } from '../../product/testing/productDatabase.ts';
import type { ClientName } from '../clients.ts';
import type { ProofQuestion } from '../questions.ts';
import type { ToRead } from '../readings.ts';
import { again, prove, type Counted, type ProofOptions } from '../run.ts';

export const PERSON = 'Wendeline Okkerby';
export const ORG = 'Halvercombe Lettings';
export const AMOUNT = '£1,250';
export const DATE = '3 March 2025';
const PAGE = `${PERSON} signed the lease of the TEST boathouse for ${AMOUNT} with ${ORG} on ${DATE}.`;

export const QUESTION: ProofQuestion = {
    id: 'TESTP-1', project: 'TESTP', text: `Who signed the ${AMOUNT} lease with ${ORG}, and on what date?`, asks: ['who', 'when'],
    names: [{ name: ORG, kind: 'public', type: 'ORGANIZATION' }], amounts: [AMOUNT], mark: { name: ORG, kind: 'public' },
    expect: [{ value: PERSON, kind: 'person', forms: [], document: 'TESTP-d1', line: 2 }, { value: DATE, kind: 'date', forms: ['2025-03-03'], document: 'TESTP-d1', line: 2 }],
    documents: ['TESTP-d1'],
};

/** The corpus of one project, one document of one page, its true mentions, laid out in `dir` as the procedure lays one out. */
function corpusIn(dir: string): void {
    mkdirSync(join(dir, 'views', 'TESTP'), { recursive: true });
    mkdirSync(join(dir, 'truth', 'A'), { recursive: true });
    writeFileSync(join(dir, 'SPLIT.json'), JSON.stringify({ dev: ['TESTP'] }));
    writeFileSync(join(dir, 'units.json'), JSON.stringify({ G1: { TESTP: {} } }));
    writeFileSync(join(dir, 'views', 'TESTP', 'TESTP-d1.view.txt'), `    1| === page 1 ===\n    2| ${PAGE}\n`);
    writeFileSync(join(dir, 'views', 'TESTP', 'TESTP-d1.map.json'), JSON.stringify([{ line: 1, page: '1', start: null, end: null }, { line: 2, page: '1', start: 0, end: PAGE.length }]));
    const mention = (surface: string, kind: string, entity: string) => JSON.stringify({ project: 'TESTP', doc: 'TESTP-d1', page: 1, start: PAGE.indexOf(surface), end: PAGE.indexOf(surface) + surface.length, entity, kind, question: false });
    writeFileSync(join(dir, 'truth', 'A', 'TESTP.mentions.jsonl'), `${mention(PERSON, 'PERSON', 'e1')}\n${mention(ORG, 'ORGANIZATION', 'e2')}\n`);
}

/** The proof run whole on the doubles, by `clients`: its counts, its records' folder and its options, its database kept till the lesson ends. */
export async function provenOnDoubles(t: TestContext, clients: readonly ClientName[], python: string | null = null) {
    const rolesHeld = await clusterLock(DELIVERED_ROLES, 'beside');
    const scratch = await createScratchDatabase({ install: false });
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'gb-proof-')));
    chmodSync(root, 0o700);
    t.after(async () => {
        await takeDown(scratch);
        await rolesHeld();
        rmSync(root, { recursive: true, force: true });
    });
    corpusIn(join(root, 'corpus'));
    writeFileSync(join(root, 'questions.json'), JSON.stringify({ questions: [QUESTION] }));
    const key = join(root, 'models-key');
    writeFileSync(key, 'TEST-proof-Rf3Kq8Wm2Zx6Nb4Tc7Yd1Vh5Lj9Ps0Gu\n', { mode: 0o600 });
    const double = await openaiDouble(answersOf(`Bearer ${readFileSync(key, 'utf8').trim()}`));
    t.after(() => double.close());
    for (const runtime of ['ner', 'judge']) mkdirSync(join(root, runtime), { mode: 0o700 });
    const ner = await nerOnSocket(join(root, 'ner', 's'), nerDouble({ names: [{ surface: PERSON, category: 'person' }, { surface: ORG, category: 'organization' }] }));
    const judge = await judgeOnSocket(join(root, 'judge', 's'), judgeDouble());
    t.after(async () => { await ner.close(); await judge.close(); });
    const out = join(root, 'out');
    const options: ProofOptions = {
        corpus: join(root, 'corpus'), questions: join(root, 'questions.json'), out, folder: join(root, 'product'),
        models: {
            OPENAI_API_KEY_FILE: key, GENESYSBRAIN_MODEL_EXTRACTION: MODELS.extraction, GENESYSBRAIN_MODEL_BRIEF: MODELS.brief, GENESYSBRAIN_MODEL_SCHEMA: MODELS.schema,
            GENESYSBRAIN_MODEL_ANSWER: MODELS.answer, GENESYSBRAIN_MODEL_REASON: MODELS.reason, GENESYSBRAIN_EMBEDDING_MODEL: 'text-embedding-3-large',
        },
        release: {
            GENESYSBRAIN_RELEASE_DESTINATION: RELEASE.destination, GENESYSBRAIN_RELEASE_MODEL: RELEASE.model, GENESYSBRAIN_RELEASE_CACHE: 'none_declared',
            GENESYSBRAIN_RELEASE_RETENTION_DAYS: '0', [MASKER_ENV.releaseKeyFile]: key,
        },
        upstream: double.url,
        up: {
            DATABASE_URL: maintenanceUrl(), [DATABASE_NAME_VARIABLE]: scratch.name, ...(process.env.GENESYSBRAIN_PSQL === undefined ? {} : { GENESYSBRAIN_PSQL: process.env.GENESYSBRAIN_PSQL }),
            [MASKER_ENV.nerSocket]: join(root, 'ner', 's'), [MASKER_ENV.nerRuntime]: ner.runtime, [MASKER_ENV.judgeSocket]: join(root, 'judge', 's'), [MASKER_ENV.judgeRuntime]: judge.fingerprint,
        },
        python, clients, stagesMs: 120_000,
    };
    await prove(options);
    // The doubles answer the question with its values: each one standing in an answer is read as given, as their reader reads it.
    const toRead = join(out, 'to-read.jsonl');
    const items = existsSync(toRead) ? readFileSync(toRead, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as ToRead) : [];
    writeFileSync(join(out, 'readings.jsonl'), items.map((item) => JSON.stringify({ key: item.key, verdict: 'given' })).join('\n') + '\n');
    again(options);
    const records = (name: string) => readFileSync(join(out, name), 'utf8');
    const cells = JSON.parse(records('counts.json')) as Counted[];
    return { cells, out, records, double, options, items };
}
