// The Baby UI registry installs components with `#lib/...` aliases. Inside this package every
// import is relative, so run this after each install: pnpm ui:relativize
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const folders = ["components/ui", "components/agents", "components/text", "components/blocks", "components/charts"].map((f) => join(src, f));
// `#lib/components/*` lives in src/components, every other `#lib/*` helper in src/lib.
const resolveTarget = (t) => join(src, t.startsWith("components/") ? t : `lib/${t}`);

// from "#lib/x", import("#lib/x") and bare import "#lib/x"
const pattern = /((?:from|import)\s*\(?\s*)(["'])#lib\/([^"']+)\2/g;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* files(full);
    else if (/\.(svelte|ts)$/.test(name)) yield full;
  }
}

let changed = 0;
for (const folder of folders) {
  for (const file of files(folder)) {
    const source = readFileSync(file, "utf8");
    const next = source.replace(pattern, (_, lead, quote, target) => {
      let rel = relative(dirname(file), resolveTarget(target)).split(sep).join(posix.sep);
      if (!rel.startsWith(".")) rel = `./${rel}`;
      return `${lead}${quote}${rel}${quote}`;
    });
    if (next !== source) {
      writeFileSync(file, next);
      changed++;
    }
  }
}
console.log(`Rewrote ${changed} file${changed === 1 ? "" : "s"}.`);
