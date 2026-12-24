import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { generateSite, inject, itemsFor, routeOf, shortTitle, titleOf, urlFor, type PageInfo } from "../src/graph.js";
import { checkSite } from "../src/check.js";
import { extractBlocks, nodesOf } from "../src/extract.js";
import schemaKit from "../src/astro.js";

const site = "https://example.com";
const cfg = {
  organization: { "@type": "OnlineStore", name: "Example Watches", logo: "https://example.com/logo.png", sameAs: ["https://www.instagram.com/example"] },
  website: { name: "Example Watches", alternateName: "EW" },
  pages: { "/shop/field-watch/": [{ "@type": "Product", name: "Field Watch", image: "https://example.com/w.jpg", offers: { "@type": "Offer", price: 390, priceCurrency: "EUR" } }] },
};
const html = (title: string, extra = "") => `<html><head><title>${title}</title>${extra}</head><body><h1>${title}</h1></body></html>`;
const types = (h: string) => nodesOf(extractBlocks(h)).flatMap((n) => n.types);

test("titles: <title> with the site name taken off", () => {
  assert.equal(titleOf(html("Example Watches - Field Watch")), "Example Watches - Field Watch");
  assert.equal(shortTitle("Example Watches - Field Watch", "Example Watches"), "Field Watch");
  assert.equal(shortTitle("Field Watch | Example Watches", "Example Watches"), "Field Watch");
  assert.equal(shortTitle("Example Watches", "Example Watches"), "Example Watches");
  assert.equal(titleOf("<title>Tom &amp; Co</title>"), "Tom & Co");
});

test("home page: organization and website, linked by @id", () => {
  const items = itemsFor("/", cfg, site, new Map());
  assert.deepEqual(items.map((i) => i["@type"]), ["OnlineStore", "WebSite"]);
  assert.equal(items[0]!["@id"], "https://example.com/#organization");
  assert.deepEqual(items[1]!["publisher"], { "@id": "https://example.com/#organization" });
  assert.equal(items[1]!["url"], "https://example.com/");
  assert.equal(items[1]!["alternateName"], "EW");
});

test("breadcrumbs follow the URL path and skip folders without a page", () => {
  const pages = new Map<string, PageInfo>([
    ["/", { route: "/", title: "Example Watches" }],
    ["/shop", { route: "/shop", title: "Shop | Example Watches" }],
    ["/shop/field-watch", { route: "/shop/field-watch", title: "Field Watch | Example Watches" }],
    ["/blog/2026/post", { route: "/blog/2026/post", title: "A post" }],
  ]);
  const bc = itemsFor("/shop/field-watch", cfg, site, pages).find((i) => i["@type"] === "BreadcrumbList")!;
  assert.deepEqual(bc["itemListElement"], [
    { "@type": "ListItem", position: 1, name: "Home", item: "https://example.com/" },
    { "@type": "ListItem", position: 2, name: "Shop", item: "https://example.com/shop/" },
    { "@type": "ListItem", position: 3, name: "Field Watch" },
  ]);
  const post = itemsFor("/blog/2026/post", cfg, site, pages).find((i) => i["@type"] === "BreadcrumbList")!;
  assert.equal((post["itemListElement"] as unknown[]).length, 2); // /blog/ and /blog/2026/ have no page
  assert.equal(itemsFor("/shop", { ...cfg, breadcrumbs: false }, site, pages).length, 0);
  const named = itemsFor("/shop", { ...cfg, breadcrumbs: { home: "Αρχική" } }, site, pages)[0]!;
  assert.equal((named["itemListElement"] as Record<string, unknown>[])[0]!["name"], "Αρχική");
});

test("page items: products get brand and url", () => {
  const p = itemsFor("/shop/field-watch", cfg, site, new Map()).find((i) => i["@type"] === "Product")!;
  assert.deepEqual(p["brand"], { "@type": "Brand", name: "Example Watches" });
  assert.equal(p["url"], "https://example.com/shop/field-watch/");
});

test("inject: one block in the head, hand-written types are kept, rebuilds replace our block", () => {
  const own = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Hand"}</script>`;
  const r = inject(html("x", own), itemsFor("/", cfg, site, new Map()));
  assert.deepEqual(r.added, ["WebSite"]);
  assert.deepEqual(r.skipped, ["OnlineStore"]);
  assert.equal((r.html.match(/data-astro-schema-kit/g) ?? []).length, 1);
  const again = inject(r.html, itemsFor("/", cfg, site, new Map()));
  assert.equal((again.html.match(/data-astro-schema-kit/g) ?? []).length, 1);
  assert.ok(again.html.indexOf("data-astro-schema-kit") < again.html.indexOf("</head>"));
  // "</script>" inside a value cannot break out of the tag
  const tricky = inject(html("x"), [{ "@type": "Thing", name: "</script><b>" }]);
  assert.equal(JSON.parse(extractBlocks(tricky.html)[0]!.raw)["@graph"][0].name, "</script><b>");
});

