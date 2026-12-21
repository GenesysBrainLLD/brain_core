// The alerts (deploy/alerts), optional: the watch's changes mailed through the mail server the installation
// names, to the addresses it names. Each recipient is owed the changes it has not had, the newest 200: a mail of them goes to it 10 minutes
// at least after the last the server answered for it, and at the next round after a try that failed -- the server unreachable, the mail or
// that recipient refused for now --; one the server refuses for good is dropped from that mail. The queue is in memory: a restart loses it.
// An installation that names no mail server sends nothing, and its watch says each change on its line alone. A mail says each change's
// part, state, value and bound, and where the guide says what to do -- what the watch's checks say, and nothing of the product's data.

import { SettingRefused, settingFileText } from '../../packages/masker-wire/src/settingFiles.ts';
import { given } from './settings.ts';
import { ADDRESS, MailRefused, sendMail, type Mail } from './smtp.ts';
import type { Change } from './states.ts';

type Env = Readonly<Record<string, string | undefined>>;

/** The alerts' settings, by the names the installation gives them (deploy/example/alerts.env). */
export const ALERT_NAMES = Object.freeze({
    host: 'GENESYSBRAIN_ALERTS_SMTP_HOST',
    port: 'GENESYSBRAIN_ALERTS_SMTP_PORT',
    security: 'GENESYSBRAIN_ALERTS_SMTP_SECURITY',
    credentials: 'GENESYSBRAIN_ALERTS_SMTP_CREDENTIALS_FILE',
    ca: 'GENESYSBRAIN_ALERTS_SMTP_CA_FILE',
    from: 'GENESYSBRAIN_ALERTS_FROM',
    to: 'GENESYSBRAIN_ALERTS_TO',
});

/** Where the guide says what each alert means and what to do about it. */
export const GUIDE = 'deploy/README.md, section 11, "The watch and its alerts"';

/**
 * The most recipients an installation names: a prudent bound of our own, fixed in the code, a mail to more being a list's, which its own
 * mail server keeps.
 */
const RECIPIENTS_MOST = 10;

export type AlertSettings = Omit<Mail, 'subject' | 'text'>;

/**
 * The mail's settings, or null where the installation names no mail server: then no alert is mailed. The port the submission port, 587
 * (RFC 6409), unless named, TLS from the first byte on 465 (RFC 8314); a host a DNS name (RFC 1035's 253 characters) or an IPv6 address;
 * each recipient once. The credentials' file a line `username=` and a line `password=`, read as a secret's file is, its owner's, never said.
 */
export function alertSettingsOf(env: Env): AlertSettings | null {
    const host = given(env, ALERT_NAMES.host);
    if (host === null) return null;
    if (!/^[A-Za-z0-9.-]{1,253}$/.test(host) && !/^[0-9a-fA-F:]+$/.test(host)) throw new SettingRefused(ALERT_NAMES.host, 'malformed');
    const portText = given(env, ALERT_NAMES.port) ?? '587';
    const port = /^\d{1,5}$/.test(portText) ? Number(portText) : Number.NaN;
    if (!(port >= 1 && port <= 65_535)) throw new SettingRefused(ALERT_NAMES.port, 'malformed');
    const security = given(env, ALERT_NAMES.security) ?? (port === 465 ? 'tls' : 'starttls');
    if (security !== 'starttls' && security !== 'tls') throw new SettingRefused(ALERT_NAMES.security, 'malformed');
    const from = given(env, ALERT_NAMES.from);
    if (from === null || !ADDRESS.test(from)) throw new SettingRefused(ALERT_NAMES.from, from === null ? 'missing' : 'malformed');
    const to = [...new Set((given(env, ALERT_NAMES.to) ?? '').split(',').map((a) => a.trim()).filter(Boolean))];
    if (to.length === 0 || to.length > RECIPIENTS_MOST || !to.every((a) => ADDRESS.test(a))) throw new SettingRefused(ALERT_NAMES.to, to.length === 0 ? 'missing' : 'malformed');
    let username: string | undefined;
    let password: string | undefined;
    if (given(env, ALERT_NAMES.credentials) !== null) {
        const text = settingFileText(ALERT_NAMES.credentials, env[ALERT_NAMES.credentials] as string, 'secret');
        if (text === null) throw new SettingRefused(ALERT_NAMES.credentials, 'unreadable');
        const fields = new Map(text.split(/\r?\n/).filter((line) => line.trim() !== '').map((line) => {
            const at = line.indexOf('=');
            return [at < 0 ? '' : line.slice(0, at).trim(), at < 0 ? '' : line.slice(at + 1).trim()] as const;
        }));
        username = fields.get('username');
        password = fields.get('password');
        if (username === undefined || password === undefined || username === '' || password === '' || fields.size !== 2) throw new SettingRefused(ALERT_NAMES.credentials, 'malformed');
    }
    let ca: string | undefined;
    if (given(env, ALERT_NAMES.ca) !== null) {
        const text = settingFileText(ALERT_NAMES.ca, env[ALERT_NAMES.ca] as string, 'public');
        if (text === null) throw new SettingRefused(ALERT_NAMES.ca, 'unreadable');
        ca = text;
    }
    return { host, port, security, from, to, ...(username === undefined ? {} : { username, password }), ...(ca === undefined ? {} : { ca }) };
}

