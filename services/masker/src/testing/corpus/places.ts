// The places the corpus names: real cities, countries and regions (public geography, no person in it), and the parts
// the addresses are built from. An address is invented: a house number and a street name drawn here, in a real town
// with a postcode or ZIP of the town's real shape, so that a detector meets the formats it will meet, and no address
// is meant to be anyone's. The diacritics use the markup of names.ts.

import { decode } from './names.ts';

function list(text: string): readonly string[] {
    return Object.freeze(text.split('|').map((s) => decode(s.trim())).filter((s) => s !== ''));
}

/** Cities, standing alone as a LOCATION. */
export const CITIES = list('London|Manchester|Birmingham|Leeds|Liverpool|Bristol|Sheffield|Newcastle|Nottingham|Leicester'
    + '|Glasgow|Edinburgh|Aberdeen|Dundee|Cardiff|Swansea|Belfast|Oxford|Cambridge|Brighton|York|Bath|Exeter|Plymouth'
    + '|Norwich|Reading|Southampton|Portsmouth|Coventry|Inverness|New York|Los Angeles|Chicago|Houston|Phoenix|Philadelphia'
    + '|San Antonio|San Diego|Dallas|Seattle|Denver|Boston|Atlanta|Miami|Portland|Nashville|Detroit|Minneapolis|Pittsburgh'
    + '|Baltimore|Cleveland|Sacramento|Raleigh|Tampa|Salt Lake City|Kansas City|St. Louis|New Orleans|Honolulu|Anchorage'
    + '|Toronto|Vancouver|Montr{e\'}al|Dublin|Cork|Galway|Paris|Lyon|Marseille|Berlin|Munich|Hamburg|Frankfurt|Z{u:}rich'
    + '|Geneva|Vienna|Amsterdam|Rotterdam|Brussels|Antwerp|Madrid|Barcelona|Seville|Valencia|Lisbon|Porto|Rome|Milan|Naples'
    + '|Athens|Stockholm|Malm{o:}|Gothenburg|Oslo|Bergen|Copenhagen|Aarhus|Helsinki|Reykjav{i\'}k|Warsaw|Krak{o\'}w|Prague'
    + '|Budapest|Bucharest|{I.}stanbul|Ankara|Cairo|Lagos|Abuja|Accra|Nairobi|Kampala|Addis Ababa|Johannesburg|Cape Town'
    + '|Durban|Casablanca|Tunis|Dubai|Abu Dhabi|Doha|Riyadh|Karachi|Lahore|Mumbai|Delhi|Bangalore|Chennai|Kolkata|Hyderabad'
    + '|Dhaka|Colombo|Singapore|Kuala Lumpur|Jakarta|Bangkok|Hanoi|Manila|Hong Kong|Shanghai|Beijing|Shenzhen|Taipei|Seoul'
    + '|Busan|Tokyo|Osaka|Kyoto|Melbourne|Brisbane|Perth|Adelaide|Auckland|Wellington|S{a~}o Paulo|Rio de Janeiro'
    + '|Buenos Aires|Lima|Bogot{a\'}|Mexico City|Guadalajara|Monterrey|Kingston');

export const COUNTRIES = list('the United Kingdom|England|Scotland|Wales|Northern Ireland|Ireland|the United States|Canada|Mexico'
    + '|Brazil|Argentina|Chile|Peru|Colombia|France|Germany|Spain|Portugal|Italy|the Netherlands|Belgium|Switzerland|Austria'
    + '|Sweden|Norway|Denmark|Finland|Iceland|Poland|Czechia|Hungary|Romania|Greece|Turkey|Egypt|Nigeria|Ghana|Kenya|Ethiopia'
    + '|South Africa|Morocco|India|Pakistan|Bangladesh|Sri Lanka|China|Japan|South Korea|Vietnam|Thailand|Malaysia|Indonesia'
    + '|the Philippines|Australia|New Zealand');

export const REGIONS = list('California|Texas|Florida|Ohio|Oregon|Colorado|Arizona|Massachusetts|Illinois|Michigan|Minnesota'
    + '|Nevada|Utah|Maine|Vermont|Montana|Alaska|Hawaii|Yorkshire|Kent|Surrey|Essex|Cornwall|Devon|Cumbria|Lancashire'
    + '|Norfolk|Suffolk|Bavaria|Catalonia|Ontario|Quebec|Queensland|Tuscany|Provence');

/** "the United Kingdom" as a LOCATION is "United Kingdom": the article is outside the span. */
export function placeParts(place: string): { readonly article: string; readonly name: string } {
    return place.startsWith('the ') ? { article: 'the ', name: place.slice(4) } : { article: '', name: place };
}

