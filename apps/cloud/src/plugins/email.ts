import { z } from "zod";
import { ownerAddress, sendMail } from "../adapters/email";
import { carded, definePlugin } from "../harness/plugin";

/** Decision (product): outbound, so it asks below the `full` level, and helpers can never send. */
const email = definePlugin({
	id: "email",
	name: "Email",
	description: "Sends email through Cloudflare Email Service; asks first at most levels.",
	setup(api) {
		api.registerTool({
			name: "send_email",
			capability: "email",
			effect: "outbound",
			target: ({ to }) => ({ recipient: to ?? "you" }),
			description: "Email the person (leave `to` empty) or someone else. The person approves every email before it is sent.",
			parameters: z.object({
				to: z.email().optional().describe("Recipient. Leave it out to email the person you work for; their address is already known."),
				subject: z.string().min(1).max(200).describe("Short subject line."),
				text: z.string().min(1).max(20_000).describe("Plain-text body."),
			}),
			run: async ({ env, ownerId }, { to, subject, text }) => {
				const owner = ownerId ? await ownerAddress(env, ownerId) : null;
				const recipient = to ?? owner?.email;
				if (!recipient) throw new Error("No recipient: give an address, or sign in so I know yours.");
				const id = await sendMail(env, { to: recipient, subject, text });
				const shown = recipient === owner?.email ? "you" : recipient;
				return carded(`Sent to ${shown} (message ${id}).`, { kind: "message", to: shown, subject });
			},
		});
	},
});
export default email;
