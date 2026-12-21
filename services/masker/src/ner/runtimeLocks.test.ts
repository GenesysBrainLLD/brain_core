// The NER runtime's two environments (services/masker/ner-runtime/): the CPU's, its own lock, and the one on Linux with an NVIDIA GPU
// (cuda13/), which a machine with that GPU syncs apart. Both pin one gliner2, one torch and one transformers, on one Python, and the
// GPU's lock holds torch's CUDA build of that version, from PyTorch's own index, where the CPU's holds no NVIDIA library.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const RUNTIME = join(import.meta.dirname, '..', '..', 'ner-runtime');
const read = (...path: string[]) => readFileSync(join(RUNTIME, ...path), 'utf8');

/** A pyproject's dependencies, each `name==version`, and its Python. */
function pinsOf(pyproject: string): { readonly dependencies: string[]; readonly python: string } {
    const list = /^dependencies = \[\n([\s\S]*?)\n\]/mu.exec(pyproject)?.[1] ?? '';
    return { dependencies: [...list.matchAll(/"([^"]+)"/gu)].map((m) => m[1]!).sort(), python: /^requires-python = "([^"]+)"/mu.exec(pyproject)?.[1] ?? '' };
}

/** The versions of `name` a lock holds. */
const lockedOf = (lock: string, name: string) => [...lock.matchAll(new RegExp(`^name = "${name}"\\nversion = "([^"]+)"`, 'gmu'))].map((m) => m[1]!);

test('the GPU\'s environment pins what the CPU\'s does, on one Python', () => {
    const cpu = pinsOf(read('pyproject.toml'));
    assert.deepEqual(pinsOf(read('cuda13', 'pyproject.toml')), cpu);
    assert.deepEqual(cpu.dependencies.map((d) => d.split('==')[0]), ['gliner2[local]', 'torch', 'transformers']);
});

test('the GPU\'s lock holds torch\'s CUDA build of the version pinned, and NVIDIA\'s libraries; the CPU\'s none of them', () => {
    const version = pinsOf(read('pyproject.toml')).dependencies.find((d) => d.startsWith('torch=='))!.split('==')[1]!;
    const gpu = read('cuda13', 'uv.lock');
    const cpu = read('uv.lock');
    assert.deepEqual(lockedOf(gpu, 'torch'), [`${version}+cu130`]);
    assert.match(gpu, /^name = "nvidia-cudnn-cu13"$/mu);
    assert.doesNotMatch(cpu, /^name = "nvidia-/mu);
    assert.ok(lockedOf(cpu, 'torch').every((v) => v === version || v === `${version}+cpu`), JSON.stringify(lockedOf(cpu, 'torch')));
});
