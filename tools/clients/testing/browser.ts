// The person's browser, for the clients' suites: the program the CLI opens an authorization URL with ($BROWSER), standing for a
// person at the provider's login page (tools/clients/testing/provider.ts). It visits the URL with the provider's cookie it kept, logs
// in when the provider asks -- once: the cookie it keeps makes the next flow silent, as a live provider's session does -- and follows
// the provider's redirect to the CLI's loopback, which ends the flow. Each visit is a line of its log, which a suite reads to know
// that a browser opened, and how often. Run by path, never imported: `node browser.ts <url>`, its settings in its environment.
//
// TEST MATERIAL ONLY: the person's password is the suite's TEST secret.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const url = process.argv.at(-1) ?? '';
const jar = process.env.GB_TEST_BROWSER_JAR ?? '';
const log = process.env.GB_TEST_BROWSER_LOG ?? '';
const user = process.env.GB_TEST_BROWSER_USER ?? '';
const password = process.env.GB_TEST_BROWSER_PASSWORD ?? '';

const cookie = () => (jar !== '' && existsSync(jar) ? readFileSync(jar, 'utf8').trim() : '');
const visit = (where: string) => { if (log !== '') appendFileSync(log, `${new URL(where).origin}${new URL(where).pathname}\n`); };

async function main(): Promise<void> {
    visit(url);
    let answer = await fetch(url, { redirect: 'manual', headers: cookie() === '' ? {} : { cookie: cookie() } });
    if (answer.status === 200) {
        const page = await answer.text();
        const authorization = /name="authorization" value="([^"]*)"/.exec(page)?.[1];
        if (authorization === undefined) throw new Error('the provider\'s page holds no login form');
        const login = new URL('/login', url).toString();
        visit(login);
        answer = await fetch(login, {
            method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ authorization, username: user, password }).toString(),
        });
        const set = answer.headers.get('set-cookie');
        if (set !== null && jar !== '') writeFileSync(jar, set.split(';')[0] ?? '', { mode: 0o600 });
    }
    const location = answer.headers.get('location');
    if (answer.status !== 302 || location === null) throw new Error(`the provider answered ${answer.status}, not a redirect`);
    visit(location);
    const callback = await fetch(location, { redirect: 'manual' });
    await callback.text();
}

main().catch((error: unknown) => {
    process.stderr.write(`browser: ${String((error as Error).message ?? error)}\n`);
    process.exitCode = 1;
});
