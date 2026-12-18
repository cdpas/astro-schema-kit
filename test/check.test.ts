import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkHtml, checkSite, pagePath } from "../src/check.js";
import { extractBlocks, nodesOf } from "../src/extract.js";
import { imageSize } from "../src/images.js";
import { main } from "../src/cli.js";

const here = new URL(".", import.meta.url).pathname;
const google = join(here, "../../test/fixtures/google");
const page = (...items: unknown[]) =>
  `<html><head>${items.map((i) => `<script type="application/ld+json">${typeof i === "string" ? i : JSON.stringify(i)}</script>`).join("")}</head><body></body></html>`;
const ctx = "https://schema.org";
const errors = (html: string, path = "/p/") => checkHtml(html, path, here).issues.filter((i) => i.severity === "error");
const warnings = (html: string, path = "/p/") => checkHtml(html, path, here).issues.filter((i) => i.severity === "warning");
const product = (extra: Record<string, unknown> = {}, offer: Record<string, unknown> | null = {}) => ({
  "@context": ctx, "@type": "Product", name: "Field Watch", image: "https://example.com/w.jpg",
  ...(offer ? { offers: { "@type": "Offer", price: "390.00", priceCurrency: "EUR", availability: "https://schema.org/InStock", ...offer } } : {}),
  ...extra,
});

test("every example from Google's own docs passes with no errors", () => {
  const files = readdirSync(google).filter((f) => f.endsWith(".html"));
  assert.ok(files.length >= 20, `found ${files.length} examples`);
  for (const f of files) {
    const r = checkHtml(readFileSync(join(google, f), "utf8"), "/x/", google);
    assert.ok(r.blocks > 0 && r.types.length > 0, `${f}: read nothing`);
    const errs = r.issues.filter((i) => i.severity === "error");
    assert.deepEqual(errs, [], `${f}: ${errs.map((e) => e.message).join("; ")}`);
    // Only expected warning: Google's examples use priceValidUntil dates that are now in the past
    for (const w of r.issues.filter((i) => i.severity === "warning")) assert.match(w.message, /in the past/, `${f}: ${w.message}`);
  }
});

test("a correct product has no issues", () => {
  assert.deepEqual(checkHtml(page(product()), "/p/", here).issues, []);
});

test("product price and currency problems", () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ priceCurrency: undefined }, /no priceCurrency/],
    [{ priceCurrency: "€" }, /not a three-letter ISO 4217/],
    [{ priceCurrency: "eur" }, /not a three-letter ISO 4217/],
    [{ price: "390,00" }, /uses a comma.*"390.00"/],
    [{ price: "€390" }, /currency sign or text/],
    [{ price: 0 }, /greater than zero/],
    [{ price: undefined }, /no price/],
    [{ availability: "in stock" }, /not a schema.org value/],
    [{ priceValidUntil: "31/12/2027" }, /not an ISO 8601 date/],
  ];
  for (const [offer, re] of cases) {
    const o: Record<string, unknown> = { ...offer };
    for (const k of Object.keys(o)) if (o[k] === undefined) o[k] = undefined;
    const p = product({}, {}) as Record<string, any>;
    for (const [k, v] of Object.entries(o)) { if (v === undefined) delete p.offers[k]; else p.offers[k] = v; }
    const errs = errors(page(p));
    assert.ok(errs.some((e) => re.test(e.message)), `${JSON.stringify(offer)} -> ${errs.map((e) => e.message).join("; ") || "no error"}`);
  }
});

test("price in a priceSpecification counts", () => {
  const p = product({}, null) as Record<string, any>;
  p.offers = { "@type": "Offer", priceSpecification: { "@type": "UnitPriceSpecification", price: 12.5, priceCurrency: "EUR" } };
  assert.deepEqual(errors(page(p)), []);
});

test("product needs a name, and one of offers, review or aggregateRating; sold products need an image", () => {
  assert.ok(errors(page(product({ name: undefined }))).some((e) => /no name/.test(e.message)));
  assert.ok(errors(page(product({}, null))).some((e) => /at least one of offers, review or aggregateRating/.test(e.message)));
  const noImage = product() as Record<string, unknown>;
  delete noImage.image;
  assert.ok(errors(page(noImage)).some((e) => /no image/.test(e.message)));
  // a review page (no offer) does not need an image
  assert.deepEqual(errors(page(product({ image: undefined, aggregateRating: { "@type": "AggregateRating", ratingValue: 4.5, reviewCount: 12 } }, null))), []);
});

