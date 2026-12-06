interface Env {
	AI: Ai;
	DB: D1Database;
	AgentRuntime: DurableObjectNamespace;
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
	/** "true" opens sign-up. Leave unset after the owner account exists. */
	ALLOW_SIGNUP?: string;
}
