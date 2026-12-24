import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { articleFacts, matches } from "../src/article.js";
import { checkHtml, checkSite } from "../src/check.js";
import { generateSite } from "../src/graph.js";
import { extractBlocks, nodesOf } from "../src/extract.js";
import { draft } from "../src/init.js";
import { isIsoDate, timeOf } from "../src/rules.js";

const ctx = "https://schema.org";
const here = mkdtempSync(join(tmpdir(), "ask-a-"));
const page = (...items: unknown[]) =>
  `<html><head>${items.map((i) => `<script type="application/ld+json">${JSON.stringify(i)}</script>`).join("")}</head><body></body></html>`;
const article = (extra: Record<string, unknown> = {}) => ({
  "@context": ctx, "@type": "BlogPosting", headline: "Hello", image: "https://example.com/a.jpg",
  datePublished: "2026-12-01T09:00:00+02:00", author: { "@type": "Person", name: "Jane Doe", url: "https://example.com/jane" }, ...extra,
});
const issues = (o: unknown) => checkHtml(page(o), "/blog/hello/", here).issues;
const msgs = (o: unknown, sev: "error" | "warning") => issues(o).filter((i) => i.severity === sev).map((i) => i.message).join(" | ");

test("a complete article has no issues", () => {
  assert.deepEqual(issues(article()), []);
  assert.deepEqual(issues(article({ "@type": "NewsArticle", datePublished: "2026-12-01" })), []);
});

test("dates: ISO 8601, a time zone when there is a time, modified not before published", () => {
  assert.match(msgs(article({ datePublished: "1 December 2026" }), "error"), /datePublished "1 December 2026" is not an ISO 8601 date/);
  assert.match(msgs(article({ datePublished: "2026-12-01T09:00:00" }), "warning"), /no time zone/);
  assert.equal(msgs(article({ datePublished: "2026-12-01T09:00:00.000Z" }), "warning"), "");
  assert.match(msgs(article({ dateModified: "2026-11-01" }), "warning"), /earlier than datePublished/);
  assert.match(msgs(article({ datePublished: "2099-01-01" }), "warning"), /in the future/);
  assert.match(msgs(article({ datePublished: undefined }), "warning"), /no datePublished/);
});

test("authors: one person per entry, only the name, with a type and full URLs", () => {
  assert.match(msgs(article({ author: { "@type": "Person", name: "Jane Doe, John Smith" } }), "warning"), /several people/);
  assert.match(msgs(article({ author: { "@type": "Person", name: "Jane Doe and John Smith" } }), "warning"), /several people/);
  assert.equal(msgs(article({ author: { "@type": "Person", name: "Doe, Jane" } }), "warning"), "");
  assert.equal(msgs(article({ author: { "@type": "Person", name: "Martin Luther King, Jr." } }), "warning"), "");
  assert.match(msgs(article({ author: { "@type": "Person", name: "by Jane Doe" } }), "warning"), /starts with "by"/);
  assert.match(msgs(article({ author: "Jane Doe" }), "warning"), /plain text/);
  assert.match(msgs(article({ author: { name: "Jane Doe" } }), "warning"), /no @type/);
  assert.match(msgs(article({ author: { "@type": "Person", name: "Jane Doe", url: "/jane" } }), "warning"), /full URL/);
  assert.equal(msgs(article({ author: [{ "@type": "Person", name: "Jane Doe" }, { "@type": "Organization", name: "Example News" }] }), "warning"), "");
  assert.equal(msgs(article({ author: { "@id": "https://example.com/#jane" } }), "warning"), "");
  assert.match(msgs(article({ author: undefined }), "warning"), /no author/);
});

test("images: present, in the build, at least 50,000 pixels", () => {
  assert.match(msgs(article({ image: undefined }), "warning"), /no image/);
  const dir = mkdtempSync(join(tmpdir(), "ask-a-"));
  // 1x1 PNG
  writeFileSync(join(dir, "small.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64"));
  writeFileSync(join(dir, "index.html"), page(article({ image: "https://example.com/small.png" }), article({ "@id": "x", image: "https://example.com/gone.jpg" })));
  const [r] = checkSite(dir, { site: "https://example.com" });
  const all = r!.issues.map((i) => `${i.severity}: ${i.message}`).join(" | ");
  assert.match(all, /warning: image is 1x1 px; Google recommends at least 50,000 pixels/);
  assert.match(all, /error: Image "https:\/\/example.com\/gone.jpg" is not in the build output/);
});

