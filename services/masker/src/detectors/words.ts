// The English word lists the pipeline reads: data, versioned with the pipeline (a list changed is another masker, so its
// digest goes into masked_by: services/masker/src/maskedBy.ts), each here for its reader.
// - FUNCTION_WORDS and COMMON_WORDS: a word a PERSON span holds that is neither is one of its components, which the
//   propagation carries to their other occurrences (services/masker/src/pipeline/propagation.ts, components): "The" and
//   "Dear" are never a person's first name there. The function words at a phone's start are its label's ("Call me on"),
//   which the model's phone key passes over (services/masker/src/pipeline/modelValues.ts, phoneKey).
// - COMMON_FIRST_NAMES: a bare word the coreference reads as a first name, any other as a surname (pipeline/coreference.ts).
// - NAME_HOMOGRAPHS: first names that are also everyday words, which a person's erasure leaves alone in a text no key of the person's says
//   holds the name (pipeline/clearNames.ts, asAName). The propagation carries them as every name: a name in clear costs more than a word masked.

import { SealedSet } from '../sealed.ts';

/** The English function words, lowercase. */
export const FUNCTION_WORDS: SealedSet<string> = new SealedSet([
    // Articles and determiners.
    'a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'whose',
    'which', 'what', 'some', 'any', 'no', 'every', 'each', 'either', 'neither', 'all', 'both', 'few', 'many', 'much',
    'more', 'most', 'other', 'another', 'such', 'several', 'enough',
    // Pronouns.
    'i', 'me', 'mine', 'myself', 'you', 'yours', 'yourself', 'yourselves', 'he', 'him', 'himself', 'she', 'hers',
    'herself', 'it', 'itself', 'we', 'us', 'ours', 'ourselves', 'they', 'them', 'theirs', 'themselves', 'one', 'who',
    'whom', 'someone', 'somebody', 'something', 'anyone', 'anybody', 'anything', 'everyone', 'everybody', 'everything',
    'nobody', 'nothing', 'none',
    // Prepositions.
    'about', 'above', 'across', 'after', 'against', 'along', 'amid', 'among', 'around', 'as', 'at', 'before', 'behind',
    'below', 'beneath', 'beside', 'besides', 'between', 'beyond', 'by', 'despite', 'down', 'during', 'except', 'for',
    'from', 'in', 'inside', 'into', 'near', 'of', 'off', 'on', 'onto', 'opposite', 'out', 'outside', 'over', 'past',
    'per', 'since', 'than', 'through', 'throughout', 'till', 'to', 'toward', 'towards', 'under', 'underneath', 'until',
    'up', 'upon', 'versus', 'via', 'with', 'within', 'without',
    // Conjunctions.
    'and', 'but', 'or', 'nor', 'so', 'yet', 'because', 'although', 'though', 'while', 'whereas', 'if', 'unless',
    'whether', 'once', 'whenever', 'wherever',
    // Auxiliaries and modals, but the two that are first names (will, may).
    'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does', 'did', 'done',
    'can', 'could', 'shall', 'should', 'would', 'must', 'might', 'ought',
    // The other words that ask and point.
    'when', 'where', 'why', 'how', 'here', 'there', 'then', 'now', 'not', 'also', 'just', 'only', 'very', 'too', 'quite',
    'rather', 'again', 'ever', 'never', 'always', 'often', 'still', 'already', 'soon',
]);

/** Words a model may mark as a name and that are not one, matched whole, lowercase. */
export const COMMON_WORDS: SealedSet<string> = new SealedSet([
    // Greetings and closings.
    'hi', 'hey', 'hello', 'hiya', 'howdy', 'dear', 'regards', 'cheers', 'thanks', 'thank you', 'thx', 'best',
    'best regards', 'kind regards', 'warm regards', 'many thanks', 'sincerely', 'yours', 'yours sincerely',
    'yours faithfully', 'faithfully', 'respectfully', 'best wishes', 'all the best', 'take care', 'good morning',
    'good afternoon', 'good evening', 'good night', 'morning', 'afternoon', 'evening', 'welcome', 'sorry', 'please', 'ok',
    'okay', 'yes', 'sure', 'great', 'congrats', 'congratulations', 'goodbye', 'bye', 'see you',
    // What a message or a document says of itself.
    'attn', 'attention', 'fyi', 're', 'fw', 'fwd', 'ps', 'cc', 'bcc', 'subject', 'note', 'notes', 'update', 'reminder',
    'urgent', 'important', 'asap', 'agenda', 'minutes', 'apologies', 'action', 'actions', 'summary', 'invoice', 'statement',
    // Words that open a sentence.
    'however', 'meanwhile', 'moreover', 'furthermore', 'yesterday', 'today', 'tomorrow', 'tonight', 'regarding',
    'overall', 'unfortunately', 'fortunately', 'finally', 'firstly', 'secondly', 'lastly', 'additionally', 'otherwise',
    'anyway', 'therefore', 'instead', 'perhaps', 'maybe', 'hopefully', 'honestly', 'actually', 'basically', 'indeed',
    // The calendar, but the months and days that are names (april, may, june, august, jun, sun).
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'mon', 'tue', 'tues', 'wed', 'thu',
    'thur', 'thurs', 'fri', 'sat', 'january', 'february', 'march', 'july', 'september', 'october', 'november',
    'december', 'jan', 'feb', 'mar', 'apr', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
    // Job titles.
    'ceo', 'cfo', 'coo', 'cto', 'cio', 'cmo', 'vp', 'svp', 'evp', 'director', 'manager', 'president', 'chairman',
    'chairwoman', 'chair', 'founder', 'cofounder', 'partner', 'associate', 'analyst', 'engineer', 'accountant',
    'recruiter', 'consultant', 'officer', 'head', 'lead', 'supervisor', 'assistant', 'secretary', 'treasurer', 'counsel',
    'attorney', 'lawyer', 'solicitor', 'barrister',
    // A title alone, which is nobody.
    'mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'sir', 'dame', 'madam', 'mister', 'doctor', 'professor',
    // The means of payment.
    'paypal', 'venmo', 'zelle', 'amex', 'visa', 'mastercard', 'apple pay', 'google pay', 'bacs', 'chaps', 'ach', 'swift',
    'sepa', 'direct debit', 'standing order', 'bank transfer', 'wire transfer', 'cash', 'cheque', 'contactless',
]);

