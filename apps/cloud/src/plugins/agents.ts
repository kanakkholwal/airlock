import { z } from "zod";
import { DELEGATE_CAPABILITY, SubTask } from "../harness/helpers";
import { definePlugin } from "../harness/plugin";

const agents = definePlugin({
	id: "agents",
	name: "Helper agents",
	description: "Lets an agent hand independent sub-tasks to cheaper helper agents that run in parallel.",
	setup(api) {
		api.registerTool({
			name: "delegate",
			capability: DELEGATE_CAPABILITY,
			effect: "spend",
			description:
				"Hand independent sub-tasks to helper agents that run in parallel on a cheaper model and return their results. Use when work splits cleanly; helpers cannot send anything.",
			// Decision (product): the spec picks the helper model, not the model mid-run (live, Scout chose the weakest).
			parameters: z.object({ tasks: z.array(SubTask.omit({ tier: true })).min(1).max(8) }),
			run: (ctx, { tasks }) => ctx.spawn(tasks),
		});
	},
});
export default agents;