test("what a page says about itself: meta tags first, then <time datetime>", () => {
  const f = articleFacts(`<html><head><meta property="og:type" content="article"><meta property="og:title" content="Hello &amp; welcome">
    <meta property="og:image" content="/img/hello.jpg"><meta name="author" content="Jane Doe">
    <meta property="article:published_time" content="2026-12-01T09:00:00Z"></head><body><time datetime="2020-01-01">old</time></body></html>`);
  assert.deepEqual(f, { ogType: "article", title: "Hello & welcome", image: "/img/hello.jpg", author: "Jane Doe", published: "2026-12-01T09:00:00Z" });
  // Astro's blog starter: <time> for the date, a second one after "Last updated on"
  const s = articleFacts(`<html><body><article><h1>Post</h1><time datetime="2024-07-08T00:00:00.000Z">Jul 8, 2024</time>
    <div class="last-updated-on">Last updated on <time datetime="2024-07-10T00:00:00.000Z">Jul 10</time></div></article></body></html>`);
  assert.equal(s.published, "2024-07-08T00:00:00.000Z");
  assert.equal(s.modified, "2024-07-10T00:00:00.000Z");
  assert.deepEqual(articleFacts(`<html><body><time datetime="tomorrow">x</time></body></html>`), {});
  assert.deepEqual(articleFacts(`<html><head><meta name="author" content="https://example.com/jane"></head></html>`), {});
});

test("article rules: * is one segment, ** any; the folder page itself is not matched", () => {
  assert.ok(matches("/blog/*", "/blog/hello"));
  assert.ok(!matches("/blog/*", "/blog"));
  assert.ok(!matches("/blog/*", "/blog/2026/hello"));
  assert.ok(matches("/blog/**", "/blog/2026/hello"));
  assert.ok(matches("/blog/*/", "/blog/hello"));
  assert.ok(matches("blog/*", "/blog/hello"));
  assert.ok(matches("/about", "/about"));
  assert.ok(!matches("/blog/*", "/blogs/hello"));
});

function blog() {
  const dir = mkdtempSync(join(tmpdir(), "ask-a-"));
  const post = (title: string, head: string, body: string) =>
    `<html><head><title>${title} | Example Blog</title>${head}</head><body><article><h1>${title}</h1>${body}</article></body></html>`;
  const w = (p: string, html: string) => { mkdirSync(join(dir, p), { recursive: true }); writeFileSync(join(dir, p, "index.html"), html); };
  w("", post("Example Blog", `<meta property="og:site_name" content="Example Blog">`, ""));
  w("blog", post("Blog", "", `<time datetime="2026-12-02">Dec 2</time><time datetime="2026-12-01">Dec 1</time>`)); // the list page
  w("blog/first", post("First post", `<meta property="og:image" content="/img/first.jpg"><meta name="author" content="Jane Doe">`, `<time datetime="2026-12-01T09:00:00.000Z">Dec 1</time>`));
  w("blog/second", post("Second post", `<meta property="og:type" content="article"><meta name="author" content="Jane Doe"><meta property="article:published_time" content="2026-12-02T10:00:00+02:00">`, ""));
  w("blog/draft", post("No date yet", "", ""));
  w("blog/hand", post("Hand written", `<script type="application/ld+json">${JSON.stringify(article({ headline: "Hand written" }))}</script>`, `<time datetime="2026-11-01">x</time>`));
  mkdirSync(join(dir, "img"), { recursive: true });
  writeFileSync(join(dir, "img", "first.jpg"), "");
  writeFileSync(join(dir, "a.jpg"), "");
  return dir;
}
const graphOf = (dir: string, p: string) => nodesOf(extractBlocks(readFileSync(join(dir, p, "index.html"), "utf8")));

test("generate: posts under a rule become BlogPostings from what each page shows", () => {
  const dir = blog();
  const cfg = { organization: { "@type": "Organization", name: "Example Blog" }, articles: [{ match: "/blog/*", author: "Site Team", image: "https://example.com/img/first.jpg" }] };
  const res = generateSite(dir, cfg, "https://example.com");
  const first = graphOf(dir, "blog/first").find((n) => n.types.includes("BlogPosting"))!.node;
  assert.deepEqual(first, {
    "@type": "BlogPosting", "@id": "https://example.com/blog/first/#article", headline: "First post", image: "https://example.com/img/first.jpg",
    datePublished: "2026-12-01T09:00:00.000Z", author: { "@type": "Person", name: "Jane Doe" }, publisher: { "@id": "https://example.com/#organization" },
    mainEntityOfPage: "https://example.com/blog/first/",
  });
  const second = graphOf(dir, "blog/second").find((n) => n.types.includes("BlogPosting"))!.node;
  assert.equal(second["datePublished"], "2026-12-02T10:00:00+02:00");
  assert.equal(second["image"], "https://example.com/img/first.jpg"); // the rule's image when the page has none
  // the list page is not matched, the page with no date is reported, the hand-written article is kept alone
  assert.ok(!graphOf(dir, "blog").some((n) => n.types.includes("BlogPosting")));
  assert.deepEqual(res.noDate, ["/blog/draft/"]);
  assert.deepEqual(graphOf(dir, "blog/hand").filter((n) => n.types.includes("BlogPosting")).map((n) => n.node["headline"]), ["Hand written"]);
  assert.ok(res.find((r) => r.page === "/blog/hand/")!.skipped.includes("BlogPosting"));
  // the generated articles pass the check
  const errs = checkSite(dir, { site: "https://example.com" }).flatMap((r) => r.issues.filter((i) => i.severity === "error"));
  assert.deepEqual(errs, []);
  // a rebuild gives the same files
  const before = readFileSync(join(dir, "blog/first/index.html"), "utf8");
  generateSite(dir, cfg, "https://example.com");
  assert.equal(readFileSync(join(dir, "blog/first/index.html"), "utf8"), before);
});

