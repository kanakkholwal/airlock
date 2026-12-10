// Decision (architecture): apps/cloud stays exportable on its own, so it keeps copies, not a workspace import.
import { copyFileSync } from "node:fs";
for (const file of ["models.json", "chat-models.json", "harness/permissions.json", "harness/store-schema.json", "harness/events.json", "harness/usage.json"]) {
	copyFileSync(new URL(`../../../packages/catalog/${file}`, import.meta.url), new URL(`../src/generated/${file.split("/").pop()}`, import.meta.url));
}
