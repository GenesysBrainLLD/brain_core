// The watch's probes: each reads what a part already exposes -- the path its own readiness probe asks, a
// handshake's certificate, a socket's first answer, a file's certificates, the host's memory and disks, the GPU's driver -- and costs no
// request of the product anything. Each answers within its own bound, a failure as a reading, never thrown, and said by a code of its
// kind alone: no word of an error or byte of an answer goes on to a check, a line or a mail.

import { execFile, type ExecFileException } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { readFileSync, statfsSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

/**
 * How long a probe waits for its answer, a prudent bound of our own, fixed in the code: the parts answer theirs in milliseconds; the
 * kubelet's own probes wait a second, Kubernetes's default, and the runtimes' 5 s on their sockets (deploy/images/runtime-health.py).
 */
export const PROBE_MS = 5_000;

/**
 * A probe's failure by its kind: refused, no answer within its bound, the connection reset, a name (a host's, a file's, a command's) that
 * names nothing, a failed handshake, another status than the one asked (its number beside it), an answer not of its form or past its
 * bound of bytes, the connection closed with no answer, or any other.
 */
export const PROBE_FAILURES = ['refused', 'timeout', 'reset', 'unresolved', 'tls', 'status', 'malformed', 'too_large', 'closed', 'other'] as const;
export type ProbeFailure = (typeof PROBE_FAILURES)[number];
export type Failure = { readonly why: ProbeFailure; readonly status?: number };

/** A probe's answer: ok, or why not; over TLS the certificate's end; the body where the probe keeps one, null where it ran past its bound. */
export type Answer = { readonly ok: boolean; readonly status?: number; readonly why?: ProbeFailure; readonly expiresAt?: string; readonly body?: string | null };

/** Node's and the system's error codes a probe meets, by the failure each is (the errno names, Node's own, getaddrinfo's). */
const FAILURE_CODES: ReadonlyMap<string, ProbeFailure> = new Map([
    ['ECONNREFUSED', 'refused'], ['ETIMEDOUT', 'timeout'], ['ECONNRESET', 'reset'], ['EPIPE', 'reset'], ['ECONNABORTED', 'reset'],
    ['ENOTFOUND', 'unresolved'], ['EAI_AGAIN', 'unresolved'], ['EAI_FAIL', 'unresolved'], ['EAI_NONAME', 'unresolved'], ['ENOENT', 'unresolved'],
    ['ENOTDIR', 'unresolved'], ['EPROTO', 'tls'], ['ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 'too_large'],
]);

/** An error as a failure: its code's kind, a handshake's (OpenSSL's and Node's TLS codes) or an HTTP answer's parse (llhttp's), else other. */
export function failureOf(error: unknown): Failure {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code !== 'string') return { why: 'other' };
    if (code.startsWith('ERR_SSL_') || code.startsWith('ERR_TLS_')) return { why: 'tls' };
    if (code.startsWith('HPE_')) return { why: 'malformed' };
    return { why: FAILURE_CODES.get(code) ?? 'other' };
}

/** A status's answer: ok at the one asked, else a failure that says its number. */
const statusAnswer = (status: number): Answer => (status === 200 ? { ok: true, status } : { ok: false, status, why: 'status' });

export type HttpProbe = {
    readonly url: string;
    /** The name the handshake asks for and the request's Host: the URL's host unless given, as a public name behind an in-cluster address. */
    readonly name?: string;
    /** The most bytes of the body read, for a probe that reads it (the masker's certificates, a sidecar's answer); none unless given. */
    readonly keep?: number;
    readonly ms?: number;
};

/**
 * An HTTP or HTTPS GET as a client makes it, on the scheme's own port (80, 443) where the URL names none, one connection closed after it:
 * ok where the answer is 200. Over TLS the server's certificate's expiry is read in the same handshake, whatever authority signed it -- the
 * probe reads a date, it trusts nothing it reads. A body kept whole within its bound, null once it runs past it, and the rest not read.
 */
export function probeHttp(probe: HttpProbe): Promise<Answer> {
    const url = new URL(probe.url);
    const secure = url.protocol === 'https:';
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const name = probe.name ?? host;
    return new Promise<Answer>((resolve) => {
        let expiresAt: string | undefined;
        let settled = false;
        const done = (answer: Answer) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            request.destroy();
            resolve(expiresAt === undefined ? answer : { ...answer, expiresAt });
        };
        const timer = setTimeout(() => done({ ok: false, why: 'timeout' }), probe.ms ?? PROBE_MS);
        const options = {
            host, port: Number(url.port || (secure ? 443 : 80)), path: `${url.pathname}${url.search}`, method: 'GET', agent: false,
            headers: { host: name, accept: 'application/json', 'user-agent': 'genesysbrain-watch' },
            ...(secure ? { rejectUnauthorized: false, ...(net.isIP(name) ? {} : { servername: name }) } : {}),
        };
        const request = (secure ? https : http).request(options, (response) => {
            const answer = statusAnswer(response.statusCode ?? 0);
            const chunks: Buffer[] = [];
            let held = 0;
            response.on('data', (chunk: Buffer) => {
                held += chunk.length;
                if (probe.keep === undefined) return;
                if (held > probe.keep) done({ ...answer, body: null });
                else chunks.push(chunk);
            });
            response.on('end', () => done({ ...answer, ...(probe.keep === undefined ? {} : { body: Buffer.concat(chunks).toString('utf8') }) }));
            response.on('error', (error) => done({ ok: false, ...failureOf(error) }));
        });
        if (secure) request.on('socket', (socket) => socket.once('secureConnect', () => { expiresAt = expiryOf((socket as tls.TLSSocket).getPeerX509Certificate()); }));
        request.on('error', (error) => done({ ok: false, ...failureOf(error) }));
        request.end();
    });
}

