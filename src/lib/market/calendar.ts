/**
 * Milestone 5: timing and place. A selling calendar with a source on every date, filtered to the
 * seller's region and product, with a "list by" date for each.
 *
 * What is fact and what is not, so the app can say which:
 *  - dates: from the Government of India's 2027 holiday list (DoPT), fixed-date days, or published
 *    vivah-muhurat lists (which disagree on exact days: the app says so);
 *  - where a festival matters and which clothes it calls for: general knowledge of where it is a
 *    major festival, NOT sales data. We have no regional sales data, and the app says that too;
 *  - lead times: an assumption (buyers shop ahead; a new listing takes time to be found), not
 *    something we measured.
 */
import type { MarketType } from "./engines";

export interface Source {
  label: string;
  url: string;
}

const DOPT: Source = {
  label: "Govt. of India, DoPT O.M. F.No.12/2/2023-JCA (16 Jul 2026): holidays for 2027",
  url: "https://www.staffnews.in/2026/07/list-of-holidays-2027-to-be-observed-in-central-government-offices.html",
};
const FIXED: Source = { label: "Fixed-date day", url: "" };
const MUHURAT_2026: Source = { label: "Published vivah-muhurat lists for Nov–Dec 2026 (they differ by a few days)", url: "https://www.tempora.ltd/findings/marriage-muhurat-november-december-2026" };
const MUHURAT_2027: Source = { label: "Published vivah-muhurat lists for 2027 (they differ by a few days)", url: "https://www.theweddingcompany.com/wedding/auspicious-hindu-wedding-dates-in-2027" };
const IMD: Source = { label: "India Meteorological Department seasons", url: "https://mausam.imd.gov.in/" };

