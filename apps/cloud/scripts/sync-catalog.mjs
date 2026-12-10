// Decision (architecture): apps/cloud stays exportable on its own, so it keeps copies, not a workspace import.
import { copyFileSync } from "node:fs";
for (const file of ["models.json", "chat-models.json"]) {
	copyFileSync(new URL(`../../../packages/catalog/${file}`, import.meta.url), new URL(`../src/generated/${file}`, import.meta.url));
}
