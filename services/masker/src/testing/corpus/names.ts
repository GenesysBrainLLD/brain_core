// The names the corpus writes: people of many origins, invented companies, and the legal forms and titles around them.
//
// WHERE THEY COME FROM. Typed here by hand, the commonest English-language names of the US Social Security
// Administration's baby-name tables, the UK Office for National Statistics' baby names and the US Census Bureau's 2010
// surname table, and the common names of the other origins' countries; the companies, invented from the stems and
// trades below (a real one only by chance); the invented people, syllables drawn by the PRNG (`inventedName`).
//
// THE DIACRITICS are written in a markup of ASCII, `{e'}` for e with an acute, decoded once at load: the source holds
// no character outside ASCII, which keeps it safe from every tool that rewrites an escape, and the table below has no
// grave vowel at all, which gate 8 refuses in any file and the generator refuses in any text it emits (generate.ts).

import type { Prng } from './prng.ts';

/** base letter and mark -> the character. Marks: ' acute, : diaeresis, ~ tilde, , cedilla, / stroke, ^ circumflex, v caron, o ring, . dot or dotless, u breve. */
const MARKS: Readonly<Record<string, number>> = {
    "a'": 0xe1, "e'": 0xe9, "i'": 0xed, "o'": 0xf3, "u'": 0xfa, "y'": 0xfd, "c'": 0x107, "n'": 0x144, "s'": 0x15b, "z'": 0x17a,
    "A'": 0xc1, "E'": 0xc9, "I'": 0xcd, "O'": 0xd3, "U'": 0xda, "S'": 0x15a,
    'a:': 0xe4, 'e:': 0xeb, 'i:': 0xef, 'o:': 0xf6, 'u:': 0xfc, 'A:': 0xc4, 'E:': 0xcb, 'O:': 0xd6, 'U:': 0xdc,
    'a~': 0xe3, 'n~': 0xf1, 'o~': 0xf5, 'N~': 0xd1,
    'c,': 0xe7, 's,': 0x15f, 'C,': 0xc7, 'S,': 0x15e,
    'o/': 0xf8, 'O/': 0xd8,
    'a^': 0xe2, 'e^': 0xea, 'i^': 0xee, 'o^': 0xf4, 'u^': 0xfb,
    'cv': 0x10d, 'rv': 0x159, 'sv': 0x161, 'zv': 0x17e, 'ev': 0x11b, 'Cv': 0x10c, 'Sv': 0x160, 'Zv': 0x17d,
    'ao': 0xe5, 'Ao': 0xc5,
    'I.': 0x130, 'i.': 0x131, 'gu': 0x11f,
};

/** A name written in the markup, as the text shows it. Throws on a mark the table does not have. */
export function decode(marked: string): string {
    return marked.replace(/\{(..)\}/g, (_, key: string) => {
        const cp = MARKS[key];
        if (cp === undefined) throw new Error(`names: no character for {${key}}`);
        return String.fromCodePoint(cp);
    });
}

function list(text: string): readonly string[] {
    return Object.freeze(text.split('|').map((s) => decode(s.trim())).filter((s) => s !== ''));
}

export type Gender = 'f' | 'm' | 'x';

export type Origin = {
    readonly origin: string;
    readonly weight: number;
    readonly female: readonly string[];
    readonly male: readonly string[];
    readonly surnames: readonly string[];
};