/** A US town with its state and the first three digits of its ZIP codes. */
export const US_TOWNS: readonly (readonly [string, string, string])[] = [
    ['Springfield', 'IL', '627'], ['Austin', 'TX', '787'], ['Denver', 'CO', '802'], ['Seattle', 'WA', '981'],
    ['Portland', 'OR', '972'], ['Columbus', 'OH', '432'], ['Boston', 'MA', '021'], ['Chicago', 'IL', '606'],
    ['San Francisco', 'CA', '941'], ['Brooklyn', 'NY', '112'], ['Miami', 'FL', '331'], ['Atlanta', 'GA', '303'],
    ['Nashville', 'TN', '372'], ['Phoenix', 'AZ', '850'], ['Minneapolis', 'MN', '554'], ['Raleigh', 'NC', '276'],
    ['Madison', 'WI', '537'], ['Burlington', 'VT', '054'], ['Boise', 'ID', '837'], ['Albuquerque', 'NM', '871'],
    ['Richmond', 'VA', '232'], ['Omaha', 'NE', '681'], ['Tucson', 'AZ', '857'], ['Savannah', 'GA', '314'],
    ['Ann Arbor', 'MI', '481'], ['Plano', 'TX', '750'], ['Fresno', 'CA', '937'], ['Spokane', 'WA', '992'],
];

/** A UK town with the postcode areas and districts it has. */
export const UK_TOWNS: readonly (readonly [string, string, readonly string[]])[] = [
    ['London', 'E', ['1', '2', '8', '14', '17']], ['London', 'N', ['1', '7', '16', '19']], ['London', 'NW', ['1', '3', '5', '6']],
    ['London', 'SE', ['1', '10', '15', '22']], ['London', 'SW', ['4', '9', '11', '19']], ['London', 'W', ['4', '5', '12']],
    ['London', 'EC', ['1V', '2A', '4M']], ['London', 'WC', ['1H', '2N']], ['Leeds', 'LS', ['1', '2', '6', '11', '17']],
    ['Manchester', 'M', ['1', '4', '14', '20']], ['Birmingham', 'B', ['1', '5', '13', '29']], ['Bristol', 'BS', ['1', '3', '6', '8']],
    ['Liverpool', 'L', ['1', '8', '15', '17']], ['Sheffield', 'S', ['1', '7', '10', '11']], ['Newcastle upon Tyne', 'NE', ['1', '2', '6']],
    ['Nottingham', 'NG', ['1', '5', '7']], ['Leicester', 'LE', ['1', '2', '3']], ['Glasgow', 'G', ['1', '3', '12', '41']],
    ['Edinburgh', 'EH', ['1', '3', '6', '9']], ['Aberdeen', 'AB', ['10', '11', '15']], ['Cardiff', 'CF', ['10', '11', '24']],
    ['Swansea', 'SA', ['1', '2']], ['Belfast', 'BT', ['1', '7', '9']], ['Oxford', 'OX', ['1', '2', '4']],
    ['Cambridge', 'CB', ['1', '2', '4']], ['Brighton', 'BN', ['1', '2', '3']], ['York', 'YO', ['1', '10', '24']],
    ['Bath', 'BA', ['1', '2']], ['Exeter', 'EX', ['1', '2', '4']], ['Norwich', 'NR', ['1', '2', '3']], ['Reading', 'RG', ['1', '2', '4']],
    ['Southampton', 'SO', ['14', '15', '17']], ['Coventry', 'CV', ['1', '3', '5']], ['Inverness', 'IV', ['1', '2', '3']],
    ['Milton Keynes', 'MK', ['9', '10', '14']], ['Harrogate', 'HG', ['1', '2']], ['Durham', 'DH', ['1']],
];

export const STREET_NAMES = list('Baker|Mill|High|Church|Station|Victoria|Park|Queen|King|London|Oak|Elm|Maple|Cedar|Pine|Willow'
    + '|Main|Market|Bridge|Castle|Chapel|Green|Manor|North|South|Albert|York|Grove|Riverside|Meadow|Orchard|Springfield'
    + '|Lincoln|Washington|Jefferson|Franklin|Highland|Sunset|Lakeview|Hillcrest|Evergreen|Harbor|Forest|Ridge|Valley'
    + '|Spring|Union|Water|Center|Broad|Commerce|Liberty|Pleasant|Prospect|Walnut|Chestnut|Birch|Ash|Holly|Laurel'
    + '|Magnolia|Poplar|Sycamore|Juniper|Rome|Clifton|Ashby|Beacon|Belmont|Cromwell|Elmwood|Fairview|Hawthorn|Kingsway');

export const US_STREET_TYPES = list('Street|St.|Avenue|Ave.|Road|Rd.|Lane|Ln.|Drive|Dr.|Boulevard|Blvd.|Court|Ct.|Place|Way'
    + '|Terrace|Parkway|Circle');

export const UK_STREET_TYPES = list('Street|Road|Lane|Close|Crescent|Gardens|Grove|Mews|Way|Avenue|Place|Square|Terrace|Hill|Row'
    + '|Walk|Drive');

/** The letters of a UK postcode's inward code: never C, I, K, M, O or V. */
export const POSTCODE_INWARD_LETTERS = 'ABDEFGHJLNPQRSTUWXYZ';
