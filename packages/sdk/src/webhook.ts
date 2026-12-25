// Whether a message an account service posted to a program's address is the service's own: the check of its `gb-signature` header,
// `t=<unix seconds>,v1=<hex>`, an HMAC-SHA256 keyed with the endpoint's whole secret over the time as written, a dot and the body's bytes.
// While a secret is rotated the header carries a `v1` of each, and any one that matches proves the message. The time is signed, so an old
// message sent again is refused past the tolerance. Its twin is packages/anchor/python/genesysbrain/webhook.py; both answer the webhooks of
// packages/sdk/account-vectors.json.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { Secret } from './secret.ts';
import { reveal } from './wire.ts';

/** What the check may be told: how far the signed time may be from now, in seconds, 300 unless given; and now, in epoch milliseconds. */
export type AccountWebhookOptions = { readonly toleranceSeconds?: number; readonly now?: number };

/**
 * Whether `body`, the bytes or the text exactly as the request carried them, was signed with the endpoint's secret, and lately. Asked
 * before the body is parsed: JSON written again has other bytes. A header that is absent or malformed, and an empty secret, prove nothing.
 */
export function verifyAccountWebhook(secret: Secret | string, header: string | null | undefined, body: Uint8Array | string, { toleranceSeconds = 300, now = Date.now() }: AccountWebhookOptions = {}): boolean {
    const parts = (header ?? '').split(',').map((part) => /^ *(t|v1) *= *([0-9A-Fa-f]+) *$/u.exec(part));
    const time = parts.findLast((part) => part?.[1] === 't')?.[2] ?? '';
    const key = reveal(secret);
    // Written so that a clock or a tolerance that is no number refuses too.
    if (key === '' || !/^[0-9]{1,12}$/u.test(time) || !(Math.abs(now / 1000 - Number(time)) <= toleranceSeconds)) return false;
    const signed = createHmac('sha256', key).update(`${time}.`).update(body).digest();
    return parts.some((part) => part?.[1] === 'v1' && part[2]!.length === 64 && timingSafeEqual(Buffer.from(part[2]!, 'hex'), signed));
}
