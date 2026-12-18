// Checks every HTML page of a built site.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { extractBlocks, nodesOf } from "./extract.js";
import { imageSize } from "./images.js";
import { checkNode, DOCS, type Issue } from "./rules.js";

export interface PageResult {
  /** "/", "/shop/field-watch/", ... */
  page: string;
  blocks: number;
  types: string[];
  issues: Issue[];
}

export function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if ([".html", ".htm"].includes(extname(name).toLowerCase())) out.push(p);
  }
  return out;
}

/** "index.html" -> "/", "shop/a/index.html" -> "/shop/a/", "about.html" -> "/about.html" */
export function pagePath(rel: string): string {
  const p = "/" + rel.split(sep).join("/");
  return p.replace(/\/index\.html?$/i, "/");
}

export interface CheckOptions {
  /** Site origin, e.g. "https://example.com": images on it are read from the build folder. */
  site?: string;
  /** Astro's base, e.g. "/docs": stripped from URLs before looking for files in the build folder. */
  base?: string;
}

export function checkHtml(html: string, page: string, dir: string, opts: CheckOptions = {}): PageResult {
  const blocks = extractBlocks(html);
  const issues: Issue[] = [];
  for (const b of blocks)
    if (b.error) issues.push({ severity: "error", type: "JSON-LD", message: `Block ${b.index} is not valid JSON (${b.error}); Google ignores all of it`, doc: DOCS.policies });
  const nodes = nodesOf(blocks);
  // A URL on this site ("/x.png" or "https://site/x.png") maps to a file in the build folder.
  const local = (u: string): string | undefined => {
    let path: string | undefined;
    if (u.startsWith("/") && !u.startsWith("//")) path = u;
    else if (opts.site && u.startsWith(opts.site.replace(/\/$/, "") + "/")) path = u.slice(opts.site.replace(/\/$/, "").length);
    if (!path) return undefined;
    const base = (opts.base ?? "").replace(/\/+$/, "");
    if (base && base !== "/" && (path === base || path.startsWith(base + "/"))) path = path.slice(base.length) || "/";
    try { return join(dir, decodeURIComponent(path.split(/[?#]/)[0]!)); } catch { return undefined; }
  };
  const isFile = (f: string) => existsSync(f) && statSync(f).isFile();
  const sizes = (u: string) => { const f = local(u); return f && isFile(f) ? imageSize(readFileSync(f)) : undefined; };
  const missing = (u: string) => { const f = local(u); return f !== undefined && !isFile(f); };
  for (const n of nodes) issues.push(...checkNode(n, { page, site: opts.site, imageSize: sizes, missing }));
  // The same item twice on a page (often a layout block plus a page block): Google may pick either.
  const seen = new Map<string, number>();
  for (const n of nodes) {
    if (!n.types.some((t) => ["Product", "BreadcrumbList", "WebSite", "Organization", "LocalBusiness"].includes(t))) continue;
    const key = `${n.types[0]}|${String(n.node["@id"] ?? n.node["name"] ?? "")}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const [key, count] of seen) {
    const [type, name] = key.split("|");
    if (count > 1 && (type !== "BreadcrumbList"))
      issues.push({ severity: "warning", type: type!, ...(name ? { name } : {}), message: `${type} appears ${count} times on this page; keep one (or link them with the same @id)`, doc: DOCS.policies });
  }
  return { page, blocks: blocks.length, types: [...new Set(nodes.flatMap((n) => n.types))], issues };
}

export function checkSite(dir: string, opts: CheckOptions = {}): PageResult[] {
  const results = walk(dir).map((f) => checkHtml(readFileSync(f, "utf8"), pagePath(relative(dir, f)), dir, opts));
  const home = results.find((r) => r.page === "/");
  if (home && !home.types.includes("WebSite") && !(opts.base && opts.base !== "/"))
    home.issues.push({ severity: "warning", type: "WebSite", message: "The home page has no WebSite item, so Google picks the site name on its own", doc: DOCS.siteNames });
  return results.sort((a, b) => a.page.localeCompare(b.page));
}
