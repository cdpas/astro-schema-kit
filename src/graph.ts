// Builds the JSON-LD graph of each page from schema.config.json and puts it in the HTML.
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { walk, pagePath } from "./check.js";
import type { Item, SchemaConfig } from "./config.js";
import { extractBlocks, nodesOf } from "./extract.js";
import { isArticleType, isOrgType } from "./rules.js";
import { absUrl, articleFacts, authorItems, matches, type ArticleFacts } from "./article.js";

export const MARK = "data-astro-schema-kit";

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/gi, "'").replace(/&nbsp;/g, " ").trim();

export function titleOf(html: string): string | undefined {
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const text = (s?: string) => (s ? decode(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")) : undefined);
  return text(title) || text(h1);
}

/** "Stil Timepieces - S6P Straight Six Pista" -> "S6P Straight Six Pista" when the site name is "Stil Timepieces". */
export function shortTitle(title: string, siteName?: string): string {
  if (!siteName) return title;
  const esc = siteName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const t = title.replace(new RegExp(`^\\s*${esc}\\s*[-–—|:·]\\s*`, "i"), "").replace(new RegExp(`\\s*[-–—|:·]\\s*${esc}\\s*$`, "i"), "");
  return t || title;
}

/** How this site writes its URLs (from astro.config: base, trailingSlash, build.format, i18n). */
export interface UrlStyle {
  /** Astro's base, e.g. "/docs". */
  base?: string;
  /** false when URLs have no trailing slash (trailingSlash "never" or build.format "file"). */
  slash?: boolean;
  /** Language folders that start their own breadcrumbs, e.g. ["it", "el"]. */
  locales?: string[];
}

/** "/shop/a/index.html", "/shop/a/", "/shop/a.html", "/shop/a" -> "/shop/a"; the home page is "/". */
export function routeOf(path: string): string {
  let r = ("/" + path.trim()).replace(/\/{2,}/g, "/").replace(/\/index\.html?$/i, "/").replace(/\.html?$/i, "").split(/[?#]/)[0]!;
  if (r.length > 1) r = r.replace(/\/+$/, "");
  return r || "/";
}

/** The full URL of a route on this site. */
export function urlFor(site: string, route: string, style: UrlStyle = {}): string {
  const base = (style.base ?? "").replace(/^\/*/, "/").replace(/\/+$/, "");
  const origin = site.replace(/\/+$/, "");
  if (route === "/") return origin + base + (base && style.slash === false ? "" : "/");
  return origin + base + route + (style.slash === false ? "" : "/");
}

export interface PageInfo { route: string; title?: string; canonical?: string; facts?: ArticleFacts }

function homesOf(cfg: SchemaConfig, style: UrlStyle): Map<string, string | undefined> {
  // breadcrumb roots: "/" plus language folders, by route, with a name when given
  const homes = new Map<string, string | undefined>([["/", undefined]]);
  for (const l of style.locales ?? []) homes.set(routeOf(l), undefined);
  const home = typeof cfg.breadcrumbs === "object" ? cfg.breadcrumbs.home : undefined;
  if (typeof home === "string") homes.set("/", home);
  else if (home) for (const [k, v] of Object.entries(home)) homes.set(routeOf(k), v);
  return homes;
}

/** The items astro-schema-kit adds to one page. */
export function itemsFor(route: string, cfg: SchemaConfig, site: string, pages: Map<string, PageInfo>, style: UrlStyle = {}): Item[] {
  const items: Item[] = [];
  const url = (r: string) => pages.get(r)?.canonical ?? urlFor(site, r, style);
  const home = urlFor(site, "/", style);
  const orgId = home.replace(/\/?$/, "/") + "#organization";
  const siteName = (cfg.website?.["name"] as string | undefined) ?? (cfg.organization?.["name"] as string | undefined);
  const org: Item | undefined = cfg.organization ? { "@type": "Organization", ...absoluteImages({ ...cfg.organization }, site), "@id": orgId, url: cfg.organization["url"] ?? home } : undefined;
  if (route === "/") {
    if (org) items.push(org);
    // Google takes site names only from a domain's home page, not from a folder (base)
    if ((cfg.website || siteName) && !style.base)
      items.push({ "@type": "WebSite", name: siteName, ...cfg.website, "@id": home.replace(/\/?$/, "/") + "#website", url: home, ...(org ? { publisher: { "@id": orgId } } : {}) });
  }
  const homes = homesOf(cfg, style);
  if ((cfg.breadcrumbs ?? true) && !homes.has(route)) {
    // the deepest breadcrumb root this page is under ("/it" for "/it/negozio"), if that page exists
    const root = [...homes.keys()].filter((h) => h === "/" || (route.startsWith(h + "/") && pages.has(h))).sort((a, b) => b.length - a.length)[0]!;
    const rootName = homes.get(root) ?? (root === "/" ? "Home" : shortTitle(pages.get(root)?.title ?? root.slice(1), siteName));
    const list: { name: string; item: string }[] = [{ name: rootName, item: url(root) }];
    const segs = route.slice(root === "/" ? 1 : root.length + 1).split("/").filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      const r = (root === "/" ? "" : root) + "/" + segs.slice(0, i + 1).join("/");
      const info = pages.get(r);
      if (!info) continue; // folders without a page of their own are skipped
      list.push({ name: shortTitle(info.title ?? segs[i]!, siteName), item: url(r) });
    }
    if (list.length >= 2)
      items.push({
        "@type": "BreadcrumbList",
        "@id": url(route) + "#breadcrumb",
        itemListElement: list.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, ...(i < list.length - 1 ? { item: c.item } : {}) })),
      });
  }
  const own = pageItems(cfg).get(route) ?? [];
  const article = own.some((it) => [it["@type"]].flat().some((t) => isArticleType(String(t)))) ? undefined : articleItem(route, cfg, site, pages, url, siteName, org ? orgId : undefined);
  if (article) items.push(article);
  for (const it of own) {
    const types = [it["@type"]].flat();
    const out: Item = absoluteImages({ ...it }, site);
    // Products made by this organization: brand from the organization's name unless given
    if (types.includes("Product") && org && out["brand"] === undefined && org["name"]) out["brand"] = { "@type": "Brand", name: org["name"] };
    if (types.includes("Product") && out["url"] === undefined) out["url"] = url(route);
    items.push(out);
  }
  return items;
}

/** The rule that covers a page, if any. */
export function articleRule(route: string, cfg: SchemaConfig) {
  return (cfg.articles ?? []).find((r) => [r.match].flat().some((m) => matches(m, route)));
}

/** An article for a page under an article rule, from what the page says about itself. */
function articleItem(route: string, cfg: SchemaConfig, site: string, pages: Map<string, PageInfo>, url: (r: string) => string, siteName?: string, publisher?: string): Item | undefined {
  const rule = articleRule(route, cfg);
  const info = pages.get(route);
  const f = info?.facts;
  if (!rule || !f || !(f.published || f.ogType === "article")) return undefined;
  const headline = shortTitle(f.title ?? info?.title ?? "", siteName) || undefined;
  const image = f.image ? absUrl(f.image, site) : rule.image;
  const author = authorItems(f.author) ?? authorItems(rule.author);
  const it: Item = { "@type": rule.type ?? "BlogPosting", "@id": url(route) + "#article" };
  if (headline) it["headline"] = headline;
  if (image) it["image"] = image;
  if (f.published) it["datePublished"] = f.published;
  if (f.modified) it["dateModified"] = f.modified;
  if (author) it["author"] = author.length === 1 ? author[0] : author;
  if (publisher) it["publisher"] = { "@id": publisher };
  it["mainEntityOfPage"] = url(route);
  return absoluteImages(it, site);
}

/** "/img/a.jpg" in schema.config.json becomes "https://site/img/a.jpg": Google needs full URLs. */
function absoluteImages(it: Item, site: string): Item {
  const abs = (v: unknown): unknown =>
    typeof v === "string" && v.startsWith("/") && !v.startsWith("//") ? site.replace(/\/+$/, "") + v
      : Array.isArray(v) ? v.map(abs) : v;
  for (const k of ["image", "logo"]) if (it[k] !== undefined) it[k] = abs(it[k]);
  return it;
}

/** cfg.pages by route, so "/shop/a", "/shop/a/" and "/shop/a.html" all match. */
const pageItemsCache = new WeakMap<SchemaConfig, Map<string, Item[]>>();
export function pageItems(cfg: SchemaConfig): Map<string, Item[]> {
  const cached = pageItemsCache.get(cfg);
  if (cached) return cached;
  const m = new Map<string, Item[]>();
  pageItemsCache.set(cfg, m);
  for (const [k, v] of Object.entries(cfg.pages ?? {})) m.set(routeOf(k), [...(m.get(routeOf(k)) ?? []), ...(Array.isArray(v) ? v : [v as Item])]);
  return m;
}

/** Types already written by hand on the page: astro-schema-kit does not add a second one. */
function handTypes(html: string): Set<string> {
  const blocks = extractBlocks(html.replace(new RegExp(`<script[^>]*${MARK}[^>]*>[\\s\\S]*?</script>`, "gi"), ""));
  return new Set(nodesOf(blocks).flatMap((n) => n.types));
}

const handTypesHave = (html: string, f: (t: string) => boolean) => [...handTypes(html)].some(f);

export function inject(html: string, items: Item[]): { html: string; added: string[]; skipped: string[] } {
  const existing = handTypes(html);
  const skipped: string[] = [];
  const keep = items.filter((it) => {
    const t = String([it["@type"]].flat()[0]);
    const same = existing.has(t) || (isOrgType(t) && [...existing].some(isOrgType)) || (isArticleType(t) && [...existing].some(isArticleType));
    if (same) skipped.push(t);
    return !same;
  });
  // Our previous block (a rebuild of an already processed file) is replaced
  html = html.replace(new RegExp(`\\s*<script[^>]*${MARK}[^>]*>[\\s\\S]*?</script>`, "gi"), "");
  // no </head>: an HTML fragment (e.g. a partial for htmx), not a page; left as it is
  if (!keep.length || !/<\/head>/i.test(html)) return { html, added: [], skipped };
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": keep }).replace(/</g, "\\u003c");
  const tag = `<script type="application/ld+json" ${MARK}>${json}</script>`;
  const out = html.replace(/<\/head>/i, (m) => tag + m);
  return { html: out, added: keep.map((it) => String([it["@type"]].flat()[0])), skipped };
}

export interface GenerateResult { page: string; added: string[]; skipped: string[] }

const isRedirect = (html: string) => /<meta[^>]+http-equiv=["']?refresh/i.test(html);

function canonicalOf(html: string, site: string): string | undefined {
  const tag = /<link\b[^>]*rel=["']?canonical["']?[^>]*>/i.exec(html)?.[0];
  const href = tag && /href=["']?([^"'\s>]+)/i.exec(tag)?.[1];
  return href && href.startsWith(site.replace(/\/+$/, "") + "/") ? href.replace(/&amp;/g, "&") : undefined;
}

/** Adds the graph to every HTML page of a built site. `unknown` lists schema.config.json pages that were not built. */
export function generateSite(dir: string, cfg: SchemaConfig, site: string, style: UrlStyle = {}): GenerateResult[] & { unknown?: string[]; noDate?: string[] } {
  const files = walk(dir);
  const pages = new Map<string, PageInfo>();
  const html = new Map<string, string>();
  for (const f of files) {
    const h = readFileSync(f, "utf8");
    html.set(f, h);
    if (isRedirect(h)) continue;
    const r = routeOf(pagePath(relative(dir, f)));
    pages.set(r, { route: r, title: titleOf(h), canonical: canonicalOf(h, site), ...(cfg.articles?.length ? { facts: articleFacts(h) } : {}) });
  }
  const results: GenerateResult[] & { unknown?: string[]; noDate?: string[] } = [];
  const noDate: string[] = [];
  for (const f of files) {
    const r = routeOf(pagePath(relative(dir, f)));
    if (/^\/(404|500)$/.test(r) || isRedirect(html.get(f)!)) continue;
    const items = itemsFor(r, cfg, site, pages, style);
    if (articleRule(r, cfg) && !items.some((it) => isArticleType(String([it["@type"]].flat()[0]))) && !handTypesHave(html.get(f)!, isArticleType))
      noDate.push(pagePath(relative(dir, f)));
    const out = inject(html.get(f)!, items);
    if (out.html !== html.get(f)) writeFileSync(f, out.html);
    results.push({ page: pagePath(relative(dir, f)), added: out.added, skipped: out.skipped });
  }
  results.unknown = [...pageItems(cfg).keys()].filter((k) => !pages.has(k));
  results.noDate = noDate;
  return results;
}
