// schema.config.json: the site's identity, written once, and the items of single pages.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const CONFIG_FILE = "schema.config.json";

export type Item = Record<string, unknown>;

export interface SchemaConfig {
  /** The site's origin, e.g. "https://example.com". Astro's `site` is used when this is empty. */
  site?: string;
  /** Your organization or business: an Organization, OnlineStore, LocalBusiness or Restaurant... item without @context. */
  organization?: Item;
  /** The site name Google shows: { "name": "...", "alternateName": "..." }. */
  website?: Item;
  /**
   * Breadcrumbs from the URL path on every page but the home page (default true).
   * home: the first crumb's name ("Home"), or one per breadcrumb root: { "/": "Home", "/it/": "Home page" }.
   */
  breadcrumbs?: boolean | { home?: string | Record<string, string> };
  /** Items for single pages, by path: { "/shop/field-watch/": [{ "@type": "Product", ... }] }. */
  pages?: Record<string, Item[]>;
}

export function loadConfig(root: string): SchemaConfig | undefined {
  const f = join(root, CONFIG_FILE);
  if (!existsSync(f)) return undefined;
  try {
    return JSON.parse(readFileSync(f, "utf8")) as SchemaConfig;
  } catch (e) {
    throw new Error(`${CONFIG_FILE} is not valid JSON: ${(e as Error).message}`);
  }
}
