// The mail's client (smtp.ts) against servers that say what a lesson scripts, on the loopback: implicit TLS on its own port with the
// authority named, a recipient forwarded, refused for good or for now, a queue's long words cut; no credential to a server not verified or
// that offers no AUTH PLAIN; replies injected before STARTTLS's handshake never read after it; a line that is no reply, a server that
// closes or stays silent, a port that refuses, each a failure of its own, never a wait; the message's headers, its identifier and subject.
//
// @lesson -- red where a credential goes to a server not verified or that did not offer AUTH PLAIN, half of one or in the clear, a reply
// sent before the handshake is taken for one after it, a failure becomes a wait to the bound, a refusal's code or words are lost, say an
// address or take more than their length's time, one refused recipient stops the others or none taken passes for a mail sent, a host named
// is not asked for by its name in the handshake or an address is, a bound is another than its own or its timer outlives the mail, or the
// connection is not ended once the mail is over.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { test } from 'node:test';
import { TLSSocket, createSecureContext, createServer as createTlsServer } from 'node:tls';
import { keyPem, testIdentity } from '../../packages/masker-wire/src/testing/certificates.ts';
import { MailRefused, messageOf, sendMail, type Mail } from './smtp.ts';
import { closedPort } from './testing/closedPort.ts';

const authority = testIdentity({ commonName: 'TEST scripted mail authority' });
const leaf = testIdentity({ commonName: '127.0.0.1', issuer: authority, ipAddress: '127.0.0.1' });
type Answer = string | { readonly starttls: string } | 'close';
/** A server that greets as told and answers each line by the script; `{ starttls }` writes its words, then the handshake. */
async function scripted(greeting: string, answer: (line: string, encrypted: boolean) => Answer, implicitTls = false) {
    const commands: string[] = [];
    const sockets = new Set<Socket>();
    const server = createServer((raw) => {
        sockets.add(raw);
        let socket: Socket = implicitTls ? new TLSSocket(raw, { isServer: true, key: keyPem(leaf), cert: leaf.certificate }) : raw;
        let encrypted = implicitTls;
        let buffer = '';
        let data = false;
        const onData = (chunk: Buffer): void => {
            buffer += chunk.toString('latin1');
            for (let at = buffer.indexOf('\r\n'); at >= 0; at = buffer.indexOf('\r\n')) {
                const line = buffer.slice(0, at);
                buffer = buffer.slice(at + 2);
                if (data) {
                    if (line !== '.') continue;
                    data = false;
                }
                commands.push(line);
                if (line === 'DATA') data = true;
                const said = answer(line, encrypted);
                if (said === 'close') return void socket.end();
                if (typeof said === 'string') { socket.write(said); continue; }
                socket.write(said.starttls);
                raw.removeAllListeners('data');
                socket = new TLSSocket(raw, { isServer: true, key: keyPem(leaf), cert: leaf.certificate });
                encrypted = true;
                socket.on('data', onData);
                socket.on('error', () => raw.destroy());
                return;
            }
        };
        socket.on('data', onData);
        socket.on('error', () => raw.destroy());
        if (greeting !== '') socket.write(greeting);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        port: (server.address() as AddressInfo).port, commands,
        close: () => new Promise<void>((resolve) => { for (const s of sockets) s.destroy(); server.close(() => resolve()); }),
    };
}
const MAIL = { host: '127.0.0.1', from: 'watch@installation.test', to: ['owner@installation.test'], subject: 'TEST', text: 'TEST text', ca: authority.certificate };
const usual = (extra: (line: string, encrypted: boolean) => Answer | null = () => null) => (line: string, encrypted: boolean): Answer => extra(line, encrypted) ?? (
    line.startsWith('EHLO') ? '250-scripted.test\r\n250 AUTH PLAIN\r\n' : line.startsWith('AUTH') ? '235 ok\r\n' : line.startsWith('MAIL') ? '250 ok\r\n'
        : line.startsWith('RCPT') ? '250 ok\r\n' : line === 'DATA' ? '354 go\r\n' : line === '.' ? '250 queued TEST-1\r\n' : line === 'QUIT' ? '221 bye\r\n' : '500 what\r\n');
const refusal = async (mail: Mail): Promise<MailRefused | Error> => sendMail(mail).then(() => new Error('sent'), (e: unknown) => e as Error);

test('@lesson implicit TLS on its own port, the authority named; a recipient forwarded; the queue\'s words cut at 200; EHLO\'s name the one given', async () => {
    const server = await scripted('220 scripted\r\n', usual((line) => line.startsWith('RCPT') ? '251 forwarded\r\n' : line === '.' ? `250 ${'q'.repeat(300)}\r\n` : null), true);
    try {
        const sent = await sendMail({ ...MAIL, port: server.port, security: 'tls', username: 'TEST-user', password: 'TEST-pass' });
        assert.equal(sent.queued, 'q'.repeat(200));
        assert.equal(server.commands[0], 'EHLO genesysbrain-watch');
        assert.ok(server.commands.some((c) => c.startsWith('AUTH PLAIN ')));
        await sendMail({ ...MAIL, port: server.port, security: 'tls', helo: 'watch.installation.test' });
        assert.equal(server.commands.filter((c) => c.startsWith('EHLO')).at(-1), 'EHLO watch.installation.test');
        assert.equal(server.commands.filter((c) => c.startsWith('AUTH')).length, 1, 'no credential where none is named');
        const untrusted = await refusal({ ...MAIL, ca: undefined, port: server.port, security: 'tls' } as Mail);
        assert.match(untrusted.message, /certificate/);
    } finally {
        await server.close();
    }
});

test('@lesson no AUTH PLAIN offered: no credential sent; replies injected before STARTTLS\'s handshake not read after it; a refusal\'s words cut at 120', async () => {
    const login = await scripted('220 scripted\r\n', usual((line) => line.startsWith('EHLO') ? '250-scripted.test\r\n250 AUTH LOGIN\r\n' : null), true);
    const injected = await scripted('220 scripted\r\n', usual((line, encrypted) => {
        if (line === 'STARTTLS') return { starttls: '220 go ahead\r\n250-injected.test\r\n250 AUTH PLAIN\r\n' };
        return line.startsWith('EHLO') ? (encrypted ? '250 scripted.test\r\n' : '250-scripted.test\r\n250 STARTTLS\r\n') : null;
    }));
    const long = await scripted('220 scripted\r\n', usual((line) => line.startsWith('AUTH') ? `535 ${'r'.repeat(300)}\r\n` : null), true);
    try {
        const offered = await refusal({ ...MAIL, port: login.port, security: 'tls', username: 'TEST-user', password: 'TEST-pass' });
        assert.ok(offered instanceof MailRefused);
        assert.deepEqual([offered.name, offered.code, offered.message], ['MailRefused', 0, 'AUTH: 0 the server offers no AUTH PLAIN']);
        assert.equal(login.commands.some((c) => c.startsWith('AUTH')), false);
        const once = injected.commands.length;
        const after = await refusal({ ...MAIL, port: injected.port, security: 'starttls', username: 'TEST-user', password: 'TEST-pass' });
        assert.ok(after instanceof MailRefused && after.code === 0 && /no AUTH PLAIN/.test(after.message), String(after));
        assert.equal(injected.commands.slice(once).some((c) => c.startsWith('AUTH')), false, 'the injected AUTH PLAIN never read');
        const cut = await refusal({ ...MAIL, port: long.port, security: 'tls', username: 'TEST-user', password: 'TEST-pass' });
        assert.ok(cut instanceof MailRefused);
        assert.equal(cut.message, `AUTH: 535 ${'r'.repeat(120)}`);
    } finally {
        await Promise.all([login.close(), injected.close(), long.close()]);
    }
});

test('@lesson a line that is no reply, a server that closes or stays silent, a port that refuses: each its own failure, at once or at the bound', async (t) => {
    const blank = await scripted('\r\n220 scripted\r\n', usual());
    const words = await scripted('hello there\r\n', usual());
    const closing = await scripted('220 scripted\r\n', () => 'close');
    const silent = await scripted('', usual());
    const gone = await closedPort(t);
    try {
        for (const server of [blank, words]) {
            const started = Date.now();
            const e = await refusal({ ...MAIL, port: server.port, security: 'starttls', ms: 5_000 });
            assert.ok(e instanceof MailRefused && e.code === 0 && e.message.startsWith('greeting: 0'), String(e));
            assert.ok(Date.now() - started < 2_000, 'at once, not at the bound');
        }
        const started = Date.now();
        const closed = await refusal({ ...MAIL, port: closing.port, security: 'starttls', ms: 5_000 });
        assert.notEqual(closed.message, 'timeout');
        assert.ok(Date.now() - started < 2_000);
        const quiet = Date.now();
        assert.equal((await refusal({ ...MAIL, port: silent.port, security: 'starttls', ms: 300 })).message, 'timeout');
        assert.ok(Date.now() - quiet < 3_000, 'at the bound the mail names');
        assert.match((await refusal({ ...MAIL, port: gone, security: 'starttls', ms: 5_000 })).message, /ECONNREFUSED/);
    } finally {
        await Promise.all([blank.close(), words.close(), closing.close(), silent.close()]);
    }
});

test('@lesson each recipient asked for in turn: the message goes to those taken, those refused for good and for now answered apart; none taken a refusal that sends no message', async () => {
    const [owner, gone, later] = ['owner@installation.test', 'gone@installation.test', 'later@installation.test'];
    const replies: Readonly<Record<string, string>> = { [gone]: `550 5.1.1 <${gone}>: User unknown\r\n`, [later]: `452 4.5.3 <${later}>: Too many recipients\r\n` };
    const server = await scripted('220 scripted\r\n', usual((line) => replies[/^RCPT TO:<(.*)>$/.exec(line)?.[1] ?? ''] ?? null), true);
    try {
        const sent = await sendMail({ ...MAIL, port: server.port, security: 'tls', to: [owner, gone, later] });
        assert.deepEqual(sent, { queued: 'queued TEST-1', refused: [gone], deferred: [later] });
        assert.deepEqual(server.commands.filter((c) => /^(RCPT|DATA)/.test(c)), [`RCPT TO:<${owner}>`, `RCPT TO:<${gone}>`, `RCPT TO:<${later}>`, 'DATA']);
        const before = server.commands.length;
        const none = await refusal({ ...MAIL, port: server.port, security: 'tls', to: [gone, later] });
        assert.ok(none instanceof MailRefused, String(none));
        assert.deepEqual([none.code, none.message, none.refused], [452, 'RCPT TO: 452 no recipient taken: 1 refused for good, 1 for now', [gone]]);
        assert.deepEqual(server.commands.slice(before).filter((c) => /^(RCPT|DATA)/.test(c)), [`RCPT TO:<${gone}>`, `RCPT TO:<${later}>`], 'no message');
    } finally {
        await server.close();
    }
});

test('@lesson the server\'s words keep no address: a refusal that names the sender or the recipients, and its words on a message queued, each address said as <address>, words of any length in their length\'s time', async () => {
    const sender = await scripted('220 scripted\r\n', usual((line) => line.startsWith('MAIL') ? '553 5.7.1 <watch@installation.test>: Sender address rejected: not owned by TEST-user\r\n' : null), true);
    const message = await scripted('220 scripted\r\n', usual((line) => line === '.' ? '554 Message rejected: the identities failed the check: owner@installation.test, second@installation.test\r\n' : null), true);
    const queue = await scripted('220 scripted\r\n', usual((line) => line === '.' ? '250 2.6.0 <0123abcd@relay.installation.test> [InternalId=12] Queued mail for delivery\r\n' : null), true);
    try {
        assert.equal((await refusal({ ...MAIL, port: sender.port, security: 'tls' })).message, 'MAIL FROM: 553 5.7.1 <address>: Sender address rejected: not owned by TEST-user');
        assert.equal((await refusal({ ...MAIL, port: message.port, security: 'tls' })).message, 'the message: 554 Message rejected: the identities failed the check: <address>, <address>');
        assert.equal((await sendMail({ ...MAIL, port: queue.port, security: 'tls' })).queued, '2.6.0 <address> [InternalId=12] Queued mail for delivery');
    } finally {
        await Promise.all([sender.close(), message.close(), queue.close()]);
    }
    // Words as long as a server sends, read in the time of their length: a word of 128 KiB in well under a second, where reading it again
    // from each of its characters would take seconds.
    const started = performance.now();
    const long = new MailRefused('the message', 554, `${'a'.repeat(2 ** 17)} owner@installation.test`);
    assert.ok(performance.now() - started < 1_000, `${performance.now() - started} ms`);
    assert.equal(long.message, `the message: 554 ${'a'.repeat(120)}`);
});

test('@lesson the message: its identifier\'s 32 hex digits at the name given, its subject cut at 200 characters', () => {
    const message = messageOf({ ...MAIL, subject: 's'.repeat(250) }, new Date('2026-12-18T12:00:00Z'));
    assert.match(message, /^Message-ID: <[0-9a-f]{32}@genesysbrain-watch>\r$/m);
    assert.match(message, new RegExp(`^Subject: ${'s'.repeat(200)}\\r$`, 'm'));
    assert.match(messageOf({ ...MAIL, helo: 'watch.installation.test' }, new Date()), /^Message-ID: <[0-9a-f]{32}@watch\.installation\.test>\r$/m);
});

test('@lesson a 421 the server says unasked, in one write with its answer before, is the next step\'s refusal, its code and words kept: no message after it', async () => {
    const closing = await scripted('220 scripted\r\n', usual((line) => line.startsWith('MAIL') ? '250 ok\r\n421 scripted.test closing\r\n' : null), true);
    try {
        const e = await refusal({ ...MAIL, port: closing.port, security: 'tls' });
        assert.ok(e instanceof MailRefused, String(e));
        assert.deepEqual([e.code, e.message], [421, 'RCPT TO: 421 scripted.test closing']);
        assert.equal(closing.commands.includes('DATA'), false, 'no message after the server said it closes');
    } finally {
        await closing.close();
    }
});

test('@lesson a host named is asked for by its name in the handshake (SNI), as a server of several names picks its certificate by it; an address by none; on either TLS', async () => {
    const named = testIdentity({ commonName: 'localhost', issuer: authority, dnsName: 'localhost' });
    const asked: string[] = [];
    const sockets = new Set<Socket>();
    // The address's certificate unless asked for `localhost`'s; past the handshake a refusal, which the client says at the step it reached.
    const secured = createTlsServer({
        key: keyPem(leaf), cert: leaf.certificate,
        SNICallback: (name, done) => { asked.push(name); done(null, name === 'localhost' ? createSecureContext({ key: keyPem(named), cert: named.certificate }) : undefined); },
    }, (socket) => socket.end('554 TEST past the handshake\r\n'));
    secured.on('connection', (raw: Socket) => sockets.add(raw));
    const plain = createServer((raw) => {
        sockets.add(raw);
        let said = '';
        raw.on('error', () => raw.destroy());
        raw.on('data', (chunk: Buffer) => {
            said += chunk.toString('latin1');
            if (said === 'EHLO genesysbrain-watch\r\n') raw.write('250-scripted.test\r\n250 STARTTLS\r\n');
            if (!said.endsWith('\r\nSTARTTLS\r\n')) return;
            raw.removeAllListeners('data');
            raw.write('220 go ahead\r\n');
            secured.emit('connection', raw);
        });
        raw.write('220 scripted\r\n');
    });
    await Promise.all([secured, plain].map((server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))));
    try {
        for (const [server, security, step] of [[secured, 'tls', 'greeting'], [plain, 'starttls', 'EHLO']] as const) {
            for (const host of ['localhost', '127.0.0.1']) {
                const e = await refusal({ ...MAIL, host, port: (server.address() as AddressInfo).port, security });
                assert.equal(e.message, `${step}: 554 TEST past the handshake`, `${security} to ${host}: its certificate verified`);
            }
            assert.deepEqual(asked.splice(0), ['localhost'], `${security}: the name asked for, never the address`);
        }
    } finally {
        for (const s of sockets) s.destroy();
        await Promise.all([secured, plain].map((server) => new Promise((resolve) => server.close(resolve))));
    }
});

