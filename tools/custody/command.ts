// How each of the custody's offline commands runs (restoreMasker.ts, resealMasker.ts): its arguments counted, else its usage on stderr
// and exit 2; its work done, one JSON line on stdout of what the work hands back, exit 0; refused, one JSON line on stderr of the
// refusal's event and words, exit 1. A line holds what the command hands it, never a key, and a refusal's words, whose errors name a
// setting, a member or a path, never a key's bytes.

/** The most characters of a refusal's words a line holds: a prudent bound of our own, fixed in the code, room for a long path and the reason after it. */
export const WHY_MOST_CHARS = 300;

/** Runs a command over this process's arguments: `usage` its name and arguments, `count` how many, `refused` a refusal's event. */
export async function runCommand(usage: string, count: number, refused: string, work: (args: readonly string[]) => Promise<Record<string, unknown>> | Record<string, unknown>): Promise<void> {
    const args = process.argv.slice(2);
    if (args.length !== count) {
        process.stderr.write(`usage: ${usage}\n`);
        process.exit(2);
    }
    try {
        process.stdout.write(`${JSON.stringify({ severity: 'INFO', ...(await work(args)) })}\n`);
    } catch (error) {
        process.stderr.write(`${JSON.stringify({ severity: 'ERROR', event: refused, why: (error as Error).message.slice(0, WHY_MOST_CHARS) })}\n`);
        process.exit(1);
    }
}
