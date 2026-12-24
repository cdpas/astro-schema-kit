# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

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
