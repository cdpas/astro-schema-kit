// Articles: what a built page says about itself (title, dates, image, author), and which pages a rule covers.
import type { Item } from "./config.js";
import { isIsoDate } from "./rules.js";

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/gi, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

/** The content of <meta property|name|itemprop="key">, decoded. */
export function meta(html: string, key: string): string | undefined {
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

export const absUrl = (u: string, site: string) =>
  /^https?:\/\//i.test(u) ? u : u.startsWith("//") ? "https:" + u : site.replace(/\/+$/, "") + (u.startsWith("/") ? u : "/" + u);

/** A date as pages write it, made ISO 8601: "2026-12-01 09:00" (valid in HTML) gets its "T". Anything else invalid is dropped. */
function isoOf(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const d = v.trim().replace(/^(\d{4}-\d{2}-\d{2})[ ](\d{2}:\d{2})/, "$1T$2");
  return isIsoDate(d) ? d : undefined;
}

export interface ArticleFacts {
  ogType?: string;
  title?: string;
  image?: string;
  published?: string;
  modified?: string;
  author?: string;
}

/** What a built page says about itself, from meta tags and <time datetime> elements. */
export function articleFacts(html: string): ArticleFacts {
  const f: ArticleFacts = {};
  const ogType = meta(html, "og:type")?.toLowerCase();
  if (ogType) f.ogType = ogType;
  const title = meta(html, "og:title");
  if (title) f.title = title;
  const image = meta(html, "og:image") ?? meta(html, "og:image:url") ?? meta(html, "twitter:image");
  if (image) f.image = image;
  const author = meta(html, "article:author") ?? meta(html, "author");
  if (author && !/^https?:\/\//i.test(author)) f.author = author;
  // <time datetime="...">: the first one is the publishing date; one after "updated" or "modified" is the modified date
  const body = html.slice(Math.max(0, html.search(/<body\b/i)));
  const times = [...body.matchAll(/<time\b[^>]*\bdatetime\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi)]
    .map((m) => ({ d: isoOf(m[1] ?? m[2] ?? m[3]) ?? "", before: body.slice(Math.max(0, m.index! - 80), m.index!).replace(/<[^>]+>/g, " ") }))
    .filter((t) => t.d);
  const updated = times.find((t) => /(updated|modified|aggiornat|ενημερ|actualiz|mis à jour|aktualisiert)[^.]*$/i.test(t.before));
  const published = isoOf(meta(html, "article:published_time")) ?? times.find((t) => t !== updated)?.d;
  const modified = isoOf(meta(html, "article:modified_time")) ?? updated?.d;
  if (published) f.published = published;
  if (modified) f.modified = modified;
  return f;
}

/** "/blog/*" matches /blog/a; "/blog/**" matches /blog/a and /blog/2026/a. Neither matches /blog itself. */
export function matches(pattern: string, route: string): boolean {
  let p = pattern.trim().replace(/\/+$/, "") || "/";
  if (!p.startsWith("/")) p = "/" + p;
  if (!/\*/.test(p)) return route === p;
  const re = p.split(/(\*\*|\*)/).map((x) => (x === "**" ? ".+" : x === "*" ? "[^/]+" : x.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("");
  return new RegExp(`^${re}$`).test(route);
}

/** "Jane Doe" -> a Person; an object or a list is kept as written. */
export function authorItems(v: unknown): Item[] | undefined {
  const one = (a: unknown): Item | undefined =>
    typeof a === "string" ? (a.trim() ? { "@type": "Person", name: a.trim() } : undefined) : a && typeof a === "object" ? (a as Item) : undefined;
  const out = (Array.isArray(v) ? v : [v]).map(one).filter((x): x is Item => !!x);
  return out.length ? out : undefined;
}
