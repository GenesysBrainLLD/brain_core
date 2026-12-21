// The words a table's header names its columns with, read by the tables' reader (table.ts) to find a header and the role of each
// column: a place's, a date of birth's, a postcode's, a ZIP code's, a street's, a phone's, and the words a cell under a place's column
// is no town's name by. Their values are the model's to read, and no rule reads these words: the reader reads them so that it finds a
// table's header and its columns for the rules it reads a cell for -- the floor's identifiers and the amounts, which a rule reads under
// their column's header only through the reader.

import { SPACE } from './separators.ts';
import { COMMON_WORDS, FUNCTION_WORDS } from './words.ts';

/** The apostrophes a name holds: the straight one, the typographic one, the left quote OCR writes for it, the modifier letter. */
const APOSTROPHES = `'’‘ʼ`;

/** The words that name a postcode, in any case: a table's header reads them too (table.ts). */
export const POSTCODE_LABEL = String.raw`(?:postcode|post${SPACE}{1,32}code)`;

/**
 * A US ZIP code, alone, is taken only where the text names it: "ZIP 02108", "my zip code is 94110", "ZIP+4: 94110-1234", "ZIP-code",
 * "Zip Code #:", "ZIP#:", "ZIP/Postal", on the line below its label too (separators.ts, toItsValue). The words that name one are a table's
 * header's too (table.ts).
 */
export const ZIP_LABEL =String.raw`(?:zip${SPACE}{0,32}\+${SPACE}{0,32}4(?:${SPACE}{1,32}code)?|zip(?:(?:${SPACE}{0,32}|-)codes?)?(?:${SPACE}{0,32}/${SPACE}{0,32}postal(?:${SPACE}{1,32}code)?)?|postal(?:${SPACE}{1,32}|-)codes?(?:${SPACE}{0,32}/${SPACE}{0,32}zip(?:${SPACE}{0,32}code)?)?)`;

/** The words that put a street in lower case at an address, each space of them any SPACE: a table's header reads them too (table.ts). */
export const STREET_LABEL = String.raw`(?:${['live at', 'lives at', 'living at', 'lived at', 'address(?: is)?:?', 'located at', 'deliver(?:ed)? to',
    'ship(?:ped)? to', 'send (?:it )?to', 'sent (?:it )?to', 'moved to', 'staying at', 'come to', 'meet (?:me )?at', 'office is at']
    .map((words) => words.replaceAll(' ', SPACE)).join('|')})`;

/** The words that name a date of birth before it, in any case: a table's header reads them too (table.ts). */
export const BIRTH_LABEL = String.raw`(?:dates?${SPACE}of${SPACE}birth|d\.o\.b\.?|dob|born|birth${SPACE}?date)`;

const TRIGGERS = new Set([
    'phone', 'phones', 'telephone', 'tel', 'ph', 'mobile', 'mob', 'cell', 'cellphone', 'landline', 'fax', 'call',
    'ring', 'dial', 'text', 'sms', 'whatsapp',
]);

/** The triggers, in any case: a table's header reads them too (table.ts). */
export const PHONE_LABEL = `(?:${[...TRIGGERS].join('|')})`;

/**
 * The words a model marks as a place and that name none, matched whole, lowercase. Not "capital": the corpus's firms
 * named "Silverline Capital" lost their second word to it (3 organizations more in clear on the dev split).
 */
const PLACE_WORDS: ReadonlySet<string> = new Set([
    'city', 'town', 'village', 'county', 'state', 'country', 'region', 'province', 'district', 'borough',
    'hometown', 'home town', 'home city', 'port', 'coast', 'place', 'location', 'birthplace', 'place of birth',
    'city of birth', 'cities', 'towns', 'places', 'locations', 'countries', 'counties', 'states', 'regions',
    // A list's header of places, which the model marks as a name ("Branches:").
    'villages', 'destinations', 'branches', 'offices', 'stops', 'sites', 'stores', 'depots', 'campuses',
]);

const FIELD_LABELS = ['city', 'town', 'village', 'county', 'state', 'province', 'country', 'region', 'place of birth', 'city of birth',
    'country of birth', 'birthplace', 'hometown', 'home town', 'location'];

/** A form's labels of a place, in any case, the longest first: a table's header reads them too (table.ts). */
export const PLACE_LABEL = `(?:${[...FIELD_LABELS].sort((a, b) => b.length - a.length).map((label) => label.split(' ').join(`${SPACE}+`)).join('|')})`;

/**
 * The form's labels that name nothing but a place, whose column a town is written under in lower case as often
 * (table.ts): not "state", "region" nor "location", which head a work's states, a firm's areas and its ways of working
 * as often ("doing", "emea", "wfh").
 */
const ONLY_A_PLACE: ReadonlySet<string> = new Set(FIELD_LABELS.filter((label) => !['state', 'region', 'location'].includes(label)));

/**
 * The places a building or a room is, which a list or a frame never takes for a town's name: an itinerary's "Museum" and
 * "Hotel" beside "London" and "Paris", "stayed in Room 4".
 */
