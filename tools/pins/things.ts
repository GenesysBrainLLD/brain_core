// What the product, its CI and its guides are pinned to: each thing, what it is for, the line it stays on, what stands before its version
// wherever the tree writes one, and where its own project says what is newest. The places are read off the tree by these names (places.ts),
// never listed here. The workflows' actions and the masker's two runtimes are no rows: they are read off the workflows' `uses:` and off the
// runtimes' projects, so that a new one is looked at the day it is written.

import {
    debianEnd, debianUpdates, githubReleases, haproxyEnd, haproxyReleases, kubernetesEnd, nodeEnd, nodeReleases, pgvectorReleases, postgresEnd,
    postgresReleases, pythonEnd, pythonReleases, ubuntuEnd, type Ends, type Releases,
} from './sources.ts';

/** One thing the tree pins. */
export interface Thing {
    readonly key: string;
    readonly name: string;
    /** What it is for, to whoever has never seen the repository. */
    readonly use: string;
    /** The line it stays on, in its project's own numbers; null where the newest of all is the one to have. */
    readonly line: string | null;
    /** What stands before its version, in any case: a regular expression's source. */
    readonly written: string;
    /** Its version whole, where it is not three numbers: a regular expression's source. */
    readonly version?: string;
    /** Another name of its line, as Debian's releases have. */
    readonly alias?: string;
    /** A file that holds nothing but its version, as version managers read one: a regular expression's source. */
    readonly file?: string;
    /** Its image, as a registry names it, Docker Hub's with neither its address nor `library/`. */
    readonly image?: string;
    /** Its image's tag at a version, where it is not the pinned one with its number changed. */
    readonly tag?: (version: string) => string;
    /** Its project's releases; absent where the tree pins no release of it, but an image that its registry builds again, or its line alone. */
    readonly releases?: Releases;
    /** Whether it moves nearly every week, so that a further move says nothing new to who knows that it is behind. */
    readonly rolling?: true;
    /** Until when its project corrects the line; absent where no page of its project says it. */
    readonly end?: Ends;
}

const VERSION = /^v?(\d+\.\d+\.\d+)$/;

export const THINGS: readonly Thing[] = [
    {
        key: 'node', name: 'Node.js', line: '24', written: String.raw`node(?:\.?js)?`, image: 'node', file: String.raw`\.(?:nvmrc|node-version)`,
        use: 'runs the core, the masker and every tool of the repository', releases: nodeReleases, end: nodeEnd,
    },
    {
        key: 'postgres', name: 'PostgreSQL', line: '17', written: String.raw`(?:postgres(?:ql)?|pg|psql)(?:-(?:server-dev|client)-17)?`, version: String.raw`\d+\.\d+`,
        use: 'the database; its version comes with pgvector\'s image', releases: postgresReleases, end: postgresEnd,
    },
    {
        key: 'pgvector', name: 'pgvector', line: null, written: 'pgvector', image: 'pgvector/pgvector',
        // Without the name of its Debian, a tag moves to the next one with a new release, and the image is built on Debian 12's packages.
        tag: (version) => `${version}-pg17-bookworm`,
        use: 'the database\'s vectors; the database\'s image is built on its own', releases: pgvectorReleases,
    },
    {
        key: 'pg_textsearch', name: 'pg_textsearch', line: null, written: 'pg_textsearch',
        use: 'the database\'s search by words', releases: githubReleases('timescale/pg_textsearch', VERSION),
    },
    {
        key: 'pgbouncer', name: 'PgBouncer', line: null, written: 'pgbouncer',
        use: 'the pooler between the core and the database', releases: githubReleases('pgbouncer/pgbouncer', /^pgbouncer_(\d+)_(\d+)_(\d+)$/),
    },
    {
        key: 'haproxy', name: 'HAProxy', line: '3.4', written: 'haproxy', image: 'haproxy',
        use: 'the front, where an installation is reached', releases: haproxyReleases, end: haproxyEnd,
    },
    {
        key: 'debian', name: 'Debian', line: '12', alias: 'bookworm', written: 'debian', version: String.raw`\d+\.\d+`, image: 'debian',
        use: 'the system in the product\'s images', end: debianEnd,
    },
    {
        key: 'debian-archive', name: 'Debian\'s archive', line: null, written: String.raw`snapshot\.debian\.org/archive/debian(?:-security)?`, version: String.raw`\d{8}T\d{6}Z`,
        use: 'the packages the images install, as Debian held them at one instant', rolling: true, releases: debianUpdates,
    },
    {
        key: 'python', name: 'Python', line: '3.11', written: 'python', image: 'python', file: String.raw`\.python-version`,
        use: 'runs the masker\'s two models', releases: pythonReleases, end: pythonEnd,
    },
    {
        key: 'uv', name: 'uv', line: null, written: 'uv', image: 'ghcr.io/astral-sh/uv',
        use: 'installs the Python environments, each from its lock', releases: githubReleases('astral-sh/uv', VERSION),
    },
    {
        key: 'k3s', name: 'k3s', line: '1.37', written: '(?:install_)?k3s', version: String.raw`\d+\.\d+\.\d+(?:\+|%2B)k3s\d+`,
        use: 'the Kubernetes of an installation on a single host', releases: githubReleases('k3s-io/k3s', /^v(\d+\.\d+\.\d+\+k3s\d+)$/), end: kubernetesEnd,
    },
    {
        key: 'container-toolkit', name: 'NVIDIA\'s container toolkit', line: null, written: String.raw`(?:nvidia-container-toolkit|libnvidia-container1?)(?:-base|-tools)?`,
        use: 'gives the masker\'s containers the GPU', releases: githubReleases('NVIDIA/nvidia-container-toolkit', VERSION),
    },
    {
        key: 'device-plugin', name: 'NVIDIA\'s device plugin', line: null, written: String.raw`device[- ]plugin`, image: 'nvcr.io/nvidia/k8s-device-plugin',
        use: 'offers the GPU to the cluster', releases: githubReleases('NVIDIA/k8s-device-plugin', VERSION),
    },
    {
        key: 'keycloak', name: 'Keycloak', line: '26', written: 'keycloak', image: 'quay.io/keycloak/keycloak',
        use: 'the identity provider that the CI and the check of a release sign in with; an installation brings its own', releases: githubReleases('keycloak/keycloak', VERSION),
    },
    {
        key: 'ubuntu', name: 'Ubuntu', line: '24.04', written: 'ubuntu',
        use: 'the system of the CI\'s machines and of a single host', end: ubuntuEnd,
    },
];

