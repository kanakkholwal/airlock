// Refreshes Workers AI facts in models.json from Cloudflare's own model list: `pnpm --filter @airlock/catalog workers-ai [--write]`.
// Needs `wrangler login`. Ratings (speed, intelligence) and `evaluated` stay hand-set; run `profile` after writing.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const PROVIDER = "workers-ai:";
const url = new URL("../models.json", import.meta.url);
const catalog = JSON.parse(readFileSync(url, "utf8"));

// apps/cloud pins wrangler; filtering here avoids quoting "Text Generation" through the Windows shell.
const listed = JSON.parse(
	execFileSync("npx", ["wrangler", "ai", "models", "list", "--json"], {
		cwd: new URL("../../../apps/cloud/", import.meta.url),
		encoding: "utf8",
		maxBuffer: 32 * 1024 * 1024,
		shell: process.platform === "win32",
	}),
).filter((m) => m.task.name === "Text Generation");

/** Cloudflare's facts for one model, in catalog field names. `json` is never listed upstream: it is ours, from evals. */
function facts(model) {
	const p = Object.fromEntries(model.properties.map((x) => [x.property_id, x.value]));
	const price = Array.isArray(p.price) ? p.price : [];
	const per = (word) => price.find((x) => x.unit?.includes(word) && !x.unit.includes("cached"))?.price;
	return {
		max_context: Number(p.context_window) || undefined,
		caps: [p.function_calling === "true" && "tools", p.vision === "true" && "vision", p.reasoning === "true" && "reasoning"].filter(Boolean),
		price: per("input") === undefined ? undefined : { in_per_mtok: per("input"), out_per_mtok: per("output") ?? per("input") },
		paid_plan: p.require_workers_paid === "true",
	};
}

const byName = new Map(listed.map((m) => [m.name, m]));
const changes = [];
for (const entry of catalog.items.filter((e) => e.ref.startsWith(PROVIDER))) {
	const upstream = byName.get(entry.ref.slice(PROVIDER.length));
	if (!upstream) {
		changes.push(`gone upstream: ${entry.ref}`);
		continue;
	}
	const f = facts(upstream);
	const caps = [...new Set([...f.caps, ...entry.caps.filter((c) => c === "json")])];
	const next = { ...entry, caps, paid_plan: f.paid_plan, ...(f.price ? { price: f.price } : {}) };
	if (f.max_context) Object.assign(next, { max_context: f.max_context, context: Math.min(entry.context, f.max_context) });
	if (JSON.stringify(next) !== JSON.stringify(entry)) changes.push(`updated: ${entry.ref}`);
	Object.assign(entry, next);
}
const known = new Set(catalog.items.map((e) => e.ref));
for (const m of listed) {
	const f = facts(m);
	if (f.caps.includes("tools") && f.price && !known.has(PROVIDER + m.name)) changes.push(`missing (tools, priced): ${PROVIDER}${m.name}`);
}

console.log(changes.length ? changes.join("\n") : "models.json matches Cloudflare");
if (process.argv.includes("--write")) writeFileSync(url, `${JSON.stringify(catalog, null, 2)}\n`);
