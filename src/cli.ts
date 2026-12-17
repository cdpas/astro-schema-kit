// astro-schema-kit command line.
import { resolve } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_FILE } from "./config.js";
import { draft } from "./init.js";
import { checkSite, type PageResult } from "./check.js";

export interface Out { log: (m: string) => void; error: (m: string) => void }
const stdout: Out = { log: (m) => console.log(m), error: (m) => console.error(m) };

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export function report(results: PageResult[], out: Out): { errors: number; warnings: number } {
  let errors = 0, warnings = 0;
  for (const r of results) {
    if (!r.issues.length) continue;
    out.log(`\n${r.page}`);
    for (const i of r.issues) {
      if (i.severity === "error") errors++; else warnings++;
      const what = [i.type, i.name ? `"${i.name}"` : "", i.property ? `${i.property}:` : ":"].filter(Boolean).join(" ").replace(/ :$/, ":");
      (i.severity === "error" ? out.error : out.log)(`  ${i.severity === "error" ? "error  " : "warning"}  ${what} ${i.message}\n           ${i.doc}`);
    }
  }
  return { errors, warnings };
}

export async function main(argv: string[], cwd = process.cwd(), out: Out = stdout): Promise<number> {
  const [cmd = "help", ...args] = argv;
  if (cmd === "check") {
    const dir = resolve(cwd, arg(args, "--dir") ?? "dist");
    if (!existsSync(dir)) { out.error(`astro-schema-kit: no build folder at ${dir}. Build the site first, or pass --dir.`); return 1; }
    const results = checkSite(dir, { site: arg(args, "--site") });
    if (args.includes("--json")) { out.log(JSON.stringify(results, null, 2)); return results.some((r) => r.issues.some((i) => i.severity === "error")) ? 1 : 0; }
    const { errors, warnings } = report(results, out);
    const withData = results.filter((r) => r.blocks > 0).length;
    const types = [...new Set(results.flatMap((r) => r.types))].sort();
    const summary = `${results.length} page(s), ${withData} with structured data${types.length ? ` (${types.join(", ")})` : ""}`;
    if (errors) { out.error(`\nastro-schema-kit: ${errors} error(s), ${warnings} warning(s) in ${summary}`); return 1; }
    out.log(`${warnings ? "\n" : ""}astro-schema-kit: ok, ${warnings} warning(s). ${summary}`);
    return 0;
  }
  if (cmd === "init") {
    const dir = resolve(cwd, arg(args, "--dir") ?? "dist");
    const file = join(cwd, CONFIG_FILE);
    if (existsSync(file) && !args.includes("--force")) { out.error(`astro-schema-kit: ${CONFIG_FILE} already exists. Pass --force to draft it again (your edits would be lost).`); return 1; }
    if (!existsSync(dir)) { out.error(`astro-schema-kit: no build folder at ${dir}. Run "npm run build" first: init drafts from the built pages.`); return 1; }
    const site = arg(args, "--site") ?? astroSite(cwd);
    if (!site) { out.error(`astro-schema-kit: no site URL. Set "site" in astro.config.mjs or pass --site https://example.com`); return 1; }
    const { config, notes } = draft(dir, site);
    writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
    out.log(`Wrote ${CONFIG_FILE}. Read it through before your next build:`);
    for (const n of notes) out.log(`  - ${n}`);
    out.log(`\nThen add the integration to astro.config.mjs:\n  import schemaKit from "astro-schema-kit/astro";\n  integrations: [schemaKit()]`);
    return 0;
  }
  out.log(`astro-schema-kit: structured data for Astro, checked against Google's rich-result rules.

  astro-schema-kit init [--dir dist] [--site https://example.com] [--force]
      Draft schema.config.json from a built site: organization, logo, social links, products with prices.

  astro-schema-kit check [--dir dist] [--site https://example.com] [--json]
      Check every page of a built site. Exits 1 when Google would reject something.`);
  return cmd === "help" || cmd === "--help" ? 0 : 1;
}

/** The `site` of astro.config.(mjs|js|ts), read as text. */
export function astroSite(cwd: string): string | undefined {
  for (const f of ["astro.config.mjs", "astro.config.js", "astro.config.ts", "astro.config.mts"]) {
    const p = join(cwd, f);
    if (!existsSync(p)) continue;
    const m = /\bsite\s*:\s*["'`]([^"'`]+)["'`]/.exec(readFileSync(p, "utf8"));
    if (m) return m[1]!.replace(/\/$/, "");
  }
  return undefined;
}
