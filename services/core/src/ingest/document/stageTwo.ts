// A version's second stage: its brief, which a model writes from the passages its first stage saved, masked as its source was, in one
// transaction that moves the document's row from stage 1 to stage 2 on the fingerprint the stage read. THE ORDER: the mark is read with
// the source, before the model reads it; the brief is generated and masked, its texts retyped by the registry's types as soon as the
// masker answers, and its tags and its attribution read off them so (derivedWrite.ts); the transition names that mark and that
// fingerprint; the derived write is saved with the stage, its identities claimed -- those its stored texts name, no other -- and the
// claim's verdict held to the types the brief was retyped by, before the brief is written. Started again -- the mark moved, the Space's
// epoch rotated since the masker sealed, a type corrected since the stage read it --, the stage reads its source again and generates
// again: never a text generated before masked again, nor written under a mark read after it was generated. A memory said asks no brief
// (brief.ts), nor a typed write.

import type { ProjectRef } from '../../../../../packages/model-client/src/index.ts';
import type { Database } from '../../../../../packages/db/src/index.ts';
import type { MaskerChannel } from '../../masker/channel.ts';
import {
    StageEpochStale, StageRefused, StageStoreFailure, readStageLaterSource, runStage, type BriefWait, type StageJob,
} from '../../repositories/documentStages.ts';
import { readTypeMap } from '../../repositories/ingestJobs.ts';
import { stageJobOf } from '../contract.ts';
import { BRIEF_CALLER, generateBrief } from './brief.ts';
import type { GeneratingModel } from './derived.ts';
import { TypesCorrected, derivedFamily, derivedMasker, heldAsRead, namedOnly, withinSourceBudget, type MaskedDerivedWrite } from './derivedWrite.ts';
import { daterangeText } from './periods.ts';
import { STAGE_RESTARTS, StageKeptMoving, endedUnwritten, type StageOutcome } from './stageOne.ts';

/** What a later stage is given: the database, the model, the masker's channel, and the clock; a second stage embeds nothing (stageThree.ts, its vectors' ports). */
export type StageLaterPorts = {
    readonly db: Database;
    readonly model: GeneratingModel;
    readonly masker: Pick<MaskerChannel, 'derivedMask'>;
    readonly project: ProjectRef;
    readonly signal: AbortSignal;
    /** How long a brief waits for a newer version received to replace its own; it waits for none where none is given. */
    readonly briefWait?: BriefWait | undefined;
    readonly now: () => Date;
};

/**
 * A version's second stage, its attempt whole: read the source and the mark, generate and mask the brief, commit; again where what it read moved. Not begun, and no
 * model called, where a newer version received may still replace its own (documentStages.ts, newerToCome), unless it asks no brief.
 */
export async function runStageTwo(ports: StageLaterPorts, job: StageJob): Promise<StageOutcome> {
    for (let restart = 0; restart < STAGE_RESTARTS; restart++) {
        const source = await readStageLaterSource(ports.db, job, ports.briefWait);
        if (source === null) return endedUnwritten(ports, job, 'left');
        const { document } = source;
        if (document.version !== job.version) return endedUnwritten(ports, job, 'left');
        if (document.stage >= 2) return endedUnwritten(ports, job, 'done');
        if (document.stage !== 1 || document.sourceFingerprint === null) return endedUnwritten(ports, job, 'left');
        const said = (document.source === 'said' && document.sourceDoc.startsWith('mem_')) || document.typedRecords !== null;
        if (source.newerToCome && !said) return { kind: 'waits' };
        const { mark } = document;
        const fingerprint = document.sourceFingerprint;
        const masker = derivedMasker(ports.masker, job, source.material, ports.signal, (ids, whole) => readTypeMap(ports.db, job.projectId, ids, whole));
        const family = derivedFamily(job.documentId, job.version, 'brief');
        const generated = await generateBrief({
            model: ports.model,
            maskDerived: (derived, from) => masker(family, `${BRIEF_CALLER}${job.documentId}`, derived, from),
            sourceWithin: (from) => withinSourceBudget(source.material, from),
        }, {
            passages: source.passages, documentId: job.documentId, project: ports.project, said,
        });
        const write = generated.write === null ? null : namedOnly(generated.write as MaskedDerivedWrite, generated.tags);
        try {
            const committed = await runStage(ports.db, job, ports.now, mark, async (stage) => {
                // What the stage left of its brief, refused or cut to hold it within the masker's bounds, by why, on the row with the stage.
                if (!await stage.transitionToLater(2, mark, fingerprint, { briefResidue: generated.residue }, source.material.registryGeneration, 'none')) return null;
                await stage.gate(write === null ? [] : [write.epoch]);
                if (generated.brief !== null && write !== null) {
                    // The brief's derived write saved, its claim's verdict the one its texts were retyped by, or the stage reads again.
                    if (!heldAsRead(write, await stage.saveDerivedWrite(write))) throw new TypesCorrected();
                    await stage.writeBrief({
                        brief: generated.brief, briefNs: write.namespace,
                        documentPeriod: generated.period === null ? null : daterangeText(generated.period), documentPeriodLabel: generated.period?.label ?? null,
                        issued: generated.issued,
                        tags: [...generated.tags], erasureKeys: [...generated.erasureKeys], pieceKeys: [...generated.pieceKeys], valueSubjects: generated.valueSubjects,
                        personalTags: [...generated.personalTags],
                    }, generated.vocabulary);
                }
                await stage.enqueueNext(stageJobOf(job.documentId, job.version, 3));
                return { written: generated.brief === null ? 0 : 1 };
            });
            if (committed.kind === 'marked' || committed.kind === 'moved') continue;
            return committed.kind === 'committed' ? { kind: 'committed', written: committed.value.written } : { kind: committed.kind };
        } catch (error) {
            if (error instanceof StageRefused) return { kind: 'refused', outcome: { reason: error.reason } };
            // A rotation of the Space's epoch since the masker sealed, or a type corrected since the stage read it: the stage reads and
            // generates again.
            if (error instanceof StageEpochStale || error instanceof TypesCorrected) continue;
            if (error instanceof StageStoreFailure && (error.code === 'GB002' || error.code === '57014')) continue;
            throw error;
        }
    }
    throw new StageKeptMoving();
}