test("aggregate rating and AggregateOffer requirements", () => {
  assert.ok(errors(page(product({ aggregateRating: { "@type": "AggregateRating", ratingValue: 4.5 } }))).some((e) => /ratingCount or reviewCount/.test(e.message)));
  const p = product({}, null) as Record<string, unknown>;
  p.offers = { "@type": "AggregateOffer", highPrice: 20, priceCurrency: "EUR" };
  assert.ok(errors(page(p)).some((e) => /no lowPrice/.test(e.message)));
});

test("breadcrumbs", () => {
  const bc = (items: unknown[]) => ({ "@context": ctx, "@type": "BreadcrumbList", itemListElement: items });
  const li = (position: unknown, name?: string, item?: string) => ({ "@type": "ListItem", position, ...(name ? { name } : {}), ...(item ? { item } : {}) });
  assert.deepEqual(errors(page(bc([li(1, "Shop", "https://example.com/shop/"), li(2, "Field Watch")]))), []);
  assert.ok(errors(page(bc([li(1, "Shop", "https://example.com/shop/")]))).some((e) => /at least two/.test(e.message)));
  assert.ok(errors(page(bc([li(1, "Shop"), li(2, "Watch")]))).some((e) => /no item URL/.test(e.message)));
  assert.ok(errors(page(bc([li(1, "Shop", "https://example.com/shop/"), li(3, "Watch")]))).some((e) => /without gaps/.test(e.message)));
  assert.ok(errors(page(bc([li(1, undefined, "https://example.com/shop/"), li(2, "Watch")]))).some((e) => /no name/.test(e.message)));
});

test("site name (WebSite)", () => {
  const ws = (o: Record<string, unknown>) => page({ "@context": ctx, "@type": "WebSite", ...o });
  assert.deepEqual(errors(ws({ name: "Example", url: "https://example.com/" }), "/"), []);
  assert.ok(errors(ws({ url: "https://example.com/" }), "/").some((e) => /no name/.test(e.message)));
  assert.ok(errors(ws({ name: "Example", url: "https://example.com/de/" }), "/").some((e) => /not a home page/.test(e.message)));
  assert.ok(errors(ws({ name: "Example", url: "/" }), "/").some((e) => /full home page URL/.test(e.message)));
});

test("organization and local business", () => {
  assert.deepEqual(errors(page({ "@context": ctx, "@type": "Organization", name: "Example" })), []);
  assert.ok(errors(page({ "@context": ctx, "@type": "Restaurant", name: "Taverna" })).some((e) => /no address/.test(e.message)));
  assert.ok(errors(page({ "@context": ctx, "@type": "Organization", foundingDate: "May 2019" })).some((e) => /foundingDate/.test(e.message)));
  assert.ok(warnings(page({ "@context": ctx, "@type": "Organization", address: { "@type": "PostalAddress", addressCountry: "Greece" } })).some((e) => /two-letter/.test(e.message)));
});

test("logo smaller than 112x112 is an error when the file is in the build", () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  // 1x1 PNG
  writeFileSync(join(dir, "logo.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"));
  writeFileSync(join(dir, "index.html"), page({ "@context": ctx, "@type": "Organization", name: "Example", logo: "https://example.com/logo.png" }, { "@context": ctx, "@type": "WebSite", name: "Example", url: "https://example.com/" }));
  const [home] = checkSite(dir, { site: "https://example.com" });
  assert.ok(home!.issues.some((i) => i.severity === "error" && /1x1 px/.test(i.message)), JSON.stringify(home!.issues));
});