/**
 * Common first names, lowercase: the 100 most frequent of each sex among the births of 1926 to 2025, all 200, as the US Social Security
 * Administration's "Top names over the last 100 years" lists them (www.ssa.gov/oact/babynames/decades/century.html, read 2026-11-30),
 * a work of the US federal government, in the public domain.
 */
export const COMMON_FIRST_NAMES: SealedSet<string> = new SealedSet([
    'aaron', 'abigail', 'adam', 'alan', 'albert', 'alexander', 'alexis', 'alice', 'amanda', 'amber', 'amy', 'andrea',
    'andrew', 'angela', 'ann', 'anna', 'anthony', 'arthur', 'ashley', 'austin', 'ava', 'barbara', 'benjamin', 'betty',
    'beverly', 'billy', 'bradley', 'brandon', 'brenda', 'brian', 'brittany', 'bruce', 'bryan', 'caleb', 'cameron',
    'carl', 'carol', 'carolyn', 'catherine', 'charles', 'charlotte', 'cheryl', 'christian', 'christina', 'christine',
    'christopher', 'cynthia', 'daniel', 'danielle', 'david', 'deborah', 'debra', 'denise', 'dennis', 'diana', 'diane',
    'donald', 'donna', 'dorothy', 'douglas', 'dylan', 'edward', 'elijah', 'elizabeth', 'emily', 'emma', 'eric', 'ethan',
    'evelyn', 'frances', 'frank', 'gabriel', 'gary', 'george', 'gerald', 'gloria', 'grace', 'gregory', 'hannah',
    'harold', 'heather', 'helen', 'henry', 'isaac', 'isabella', 'jack', 'jacob', 'jacqueline', 'james', 'janet',
    'janice', 'jason', 'jean', 'jeffrey', 'jennifer', 'jeremy', 'jerry', 'jesse', 'jessica', 'joan', 'joe', 'john',
    'jonathan', 'jordan', 'jose', 'joseph', 'joshua', 'joyce', 'juan', 'judith', 'judy', 'julia', 'julie', 'justin',
    'karen', 'katherine', 'kathleen', 'kathryn', 'kayla', 'keith', 'kelly', 'kenneth', 'kevin', 'kimberly', 'kyle',
    'larry', 'laura', 'lauren', 'lawrence', 'liam', 'linda', 'lisa', 'logan', 'lori', 'lucas', 'luke', 'madison',
    'margaret', 'maria', 'marilyn', 'mark', 'martha', 'mary', 'mason', 'matthew', 'megan', 'melissa', 'michael',
    'michelle', 'nancy', 'natalie', 'nathan', 'nicholas', 'nicole', 'noah', 'olivia', 'pamela', 'patricia', 'patrick',
    'paul', 'peter', 'rachel', 'randy', 'raymond', 'rebecca', 'richard', 'robert', 'roger', 'ronald', 'ruth', 'ryan',
    'samantha', 'samuel', 'sandra', 'sara', 'sarah', 'scott', 'sean', 'sharon', 'shirley', 'sophia', 'stephanie',
    'stephen', 'steven', 'susan', 'teresa', 'terry', 'theresa', 'thomas', 'tiffany', 'timothy', 'tyler', 'victoria',
    'vincent', 'virginia', 'walter', 'wayne', 'william', 'willie', 'zachary',
]);

/**
 * First names that are also everyday words, lowercase. A person's erasure leaves one, alone, as written in a text no key of the person's says
 * holds the name (services/masker/src/pipeline/clearNames.ts, asAName): "the tenant will pay" keeps its verb at the erasure of a person named Will.
 */
export const NAME_HOMOGRAPHS: SealedSet<string> = new SealedSet([
    'will', 'may', 'june', 'april', 'august', 'bill', 'mark', 'rose', 'grace', 'hope', 'faith', 'joy', 'iris', 'ivy',
    'lily', 'max', 'sue', 'pat', 'art', 'rob', 'dawn', 'summer', 'autumn', 'sky', 'river', 'ray', 'frank', 'guy',
    'drew', 'chase', 'hunter', 'mason', 'jack', 'cliff', 'glen', 'heath', 'holly', 'ruby', 'amber', 'olive', 'pearl',
    'violet', 'crystal', 'sandy', 'penny', 'rich', 'sunny', 'wade', 'king', 'page', 'carol', 'eve', 'jean', 'gene',
    'harmony', 'melody', 'honey', 'cherry', 'ginger', 'mercy', 'patience', 'florence', 'austin', 'charlotte', 'victoria',
]);
