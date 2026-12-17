# astro-schema-kit

**Structured data for Astro, done once and checked on every build.**

**Rich results that don't break silently.** Write your site's structured data once, let astro-schema-kit draft the rest from your pages, and fail the build before Google rejects it.

Free, local, open source. No account, no cloud, no runtime script: plain JSON-LD in your HTML.

---

## The problem

Rich results are the prices, stars, breadcrumbs and event dates people see in Google. They depend on JSON-LD, and nobody checks that JSON-LD after it ships.

Here is what a typical site does today:

- **Writes it by hand.** The same Organization block (name, logo, social profiles) is pasted into a layout and repeated on every page. Product data is typed into each product page.
- **Uses 3 or 4 tools.** One library to write JSON-LD, another for types, Google's Rich Results Test to check it one URL at a time in a browser, and Search Console to find out what broke.
- **Finds out late.** A price changes, a field goes missing, a type gets retired (FAQ rich results stopped appearing on 7 May 2026). Search Console reports it days or weeks later, after the rich result is already gone.

Google retired its Structured Data Testing Tool years ago. The most-used npm replacement still gets about 58,000 downloads a month, and its last release was in 2020.

## What astro-schema-kit does

One tool for the whole loop, at build time:

| Step | What happens |
| --- | --- |
| **Define once** | Your organization, website, logo and social profiles live in one file, `schema.config.json`. Every page links to them instead of repeating them. |
| **Draft from your site** | `npx astro-schema-kit init` reads your built pages and drafts what's missing: product name, price and images from product pages, headline and dates from articles, breadcrumbs from your URLs. You review the draft. Nothing is invented. |
| **Add per page** | Pages add their own data in frontmatter or content collections, or with a small typed helper in a component. astro-schema-kit merges everything into one clean graph per page. |
| **Inject** | The JSON-LD goes into every page's head. One line in `astro.config.mjs`. |
| **Check** | Every page is checked against Google's rich-result rules. Errors stop the build, warnings are listed. The same check runs in CI as part of your normal build. |

## Before and after

**Before:** a product page with a hand-written block that's missing its currency. Nobody notices until Search Console says "Invalid item" three weeks later.

**After:**

```
$ npm run build
astro-schema-kit: 1 error
  /shop/field-watch/   Product "Field Watch": offers.priceCurrency is missing (Google requires an ISO 4217 code, e.g. "EUR")
                       https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
astro-schema-kit check failed. Fix the page or set check: "warn" to report without stopping the build.
```

## Quick start

```bash
npm install astro-schema-kit
npx astro-schema-kit init      # writes schema.config.json and a draft for your pages
```

```js
// astro.config.mjs
import schemaKit from "astro-schema-kit/astro";

export default defineConfig({
  site: "https://example.com",
  integrations: [schemaKit()],
});
```

That's it. Every build now puts the graph in each page and checks it.

## What it checks

- **Required fields** for each rich result type, straight from Google's docs. Every rule links to its source page.
- **Formats:** prices are numbers above zero, currencies are ISO 4217, dates are ISO 8601, images are absolute and crawlable, logos are at least 112x112 px.
- **Structure:** valid JSON, `@context` present, breadcrumbs with at least two items in order, no duplicate items across blocks.
- **Retired types:** FAQPage, practice problems, course info and special announcements no longer show in Google. astro-schema-kit tells you instead of letting you maintain dead markup.

Types in the first version: Organization, LocalBusiness, WebSite, Product (snippets and merchant listings), Article, BreadcrumbList, Event, VideoObject.

## Why not just...

| You use | It's good at | What's missing |
| --- | --- | --- |
| An Astro JSON-LD component or builder | Writing a block | Doesn't check it against Google; identity repeated by hand |
| Google's Rich Results Test | The final word on one URL | One page at a time, in a browser, no CI |
| Search Console | Real data from Google | Tells you after the rich result is gone |
| A validator library | Checking JSON you already have | You still write, place and wire everything yourself |

astro-schema-kit does all four jobs in one Astro integration, before you deploy. (On Nuxt? [nuxt-schema-org](https://nuxtseo.com/schema-org) covers the writing side there.)

## CI

```yaml
- run: npm run build   # the integration checks every page and fails the job on errors
```

The job fails when a page would lose its rich result, and the summary lists every problem with its page and Google's doc link.

## From the maker of consent-scan

Same idea, different problem: [consent-scan](https://github.com/cdpas/consent-scan) reads your built site and writes your cookie banner, Consent Mode and cookie policy. astro-schema-kit reads your built site and writes your structured data. Both run locally and fail the build when something drifts.

## License

MIT