test('@lesson a credential goes whole and encrypted or not at all: half of one sends no AUTH; a server that offers no STARTTLS is refused at that step, code 0', async () => {
    const server = await scripted('220 scripted\r\n', usual(), true);
    const clear = await scripted('220 scripted\r\n', usual());
    try {
        await sendMail({ ...MAIL, port: server.port, security: 'tls', username: 'TEST-user' });
        await sendMail({ ...MAIL, port: server.port, security: 'tls', password: 'TEST-pass' });
        assert.deepEqual(server.commands.filter((c) => /^(AUTH|DATA)/.test(c)), ['DATA', 'DATA'], 'both mails sent, neither with a credential');
        const e = await refusal({ ...MAIL, port: clear.port, security: 'starttls', username: 'TEST-user', password: 'TEST-pass' });
        assert.ok(e instanceof MailRefused, String(e));
        assert.deepEqual([e.code, e.message], [0, 'STARTTLS: 0 the server offers no STARTTLS: nothing is sent in the clear']);
        assert.deepEqual(clear.commands, ['EHLO genesysbrain-watch']);
    } finally {
        await Promise.all([server.close(), clear.close()]);
    }
});

/** What each of `mails` comes to, sent by a process whose environment tells Node to verify no certificate: the server's words on it, or its failure's code. */
const unverifying = (mails: readonly Mail[]): Promise<string[]> => new Promise((resolve, reject) => {
    const script = `import { sendMail } from ${JSON.stringify(new URL('./smtp.ts', import.meta.url).href)};
        const sent = JSON.parse(process.argv[1]).map((mail) => sendMail(mail).then(({ queued }) => queued, (error) => error.code));
        console.log(JSON.stringify(await Promise.all(sent)));`;
    const env = { PATH: process.env['PATH'], TZ: 'UTC', NODE_TLS_REJECT_UNAUTHORIZED: '0' };
    execFile(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(mails)], { env, timeout: 20_000 }, (error, stdout) => (error === null ? resolve(JSON.parse(stdout) as string[]) : reject(error)));
});