export const ORIGINS: readonly Origin[] = [
    {
        origin: 'english', weight: 36,
        female: list('Olivia|Emma|Amelia|Ava|Sophia|Isabella|Mia|Charlotte|Harper|Evelyn|Abigail|Emily|Elizabeth|Ella|Madison|Scarlett'
            + '|Victoria|Chloe|Penelope|Layla|Lillian|Nora|Zoey|Hannah|Lily|Eleanor|Hazel|Violet|Aurora|Savannah|Audrey|Claire|Lucy'
            + '|Anna|Caroline|Samantha|Maya|Willow|Naomi|Sarah|Allison|Alice|Madelyn|Cora|Ruby|Eva|Autumn|Adeline|Hailey|Ivy|Sadie'
            + '|Piper|Lydia|Josephine|Julia|Vivian|Sophie|Madeline|Margaret|Jessica|Jennifer|Linda|Patricia|Barbara|Susan|Karen'
            + '|Nancy|Lisa|Sandra|Ashley|Donna|Kimberly|Michelle|Carol|Amanda|Melissa|Deborah|Stephanie|Rebecca|Laura|Sharon'
            + '|Cynthia|Kathleen|Amy|Angela|Brenda|Pamela|Nicole|Katherine|Christine|Rachel|Janet|Catherine|Heather|Diane|Isla'
            + '|Freya|Poppy|Florence|Evie|Daisy|Phoebe|Matilda|Imogen|Harriet|Beatrice|Eloise|Esme|Rosie|Molly|Ellie|Katie|Megan'
            + '|Lauren|Bethany|Gemma|Kirsty|Joanne|Tracey|Wendy|Gillian|Hilary|Judith|Marian|Valerie|Yvonne|Renee|Zoe|Zo{e:}|Chlo{e:}'),
        male: list('Liam|Noah|Oliver|Elijah|James|William|Benjamin|Lucas|Henry|Theodore|Jack|Levi|Alexander|Jackson|Daniel|Michael'
            + '|Mason|Sebastian|Ethan|Logan|Owen|Samuel|Jacob|Asher|Aiden|John|Joseph|Wyatt|David|Leo|Luke|Julian|Hudson|Grayson'
            + '|Matthew|Ezra|Gabriel|Carter|Isaac|Jayden|Anthony|Dylan|Lincoln|Thomas|Elias|Josiah|Charles|Caleb|Christopher|Miles'
            + '|Isaiah|Andrew|Joshua|Nathan|Nolan|Adrian|Cameron|Eli|Aaron|Ryan|Cooper|Easton|Christian|Landon|Colton|Roman|Axel'
            + '|Brooks|Jonathan|Robert|Ian|Everett|Wesley|Jeremiah|Hunter|Bennett|Silas|Nicholas|Parker|Weston|Connor|Carson'
            + '|Dominic|Xavier|Richard|Paul|Kevin|Brian|George|Edward|Ronald|Timothy|Jason|Jeffrey|Gary|Eric|Stephen|Larry|Justin'
            + '|Scott|Brandon|Frank|Gregory|Raymond|Patrick|Dennis|Tyler|Douglas|Peter|Harold|Walter|Kyle|Carl|Arthur|Gerald|Roger'
            + '|Keith|Albert|Lawrence|Terry|Harry|Alfie|Archie|Freddie|Oscar|Arlo|Reggie|Stanley|Toby|Jasper|Felix|Hugo|Rupert'
            + '|Graham|Nigel|Trevor|Clive|Malcolm|Derek|Barry|Neil|Duncan|Simon|Martin|Philip|Colin|Gavin|Craig|Darren|Wayne'),
        surnames: list('Smith|Johnson|Williams|Brown|Jones|Miller|Davis|Wilson|Anderson|Taylor|Thomas|Moore|Jackson|Martin|Lee'
            + '|Thompson|White|Harris|Clark|Lewis|Robinson|Walker|Young|Allen|King|Wright|Scott|Hill|Green|Adams|Baker|Nelson'
            + '|Carter|Mitchell|Roberts|Turner|Phillips|Campbell|Parker|Evans|Edwards|Collins|Stewart|Morris|Cook|Rogers|Morgan'
            + '|Cooper|Peterson|Reed|Bailey|Bell|Howard|Ward|Cox|Richardson|Wood|Watson|Brooks|Bennett|Gray|Hughes|Price|Sanders'
            + '|Myers|Long|Ross|Foster|Powell|Jenkins|Perry|Russell|Sullivan|Fisher|Hamilton|Graham|Wallace|Woods|Cole|West'
            + '|Owens|Reynolds|Ellis|Harrison|Gibson|Marshall|Ford|Wells|Webb|Simpson|Stevens|Tucker|Porter|Hicks|Crawford|Boyd'
            + '|Mason|Kennedy|Warren|Dixon|Burns|Gordon|Shaw|Holmes|Rice|Hunt|Black|Daniels|Palmer|Mills|Grant|Knight|Ferguson'
            + '|Stone|Hawkins|Dunn|Perkins|Hudson|Spencer|Stephens|Pierce|Chapman|Lawson|Fletcher|Barker|Hartley|Whitfield'
            + '|Ashworth|Pemberton|Thornton|Hale|Whitaker|Lockwood|Sutcliffe|Hargreaves|Cartwright|Fairbanks|Holloway|Kingsley'
            + '|Langley|Mercer|Prescott|Radcliffe|Sherwood|Thackeray|Underwood|Wainwright|Yardley|Smith-Jones|Hope|Rose|Grace'),
    },
    {
        origin: 'irish', weight: 4,
        female: list('Siobh{a\'}n|Niamh|Aoife|Saoirse|R{o\'}is{i\'}n|Caoimhe|Orla|Sinead|Clodagh|Maeve|Aisling|Grainne'),
        male: list('Se{a\'}n|Ciar{a\'}n|Eoin|Cillian|O{i\'}s{i\'}n|Declan|Padraig|Cormac|Fionn|Ronan|Darragh|Colm'),
        surnames: list("O'Brien|O'Neil|O'Neill|O'Connor|O'Sullivan|O'Donnell|Murphy|Kelly|Byrne|Ryan|Walsh|McCarthy|Doyle"
            + '|Lynch|Quinn|Gallagher|Brennan|Fitzgerald|Kavanagh|Nolan|Brady|Keane|Moloney|Flanagan'),
    },
    {
        origin: 'scottish-welsh', weight: 4,
        female: list('Eilidh|Ailsa|Morag|Isla|Kirsteen|Ffion|Cerys|Seren|Bethan|Rhiannon|Carys|Mairi'),
        male: list('Hamish|Angus|Euan|Fraser|Callum|Lachlan|Rhys|Dafydd|Gethin|Iwan|Gareth|Owain'),
        surnames: list('Campbell|Robertson|MacDonald|MacLeod|McKenzie|MacGregor|Murray|Fraser|Henderson|Paterson|Cameron'
            + '|Sinclair|Drummond|Davies|Griffiths|Pritchard|Llewellyn|Vaughan|Bowen|Powell|Rees|Howells'),
    },
    {
        origin: 'hispanic', weight: 7,
        female: list('Sof{i\'}a|Valeria|Camila|Luc{i\'}a|Ximena|Martina|Daniela|Paula|Carmen|Rosa|Guadalupe|Marisol|In{e\'}s'
            + '|Mar{i\'}a|Elena|Adriana|Beatriz|Pilar|Roc{i\'}o|Ver{o\'}nica'),
        male: list('Jos{e\'}|Luis|Carlos|Juan|Miguel|Javier|Diego|Alejandro|Rafael|Andr{e\'}s|Sebasti{a\'}n|Mat{i\'}as'
            + '|Joaqu{i\'}n|Ra{u\'}l|Fernando|Ricardo|Eduardo|Pablo|Santiago|Emilio'),
        surnames: list('Garc{i\'}a|Rodr{i\'}guez|Mart{i\'}nez|Hern{a\'}ndez|L{o\'}pez|Gonz{a\'}lez|P{e\'}rez|S{a\'}nchez'
            + '|Ram{i\'}rez|Torres|Flores|Rivera|G{o\'}mez|D{i\'}az|Cruz|Morales|Ortiz|Guti{e\'}rrez|Ch{a\'}vez|Ramos|Mendoza'
            + '|Castillo|Vargas|Romero|Herrera|Medina|Aguilar|Mu{n~}oz|Pe{n~}a|N{u\'}{n~}ez|Ib{a\'}{n~}ez|Rojas|Navarro'
            + '|de la Cruz|de la Vega|del Castillo|Iglesias|Salazar'),
    },
    {
        origin: 'portuguese', weight: 2,
        female: list('Lu{i\'}sa|Beatriz|Mariana|Concei{c,}{a~}o|Leonor|Gabriela|Ana|Teresa'),
        male: list('Jo{a~}o|Gon{c,}alo|Thiago|Rodrigo|Tiago|Duarte|Afonso|Vin{i\'}cius'),
        surnames: list('Silva|Santos|Oliveira|Souza|Pereira|Costa|Ferreira|Almeida|Gon{c,}alves|Ara{u\'}jo|Carvalho|Ribeiro'
            + '|Concei{c,}{a~}o|Magalh{a~}es|Barbosa|Rocha'),
    },
    {
        origin: 'french', weight: 4,
        female: list('Am{e\'}lie|Chlo{e\'}|L{e\'}a|Ana{i:}s|Margaux|Camille|Ren{e\'}e|No{e:}lle|C{e\'}line|Ma{e:}lle|Sylvie'
            + '|Juliette|Manon|Ga{e:}lle|H{e\'}l{e\'}na'),
        male: list('Fran{c,}ois|Ren{e\'}|J{e\'}r{o^}me|Th{e\'}o|{E\'}tienne|Lo{i:}c|Beno{i^}t|No{e:}l|Ga{e:}l|Rapha{e:}l'
            + '|Mathieu|Julien|Antoine|Guillaume|Yannick|Herv{e\'}'),
        surnames: list('Martin|Bernard|Dubois|Robert|Richard|Petit|Durand|Leroy|Moreau|Simon|Laurent|Lefebvre|Michel'
            + '|Garnier|Fontaine|Rousseau|Fran{c,}ois|Beaumont|Delacroix|C{o^}t{e\'}|Girard|Bonnet|Dupont|Lambert|Fournier'
            + '|Mercier|Blanchard|Gaudet|H{e\'}bert|Bront{e:}|Lemaire|Chevalier|Faure|Barth{e\'}lemy'),
    },
    {
        origin: 'german', weight: 4,
        female: list('Lena|Hanna|Ingrid|Greta|Lotte|Frieda|Johanna|Katrin|Anke|Birgit|Mareike|J{u:}lia'),
        male: list('Lukas|Felix|Jonas|Maximilian|Florian|Tobias|Matthias|J{o:}rg|J{u:}rgen|G{u:}nter|Dieter|Klaus|Stefan|Uwe'),
        surnames: list('M{u:}ller|Schmidt|Schneider|Fischer|Weber|Meyer|Wagner|Becker|Schulz|Hoffmann|Sch{a:}fer|Koch'
            + '|Bauer|Richter|Klein|Wolf|Schr{o:}der|Neumann|Schwarz|Zimmermann|Braun|Kr{u:}ger|Hofmann|Hartmann|Lange'
            + '|Werner|Krause|Lehmann|von Arnim|von Berg|Vogel|Br{a:}uer|K{o:}hler'),
    },
    {
        origin: 'dutch', weight: 2,
        female: list('Sanne|Fleur|Anouk|Lotte|Femke|Marieke|Ilse|Noor'),
        male: list('Pieter|Joost|Sander|Bram|Jeroen|Maarten|Thijs|Ruud'),
        surnames: list('de Jong|Jansen|de Vries|van den Berg|van Dijk|Bakker|Janssen|Visser|Smit|Meijer|de Boer|Mulder'
            + '|de Groot|Bos|Vos|Hendriks|van Leeuwen|Dekker|Brouwer|van der Meer'),
    },
    {
        origin: 'nordic', weight: 3,
        female: list('Astrid|Sigrid|Freja|Linnea|Maja|Saga|Ebba|Liv|Ingeborg|Signe|Bj{o:}rk|Aino'),
        male: list('S{o/}ren|Bj{o/}rn|Lars|Mikkel|Anders|Nils|Erik|Magnus|Leif|Ole|Joakim|Eero'),
        surnames: list('Johansson|Andersson|Karlsson|Nilsson|Eriksson|Larsson|Olsson|Persson|Svensson|Lindqvist|Lindgren'
            + '|Berg|Hansen|Johansen|Olsen|Larsen|Andersen|Nielsen|Pedersen|Kristensen|J{o/}rgensen|M{o/}ller|S{o/}rensen'
            + '|Haugen|Bakken|Halvorsen|Virtanen|Korhonen|M{a:}kinen|{Ao}berg'),
    },
    {
        origin: 'slavic', weight: 4,
        female: list('Katarzyna|Agnieszka|Zofia|Natalia|Irina|Svetlana|Milena|Jelena|Ivana|Marta|Olga|Daria'),
        male: list('Piotr|Tomasz|Jakub|Dmitri|Sergei|Pavel|Milan|Luka|Marek|Bogdan|Andrzej|Nikola'),
        surnames: list('Nowak|Kowalski|Wi{s\'}niewski|W{o\'}jcik|Kowalczyk|Kami{n\'}ski|Lewandowski|Zieli{n\'}ski|Novak'
            + '|Svoboda|Dvo{rv}{a\'}k|Horvat|Kova{cv}evi{c\'}|Petrovi{c\'}|Jovanovi{c\'}|Ivanov|Petrov|Smirnov|Popov|Volkov'
            + '|Sokolov|Kuznetsov|Ivanova|Petrova|Shevchenko|Kovalenko|Bondarenko'),
    },
    {
        origin: 'greek', weight: 1,
        female: list('Eleni|Katerina|Despina|Ioanna|Maria'),
        male: list('Nikos|Yannis|Dimitris|Kostas|Giorgos'),
        surnames: list('Papadopoulos|Georgiou|Nikolaidis|Konstantinou|Dimitriou|Christodoulou|Karagiannis|Vlachos'),
    },
    {
        origin: 'turkish', weight: 2,
        female: list('Elif|Zeynep|Ay{s,}e|Defne|Ebru|Selin|Merve'),
        male: list('Mehmet|Emre|Burak|Kerem|Yusuf|Mustafa|Ozan'),
        surnames: list('Y{i.}lmaz|Kaya|Demir|{S,}ahin|{C,}elik|Y{i.}ld{i.}z|Arslan|Ayd{i.}n|{O:}zt{u:}rk|Do{gu}an|Kurt'),
    },
    {
        origin: 'arabic', weight: 4,
        female: list('Fatima|Aisha|Layla|Mariam|Noor|Yasmin|Huda|Rania|Salma|Amira|Leena|Nadia'),
        male: list('Mohammed|Ahmed|Omar|Ali|Yusuf|Khalid|Hassan|Karim|Tariq|Samir|Faisal|Ibrahim|Bilal'),
        surnames: list('Haddad|Khalil|Mansour|Nasser|Saleh|Hussein|Abdullah|Rahman|Farouk|Aziz|Hamdan|Qureshi|Al-Farsi'
            + '|Al-Sayed|El-Amin|Sabbagh|Khoury|bin Rashid'),
    },
    {
        origin: 'persian', weight: 1,
        female: list('Shirin|Leila|Parisa|Nasrin|Mahsa|Roya'),
        male: list('Reza|Dariush|Kian|Arash|Farid|Babak'),
        surnames: list('Hosseini|Rahimi|Karimi|Ahmadi|Mohammadi|Jafari|Moradi|Tehrani|Sadeghi|Rostami'),
    },
    {
        origin: 'indian', weight: 6,
        female: list('Priya|Ananya|Aditi|Kavya|Diya|Ishita|Meera|Pooja|Sunita|Lakshmi|Deepa|Neha|Shreya|Anjali|Divya'),
        male: list('Arjun|Rohan|Vikram|Rahul|Aditya|Sanjay|Rajesh|Amit|Karthik|Vivek|Anil|Suresh|Nikhil|Pranav|Varun'),
        surnames: list('Patel|Sharma|Singh|Kumar|Gupta|Reddy|Iyer|Nair|Menon|Rao|Joshi|Desai|Mehta|Chopra|Kapoor|Malhotra'
            + "|Banerjee|Chatterjee|Mukherjee|Bose|Pillai|Krishnan|Agarwal|Verma|Mishra|Pandey|Shah|D'Souza|Fernandes"),
    },
    {
        origin: 'chinese', weight: 5,
        female: list('Mei|Xiu|Ying|Jing|Fang|Lan|Hui|Xin|Yan|Lihua|Xiaoyu|Ruolan'),
        male: list('Wei|Jun|Hao|Lei|Jian|Ming|Tao|Yong|Qiang|Zhiwei|Haoran|Yuchen'),
        surnames: list('Wang|Li|Zhang|Liu|Chen|Yang|Huang|Zhao|Wu|Zhou|Xu|Sun|Zhu|Hu|Guo|Lin|Gao|Luo|Zheng|Liang|Xie'
            + '|Song|Tang|Feng|Deng|Cao|Peng|Wong|Chan|Leung|Cheung|Lau|Ng|Tse|Lam|Yip'),
    },
    {
        origin: 'japanese', weight: 2,
        female: list('Yuki|Haruka|Aiko|Sakura|Hana|Emi|Yui|Rin|Naoko|Keiko'),
        male: list('Hiroshi|Takashi|Kenji|Haruto|Ren|Sota|Daiki|Yuto|Kazuki|Satoshi'),
        surnames: list('Sato|Suzuki|Takahashi|Tanaka|Watanabe|Ito|Yamamoto|Nakamura|Kobayashi|Kato|Yoshida|Yamada|Sasaki'
            + '|Yamaguchi|Matsumoto|Inoue|Kimura|Hayashi|Shimizu|Mori'),
    },
    {
        origin: 'korean', weight: 2,
        female: list('Ji-woo|Seo-yeon|Min-ji|Hye-jin|Soo-ah|Ha-eun|Ji-yeon'),
        male: list('Min-jun|Ji-ho|Seo-jun|Hyun-woo|Dong-hyun|Jae-won|Sung-min'),
        surnames: list('Kim|Lee|Park|Choi|Jung|Kang|Cho|Yoon|Jang|Lim|Shin|Kwon|Seo|Hwang'),
    },
    {
        origin: 'vietnamese', weight: 2,
        female: list('Linh|Thao|Huong|Mai|Ngoc|Trang|Phuong'),
        male: list('Minh|Duc|Tuan|Huy|Quang|Khanh|Thanh'),
        surnames: list('Nguyen|Tran|Le|Pham|Hoang|Huynh|Phan|Vu|Vo|Dang|Bui|Ngo|Duong|Ly|Truong'),
    },
    {
        origin: 'west-african', weight: 3,
        female: list('Adaeze|Chiamaka|Ngozi|Folake|Yetunde|Funmilayo|Akosua|Ama|Esi|Abena|Ifeoma|Nneka'),
        male: list('Chinedu|Emeka|Oluwaseun|Tunde|Obinna|Babajide|Kwame|Kofi|Yaw|Kwabena|Chukwudi|Femi'),
        surnames: list('Okafor|Okonkwo|Adeyemi|Adebayo|Okoro|Eze|Nwosu|Balogun|Mensah|Owusu|Boateng|Asante|Osei|Agyeman'
            + '|Diallo|Traor{e\'}|Kon{e\'}|Ogunleye|Adeleke|Danso'),
    },
    {
        origin: 'east-african', weight: 2,
        female: list('Wanjiru|Njeri|Wambui|Achieng|Tsion|Selam|Amani|Zawadi'),
        male: list('Kamau|Otieno|Ochieng|Mwangi|Abebe|Dawit|Baraka|Juma'),
        surnames: list('Mwangi|Otieno|Kamau|Njoroge|Ochieng|Wanjala|Tesfaye|Bekele|Haile|Girma|Kariuki|Mutua'),
    },
    {
        origin: 'southern-african', weight: 2,
        female: list('Thandiwe|Lerato|Nomvula|Zanele|Palesa|Naledi'),
        male: list('Sipho|Thabo|Themba|Bongani|Lwazi|Kagiso'),
        surnames: list('Nkosi|Dlamini|Ndlovu|Khumalo|Mokoena|Mahlangu|Zulu|Mthembu|Botha|van der Merwe'),
    },
    {
        origin: 'hebrew', weight: 1,
        female: list('Noa|Tamar|Yael|Shira|Avigail'),
        male: list('Avi|Eitan|Noam|Yosef|Ariel'),
        surnames: list('Cohen|Levi|Mizrahi|Peretz|Biton|Friedman|Katz|Goldberg|Shapiro|Rosenberg'),
    },
    {
        origin: 'italian', weight: 2,
        female: list('Giulia|Chiara|Francesca|Alessia|Martina|Valentina|Silvia'),
        male: list('Marco|Luca|Matteo|Lorenzo|Davide|Stefano|Andrea'),
        surnames: list('Rossi|Russo|Ferrari|Esposito|Bianchi|Romano|Colombo|Ricci|Marino|Greco|Bruno|Gallo|Conti|De Luca'
            + '|Mancini|Giordano|Rizzo|Lombardi|Moretti|Barbieri'),
    },
    {
        origin: 'filipino', weight: 1,
        female: list('Maricel|Rowena|Liza|Jasmine|Kristine'),
        male: list('Jomar|Rommel|Arnel|Dante|Paolo'),
        surnames: list('Reyes|Bautista|Ocampo|Villanueva|Dela Cruz|Aquino|Mercado|Soriano'),
    },
];

