// The alerts' mail (deploy/alerts): one message through the mail server the installation names, by SMTP's own
// protocol -- STARTTLS on the submission port or TLS from the first byte, the server's certificate verified whatever the environment
// says, AUTH PLAIN only once the channel is encrypted --, any server that speaks it, a provider's or the installation's own. Each
// recipient is asked for in turn and the message goes to those the server takes; it answers those refused for good and those refused for
// now apart, and the server's last word on the message, its queue's id where it gives one. The server's words it keeps say no address,
// and nothing of the credentials it read.

import { randomBytes } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

export type Mail = {
    readonly host: string;
    readonly port: number;
    /** STARTTLS after the greeting, the submission port's (587); or TLS from the first byte (465). Never a channel in the clear. */
    readonly security: 'starttls' | 'tls';
    /** An authority of the installation's own for its server's certificate, PEM; the platform's roots unless given. */
    readonly ca?: string;
    readonly username?: string;
    readonly password?: string;
    readonly from: string;
    readonly to: readonly string[];
    readonly subject: string;
    readonly text: string;
    /** The name the client gives itself in EHLO. */
    readonly helo?: string;
    /** The whole mail's bound, MAIL_MS unless given. */
    readonly ms?: number;
};

/** What one message reached: the server's words on it, and the recipients it refused for good (5xx) and for now (4xx), apart. */
export type Sent = { readonly queued: string; readonly refused: readonly string[]; readonly deferred: readonly string[] };

// The most of a server's words a line keeps -- a refusal's, then its words on a message queued --, and of a subject: bounds of our own,
// fixed in the code, a line read whole, a subject well under the 998 characters RFC 5322 allows a line.
const REFUSAL_MOST = 120;
const QUEUED_MOST = 200;
const SUBJECT_MOST = 200;

/**
 * A server's words as a line may say them: every address in them -- any word with an `@` -- as `<address>`, then cut. Each word is read
 * once, so that words as long as a server sends cost the time of their length and no more.
 */
const wordsOf = (words: string, most: number): string =>
    words.replace(/[^\s<>,;]+/g, (word, at: number) => (!word.includes('@') ? word : words[at - 1] === '<' ? 'address' : '<address>')).slice(0, most);

export class MailRefused extends Error {
    readonly code: number;
    /** The recipients refused for good, where the server took none of the mail's: dropped from it, the others tried again. */
    readonly refused: readonly string[];
    constructor(step: string, code: number, why: string, refused: readonly string[] = []) {
        super(`${step}: ${code} ${wordsOf(why, REFUSAL_MOST)}`);
        this.name = 'MailRefused';
        this.code = code;
        this.refused = refused;
    }
}

/**
 * An address as a mail's envelope and headers take it: one mailbox in RFC 5322's dot-atom form, no display name, nothing a header could be
 * split by; its local part at most 64 octets (RFC 5321), its domain's labels at most 63 (RFC 1035).
 */
export const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/**
 * The message as RFC 5322 writes it: its headers ASCII, its body UTF-8 in base64 lines of 76 characters (RFC 2045), each line ending CRLF;
 * its Message-ID unique as RFC 5322 asks, by 16 random bytes, a size of our own.
 */