test("an article in pages wins over the rule; the rule's author when the page names none", () => {
  const dir = blog();
  const cfg = { articles: [{ match: "/blog/*", type: "Article", author: { "@type": "Organization", name: "Example Blog" } }],
    pages: { "/blog/second": [{ "@type": "NewsArticle", headline: "By hand in the config" }] } };
  writeFileSync(join(dir, "blog/first/index.html"), readFileSync(join(dir, "blog/first/index.html"), "utf8").replace(/<meta name="author"[^>]*>/, ""));
  generateSite(dir, cfg, "https://example.com");
  assert.deepEqual(graphOf(dir, "blog/first").find((n) => n.types.includes("Article"))!.node["author"], { "@type": "Organization", name: "Example Blog" });
  const second = graphOf(dir, "blog/second").map((n) => n.types[0]);
  assert.ok(second.includes("NewsArticle") && !second.includes("Article"));
});

test("init drafts an article rule for a folder of dated posts", () => {
  const dir = blog();
  const { config, notes } = draft(dir, "https://example.com");
  assert.deepEqual(config.articles, [{ match: "/blog/*", type: "BlogPosting", author: "Jane Doe" }]);
  assert.ok(notes.some((n) => /2 pages under \/blog\/\* become a BlogPosting/.test(n)), notes.join("\n"));
  assert.ok(notes.some((n) => /articles already marked up.*\/blog\/hand\//.test(n)), notes.join("\n"));
});

test("dates: invalid <time> values are dropped before they reach the page; HTML's space form gets its T", () => {
  for (const bad of ["2026-01-01T1:2", "2026-12-01T9", "2026-12-01T::", "2026-12-01T99:99", "2026-13-45", "2026-02-30"])
    assert.equal(articleFacts(`<html><body><time datetime="${bad}">x</time></body></html>`).published, undefined, bad);
  assert.equal(articleFacts(`<html><head><meta property="article:published_time" content="2026-02-30"></head><body></body></html>`).published, undefined);
  assert.equal(articleFacts(`<html><body><time datetime="2026-12-01 09:00">x</time></body></html>`).published, "2026-12-01T09:00");
  assert.equal(articleFacts(`<html><body><time datetime="2024-02-29">x</time></body></html>`).published, "2024-02-29");
  // the check uses the same calendar test
  assert.match(msgs(article({ datePublished: "2026-02-30" }), "error"), /not an ISO 8601 date/);
  assert.match(msgs(article({ datePublished: "2026-12-01T25:00:00Z" }), "error"), /not an ISO 8601 date/);
});

test("init on sites with a language prefix or year folders: one rule per blog, nothing else under the language", () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-a-"));
  const w = (p: string, body: string) => { mkdirSync(join(dir, p), { recursive: true }); writeFileSync(join(dir, p, "index.html"), `<html><head><title>${p}</title></head><body>${body}</body></html>`); };
  w("", "home");
  for (const l of ["en", "it"]) {
    w(l, "home");
    w(`${l}/blog/a`, '<time datetime="2026-12-01">x</time>');
    w(`${l}/blog/b`, '<time datetime="2026-12-02">x</time>');
    w(`${l}/events/party`, '<time datetime="2026-12-30">event</time>'); // one dated page alone: not a blog
  }
  for (const y of ["2025", "2026"]) { w(`news/${y}/a`, `<time datetime="${y}-01-01">x</time>`); w(`news/${y}/b`, `<time datetime="${y}-02-01">x</time>`); }
  const { config } = draft(dir, "https://example.com");
  assert.deepEqual((config.articles ?? []).map((r) => r.match), ["/en/blog/*", "/it/blog/*", "/news/**"]);
  // generating with it touches only the blog posts
  generateSite(dir, config, "https://example.com");
  assert.ok(!graphOf(dir, "en/events/party").some((n) => n.types.includes("BlogPosting")));
  assert.ok(graphOf(dir, "it/blog/a").some((n) => n.types.includes("BlogPosting")));
  assert.ok(graphOf(dir, "news/2025/a").some((n) => n.types.includes("BlogPosting")));
});

test("init: date folders belong to the blog above them, so next year's posts match too", () => {
  const rulesFor = (paths: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), "ask-a-"));
    const w = (p: string, body: string) => { mkdirSync(join(dir, p), { recursive: true }); writeFileSync(join(dir, p, "index.html"), `<html><head><title>${p}</title></head><body>${body}</body></html>`); };
    w("", "home");
    for (const p of paths) w(p, '<time datetime="2026-01-05">x</time>');
    return (draft(dir, "https://example.com").config.articles ?? []).map((r) => r.match);
  };
  assert.deepEqual(rulesFor(["blog/2026/01/a", "blog/2026/02/b"]), ["/blog/**"]); // one post per month
  assert.deepEqual(rulesFor(["blog/2026/a", "blog/2026/b"]), ["/blog/**"]); // a single year so far
  assert.deepEqual(rulesFor(["blog/a", "blog/2026/b"]), ["/blog/**"]);
  assert.deepEqual(rulesFor(["blog/a", "blog/b"]), ["/blog/*"]);
  assert.deepEqual(rulesFor(["2026/a", "2026/b"]), ["/2026/*"]); // a year at the site root is not widened to the whole site
  // nor a year under a language folder: the event must not become a blog post
  assert.deepEqual(rulesFor(["en/2026/a", "en/2026/b", "en/events/fair"]), ["/en/2026/*"]);
  assert.deepEqual(rulesFor(["pt-br/2026/a", "pt-br/2026/b"]), ["/pt-br/2026/*"]);
  assert.deepEqual(rulesFor(["en/blog/2026/a", "en/blog/2027/b"]), ["/en/blog/**"]);
  assert.deepEqual(rulesFor(["blog/2026/12/24/a", "blog/2027/01/02/b"]), ["/blog/**"]); // year, month, day
  // numbers that aren't dates stay folders of their own
  assert.deepEqual(rulesFor(["projects/42/update-a", "projects/42/update-b", "stores/1001/news-a", "stores/1001/news-b"]), ["/projects/42/*", "/stores/1001/*"]);
  assert.deepEqual(rulesFor(["blog/2026/13/a", "blog/2026/13/b"]), ["/blog/2026/13/*"]); // no month 13
  // year folders at the top of the site: one rule per year, and init says to add the next one
  assert.deepEqual(rulesFor(["2026/01/a", "2026/02/b"]), ["/2026/**"]);
});

