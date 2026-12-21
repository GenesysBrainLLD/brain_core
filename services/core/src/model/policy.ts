// What the core's model port knows of its calls besides the client's completion: the models' settings as a start of the core reads
// them, the purposes its own (ports.ts, CORE_PURPOSES), the key the file's its setting names. Nothing here names a provider or a model:
// the models are the settings'.

import { MODEL_SETTINGS, SettingRefused, modelSettingNames, readModelSettings, type ChatPurpose, type ModelSettings } from '../../../../packages/model-client/src/index.ts';
import { namesTheSpaceModel } from '../embedding/space.ts';
import { secretFileLine } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { CORE_SETTINGS, MODEL_KEY, StartRefused } from '../process/names.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { CORE_PURPOSES } from './ports.ts';

/**
 * The models' settings as a start of the core's reads them, or StartRefused by the first one missing or wrong: the client's for `purposes`
 * -- the core's own, or every one where `./tools/models` checks them all -- and the embeddings', its key the file's its setting names (never
 * the environment's), the embeddings' width the columns' and its model the one space's the rows are in.
 */
export function readModels(environment: Readonly<Record<string, string | undefined>>, purposes: readonly ChatPurpose[] = CORE_PURPOSES): ModelSettings {
    const key = secretFileLine(CORE_SETTINGS.modelKeyFile, environment[CORE_SETTINGS.modelKeyFile]);
    const of = { purposes, dimensions: EMBEDDING_DIMENSIONS };
    const named = Object.fromEntries(modelSettingNames(of).map((name) => [name, environment[name]]));
    try {
        const settings = readModelSettings({ ...named, [MODEL_KEY]: key }, of);
        if (!namesTheSpaceModel(settings.embedding.model)) throw new SettingRefused(MODEL_SETTINGS.embeddingModel, 'not_the_space');
        return settings;
    } catch (error) {
        if (!(error instanceof SettingRefused)) throw error;
        throw new StartRefused(error.setting === MODEL_KEY ? CORE_SETTINGS.modelKeyFile : error.setting, error.reason);
    }
}