/** The neutral first names, any origin. */
export const NEUTRAL_FIRST = list('Alex|Sam|Jordan|Taylor|Morgan|Casey|Riley|Avery|Quinn|Jamie|Robin|Charlie|Rowan|Sage|Ari'
    + '|Emerson|Finley|Hayden|Kendall|Reese|Skyler|Blake|Drew|Elliott');

/** First names that are also English words, each with its gender: the corpus writes both uses. */
export const WORD_NAMES: readonly (readonly [string, Gender])[] = [
    ['Will', 'm'], ['May', 'f'], ['June', 'f'], ['Bill', 'm'], ['Mark', 'm'], ['Rose', 'f'], ['Grace', 'f'], ['Hope', 'f'],
];

/** Months that are first names too: as a month, a negative; as a name, a person. */
export const MONTH_NAMES: readonly (readonly [string, Gender])[] = [['April', 'f'], ['May', 'f'], ['June', 'f'], ['August', 'm']];

/** First names that are places too: the corpus writes both uses, each its own type. */
export const PLACE_NAMES: readonly (readonly [string, Gender])[] = [
    ['Austin', 'm'], ['Florence', 'f'], ['Charlotte', 'f'], ['Sydney', 'f'], ['Victoria', 'f'], ['Georgia', 'f'],
    ['Jordan', 'x'], ['Paris', 'f'], ['Savannah', 'f'], ['Madison', 'f'], ['Lincoln', 'm'], ['Orlando', 'm'],
];