test("ISO dates: lowercase t and z, hour-only offsets; offsets past +14:00 are not dates", () => {
  for (const ok of ["2026-12-24t09:30:00z", "2026-12-24T09:30:00+02", "2026-12-24T09:30:00+0200", "2026-12-24T09:30:00-12:00", "2026-12-24T09:30:00+14:00"]) assert.ok(isIsoDate(ok), ok);
  for (const bad of ["2026-12-24T09:30:00+14:59", "2026-12-24T09:30:00+15", "2026-12-24T09:30:00+02:60", "2026-12-24T09:30:00-12:30", "2026-12-24T09:30:00-14:00"]) assert.ok(!isIsoDate(bad), bad);
  assert.ok(isIsoDate("2026-12-24T09:30:00-12:00"));
});

test("dates in every accepted form are compared: future and earlier-than warnings work for t, z and +02", () => {
  const t = Date.UTC(2026, 11, 24, 7, 30);
  for (const d of ["2026-12-24T09:30:00+02:00", "2026-12-24t09:30:00+02", "2026-12-24T09:30:00+0200", "2026-12-24t07:30:00z"]) assert.equal(timeOf(d), t, d);
  assert.equal(timeOf("2026-12-24"), Date.UTC(2026, 11, 24));
  assert.match(msgs(article({ datePublished: "2099-01-01t09:00:00+02" }), "warning"), /in the future/);
  assert.match(msgs(article({ datePublished: "2026-12-01t09:00:00z", dateModified: "2026-11-01T09:00:00+02" }), "warning"), /earlier than datePublished/);
});

test("init: posts in year folders at the top of the site get a note to add next year's rule", () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-a-"));
  for (const p of ["", "2026/01/a", "2026/02/b"]) { mkdirSync(join(dir, p), { recursive: true }); writeFileSync(join(dir, p, "index.html"), `<html><head><title>x</title></head><body>${p ? '<time datetime="2026-01-05">x</time>' : ""}</body></html>`); }
  const { notes } = draft(dir, "https://example.com");
  assert.ok(notes.some((n) => /year folders at the top of the site \(\/2026\)/.test(n) && /Add a rule for each new year/.test(n)), notes.join("\n"));
});