test("whole site: generate, then the check passes", () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  for (const [p, t] of [["", "Example Watches"], ["shop", "Shop | Example Watches"], ["shop/field-watch", "Field Watch | Example Watches"]] as const) {
    mkdirSync(join(dir, p), { recursive: true });
    writeFileSync(join(dir, p, "index.html"), html(t));
  }
  writeFileSync(join(dir, "404.html"), html("Not found"));
  for (const f of ["logo.png", "w.jpg"]) writeFileSync(join(dir, f), "");
  const res = generateSite(dir, cfg, site);
  assert.deepEqual(res.find((r) => r.page === "/")!.added, ["OnlineStore", "WebSite"]);
  assert.deepEqual(res.find((r) => r.page === "/shop/field-watch/")!.added, ["BreadcrumbList", "Product"]);
  assert.equal(res.find((r) => r.page === "/404.html"), undefined);
  assert.deepEqual(types(readFileSync(join(dir, "404.html"), "utf8")), []);
  const issues = checkSite(dir, { site }).flatMap((r) => r.issues);
  assert.deepEqual(issues, []);
});

test("Astro integration: adds the graph, then checks; stops the build on errors unless check is warn", async () => {
  const root = mkdtempSync(join(tmpdir(), "ask-"));
  const dist = join(root, "dist");
  mkdirSync(join(dist, "shop", "field-watch"), { recursive: true });
  writeFileSync(join(dist, "index.html"), html("Example Watches"));
  writeFileSync(join(dist, "shop", "field-watch", "index.html"), html("Field Watch"));
  for (const f of ["logo.png", "w.jpg"]) writeFileSync(join(dist, f), "");
  const bad = { ...cfg, pages: { "/shop/field-watch/": [{ "@type": "Product", name: "Field Watch", image: "https://example.com/w.jpg", offers: { "@type": "Offer", price: "390,00", priceCurrency: "EUR" } }] } };
  writeFileSync(join(root, "schema.config.json"), JSON.stringify(bad));
  const logs: string[] = [];
  const logger = { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
  const run = async (opts?: Parameters<typeof schemaKit>[0]) => {
    const k = schemaKit(opts);
    k.hooks["astro:config:setup"]({ config: { root: pathToFileURL(root + "/"), site }, logger });
    return k.hooks["astro:build:done"]({ dir: pathToFileURL(dist + "/"), logger });
  };
  await assert.rejects(run(), /1 error\(s\)/);
  assert.match(logs.join("\n"), /uses a comma/);
  await run({ check: "warn" });
  writeFileSync(join(root, "schema.config.json"), JSON.stringify(cfg));
  logs.length = 0;
  await run();
  assert.match(logs.join("\n"), /added to 2 page\(s\)[\s\S]*check ok/);
  // no site anywhere: a clear error
  const k = schemaKit();
  k.hooks["astro:config:setup"]({ config: { root: pathToFileURL(root + "/") }, logger });
  await assert.rejects(k.hooks["astro:build:done"]({ dir: pathToFileURL(dist + "/"), logger }), /set "site"/);
});

test("routes and URLs: trailing slashes, .html files, base path", () => {
  for (const p of ["/shop/a/", "/shop/a", "/shop/a.html", "/shop/a/index.html", "shop/a", "/shop/a/?x=1"]) assert.equal(routeOf(p), "/shop/a", p);
  assert.equal(routeOf("/index.html"), "/");
  assert.equal(routeOf("/"), "/");
  assert.equal(urlFor(site, "/shop/a"), "https://example.com/shop/a/");
  assert.equal(urlFor(site, "/shop/a", { slash: false }), "https://example.com/shop/a");
  assert.equal(urlFor(site, "/", { slash: false }), "https://example.com/");
  assert.equal(urlFor(site + "/", "/shop/a", { base: "/docs/" }), "https://example.com/docs/shop/a/");
  assert.equal(urlFor(site, "/", { base: "/docs" }), "https://example.com/docs/");
  // with a base, the home page, organization and products all live under it
  const items = itemsFor("/", cfg, site, new Map(), { base: "/docs" });
  assert.equal(items[0]!["@id"], "https://example.com/docs/#organization");
  assert.equal(items[0]!["url"], "https://example.com/docs/");
  // no WebSite: Google reads site names only from the domain's home page
  assert.deepEqual(items.map((i) => i["@type"]), ["OnlineStore"]);
});

test("config page paths match with or without a trailing slash", () => {
  const c = { ...cfg, pages: { "/shop/field-watch": cfg.pages["/shop/field-watch/"] } };
  assert.ok(itemsFor("/shop/field-watch", c, site, new Map()).some((i) => i["@type"] === "Product"));
  const h = { ...cfg, pages: { "/shop/field-watch.html": cfg.pages["/shop/field-watch/"] } };
  assert.ok(itemsFor("/shop/field-watch", h, site, new Map(), { slash: false }).some((i) => i["@url"] === undefined && i["url"] === "https://example.com/shop/field-watch"));
});

test("language folders start their own breadcrumbs", () => {
  const pages = new Map<string, PageInfo>([
    ["/", { route: "/", title: "Example Watches" }],
    ["/it", { route: "/it", title: "Orologi | Example Watches" }],
    ["/it/negozio", { route: "/it/negozio", title: "Negozio | Example Watches" }],
  ]);
  const list = (r: string, c = cfg, st = { locales: ["it"] }) => (itemsFor(r, c, site, pages, st).find((i) => i["@type"] === "BreadcrumbList")!["itemListElement"] as Record<string, unknown>[]);
  assert.deepEqual(list("/it/negozio").map((i) => [i["name"], i["item"]]), [["Orologi", "https://example.com/it/"], ["Negozio", undefined]]);
  assert.deepEqual(list("/it/negozio", { ...cfg, breadcrumbs: { home: { "/": "Home", "/it/": "Home page" } } } as never, { locales: [] }).map((i) => i["name"]), ["Home page", "Negozio"]);
  // the language home itself has no breadcrumbs
  assert.equal(itemsFor("/it", cfg, site, pages, { locales: ["it"] }).length, 0);
  // without locales, /it is an ordinary folder under Home
  assert.deepEqual(list("/it/negozio", cfg, { locales: [] }).map((i) => i["name"]), ["Home", "Orologi", "Negozio"]);
});

test("whole site: redirect pages are skipped, canonical URLs are used, unknown config pages are reported", () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-"));
  mkdirSync(join(dir, "old-shop"), { recursive: true });
  mkdirSync(join(dir, "shop"), { recursive: true });
  writeFileSync(join(dir, "index.html"), html("Example Watches"));
  writeFileSync(join(dir, "old-shop", "index.html"), `<!doctype html><title>Redirecting to: /shop/</title><meta http-equiv="refresh" content="0;url=/shop/"><link rel="canonical" href="/shop/">`);
  writeFileSync(join(dir, "shop.html"), html("Shop", `<link rel="canonical" href="https://example.com/shop">`));
  writeFileSync(join(dir, "shop", "field-watch.html"), html("Field Watch"));
  for (const f of ["logo.png", "w.jpg"]) writeFileSync(join(dir, f), "");
  const c = { ...cfg, pages: { ...cfg.pages, "/shop/typo/": cfg.pages["/shop/field-watch/"] } };
  const res = generateSite(dir, c, site);
  assert.deepEqual(res.unknown, ["/shop/typo"]);
  assert.ok(!res.some((r) => r.page === "/old-shop/"));
  assert.ok(!readFileSync(join(dir, "old-shop", "index.html"), "utf8").includes("data-astro-schema-kit"));
  const fw = readFileSync(join(dir, "shop", "field-watch.html"), "utf8");
  const bc = nodesOf(extractBlocks(fw)).find((n) => n.types.includes("BreadcrumbList"))!.node["itemListElement"] as Record<string, unknown>[];
  assert.equal(bc[1]!["item"], "https://example.com/shop"); // from the canonical link
});

