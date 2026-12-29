// The projects' own pages as they stood on one day (pages.json: each address with what it answered, trimmed to the rows a lesson needs),
// served to ./tools/current with no network, and an invented tree that pins each thing as the repository did that day. A lesson changes what
// the tree pins or what one address answers; the versions here are inputs, and no raise in the repository moves them.

import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { standings, type Standing } from '../current.ts';
import type { Tree } from '../places.ts';
import { NotRead, type Answer, type Ask } from '../sources.ts';
import { EXCEPTIONS } from '../things.ts';

interface Page { readonly json?: unknown; readonly lines?: readonly string[] }
const RECORDED = JSON.parse(readFileSync(join(import.meta.dirname, 'pages.json'), 'utf8')) as {
    readonly day: string; readonly pages: Readonly<Record<string, Page>>; readonly images: Readonly<Record<string, string | null>>; readonly front: unknown;
};

/** The day the pages were read. */
export const DAY = RECORDED.day;
/** Every address recorded, but the registries'. */
export const ADDRESSES: readonly string[] = Object.keys(RECORDED.pages);
/** What an address answered that day. */
export const page = (address: string): string => {
    const { json, lines } = RECORDED.pages[address]!;
    return lines === undefined ? JSON.stringify(json) : lines.join('\n');
};

/** What the tree pins, as the repository did that day. */
export const PINNED: Readonly<Record<string, string>> = {
    node: '24.24.0', postgres: '17.12', pgvector: '0.8.7', pg_textsearch: '1.5.1', pgbouncer: '1.26.2', haproxy: '3.4.10', 'debian-archive': '20261221T000000Z',
    python: '3.11.18', uv: '0.13.5', k3s: '1.37.3+k3s1', 'container-toolkit': '1.20.3', 'device-plugin': '0.20.2', keycloak: '26.8.1',
    'actions/checkout': '5', 'actions/upload-artifact': '6', 'ner:torch': '2.14.1', 'ner:transformers': '5.16.1', 'ner:gliner2': '2.1.0',
    'judge:mlx': '0.32.4', 'judge:mlx-lm': '0.32.2', 'judge:tokenizers': '0.23.3', 'judge:transformers': '5.24.0',
    'ner:weights': 'e40819b1c1ae21c10bcc84272a32f86f6464a9e5', 'judge:weights': '32f3e8ecf65426fc3306969496342d504bfa13f3',
};
/** The one image it pins by another digest than its registry's of that day: its tag was built again since. */
const BUILT_AGAIN: Readonly<Record<string, string>> = { 'quay.io/keycloak/keycloak:26.8.1': 'a78d6b79572168cb25886b80a8b5b8d4ed4390743e3eecb810538683e209dd6b' };
const HAPROXY = '83dffabaa2d52b0df01eb1c5bfb1e09e0264091324a9cdcc05bc2ea732b9d4ee';

export interface Change {
    /** Another version of a thing than PINNED's, in the tree. */
    readonly pinned?: Readonly<Record<string, string>>;
    /** Another answer than the day's: a text, a status with nothing said, or none at all. */
    readonly pages?: Readonly<Record<string, string | number | 'away'>>;
    /** Another digest under an image's tag, or none; a status for a registry that refuses. */
    readonly images?: Readonly<Record<string, string | null | number>>;
    /** Another manifest of the front's image, which the tree pins by its digest alone; or none. */
    readonly front?: string | null;
}

/** What the invented tree writes that is no pin. */
export const EXCEPTED = EXCEPTIONS.filter((exception) => exception.path === 'package.json');

/** The invented tree with its projects, one day. */
export interface World { readonly tree: Tree; readonly ask: Ask; readonly asked: readonly string[]; readonly standings: (today?: string) => Promise<Map<string, Standing>> }

/** The forms in which a registry holds what a tag names: one it is not asked for is as if it were not there. */
const FORMS = [/^application\/vnd\.oci\.image\.index\.v1\+json$/, /^application\/vnd\.docker\.distribution\.manifest\.list\.v2\+json$/, /^application\/vnd\.oci\.image\.manifest\.v1\+json$/, /^application\/vnd\.docker\.distribution\.manifest\.v2\+json$/];

