// The copies' storage by S3's protocol, any store that speaks it: an object put whole or in parts, got as a stream, listed by its prefix,
// deleted. Each request is signed by version 4 of AWS's signature, the SHA-256 of its body signed with it, over HTTPS alone, with Node's
// roots or the authority the installation names for a store of its own; addressed by the bucket's host name, or by its path where the
// store asks it. A request that fails on the way, or that the store answers 5xx or 429, is sent again twice; any other answer is final.

import { createHash, createHmac } from 'node:crypto';
import { Agent, request } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';

export type Credentials = { readonly accessKeyId: string; readonly secretAccessKey: string; readonly sessionToken: string | null };
export type Bucket = {
    readonly endpoint: URL;
    readonly region: string;
    readonly bucket: string;
    readonly pathStyle: boolean;
    readonly credentials: Credentials;
    readonly ca: string | null;
    /** The size of an upload's parts, 32 MiB where none is given; S3 takes no part but the last under 5 MiB. */
    readonly partBytes?: number;
    /** How long a request waits on a silent store before it is sent again, two minutes where none is given. */
    readonly idleMs?: number;
};
export type Listed = { readonly key: string; readonly size: number; readonly modifiedAt: string };

/** A request the store refused: its status and its own code (`NoSuchKey`, `AccessDenied`...), never the request's credentials. */
export class StoreRefused extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, code: string, what: string) {
        super(`the store answered ${status} ${code} to ${what}`);
        this.status = status;
        this.code = code;
    }
}

/** A request the store left unanswered for its idle time: a store too slow to take it, or gone quiet. */
export class StoreQuiet extends Error {}

const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string): Buffer => createHmac('sha256', key).update(data).digest();
/** RFC 3986's encoding, as the signature's canonical request asks: every byte but the unreserved ones. */
const encoded = (text: string): string => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const EMPTY_SHA256 = sha256('');

