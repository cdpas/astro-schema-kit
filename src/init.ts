// init: drafts schema.config.json from a built site. Only what the pages show; the rest is left for you.
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { pagePath, walk } from "./check.js";
import type { ArticleRule, Item, SchemaConfig } from "./config.js";
import { extractBlocks, nodesOf } from "./extract.js";
import { MARK, titleOf } from "./graph.js";
import { isArticleType, isOrgType } from "./rules.js";
import { articleFacts } from "./article.js";
import { routeOf } from "./graph.js";

/** "en", "it", "pt-br", "zh-hant": a language folder. */
const LANG = /^[a-z]{2,3}([-_][a-z0-9]{2,8})?$/i;

const SOCIAL = /^https?:\/\/(www\.)?(facebook\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|youtube\.com|tiktok\.com|pinterest\.[a-z.]+|threads\.net|bsky\.app|github\.com|mastodon\.social)\/[^"'\s?#]+/i;
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

function meta(html: string, key: string): string | undefined {
  for (const m of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const a = m[1] ?? "";
    const k = /\b(?:property|name|itemprop)\s*=\s*["']?([^"'\s>]+)/i.exec(a)?.[1];
    if (k?.toLowerCase() === key.toLowerCase()) {
      const c = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(a);
      const v = c?.[1] ?? c?.[2] ?? c?.[3];
      if (v) return decode(v);
    }
  }
  return undefined;
}

const abs = (u: string, site: string) => (/^https?:\/\//i.test(u) ? u : u.startsWith("//") ? "https:" + u : site.replace(/\/$/, "") + (u.startsWith("/") ? u : "/" + u));

function logoOf(html: string, site: string): string | undefined {
  // an <img> that says it is the logo, else the biggest declared icon
  for (const m of html.matchAll(/<img\b([^>]*)>/gi)) {
    const a = m[1] ?? "";
    if (/logo/i.test(a)) {
      const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(a);
      const v = src?.[1] ?? src?.[2] ?? src?.[3];
      if (v && !v.startsWith("data:")) return abs(decode(v), site);
    }
  }
  let best: { href: string; size: number } | undefined;
  for (const m of html.matchAll(/<link\b([^>]*)>/gi)) {
    const a = m[1] ?? "";
    if (!/\brel\s*=\s*["']?[^"'>]*(icon|apple-touch-icon)/i.test(a)) continue;
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(a);
    const h = href?.[1] ?? href?.[2] ?? href?.[3];
    if (!h || h.startsWith("data:") || /\.ico(\?|$)/i.test(h)) continue;
    const size = Number(/\bsizes\s*=\s*["']?(\d+)x/i.exec(a)?.[1] ?? (/apple-touch-icon/i.test(a) ? 180 : 0));
    if (!best || size > best.size) best = { href: decode(h), size };
  }
  return best ? abs(best.href, site) : undefined;
}

/** A price as Google wants it: "1234.50". Understands "1.234,50", "1,234.50", "390". */
export function normalisePrice(text: string): string | undefined {
  const t = text.replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(t)) return undefined;
  const lastSep = Math.max(t.lastIndexOf("."), t.lastIndexOf(","));
  if (lastSep >= 0 && [1, 2].includes(t.length - lastSep - 1)) return t.slice(0, lastSep).replace(/[.,]/g, "") + "." + t.slice(lastSep + 1);
  return t.replace(/[.,]/g, "");
}

export interface InitReport {
  config: SchemaConfig;
  notes: string[];
}

export function draft(dir: string, site: string): InitReport {
  const notes: string[] = [];
  const files = walk(dir);
  const pages = files.map((f) => ({ path: pagePath(relative(dir, f)), html: readFileSync(f, "utf8").replace(new RegExp(`<script[^>]*${MARK}[^>]*>[\\s\\S]*?</script>`, "gi"), "") }));
  const home = pages.find((p) => p.path === "/");
  const cfg: SchemaConfig = {};

  // Organization: what the site already declares, else the visible facts
  const handOrg = pages.flatMap((p) => nodesOf(extractBlocks(p.html))).find((n) => n.types.some(isOrgType));
  if (handOrg) {
    const { "@context": _c, "@id": _i, ...org } = handOrg.node;
    cfg.organization = org;
    notes.push(`organization: copied from the ${handOrg.types[0]} your pages already have. Remove that block from the page so it is not there twice.`);
  } else if (home) {
    const name = meta(home.html, "og:site_name") ?? titleOf(home.html)?.split(/\s[-–—|:·]\s/)[0];
    const org: Item = { "@type": "Organization" };
    if (name) org["name"] = name;
    const logo = logoOf(home.html, site);
    if (logo) org["logo"] = logo;
    const social = [...new Set([...home.html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => decode(m[1]!)).filter((u) => SOCIAL.test(u) && !/\/(sharer|share|intent)\b/i.test(u)))];
    if (social.length) org["sameAs"] = social;
    cfg.organization = org;
    notes.push(`organization: drafted from the home page (${Object.keys(org).filter((k) => k !== "@type").join(", ") || "nothing found"}). Check the name and logo; a shop can use "OnlineStore", a shop with an address "Store" or "LocalBusiness" with "address".`);
  }
  const siteName = (cfg.organization?.["name"] as string | undefined) ?? (home ? meta(home.html, "og:site_name") : undefined);
  if (siteName) cfg.website = { name: siteName };
  cfg.breadcrumbs = true;

  // Products: pages that say so (og:type product, product:price meta tags) and are not already marked up
  const products: Record<string, Item[]> = {};
  const noPrice: string[] = [];
  for (const p of pages) {
    const hand = nodesOf(extractBlocks(p.html)).some((n) => n.types.includes("Product"));
    const ogType = meta(p.html, "og:type")?.toLowerCase();
    const amount = meta(p.html, "product:price:amount") ?? meta(p.html, "og:price:amount");
    const currency = meta(p.html, "product:price:currency") ?? meta(p.html, "og:price:currency");
    if (hand || !(ogType === "product" || ogType === "og:product" || amount)) continue;
    const name = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(p.html)?.[1]?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || meta(p.html, "og:title");
    const image = meta(p.html, "og:image");
    const price = amount ? normalisePrice(amount) : undefined;
    if (!price || !currency) { noPrice.push(p.path); continue; }
    const item: Item = { "@type": "Product", name: name ? decode(name) : p.path };
    if (image) item["image"] = abs(image, site);
    const desc = meta(p.html, "og:description") ?? meta(p.html, "description");
    if (desc) item["description"] = desc;
    item["offers"] = { "@type": "Offer", price, priceCurrency: currency.toUpperCase(), availability: "https://schema.org/InStock" };
    products[p.path] = [item];
  }
  if (Object.keys(products).length) {
    cfg.pages = products;
    notes.push(`products: drafted ${Object.keys(products).length} from the price tags of their pages. Check availability (set to InStock).`);
  }
  if (noPrice.length) notes.push(`products without a price tag on the page, not drafted: ${noPrice.join(", ")}. Add them under "pages" by hand.`);
  const handProducts = pages.filter((p) => nodesOf(extractBlocks(p.html)).some((n) => n.types.includes("Product"))).map((p) => p.path);
  if (handProducts.length) notes.push(`products already marked up on their pages (kept as they are, and checked): ${handProducts.join(", ")}`);
  // Articles: folders where at least two pages show a date or say og:type "article".
  // Grouped by the folder each post sits in (/en/blog/a -> /en/blog), so a language prefix doesn't pull in the whole language.
  const groups = new Map<string, { deep: boolean; routes: string[]; authors: (string | undefined)[] }>();
  const handArticles: string[] = [];
  for (const p of pages) {
    const r = routeOf(p.path);
    const segs = r.split("/").filter(Boolean);
    if (segs.length < 2) continue;
    if (nodesOf(extractBlocks(p.html)).some((n) => n.types.some(isArticleType))) { handArticles.push(p.path); continue; }
    const f = articleFacts(p.html);
    if (!(f.published || f.ogType === "article")) continue;
    // date folders belong to the blog above them: /blog/2026/01/a -> /blog, with "**" so next year's posts match too
    const folders = segs.slice(0, -1);
    let keep = folders.length;
    // trailing date folders: a year (19xx, 20xx), then optionally a month and a day
    const year = folders.findIndex((x, i) => /^(19|20)\d{2}$/.test(x) && folders.slice(i + 1).every((y, j) => (j === 0 ? /^(0?[1-9]|1[0-2])$/ : /^(0?[1-9]|[12]\d|3[01])$/).test(y)) && folders.length - i <= 3);
    if (year >= 0) keep = Math.max(year, 1); // a year at the top of the site keeps its own folder: /2026/**
    // never widen to a language root (/en/2026/a stays /en/2026/*): a language holds more than its blog
    if (keep < folders.length && keep === 1 && LANG.test(folders[0]!)) keep = folders.length;
    const key = "/" + folders.slice(0, keep).join("/");
    const g = groups.get(key) ?? { deep: false, routes: [], authors: [] };
    if (keep < folders.length) g.deep = true;
    g.routes.push(r);
    g.authors.push(f.author);
    groups.set(key, g);
  }
  const merged = groups;
  const rootYears = [...groups.keys()].filter((k) => /^\/(19|20)\d{2}(\/|$)/.test(k));
  const rules = [...merged].filter(([, g]) => g.routes.length >= 2).sort(([a], [b]) => a.localeCompare(b)).map(([folder, g]) => {
    const rule: ArticleRule = { match: `${folder}/${g.deep ? "**" : "*"}`, type: "BlogPosting" };
    const names = new Set(g.authors);
    if (names.size === 1 && g.authors[0]) rule.author = g.authors[0];
    return { rule, count: g.routes.length, pageAuthors: !(names.size === 1 && !g.authors[0]) };
  });
  if (rules.length) {
    cfg.articles = rules.map((r) => r.rule);
    for (const r of rules)
      notes.push(`articles: ${r.count} pages under ${r.rule.match} become a BlogPosting (headline, dates, image from each page).` +
        (r.rule.author ? "" : r.pageAuthors ? " Authors come from each page's <meta name=\"author\">." : ' Add "author" to the rule: none of these pages names one.'));
  }
  if (rootYears.length && rules.some((r) => rootYears.some((k) => String(r.rule.match).startsWith(k + "/"))))
    notes.push(`articles: your posts sit in year folders at the top of the site (${rootYears.join(", ")}), so each rule covers one year. Add a rule for each new year, e.g. { "match": "/${new Date().getFullYear() + 1}/**" }.`);
  if (handArticles.length) notes.push(`articles already marked up on their pages (kept as they are, and checked): ${handArticles.slice(0, 5).join(", ")}${handArticles.length > 5 ? ", ..." : ""}`);
  return { config: cfg, notes };
}
