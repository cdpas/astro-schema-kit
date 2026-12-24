<p align="center">
  <img src="https://raw.githubusercontent.com/cdpas/astro-schema-kit/main/docs/logo.svg" width="112" height="112" alt="astro-schema-kit logo">
</p>

<h1 align="center">astro-schema-kit</h1>

<p align="center">
  <strong>Structured data for Astro, written once and checked on every build.</strong><br>
  Rich results that don't break silently.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/astro-schema-kit"><img src="https://img.shields.io/npm/v/astro-schema-kit" alt="npm version"></a>
  <a href="https://github.com/cdpas/astro-schema-kit/actions/workflows/ci.yml"><img src="https://github.com/cdpas/astro-schema-kit/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="zero dependencies">
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/astro-schema-kit" alt="MIT license"></a>
</p>

Write your organization and products once in one file. astro-schema-kit drafts that file from the pages you already have, puts the JSON-LD in every page at build time, and stops the build before Google would reject it.

It's free and open source, and it runs on your machine. There's no account, no cloud and no script in the browser: you get plain JSON-LD in your HTML.

<p align="center">
  <img src="https://raw.githubusercontent.com/cdpas/astro-schema-kit/main/docs/build.png" width="820" alt="npm run build stops on a product price written as 1.290,00 and says to write it as 1290.00; after the fix the check passes">
</p>

---

## The problem

Rich results are the prices, ratings, breadcrumbs and site names people see in Google. They come from JSON-LD, and almost nobody checks that JSON-LD once it ships.

This is what a typical site does today:

- **It's written by hand.** The same Organization block (name, logo, social profiles) gets pasted into a layout. Product data is typed into each product page, and one comma in a price is enough to lose the rich result.
- **It takes 3 or 4 tools.** You need a library to write the JSON-LD, Google's Rich Results Test to check it one URL at a time in a browser, and Search Console to find out what broke.
- **You find out late.** A price format changes, an image gets moved or a type is retired (FAQ rich results stopped on 7 May 2026). Search Console tells you days or weeks later, after the rich result is gone.

Google retired its Structured Data Testing Tool years ago. The most used npm replacement still gets about 58,000 downloads a month, and its last release was in March 2020.

## What astro-schema-kit does

One tool covers the whole loop, at build time:

| Step | What happens |
| --- | --- |
| **Draft** | `npx astro-schema-kit init` reads your built site and writes `schema.config.json`. It takes your name, logo and social profiles from the home page, products with their prices from product pages, and a rule for each folder of dated blog posts (`/blog/*`, or `/en/blog/*` and `/it/blog/*` on a site with languages). If your pages already have an Organization, it's copied. Nothing is invented: what it can't find is listed for you to fill in. |
| **Define once** | Your organization and site name live in that one file. Product pages link to the organization as their brand instead of repeating it. |
| **Generate** | Breadcrumbs are built for every page from its URL and page titles, in any language. Blog posts become a `BlogPosting` from what each page already shows: title, dates, image and author. |
| **Inject** | At the end of `astro build`, every page gets one JSON-LD block in its `<head>`. It's one line in `astro.config.mjs`. |
| **Check** | Every page is checked against Google's rich-result rules, including the JSON-LD you wrote by hand. Errors stop the build, and every message links to the Google doc it comes from. |

## Quick start

```bash
npx astro add astro-schema-kit   # installs it and adds it to astro.config.mjs
npm run build                    # the first build only reminds you there's no schema.config.json yet
npx astro-schema-kit init        # drafts schema.config.json from your built pages: read it through
npm run build                    # adds the structured data, then checks it
```

Your `astro.config.mjs` needs `site`, because structured data uses full URLs. If you'd rather edit the config by hand:

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import schemaKit from "astro-schema-kit";

