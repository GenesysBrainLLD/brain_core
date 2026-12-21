// A store that speaks S3's protocol, on the loopback, for the copies' lessons: HTTPS under an authority of the suite's own, every request's
// signature made again from what it sent and compared, its body's SHA-256 too, a body sent without its length refused; the bucket in the
// path, or by its own host name as AWS's default style; objects put whole or in parts, got, listed a few a page, deleted. A lesson makes it
// fail the next requests with a status of its choice or close them unanswered, holds each put until it lets it go -- a store slow to take
// each object, on the lesson's own clock --, and reads what it holds and what it was asked.

import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { keyPem, testIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';
import { signedHeaders, type Credentials } from '../s3.ts';

export type S3Double = {
    readonly endpoint: URL;
    readonly ca: string;
    readonly objects: Map<string, { body: Buffer; modifiedAt: string }>;
    readonly asked: Array<{ method: string; path: string; query: string }>;
    readonly uploads: Map<string, Map<number, Buffer>>;
    /** The next `count` requests answered `status`, their body S3's error with `code`, or none where `code` is empty. */
    failNext(count: number, status: number, code?: string): void;
    /** The next `count` requests' connections closed before any answer. */
    dropNext(count: number): void;
    /** The next upload's end answered 200 with an error in its body, as S3 may. */
    failNextCompletion(): void;
    /** Each PUT from this call on held, unanswered, until the lesson lets it go. */
    holdPuts(): void;
    /** The next PUT held, once it has come: what answers it, as the store would have at once. */
    held(): Promise<() => void>;
    close(): Promise<void>;
};

const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const error = (code: string): string => `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`;

export async function s3Double(options: { bucket: string; region: string; credentials: Credentials; pageSize?: number; minPartBytes?: number;
    /** The endpoint's host name: the bucket is then reached by its own name under it, as AWS's default style, its certificate for that name alone. */
    hostName?: string; }): Promise<S3Double> {
    const authority = testIdentity({ commonName: 'TEST copies authority' });
    const own = options.hostName === undefined ? null : `${options.bucket}.${options.hostName}`;
    const peer = own === null ? testIdentity({ commonName: '127.0.0.1', issuer: authority, ipAddress: '127.0.0.1' })
        : testIdentity({ commonName: own, issuer: authority, dnsName: own });
    const objects = new Map<string, { body: Buffer; modifiedAt: string }>();
    const uploads = new Map<string, Map<number, Buffer>>();
    const asked: S3Double['asked'] = [];
    let failures: Array<{ status: number; code: string }> = [];
    let drops = 0;
    let failCompletion = false;
    let holding = false;
    const parked: Array<() => void> = [];
    const waiting: Array<(go: () => void) => void> = [];
    const pageSize = options.pageSize ?? 1000;
    const server: Server = createServer({ key: keyPem(peer), cert: peer.certificate }, (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
            if (!holding || req.method !== 'PUT') return answer();
            const waiter = waiting.shift();
            if (waiter === undefined) parked.push(answer);
            else waiter(answer);
        });
        const answer = () => {
            const body = Buffer.concat(chunks);
            const url = new URL(req.url ?? '/', 'https://localhost');
            asked.push({ method: req.method ?? '', path: url.pathname, query: url.search });
            const send = (status: number, text = '', headers: Record<string, string> = {}): void => {
                res.writeHead(status, { 'content-type': 'application/xml', ...headers });
                res.end(req.method === 'HEAD' ? undefined : text);
            };
            if (drops > 0) {
                drops -= 1;
                return req.socket.destroy();
            }
            const failure = failures.shift();
            if (failure !== undefined) return send(failure.status, failure.code === '' ? '' : error(failure.code));
            // A body S3 takes with its length alone: a request sent in chunks, refused as S3 refuses it.
            if ((req.method === 'PUT' || req.method === 'POST') && req.headers['content-length'] === undefined) return send(411, error('MissingContentLength'));
            // The signature, made again from the request as it came: its path as sent, its query read back, the headers it named.
            const authorization = String(req.headers.authorization ?? '');
            const named = /SignedHeaders=([^,]+)/.exec(authorization)?.[1]?.split(';') ?? [];
            const date = String(req.headers['x-amz-date'] ?? '');
            const at = new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(9, 11)}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`);
            const given: Record<string, string> = {};
            for (const name of named) if (!['x-amz-content-sha256', 'x-amz-date', 'x-amz-security-token'].includes(name)) given[name] = String(req.headers[name] ?? '');
            const query = [...url.searchParams.entries()];
            const payload = String(req.headers['x-amz-content-sha256'] ?? '');
            const expected = signedHeaders(req.method ?? '', url.pathname, query, given, payload, options.credentials, options.region, at).authorization;
            if (authorization !== expected || Number.isNaN(at.getTime())) return send(403, error('SignatureDoesNotMatch'));
            if (createHash('sha256').update(body).digest('hex') !== payload) return send(400, error('XAmzContentSHA256Mismatch'));
            const prefix = own !== null && req.headers.host?.split(':')[0] === own ? '/' : `/${options.bucket}/`;
            if (!url.pathname.startsWith(prefix)) return send(404, error('NoSuchBucket'));
            const key = url.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/');
            const now = new Date().toISOString();
            const uploadId = url.searchParams.get('uploadId');
            if (req.method === 'GET' && key === '' && url.searchParams.get('list-type') === '2') {
                const from = url.searchParams.get('prefix') ?? '';
                const keys = [...objects.keys()].filter((k) => k.startsWith(from)).sort();
                const start = Number(url.searchParams.get('continuation-token') ?? '0');
                const page = keys.slice(start, start + pageSize);
                const truncated = start + pageSize < keys.length;
                return send(200, `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${options.bucket}</Name><Prefix>${xml(from)}</Prefix><KeyCount>${page.length}</KeyCount>`
                    + `${page.map((k) => `<Contents><Key>${xml(k)}</Key><LastModified>${objects.get(k)?.modifiedAt}</LastModified><Size>${objects.get(k)?.body.length}</Size></Contents>`).join('')}`
                    + `<IsTruncated>${truncated}</IsTruncated>${truncated ? `<NextContinuationToken>${start + pageSize}</NextContinuationToken>` : ''}</ListBucketResult>`);
            }
            if (req.method === 'POST' && url.searchParams.has('uploads')) {
                const id = randomBytes(8).toString('hex');
                uploads.set(id, new Map());
                return send(200, `<InitiateMultipartUploadResult><Bucket>${options.bucket}</Bucket><Key>${xml(key)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
            }
            if (uploadId !== null) {
                const parts = uploads.get(uploadId);
                if (parts === undefined) return send(404, error('NoSuchUpload'));
                if (req.method === 'PUT') {
                    parts.set(Number(url.searchParams.get('partNumber')), body);
                    return send(200, '', { etag: `"${createHash('md5').update(body).digest('hex')}"` });
                }
                if (req.method === 'DELETE') {
                    uploads.delete(uploadId);
                    return send(204);
                }
                if (req.method === 'POST') {
                    if (failCompletion) {
                        failCompletion = false;
                        return send(200, error('InternalError'));
                    }
                    const numbers = [...body.toString().matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]+)<\/ETag>/g)];
                    const ordered = numbers.map(([, n]) => parts.get(Number(n)));
                    const small = ordered.slice(0, -1).some((p) => p === undefined || p.length < (options.minPartBytes ?? 5 * 1024 * 1024));
                    if (ordered.some((p) => p === undefined) || numbers.length !== parts.size || small) return send(400, error(small ? 'EntityTooSmall' : 'InvalidPart'));
                    objects.set(key, { body: Buffer.concat(ordered as Buffer[]), modifiedAt: now });
                    uploads.delete(uploadId);
                    return send(200, `<CompleteMultipartUploadResult><Key>${xml(key)}</Key></CompleteMultipartUploadResult>`);
                }
            }
            if (req.method === 'PUT') {
                objects.set(key, { body, modifiedAt: now });
                return send(200, '', { etag: '"x"' });
            }
            if (req.method === 'GET' || req.method === 'HEAD') {
                const held = objects.get(key);
                if (held === undefined) return send(404, error('NoSuchKey'));
                res.writeHead(200, { 'content-length': String(held.body.length) });
                return res.end(req.method === 'HEAD' ? undefined : held.body);
            }
            if (req.method === 'DELETE') {
                objects.delete(key);
                return send(204);
            }
            return send(405, error('MethodNotAllowed'));
        };
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return {
        endpoint: new URL(`https://${options.hostName ?? '127.0.0.1'}:${port}/`),
        ca: authority.certificate,
        objects,
        asked,
        uploads,
        failNext(count: number, status: number, code = 'InternalError') {
            failures = [...failures, ...Array.from({ length: count }, () => ({ status, code }))];
        },
        dropNext(count: number) {
            drops += count;
        },
        failNextCompletion() {
            failCompletion = true;
        },
        holdPuts() {
            holding = true;
        },
        held: () => new Promise<() => void>((resolve) => {
            const go = parked.shift();
            if (go === undefined) waiting.push(resolve);
            else resolve(go);
        }),
        close: () => new Promise<void>((resolve) => {
            server.closeAllConnections();
            server.close(() => resolve());
        }),
    };
}