export function messageOf(mail: Pick<Mail, 'from' | 'to' | 'subject' | 'text' | 'helo'>, now: Date): string {
    if (![mail.from, ...mail.to].every((a) => ADDRESS.test(a))) throw new Error('an address of another form');
    const subject = mail.subject.replace(/[^\x20-\x7e]/g, '?').slice(0, SUBJECT_MOST);
    const body = Buffer.from(mail.text.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n');
    return [
        `From: ${mail.from}`, `To: ${mail.to.join(', ')}`, `Subject: ${subject}`, `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
        `Message-ID: <${randomBytes(16).toString('hex')}@${mail.helo ?? 'genesysbrain-watch'}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64', 'Auto-Submitted: auto-generated', '', body.replace(/\r\n$/, ''), '',
    ].join('\r\n');
}

/** A connection's replies as RFC 5321 writes them, each whole -- a multi-line reply's last line `NNN ` --, in turn. */
class Replies {
    #buffer = '';
    #waiting: Array<(reply: { code: number; text: string }) => void> = [];
    #ready: Array<{ code: number; text: string }> = [];
    #lines: string[] = [];
    feed(chunk: Buffer): void {
        this.#buffer += chunk.toString('latin1');
        for (let at = this.#buffer.indexOf('\r\n'); at >= 0; at = this.#buffer.indexOf('\r\n')) {
            const line = this.#buffer.slice(0, at);
            this.#buffer = this.#buffer.slice(at + 2);
            this.#lines.push(line);
            if (/^\d{3}-/.test(line)) continue;
            const code = /^(\d{3})/.exec(line);
            const reply = { code: code === null ? 0 : Number(code[1]), text: this.#lines.map((l) => l.slice(4)).join('\n') };
            this.#lines = [];
            const waiter = this.#waiting.shift();
            if (waiter === undefined) this.#ready.push(reply); else waiter(reply);
        }
    }
    next(): Promise<{ code: number; text: string }> {
        const ready = this.#ready.shift();
        return ready !== undefined ? Promise.resolve(ready) : new Promise((resolve) => this.#waiting.push(resolve));
    }
}

/**
 * A whole mail's bound where it names none: a prudent bound of our own, which no setting changes, half the watch's default round, so that
 * no silent server holds a round of one mail past the next.
 */
const MAIL_MS = 30_000;

// How long QUIT's answer is waited for, then how long the connection is held once ended: prudent waits of our own, fixed in the code, a
// polite client's, whose end fails nothing.
const QUIT_MS = 2_000;
const CLOSE_MS = 1_000;

/**
 * One message sent to the recipients the server takes: its words on the message, and those it refused for good and for now. None taken
 * is a refusal at `RCPT TO` that sends no message and counts them, naming those refused for good to its caller alone.
 */
export async function sendMail(mail: Mail, now = new Date()): Promise<Sent> {
    const message = messageOf(mail, now);
    const helo = mail.helo ?? 'genesysbrain-watch';
    let socket: net.Socket = mail.security === 'tls'
        ? tls.connect({ host: mail.host, port: mail.port, rejectUnauthorized: true, ...(net.isIP(mail.host) ? {} : { servername: mail.host }), ...(mail.ca === undefined ? {} : { ca: mail.ca }) })
        : net.connect({ host: mail.host, port: mail.port });
    let replies = new Replies();
    let failed: Error | null = null;
    const listen = (s: net.Socket) => {
        s.on('data', (chunk: Buffer) => replies.feed(chunk));
        s.on('error', (error) => { failed = error; replies.feed(Buffer.from('000 connection failed\r\n')); });
        s.on('close', () => replies.feed(Buffer.from('000 connection closed\r\n')));
    };
    listen(socket);
    const timer = setTimeout(() => socket.destroy(new Error('timeout')), mail.ms ?? MAIL_MS);
    const expect = async (step: string, codes: readonly number[]): Promise<string> => {
        const reply = await replies.next();
        if (!codes.includes(reply.code)) throw failed ?? new MailRefused(step, reply.code, reply.text);
        return reply.text;
    };
    const say = async (line: string, step: string, codes: readonly number[]): Promise<string> => {
        socket.write(`${line}\r\n`);
        return expect(step, codes);
    };
    try {
        // Each step's codes as RFC 5321 gives them; STARTTLS's 220 as RFC 3207, AUTH's 235 as RFC 4954.
        await expect('greeting', [220]);
        let offered = await say(`EHLO ${helo}`, 'EHLO', [250]);
        if (mail.security === 'starttls') {
            if (!/^STARTTLS$/im.test(offered)) throw new MailRefused('STARTTLS', 0, 'the server offers no STARTTLS: nothing is sent in the clear');
            await say('STARTTLS', 'STARTTLS', [220]);
            const plain = socket;
            plain.removeAllListeners('data');
            replies = new Replies();
            socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
                // The host named, so that the certificate is checked against it, a name or an address, as on a connection of its own.
                const secured = tls.connect({ socket: plain, host: mail.host, rejectUnauthorized: true, ...(net.isIP(mail.host) ? {} : { servername: mail.host }), ...(mail.ca === undefined ? {} : { ca: mail.ca }) }, () => resolve(secured));
                secured.once('error', reject);
            });
            listen(socket);
            offered = await say(`EHLO ${helo}`, 'EHLO', [250]);
        }
        if (mail.username !== undefined && mail.password !== undefined) {
            if (!/^AUTH .*\bPLAIN\b/im.test(offered)) throw new MailRefused('AUTH', 0, 'the server offers no AUTH PLAIN');
            await say(`AUTH PLAIN ${Buffer.from(`\0${mail.username}\0${mail.password}`, 'utf8').toString('base64')}`, 'AUTH', [235]);
        }
        await say(`MAIL FROM:<${mail.from}>`, 'MAIL FROM', [250]);
        const refused: string[] = [];
        const deferred: string[] = [];
        let code = 0;
        for (const to of mail.to) {
            socket.write(`RCPT TO:<${to}>\r\n`);
            const reply = await replies.next();
            // Refused for good (5xx) or for now (4xx), that recipient alone, its words -- which may say its address -- kept by none; the
            // server closing (421), or a reply of neither class, ends the mail.
            if (reply.code >= 400 && reply.code < 600 && reply.code !== 421) (reply.code >= 500 ? refused : deferred).push(to);
            else if (reply.code !== 250 && reply.code !== 251) throw failed ?? new MailRefused('RCPT TO', reply.code, reply.text);
            if (reply.code >= 400) code = reply.code;
        }
        if (refused.length + deferred.length === mail.to.length) {
            throw new MailRefused('RCPT TO', code, `no recipient taken: ${refused.length} refused for good, ${deferred.length} for now`, refused);
        }
        await say('DATA', 'DATA', [354]);
        const stuffed = message.replace(/^\./gm, '..');
        // The message ends in CRLF: a lone dot on the next line ends the data.
        const queued = await say(`${stuffed}.`, 'the message', [250]);
        // The message is queued: QUIT's answer is waited for a moment, as a polite client does, and its absence fails nothing.
        socket.write('QUIT\r\n');
        await Promise.race([replies.next(), new Promise((resolve) => setTimeout(resolve, QUIT_MS).unref())]);
        return { queued: wordsOf(queued, QUEUED_MOST), refused, deferred };
    } finally {
        clearTimeout(timer);
        socket.end();
        setTimeout(() => socket.destroy(), CLOSE_MS).unref();
    }
}