export default defineConfig({
  site: "https://example.com",
  integrations: [schemaKit()],
});
```

That's it. From now on every build adds the data and checks it.

<p align="center">
  <img src="https://raw.githubusercontent.com/cdpas/astro-schema-kit/main/docs/init.png" width="720" alt="npx astro-schema-kit init drafts the organization, website, breadcrumbs and a product with its price from the built pages">
</p>

## What gets added

On a product page, `/shop/field-watch/`:

```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      "@id": "https://example.com/shop/field-watch/#breadcrumb",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://example.com/" },
        { "@type": "ListItem", "position": 2, "name": "Shop", "item": "https://example.com/shop/" },
        { "@type": "ListItem", "position": 3, "name": "Field Watch" }
      ]
    },
    {
      "@type": "Product",
      "name": "Field Watch",
      "image": "https://example.com/img/field-watch.jpg",
      "offers": { "@type": "Offer", "price": "1290.00", "priceCurrency": "EUR", "availability": "https://schema.org/InStock" },
      "brand": { "@type": "Brand", "name": "Example Watches" },
      "url": "https://example.com/shop/field-watch/"
    }
  ]
}
```

The home page gets your Organization and a WebSite item (the site name Google shows), linked to each other by `@id`.

## schema.config.json

```json
{
  "organization": {
    "@type": "OnlineStore",
    "name": "Example Watches",
    "logo": "/logo.png",
    "sameAs": ["https://www.instagram.com/examplewatches"]
  },
  "website": { "name": "Example Watches", "alternateName": "EW" },
  "breadcrumbs": true,
  "articles": [
    { "match": "/blog/*", "type": "BlogPosting", "author": "Jane Doe" }
  ],
  "pages": {
    "/shop/field-watch/": [
      {
        "@type": "Product",
        "name": "Field Watch",
        "image": "/img/field-watch.jpg",
        "offers": { "@type": "Offer", "price": "1290.00", "priceCurrency": "EUR", "availability": "https://schema.org/InStock" }
      }
    ]
  }
}
```

| Key | What it does |
| --- | --- |
| `organization` | Your business: `Organization`, `OnlineStore`, `LocalBusiness`, `Restaurant` and so on. It goes on the home page. |
| `website` | The site name Google shows, with an optional `alternateName`. It goes on the home page. |
| `breadcrumbs` | `true` (the default), `false`, or `{ "home": "Αρχική" }` to rename the first crumb. With languages: `{ "home": { "/": "Home", "/it/": "Home page" } }`. |
| `articles` | Rules for blog posts and articles. `match` is a path pattern: `*` is one folder level, `**` any number, and `/blog/*` doesn't match the `/blog/` list page itself. `type` defaults to `BlogPosting`. `author` (a name, a Person or Organization, or a list) and `image` are used when the page doesn't name its own. |
| `pages` | Items for single pages, by path. `/shop/a`, `/shop/a/` and `/shop/a.html` all match. If a path matches no built page, you get a warning, so a typo can't pass silently. |
| `site` | Only if it differs from `site` in `astro.config.mjs`. |

**Articles come from the page itself.** The headline is the `og:title`, else the page `<title>`, else the `<h1>`, without your site name. The publishing date is `article:published_time`, or else the first `<time datetime>` on the page, which is what Astro's blog starter prints. A `<time>` after "Last updated" becomes `dateModified`. The image is the `og:image`, and the author is `<meta name="author">`. A page with no date and no `og:type` "article" is skipped and listed in the build log, so list pages and drafts don't become articles by accident.

Paths like `/logo.png` become full URLs. Products get your organization as their `brand`, and the page URL as their `url`, unless you set them.

**Your own JSON-LD stays.** If a page already has an Organization, a Product or an article written by hand, astro-schema-kit doesn't add a second one, and the build log says so. Your hand-written data is still checked.

## What it checks

Every rule comes from Google's Search Central docs, and every message links to its page.

- **Product** (snippets and merchant listings): a name, plus offers, a review or a rating. A product for sale needs an image. Prices must be plain numbers above zero: `"1.290,00"` and `"12,50"` get the exact fix, and `"€12"` is told to move the currency to `priceCurrency`. Currencies must be ISO 4217 codes, availability must be a schema.org value, and dates must be ISO 8601 (a `priceValidUntil` in the past gets a warning). Reviews need an author, ratings need a count, and an AggregateOffer needs `lowPrice`.
- **Images and logos:** they must be full URLs, not `data:` URLs. If an image or logo on your own site is missing from the build, the build stops, because Google would get a 404. Logos must be at least 112×112 px, measured from the file.
- **Article, BlogPosting, NewsArticle:** Google requires no field here, so most of these are warnings. Dates must be ISO 8601, which is an error, and a time needs a time zone. `dateModified` can't be earlier than `datePublished`. Each author needs their own entry: `"Jane Doe, John Smith"` in one name is flagged, while `"Doe, Jane"` isn't. Author names can't start with "by", authors need a `@type`, and author links must be full URLs. Images must exist in the build and have at least 50,000 pixels.
- **BreadcrumbList:** at least two items, positions 1 to n in order, and a URL on every item but the last.
- **WebSite:** a name and the home page URL. The home page gets a warning if it has no WebSite.
- **Organization and LocalBusiness:** a local business needs an address, country codes must have two letters, `geo` needs enough decimals, and `sameAs` links must be full URLs.
- **Structure:** valid JSON, a schema.org `@context`, and no item repeated on the same page.
- **Retired types:** FAQPage, HowTo, ClaimReview, SpecialAnnouncement, practice problems and others no longer show in Google. You get a warning, so you don't keep maintaining dead markup.

The rules are tested against the official examples copied from Google's docs.

## Works with your Astro setup

- `base`: URLs include it. The WebSite item is left out, because Google reads site names only from the domain's home page.
- `trailingSlash: "never"` and `build.format: "file"`: URLs follow your setting, and a `<link rel="canonical">` on the page wins.
- `i18n`: each language folder (`/it/`, `/el/`) starts its own breadcrumbs, and titles in any script are kept as they are.
- `output: "server"`: pages built ahead of time (`export const prerender = true`) get structured data. Pages rendered on request don't, and the log says which config paths were not built.
- Redirect pages, 404 and 500 pages, and HTML fragments without a `<head>` are left alone.
- Rebuilds give identical files, and it works after an HTML minifier such as @playform/compress.
- It's fast: about 1 second for 5,000 pages.

## Options

```js
schemaKit({ check: "error" })   // default: errors stop the build
schemaKit({ check: "warn" })    // report errors, keep building
schemaKit({ check: false })     // add the data, skip the check
```

## Command line

```bash
npx astro-schema-kit check [--dir dist] [--site https://example.com] [--json]
npx astro-schema-kit init  [--dir dist] [--site https://example.com] [--force]
```

`check` also works on any static site, Astro or not. It exits with 1 when there are errors. `--json` prints the results for other tools.

## CI

You don't need a separate action. The check runs inside your normal build:

```yaml
- run: npm run build   # fails the job when a page would lose its rich result
```

## Why not just...

| You use | It's good at | What's missing |
| --- | --- | --- |
| An Astro JSON-LD component | Writing one block | Doesn't check it against Google. Your identity is repeated by hand |
| Google's Rich Results Test | The final word on one URL | One page at a time, in a browser, not in CI |
| Search Console | Real data from Google | Tells you after the rich result is gone |
| A validator library | Checking JSON you already have | You still write, place and wire everything yourself |

astro-schema-kit does all four jobs in one Astro integration, before you deploy. On Nuxt? [nuxt-schema-org](https://nuxtseo.com/schema-org) covers the writing side there.

## What's next

It covers Organization, LocalBusiness, WebSite, Product, BreadcrumbList and articles (Article, BlogPosting, NewsArticle and their subtypes). Event and VideoObject come next. Ideas and bug reports are welcome in [issues](https://github.com/cdpas/astro-schema-kit/issues).

## From the maker of consent-scan

Same idea, different problem: [consent-scan](https://github.com/cdpas/consent-scan) reads your built site and writes your cookie banner, Consent Mode and cookie policy. astro-schema-kit reads your built site and writes your structured data. Both run locally, and both fail the build when something drifts.

## License

MIT