/** Titles before a person, by the genders they are used for, and whether they take a dot and a surname alone. */
export type Title = { readonly word: string; readonly genders: readonly Gender[]; readonly dotted: boolean; readonly withSurname: boolean };

export const TITLES: readonly Title[] = [
    { word: 'Mr', genders: ['m'], dotted: true, withSurname: true },
    { word: 'Mrs', genders: ['f'], dotted: true, withSurname: true },
    { word: 'Ms', genders: ['f'], dotted: true, withSurname: true },
    { word: 'Miss', genders: ['f'], dotted: false, withSurname: true },
    { word: 'Mx', genders: ['x', 'f', 'm'], dotted: true, withSurname: true },
    { word: 'Dr', genders: ['f', 'm', 'x'], dotted: true, withSurname: true },
    { word: 'Prof', genders: ['f', 'm', 'x'], dotted: true, withSurname: true },
    { word: 'Sir', genders: ['m'], dotted: false, withSurname: false },
    { word: 'Dame', genders: ['f'], dotted: false, withSurname: false },
];

export const GENERATIONAL_SUFFIXES: readonly { readonly word: string; readonly dotted: boolean }[] = [
    { word: 'Jr', dotted: true }, { word: 'Sr', dotted: true }, { word: 'II', dotted: false }, { word: 'III', dotted: false },
    { word: 'IV', dotted: false },
];

