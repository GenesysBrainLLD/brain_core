// Preloaded by --import in each process of a suite, so that a suite written on the TypeScript SDK's sources runs on the package a program
// installs (packages.ts): a module of this tree that the package holds is loaded from where it is installed, its JavaScript in the
// source's place, whichever module asks for it. Every other module of the suite's stays the tree's. The address it is preloaded by names
// the package's folder: onInstalled.ts?installed=<folder>.

import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = join(import.meta.dirname, '..', '..');
const installed = new URL(import.meta.url).searchParams.get('installed') as string;

registerHooks({
    resolve(specifier, context, nextResolve) {
        const found = nextResolve(specifier, context);
        if (!found.url.startsWith('file:')) return found;
        const path = relative(REPO, fileURLToPath(found.url));
        const held = join(installed, path.replace(/\.ts$/u, '.js'));
        return path.endsWith('.ts') && !path.startsWith('..') && existsSync(held) ? { ...found, url: pathToFileURL(held).href, format: 'module' } : found;
    },
});
