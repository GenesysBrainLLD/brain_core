// The change rows' owners the lessons' worlds derive, under a key of their own, as the processes derive them from their setting
// (services/core/src/process/settings.ts, the owner key; repositories/changeOwners.ts).

import { Buffer } from 'node:buffer';
import { changeOwnersOf } from '../changeOwners.ts';

/** The lessons' owner key: 32 bytes, as a setting's file holds one at the least. */
export const TEST_OWNER_KEY: Uint8Array = Buffer.from('TEST the lessons own owner key..', 'utf8');

export const TEST_CHANGE_OWNERS = changeOwnersOf(TEST_OWNER_KEY);
