// Builds the JSON-LD graph of each page from schema.config.json and puts it in the HTML.
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { walk, pagePath } from "./check.js";
import type { Item, SchemaConfig } from "./config.js";
import { extractBlocks, nodesOf } from "./extract.js";
import { isOrgType } from "./rules.js";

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

const join = (site: string, path: string) => site.replace(/\/$/, "") + path;

export interface PageInfo { path: string; title?: string }

/** The items astro-schema-kit adds to one page. */
export function itemsFor(path: string, cfg: SchemaConfig, site: string, pages: Map<string, PageInfo>): Item[] {
  const items: Item[] = [];
  const orgId = join(site, "/#organization");
  const siteName = (cfg.website?.["name"] as string | undefined) ?? (cfg.organization?.["name"] as string | undefined);
  const org: Item | undefined = cfg.organization ? { "@type": "Organization", ...cfg.organization, "@id": orgId, url: cfg.organization["url"] ?? join(site, "/") } : undefined;
  if (path === "/") {
    if (org) items.push(org);
    if (cfg.website || siteName)
      items.push({ "@type": "WebSite", name: siteName, ...cfg.website, "@id": join(site, "/#website"), url: join(site, "/"), ...(org ? { publisher: { "@id": orgId } } : {}) });
  }
  const crumbs = cfg.breadcrumbs ?? true;
  if (crumbs && path !== "/") {
    const home = (typeof crumbs === "object" && crumbs.home) || "Home";
    const segs = path.split("/").filter(Boolean);
    const list: { name: string; item: string }[] = [{ name: home, item: join(site, "/") }];
    for (let i = 0; i < segs.length; i++) {
      const p = "/" + segs.slice(0, i + 1).join("/") + (i === segs.length - 1 && /\.html?$/.test(segs[i]!) ? "" : "/");
      const info = pages.get(p);
      if (!info) continue; // folders without a page of their own are skipped
      list.push({ name: shortTitle(info.title ?? segs[i]!, siteName), item: join(site, p) });
    }
    if (list.length >= 2)
      items.push({
        "@type": "BreadcrumbList",
        "@id": join(site, path) + "#breadcrumb",
        itemListElement: list.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, ...(i < list.length - 1 ? { item: c.item } : {}) })),
      });
  }
  for (const it of cfg.pages?.[path] ?? []) {
    const types = [it["@type"]].flat();
    const out: Item = { ...it };
    // Products made by this organization: brand from the organization's name unless given
    if (types.includes("Product") && org && out["brand"] === undefined && org["name"]) out["brand"] = { "@type": "Brand", name: org["name"] };
    if (types.includes("Product") && out["url"] === undefined) out["url"] = join(site, path);
    items.push(out);
  }
  return items;
}

/** Types already written by hand on the page: astro-schema-kit does not add a second one. */
function handTypes(html: string): Set<string> {
  const blocks = extractBlocks(html.replace(new RegExp(`<script[^>]*${MARK}[^>]*>[\\s\\S]*?</script>`, "gi"), ""));
  return new Set(nodesOf(blocks).flatMap((n) => n.types));
}

export function inject(html: string, items: Item[]): { html: string; added: string[]; skipped: string[] } {
  const existing = handTypes(html);
  const skipped: string[] = [];
  const keep = items.filter((it) => {
    const t = String([it["@type"]].flat()[0]);
    const same = existing.has(t) || (isOrgType(t) && [...existing].some(isOrgType));
    if (same) skipped.push(t);
    return !same;
  });
  // Our previous block (a rebuild of an already processed file) is replaced
  html = html.replace(new RegExp(`\\s*<script[^>]*${MARK}[^>]*>[\\s\\S]*?</script>`, "gi"), "");
  if (!keep.length) return { html, added: [], skipped };
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": keep }).replace(/</g, "\\u003c");
  const tag = `<script type="application/ld+json" ${MARK}>${json}</script>`;
  const out = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${tag}</head>`) : tag + html;
  return { html: out, added: keep.map((it) => String([it["@type"]].flat()[0])), skipped };
}

export interface GenerateResult { page: string; added: string[]; skipped: string[] }

/** Adds the graph to every HTML page of a built site. */
export function generateSite(dir: string, cfg: SchemaConfig, site: string): GenerateResult[] {
  const files = walk(dir);
  const pages = new Map<string, PageInfo>();
  const html = new Map<string, string>();
  for (const f of files) {
    const h = readFileSync(f, "utf8");
    const p = pagePath(relative(dir, f));
    html.set(f, h);
    pages.set(p, { path: p, title: titleOf(h) });
  }
  const results: GenerateResult[] = [];
  for (const f of files) {
    const p = pagePath(relative(dir, f));
    if (/^\/404(\.html|\/)?$/.test(p) || /^\/500(\.html|\/)?$/.test(p)) continue;
    const r = inject(html.get(f)!, itemsFor(p, cfg, site, pages));
    if (r.added.length || r.html !== html.get(f)) writeFileSync(f, r.html);
    results.push({ page: p, added: r.added, skipped: r.skipped });
  }
  return results;
}