/** A certificate's end as an ISO instant, none where there is no certificate. */
const expiryOf = (certificate: X509Certificate | undefined): string | undefined => certificate?.validToDate.toISOString();

/**
 * A Postgres server's or a pooler's first answer: an SSLRequest, which either answers with one byte, S or N, before any user, password or
 * database is named, so that the pooler's sessions and the database's are not touched. Its 8 bytes are Postgres's protocol's: its length,
 * then the request's code, 80877103.
 */
export function probePostgres(host: string, port: number, ms = PROBE_MS): Promise<Answer> {
    return new Promise((resolve) => {
        const socket = net.connect({ host, port });
        const done = (answer: Answer) => { clearTimeout(timer); socket.destroy(); resolve(answer); };
        const timer = setTimeout(() => done({ ok: false, why: 'timeout' }), ms);
        socket.on('connect', () => socket.write(Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f])));
        socket.on('data', (chunk: Buffer) => done(chunk.length >= 1 && (chunk[0] === 0x53 || chunk[0] === 0x4e) ? { ok: true } : { ok: false, why: 'malformed' }));
        socket.on('error', (error) => done({ ok: false, ...failureOf(error) }));
        socket.on('close', () => done({ ok: false, why: 'closed' }));
    });
}

/**
 * The earliest end of the certificates a PEM file holds, a chain or an authority: the file is an installation's, read where it is mounted.
 * One that holds no certificate, or one not read as X.509, is not of its form.
 */
export function certificatesFileExpiry(path: string): Answer {
    let text: string;
    try {
        text = readFileSync(path, 'utf8');
    } catch (error) {
        return { ok: false, ...failureOf(error) };
    }
    try {
        const blocks = text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
        if (blocks.length === 0) return { ok: false, why: 'malformed' };
        const ends = blocks.map((block) => new X509Certificate(block).validToDate.getTime());
        return { ok: true, expiresAt: new Date(Math.min(...ends)).toISOString() };
    } catch {
        return { ok: false, why: 'malformed' };
    }
}

/**
 * The earliest end of the masker's key certificates (gbkey/1), as the core serves their document to every client: each a payload and its
 * signature, the payload saying its `exp` in seconds. The watch reads the date alone, the signature unverified; a document with no
 * certificate it reads is not of its form.
 */
