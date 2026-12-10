import { z } from "zod";
import { carded, definePlugin } from "../harness/plugin";

/**
 * Decision (product): notes are the agent's own, so saving one is a `read`-level effect: nothing
 * outside the agent changes, and asking the person before every note would make memory useless.
 */
const memory = definePlugin({
	id: "memory",
	name: "Memory",
	description: "The agent's own notes, kept across runs and recalled when relevant.",
	setup(api) {
		api.registerTool({
			name: "remember",
			capability: "memory",
			effect: "read",
			description: "Save a short note for later conversations: a preference, a fact about the person, a decision. One fact per note.",
			parameters: z.object({ note: z.string().min(3).max(500).describe("The fact, written so it makes sense on its own later.") }),
			run: async ({ memory: notes }, { note }) => {
				if (!notes) throw new Error("Memory is not available in this run.");
				notes.remember(note, "agent");
				return carded("Saved.", { kind: "note", text: note });
			},
		});
		api.registerTool({
			name: "recall",
			capability: "memory",
			effect: "read",
			description: "Search your saved notes by keywords.",
			parameters: z.object({ query: z.string().min(2).max(200), limit: z.coerce.number().int().min(1).max(20).optional() }),
			run: async ({ memory: notes }, { query, limit }) => {
				if (!notes) throw new Error("Memory is not available in this run.");
				const found = notes.recall(query, limit ?? 5);
				return found.length ? found.map((n) => `- (${n.id}) ${n.text}`).join("\n") : "No saved notes match.";
			},
		});
		api.registerTool({
			name: "forget",
			capability: "memory",
			effect: "read",
			description: "Delete a saved note by its id (shown by recall), when the person asks or it is wrong.",
			parameters: z.object({ id: z.string().min(1) }),
			run: async ({ memory: notes }, { id }) => {
				if (!notes) throw new Error("Memory is not available in this run.");
				return notes.forget(id) ? "Forgotten." : "No note with that id.";
			},
		});
	},
});
export default memory;
