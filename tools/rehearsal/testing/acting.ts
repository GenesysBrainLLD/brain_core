// What a step acts with, on an installation of which a lesson gives the parts (bare.ts), in a folder of its own that goes with the lesson.

import type { TestContext } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Halt } from '../counting.ts';
import type { RehearsalSettings } from '../environment.ts';
import { Ledger } from '../ledger.ts';
import { Rehearsal, nothingMade, type Made } from '../rehearsal.ts';
import { bare, turning, type Parts } from './bare.ts';

const SETTINGS = { core: 'https://core.example.invalid', environment: 'dev', issuer: 'i', appClient: 'app', anchorFile: '/a', caFile: '/ca.pem', hosts: new Map() };

export function acting(t: TestContext, made: Partial<Made> = {}, parts: Parts = {}, settings: Partial<RehearsalSettings> = {}) {
    const work = mkdtempSync(join(tmpdir(), 'rehearsal-acting-'));
    t.after(() => rmSync(work, { recursive: true, force: true }));
    const { at, clock } = turning();
    const halt = new Halt();
    const r = new Rehearsal({
        settings: { ...SETTINGS, ...settings } as RehearsalSettings, installed: bare({ clock, ...parts }), halt, ledger: Ledger.begun(join(work, 'ledger.json'), 'r1'), work, run: 'r1', browser: '/b',
    }, { ...nothingMade(), ...made });
    return { r, at, halt, work };
}