const VENUE_WORDS: ReadonlySet<string> = new Set([
    'museum', 'hotel', 'motel', 'hostel', 'airport', 'station', 'beach', 'park', 'gallery', 'restaurant', 'cafe', 'café', 'bar',
    'pub', 'cinema', 'theatre', 'theater', 'church', 'cathedral', 'castle', 'market', 'mall', 'hospital', 'clinic', 'school',
    'college', 'university', 'library', 'zoo', 'aquarium', 'stadium', 'arena', 'office', 'home', 'work', 'gym', 'harbour', 'harbor',
    'centre', 'center', 'hall', 'spa', 'venue', 'reception', 'lobby', 'room',
    // The rooms and stores of a house or a firm, which a column "Location" lists ("| Asset | Location |" over "Basement").
    'basement', 'warehouse', 'attic', 'garage', 'loft', 'shed', 'cellar', 'kitchen', 'bathroom', 'bedroom', 'lounge', 'garden',
    'yard', 'lab', 'laboratory', 'workshop', 'storeroom', 'depot', 'site', 'pantry', 'hallway', 'cupboard', 'drawer', 'floor',
    'closet', 'cabinet', 'shelf', 'locker',
]);

/** The months: of the words of the calendar, the ones a town is also named ("City: March", the town of Cambridgeshire). */
const MONTHS = new Set(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);

/**
 * The words a form's field or a list holds where it names no place: a status, a way of working, a blank ("State: Open",
 * "Location: Remote", "THE STATE IS READY.", a "Locations:" list of "Remote", "Hybrid", "Onsite").
 */
const STATUS_WORDS: ReadonlySet<string> = new Set([
    'open', 'closed', 'pending', 'active', 'inactive', 'ready', 'done', 'complete', 'approved', 'rejected', 'remote',
    'hybrid', 'onsite', 'on-site', 'online', 'offline', 'unknown', 'tbd', 'tba', 'none', 'global', 'worldwide', 'various',
    'multiple', 'other', 'any', 'emergency', 'entry', 'main office', 'head office', 'zoom',
    // A work's states, which a column "State" lists ("| Document | State |" over "Draft" and "Published").
    'draft', 'published', 'archived', 'blocked', 'merged', 'review', 'in review', 'in progress', 'backlog', 'todo', 'to do',
    'cancelled', 'canceled', 'deferred', 'on hold', 'resolved', 'new', 'scheduled', 'completed', 'submitted', 'accepted',
    'declined', 'failed', 'passed', 'live', 'staging', 'production', 'paused', 'delayed', 'stalled', 'waiting', 'abandoned',
    'shipped', 'queued', 'running', 'stopped', 'idle', 'ongoing', 'proposed', 'primary', 'secondary',
    // A field's blanks, which a column "City" holds in lower case where no town is given: "tbc", "same as above", "withheld".
    'na', 'tbc', 'nil', 'same as above', 'see above', 'as above', 'ditto', 'withheld', 'prefer not to say', 'see notes',
    'blank', 'missing', 'unspecified', 'varies', 'everywhere', 'anywhere', 'nowhere', 'somewhere',
]);

/** Each SPACE of a name, read as the ASCII space by the lists of words below. */
const SPACES = new RegExp(SPACE, 'gu');

/**
 * Whether a name a frame found is a place's name, and not a word that names nothing, a building, nor a letter alone
 * ("N/A"). `named`: the frame names a place outright -- a form's label, a list's header --, where a month is a town's
 * name ("City: March", the town of Cambridgeshire); elsewhere it is the month, and "City: Monday" names nothing.
 */
function isName(name: string, named = false): boolean {
    const lower = name.toLowerCase().replace(SPACES, ' ');
    const words = lower.split(' ');
    // A room or a store of a house or a firm by its last word: "Comms Room", "Ground Floor".
    if (words.length > 1 && VENUE_WORDS.has(words.at(-1)!)) return false;
    // A month by its name alone, the common words aside: "may", "june", "april" and "august" are first names, in no list of
    // words, and "we moved in May" is a time.
    return !PLACE_WORDS.has(lower) && (MONTHS.has(lower) ? named : !COMMON_WORDS.has(lower)) && !STATUS_WORDS.has(lower) && !VENUE_WORDS.has(lower)
        && !FUNCTION_WORDS.has(lower.split(' ')[0]!) && (lower.match(/\p{L}/gu) ?? []).length > 1;
}

/** A cell's whole text as up to four words of letters, a separator or two between them, in any case. */
const IN_A_CELL = new RegExp(String.raw`^\p{L}[\p{L}\p{M}${APOSTROPHES}-]*(?:${SPACE}{1,2}\p{L}[\p{L}\p{M}${APOSTROPHES}-]*){0,3}$`, 'u');

/**
 * Whether a table's cell under a column a place's label heads is a place's name, whatever its case (table.ts): "bath", "reading" and
 * "mobile" under "City", which the frames above, reading a capitalized name alone, leave in clear. The cell bounds the name, as no line of
 * prose does, so its case says nothing of where it ends; the words that name no place are left as a frame leaves them ("ready", "unknown", "remote").
 */
export function placeInACell(cell: string): boolean {
    return IN_A_CELL.test(cell) && isName(cell, true);
}

/** Whether a form's label of a place names nothing but a place (PLACE_LABEL's words, in any case). */
export function namesOnlyAPlace(label: string): boolean {
    return ONLY_A_PLACE.has(label.toLowerCase().split(SPACES).filter((word) => word !== '').join(' '));
}
