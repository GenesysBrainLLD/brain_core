// A mail server on the loopback, for the alerts' lessons: SMTP's submission as a provider's server speaks it -- EHLO, STARTTLS under an
// authority of the suite's own, AUTH PLAIN, MAIL, RCPT, DATA, QUIT --, each message it queued kept whole with the recipients it took, and
// how each session went: whether credentials came before the channel was encrypted, which a lesson holds never happens. It offers STARTTLS
// unless told not to, answers each recipient as told -- taken where it is told nothing --, and refuses as many messages as it is told to
// before it queues one, as a server refuses one for now.

import { createServer, type Server, type Socket } from 'node:net';
import { TLSSocket } from 'node:tls';
import { keyPem, testIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';

export type Received = { readonly from: string; readonly to: readonly string[]; readonly data: string; readonly user: string | null };
export type Session = { encrypted: boolean; authBeforeTls: boolean; commands: string[] };

export type SmtpDouble = {
    readonly port: number;
    /** The authority the double's certificate is issued under, for the client's `ca`. */
    readonly ca: string;
    readonly received: Received[];
    readonly sessions: Session[];
    close(): Promise<void>;
};

export async function smtpDouble(options: {
    readonly credentials?: { readonly username: string; readonly password: string }; readonly starttls?: boolean; readonly refusing?: number;
    /** A recipient's replies to its RCPT, in turn, the last one for every ask after; one not named is taken. */
    readonly recipients?: Readonly<Record<string, readonly string[]>>;
} = {}): Promise<SmtpDouble> {
    const authority = testIdentity({ commonName: 'TEST mail authority' });
    const leaf = testIdentity({ commonName: '127.0.0.1', issuer: authority, ipAddress: '127.0.0.1' });
    const received: Received[] = [];
    const sessions: Session[] = [];
    const sockets = new Set<Socket>();
    const asked = new Map<string, number>();
    let refused = 0;
    const serve = (raw: Socket) => {
        sockets.add(raw);
        raw.on('close', () => sockets.delete(raw));
        const session: Session = { encrypted: false, authBeforeTls: false, commands: [] };
        sessions.push(session);
        let socket: Socket = raw;
        let buffer = '';
        let data: string[] | null = null;
        let from = '';
        let to: string[] = [];
        let user: string | null = null;
        const reply = (line: string) => socket.write(`${line}\r\n`);
        const onLine = (line: string) => {
            if (data !== null) {
                if (line === '.') {
                    if (refused < (options.refusing ?? 0)) {
                        refused += 1;
                        reply('451 4.3.0 TEST refused for now');
                    } else {
                        received.push({ from, to, data: data.join('\r\n'), user });
                        reply('250 Ok queued as TEST-0001');
                    }
                    data = null;
                } else data.push(line.startsWith('..') ? line.slice(1) : line);
                return;
            }
            const command = line.split(' ')[0]?.toUpperCase() ?? '';
            session.commands.push(command);
            if (command === 'EHLO') {
                const lines = ['250-double.test', ...(options.starttls !== false && !session.encrypted ? ['250-STARTTLS'] : []), '250-AUTH PLAIN LOGIN', '250 8BITMIME'];
                for (const l of lines) reply(l);
            } else if (command === 'STARTTLS' && options.starttls !== false && !session.encrypted) {
                reply('220 Ready to start TLS');
                raw.removeAllListeners('data');
                const secured = new TLSSocket(raw, { isServer: true, key: keyPem(leaf), cert: leaf.certificate });
                secured.on('data', onData);
                secured.on('error', () => raw.destroy());
                socket = secured;
                session.encrypted = true;
                buffer = '';
            } else if (command === 'AUTH') {
                if (!session.encrypted) session.authBeforeTls = true;
                const decoded = Buffer.from(line.split(' ')[2] ?? '', 'base64').toString('utf8').split('\0');
                const ok = options.credentials === undefined || (decoded[1] === options.credentials.username && decoded[2] === options.credentials.password);
                if (ok) user = decoded[1] ?? null;
                reply(ok ? '235 Authentication successful' : '535 Authentication credentials invalid');
            } else if (command === 'MAIL') {
                if (options.credentials !== undefined && user === null) { reply('530 Authentication required'); return; }
                from = /<([^>]*)>/.exec(line)?.[1] ?? '';
                to = [];
                reply('250 Ok');
            } else if (command === 'RCPT') {
                const address = /<([^>]*)>/.exec(line)?.[1] ?? '';
                const replies = options.recipients?.[address] ?? [];
                const n = asked.get(address) ?? 0;
                asked.set(address, n + 1);
                const said = replies[Math.min(n, replies.length - 1)] ?? '250 Ok';
                if (/^25[01] /.test(said)) to.push(address);
                reply(said);
            } else if (command === 'DATA') {
                data = [];
                reply('354 End data with <CR><LF>.<CR><LF>');
            } else if (command === 'QUIT') {
                reply('221 Bye');
                socket.end();
            } else reply('502 Command not implemented');
        };
        const onData = (chunk: Buffer) => {
            buffer += chunk.toString('utf8');
            for (let at = buffer.indexOf('\r\n'); at >= 0; at = buffer.indexOf('\r\n')) {
                const line = buffer.slice(0, at);
                buffer = buffer.slice(at + 2);
                onLine(line);
            }
        };
        raw.on('data', onData);
        raw.on('error', () => {});
        reply('220 double.test ESMTP');
    };
    const server: Server = createServer(serve);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    return {
        port, ca: authority.certificate, received, sessions,
        close: () => new Promise<void>((resolve) => {
            for (const s of sockets) s.destroy();
            server.close(() => resolve());
        }),
    };
}
