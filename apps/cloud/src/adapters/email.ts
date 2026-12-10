export interface Mail {
	to: string;
	subject: string;
	text: string;
}

class EmailError extends Error {
	name = "EmailError";
}

/** Cloudflare Email Service codes, said the way the person can act on them. */
const REASONS: Record<string, string> = {
	E_RECIPIENT_PLAN_RESTRICTED: "Sending to anyone other than you needs the Workers Paid plan. I can send it to you instead.",
	E_RECIPIENT_NOT_ALLOWED: "That address is not on this Worker's allowed list. I can send it to you instead.",
	E_SENDER_NOT_VERIFIED: "The sender address is not verified. Set EMAIL_FROM to an address on your sending domain.",
	E_SENDER_DOMAIN_NOT_AVAILABLE: "No sending domain is set up. Add one under Email Service in the Cloudflare dashboard.",
	E_DAILY_LIMIT_EXCEEDED: "Today's email limit is used up. Try again tomorrow.",
	E_RATE_LIMIT_EXCEEDED: "Too many emails at once. Try again in a minute.",
};

/** The signed-in person's address, from better-auth's `user` table. */
export async function ownerAddress(env: Pick<Env, "DB">, userId: string): Promise<{ email: string; name: string } | null> {
	return env.DB.prepare("SELECT email, name FROM user WHERE id = ?").bind(userId).first<{ email: string; name: string }>();
}

/**
 * Decision (product): one send path. On the Workers Free plan Cloudflare only delivers to verified
 * addresses (the person's own); other recipients need Workers Paid, and the error says so.
 */
export async function sendMail(env: Pick<Env, "EMAIL" | "EMAIL_FROM" | "EMAIL_FROM_NAME">, mail: Mail): Promise<string> {
	if (!env.EMAIL || !env.EMAIL_FROM) throw new EmailError("Email is not set up: add the EMAIL binding and EMAIL_FROM.");
	const from = env.EMAIL_FROM_NAME ? { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME } : env.EMAIL_FROM;
	try {
		const { messageId } = await env.EMAIL.send({ from, to: mail.to, subject: mail.subject, text: mail.text });
		return messageId;
	} catch (e) {
		const code = (e as { code?: string }).code;
		throw new EmailError(code && REASONS[code] ? REASONS[code] : `The email could not be sent: ${(e as Error).message}`);
	}
}