export function world({ pinned = {}, pages = {}, images = {}, front }: Change = {}): World {
    const of = { ...PINNED, ...pinned };
    const tags = { node: `node:${of.node}-bookworm-slim`, python: `python:${of.python}-slim-bookworm`, debian: 'debian:bookworm-slim', pgvector: `pgvector/pgvector:${of.pgvector}-pg17`,
        uv: `ghcr.io/astral-sh/uv:${of.uv}`, 'device-plugin': `nvcr.io/nvidia/k8s-device-plugin:v${of['device-plugin']}`, keycloak: `quay.io/keycloak/keycloak:${of.keycloak}` };
    // A tag that no registry was asked for that day holds what the tree says of it, and the front's what the tree pins it by.
    const ours = Object.fromEntries(Object.values(tags).map((tag) => [tag, BUILT_AGAIN[tag] ?? RECORDED.images[tag]?.slice('sha256:'.length) ?? '11'.repeat(32)]));
    const held: Record<string, string | null | number> = { ...Object.fromEntries(Object.entries(ours).map(([tag, digest]) => [tag, `sha256:${digest}`])), ...RECORDED.images, [`haproxy:${of.haproxy}`]: `sha256:${HAPROXY}`, ...images };
    const image = (key: keyof typeof tags): string => `${tags[key]}@sha256:${ours[tags[key]]}`;
    const tree = new Map([
        ['images/Dockerfile', `FROM ${image('node')}\nFROM ${image('python')}\nFROM ${image('uv')}\nFROM ${image('debian')}\nARG PGBOUNCER_VERSION=${of.pgbouncer}\n`],
        ['images/debian.sources', `URIs: http://snapshot.debian.org/archive/debian/${of['debian-archive']}\n`],
        ['database/compose.yml', `image: ${image('pgvector')}\n# PostgreSQL ${of.postgres}, with pg_textsearch ${of.pg_textsearch}.\n`],
        ['front/kustomization.yaml', `images:\n  - name: haproxy\n    digest: sha256:${HAPROXY}\n`],
        ['guide.md', `Ubuntu 24.04, with k3s ${of.k3s} and\nnvidia-container-toolkit=${of['container-toolkit']}-1\n`],
        ['cluster/README.md', `k3s ${of.k3s} is the cluster,\non a host with Node 24;\nand k3s ${of.k3s} is what removes it.\n`],
        ['package.json', '{ "devDependencies": { "@types/node": "24.1.0" } }\n'],
        ['cluster/gpu.yaml', `image: ${image('device-plugin')}\n`],
        ['.github/workflows/ci.yml', `- uses: actions/checkout@v${of['actions/checkout']}\n- uses: actions/upload-artifact@v${of['actions/upload-artifact']}\n  IDP_IMAGE: ${image('keycloak')}\n`],
        ...(['ner', 'judge'] as const).flatMap((which): [string, string][] => [
            [`services/masker/${which}-runtime/pyproject.toml`, Object.entries(of).filter(([key]) => key.startsWith(`${which}:`) && !key.endsWith(':weights')).map(([key, version]) => `"${key.slice(which.length + 1)}==${version}"`).join('\n')],
            [`services/masker/${which}-runtime/model.json`, `{ "model": "${which === 'ner' ? 'fastino/gliner2-privacy-filter-PII-multi' : 'mlx-community/Qwen3.5-4B-MLX-4bit'}", "revision": "${of[`${which}:weights`]}" }`],
        ]),
    ]);
    const asked: string[] = [];
    const answer = (status: number, text = '', headers: ReadonlyArray<readonly [RegExp, string]> = []): Answer => ({ status, text, header: (name) => headers.find(([of]) => of.test(name))?.[1] ?? null });
    const ask: Ask = async (address, { method = 'GET', headers = {} } = {}) => {
        asked.push(address);
        const isTag = /\/manifests\/(?!sha256:)/.test(address);
        if (method !== (isTag ? 'HEAD' : 'GET')) throw new Error(`${address} asked by ${method}`);
        const put = pages[address];
        if (put === 'away') throw new NotRead(`${address} did not answer (ECONNRESET)`);
        if (typeof put === 'number') return answer(put);
        if (put !== undefined) return answer(200, put);
        if (address in RECORDED.pages) return answer(200, page(address));
        if (/^https:\/\/api\.github\.com\/repos\/.+&page=\d+$/.test(address)) return answer(200, '[]');
        const [, realm, scope] = /^https:\/\/([\w.]+)\/token\?.*scope=repository%3A(.+)%3Apull$/.exec(address) ?? [];
        if (realm !== undefined) return answer(200, JSON.stringify({ token: `for anybody: ${scope}` }));
        const [, host = '', name = '', reference = ''] = /^https:\/\/([^/]+)\/v2\/(.+)\/manifests\/(.+)$/.exec(address) ?? [];
        const hub = /^registry-1\.docker\.io$/.test(host);
        // On Docker Hub an image of its own is under `library/`, and anybody's under their name.
        if (host === '' || (hub && !/^(?:library\/[^/]+|(?!library\/)[^/]+\/[^/]+)$/.test(name))) throw new Error(`an address no lesson serves: ${address}`);
        const forms = (headers.Accept ?? '').split(', ');
        if (forms.length !== FORMS.length || !FORMS.every((form) => forms.some((asks) => form.test(asks)))) return answer(404);
        // Docker Hub, GitHub's and NVIDIA's registries want a token that they give to anybody; Red Hat's wants none.
        if (host !== 'quay.io' && headers.Authorization !== `Bearer for anybody: ${encodeURIComponent(name)}`) {
            const gives = host.replace(/^registry-1\./, 'auth.');
            return answer(401, '', [[/^www-authenticate$/, `Bearer realm="https://${gives}/token",service="${host}",scope="repository:${name}:pull"`]]);
        }
        if (reference === `sha256:${HAPROXY}`) return front === null ? answer(404) : answer(200, front ?? JSON.stringify(RECORDED.front).replace(PINNED.haproxy!, of.haproxy));
        const now = held[`${hub ? name.replace(/^library\//, '') : `${host}/${name}`}:${reference}`] ?? null;
        return now === null ? answer(404) : typeof now === 'number' ? answer(now) : answer(200, '', now === '' ? [] : [[/^docker-content-digest$/, now]]);
    };
    return { tree, ask, asked, standings: async (today = DAY) => new Map((await standings(tree, ask, today)).map((standing) => [standing.key, standing])) };
}

