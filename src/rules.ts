// Google rich-result rules, written from Google Search Central (read 17 Dec 2026). Each issue links to its source page.
import { isObject, type JsonObject, type Node } from "./extract.js";

export type Severity = "error" | "warning";

export interface Issue {
  severity: Severity;
  /** The type the issue is about, e.g. "Product". */
  type: string;
  /** The item's name when it has one, to find it on the page. */
  name?: string;
  /** Property path, e.g. "offers.priceCurrency". */
  property?: string;
  message: string;
  doc: string;
}

const G = "https://developers.google.com/search/docs/appearance/";
export const DOCS = {
  policies: G + "structured-data/sd-policies",
  product: G + "structured-data/product-snippet",
  merchant: G + "structured-data/merchant-listing",
  review: G + "structured-data/review-snippet",
  organization: G + "structured-data/organization",
  localBusiness: G + "structured-data/local-business",
  breadcrumb: G + "structured-data/breadcrumb",
  siteNames: G + "site-names",
  article: G + "structured-data/article",
  articleAuthor: G + "structured-data/article#author-bp",
  updates: "https://developers.google.com/search/updates",
};

/** Types Google no longer shows as rich results. */
export const RETIRED: Record<string, { since: string; doc: string }> = {
  FAQPage: { since: "7 May 2026", doc: "https://developers.google.com/search/updates#faq-deprecation" },
  HowTo: { since: "September 2023", doc: "https://developers.google.com/search/blog/2023/08/howto-faq-changes" },
  ClaimReview: { since: "2025", doc: "https://developers.google.com/search/blog/2025/06/simplifying-search-results" },
  SpecialAnnouncement: { since: "2025", doc: "https://developers.google.com/search/blog/2025/06/simplifying-search-results" },
  Occupation: { since: "2025 (estimated salary)", doc: "https://developers.google.com/search/blog/2025/06/simplifying-search-results" },
  Quiz: { since: "January 2026 (practice problems)", doc: DOCS.updates },
};

// Organization subtypes Google names, plus every LocalBusiness subtype we treat as LocalBusiness (address and name required).
const ORG_TYPES = new Set(["Organization", "Corporation", "OnlineBusiness", "OnlineStore", "NGO", "EducationalOrganization", "NewsMediaOrganization", "MedicalOrganization", "SportsOrganization", "Airline", "GovernmentOrganization", "PerformingGroup", "ResearchOrganization", "Project"]);
const LOCAL_TYPES = new Set(["LocalBusiness", "Store", "Restaurant", "FoodEstablishment", "CafeOrCoffeeShop", "Bakery", "BarOrPub", "Hotel", "LodgingBusiness", "Dentist", "MedicalBusiness", "Pharmacy", "AutomotiveBusiness", "AutoRepair", "HealthAndBeautyBusiness", "HairSalon", "BeautySalon", "DaySpa", "ProfessionalService", "LegalService", "Attorney", "RealEstateAgent", "TravelAgency", "HomeAndConstructionBusiness", "Electrician", "Plumber", "SportsActivityLocation", "ExerciseGym", "EntertainmentBusiness", "FinancialService", "JewelryStore", "ClothingStore", "ElectronicsStore", "FurnitureStore", "HardwareStore", "BookStore", "GroceryStore", "ShoeStore", "SportingGoodsStore", "ToyStore", "DepartmentStore", "ComputerStore", "MobilePhoneStore", "OutletStore", "PetStore", "Florist", "GardenStore", "HobbyShop", "HomeGoodsStore", "LiquorStore", "MensClothingStore", "MusicStore", "OfficeEquipmentStore", "TireShop", "WholesaleStore", "ConvenienceStore", "BikeStore", "AutoPartsStore", "MovieRentalStore", "PawnShop", "Optician"]);

/** Organization, its subtypes and every LocalBusiness type we know. */
export const isOrgType = (t: string) => ORG_TYPES.has(t) || LOCAL_TYPES.has(t);