/** A mention of a thing that pins nothing. */
export interface Exception {
    readonly path: string;
    /** Words of the line that names the version, which no other line of the file holds. */
    readonly words: string;
    readonly why: string;
}

export const EXCEPTIONS: readonly Exception[] = [
    { path: '.github/workflows/ci.yml', words: 'refuses a key pair that', why: 'what was seen on two versions' },
    { path: 'deploy/README.md', words: 'which came with 17.12', why: 'which Postgres an older release came with' },
    { path: 'deploy/README.md', words: 'where it is older than 17.12', why: 'a step for whoever comes from an older one' },
    { path: 'deploy/README.md', words: 'Where the Postgres before was older than 17.12', why: 'a step for whoever comes from an older one' },
    { path: 'deploy/README.md', words: 'Once a Keycloak older than 26.8.2 is raised', why: 'a step for whoever comes from an older one' },
    { path: 'deploy/README.md', words: 'where Keycloak is 26.8.2 or later', why: 'since when it asks for that step' },
    { path: 'docs/guide/install-mac.md', words: 'Where the Postgres before was older than 17.12', why: 'a step for whoever comes from an older one' },
    { path: 'docs/guide/install-mac.md', words: 'or pgvector 0.8.0 or later in', why: 'the oldest one the schema takes' },
    { path: 'docs/guide/install-mac.md', words: 'and pg_textsearch 1.7.0 or later', why: 'the oldest one the schema takes' },
    { path: 'docs/guide/install-mac.md', words: 'Postgres 0.15 to 0.27 GiB', why: 'the memory it held' },
    { path: 'docs/architecture/building-and-checking.md', words: 'Postgres since 17.12', why: 'since when it writes that entry' },
    { path: 'package.json', words: '"@types/node": "', why: 'the npm package of Node\'s types' },
    { path: 'packages/anchor/python/pyproject.toml', words: 'Programming Language :: Python ::', why: 'the Pythons the SDK\'s package runs on' },
    { path: 'docs/guide/sdks.md', words: 'From Python 3.13 on', why: 'one of the Pythons the SDK\'s package runs on' },
    { path: 'docs/guide/sdks.md', words: 'genesysbrain-python/', why: 'the SDK\'s own name and release' },
    { path: 'tools/identity-bench/sequences.judge.json', words: '"runtime": "', why: 'what the recording was made with' },
    { path: 'tools/db/textsearch.sh', words: 'postgresql-18/libpq-dev_', why: 'libpq, which PostgreSQL\'s packages take from its newest major' },
];
