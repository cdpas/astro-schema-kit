import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { draft, normalisePrice } from "../src/init.js";
import { main } from "../src/cli.js";
import { generateSite } from "../src/graph.js";
import { checkSite } from "../src/check.js";

test("prices from page text", () => {
  assert.equal(normalisePrice("390"), "390");
  assert.equal(normalisePrice("1.234,50"), "1234.50");
  assert.equal(normalisePrice("1,234.50"), "1234.50");
  assert.equal(normalisePrice("1.234"), "1234");
  assert.equal(normalisePrice("12.5"), "12.5");
  assert.equal(normalisePrice("€ 12"), undefined);
});

function site() {
  const root = mkdtempSync(join(tmpdir(), "ask-"));
  const dist = join(root, "dist");
  mkdirSync(join(dist, "shop", "field-watch"), { recursive: true });
  mkdirSync(join(dist, "shop", "dive-watch"), { recursive: true });
  writeFileSync(join(dist, "index.html"), `<html><head><title>Example Watches | Home</title><meta property="og:site_name" content="Example Watches">
<link rel="icon" href="/favicon.ico"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"></head>
<body><a href="https://www.instagram.com/examplewatches">IG</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a><a href="https://x.com/examplewatch">X</a></body></html>`);
  writeFileSync(join(dist, "shop", "field-watch", "index.html"), `<html><head><title>Field Watch | Example Watches</title><meta property="og:type" content="product">
<meta property="og:image" content="/img/field.jpg"><meta property="product:price:amount" content="1.290,00"><meta property="product:price:currency" content="eur">
<meta name="description" content="A field watch."></head><body><h1>Field <em>Watch</em></h1></body></html>`);
  writeFileSync(join(dist, "shop", "dive-watch", "index.html"), `<html><head><title>Dive Watch</title><meta property="og:type" content="product"></head><body><h1>Dive Watch</h1></body></html>`);
  mkdirSync(join(dist, "img"), { recursive: true });
  for (const f of ["icon-192.png", "img/field.jpg"]) writeFileSync(join(dist, f), "");
  writeFileSync(join(root, "astro.config.mjs"), `export default { site: "https://example.com/" }`);
  return { root, dist };
}

test("draft from a site with no structured data", () => {
  const { dist } = site();
  const { config, notes } = draft(dist, "https://example.com");
  assert.deepEqual(config.organization, {
    "@type": "Organization", name: "Example Watches", logo: "https://example.com/icon-192.png",
    sameAs: ["https://www.instagram.com/examplewatches", "https://x.com/examplewatch"],
  });
  assert.deepEqual(config.website, { name: "Example Watches" });
  assert.deepEqual(config.pages, { "/shop/field-watch/": [{
    "@type": "Product", name: "Field Watch", image: "https://example.com/img/field.jpg", description: "A field watch.",
    offers: { "@type": "Offer", price: "1290.00", priceCurrency: "EUR", availability: "https://schema.org/InStock" },
  }] });
  assert.ok(notes.some((n) => /without a price tag.*\/shop\/dive-watch\//.test(n)));
  // the draft builds into data that passes the check
  generateSite(dist, config, "https://example.com");
  assert.deepEqual(checkSite(dist, { site: "https://example.com" }).flatMap((r) => r.issues.filter((i) => i.severity === "error")), []);
});

test("init command: site from astro.config, no overwrite without --force, clear errors", async () => {
  const { root } = site();
  const logs: string[] = [];
  const out = { log: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
  assert.equal(await main(["init"], root, out), 0);
  assert.ok(existsSync(join(root, "schema.config.json")));
  assert.equal(JSON.parse(readFileSync(join(root, "schema.config.json"), "utf8")).organization.name, "Example Watches");
  assert.equal(await main(["init"], root, out), 1);
  assert.match(logs.join("\n"), /already exists/);
  assert.equal(await main(["init", "--force"], root, out), 0);
  const empty = mkdtempSync(join(tmpdir(), "ask-"));
  logs.length = 0;
  assert.equal(await main(["init"], empty, out), 1);
  assert.match(logs.join("\n"), /npm run build/);
  mkdirSync(join(empty, "dist"));
  logs.length = 0;
  assert.equal(await main(["init"], empty, out), 1);
  assert.match(logs.join("\n"), /no site URL/);
});

test("init after a build ignores what astro-schema-kit added", () => {
  const { dist } = site();
  const first = draft(dist, "https://example.com");
  generateSite(dist, first.config, "https://example.com");
  const again = draft(dist, "https://example.com");
  assert.deepEqual(again.config, first.config);
  assert.ok(!again.notes.some((n) => /copied from/.test(n)), again.notes.join("\n"));
});
