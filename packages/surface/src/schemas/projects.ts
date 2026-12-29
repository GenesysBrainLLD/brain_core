// The projects and their Spaces: what a creation of either takes and answers, what the discovery of the workspaces lists (GET /v1/projects),
// a project's settings, and its people -- who administers it, and the members of its Spaces --, which its administrators change. A person is
// named by the subject the identity provider gives them, in a body and never in a path or a query, and kept as given.
//
// THE IDS ARE THE SERVER'S. A creation names no id: the core mints a project's, `prj_` and 24 lowercase hex, and a Space's, `space_`
// and 24 lowercase hex (packages/seal, MINTED_PROJECT_ID and MINTED_SPACE_ID), and answers it. A name is a label a human
// reads, kept as given: at least 3 UTF-16 code units, as the schema's CHECKs count (projects_project_name_min,
// clusters_cluster_name_min), and at most NAME_MAX, a bound of ours.

import { MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../../seal/src/formats.ts';
import { z, annotate, component } from '../zod.ts';
import { ACCOUNT_ID_MOST, NameRelease } from './common.ts';
import { PROFILE_VERSION_MOST, SWITCHABLE_CATEGORIES, WITHOUT_A_READER } from '../../../masker-wire/src/index.ts';

/** The longest name a creation takes, in UTF-16 code units: a bound of ours. */
export const NAME_MAX = 200;

/** The longest description a Space's creation takes, in UTF-16 code units: a bound of ours. */
export const DESCRIPTION_MAX = 2_000;

const name = () => annotate(z.string().min(3).max(NAME_MAX), { description: `A label a human reads, kept as given: 3 to ${NAME_MAX} UTF-16 code units.` });

export const ProjectCreate = component('ProjectCreate', annotate(z.strictObject({
    name: name(),
    account: annotate(z.string().min(1).max(ACCOUNT_ID_MOST), {
        description: 'The account the project belongs to, by its id, where the installation answers to an account service: needed of a caller who may create in more '
            + 'than one, which account_required names. An installation that answers to none refuses it, invalid_request.',
    }).optional(),
}), { description: "A project's creation: its name, and the account it belongs to where the installation has accounts. The id is the server's, and the caller its owner." }));

/** The categories a profile offers without a reader in this version, as the masker declares them: what its operation's summary names too. */
export const CATEGORIES_WITHOUT_A_READER = WITHOUT_A_READER.join(', ');

/** What a project's masking profile is, and what a change of it does: its members' description and its operation's. */
export const MASKING_PROFILE = "A project's masking profile: the categories of personal data its masking leaves in clear, every other one masked, "
    + 'none of the floor -- cards, bank accounts, IBANs, bank codes, national and tax numbers, passports and driving licences --, which every '
    + `profile masks. Offered without a reader in this version -- ${CATEGORIES_WITHOUT_A_READER} --, nothing reads a value as one of them, `
    + 'which stays in clear unless another reading masks it, whatever the profile; a profile may name them, stamped as any other. '
    + "Each change is a new version, which every masking of the project's requests and documents' stages read after it runs "
    + 'under and stamps. What was masked before stays masked, and a name that a call is handed stays masked where its category is now left in '
    + "clear: a page is handed the names its document's pages proposed first, then the project's newest, 2,048 in all; a question, those of the "
    + 'Spaces its asker reads. A change that masks again a category the profile before left in clear withholds each version masked so, and '
    + "refuses each page still held so, masked_under_a_weaker_profile: the document is its writer's to send again.";

const SWITCHABLE = z.enum(SWITCHABLE_CATEGORIES as [string, ...string[]]);

/** What the documents a change of the masking profile withheld are: the settings' member's description. */
const WITHHELD = "The project's documents this change withheld: each a version masked under a profile that left in clear a category the change "
    + 'masks again, which no read answers and no stage sends to a model, its records with it, until its document is sent again and masked under '
    + 'the profile then: the core holds no clear text to mask it again. None for a change that masks nothing again.';

export const MaskingProfile = component('MaskingProfile', annotate(z.looseObject({
    version: annotate(z.number().int().min(0).max(PROFILE_VERSION_MOST), { description: 'Its version: 0 where no administrator set one, then one more at each change.' }),
    off: annotate(z.array(SWITCHABLE), { description: 'The categories it leaves in clear, in the masker\'s order: none, every category masked.' }),
}), { description: MASKING_PROFILE }));

export const Project = component('Project', annotate(z.looseObject({
    projectId: annotate(z.string().regex(MINTED_PROJECT_ID), { description: "The project's id: minted by the server, prj_ and 24 lowercase hex." }),
    name: z.string(),
    role: annotate(z.enum(['owner', 'admin', 'member']), {
        description: "The caller's role in it: its owner; an administrator by a live grant; or a member of one of its live Spaces.",
    }),
    status: z.enum(['active', 'inactive', 'suspended', 'read_only']),
    ownerId: annotate(z.string(), { description: "The owner's subject." }),
    administrators: annotate(z.array(z.string()), {
        description: 'Who administers it, rebuilt at each read from the owner and the live grants: the owner first, then the holders of a live grant by their '
            + 'subject, each once, of the first 20 grants; listAdministrators answers them all, page after page.',
    }),
    recordExtraction: annotate(z.boolean(), { description: "Its records' switch: whether its documents' third stages extract their records, on by default (updateProject)." }),
    masking: MaskingProfile,
    createdAt: z.iso.datetime(),
}), { description: "A project, as the caller sees it: the discovery lists them, and a creation answers the project it made, whose owner the caller is." }));

export const ProjectPage = component('ProjectPage', annotate(z.looseObject({
    data: z.array(Project),
    nextCursor: z.string().nullable(),
}), { description: 'A page of the projects the caller owns, administers, or is a member of through a live Space, by their id.' }));

/** What a project's records' switch does, and what turning it off loses: its member's description and its operation's. */
export const RECORD_EXTRACTION = "Whether a document's third stage extracts its records: on by default. Off, a version's third stage asks no "
    + "model and writes no record; its tables' coverage is written all the same, every line counted unrecorded, and its records' residue "
    + 'counts every section unread. Versions committed before keep their records; a version whose third stage runs while it is off has '
    + 'none until it is sent again.';

export const MaskingProfileUpdate = component('MaskingProfileUpdate', annotate(z.strictObject({
    off: annotate(z.array(SWITCHABLE).max(SWITCHABLE_CATEGORIES.length).refine((list) => new Set(list).size === list.length, { message: 'Each category once' }), {
        uniqueItems: true,
        description: 'The categories the profile leaves in clear, in any order, each once: none masks every category. A category of the floor is refused.',
    }),
}), { description: 'A change of a project\'s masking profile, as JSON: {"off": ["person", "city"]}, the whole list of what it leaves in clear, '
    + '{"off": []} masking every category. The same list again, in any order, makes no version. A change masks from the next write on; one '
    + 'that masks again a category a version was masked leaving in clear withholds that version until its document is sent again.' }));

/** The settings a change names: at least one, as its schema says to every client (anyOf) and its route's validation holds. */
const SETTINGS = ['recordExtraction', 'masking'] as const;

export const ProjectUpdate = component('ProjectUpdate', annotate(z.strictObject({
    recordExtraction: annotate(z.boolean(), { description: RECORD_EXTRACTION }).optional(),
    masking: MaskingProfileUpdate.optional(),
}).refine((body) => SETTINGS.some((setting) => body[setting] !== undefined), { message: 'A setting to change: recordExtraction, masking, or both' }), {
    anyOf: SETTINGS.map((setting) => ({ properties: { [setting]: {} }, required: [setting] })),
    description: "A change of a project's settings: its records' switch, its masking profile, or both. The last write wins.",
}));

export const ProjectSettings = component('ProjectSettings', annotate(z.looseObject({
    projectId: annotate(z.string().regex(MINTED_PROJECT_ID), { description: "The project's id." }),
    recordExtraction: annotate(z.boolean(), { description: "Its records' switch, as the change left it." }),
    masking: MaskingProfile,
    withheld: annotate(z.number().int().min(0), { description: WITHHELD }),
}), { description: "A project's settings, as a change of them left them." }));

export const SpaceCreate = component('SpaceCreate', annotate(z.strictObject({
    name: name(),
    description: annotate(z.string().max(DESCRIPTION_MAX), { description: `What the Space holds, for a human: ${DESCRIPTION_MAX} UTF-16 code units at most.` }).optional(),
}), { description: "A Space's creation: its name, and a description. The id is the server's." }));

export const Space = component('Space', annotate(z.looseObject({
    spaceId: annotate(z.string().regex(MINTED_SPACE_ID), { description: "The Space's id: minted by the server, space_ and 24 lowercase hex." }),
    projectId: z.string().regex(MINTED_PROJECT_ID),
    name: z.string(),
    description: z.string().nullable(),
    createdAt: z.iso.datetime(),
}), { description: 'A Space of a project, its first epoch key minted by the masker and stored beside it.' }));

export const ReadableSpace = component('ReadableSpace', annotate(z.looseObject({
    spaceId: annotate(z.string().regex(MINTED_SPACE_ID), { description: "The Space's id, as a path or a search names it." }),
    name: z.string(),
    release: NameRelease,
}), { description: "A Space the caller may read: its id, its name and its project's release of names, the same beside each Space of the list." }));

export const ReadableSpaceList = component('ReadableSpaceList', annotate(z.looseObject({
    data: z.array(ReadableSpace),
}), { description: 'The Spaces of a project the caller may read, by their id: the very set a search admits for the caller, whole.' }));

export const Person = component('Person', annotate(z.strictObject({
    subject: annotate(z.string().min(1).max(2048), {
        description: 'The subject the identity provider gives the person, as GET /v1/credentials/current answers it to their own session: compared as '
            + 'it is, case and spaces included; not blank, no NUL, no unpaired surrogate, 2,048 bytes of UTF-8 at most.',
    }),
}), { description: 'The person an add or a removal names, whether they have signed in or not.' }));

export const Administrator = component('Administrator', annotate(z.looseObject({
    subject: z.string(),
    role: annotate(z.enum(['owner', 'admin']), { description: 'owner, who administers the project always; or admin, the holder of a grant in force.' }),
    grantedBy: annotate(z.string().nullable(), { description: "Who gave the grant in force, by their subject; the owner's null, whom no one granted it." }),
    grantedAt: annotate(z.iso.datetime().nullable(), { description: "When the grant in force was given; the owner's null." }),
}), { description: 'Who administers a project.' }));

export const AdministratorPage = component('AdministratorPage', annotate(z.looseObject({
    data: z.array(Administrator),
    nextCursor: z.string().nullable(),
}), { description: 'A page of who administers the project: the owner, then the holders of a grant in force by their subject.' }));

export const Member = component('Member', annotate(z.looseObject({
    subject: z.string(),
    addedBy: annotate(z.string(), { description: 'Who added the person, by their subject.' }),
    addedAt: annotate(z.iso.datetime(), { description: 'When the person was added.' }),
}), { description: 'A member of a Space.' }));

export const MemberPage = component('MemberPage', annotate(z.looseObject({
    data: z.array(Member),
    nextCursor: z.string().nullable(),
}), { description: "A page of a Space's members, by their subject." }));

export const Removal = component('Removal', annotate(z.looseObject({
    removed: annotate(z.boolean(), { description: 'Whether it ended a grant or a membership: false where the person held none.' }),
}), { description: 'What a removal came to.' }));
