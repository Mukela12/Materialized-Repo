/**
 * Brands the "Featured Brands" search suggests before they are on MTRLZD
 * (client, 4 Dec 2026). They show washed out and cannot be picked: a creator
 * who wants one still invites it through the standard form ("Let's make my
 * video shoppable"), with the brand's contact.
 *
 * A name here stops being suggested as soon as a brand of that name joins,
 * so the real brand is the only one listed.
 */
export const SUGGESTED_BRANDS = [
  "Adidas",
  "Alfred Dunhill",
  "Anthropologie",
  "Away",
  "Balenciaga",
  "Barnes & Noble",
  "Bose",
  "Dolce & Gabbana",
  "Dsquared2",
  "Fendi",
  "Fred",
  "Giorgio Armani",
  "Giuseppe Zanotti",
  "Guess",
  "Lemlem",
  "Miu Miu",
  "Moschino",
  "Nike",
  "Prada",
  "Rains",
  "Reformation",
  "RØDE",
  "Rimowa",
  "Sotheby's",
  "Victoria's Secret",
  "Zadig & Voltaire",
] as const;

/** Compared without case, accents, punctuation or spaces: "Dolce Gabbana" is "Dolce & Gabbana". */
export function brandKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/Ø/g, "O").replace(/ø/g, "o")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    // "&", "and" or nothing between two names all mean the same brand.
    .replace(/&|\band\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** The suggestions still to show, given the names of the brands already on MTRLZD. */
export function suggestedBrandsFor(onPlatform: readonly string[]): string[] {
  const taken = new Set(onPlatform.map(brandKey));
  return SUGGESTED_BRANDS.filter((n) => !taken.has(brandKey(n)));
}

/**
 * The rest of the first name that starts with what was typed, for the faint
 * completion in the search box: "pra" gives "da". Brands on MTRLZD come
 * first. Nothing for an empty query or when no name starts with it.
 */
export function brandCompletion(query: string, names: readonly string[]): string {
  const q = query.trimStart();
  if (!q) return "";
  const lower = q.toLowerCase();
  const hit = names.find((n) => n.toLowerCase().startsWith(lower) && n.length > q.length);
  return hit ? hit.slice(q.length) : "";
}