test('@lesson the server is verified though NODE_TLS_REJECT_UNAUTHORIZED is 0, on either TLS: one of an authority not given refused before a credential goes, the same one taken once its authority is given', { timeout: 30_000 }, async () => {
    const other = testIdentity({ commonName: 'TEST another mail authority' });
    const offering = usual((line, encrypted) => line === 'STARTTLS' ? { starttls: '220 go ahead\r\n' } : line.startsWith('EHLO') && !encrypted ? '250-scripted.test\r\n250 STARTTLS\r\n' : null);
    for (const [security, before] of [['tls', []], ['starttls', ['EHLO genesysbrain-watch', 'STARTTLS']]] as const) {
        const server = await scripted('220 scripted\r\n', offering, security === 'tls');
        const mail = { ...MAIL, port: server.port, security, username: 'TEST-user', password: 'TEST-pass' };
        try {
            assert.deepEqual(await unverifying([{ ...mail, ca: undefined } as unknown as Mail, { ...mail, ca: other.certificate }]), ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'], security);
            assert.deepEqual(server.commands.splice(0).sort(), [...before, ...before].sort(), `${security}: nothing said to the server past its certificate`);
            assert.deepEqual(await unverifying([mail]), ['queued TEST-1'], security);
            assert.ok(server.commands.some((c) => c.startsWith('AUTH PLAIN ')), `${security}: the credential gone to the server verified`);
        } finally {
            await server.close();
        }
    }
});

test('@lesson the bounds to the millisecond: a silent server given up at 30 s where the mail names none; QUIT\'s answer waited 2 s, and its absence fails nothing', async (t) => {
    let quitted = false;
    const silent = await scripted('', usual());
    const mute = await scripted('220 scripted\r\n', usual((line) => line === 'QUIT' ? (quitted = true, '') : null), true);
    const now = (work: Promise<unknown>) => Promise.race([work, new Promise((resolve) => { setImmediate(() => resolve('pending')); })]);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const given = refusal({ ...MAIL, port: silent.port, security: 'starttls' });
        t.mock.timers.tick(29_999);
        assert.equal(await now(given), 'pending');
        t.mock.timers.tick(1);
        assert.equal(((await now(given)) as Error).message, 'timeout');
        const sent = sendMail({ ...MAIL, port: mute.port, security: 'tls' });
        for (const until = performance.now() + 5_000; !quitted && performance.now() < until;) await new Promise((resolve) => { setImmediate(resolve); });
        assert.ok(quitted, 'the message queued, QUIT said');
        t.mock.timers.tick(1_999);
        assert.equal(await now(sent), 'pending');
        t.mock.timers.tick(1);
        assert.deepEqual(await now(sent), { queued: 'queued TEST-1', refused: [], deferred: [] });
    } finally {
        t.mock.timers.reset();
        await Promise.all([silent.close(), mute.close()]);
    }
});