/** The headers of a signed request, `authorization` among them: version 4 of AWS's signature over every header given, `host` first. */
export function signedHeaders(method: string, path: string, query: ReadonlyArray<readonly [string, string]>, given: Readonly<Record<string, string>>,
    payloadSha256: string, credentials: Credentials, region: string, at: Date): Record<string, string> {
    const amzDate = at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const headers: Record<string, string> = { ...given, 'x-amz-content-sha256': payloadSha256, 'x-amz-date': amzDate };
    if (credentials.sessionToken !== null) headers['x-amz-security-token'] = credentials.sessionToken;
    const names = Object.keys(headers).map((name) => name.toLowerCase()).sort();
    const valueOf = (name: string): string => String(Object.entries(headers).find(([n]) => n.toLowerCase() === name)?.[1]).trim().replace(/\s+/g, ' ');
    const canonicalQuery = query.map(([k, v]) => `${encoded(k)}=${encoded(v)}`).sort().join('&');
    const canonical = [method, path, canonicalQuery, names.map((name) => `${name}:${valueOf(name)}\n`).join(''), names.join(';'), payloadSha256].join('\n');
    const scope = `${amzDate.slice(0, 8)}/${region}/s3/aws4_request`;
    const key = ['aws4_request'].reduce((k, part) => hmac(k, part), hmac(hmac(hmac(`AWS4${credentials.secretAccessKey}`, amzDate.slice(0, 8)), region), 's3'));
    const signature = hmac(key, ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')).toString('hex');
    return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

/** What an XML answer holds under a tag, each occurrence, its five entities read back. */
const tagged = (xml: string, tag: string): string[] => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))]
    .map(([, text]) => (text as string).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&'));

/**
 * An upload's part, past S3's least of 5 MiB, S3's 10,000 parts at most then holding a copy of 312 GiB; a request's tries, 1 s then 2 s
 * apart; its wait on a silent store: prudent bounds of our own, fixed in the code, a lesson alone giving its own part and wait.
 */
const PART_BYTES = 32 * 1024 * 1024;
const TRIES = 3;
const IDLE_MS = 120_000;

export class Store {
    readonly bucket: Bucket;
    private readonly agent: Agent;
    constructor(bucket: Bucket) {
        if (bucket.endpoint.protocol !== 'https:') throw new Error('the store\'s endpoint is no https address');
        this.bucket = bucket;
        // Four sockets at most to the store, kept open between requests: a prudent bound of our own, fixed in the code.
        this.agent = new Agent({ keepAlive: true, maxSockets: 4, ...(bucket.ca === null ? {} : { ca: bucket.ca }) });
    }

    /** The request's host and path: the bucket's host name and the key, or the endpoint's host and the bucket then the key. */
    private address(key: string): { host: string; path: string } {
        const path = key === '' ? '' : key.split('/').map(encoded).join('/');
        const { host } = this.bucket.endpoint;
        return this.bucket.pathStyle ? { host, path: `/${this.bucket.bucket}/${path}` } : { host: `${this.bucket.bucket}.${host}`, path: `/${path}` };
    }

    private once(method: string, key: string, query: ReadonlyArray<readonly [string, string]>, body: Buffer | null): Promise<IncomingMessage> {
        const { host, path } = this.address(key);
        const headers = signedHeaders(method, path, query, { host }, body === null ? EMPTY_SHA256 : sha256(body), this.bucket.credentials, this.bucket.region, new Date());
        if (body !== null) headers['content-length'] = String(body.length);
        const search = query.length === 0 ? '' : `?${query.map(([k, v]) => (v === '' && k === 'uploads' ? k : `${encoded(k)}=${encoded(v)}`)).join('&')}`;
        const hostname = this.bucket.pathStyle ? this.bucket.endpoint.hostname : `${this.bucket.bucket}.${this.bucket.endpoint.hostname}`;
        return new Promise((resolve, reject) => {
            // A name is sent as the TLS server's name, an address never (RFC 6066); the port HTTPS's, 443, where the endpoint names none.
            const sent = request({ method, host: hostname, port: this.bucket.endpoint.port === '' ? 443 : Number(this.bucket.endpoint.port), path: `${path}${search}`,
                headers, agent: this.agent, ...(isIP(hostname.replace(/^\[|\]$/g, '')) === 0 ? { servername: hostname } : {}) }, resolve);
            sent.setTimeout(this.bucket.idleMs ?? IDLE_MS, () => sent.destroy(new StoreQuiet('the store went quiet')));
            sent.on('error', reject);
            sent.end(body ?? undefined);
        });
    }

    /** One request, sent again where it failed on the way or the store answered 5xx or 429; the answer, its body read whole unless `streamed`. */
    private async call(method: string, key: string, query: ReadonlyArray<readonly [string, string]>, body: Buffer | null, what: string,
        streamed = false): Promise<{ status: number; headers: IncomingMessage['headers']; text: string; stream: IncomingMessage | null }> {
        for (let attempt = 1; ; attempt += 1) {
            let answer: IncomingMessage;
            try {
                answer = await this.once(method, key, query, body);
            } catch (error) {
                if (attempt < TRIES) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue; }
                throw error;
            }
            const status = answer.statusCode ?? 0;
            if (streamed && status === 200) return { status, headers: answer.headers, text: '', stream: answer };
            const chunks: Buffer[] = [];
            for await (const chunk of answer) chunks.push(chunk as Buffer);
            const text = Buffer.concat(chunks).toString('utf8');
            if ((status >= 500 || status === 429) && attempt < TRIES) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue; }
            if (status >= 300 && !(status === 404 && (method === 'GET' || method === 'HEAD'))) throw new StoreRefused(status, tagged(text, 'Code')[0] ?? 'NoCode', what);
            return { status, headers: answer.headers, text, stream: null };
        }
    }

    /** An object put whole, in one request. */
    async put(key: string, body: Buffer): Promise<void> {
        await this.call('PUT', key, [], body, `the put of ${key}`);
    }

    /** An object put from a stream: whole where it fits one part, else in parts of 32 MiB, a failed upload aborted; its bytes. */
    async putStream(key: string, source: AsyncIterable<Buffer>): Promise<number> {
        let held: Buffer[] = [];
        let heldBytes = 0;
        let total = 0;
        let upload: string | null = null;
        const parts: string[] = [];
        const partBytes = this.bucket.partBytes ?? PART_BYTES;
        const sendPart = async (bytes: Buffer): Promise<void> => {
            if (upload === null) upload = tagged((await this.call('POST', key, [['uploads', '']], null, `the start of ${key}'s upload`)).text, 'UploadId')[0] ?? null;
            if (upload === null) throw new StoreRefused(200, 'NoUploadId', `the start of ${key}'s upload`);
            const answer = await this.call('PUT', key, [['partNumber', String(parts.length + 1)], ['uploadId', upload]], bytes, `a part of ${key}`);
            parts.push(String(answer.headers.etag ?? ''));
        };
        try {
            for await (const piece of source) {
                held.push(piece);
                heldBytes += piece.length;
                total += piece.length;
                if (heldBytes >= partBytes) {
                    const bytes = Buffer.concat(held);
                    await sendPart(bytes.subarray(0, partBytes));
                    held = [bytes.subarray(partBytes)];
                    heldBytes = held[0]!.length;
                }
            }
            if (upload === null) {
                await this.put(key, Buffer.concat(held));
                return total;
            }
            if (heldBytes > 0) await sendPart(Buffer.concat(held));
            const done = `<CompleteMultipartUpload>${parts.map((etag, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${etag}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
            const answer = await this.call('POST', key, [['uploadId', upload]], Buffer.from(done), `the end of ${key}'s upload`);
            if (tagged(answer.text, 'Error').length > 0) throw new StoreRefused(answer.status, tagged(answer.text, 'Code')[0] ?? 'NoCode', `the end of ${key}'s upload`);
            return total;
        } catch (error) {
            const started = upload as string | null;
            if (started !== null) await this.call('DELETE', key, [['uploadId', started]], null, `the abort of ${key}'s upload`).catch(() => undefined);
            throw error;
        }
    }

    /** An object as a stream, null where the store holds none by that key. */
    async get(key: string): Promise<AsyncIterable<Buffer> | null> {
        const answer = await this.call('GET', key, [], null, `the get of ${key}`, true);
        return answer.status === 404 ? null : answer.stream as AsyncIterable<Buffer>;
    }

    /** Whether the store holds an object by that key. */
    async has(key: string): Promise<boolean> {
        return (await this.call('HEAD', key, [], null, `the head of ${key}`)).status === 200;
    }

    /** Every object whose key starts with `prefix`, page after page. */
    async list(prefix: string): Promise<Listed[]> {
        const listed: Listed[] = [];
        for (let token: string | null = null; ;) {
            const query: Array<[string, string]> = [['list-type', '2'], ['prefix', prefix], ...(token === null ? [] : [['continuation-token', token] as [string, string]])];
            const { text } = await this.call('GET', '', query, null, `the list of ${prefix}`);
            for (const entry of tagged(text, 'Contents')) {
                listed.push({ key: tagged(entry, 'Key')[0] ?? '', size: Number(tagged(entry, 'Size')[0] ?? 0), modifiedAt: tagged(entry, 'LastModified')[0] ?? '' });
            }
            token = tagged(text, 'IsTruncated')[0] === 'true' ? tagged(text, 'NextContinuationToken')[0] ?? null : null;
            if (token === null) return listed;
        }
    }

    /** An object deleted; none by that key is no failure. */
    async remove(key: string): Promise<void> {
        await this.call('DELETE', key, [], null, `the delete of ${key}`);
    }

    close(): void {
        this.agent.destroy();
    }
}
