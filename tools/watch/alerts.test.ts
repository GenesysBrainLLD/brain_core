// The alerts' mail (alerts.ts, smtp.ts), on a mail server of the suite's own (testing/smtpDouble.ts), never a provider's: a round's changes in
// one message, through STARTTLS and only then AUTH PLAIN, the server's certificate verified, its text each change's part, state, value and
// bound; each recipient owed its own changes, a mail at most every 10 minutes from the last the server answered for it, a failed one tried
// at the next round; and an installation that names no mail server sends nothing, its changes on their lines alone.
//
// @lesson -- red where credentials go before the channel is encrypted, a mail goes with no mail server named, a message carries anything but
// the watch's checks, a refusal is taken for a mail sent, a credentials' file of another form is read, mail-test does not mail at once; where
// one refused recipient stops the others, one refused for now is not tried again alone at the next round or one refused for good is, a
// line says an address; where a failed mail's changes are lost or wait 10 minutes, more than the newest 200 are kept or the older go unsaid,
// a mail goes within 10 minutes of the last that went, a flapping check mails its return, or a prune's alert or return is not mailed.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SettingRefused } from '../../packages/masker-wire/src/settingFiles.ts';
import { ALERT_NAMES, GUIDE, MAIL_CHANGES_MOST, alertSettingsOf, mailOf, mailTell } from './alerts.ts';
import { round, tellOf } from './main.ts';
import { watchSettingsOf } from './settings.ts';
import { MailRefused, messageOf, sendMail, type Sent } from './smtp.ts';
import { DEFAULT_BOUNDS, Watcher, evaluate, type Change, type Check, type Readings } from './states.ts';
import { smtpDouble, type Received } from './testing/smtpDouble.ts';

const CHANGES: Change[] = [
    { kind: 'alert', since: '2026-12-18T12:00:00.000Z', check: { key: 'copies.whole', part: 'copies', ok: false, value: 'failed at 2026-12-18T11:59:00.000Z: store 503', bound: 'one done within 26 h' } },
    { kind: 'recovered', since: '2026-12-18T11:00:00.000Z', check: { key: 'host.gpu.0.temperature', part: 'host', ok: true, value: '61 °C', bound: '85 °C at most' } },
];

const START = Date.parse('2026-12-18T12:00:00.000Z');
const minute = (n: number): number => START + n * 60_000;
/** An alert of a lesson's own, the nth minute from START's. */
const changeAt = (n: number): Change => ({ kind: 'alert', since: new Date(minute(n)).toISOString(), check: { key: `TEST.${n}`, part: 'TEST', ok: false, value: `${n} TEST`, bound: 'TEST' } });
/** A mail every recipient of which the server took. */
const sent = (queued = 'TEST-queued'): Sent => ({ queued, refused: [], deferred: [] });

function folder(): { dir: string; credentials: string } {
    const dir = mkdtempSync(join(tmpdir(), 'gb-alerts-'));
    const credentials = join(dir, 'credentials');
    writeFileSync(credentials, 'username=TEST-user\npassword=TEST-pass word=\n');
    chmodSync(credentials, 0o600);
    return { dir, credentials };
}

/** A message's text as the mail's reader reads it: its body's base64 decoded, its lines ended by LF. */
const textOf = (mail: Received | undefined): string =>
    Buffer.from((mail?.data ?? '').split('\r\n\r\n')[1]?.replace(/\r\n/g, '') ?? '', 'base64').toString('utf8').replace(/\r\n/g, '\n');

/** A lesson's alerts' settings: its mails to a sender of its own, or, given the suite's server's port and authority, to that server. */
const SETTINGS = { host: '127.0.0.1', port: 587, security: 'starttls', from: 'watch@installation.test', to: ['owner@installation.test'] } as const;