export function keyCertificatesExpiry(document: string): Answer {
    try {
        const parsed = JSON.parse(document) as { certificates?: unknown };
        const certificates = Array.isArray(parsed.certificates) ? parsed.certificates : [];
        const ends = certificates.flatMap((c) => {
            const compact = typeof c === 'string' ? c : (c as { certificate?: unknown } | null)?.certificate;
            if (typeof compact !== 'string') return [];
            // gbkey/1's compact form: the payload, a dot, the signature (packages/anchor/src/gbkey.ts, signedParts).
            const parts = compact.split('.');
            const payload = parts.length === 2 ? parts[0] : undefined;
            if (payload === undefined) return [];
            const exp = (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: unknown }).exp;
            return typeof exp === 'number' && Number.isFinite(exp) ? [exp * 1000] : [];
        });
        if (ends.length === 0) return { ok: false, why: 'malformed' };
        return { ok: true, expiresAt: new Date(Math.min(...ends)).toISOString() };
    } catch {
        return { ok: false, why: 'malformed' };
    }
}

export type Fill = { readonly bytes: number; readonly free: number };

/** A mounted filesystem's size and what an unprivileged writer may still write in it. */
export function fillOf(path: string): Fill {
    const fs = statfsSync(path);
    return { bytes: fs.blocks * fs.bsize, free: fs.bavail * fs.bsize };
}

/** The host's memory as its kernel counts it, `MemTotal` and `MemAvailable`: a container reads the host's in /proc/meminfo. */
export function memoryOf(text: string): Fill | null {
    const kib = (name: string): number | null => {
        const line = new RegExp(`^${name}:\\s+(\\d+) kB$`, 'm').exec(text);
        return line === null ? null : Number(line[1]) * 1024;
    };
    const bytes = kib('MemTotal');
    const free = kib('MemAvailable');
    return bytes === null || free === null ? null : { bytes, free };
}

export type Gpu = { readonly index: number; readonly name: string; readonly memoryUsed: number; readonly memoryTotal: number; readonly temperature: number; readonly utilization: number };

/** The GPUs as NVIDIA's driver reads them, the query's CSV: memory in MiB, temperature in degrees Celsius, utilization in percent. */
export const GPU_QUERY = ['--query-gpu=index,name,memory.used,memory.total,temperature.gpu,utilization.gpu', '--format=csv,noheader,nounits'] as const;

export function gpusOf(csv: string): Gpu[] {
    return csv.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
        const [index, name, used, total, temperature, utilization] = line.split(',').map((field) => field.trim());
        const number = (text: string | undefined): number => (text === undefined || !/^\d+(\.\d+)?$/.test(text) ? Number.NaN : Number(text));
        const gpu = { index: number(index), name: name ?? '', memoryUsed: number(used), memoryTotal: number(total), temperature: number(temperature), utilization: number(utilization) };
        if (Object.values(gpu).some((v) => typeof v === 'number' && Number.isNaN(v))) throw new Error('the driver\'s answer is not the query\'s');
        return gpu;
    });
}

/** A command's failure: killed at its bound a timeout, its exit status a status's number, else its error's code. */
export const commandFailure = (error: ExecFileException): Failure =>
    (error.killed === true ? { why: 'timeout' } : typeof error.code === 'number' ? { why: 'status', status: error.code } : failureOf(error));

/** The driver's answer of the GPUs, by the command NVIDIA's runtime puts in the container: an answer of no GPU is not of its form. */
export function readGpus(command = 'nvidia-smi', ms = PROBE_MS): Promise<{ gpus: Gpu[] } | Failure> {
    return new Promise((resolve) => {
        execFile(command, [...GPU_QUERY], { timeout: ms, encoding: 'utf8' }, (error, stdout) => {
            if (error !== null) { resolve(commandFailure(error)); return; }
            try {
                const gpus = gpusOf(stdout);
                resolve(gpus.length === 0 ? { why: 'malformed' } : { gpus });
            } catch {
                resolve({ why: 'malformed' });
            }
        });
    });
}

/** A model's runtime's health on its Unix socket, as the masker's pod probes it (deploy/images/runtime-health.py): ok where it answers 200. */
export function probeRuntime(socketPath: string, ms = PROBE_MS): Promise<Answer> {
    return new Promise((resolve) => {
        const request = http.request({ socketPath, path: '/health', agent: false, timeout: ms }, (response) => {
            response.resume();
            resolve(statusAnswer(response.statusCode ?? 0));
        });
        request.on('timeout', () => { request.destroy(); resolve({ ok: false, why: 'timeout' }); });
        request.on('error', (error) => resolve({ ok: false, ...failureOf(error) }));
        request.end();
    });
}
