// Writes `profile` on every model in both catalogs from its own fields; `--check` fails when one is stale.
import { readFileSync, writeFileSync } from "node:fs";

const GIB = 1024 ** 3;
// Same as the desktop's arch.rs WORK_RESERVE and default cache estimate, so both agree on memory.
const WORK_RESERVE = 512 * 1024 ** 2;
const DEFAULT_KV_KIB = 128;

/** Local: weights, vision projector, chat cache at the default context (16-bit), and the work reserve. */
export function memoryBytes(m) {
	const weights = m.model.size_bytes + (m.projector?.size_bytes ?? 0);
	const cache = m.context * (m.kv_kib_per_token ?? DEFAULT_KV_KIB) * 1024 + (m.kv_fixed_mib ?? 0) * 1024 ** 2;
	return weights + cache + WORK_RESERVE;
}

const smartness = (intelligence = 3) => (intelligence <= 2 ? "basic" : intelligence === 3 ? "good" : "strong");

/**
 * Decision (product): one vocabulary for local and cloud. Local cost is time and battery (from speed),
 * cloud cost is money (USD per million tokens in + out). Heaviness bands fit 8 to 16 GB machines.
 */
const RULES = {
	"chat-models.json": (m) => {
		const bytes = memoryBytes(m);
		const gib = bytes / GIB;
		const speed = m.speed ?? 3;
		return {
			cost: speed >= 4 ? "low" : speed === 3 ? "medium" : "high",
			smartness: smartness(m.intelligence),
			heaviness: gib <= 4 ? "light" : gib <= 10 ? "medium" : "heavy",
			memory_bytes: bytes,
		};
	},
	"models.json": (m) => {
		const usd = m.price.in_per_mtok + m.price.out_per_mtok;
		return { cost: usd <= 1.5 ? "low" : usd <= 3 ? "medium" : "high", smartness: smartness(m.intelligence), heaviness: "remote" };
	},
};

const CAPS = new Set(["tools", "json", "vision", "reasoning"]);

/** Fields every model needs for routing, the same in both catalogs. Returns what is wrong, if anything. */
function problems(m) {
	const name = m.id ?? m.ref;
	const out = [];
	if (!Number.isInteger(m.context) || !Number.isInteger(m.max_context) || m.context > m.max_context) out.push(`${name}: context must be <= max_context`);
	if (!Array.isArray(m.caps) || m.caps.some((c) => !CAPS.has(c))) out.push(`${name}: caps must be some of ${[...CAPS].join(", ")}`);
	if (m.model && Boolean(m.projector) !== m.caps?.includes("vision")) out.push(`${name}: "vision" in caps must match having a projector`);
	return out;
}

const check = process.argv.includes("--check");
let failed = false;
for (const [file, rule] of Object.entries(RULES)) {
	const url = new URL(`../${file}`, import.meta.url);
	const catalog = JSON.parse(readFileSync(url, "utf8"));
	const invalid = catalog.items.flatMap(problems);
	if (invalid.length) {
		console.error(`${file}:\n  ${invalid.join("\n  ")}`);
		failed = true;
		continue;
	}
	const stale = [];
	for (const m of catalog.items) {
		const want = rule(m);
		if (JSON.stringify(m.profile) !== JSON.stringify(want)) stale.push(m.id ?? m.ref);
		m.profile = want;
	}
	if (check) {
		if (stale.length) {
			console.error(`${file}: profile is stale for ${stale.join(", ")}. Run: pnpm --filter @airlock/catalog profile`);
			failed = true;
		} else console.log(`${file}: profile ok (${catalog.items.length} models)`);
	} else {
		writeFileSync(url, `${JSON.stringify(catalog, null, 2)}\n`);
		console.log(`${file}: ${stale.length ? `updated ${stale.join(", ")}` : "already up to date"}`);
	}
}
if (failed) process.exit(1);
