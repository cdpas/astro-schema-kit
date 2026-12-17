// Astro integration: `integrations: [schemaKit()]` in astro.config.mjs.
import { fileURLToPath } from "node:url";
import { CONFIG_FILE, loadConfig } from "./config.js";
import { generateSite } from "./graph.js";
import { checkSite } from "./check.js";
import { report } from "./cli.js";

export interface Options {
  /** "error" (default) stops the build when Google would reject something, "warn" only reports, false skips the check. */
  check?: "error" | "warn" | false;
}

interface Logger { info(m: string): void; warn(m: string): void; error(m: string): void }

export default function schemaKit(options: Options = {}) {
  const check = options.check ?? "error";
  let root = process.cwd();
  let site = "";
  return {
    name: "astro-schema-kit",
    hooks: {
      "astro:config:setup": ({ config, logger }: { config: { root: URL; site?: string }; logger: Logger }) => {
        root = fileURLToPath(config.root);
        site = config.site ?? "";
        if (!loadConfig(root)) logger.warn(`No ${CONFIG_FILE} yet. Run "npx astro-schema-kit init" after a build to draft it from your pages.`);
      },
      "astro:build:done": async ({ dir, logger }: { dir: URL; logger: Logger }) => {
        const cfg = loadConfig(root);
        const out = fileURLToPath(dir);
        const origin = (cfg?.site || site || "").replace(/\/$/, "");
        if (cfg) {
          if (!origin) throw new Error(`astro-schema-kit: set "site" in astro.config.mjs (or in ${CONFIG_FILE}); structured data needs full URLs.`);
          const results = generateSite(out, cfg, origin);
          const added = results.filter((r) => r.added.length).length;
          logger.info(`structured data added to ${added} page(s)`);
          const skipped = [...new Set(results.flatMap((r) => r.skipped))];
          if (skipped.length) logger.info(`kept your own ${skipped.join(", ")} where a page already has one (remove it from the page to let ${CONFIG_FILE} manage it)`);
        }
        if (check === false) return;
        const lines: string[] = [];
        const { errors, warnings } = report(checkSite(out, { site: origin || undefined }), { log: (m) => lines.push(m), error: (m) => lines.push(m) });
        for (const l of lines.join("\n").split("\n").filter((l) => l.trim())) (errors && check === "error" ? logger.error : logger.warn).call(logger, l);
        if (!errors) { logger.info(`check ok${warnings ? `, ${warnings} warning(s)` : ""}`); return; }
        if (check === "error") throw new Error(`astro-schema-kit: ${errors} error(s): Google would not show these rich results (see above). Set check: "warn" in schemaKit() to report without stopping the build.`);
        logger.warn(`${errors} error(s) (check: "warn", the build goes on)`);
      },
    },
  };
}