test("image sizes from file headers", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
  assert.deepEqual(imageSize(png), { width: 1, height: 1 });
  const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  assert.deepEqual(imageSize(gif), { width: 1, height: 1 });
  assert.equal(imageSize(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")), undefined);
});

test("broken JSON, missing @context, missing @type, retired types", () => {
  assert.ok(errors('<script type="application/ld+json">{"@type": "Product",}</script>').some((e) => /not valid JSON/.test(e.message)));
  assert.ok(errors(page({ "@type": "Organization", name: "X" })).some((e) => /@context/.test(e.message)));
  assert.ok(warnings(page({ "@context": ctx, name: "X" })).some((e) => /no @type/.test(e.message)));
  assert.ok(warnings(page({ "@context": ctx, "@type": "FAQPage", mainEntity: [] })).some((e) => /no longer shows FAQPage/.test(e.message)));
  assert.ok(warnings(page({ "@context": ctx, "@type": "HowTo", name: "x" })).some((e) => /no longer shows HowTo/.test(e.message)));
});

test("@graph and @id references are followed", () => {
  const html = page({
    "@context": ctx,
    "@graph": [
      { "@type": "Organization", "@id": "https://example.com/#org", name: "Example" },
      { "@type": "WebSite", "@id": "https://example.com/#site", name: "Example", url: "https://example.com/", publisher: { "@id": "https://example.com/#org" } },
      { ...product(), "@context": undefined, brand: { "@id": "https://example.com/#org" } },
    ],
  });
  const nodes = nodesOf(extractBlocks(html));
  assert.deepEqual(nodes.map((n) => n.types[0]), ["Organization", "WebSite", "Product"]);
  assert.equal((nodes[2]!.node.brand as Record<string, unknown>).name, "Example");
  assert.deepEqual(errors(html, "/"), []);
});

test("duplicates and home page without WebSite", () => {
  assert.ok(warnings(page(product(), product())).some((w) => /appears 2 times/.test(w.message)));
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  writeFileSync(join(dir, "index.html"), page({ "@context": ctx, "@type": "Organization", name: "Example" }));
  assert.ok(checkSite(dir)[0]!.issues.some((i) => /no WebSite item/.test(i.message)));
});

test("page paths", () => {
  assert.equal(pagePath("index.html"), "/");
  assert.equal(pagePath(join("shop", "a", "index.html")), "/shop/a/");
  assert.equal(pagePath("404.html"), "/404.html");
});

test("CLI: exit codes and summary", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  mkdirSync(join(dir, "dist", "shop"), { recursive: true });
  writeFileSync(join(dir, "dist", "index.html"), page({ "@context": ctx, "@type": "WebSite", name: "Example", url: "https://example.com/" }));
  writeFileSync(join(dir, "dist", "shop", "index.html"), page(product()));
  const logs: string[] = [];
  const out = { log: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
  assert.equal(await main(["check"], dir, out), 0);
  assert.match(logs.join("\n"), /ok, 0 warning\(s\)\. 2 page\(s\), 2 with structured data \(Product, WebSite\)/);
  writeFileSync(join(dir, "dist", "shop", "index.html"), page(product({}, { priceCurrency: "€" })));
  logs.length = 0;
  assert.equal(await main(["check"], dir, out), 1);
  assert.match(logs.join("\n"), /\/shop\/[\s\S]*Product "Field Watch" offers.priceCurrency: priceCurrency "€"[\s\S]*merchant-listing[\s\S]*1 error/);
  logs.length = 0;
  assert.equal(await main(["check", "--dir", "nope"], dir, out), 1);
  assert.match(logs.join("\n"), /no build folder/);
});

test("an image or logo on this site must be in the build output", () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  writeFileSync(join(dir, "logo.png"), "");
  const prod = { "@context": ctx, "@type": "Product", name: "Field Watch", image: ["https://example.com/missing.jpg", "/also-missing.webp", "https://cdn.example.net/elsewhere.jpg"],
    offers: { "@type": "Offer", price: "390.00", priceCurrency: "EUR" } };
  writeFileSync(join(dir, "index.html"), page({ "@context": ctx, "@type": "Organization", name: "Example", logo: "https://example.com/logo.png" }, { "@context": ctx, "@type": "WebSite", name: "Example", url: "https://example.com/" }, prod));
  const [home] = checkSite(dir, { site: "https://example.com" });
  const notThere = home!.issues.filter((i) => i.severity === "error" && /not in the build output/.test(i.message)).map((i) => i.message);
  assert.equal(notThere.length, 2, JSON.stringify(notThere));
  assert.ok(notThere.some((m) => m.includes("missing.jpg")) && notThere.some((m) => m.includes("also-missing.webp")));
  // another domain is not checked; the logo exists
  assert.ok(!notThere.some((m) => m.includes("elsewhere") || m.includes("logo")));
});

test("prices with thousands separators get a written fix", () => {
  const msg = (price: string) => errors(page(product({ offers: { "@type": "Offer", price, priceCurrency: "EUR" } }))).map((e) => e.message).join(" ");
  assert.match(msg("1.290,00"), /write it as "1290.00"/);
  assert.match(msg("1,290.00"), /write it as "1290.00"/);
});