const TITLE: Readonly<Record<Change['kind'], string>> = { alert: 'ALERT', reminder: 'STILL', recovered: 'RECOVERED' };

/**
 * The most changes kept for a mail, the newest, the older ones left out and counted: a prudent bound of our own, fixed in the code, a mail
 * read whole.
 */
export const MAIL_CHANGES_MOST = 200;

/**
 * The least time from a mail the server answered for a recipient to its next: the changes that come sooner wait, and go together in it.
 * A prudent bound of our own, fixed in the code: a few mails an hour at most, however many checks change.
 */
export const MAIL_EVERY_MS = 10 * 60_000;

/**
 * Changes as one mail: its subject the first alert, else the first reminder, else the first change, and how many more; its text each change,
 * and how many older ones it leaves out where any, then where the guide says what to do.
 */
export function mailOf(installation: string, changes: readonly Change[], dropped = 0): { subject: string; text: string } {
    const first = changes.find((c) => c.kind === 'alert') ?? changes.find((c) => c.kind === 'reminder') ?? changes[0] as Change;
    const more = changes.length > 1 ? ` and ${changes.length - 1} more` : '';
    const subject = `[${installation}] ${TITLE[first.kind]} ${first.check.key}${more}`;
    const text = [
        `${installation}: ${changes.length} change${changes.length === 1 ? '' : 's'} of the watch.`,
        ...(dropped === 0 ? [] : [`${dropped} older change${dropped === 1 ? '' : 's'} left out, past the newest ${MAIL_CHANGES_MOST} a mail holds: the watch's lines say each.`]),
        '',
        ...changes.flatMap((c) => [
            `${TITLE[c.kind]} ${c.check.key}`,
            `  part:  ${c.check.part}`,
            `  state: ${c.kind === 'recovered' ? `within its bound again, past it since ${c.since}` : `past its bound since ${c.since}`}`,
            `  value: ${c.check.value}`,
            `  bound: ${c.check.bound}`, '',
        ]),
        `What each alert means and what to do: ${GUIDE}.`,
    ].join('\n');
    return { subject, text };
}

/** A recipient's place: the first change it is owed, counted among all ever kept; when the server last answered for it; whether its try failed. */
type Owed = { from: number; answeredAt: number; failed: boolean };

/**
 * The watch's tell where the alerts are on, which the rounds call in turn, each at its instant. Each recipient is owed the newest changes
 * it has not had, mailed MAIL_EVERY_MS at least after the last the server answered for it, or at the next round after a try that failed;
 * those owed the same share one mail, whose line counts changes and recipients, never an address. A tell of its own mails at once.
 */
export function mailTell(installation: string, settings: AlertSettings, say: (fields: Record<string, unknown>) => void, send: typeof sendMail = sendMail) {
    const kept: Change[] = [];
    let counted = 0;
    const owed = new Map<string, Owed>(settings.to.map((to) => [to, { from: 0, answeredAt: Number.NEGATIVE_INFINITY, failed: false }]));
    return async (changes: readonly Change[], now: number): Promise<void> => {
        kept.push(...changes);
        counted += changes.length;
        kept.splice(0, Math.max(0, kept.length - MAIL_CHANGES_MOST));
        const due = new Map<number, string[]>();
        for (const [to, o] of owed) if (o.from < counted && (o.failed || now - o.answeredAt >= MAIL_EVERY_MS)) due.set(o.from, [...(due.get(o.from) ?? []), to]);
        // Taken or refused for good, a recipient is done with these changes; refused for now, or its mail failed, it is tried at the next round.
        const answered = (to: string, done: boolean) => Object.assign(owed.get(to) as Owed, done ? { from: counted, answeredAt: now, failed: false } : { failed: true });
        let failure: { readonly error: unknown } | null = null;
        for (const [from, to] of due) {
            const held = kept.slice(Math.max(0, kept.length - (counted - from)));
            const dropped = counted - from - held.length;
            const { subject, text } = mailOf(installation, held, dropped);
            try {
                const sent = await send({ ...settings, to, subject, text, helo: 'genesysbrain-watch' });
                for (const each of to) answered(each, !sent.deferred.includes(each));
                say({
                    changes: held.length, recipients: to.length - sent.refused.length - sent.deferred.length, queued: sent.queued,
                    ...(sent.refused.length === 0 ? {} : { refused: sent.refused.length }), ...(sent.deferred.length === 0 ? {} : { deferred: sent.deferred.length }),
                    ...(dropped === 0 ? {} : { dropped }),
                });
            } catch (error) {
                for (const each of to) answered(each, error instanceof MailRefused && error.refused.includes(each));
                failure ??= { error };
            }
        }
        if (failure !== null) throw failure.error;
    };
}