export const STATES = [
  "Andhra Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand",
  "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;
export type State = (typeof STATES)[number];

const NORTH: State[] = ["Delhi", "Punjab", "Haryana", "Chandigarh", "Himachal Pradesh", "Jammu and Kashmir", "Uttarakhand", "Uttar Pradesh", "Rajasthan", "Madhya Pradesh"];
const EAST: State[] = ["West Bengal", "Odisha", "Bihar", "Jharkhand", "Assam", "Tripura", "Manipur", "Meghalaya", "Sikkim"];

/** Cities sellers are likely to type, to their state. Anything else: national dates only. */
const CITY: Record<string, State> = {
  delhi: "Delhi", "new delhi": "Delhi", noida: "Uttar Pradesh", gurgaon: "Haryana", gurugram: "Haryana", faridabad: "Haryana", ghaziabad: "Uttar Pradesh",
  lucknow: "Uttar Pradesh", kanpur: "Uttar Pradesh", varanasi: "Uttar Pradesh", agra: "Uttar Pradesh", prayagraj: "Uttar Pradesh", meerut: "Uttar Pradesh",
  jaipur: "Rajasthan", jodhpur: "Rajasthan", udaipur: "Rajasthan", kota: "Rajasthan", ajmer: "Rajasthan", bikaner: "Rajasthan",
  chandigarh: "Chandigarh", ludhiana: "Punjab", amritsar: "Punjab", jalandhar: "Punjab", patiala: "Punjab", shimla: "Himachal Pradesh", dehradun: "Uttarakhand",
  srinagar: "Jammu and Kashmir", jammu: "Jammu and Kashmir", bhopal: "Madhya Pradesh", indore: "Madhya Pradesh", gwalior: "Madhya Pradesh", jabalpur: "Madhya Pradesh",
  kolkata: "West Bengal", howrah: "West Bengal", siliguri: "West Bengal", durgapur: "West Bengal", bhubaneswar: "Odisha", cuttack: "Odisha", patna: "Bihar",
  gaya: "Bihar", ranchi: "Jharkhand", jamshedpur: "Jharkhand", guwahati: "Assam", agartala: "Tripura", imphal: "Manipur", shillong: "Meghalaya", gangtok: "Sikkim",
  mumbai: "Maharashtra", pune: "Maharashtra", nagpur: "Maharashtra", nashik: "Maharashtra", aurangabad: "Maharashtra", thane: "Maharashtra",
  ahmedabad: "Gujarat", surat: "Gujarat", vadodara: "Gujarat", rajkot: "Gujarat", panaji: "Goa", goa: "Goa", raipur: "Chhattisgarh",
  bengaluru: "Karnataka", bangalore: "Karnataka", mysuru: "Karnataka", mysore: "Karnataka", mangaluru: "Karnataka", hubli: "Karnataka",
  chennai: "Tamil Nadu", coimbatore: "Tamil Nadu", madurai: "Tamil Nadu", tiruppur: "Tamil Nadu", salem: "Tamil Nadu", kanchipuram: "Tamil Nadu",
  kochi: "Kerala", cochin: "Kerala", thiruvananthapuram: "Kerala", trivandrum: "Kerala", kozhikode: "Kerala", thrissur: "Kerala", puducherry: "Puducherry", pondicherry: "Puducherry",
  hyderabad: "Telangana", warangal: "Telangana", vijayawada: "Andhra Pradesh", visakhapatnam: "Andhra Pradesh", vizag: "Andhra Pradesh", guntur: "Andhra Pradesh", tirupati: "Andhra Pradesh",
};

export function stateOf(city: string): State | null {
  const c = city.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (CITY[c]) return CITY[c];
  const hit = Object.keys(CITY).find((k) => c.split(" ").includes(k) || c === k);
  if (hit) return CITY[hit];
  return (STATES.find((s) => s.toLowerCase() === c) as State | undefined) ?? null;
}

/** Which clothes a day calls for: ethnic (sarees, kurta sets), western (T-shirts, tops) or both. */
type Wear = "ethnic" | "western" | "all";
const WEAR_OF: Record<MarketType, Exclude<Wear, "all">> = { saree: "ethnic", "kurta-set": "ethnic", tshirt: "western", top: "western" };

/** The kind of wear a seller sells: from the product type, else from the research category; null when mixed. */
export function wearOf(type: MarketType | undefined, category?: string): Exclude<Wear, "all"> | null {
  if (type) return WEAR_OF[type];
  return category === "ethnic-women" ? "ethnic" : category === "western-women" ? "western" : null;
}

interface Day {
  date: string;
  name: string;
  nameHi: string;
  /** Where it is a major festival (general knowledge, not sales data); "all" for national days. */
  regions: State[] | "all";
  wear: Wear;
  tag: string;
  note: string;
  noteHi: string;
  source: Source;
}

const D = (date: string, name: string, nameHi: string, regions: State[] | "all", wear: Wear, tag: string, note: string, noteHi: string, source = DOPT): Day => ({ date, name, nameHi, regions, wear, tag, note, noteHi, source });

export const DAYS: Day[] = [
  D("2026-12-25", "Christmas", "क्रिसमस", "all", "western", "christmas", "Party wear and gifting.", "पार्टी वियर और तोहफ़े।", FIXED),
  D("2026-12-31", "New Year's Eve", "नए साल की शाम", "all", "western", "newyear", "Party and going-out outfits.", "पार्टी और बाहर जाने वाले कपड़े।", FIXED),
  D("2027-01-13", "Lohri", "लोहड़ी", ["Punjab", "Haryana", "Delhi", "Chandigarh", "Himachal Pradesh", "Jammu and Kashmir"], "ethnic", "lohri", "The evening before Makar Sankranti; festive wear in the north.", "मकर संक्रांति से पहले की शाम; उत्तर भारत में त्योहारी कपड़े।"),
  D("2027-01-14", "Makar Sankranti / Magha Bihu", "मकर संक्रांति / माघ बिहू", ["Gujarat", "Maharashtra", "Rajasthan", "Karnataka", "Andhra Pradesh", "Telangana", "Uttar Pradesh", "Bihar", "Madhya Pradesh", "Assam", "Odisha", "West Bengal"], "ethnic", "makarsankranti", "Harvest festival: kites in Gujarat, Bihu in Assam.", "फ़सल का त्योहार: गुजरात में पतंग, असम में बिहू।"),
  D("2027-01-15", "Pongal", "पोंगल", ["Tamil Nadu", "Puducherry"], "ethnic", "pongal", "New sarees and veshtis are part of the day.", "नई साड़ियाँ और वेष्टि इस दिन का हिस्सा हैं।"),
  D("2027-01-26", "Republic Day", "गणतंत्र दिवस", "all", "all", "republicday", "National holiday.", "राष्ट्रीय छुट्टी।"),
  D("2027-02-11", "Basant Panchami", "बसंत पंचमी", ["Punjab", "Haryana", "Delhi", "Uttar Pradesh", "Bihar", "Rajasthan", "West Bengal", "Jharkhand"], "ethnic", "basantpanchami", "Yellow is worn; Saraswati Puja in Bengal.", "पीला पहना जाता है; बंगाल में सरस्वती पूजा।"),
  D("2027-02-14", "Valentine's Day", "वैलेंटाइन डे", "all", "western", "valentinesday", "Date-night outfits and gifting.", "डेट-नाइट के कपड़े और तोहफ़े।", FIXED),
  D("2027-03-08", "Women's Day", "महिला दिवस", "all", "all", "womensday", "Celebrate women makers and customers.", "महिला कारीगरों और ग्राहकों का जश्न।", FIXED),
  D("2027-03-10", "Id-ul-Fitr", "ईद-उल-फ़ित्र", "all", "ethnic", "eid", "New clothes for Eid.", "ईद के लिए नए कपड़े।"),
  D("2027-03-23", "Holi", "होली", [...NORTH, "Gujarat", "Maharashtra", "Bihar", "Jharkhand", "West Bengal", "Odisha", "Assam", "Chhattisgarh"], "all", "holi", "White and easy-wash clothes for playing colours.", "रंग खेलने के लिए सफ़ेद और आसानी से धुलने वाले कपड़े।"),
  D("2027-04-07", "Gudi Padwa / Ugadi", "गुड़ी पड़वा / उगादि", ["Maharashtra", "Goa", "Karnataka", "Andhra Pradesh", "Telangana"], "ethnic", "ugadi", "New year in the west and south: traditional wear.", "पश्चिम और दक्षिण में नया साल: पारंपरिक कपड़े।"),
  D("2027-04-14", "Vaisakhi / Vishu / Tamil New Year", "बैसाखी / विशु / तमिल नववर्ष", ["Punjab", "Haryana", "Chandigarh", "Kerala", "Tamil Nadu", "Puducherry"], "ethnic", "vaisakhi", "Harvest and new year: festive wear.", "फ़सल और नया साल: त्योहारी कपड़े।"),
  D("2027-04-15", "Poila Baisakh / Bohag Bihu", "पोइला बैसाख / बोहाग बिहू", ["West Bengal", "Tripura", "Assam"], "ethnic", "poilabaisakh", "Bengali and Assamese new year: new clothes are customary.", "बंगाली और असमिया नया साल: नए कपड़े पहनने का रिवाज़।"),
  D("2027-05-17", "Id-ul-Zuha (Bakrid)", "ईद-उल-ज़ुहा (बक़रीद)", "all", "ethnic", "eid", "Festive wear.", "त्योहारी कपड़े।"),
  D("2027-08-15", "Independence Day", "स्वतंत्रता दिवस", "all", "all", "independenceday", "National holiday; tricolour themes.", "राष्ट्रीय छुट्टी; तिरंगे की थीम।"),
  D("2027-08-17", "Raksha Bandhan", "रक्षा बंधन", [...NORTH, "Gujarat", "Maharashtra", "Bihar", "Jharkhand"], "ethnic", "rakhi", "Gifting between siblings.", "भाई-बहन के तोहफ़े।"),
  D("2027-09-04", "Ganesh Chaturthi", "गणेश चतुर्थी", ["Maharashtra", "Goa", "Karnataka", "Telangana", "Andhra Pradesh", "Gujarat"], "ethnic", "ganeshchaturthi", "Ten days of festive wear in the west and south.", "पश्चिम और दक्षिण में दस दिन त्योहारी कपड़े।"),
  D("2027-09-12", "Onam", "ओणम", ["Kerala"], "ethnic", "onam", "Kerala's kasavu sarees and set-mundu.", "केरल की कसावु साड़ी और सेट-मुंडु।"),
  D("2027-10-06", "Durga Puja (Saptami)", "दुर्गा पूजा (सप्तमी)", ["West Bengal", "Odisha", "Assam", "Tripura", "Bihar", "Jharkhand"], "ethnic", "durgapuja", "A new outfit for each day of the Puja.", "पूजा के हर दिन के लिए नया पहनावा।"),
  D("2027-10-09", "Dussehra", "दशहरा", "all", "all", "dussehra", "Start of the festive season's peak.", "त्योहारी मौसम के सबसे बड़े दौर की शुरुआत।"),
  D("2027-10-18", "Karwa Chauth", "करवा चौथ", ["Punjab", "Haryana", "Delhi", "Chandigarh", "Uttar Pradesh", "Rajasthan", "Madhya Pradesh", "Himachal Pradesh", "Uttarakhand"], "ethnic", "karwachauth", "Married women dress up: red and bridal shades.", "विवाहित महिलाएँ सजती हैं: लाल और दुल्हन वाले रंग।"),
  D("2027-10-29", "Diwali", "दिवाली", "all", "all", "diwali", "The biggest new-clothes and gifting moment of the year.", "साल का सबसे बड़ा नए कपड़ों और तोहफ़ों का मौक़ा।"),
  D("2027-11-04", "Chhath Puja", "छठ पूजा", ["Bihar", "Jharkhand", "Uttar Pradesh", "Delhi"], "ethnic", "chhath", "New sarees for the puja.", "पूजा के लिए नई साड़ियाँ।"),
  D("2027-11-14", "Guru Nanak Jayanti", "गुरु नानक जयंती", ["Punjab", "Haryana", "Chandigarh", "Delhi"], "ethnic", "gurpurab", "Gurpurab: traditional wear.", "गुरपुरब: पारंपरिक कपड़े।"),
  D("2027-12-25", "Christmas", "क्रिसमस", "all", "western", "christmas", "Party wear and gifting.", "पार्टी वियर और तोहफ़े।", FIXED),
  D("2027-12-31", "New Year's Eve", "नए साल की शाम", "all", "western", "newyear", "Party and going-out outfits.", "पार्टी और बाहर जाने वाले कपड़े।", FIXED),
];

/** Hindu wedding seasons (muhurat windows). Ethnic wear's biggest buying stretch outside festivals. */
const WEDDINGS: { from: string; to: string; source: Source }[] = [
  { from: "2026-11-20", to: "2026-12-12", source: MUHURAT_2026 },
  { from: "2027-01-15", to: "2027-03-10", source: MUHURAT_2027 },
  { from: "2027-04-18", to: "2027-06-27", source: MUHURAT_2027 },
  { from: "2027-11-10", to: "2027-12-14", source: MUHURAT_2027 },
];

/** Lead times: assumptions, not measurements (see the file header). */
export const LEAD_DAYS = { festival: 21, wedding: 45 } as const;

export interface Moment {
  date: string;
  name: string;
  nameHi: string;
  note: string;
  noteHi: string;
  daysAway: number;
  /** Date to have the listing live by. */
  listBy: string;
  regional: boolean;
  tag: string;
  source: Source;
}

export interface WeddingSeason {
  from: string;
  to: string;
  /** "now" while the season is on, else the days until it starts. */
  status: "now" | number;
  listBy: string;
  source: Source;
}

export interface Season {
  name: "winter" | "summer" | "monsoon" | "festive";
  fabrics: string;
  fabricsHi: string;
  source: Source;
}

export interface GeoPlan {
  city: string;
  state: State | null;
  moments: Moment[];
  wedding: WeddingSeason | null;
  season: Season;
  leadDays: typeof LEAD_DAYS;
}

const dayMs = 86_400_000;
const utc = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * IMD's seasons (winter Jan–Feb, pre-monsoon Mar–May, monsoon Jun–Sep, post-monsoon Oct–Dec), with
 * fabric guidance for each. The fabric advice is general guidance, not from sales data.
 */
export function season(today: Date, state: State | null): Season {
  const m = today.getUTCMonth() + 1;
  const cold = !state || NORTH.includes(state) || EAST.includes(state);
  if (m === 12 || m <= 2)
    return cold
      ? { name: "winter", fabrics: "Full and 3/4 sleeves, heavier weaves (silk blends, velvet, wool blends) sell in the cold north and east.", fabricsHi: "उत्तर और पूर्व की ठंड में पूरी और 3/4 बाँह, भारी कपड़े (सिल्क ब्लेंड, वेलवेट, ऊनी ब्लेंड) चलते हैं।", source: IMD }
      : { name: "winter", fabrics: "Mild winter here: cotton and cotton blends still suit; add a few 3/4 sleeves.", fabricsHi: "यहाँ सर्दी हल्की है: सूती और सूती ब्लेंड अब भी ठीक; कुछ 3/4 बाँह जोड़ें।", source: IMD };
  if (m <= 5) return { name: "summer", fabrics: "Cotton, linen and rayon in light colours; half sleeves and sleeveless.", fabricsHi: "हल्के रंगों में सूती, लिनन और रेयॉन; आधी बाँह और बिना बाँह।", source: IMD };
  if (m <= 9) return { name: "monsoon", fabrics: "Quick-drying fabrics (polyester, crepe, georgette) and darker shades that hide splashes.", fabricsHi: "जल्दी सूखने वाले कपड़े (पॉलिएस्टर, क्रेप, जॉर्जेट) और गहरे रंग जो छींटे छिपा लें।", source: IMD };
  return { name: "festive", fabrics: "Silk blends, art silk, zari and embroidery for the festive and wedding season.", fabricsHi: "त्योहार और शादी के मौसम के लिए सिल्क ब्लेंड, आर्ट सिल्क, ज़री और कढ़ाई।", source: IMD };
}

/**
 * Days worth selling for within `withinDays`, for this city's state and this product's kind of
 * wear. A city we do not recognise gets national days only (and the report says why).
 */
export function geoPlan(city: string, wear: Exclude<Wear, "all"> | null, today: Date, withinDays = 90): GeoPlan {
  const state = stateOf(city);
  const start = utc(today);
  const moments = DAYS.filter((d) => (d.regions === "all" || (state !== null && d.regions.includes(state))) && (!wear || d.wear === "all" || d.wear === wear))
    .map((d) => {
      const at = Date.parse(`${d.date}T00:00:00Z`);
      return { date: d.date, name: d.name, nameHi: d.nameHi, note: d.note, noteHi: d.noteHi, daysAway: Math.round((at - start) / dayMs), listBy: iso(Math.max(start, at - LEAD_DAYS.festival * dayMs)), regional: d.regions !== "all", tag: d.tag, source: d.source };
    })
    .filter((m) => m.daysAway >= 0 && m.daysAway <= withinDays);
  let wedding: WeddingSeason | null = null;
  if (wear !== "western") {
    const w = WEDDINGS.find((x) => Date.parse(`${x.to}T00:00:00Z`) >= start);
    if (w) {
      const from = Date.parse(`${w.from}T00:00:00Z`);
      const away = Math.round((from - start) / dayMs);
      if (away <= 120) wedding = { from: w.from, to: w.to, status: away <= 0 ? "now" : away, listBy: iso(Math.max(start, from - LEAD_DAYS.wedding * dayMs)), source: w.source };
    }
  }
  return { city, state, moments, wedding, season: season(today, state), leadDays: LEAD_DAYS };
}