/** Article and the subtypes Google reads as articles. */
const ARTICLE_TYPES = new Set(["Article", "NewsArticle", "BlogPosting", "LiveBlogPosting", "TechArticle", "ScholarlyArticle", "Report", "SatiricalArticle", "AnalysisNewsArticle", "OpinionNewsArticle", "ReportageNewsArticle", "ReviewNewsArticle", "BackgroundNewsArticle", "AskPublicNewsArticle", "SocialMediaPosting", "DiscussionForumPosting"]);
export const isArticleType = (t: string) => ARTICLE_TYPES.has(t) && t !== "SocialMediaPosting" && t !== "DiscussionForumPosting";

const AVAILABILITY = new Set(["BackOrder", "Discontinued", "InStock", "InStoreOnly", "LimitedAvailability", "OnlineOnly", "OutOfStock", "PreOrder", "PreSale", "SoldOut", "MadeToOrder", "Reserved"]);
const ISO_DATE_SHAPE = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:[Zz]|([+-])(\d{2})(?::?(\d{2}))?)?)?$/;
/** An ISO 8601 date or date-time that exists on the calendar: "2026-12-24", "2026-12-24T09:30:00+02:00". */
/** Milliseconds for a valid ISO date, also for the forms JavaScript can't parse ("t", "z", "+02", "+0200"). */
export function timeOf(v: string): number {
  let d = v.toUpperCase();
  if (!/T/.test(d)) d += "T00:00:00Z";
  d = d.replace(/([+-]\d{2})(\d{2})$/, "$1:$2").replace(/([+-]\d{2})$/, "$1:00");
  return new Date(d).getTime();
}

export function isIsoDate(v: string): boolean {
  const m = ISO_DATE_SHAPE.exec(v);
  if (!m) return false;
  const sign = m[7];
  const [y, mo, d, h, mi, sec, , zh, zm] = m.slice(1).map((x) => (x === undefined || x === "+" || x === "-" ? 0 : Number(x)));
  const days = new Date(Date.UTC(y!, mo!, 0)).getUTCDate();
  return mo! >= 1 && mo! <= 12 && d! >= 1 && d! <= days && h! <= 23 && mi! <= 59 && sec! <= 60 && zm! <= 59 && zh! * 60 + zm! <= (sign === "-" ? 12 : 14) * 60; // real offsets run from -12:00 to +14:00
}
const ISO_DATE = { test: isIsoDate };

export interface Context {
  /** Page path relative to the site root, "/" for the home page. */
  page: string;
  /** The site's origin, e.g. "https://example.com", when known. */
  site?: string;
  /** Size of an image by URL, when it can be read locally; undefined when unknown. */
  imageSize?: (url: string) => { width: number; height: number } | undefined;
  /** True when the URL points at this site and the file is not in the build output. */
  missing?: (url: string) => boolean;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v.trim() || undefined : typeof v === "number" ? String(v) : undefined);
const has = (o: JsonObject, k: string) => o[k] !== undefined && o[k] !== null && o[k] !== "" && !(Array.isArray(o[k]) && (o[k] as unknown[]).length === 0);
const nameOf = (o: JsonObject) => str(o["name"]) ?? str(o["headline"]);
const typeIn = (o: unknown, names: Set<string> | string[]) => {
  if (!isObject(o)) return false;
  const set = names instanceof Set ? names : new Set(names);
  return list(o["@type"]).some((t) => typeof t === "string" && set.has(t.replace(/^(https?:\/\/schema\.org\/|schema:)/, "")));
};
/** A URL as text: a string, or the url / @id / contentUrl of an object. */
const urlOf = (v: unknown): string | undefined => (isObject(v) ? str(v["url"]) ?? str(v["contentUrl"]) ?? str(v["@id"]) : str(v));
const absolute = (u: string) => /^https?:\/\//i.test(u);