test('@lesson the connection ended at once when the mail is over, and cut 1 s after where the server holds it open', async (t) => {
    const seen: string[] = [];
    const held = new Set<Socket>();
    const holding = createServer({ allowHalfOpen: true }, (raw) => {
        held.add(raw);
        raw.on('end', () => seen.push('end')).on('close', () => seen.push('close')).on('error', () => {});
        raw.write('554 TEST no service\r\n');
    });
    await new Promise<void>((resolve) => holding.listen(0, '127.0.0.1', resolve));
    // Whether the server sees `what` within a while of the wall's clock. To see the client gone it writes on, as a server holding a
    // connection may: the client's system answers a write to a connection its process closed with a reset.
    const until = async (what: string): Promise<boolean> => {
        for (const end = performance.now() + 2_000; !seen.includes(what) && performance.now() < end;) {
            if (what === 'close') for (const s of held) s.write('TEST\r\n');
            await new Promise((resolve) => { setImmediate(resolve); });
        }
        return seen.includes(what);
    };
    t.mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const e = await refusal({ ...MAIL, port: (holding.address() as AddressInfo).port, security: 'starttls' });
        assert.equal(e.message, 'greeting: 554 TEST no service');
        assert.ok(await until('end'), 'its end said at once, no timer run');
        t.mock.timers.tick(1_000);
        assert.ok(await until('close'), 'held open past its end, cut at 1 s');
    } finally {
        t.mock.timers.reset();
        for (const s of held) s.destroy();
        await new Promise((resolve) => holding.close(resolve));
    }
});

/** How many timers hold this process's loop. */
const armed = (): number => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;

test('@lesson the mail over, sent or refused, its bound\'s timer is cleared: none left to hold a command that mails until it fires', async () => {
    const server = await scripted('220 scripted\r\n', usual(), true);
    const refusing = await scripted('554 TEST no service\r\n', usual(), true);
    try {
        const before = armed();
        await sendMail({ ...MAIL, port: server.port, security: 'tls' });
        assert.equal(armed(), before, 'sent: no timer left armed');
        await refusal({ ...MAIL, port: refusing.port, security: 'tls' });
        assert.equal(armed(), before, 'refused: no timer left armed');
    } finally {
        await Promise.all([server.close(), refusing.close()]);
    }
});