test('@lesson a round\'s changes in one mail, through STARTTLS and then AUTH PLAIN, the server verified; its text the checks and the guide', async () => {
    const server = await smtpDouble({ credentials: { username: 'TEST-user', password: 'TEST-pass word=' } });
    const { dir, credentials } = folder();
    const caFile = join(dir, 'ca.pem');
    writeFileSync(caFile, server.ca);
    try {
        const settings = alertSettingsOf({
            [ALERT_NAMES.host]: '127.0.0.1', [ALERT_NAMES.port]: String(server.port), [ALERT_NAMES.credentials]: credentials, [ALERT_NAMES.ca]: caFile,
            [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test, second@installation.test',
        });
        assert.ok(settings !== null);
        assert.equal(settings.security, 'starttls', 'the submission port\'s default');
        const said: Array<Record<string, unknown>> = [];
        await mailTell('TEST-installation', settings, (fields) => said.push(fields))(CHANGES, Date.now());
        assert.deepEqual(said, [{ changes: 2, recipients: 2, queued: 'Ok queued as TEST-0001' }], 'the server\'s answer, no address, no credential');
        assert.deepEqual(server.sessions.map((s) => [s.encrypted, s.authBeforeTls]), [[true, false]]);
        assert.deepEqual(server.sessions[0]?.commands, ['EHLO', 'STARTTLS', 'EHLO', 'AUTH', 'MAIL', 'RCPT', 'RCPT', 'DATA', 'QUIT']);
        const [mail] = server.received;
        assert.deepEqual([mail?.from, mail?.to, mail?.user], ['watch@installation.test', ['owner@installation.test', 'second@installation.test'], 'TEST-user']);
        const [head, body] = (mail?.data ?? '').split('\r\n\r\n') as [string, string];
        assert.match(head, /^From: watch@installation\.test\r\nTo: owner@installation\.test, second@installation\.test\r\nSubject: \[TEST-installation\] ALERT copies\.whole and 1 more\r\n/);
        assert.match(head, /\r\nContent-Type: text\/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\nAuto-Submitted: auto-generated$/);
        assert.equal(/[^\x20-\x7e\r\n]/.test(head), false, 'headers in ASCII');
        const text = Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8').replace(/\r\n/g, '\n');
        assert.equal(text, mailOf('TEST-installation', CHANGES).text);
        assert.equal(text, [
            'TEST-installation: 2 changes of the watch.', '',
            'ALERT copies.whole', '  part:  copies', '  state: past its bound since 2026-12-18T12:00:00.000Z', '  value: failed at 2026-12-18T11:59:00.000Z: store 503', '  bound: one done within 26 h', '',
            'RECOVERED host.gpu.0.temperature', '  part:  host', '  state: within its bound again, past it since 2026-12-18T11:00:00.000Z', '  value: 61 °C', '  bound: 85 °C at most', '',
            `What each alert means and what to do: ${GUIDE}.`,
        ].join('\n'));
    } finally {
        await server.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson a server that offers no encryption is sent nothing, no credential; one whose certificate is not verified neither; credentials refused are its code, no mail', async () => {
    const { dir, credentials } = folder();
    const settings = (port: number, extra: Record<string, string> = {}) => alertSettingsOf({
        [ALERT_NAMES.host]: '127.0.0.1', [ALERT_NAMES.port]: String(port), [ALERT_NAMES.credentials]: credentials,
        [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test', ...extra,
    }) as NonNullable<ReturnType<typeof alertSettingsOf>>;
    const clear = await smtpDouble({ starttls: false });
    const wrong = await smtpDouble({ credentials: { username: 'TEST-user', password: 'another' } });
    try {
        await assert.rejects(sendMail({ ...settings(clear.port), subject: 's', text: 't' }), (e: unknown) => e instanceof MailRefused && /no STARTTLS/.test(e.message));
        assert.deepEqual(clear.sessions[0]?.commands, ['EHLO'], 'nothing after the server said it offers no encryption');
        assert.deepEqual(clear.received, []);
        // The platform's roots know no authority of the suite's: the handshake fails, no credential sent.
        await assert.rejects(sendMail({ ...settings(wrong.port), subject: 's', text: 't' }));
        assert.deepEqual(wrong.sessions[0]?.commands, ['EHLO', 'STARTTLS']);
        const caFile = join(dir, 'ca.pem');
        writeFileSync(caFile, wrong.ca);
        await assert.rejects(sendMail({ ...settings(wrong.port, { [ALERT_NAMES.ca]: caFile }), subject: 's', text: 't' }), (e: unknown) => e instanceof MailRefused && e.code === 535);
        assert.deepEqual(wrong.received, []);
    } finally {
        await clear.close();
        await wrong.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson an installation that names no mail server sends nothing: its tell mails no one, and its settings ask for nothing else', async () => {
    const server = await smtpDouble();
    try {
        assert.equal(alertSettingsOf({}), null);
        assert.equal(alertSettingsOf({ [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test' }), null, 'addresses without a server: none');
        const lines: string[] = [];
        const write = process.stdout.write.bind(process.stdout);
        process.stdout.write = ((chunk: string) => { lines.push(String(chunk)); return true; }) as typeof process.stdout.write;
        let tell;
        try {
            tell = tellOf({}, 'TEST-installation');
        } finally {
            process.stdout.write = write;
        }
        await tell(CHANGES, Date.now());
        assert.deepEqual(server.sessions, [], 'no connection to any server');
        assert.deepEqual(lines.map((l) => JSON.parse(l).event), ['alerts_off']);
    } finally {
        await server.close();
    }
});

test('the settings are refused by their names: a sender or recipient of another form, a port, a security, a credentials\' file another may read or of another form', () => {
    const { dir, credentials } = folder();
    try {
        const base = { [ALERT_NAMES.host]: 'mail.installation.test', [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test' };
        const name = (env: Record<string, string>) => { try { alertSettingsOf(env); return null; } catch (e) { return e instanceof SettingRefused ? e.setting : String(e); } };
        assert.equal(name(base), null);
        assert.equal(alertSettingsOf({ ...base, [ALERT_NAMES.port]: '465' })?.security, 'tls');
        assert.equal(name({ ...base, [ALERT_NAMES.to]: 'owner@installation.test\r\nBcc: x@y.test' }), ALERT_NAMES.to);
        assert.equal(name({ ...base, [ALERT_NAMES.from]: 'Watch <watch@installation.test>' }), ALERT_NAMES.from);
        assert.equal(name({ ...base, [ALERT_NAMES.port]: '0' }), ALERT_NAMES.port);
        assert.equal(name({ ...base, [ALERT_NAMES.security]: 'none' }), ALERT_NAMES.security);
        chmodSync(credentials, 0o644);
        assert.equal(name({ ...base, [ALERT_NAMES.credentials]: credentials }), ALERT_NAMES.credentials);
        chmodSync(credentials, 0o600);
        writeFileSync(credentials, 'username=only\n');
        assert.equal(name({ ...base, [ALERT_NAMES.credentials]: credentials }), ALERT_NAMES.credentials);
        assert.throws(() => messageOf({ from: 'watch@installation.test', to: ['a@b.test\r\nX: y'], subject: 's', text: 't' }, new Date()));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson each alert setting refused by its own reason at its edges; a blank server named none; the settings exactly what was named', () => {
    const { dir, credentials } = folder();
    try {
        const base = { [ALERT_NAMES.host]: 'mail.installation.test', [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test' };
        const reason = (env: Record<string, string>): string | null => {
            try { alertSettingsOf(env); return null; } catch (e) { return e instanceof SettingRefused ? `${e.setting} ${e.reason}` : String(e); }
        };
        assert.equal(alertSettingsOf({ ...base, [ALERT_NAMES.host]: '  ' }), null, 'a blank server is none');
        assert.deepEqual(alertSettingsOf(base), { host: 'mail.installation.test', port: 587, security: 'starttls', from: 'watch@installation.test', to: ['owner@installation.test'] });
        assert.equal(alertSettingsOf({ ...base, [ALERT_NAMES.host]: '::1' })?.host, '::1');
        for (const host of ['mail_server.test', 'm'.repeat(254)]) assert.equal(reason({ ...base, [ALERT_NAMES.host]: host }), `${ALERT_NAMES.host} malformed`);
        for (const port of ['1', '65535']) assert.equal(alertSettingsOf({ ...base, [ALERT_NAMES.port]: port })?.port, Number(port));
        for (const port of ['65536', '0x1F', '1e3']) assert.equal(reason({ ...base, [ALERT_NAMES.port]: port }), `${ALERT_NAMES.port} malformed`);
        assert.equal(reason({ ...base, [ALERT_NAMES.from]: '' }), `${ALERT_NAMES.from} missing`);
        assert.equal(reason({ ...base, [ALERT_NAMES.from]: 'watch' }), `${ALERT_NAMES.from} malformed`);
        const { [ALERT_NAMES.to]: _to, ...noRecipient } = base;
        assert.equal(reason(noRecipient), `${ALERT_NAMES.to} missing`);
        assert.equal(reason({ ...base, [ALERT_NAMES.to]: ' , ' }), `${ALERT_NAMES.to} missing`);
        const many = (n: number): string => Array.from({ length: n }, (_, i) => `owner${i}@installation.test`).join(',');
        assert.equal(alertSettingsOf({ ...base, [ALERT_NAMES.to]: many(10) })?.to.length, 10);
        assert.equal(reason({ ...base, [ALERT_NAMES.to]: many(11) }), `${ALERT_NAMES.to} malformed`);
        assert.deepEqual(alertSettingsOf({ ...base, [ALERT_NAMES.to]: `${many(10)},owner0@installation.test` })?.to, many(10).split(','), 'each recipient once, so ten');
        assert.equal(reason({ ...base, [ALERT_NAMES.to]: 'owner@installation.test,nobody' }), `${ALERT_NAMES.to} malformed`);
        assert.equal(reason({ ...base, [ALERT_NAMES.credentials]: join(dir, 'none') }), `${ALERT_NAMES.credentials} unreadable`);
        assert.equal(reason({ ...base, [ALERT_NAMES.ca]: join(dir, 'none') }), `${ALERT_NAMES.ca} unreadable`);
        for (const text of ['username=\npassword=x\n', 'username=x\npassword=\n', 'password=x\n', 'username=a\npassword=b\nother=c\n', 'username=a\npassword=b\npasswordX\n']) {
            writeFileSync(credentials, text);
            assert.equal(reason({ ...base, [ALERT_NAMES.credentials]: credentials }), `${ALERT_NAMES.credentials} malformed`, JSON.stringify(text));
        }
        writeFileSync(credentials, 'username=TEST-user\npassword=TEST=pass\n');
        writeFileSync(join(dir, 'ca'), 'TEST authority\n');
        assert.deepEqual(alertSettingsOf({ ...base, [ALERT_NAMES.credentials]: credentials, [ALERT_NAMES.ca]: join(dir, 'ca') }), { host: 'mail.installation.test', port: 587,
            security: 'starttls', from: 'watch@installation.test', to: ['owner@installation.test'], username: 'TEST-user', password: 'TEST=pass', ca: 'TEST authority\n' });
        // One change: its subject alone, its text in the singular.
        const one = mailOf('genesysbrain', [CHANGES[0]!]);
        assert.equal(one.subject, '[genesysbrain] ALERT copies.whole');
        assert.match(one.text, /^genesysbrain: 1 change of the watch\.$/m);
        assert.equal(mailOf('genesysbrain', CHANGES).subject, '[genesysbrain] ALERT copies.whole and 1 more');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson a credentials\' file is refused unless its two lines are its username and its password: another name for either, or a line of another form before them', () => {
    const { dir, credentials } = folder();
    try {
        const env = { [ALERT_NAMES.host]: 'mail.installation.test', [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test', [ALERT_NAMES.credentials]: credentials };
        for (const text of ['username=TEST-user\npasswd=TEST-pass\n', 'user=TEST-user\npassword=TEST-pass\n', 'passwordX\nusername=TEST-user\npassword=TEST-pass\n']) {
            writeFileSync(credentials, text);
            assert.throws(() => alertSettingsOf(env), (e: unknown) => e instanceof SettingRefused && `${e.setting} ${e.reason}` === `${ALERT_NAMES.credentials} malformed`, JSON.stringify(text));
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson an installation that names a mail server says its alerts on, by its port, security and count of recipients, and its tell mails each round\'s changes', async () => {
    const server = await smtpDouble({ credentials: { username: 'TEST-user', password: 'TEST-pass word=' } });
    const { dir, credentials } = folder();
    const caFile = join(dir, 'ca.pem');
    writeFileSync(caFile, server.ca);
    try {
        const env = {
            [ALERT_NAMES.host]: '127.0.0.1', [ALERT_NAMES.port]: String(server.port), [ALERT_NAMES.credentials]: credentials, [ALERT_NAMES.ca]: caFile,
            [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test, second@installation.test',
        };
        const lines: string[] = [];
        const write = process.stdout.write.bind(process.stdout);
        // The watch's own lines alone are taken: what the test runner sends the same way while the mail goes passes on to it.
        process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
            if (typeof chunk === 'string' && chunk.startsWith('{"severity":')) { lines.push(chunk); return true; }
            return (write as (...args: unknown[]) => boolean)(chunk, ...rest);
        }) as typeof process.stdout.write;
        try {
            await tellOf(env, 'TEST-installation')(CHANGES, Date.now());
        } finally {
            process.stdout.write = write;
        }
        assert.deepEqual(lines.flatMap((l) => { try { return [JSON.parse(l) as Record<string, unknown>]; } catch { return []; } }), [
            { severity: 'INFO', event: 'alerts_on', port: server.port, security: 'starttls', recipients: 2 },
            { severity: 'INFO', event: 'alerts_mailed', changes: 2, recipients: 2, queued: 'Ok queued as TEST-0001' },
        ], 'its port, its security, how many it mails and the server\'s answer: no address, no credential');
        assert.equal(server.received.length, 1);
        assert.match(server.received[0]?.data ?? '', /\r\nSubject: \[TEST-installation\] ALERT copies\.whole and 1 more\r\n/);
    } finally {
        await server.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson mail-test sends one mail through the alerts\' settings and exits 0; with no mail server named it is refused by that setting\'s name, nothing sent', async () => {
    const server = await smtpDouble({ credentials: { username: 'TEST-user', password: 'TEST-pass word=' } });
    const { dir, credentials } = folder();
    const caFile = join(dir, 'ca.pem');
    writeFileSync(caFile, server.ca);
    const databaseUrl = join(dir, 'database-url');
    writeFileSync(databaseUrl, 'postgresql://watch@127.0.0.1:1/genesysbrain\n');
    chmodSync(databaseUrl, 0o600);
    const mailTest = (env: Record<string, string>): Promise<[number | null, unknown[]]> => new Promise((resolve) => {
        const child = spawn(process.execPath, [join(import.meta.dirname, 'main.ts'), 'mail-test'], {
            env: { PATH: process.env['PATH'], TZ: 'UTC', GENESYSBRAIN_WATCH_INSTALLATION: 'TEST-installation', GENESYSBRAIN_WATCH_DATABASE_URL_FILE: databaseUrl, ...env },
            stdio: ['ignore', 'pipe', 'ignore'],
        });
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
        child.on('close', (code) => resolve([code, out.split('\n').filter(Boolean).map((line) => JSON.parse(line))]));
    });
    try {
        assert.deepEqual(await mailTest({}), [1, [{ severity: 'ERROR', event: 'watch_failed', why: `the setting ${ALERT_NAMES.host} is refused: missing` }]]);
        assert.deepEqual(server.sessions, [], 'nothing sent');
        assert.deepEqual(await mailTest({
            [ALERT_NAMES.host]: '127.0.0.1', [ALERT_NAMES.port]: String(server.port), [ALERT_NAMES.credentials]: credentials, [ALERT_NAMES.ca]: caFile,
            [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test',
        }), [0, [{ severity: 'INFO', event: 'alerts_mailed', changes: 1, recipients: 1, queued: 'Ok queued as TEST-0001' }]]);
        assert.equal(server.received.length, 1);
        assert.match(server.received[0]?.data ?? '', /\r\nSubject: \[TEST-installation\] RECOVERED watch\.mail\r\n/);
    } finally {
        await server.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson a mail the server refuses is not lost: the alerts it held go in the next round\'s mail, a round of none; then none kept, none sent; a tell made again holds none of them', { timeout: 30_000 }, async () => {
    const server = await smtpDouble({ credentials: { username: 'TEST-user', password: 'TEST-pass word=' }, refusing: 1 });
    const { dir, credentials } = folder();
    const caFile = join(dir, 'ca.pem');
    writeFileSync(caFile, server.ca);
    // The database a server of the lesson's own that ends each connection at once: past its bound from the first round on any host.
    const database = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => database.listen(0, '127.0.0.1', resolve));
    const databaseUrl = join(dir, 'database-url');
    writeFileSync(databaseUrl, `postgresql://watch@127.0.0.1:${(database.address() as AddressInfo).port}/genesysbrain\n`);
    chmodSync(databaseUrl, 0o600);
    const env = {
        [ALERT_NAMES.host]: '127.0.0.1', [ALERT_NAMES.port]: String(server.port), [ALERT_NAMES.credentials]: credentials, [ALERT_NAMES.ca]: caFile,
        [ALERT_NAMES.from]: 'watch@installation.test', [ALERT_NAMES.to]: 'owner@installation.test',
        GENESYSBRAIN_WATCH_INSTALLATION: 'TEST-installation', GENESYSBRAIN_WATCH_DATABASE_URL_FILE: databaseUrl, GENESYSBRAIN_WATCH_GPU: 'off',
        GENESYSBRAIN_WATCH_ROUNDS: '1', GENESYSBRAIN_WATCH_MEMORY_FREE_LEAST_PERCENT: '0',
    };
    const settings = watchSettingsOf(env);
    const watcher = new Watcher(settings.bounds);
    const at = (n: number) => () => minute(n);
    const lines: Array<Record<string, unknown>> = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
        if (typeof chunk === 'string' && chunk.startsWith('{"severity":')) { lines.push(JSON.parse(chunk) as Record<string, unknown>); return true; }
        return (write as (...args: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write;
    const events = () => lines.splice(0).map((l) => l['event']);
    let alerts: Change[] = [];
    try {
        const tell = tellOf(env, 'TEST-installation');
        events();
        await round(settings, watcher, tell, at(0));
        alerts = lines.filter((l) => l['event'] === 'watch_alert').map((l) => ({ kind: 'alert', since: String(l['since']),
            check: { key: String(l['key']), part: String(l['part']), ok: false, value: String(l['value']), bound: String(l['bound']) } }));
        assert.match(String(lines.find((l) => l['event'] === 'watch_tell_failed')?.['why']), /^the message: 451 /);
        assert.deepEqual(events(), [...alerts.map(() => 'watch_alert'), 'watch_tell_failed']);
        assert.deepEqual(server.received, [], 'the first mail refused');
        // A tell made again, as when the watch starts again: its first mail holds its own change alone, none of what the first one keeps.
        await tellOf(env, 'TEST-installation')(CHANGES.slice(1), minute(0));
        assert.deepEqual(events(), ['alerts_on', 'alerts_mailed']);
        await round(settings, watcher, tell, at(1));
        assert.deepEqual(lines.splice(0), [{ severity: 'INFO', event: 'alerts_mailed', changes: alerts.length, recipients: 1, queued: 'Ok queued as TEST-0001' }]);
        await round(settings, watcher, tell, at(2));
        assert.deepEqual(events(), [], 'nothing kept: no mail');
    } finally {
        process.stdout.write = write;
        await server.close();
        await new Promise((resolve) => database.close(resolve));
        rmSync(dir, { recursive: true, force: true });
    }
    assert.ok(alerts.some((c) => c.check.key === 'database.health' && c.since === '2026-12-18T12:00:00.000Z'), JSON.stringify(alerts));
    assert.deepEqual([server.sessions.length, server.received.length], [3, 2]);
    assert.equal(textOf(server.received[0]), mailOf('TEST-installation', CHANGES.slice(1)).text, 'the tell made again: its own change alone');
    assert.equal(textOf(server.received[1]), mailOf('TEST-installation', alerts).text, 'the first round\'s alerts, whole, in the next round\'s mail');
});

test('@lesson the changes kept for the next mail are the newest 200: the mail says how many older ones it leaves out, and its line too; the next mail none', async () => {
    let refusing = true;
    let tried = 0;
    const texts: string[] = [];
    const said: Array<Record<string, unknown>> = [];
    const tell = mailTell('TEST-installation', SETTINGS, (fields) => said.push(fields), async (mail) => {
        tried += 1;
        if (refusing) throw new MailRefused('the message', 451, 'TEST refused for now');
        texts.push(mail.text);
        return sent();
    });
    // Fifty rounds of five changes, a round a minute, a mail tried at each and refused; then a round of none, whose mail goes.
    for (let n = 0; n < 50; n++) await assert.rejects(tell([0, 1, 2, 3, 4].map((i) => changeAt(5 * n + i)), minute(n)), /451 TEST refused/);
    assert.equal(tried, 50, 'a mail tried at each round after one that failed');
    refusing = false;
    await tell([], minute(50));
    assert.equal(MAIL_CHANGES_MOST, 200);
    assert.deepEqual(texts, [mailOf('TEST-installation', Array.from({ length: 200 }, (_, i) => changeAt(50 + i)), 50).text], 'the newest 200, in turn');
    assert.match(texts[0] ?? '', /^TEST-installation: 200 changes of the watch\.\n50 older changes left out, past the newest 200 a mail holds: the watch's lines say each\.\n\nALERT TEST\.50\n/);
    assert.deepEqual(said, [{ changes: 200, recipients: 1, queued: 'TEST-queued', dropped: 50 }]);
    await tell([changeAt(250)], minute(60));
    assert.equal(texts[1], mailOf('TEST-installation', [changeAt(250)]).text, 'the next mail its own change alone, nothing said left out');
    assert.deepEqual(said[1], { changes: 1, recipients: 1, queued: 'TEST-queued' });
    assert.match(mailOf('TEST-installation', [changeAt(0)], 1).text, /^1 older change left out, past/m);
});

test('@lesson a mail that fails is tried again at the next round, with that round\'s changes; the 10 minutes count from the last mail that went, never from a failed try', async () => {
    let now = START;
    const tries: Array<{ minute: number; text: string }> = [];
    const tell = mailTell('TEST-installation', SETTINGS, () => {}, async (mail) => {
        tries.push({ minute: (now - START) / 60_000, text: mail.text });
        if (now < minute(2)) throw new MailRefused('the message', 451, 'TEST refused for now');
        return sent();
    });
    // A change a round, a round a minute: refused at the first two rounds, gone at the third.
    for (let n = 0; n <= 12; n++) {
        now = minute(n);
        const told = tell([changeAt(n)], now);
        if (n < 2) await assert.rejects(told, /451 TEST refused/);
        else await told;
    }
    assert.deepEqual(tries.map((t) => t.minute), [0, 1, 2, 12], 'refused at 0 and at 1, gone at 2; none tried within ten minutes of it');
    assert.equal(tries[2]?.text, mailOf('TEST-installation', [changeAt(0), changeAt(1), changeAt(2)]).text, 'the refused ones\' changes with the round\'s own');
    assert.equal(tries[3]?.text, mailOf('TEST-installation', Array.from({ length: 10 }, (_, i) => changeAt(3 + i))).text, 'the ten rounds\' changes after it');
});

test('@lesson a recipient refused for good is dropped from that mail, one refused for now tried alone at the next round, the one taken mailed; each line counts them, never an address', async () => {
    const [owner, gone, later] = ['owner@installation.test', 'gone@installation.test', 'later@installation.test'];
    const server = await smtpDouble({ recipients: {
        [gone]: [`550 5.1.1 <${gone}>: Recipient address rejected: User unknown`],
        [later]: [`451 4.2.0 <${later}>: Mailbox busy, try again`, '250 Ok'],
    } });
    const said: Array<Record<string, unknown>> = [];
    try {
        const tell = mailTell('TEST-installation', { ...SETTINGS, port: server.port, ca: server.ca, to: [owner, gone, later] }, (fields) => said.push(fields));
        await tell([changeAt(0)], minute(0));
        await tell([changeAt(1)], minute(1));
        await tell([changeAt(2)], minute(2));
        await tell([], minute(10));
        await tell([], minute(11));
        assert.deepEqual(server.received.map((mail) => [mail.to, textOf(mail)]), [
            [[owner], mailOf('TEST-installation', [changeAt(0)]).text],
            [[later], mailOf('TEST-installation', [changeAt(0), changeAt(1)]).text],
            [[owner], mailOf('TEST-installation', [changeAt(1), changeAt(2)]).text],
            [[later], mailOf('TEST-installation', [changeAt(2)]).text],
        ], 'each its own changes: the one taken, the one for now at the next round, each ten minutes after its last');
        assert.deepEqual(server.sessions.map((s) => s.commands.filter((c) => c === 'RCPT').length), [3, 1, 2, 1], 'each mail asks for its own recipients alone');
        assert.deepEqual(said, [
            { changes: 1, recipients: 1, refused: 1, deferred: 1, queued: 'Ok queued as TEST-0001' },
            { changes: 2, recipients: 1, queued: 'Ok queued as TEST-0001' },
            { changes: 2, recipients: 1, refused: 1, queued: 'Ok queued as TEST-0001' },
            { changes: 1, recipients: 1, queued: 'Ok queued as TEST-0001' },
        ]);
        assert.equal(JSON.stringify(said).includes('@'), false, 'no address in any line');
    } finally {
        await server.close();
    }
});

test('@lesson a mail none of whose recipients the server takes fails, counting those refused for good and for now; the one for good asked no more, the one for now at each round until taken', async () => {
    const [gone, later] = ['gone@installation.test', 'later@installation.test'];
    const busy = `452 4.5.3 <${later}>: Too many recipients`;
    const server = await smtpDouble({ recipients: { [gone]: [`550 5.1.1 <${gone}>: Recipient address rejected: User unknown`], [later]: [busy, busy, '250 Ok'] } });
    try {
        const tell = mailTell('TEST-installation', { ...SETTINGS, port: server.port, ca: server.ca, to: [gone, later] }, () => {});
        const refused = (message: string) => (e: unknown) => e instanceof MailRefused && e.message === message;
        await assert.rejects(tell(CHANGES, minute(0)), refused('RCPT TO: 452 no recipient taken: 1 refused for good, 1 for now'));
        await assert.rejects(tell([], minute(1)), refused('RCPT TO: 452 no recipient taken: 0 refused for good, 1 for now'));
        await tell([], minute(2));
        await tell([], minute(3));
        assert.deepEqual(server.received.map((mail) => [mail.to, textOf(mail)]), [[[later], mailOf('TEST-installation', CHANGES).text]]);
        assert.deepEqual(server.sessions.map((s) => [s.commands.filter((c) => c === 'RCPT').length, s.commands.includes('DATA')]), [[2, false], [1, false], [1, true]]);
    } finally {
        await server.close();
    }
});

test('@lesson a prune that fails, then is done again: from the copies\' status through evaluate and the watcher to the mail server, its alert in one mail with another, then its return, each with its key, value and bound', async () => {
    const server = await smtpDouble();
    try {
        const tell = mailTell('TEST-installation', { ...SETTINGS, port: server.port, ca: server.ca }, () => {});
        const watcher = new Watcher(DEFAULT_BOUNDS);
        const at = (n: number): string => new Date(minute(n)).toISOString();
        // The product's database's copies: a whole copy an hour old, its prune failed at the first round and done again at the third; the
        // watch's statement unanswered all along, the other alert.
        const readings = (n: number): Readings => ({
            health: {}, certificates: {}, memory: { bytes: 2 ** 30, free: 2 ** 29 }, volumes: {}, gpus: null, round: { why: 'refused' },
            copies: { database: { status: { series: 'TEST', version: 'TEST', checkedAt: at(n),
                whole: { doneAt: at(-60), bytes: 1, failedAt: null, failure: null, orphans: 0 },
                folder: { doneAt: at(-60), version: 'TEST', failedAt: null, failure: null, orphans: 0 },
                prune: { doneAt: n < 2 ? at(-60) : at(2), failedAt: at(0), failure: 'store_refused', heldBack: false },
                archive: { state: 'archiving', waiting: 0, oldestAt: null }, unprotected: { state: 'measured', since: null, seconds: 0, atLeast: false }, volume: null } } },
        });
        const checks = (n: number): Check[] => evaluate(readings(n), DEFAULT_BOUNDS, minute(n));
        for (let n = 0; n <= 40; n++) await tell(watcher.observe(checks(n), minute(n)), minute(n));
        const check = (n: number, key: string): Check => checks(n).find((c) => c.key === key) as Check;
        const block = (kind: string, c: Check, state: string): string => [`${kind} ${c.key}`, `  part:  ${c.part}`, `  state: ${state}`, `  value: ${c.value}`, `  bound: ${c.bound}`].join('\n');
        const texts = server.received.map(textOf);
        assert.deepEqual([check(1, 'copies.database.prune').ok, check(31, 'copies.database.prune').ok], [false, true]);
        assert.equal(texts.length, 2, 'its alert, then its return thirty rounds within its bound on');
        assert.ok(texts[0]?.includes(block('ALERT', check(1, 'copies.database.prune'), `past its bound since ${at(0)}`)), texts[0]);
        assert.ok(texts[0]?.includes(block('ALERT', check(1, 'database.health'), `past its bound since ${at(0)}`)), 'beside the other alert');
        assert.ok(texts[1]?.includes(block('RECOVERED', check(31, 'copies.database.prune'), `within its bound again, past it since ${at(0)}`)), texts[1]);
    } finally {
        await server.close();
    }
});

const DOWN: Check = { key: 'core.health', part: 'core', ok: false, value: '0 of 1 answer; ECONNREFUSED', bound: 'answers' };
const UP: Check = { ...DOWN, ok: true, value: 'answers' };

test('@lesson a check within its bound one round in three, for a day of rounds: its alert mailed, then its reminder a day after, never a return; an alert all along', async () => {
    const watcher = new Watcher(DEFAULT_BOUNDS);
    const mails: Array<[number, string]> = [];
    const states: string[] = [];
    let now = START;
    const tell = mailTell('TEST-installation', SETTINGS, () => {}, async (mail) => { mails.push([now, mail.subject]); return sent(); });
    for (let n = 0; n <= 24 * 60 + 1; n++) {
        now = START + n * 60_000;
        await tell(watcher.observe([n % 3 === 2 ? UP : DOWN], now), now);
        states.push(watcher.state().map((c) => `${c.ok} ${c.alert} ${c.since}`).join());
    }
    assert.deepEqual(mails, [[START + 60_000, '[TEST-installation] ALERT core.health'], [START + 60_000 + 24 * 3_600_000, '[TEST-installation] STILL core.health']]);
    // From its alert on, an alert at each round, those within its bound too, past it since its first round.
    const since = new Date(START).toISOString();
    assert.deepEqual([...new Set(states.slice(1))].sort(), [`false true ${since}`, `true true ${since}`]);
});

test('@lesson a check past its bound two rounds, then within it two, in turn for a day, where its return asks two: a mail at most every 10 minutes, each change in the next to go, in turn', async () => {
    const watcher = new Watcher({ ...DEFAULT_BOUNDS, returnRounds: 2 });
    const made: Array<{ at: number; change: Change }> = [];
    const mails: Array<{ at: number; text: string }> = [];
    let now = START;
    const tell = mailTell('TEST-installation', SETTINGS, () => {}, async (mail) => { mails.push({ at: now, text: mail.text }); return sent(); });
    // A day of rounds, then ten within its bound, in which what waits goes.
    for (let n = 0; n < 24 * 60 + 10; n++) {
        now = START + n * 60_000;
        const changes = watcher.observe([n < 24 * 60 && n % 4 < 2 ? DOWN : UP], now);
        made.push(...changes.map((change) => ({ at: now, change })));
        await tell(changes, now);
    }
    assert.deepEqual([made.length, mails.length], [720, 145], 'an alert and its return each four rounds; a mail each ten minutes, the first at once');
    let told = 0;
    for (const [i, mail] of mails.entries()) {
        const after = mail.at - (mails[i - 1]?.at ?? Number.NEGATIVE_INFINITY);
        assert.ok(after >= 600_000, `a mail ${after} ms after the last`);
        const held = made.slice(told, told + Number(/^TEST-installation: (\d+) changes? of the watch\./.exec(mail.text)?.[1]));
        assert.equal(mail.text, mailOf('TEST-installation', held.map((m) => m.change)).text, `the mail at ${new Date(mail.at).toISOString()}`);
        for (const m of held) assert.ok(mail.at - m.at < 600_000, `a change of ${new Date(m.at).toISOString()} mailed at ${new Date(mail.at).toISOString()}`);
        told += held.length;
    }
    assert.equal(told, made.length, 'every change in some mail, once');
});

test('@lesson a check past its bound or within it at random each round, for a day, at the bounds\' defaults: its alert mailed alone, never a return', async () => {
    const watcher = new Watcher(DEFAULT_BOUNDS);
    const subjects: string[] = [];
    const made: string[] = [];
    let seed = 0x9e3779b9;
    const random = (): number => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    const tell = mailTell('TEST-installation', SETTINGS, () => {}, async (mail) => { subjects.push(mail.subject); return sent(); });
    let past = 0;
    for (let n = 0; n < 24 * 60; n++) {
        const down = random() < 0.5;
        past += down ? 1 : 0;
        const changes = watcher.observe([down ? DOWN : UP], START + n * 60_000);
        made.push(...changes.map((c) => c.kind));
        await tell(changes, START + n * 60_000);
    }
    assert.ok(past > 600 && past < 840, `${past} rounds past its bound`);
    assert.deepEqual([made, subjects], [['alert'], ['[TEST-installation] ALERT core.health']]);
});

test('@lesson a mail\'s subject leads with its first alert, else its first reminder, else its first change, whatever came before in it', () => {
    const at = (kind: Change['kind'], key: string): Change => ({ kind, since: '2026-12-18T12:00:00.000Z', check: { key, part: 'TEST', ok: kind === 'recovered', value: 'TEST', bound: 'TEST' } });
    assert.equal(mailOf('X', [at('recovered', 'host.disk.database'), at('reminder', 'copies.archive'), at('alert', 'core.health')]).subject, '[X] ALERT core.health and 2 more');
    assert.equal(mailOf('X', [at('recovered', 'host.disk.database'), at('reminder', 'copies.archive')]).subject, '[X] STILL copies.archive and 1 more');
    assert.equal(mailOf('X', [at('recovered', 'host.disk.database'), at('recovered', 'core.health')]).subject, '[X] RECOVERED host.disk.database and 1 more');
});
