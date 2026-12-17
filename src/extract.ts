// Reads the JSON-LD blocks of an HTML page and turns them into a flat list of typed nodes.

export type JsonObject = { [k: string]: unknown };

export interface Block {
  /** Position of the block in the page, from 1. */
  index: number;
  raw: string;
  /** Parsed JSON, or undefined when it does not parse. */
  data?: unknown;
  error?: string;
}

export interface Node {
  /** The node itself, with @id references to other nodes of the page resolved. */
  node: JsonObject;
  types: string[];
  /** The block it came from (1-based). */
  block: number;
  /** Where it sits: "Product", "@graph[2]", ... */
  path: string;
  /** The @context of its block, if any. */
  context: unknown;
}

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

export function extractBlocks(html: string): Block[] {
  html = html.replace(/<!--[\s\S]*?-->/g, "");
  const out: Block[] = [];
  for (const m of html.matchAll(SCRIPT_RE)) {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1] ?? "")?.[1]?.toLowerCase();
    if (type !== "application/ld+json") continue;
    const raw = (m[2] ?? "").trim();
    const block: Block = { index: out.length + 1, raw };
    try {
      block.data = JSON.parse(raw);
    } catch (e) {
      block.error = (e as Error).message;
    }
    out.push(block);
  }
  return out;
}

export function typesOf(o: JsonObject): string[] {
  const t = o["@type"];
  const list = Array.isArray(t) ? t : t === undefined ? [] : [t];
  // "schema:Product", "https://schema.org/Product" and "Product" are the same type
  return list.filter((x): x is string => typeof x === "string").map((x) => x.replace(/^(https?:\/\/schema\.org\/|schema:)/, ""));
}

export function isObject(v: unknown): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Top-level nodes of all blocks: a block can be one object, an array of objects, or an object with @graph.
 * Bare references ({"@id": "..."}) are replaced by the node with that @id when the page defines it.
 */
export function nodesOf(blocks: Block[]): Node[] {
  const tops: Node[] = [];
  for (const b of blocks) {
    if (b.data === undefined) continue;
    const ctxOf = (o: unknown, inherited: unknown) => (isObject(o) && "@context" in o ? o["@context"] : inherited);
    const visit = (v: unknown, path: string, ctx: unknown) => {
      if (Array.isArray(v)) v.forEach((x, i) => visit(x, `${path}[${i}]`, ctx));
      else if (isObject(v)) {
        const c = ctxOf(v, ctx);
        if (Array.isArray(v["@graph"])) visit(v["@graph"], path ? `${path}.@graph` : "@graph", c);
        else tops.push({ node: v, types: typesOf(v), block: b.index, path: path || (typesOf(v)[0] ?? "(no @type)"), context: c });
      }
    };
    visit(b.data, "", undefined);
  }
  const byId = new Map<string, JsonObject>();
  for (const t of tops) if (typeof t.node["@id"] === "string" && t.types.length) byId.set(t.node["@id"], t.node);
  const resolve = (v: unknown, seen: Set<unknown>): unknown => {
    if (Array.isArray(v)) return v.map((x) => resolve(x, seen));
    if (!isObject(v)) return v;
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === "@id" && typeof v["@id"] === "string" && byId.has(v["@id"])) {
      const target = byId.get(v["@id"])!;
      return seen.has(target) ? target : resolve(target, new Set([...seen, target]));
    }
    const out: JsonObject = {};
    for (const k of keys) out[k] = resolve(v[k], seen);
    return out;
  };
  return tops.map((t) => ({ ...t, node: resolve(t.node, new Set([t.node])) as JsonObject }));
}
