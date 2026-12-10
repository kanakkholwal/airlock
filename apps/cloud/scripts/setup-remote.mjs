// One-time setup of the deployed cloud agents in your own Cloudflare account. Safe to re-run.
// Usage: node scripts/setup-remote.mjs --url https://your-web-app.example
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const url = process.argv.find((_, i) => process.argv[i - 1] === "--url");
if (!url) {
	console.error("Pass --url with the web app's address (where people sign in), e.g. --url https://airlock.example.com");
	process.exit(1);
}

const wrangler = (args, input) =>
	execFileSync("npx", ["wrangler", ...args], { cwd: new URL("..", import.meta.url), encoding: "utf8", input, shell: process.platform === "win32" });

console.log("1/4 Checking the Cloudflare login");
wrangler(["whoami"]);

// wrangler.jsonc names the database but holds no id: wrangler finds it by name in this account.
console.log("2/4 Remote D1 database");
try {
	wrangler(["d1", "info", "airlock-cloud"]);
	console.log("   already exists");
} catch {
	wrangler(["d1", "create", "airlock-cloud"]);
	console.log("   created");
}

console.log("3/4 Applying migrations remotely");
wrangler(["d1", "migrations", "apply", "airlock-cloud", "--remote"]);

console.log("4/4 Secrets");
// The list is JSON, sometimes after a banner line, so read from the first bracket.
const listed = wrangler(["secret", "list"]);
const existing = JSON.parse(listed.slice(listed.indexOf("["), listed.lastIndexOf("]") + 1) || "[]").map((s) => s.name);
if (!existing.includes("BETTER_AUTH_SECRET")) wrangler(["secret", "put", "BETTER_AUTH_SECRET"], randomBytes(32).toString("base64"));
wrangler(["secret", "put", "BETTER_AUTH_URL"], url);

console.log(`
Done. Next:
- Deploy: pnpm --filter @airlock/cloud deploy (or push to main with deploy-cloud.yml set up).
- Create your account: set ALLOW_SIGNUP=true once (wrangler secret put ALLOW_SIGNUP), sign up, then delete it
  (wrangler secret delete ALLOW_SIGNUP) so nobody else can.
- Optional: EMAIL_FROM, LOCAL_LLM_URL, search keys (see .dev.vars.example) as secrets.`);
