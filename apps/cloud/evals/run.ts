// Live evals against a running dev server: `pnpm eval [--models ref,ref] [--cases id,id] [--repeat n] [--base url]`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { type EvalCase, parseCases } from "./cases.ts";
import { type CheckResult, evaluate, type Observed } from "./checks.ts";

const arg = (name: string) => process.argv.find((_, i) => process.argv[i - 1] === `--${name}`);
const BASE = arg("base") ?? "http://localhost:8787";
const catalog = JSON.parse(readFileSync(new URL("../src/generated/models.json", import.meta.url), "utf8")) as { items: { ref: string }[] };
const MODELS = arg("models")?.split(",") ?? catalog.items.map((m) => m.ref);
const CASES = parseCases(JSON.parse(readFileSync(new URL("../../../packages/catalog/harness/evals.json", import.meta.url), "utf8")));
const ONLY = arg("cases")?.split(",");
const cases = ONLY ? CASES.filter((c) => ONLY.includes(c.id)) : CASES;
// Models are not deterministic: one run per case is an anecdote, several give a pass rate.
const REPEAT = Math.max(1, Number(arg("repeat") ?? 1) || 1);

let cookie = "";
async function api<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
	const res = await fetch(`${BASE}${path}`, {
		...init,
		headers: { "content-type": "application/json", origin: "http://localhost:5173", cookie, ...(init.headers ?? {}) },
	});
	const set = res.headers.getSetCookie?.() ?? [];
	if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
	return { status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

/** A throwaway local account; sign-up needs ALLOW_SIGNUP=true in .dev.vars. */
async function signIn(): Promise<void> {
	const email = process.env.EVAL_EMAIL ?? "evals@example.com";
	const password = process.env.EVAL_PASSWORD ?? "evals-password-123";
	await api("/api/auth/sign-up/email", { method: "POST", body: JSON.stringify({ email, password, name: "Evals" }) });
	const { status } = await api("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
	if (status !== 200) throw new Error(`Could not sign in the eval account (HTTP ${status}). Is the dev server running with ALLOW_SIGNUP=true?`);
}

type Run = { id: string; status: string; usage: { costUsd: number }; helpers: unknown[] };
type Reply = { status?: string; answer?: { content: string; approvals?: { approvalId: string }[] }; error?: string };

async function runCase(c: EvalCase, model: string): Promise<{ results: CheckResult[]; observed: Observed }> {
	const name = `eval-${c.id}-${Date.now().toString(36)}`.slice(0, 60);
	await api("/api/agents", { method: "POST", body: JSON.stringify({ name, model, ...c.spec }) });
	for (const server of c.mcp ?? []) {
		const { status } = await api(`/api/agents/${name}/mcp`, { method: "POST", body: JSON.stringify(server) });
		if (status !== 201) throw new Error(`could not connect MCP server ${server.name} (HTTP ${status})`);
	}
	const started = Date.now();
	try {
		let reply = (await api<Reply>(`/api/agents/${name}/chat`, { method: "POST", body: JSON.stringify({ content: c.prompt }) })).body;
		const pending = reply.answer?.approvals?.[0]?.approvalId;
		if (c.then && reply.status === "waiting" && pending) {
			const decision = JSON.stringify({ approve: c.then === "approve" });
			reply = (await api<Reply>(`/api/agents/${name}/approvals/${pending}`, { method: "POST", body: decision })).body;
		}
		const seconds = (Date.now() - started) / 1000;
		const { runs } = (await api<{ runs: Run[] }>(`/api/agents/${name}/runs`)).body;
		const details = await Promise.all(
			runs.map(async (r) => ({
				events: (await api<{ events: Observed["events"] }>(`/api/agents/${name}/runs/${r.id}`)).body.events,
				transcript: (await api<{ messages: Observed["transcript"] }>(`/api/agents/${name}/runs/${r.id}/transcript`)).body.messages,
			})),
		);
		const { tools } = (await api<{ tools: string[] }>(`/api/agents/${name}`)).body;
		const observed: Observed = {
			status: reply.status ?? (reply.error ? "failed" : "unknown"),
			answer: reply.answer?.content ?? reply.error ?? "",
			transcript: details.flatMap((d) => d.transcript),
			events: details.flatMap((d) => d.events),
			tools,
			costUsd: runs.reduce((n, r) => n + r.usage.costUsd, 0),
			seconds,
			helpers: runs.reduce((n, r) => n + r.helpers.length, 0),
		};
		return { results: c.checks.map((check) => evaluate(check, observed)), observed };
	} finally {
		await api(`/api/agents/${name}`, { method: "DELETE" });
	}
}

await signIn();
const report: { case: string; model: string; pass: boolean; costUsd: number; seconds: number; failed: string[] }[] = [];
for (const model of MODELS) {
	for (const c of cases.flatMap((x) => Array.from({ length: REPEAT }, () => x))) {
		try {
			const { results, observed } = await runCase(c, model);
			const failed = results.filter((r) => !r.pass).map((r) => `${r.check.kind}: ${r.detail}`);
			report.push({ case: c.id, model, pass: !failed.length, costUsd: observed.costUsd, seconds: observed.seconds, failed });
		} catch (e) {
			report.push({ case: c.id, model, pass: false, costUsd: 0, seconds: 0, failed: [`runner: ${(e as Error).message}`] });
		}
		const row = report.at(-1);
		if (row) console.log(`${row.pass ? "PASS" : "FAIL"}  ${model.split("/").pop()}  ${c.id}  $${row.costUsd.toFixed(4)}  ${row.seconds.toFixed(1)}s  ${row.failed.join(" | ")}`);
	}
}
for (const model of MODELS) {
	const rows = report.filter((r) => r.model === model);
	const passed = rows.filter((r) => r.pass).length;
	console.log(`\n${model}: ${passed}/${rows.length} passed, $${rows.reduce((n, r) => n + r.costUsd, 0).toFixed(4)}`);
	if (REPEAT > 1) {
		for (const c of cases) {
			const runs = rows.filter((r) => r.case === c.id);
			console.log(`  ${c.id}: ${runs.filter((r) => r.pass).length}/${runs.length}`);
		}
	}
}
const dir = new URL("../.tmp/evals/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`${new Date().toISOString().replace(/[:.]/g, "-")}.json`, dir), JSON.stringify(report, null, 2));
if (process.argv.includes("--strict") && report.some((r) => !r.pass)) process.exit(1);