/** A number Google can read: 39.99 or "39.99". Returns NaN when it is not one. */
export function priceNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v)) return Number(v);
  return NaN;
}

function priceProblem(v: unknown): string | undefined {
  if (typeof v === "number") return undefined;
  if (typeof v !== "string") return "is not a number";
  if (/^\s*\d+(\.\d+)?\s*$/.test(v)) return undefined;
  if (/^\s*\d+,\d+\s*$/.test(v)) return `"${v}" uses a comma: write it with a dot, e.g. "${v.replace(",", ".")}"`;
  if (/^\s*\d{1,3}([.,\s']\d{3})+([.,]\d{1,2})?\s*$/.test(v)) {
    // "1.290,00", "1,290.00", "1 290": thousands separators
    const t = v.trim(), m = /[.,](\d{1,2})$/.exec(t);
    const fixed = m ? t.slice(0, m.index).replace(/\D/g, "") + "." + m[1] : t.replace(/\D/g, "");
    return `"${v}" has a thousands separator: write it as "${fixed}"`;
  }
  if (/[^\d.,\s]/.test(v)) return `"${v}" has a currency sign or text: write only the number, and the currency in priceCurrency`;
  return `"${v}" is not a number`;
}

export function checkNode(n: Node, ctx: Context): Issue[] {
  const issues: Issue[] = [];
  const o = n.node;
  const type = n.types[0] ?? "(no @type)";
  const name = nameOf(o);
  const add = (severity: Severity, property: string | undefined, message: string, doc: string, t = type, nm = name) =>
    issues.push({ severity, type: t, ...(nm ? { name: nm } : {}), ...(property ? { property } : {}), message, doc });

  if (!n.types.length) {
    add("warning", "@type", "Item has no @type, so Google ignores it", DOCS.policies);
    return issues;
  }
  const ctxText = JSON.stringify(n.context ?? "");
  if (!/schema\.org/i.test(ctxText)) add("error", "@context", 'Missing "@context": "https://schema.org"', DOCS.policies);

  for (const t of n.types) {
    const r = RETIRED[t];
    if (r) add("warning", undefined, `Google no longer shows ${t} rich results (since ${r.since}). The markup is harmless but brings nothing in Google Search.`, r.doc, t);
  }

  if (n.types.includes("Product")) checkProduct(o, add, ctx);
  if (n.types.includes("BreadcrumbList")) checkBreadcrumb(o, add);
  if (n.types.includes("WebSite")) checkWebSite(o, add, ctx);
  if (n.types.some((t) => ORG_TYPES.has(t) || LOCAL_TYPES.has(t))) checkOrganization(o, n.types, add, ctx);
  if (n.types.some(isArticleType)) checkArticle(o, add, ctx);
  if (n.types.includes("Review") && !n.types.includes("Product")) checkReview(o, add, "", false);
  if (n.types.includes("AggregateRating")) checkAggregateRating(o, add, "", false);
  return issues;
}

const AUTHOR_PREFIX = /^(posted|written|published)?\s*by\s+/i;

/** "Jane Doe, John Smith" or "Jane Doe and John Smith": two or more full names in one field. "Doe, Jane" is one person. */
function severalPeople(nm: string): boolean {
  const parts = nm.split(/\s*,\s*|\s+(?:and|&|και)\s+/i).map((x) => x.trim()).filter(Boolean);
  return parts.length > 1 && parts.every((x) => /\S\s+\S/.test(x) && !/^(jr|sr|ii|iii|iv|phd|md)\.?$/i.test(x));
}

function checkArticle(o: JsonObject, add: Add, ctx: Context) {
  const doc = DOCS.article;
  if (!str(o["headline"]) && !str(o["name"])) add("warning", "headline", "Article has no headline: Google picks one from the page", doc);
  const dates: Record<string, number> = {};
  for (const k of ["datePublished", "dateModified"]) {
    const d = str(o[k]);
    if (o[k] === undefined) continue;
    if (!d || !ISO_DATE.test(d)) { add("error", k, `${k} "${String(o[k])}" is not an ISO 8601 date (e.g. "2026-12-24" or "2026-12-24T09:30:00+02:00")`, doc); continue; }
    if (/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/i.test(d)) add("warning", k, `${k} "${d}" has a time but no time zone: Google assumes its own (add e.g. "+02:00" or "Z")`, doc);
    dates[k] = timeOf(d);
  }
  if (o["datePublished"] === undefined) add("warning", "datePublished", "Article has no datePublished: Google guesses the date from the page", doc);
  if (dates["datePublished"] !== undefined && dates["datePublished"] > Date.now() + 864e5) add("warning", "datePublished", `datePublished ${str(o["datePublished"])} is in the future`, doc);
  if (dates["datePublished"] !== undefined && dates["dateModified"] !== undefined && dates["dateModified"] < dates["datePublished"])
    add("warning", "dateModified", "dateModified is earlier than datePublished", doc);
  const authors = list(o["author"]);
  if (!authors.length) add("warning", "author", "Article has no author", DOCS.articleAuthor);
  for (const a of authors) {
    if (typeof a === "string") { add("warning", "author", `author "${a}" is plain text: use { "@type": "Person", "name": "${a.replace(AUTHOR_PREFIX, "")}" }`, DOCS.articleAuthor); continue; }
    if (!isObject(a)) continue;
    if (Object.keys(a).length === 1 && a["@id"]) continue; // a reference to a Person or Organization elsewhere
    const nm = str(a["name"]);
    if (!nm) { add("warning", "author.name", "author has no name", DOCS.articleAuthor); continue; }
    if (AUTHOR_PREFIX.test(nm)) add("warning", "author.name", `author name "${nm}" starts with "by": give only the name`, DOCS.articleAuthor);
    else if (severalPeople(nm)) add("warning", "author.name", `author name "${nm}" looks like several people: give each author their own entry`, DOCS.articleAuthor);
    if (!a["@type"]) add("warning", "author.@type", `author "${nm}" has no @type: use "Person" or "Organization"`, DOCS.articleAuthor);
    for (const k of ["url", "sameAs"]) for (const u of list(a[k]).map(str)) if (u && !absolute(u)) add("warning", `author.${k}`, `author ${k} "${u}" should be a full URL`, DOCS.articleAuthor);
  }
  if (o["image"] === undefined) add("warning", "image", "Article has no image: Google shows articles with images more often", doc);
  else {
    checkImages(o["image"], "image", add, ctx, doc);
    for (const img of list(o["image"])) {
      const u = urlOf(img);
      const size = u ? ctx.imageSize?.(u) : undefined;
      if (size && size.width * size.height < 50000) add("warning", "image", `image is ${size.width}x${size.height} px; Google recommends at least 50,000 pixels (width x height)`, doc);
    }
  }
}

type Add = (severity: Severity, property: string | undefined, message: string, doc: string, t?: string, nm?: string) => void;

function checkImages(v: unknown, prop: string, add: Add, ctx: Context, doc: string) {
  for (const img of list(v)) {
    const u = urlOf(img);
    if (!u) { add("error", prop, "Image has no URL", doc); continue; }
    if (u.startsWith("data:")) add("error", prop, "Image is an inline data: URL; Google needs a crawlable image URL", doc);
    else if (!absolute(u)) add("warning", prop, `Image URL "${u}" is relative; use the full URL (https://...)`, doc);
    if (!u.startsWith("data:") && ctx.missing?.(u)) add("error", prop, `Image "${u}" is not in the build output, so Google gets a 404`, doc);
  }
}

function checkProduct(o: JsonObject, add: Add, ctx: Context) {
  if (!has(o, "name")) add("error", "name", "Product has no name (required)", DOCS.product);
  const offers = list(o["offers"]).filter(isObject);
  const hasReview = has(o, "review");
  const hasRating = has(o, "aggregateRating");
  if (!offers.length && !hasReview && !hasRating)
    add("error", "offers", "Product needs at least one of offers, review or aggregateRating to get a rich result", DOCS.product);

  // Merchant listing (a product people can buy on this page): an Offer with a price. AggregateOffer is a snippet-only shape.
  const sells = offers.some((of) => typeIn(of, ["Offer"]) && (has(of, "price") || isObject(of["priceSpecification"])));
  if (sells && !has(o, "image")) add("error", "image", "Product sold on this page has no image (required for merchant listings)", DOCS.merchant);
  if (has(o, "image")) checkImages(o["image"], "image", add, ctx, DOCS.merchant);

  offers.forEach((of, i) => {
    const p = offers.length > 1 ? `offers[${i}].` : "offers.";
    if (typeIn(of, ["AggregateOffer"])) {
      const lp = of["lowPrice"];
      if (lp === undefined) add("error", p + "lowPrice", "AggregateOffer has no lowPrice (required)", DOCS.product);
      else { const pr = priceProblem(lp); if (pr) add("error", p + "lowPrice", `lowPrice ${pr}`, DOCS.product); }
      if (!has(of, "priceCurrency")) add("error", p + "priceCurrency", "AggregateOffer has no priceCurrency (required)", DOCS.product);
      else checkCurrency(of["priceCurrency"], p + "priceCurrency", add, DOCS.product);
      return;
    }
    const spec = isObject(of["priceSpecification"]) ? (of["priceSpecification"] as JsonObject) : list(of["priceSpecification"]).find(isObject) as JsonObject | undefined;
    const priceVal = of["price"] ?? spec?.["price"];
    const curVal = of["price"] !== undefined ? of["priceCurrency"] : spec?.["priceCurrency"] ?? of["priceCurrency"];
    const priceProp = of["price"] !== undefined ? p + "price" : p + "priceSpecification.price";
    if (priceVal === undefined) add("error", p + "price", "Offer has no price (required)", DOCS.product);
    else {
      const pr = priceProblem(priceVal);
      if (pr) add("error", priceProp, `price ${pr}`, DOCS.merchant);
      else if (priceNumber(priceVal) <= 0) add("error", priceProp, "price is 0: merchant listings need a price greater than zero (leave the offer out for free or unpriced items)", DOCS.merchant);
    }
    if (curVal === undefined || curVal === "") add(sells ? "error" : "warning", p + "priceCurrency", 'Offer has no priceCurrency: add the three-letter ISO 4217 code, e.g. "EUR" (required for merchant listings)', DOCS.merchant);
    else checkCurrency(curVal, p + "priceCurrency", add, DOCS.merchant);
    const av = str(of["availability"]);
    if (av && !AVAILABILITY.has(av.replace(/^(https?:\/\/schema\.org\/|schema:)/, "")))
      add("error", p + "availability", `availability "${av}" is not a schema.org value; use e.g. "https://schema.org/InStock"`, DOCS.product);
    for (const k of ["priceValidUntil", "validFrom", "validThrough"]) {
      const d = str(of[k]);
      if (d && !ISO_DATE.test(d)) add("error", p + k, `${k} "${d}" is not an ISO 8601 date (e.g. "2027-12-31")`, DOCS.merchant);
    }
    const until = str(of["priceValidUntil"]);
    if (until && ISO_DATE.test(until) && timeOf(until) < Date.now())
      add("warning", p + "priceValidUntil", `priceValidUntil ${until} is in the past: Google may not show the price`, DOCS.product);
  });

  if (hasReview) list(o["review"]).filter(isObject).forEach((r, i, a) => checkReview(r, add, a.length > 1 ? `review[${i}].` : "review.", true));
  if (hasRating) list(o["aggregateRating"]).filter(isObject).forEach((r) => checkAggregateRating(r, add, "aggregateRating.", true));
}

function checkCurrency(v: unknown, prop: string, add: Add, doc: string) {
  const c = str(v);
  if (!c || !/^[A-Z]{3}$/.test(c)) add("error", prop, `priceCurrency "${String(v)}" is not a three-letter ISO 4217 code (e.g. "EUR", "USD")`, doc);
}

function checkReview(r: JsonObject, add: Add, p: string, nested: boolean) {
  const author = list(r["author"])[0];
  const authorName = isObject(author) ? str(author["name"]) : str(author);
  if (!authorName) add("error", p + "author", "Review has no author name (required)", DOCS.review);
  else if (authorName.length >= 100) add("error", p + "author", "Review author name is 100 characters or longer", DOCS.review);
  if (!nested && !isObject(r["itemReviewed"])) add("error", p + "itemReviewed", "Review has no itemReviewed (required when it is not nested in the reviewed item)", DOCS.review);
  const rating = r["reviewRating"];
  const notes = has(r, "positiveNotes") || has(r, "negativeNotes");
  if (!isObject(rating) || rating["ratingValue"] === undefined) {
    // Google's own pros-and-cons product review example has no rating: inside a Product, notes alone are fine.
    if (!nested) add("error", p + "reviewRating.ratingValue", "Review has no reviewRating.ratingValue (required)", DOCS.review);
    else if (!notes) add("warning", p + "reviewRating.ratingValue", "Review has no reviewRating.ratingValue, so it shows no stars", DOCS.review);
  }
}

function checkAggregateRating(r: JsonObject, add: Add, p: string, nested: boolean) {
  if (r["ratingValue"] === undefined) add("error", p + "ratingValue", "AggregateRating has no ratingValue (required)", DOCS.review);
  if (r["ratingCount"] === undefined && r["reviewCount"] === undefined) add("error", p + "ratingCount", "AggregateRating needs ratingCount or reviewCount (one is required)", DOCS.review);
  if (!nested && !isObject(r["itemReviewed"])) add("error", p + "itemReviewed", "AggregateRating has no itemReviewed (required when it is not nested in the rated item)", DOCS.review);
}

function checkBreadcrumb(o: JsonObject, add: Add) {
  const items = list(o["itemListElement"]).filter(isObject);
  if (!items.length) { add("error", "itemListElement", "BreadcrumbList has no itemListElement (required)", DOCS.breadcrumb, "BreadcrumbList", undefined); return; }
  if (items.length < 2) add("error", "itemListElement", "BreadcrumbList needs at least two items", DOCS.breadcrumb, "BreadcrumbList", undefined);
  const positions = items.map((it) => Number(it["position"]));
  items.forEach((it, i) => {
    const p = `itemListElement[${i}].`;
    const pos = it["position"];
    if (pos === undefined) add("error", p + "position", "Breadcrumb item has no position (required)", DOCS.breadcrumb, "BreadcrumbList", undefined);
    else if (!Number.isInteger(Number(pos)) || Number(pos) < 1) add("error", p + "position", `position ${JSON.stringify(pos)} is not a whole number from 1`, DOCS.breadcrumb, "BreadcrumbList", undefined);
    const item = it["item"];
    const itemName = isObject(item) ? str(item["name"]) : undefined;
    if (!has(it, "name") && !itemName) add("error", p + "name", "Breadcrumb item has no name (required)", DOCS.breadcrumb, "BreadcrumbList", undefined);
    const last = Number(pos) === Math.max(...positions.filter(Number.isFinite));
    const u = urlOf(item);
    if (!u && !last) add("error", p + "item", "Breadcrumb item has no item URL (required except for the last item)", DOCS.breadcrumb, "BreadcrumbList", undefined);
    if (u && !absolute(u)) add("warning", p + "item", `item URL "${u}" is relative; use the full URL`, DOCS.breadcrumb, "BreadcrumbList", undefined);
  });
  const sorted = [...positions].sort((a, b) => a - b);
  if (positions.every(Number.isInteger) && sorted.some((v, i) => v !== i + 1))
    add("error", "itemListElement", `positions should run 1, 2, 3... without gaps or repeats (found ${positions.join(", ")})`, DOCS.breadcrumb, "BreadcrumbList", undefined);
}

function checkWebSite(o: JsonObject, add: Add, ctx: Context) {
  if (!has(o, "name")) add("error", "name", "WebSite has no name: Google uses it as the site name (required)", DOCS.siteNames);
  const u = str(o["url"]);
  if (!u) add("error", "url", "WebSite has no url: give the home page, e.g. https://example.com/ (required)", DOCS.siteNames);
  else {
    if (!absolute(u)) add("error", "url", `WebSite url "${u}" must be the full home page URL, e.g. https://example.com/`, DOCS.siteNames);
    else if (new URL(u).pathname !== "/") add("error", "url", `WebSite url "${u}" is not a home page: site names work per domain or subdomain, not per folder`, DOCS.siteNames);
    if (ctx.site && absolute(u) && new URL(u).host.replace(/^(www|m)\./, "") !== new URL(ctx.site).host.replace(/^(www|m)\./, ""))
      add("warning", "url", `WebSite url "${u}" is on a different domain than the site (${ctx.site})`, DOCS.siteNames);
  }
}

function checkOrganization(o: JsonObject, types: string[], add: Add, ctx: Context) {
  const local = types.some((t) => LOCAL_TYPES.has(t));
  const doc = local ? DOCS.localBusiness : DOCS.organization;
  if (local) {
    if (!has(o, "name")) add("error", "name", "LocalBusiness has no name (required)", doc);
    if (!has(o, "address")) add("error", "address", "LocalBusiness has no address (required)", doc);
    const pr = str(o["priceRange"]);
    if (pr && pr.length >= 100) add("error", "priceRange", "priceRange is 100 characters or longer: Google will not show it", doc);
    for (const g of list(o["geo"]).filter(isObject))
      for (const k of ["latitude", "longitude"]) {
        const v = str(g[k]);
        if (v && (v.split(".")[1] ?? "").length < 5) add("warning", `geo.${k}`, `geo.${k} ${v} has fewer than 5 decimals`, doc);
      }
  }
  const logo = o["logo"];
  if (logo !== undefined) {
    const u = urlOf(logo);
    if (!u) add("error", "logo", "logo has no URL", DOCS.organization);
    else {
      if (!absolute(u)) add("warning", "logo", `logo URL "${u}" is relative; use the full URL`, DOCS.organization);
      if (ctx.missing?.(u)) add("error", "logo", `logo "${u}" is not in the build output, so Google gets a 404`, DOCS.organization);
      const size = ctx.imageSize?.(u);
      if (size && (size.width < 112 || size.height < 112)) add("error", "logo", `logo is ${size.width}x${size.height} px; Google needs at least 112x112`, DOCS.organization);
    }
  }
  for (const a of list(o["address"]).filter(isObject)) {
    const c = str(a["addressCountry"]) ?? (isObject(a["addressCountry"]) ? str((a["addressCountry"] as JsonObject)["name"]) : undefined);
    if (c && !/^[A-Z]{2}$/.test(c)) add("warning", "address.addressCountry", `addressCountry "${c}" should be a two-letter ISO 3166-1 code, e.g. "GR"`, doc);
  }
  const fd = str(o["foundingDate"]);
  if (fd && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(fd)) add("error", "foundingDate", `foundingDate "${fd}" is not an ISO 8601 date`, DOCS.organization);
  for (const s of list(o["sameAs"])) {
    const u = str(s);
    if (u && !absolute(u)) add("warning", "sameAs", `sameAs "${u}" should be a full URL`, DOCS.organization);
  }
}
