// `bar-subject`, the operator's bar as a command (services/core/src/operator/barSubject.ts says what it writes, how it knows it held,
// and why): the subject and the operator's name from its arguments, the operator's database credentials from DATABASE_URL; one line
// of JSON on stdout, the report; exit 0 when the bar held, 1 when it did not, 2 for a call it cannot run.

import { connectDatabase } from '../../packages/db/src/index.ts';
import { BAR_COMMAND, barAndVerify, barArguments } from '../../services/core/src/operator/barSubject.ts';
import { invokedAsScript } from '../script.ts';

/** Runs the command on `argv` and `url`, writing its line; its exit code. */
export async function barCommand(argv: readonly string[], url: string | undefined, out: (line: string) => void, err: (line: string) => void): Promise<number> {
    const parsed = barArguments(argv);
    if ('usage' in parsed) {
        err(parsed.usage);
        return 2;
    }
    if (url === undefined || url === '') {
        err(`${BAR_COMMAND}: DATABASE_URL names the operator's database credentials`);
        return 2;
    }
    const database = connectDatabase(url, { max: 1 });
    try {
        const report = await barAndVerify(database.db, parsed.subject, parsed.operator);
        out(JSON.stringify(report));
        return report.holds ? 0 : 1;
    } catch (error) {
        err(`${BAR_COMMAND}: ${error instanceof TypeError ? error.message : (error as Error).name}`);
        return error instanceof TypeError ? 2 : 1;
    } finally {
        await database.close();
    }
}

if (invokedAsScript(import.meta.filename)) {
    process.exit(await barCommand(process.argv.slice(2), process.env.DATABASE_URL,
        (line) => process.stdout.write(`${line}\n`), (line) => process.stderr.write(`${line}\n`)));
}
