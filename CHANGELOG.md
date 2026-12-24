# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.2] - 2026-12-24

### Fixed
- `init` with date folders: `/blog/2026/01/a` and `/blog/2026/02/b` got no rule, and a single year folder gave `/blog/2026/*`, which would miss next year's posts. Date folders now belong to the blog above them: both cases draft `/blog/**`. A year folder directly under a language folder (`/en/2026/a`) is not widened to the whole language. Only real dates count as date folders (a year 19xx/20xx, then optionally a month and a day): `/projects/42/update` keeps its own rule. When the year folders sit at the top of the site (`/2026/01/a`), init drafts `/2026/**` and adds a note to add a rule for each new year.
- Dates: lowercase `t` and `z` and hour-only offsets (`+02`) are valid ISO 8601 and are now accepted. Offsets past +14:00 or -12:00 (such as `+14:59` or `-14:00`) are rejected. The "in the future" and "earlier than datePublished" warnings now work for these forms too.

## [0.2.1] - 2026-12-24

### Fixed
- `init` on sites with a language prefix drafted `/en/**` and `/it/**`, so every dated page in a language (events, for example) became a BlogPosting. It now drafts one rule per blog folder (`/en/blog/*`, `/it/blog/*`), and year folders of one blog become `/blog/**`.
- A malformed `<time datetime>` such as `2026-01-01T1:2` or `2026-02-30` was copied into the article and then stopped the build as an invalid date. Invalid dates on the page are now ignored. The check also rejects dates that don't exist on the calendar (month 13, 30 February, hour 25). `2026-12-01 09:00`, which HTML allows, becomes `2026-12-01T09:00`.

### Changed
- README: the headline falls back to the `<h1>` when the page has no `<title>`.

## [0.2.0] - 2026-12-24

### Added
- Articles. An `articles` rule in `schema.config.json` (`{ "match": "/blog/*", "type": "BlogPosting", "author": "Jane Doe" }`) turns every matching page into an article, built from what the page shows: `og:title` or the title, `article:published_time` or the first `<time datetime>`, a `<time>` after "Last updated" as `dateModified`, `og:image`, and `<meta name="author">`. Pages without a date are skipped and listed in the build log. Hand-written articles are kept.
- Article checks from Google's current doc: ISO 8601 dates (error), a time zone with a time, `dateModified` not before `datePublished`, one person per author entry, no "by" in author names, author `@type` and full URLs, and images of at least 50,000 pixels that exist in the build.
- `init` drafts an article rule for each folder with two or more dated posts, with the author when all posts name the same one.

## [0.1.1] - 2026-12-24

### Fixed
- `npx astro add astro-schema-kit` works: the package root is now the Astro integration. Before, `astro add` wrote `import schemaKit from "astro-schema-kit"` and the build failed with '"." is not exported'. `astro-schema-kit/astro` keeps working.

### Changed
- README and `init` point to `npx astro add astro-schema-kit`.

## [0.1.0] - 2026-12-18

First release.

### Added
- Astro integration: `import schemaKit from "astro-schema-kit/astro"` and `integrations: [schemaKit()]`. After `astro build` it adds one JSON-LD graph to every page from `schema.config.json`, then checks every page. Errors stop the build; `check: "warn"` only reports.
- `schema.config.json`: organization, website (site name), breadcrumbs and items for single pages. Image and logo paths become full URLs; products get the organization as brand and the page URL.
- Breadcrumbs from the URL path and page titles, with language folders (`i18n`) as their own roots.
- Follows `base`, `trailingSlash`, `build.format`, canonical links and `output: "server"` (prerendered pages). Skips redirect, 404 and 500 pages. JSON-LD already written on a page is kept and checked.
- `npx astro-schema-kit init`: drafts `schema.config.json` from the built site (organization, logo, social links, products with price tags).
- `npx astro-schema-kit check`: checks any built static site; `--json` for other tools.
- Rules from Google's Search Central docs for Organization, LocalBusiness, WebSite, Product (snippets and merchant listings, reviews, ratings) and BreadcrumbList, plus retired types. Every message links to its doc.
