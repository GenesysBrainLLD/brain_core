// What a model's runtime says it is, on its socket's GET /health: the member of its identity the masker is held to -- the NER's `runtime`,
// the judge's `fingerprint` --, once the runtime has loaded. ./tools/up reads it of the runtimes it starts, and the masker's entry started
// beside its runtimes (BESIDE_ITS_RUNTIMES) of the runtimes started with it; either hands it to the masker's settings.

import http from 'node:http';

/** The masker's settings of its two runtimes: each one's socket, and the member of its identity the masker is held to (compose.ts's MASKER_ENV). */
export const RUNTIME_ENV = Object.freeze({
    nerSocket: 'GENESYSBRAIN_MASKER_NER_SOCKET',
    nerRuntime: 'GENESYSBRAIN_MASKER_NER_RUNTIME',
    judgeSocket: 'GENESYSBRAIN_MASKER_JUDGE_SOCKET',
    judgeRuntime: 'GENESYSBRAIN_MASKER_JUDGE_RUNTIME',
} as const);

/** The argument the masker's entry is given where it starts beside its two runtimes, as a deploy starts the three (deploy/kubernetes/masker.yaml). */
export const BESIDE_ITS_RUNTIMES = '--beside-its-runtimes';

/** How long a runtime may take to load its weights: the judge's about 97 s on a GPU whose driver has compiled nothing yet, the NER's a minute. */
export const RUNTIME_READY_MS = 300_000;
/** Between two looks at a runtime still loading: it answers its health at once while it loads, and its load takes seconds. */
const LOOK_MS = 250;

/** The runtime's answer of its health: the member of its identity named, once it has one; null while it loads, where nothing answers, or once `ended`. */
export const answeredBy = (socketPath: string, member: string, ended: AbortSignal): Promise<string | null> => new Promise((resolve) => {
    const request = http.request({ socketPath, path: '/health', agent: false, signal: ended }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
            try {
                const { identity } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { readonly identity?: Readonly<Record<string, unknown>> };
                const answered = identity?.[member];
                resolve(typeof answered === 'string' ? answered : null);
            } catch {
                resolve(null);
            }
        });
        response.on('error', () => resolve(null));
        response.on('close', () => resolve(null));
    });
    request.on('error', () => resolve(null));
    request.end();
});

/**
 * The member, once the runtime says one within `withinMs`; null past it, or once `told` is aborted: each look ended at the wait's end or the
 * stop, whichever comes first, so that no answer comes past them. Its looks keep no process alive.
 */
export async function identityOnceReady(socketPath: string, member: string, withinMs: number, told?: AbortSignal): Promise<string | null> {
    const until = performance.now() + withinMs;
    const within = () => performance.now() < until && told?.aborted !== true;
    while (within()) {
        const ended = AbortSignal.any([AbortSignal.timeout(Math.max(1, Math.ceil(until - performance.now()))), ...(told === undefined ? [] : [told])]);
        const answered = await answeredBy(socketPath, member, ended);
        if (answered !== null) return answered;
        await paused(LOOK_MS, ended);
    }
    return null;
}

/** A pause of `ms` between two looks, over at once once `ended`. Its timer keeps no process alive. */
const paused = (ms: number, ended: AbortSignal): Promise<void> => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
    ended.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

/**
 * The masker's environment beside its runtimes: the NER's and the judge's identities as each says it on its socket once it has loaded, in
 * place of any given. A runtime that says none within `withinMs`, a socket not named, or a stop told first, leaves its setting unset, which
 * the start refuses by its name.
 */
export async function besideItsRuntimes(environment: Readonly<Record<string, string | undefined>>, told: AbortSignal, withinMs = RUNTIME_READY_MS):
    Promise<Readonly<Record<string, string | undefined>>> {
    const said = (socket: string, member: string) => {
        const path = environment[socket];
        return path === undefined || path === '' ? Promise.resolve(null) : identityOnceReady(path, member, withinMs, told);
    };
    // The looks keep no process alive, as ./tools/up wants them; this wait is the start's, which holds nothing else meanwhile.
    const holding = setInterval(() => {}, LOOK_MS);
    const [ner, judge] = await Promise.all([said(RUNTIME_ENV.nerSocket, 'runtime'), said(RUNTIME_ENV.judgeSocket, 'fingerprint')])
        .finally(() => clearInterval(holding));
    const given = Object.entries(environment).filter(([name]) => name !== RUNTIME_ENV.nerRuntime && name !== RUNTIME_ENV.judgeRuntime);
    return { ...Object.fromEntries(given), ...(ner === null ? {} : { [RUNTIME_ENV.nerRuntime]: ner }), ...(judge === null ? {} : { [RUNTIME_ENV.judgeRuntime]: judge }) };
}
