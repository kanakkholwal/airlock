interface Env {
	AI: Ai;
	DB: D1Database;
	AgentRuntime: DurableObjectNamespace<import("./runtime").AgentRuntime>;
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
	/** "true" opens sign-up. Leave unset after the owner account exists. */
	ALLOW_SIGNUP?: string;
	/** AI Gateway name. Unset means the account's `default` gateway, created on first use. */
	AI_GATEWAY_ID?: string;
	/** Your own model server, reachable from the internet (a tunnel), e.g. https://llm.example.com/v1. */
	/** "true" on a Workers Paid account: unlocks catalog models marked `paid_plan`. */
	WORKERS_PAID?: string;
	LOCAL_LLM_URL?: string;
	LOCAL_LLM_MODEL?: string;
	LOCAL_LLM_KEY?: string;
	LOCAL_LLM_CONTEXT?: string;
	/** Browser Run binding for pages that need JavaScript. */
	BROWSER?: BrowserRun;
	/** Comma-separated provider ids, e.g. "brave,cloudflare". Unset: built-in defaults. */
	WEB_SEARCH_ORDER?: string;
	WEB_READ_ORDER?: string;
	WEB_MAP_ORDER?: string;
	/** Search backend behind Cloudflare Web Search: ceramic (default), exa or linkup. */
	WEB_SEARCH_CF_PROVIDER?: string;
	BRAVE_API_KEY?: string;
	SERPAPI_API_KEY?: string;
	CONTEXT_DEV_API_KEY?: string;
	EXA_API_KEY?: string;
	TAVILY_API_KEY?: string;
	FIRECRAWL_API_KEY?: string;
	JINA_API_KEY?: string;
	/** Cloudflare Email Service binding. Free plan: your verified addresses only; Paid: anyone. */
	EMAIL?: SendEmail;
	/** Sender address on a domain onboarded under Email Service, e.g. agents@yourdomain.com. */
	EMAIL_FROM?: string;
	EMAIL_FROM_NAME?: string;
}