/** Legal forms after a company, as written, with how often; a pair is two in a row. */
export const LEGAL_FORMS: readonly (readonly [readonly string[], number])[] = [
    [['Ltd'], 16], [['Ltd.'], 3], [['Limited'], 6], [['LLC'], 10], [['L.L.C.'], 2], [['Inc.'], 10], [['Inc'], 4],
    [['Corp.'], 4], [['Corp'], 2], [['Corporation'], 4], [['PLC'], 4], [['plc'], 2], [['LLP'], 4], [['Co.'], 3],
    [['Company'], 3], [['Co.', 'Ltd'], 2], [['Co.', 'Ltd.'], 1], [['Company', 'Limited'], 2], [['Company', 'Ltd'], 1],
    [['Co.', 'LLC'], 1],
];

/** Invented stems of company names. */
export const ORG_STEMS = list('Brightwater|Northgate|Silverline|Ironbridge|Bluefin|Redwood|Stonebridge|Clearpath|Highmoor|Oakhurst'
    + '|Kingsmere|Westbrook|Fairhaven|Larkspur|Ashgrove|Elmstead|Thornbury|Coldharbour|Ravensworth|Whitlock|Halden|Marlow'
    + '|Kestrel|Harrow|Pennant|Cobalt|Saffron|Juniper|Meridian|Lantern|Granite|Copperleaf|Driftwood|Foxglove|Hollowell'
    + '|Ivybridge|Moorland|Netherby|Quayside|Riverbend|Seabright|Tidewater|Upland|Wrenfield|Yarrow|Zenith|Aldergrove'
    + '|Birchwood|Cedarline|Dunmore|Everline|Fernhill|Glenrock|Hartwell|Inkwell|Jadeport|Lowther|Millbrook|Northwind'
    + '|Oakridge|Pinecrest|Stillwater|Thistledown|Westmoor|Quillon|Vantrix|Zephyra|Lumora|Novaterra|Kyvern|Orbitel'
    + '|Synthos|Veltrix|Axiora|Corvanta|Nexora|Trevalis|Omnivale|Pyralis|Quorvex|Brontide|Calderon|Ellsworth|Greystone');