test("image and logo paths from the config become full URLs", () => {
  const c = { organization: { name: "X", logo: "/logo.png" }, pages: { "/p": [{ "@type": "Product", name: "P", image: ["/a.jpg", "https://cdn.example.net/b.jpg"] }] } };
  assert.equal(itemsFor("/", c, site, new Map())[0]!["logo"], "https://example.com/logo.png");
  assert.deepEqual(itemsFor("/p", c, site, new Map()).find((i) => i["@type"] === "Product")!["image"], ["https://example.com/a.jpg", "https://cdn.example.net/b.jpg"]);
});

test("HTML fragments without a head are left alone; </HEAD> in capitals works", () => {
  const frag = `<div class="card">Field Watch</div>`;
  assert.equal(inject(frag, [{ "@type": "Thing", name: "x" }]).html, frag);
  assert.ok(/data-astro-schema-kit[^]*<\/HEAD>/.test(inject("<HTML><HEAD><TITLE>x</TITLE></HEAD><BODY></BODY></HTML>", [{ "@type": "Thing", name: "x" }]).html));
});

test("npx astro add: the package root is the Astro integration", async () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.deepEqual(pkg.exports["."], pkg.exports["./astro"]);
  const root = await import(new URL("../../" + pkg.exports["."].default, import.meta.url).href);
  assert.equal(root.default, schemaKit);
  assert.equal(root.default().name, "astro-schema-kit");
});