const REPO = join(import.meta.dirname, '../../..');

/** What ./tools/current is made of, but for the table of things. */
const PROGRAM = ['tools/current', 'tools/node', 'tools/script.ts', 'tools/files.ts', 'tools/text.ts', 'tools/pins/current.ts', 'tools/pins/places.ts', 'tools/pins/sources.ts', 'tools/pins/registry.json'];

/** A new repository that holds ./tools/current and these files, and its path. Its table excuses nothing: EXCEPTIONS names sentences of this one. */
export function repositoryWith(files: Readonly<Record<string, string>>): string {
    const repo = mkdtempSync(join(tmpdir(), 'pins-'));
    execFileSync('git', ['init', '-q'], { cwd: repo });
    for (const path of PROGRAM) cpSync(join(REPO, path), join(repo, path));
    const table = readFileSync(join(REPO, 'tools/pins/things.ts'), 'utf8').replace(/(EXCEPTIONS: readonly Exception\[\] = \[)[\s\S]*?(\n\];)/, '$1$2');
    for (const [path, held] of Object.entries({ 'package.json': '{ "type": "module" }\n', 'tools/pins/things.ts': table, ...files })) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), held);
    }
    return repo;
}

/** A command of the repository's, or of another's, run on its tree as a process of its own where no page is there to read (noPages.ts): its exit,
 * what it said, and each address it asked. */
export async function ranAlone(command: string, args: readonly string[], env: NodeJS.ProcessEnv, repo = REPO): Promise<{ readonly status: unknown; readonly stdout: string; readonly stderr: string; readonly asked: readonly string[] }> {
    const NODE_OPTIONS = `${process.env['NODE_OPTIONS'] ?? ''} --import=${pathToFileURL(join(import.meta.dirname, 'noPages.ts')).href}`;
    const child = spawn(join(repo, command), args, { cwd: repo, env: { ...process.env, GENESYSBRAIN_NODE_BIN: process.execPath, ...env, NODE_OPTIONS }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
    const [[status], stdout, stderr, asked] = await Promise.all([once(child, 'close') as Promise<unknown[]>, text(child.stdout!), text(child.stderr!), text(child.stdio[3] as Readable)]);
    return { status, stdout, stderr, asked: asked.split('\n').slice(0, -1) };
}