/** Trades after a stem. */
export const ORG_TRADES = list('Logistics|Analytics|Foods|Energy|Freight|Consulting|Partners|Holdings|Systems|Software|Labs'
    + '|Capital|Insurance|Pharmaceuticals|Media|Studios|Builders|Engineering|Robotics|Health|Dental Care|Legal Services'
    + '|Properties|Estates|Ventures|Textiles|Brewing|Coffee Roasters|Bakery|Motors|Telecom|Solar|Water|Bank|Group|Security'
    + '|Data|Networks|Interiors|Architects|Accountants|Recruitment|Marine|Aviation|Farms|Dairy|Furniture|Printing'
    + '|Cleaning Services|Catering|Travel|Hotels|Fitness|Hardware|Electrical|Plumbing|Biotech|Payments|Learning');

/** Payment services and card networks: a company, but in "paid via PayPal" a means of payment, and a negative. */
export const PAYMENT_METHODS = list('PayPal|Venmo|Apple Pay|Google Pay|Visa|Mastercard|Amex|bank transfer|direct debit|Stripe|Zelle');

/** The job titles that follow a name: a negative. `Sr. VP` is the suffix-shaped one. */
export const JOB_TITLES = list('Chief Executive Officer|Chief Financial Officer|Head of Operations|Senior Accountant|Office Manager'
    + '|Account Executive|Product Manager|Software Engineer|HR Business Partner|Finance Director|Sales Manager|Legal Counsel'
    + '|Operations Analyst|Customer Success Lead|Marketing Coordinator|Procurement Officer|Company Secretary|Managing Director'
    + '|Payroll Specialist|Data Scientist|Project Coordinator|Support Engineer|Facilities Manager|Recruiter|Paralegal');

export const SR_JOB_TITLES = list('Sr. VP of Sales|Sr. VP, Finance|Sr. Director of Engineering|Sr. Manager|Jr. Analyst|Sr. Associate'
    + '|Sr. VP of Operations|Jr. Developer');

const SYLLABLE_ONSETS = ['z', 'v', 'qu', 'th', 'br', 'k', 'm', 'n', 'sh', 'l', 'r', 't', 'd', 'f', 'g', 'kr', 'dr', 'vr', 'y', 'x', 'p', 's'];
const SYLLABLE_VOWELS = ['a', 'e', 'i', 'o', 'u', 'ae', 'ei', 'ou', 'ia', 'y'];
const SYLLABLE_CODAS = ['', '', '', 'l', 'n', 'r', 's', 'th', 'x', 'k', 'v', 'm', 'ss', 'rk', 'nd', 'vv', 'll', 'tt'];

function capital(word: string): string {
    return word.charAt(0).toUpperCase() + word.slice(1);
}

/** A name nobody has, two or three syllables, drawn by the PRNG: `accept` may refuse one, and another is drawn. */
export function inventedName(r: Prng, accept: (name: string) => boolean): string {
    for (;;) {
        let word = '';
        const syllables = r.between(2, 3);
        for (let i = 0; i < syllables; i++) word += r.pick(SYLLABLE_ONSETS) + r.pick(SYLLABLE_VOWELS) + r.pick(SYLLABLE_CODAS);
        const name = capital(word);
        if (name.length >= 4 && name.length <= 12 && accept(name)) return name;
    }
}
