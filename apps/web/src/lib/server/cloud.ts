import { dev } from "$app/env";
import type { RequestEvent } from "@sveltejs/kit";

type Platform = RequestEvent["platform"];
export interface CloudService {
	fetch(request: Request): Promise<Response>;
}

/**
 * The agents API. Deployed, it is the CLOUD service binding. Under `vite dev` there is no binding,
 * so it falls back to http://localhost:8787, where `pnpm --filter @airlock/cloud dev` runs.
 */
const DEV_CLOUD_URL = "http://localhost:8787";

export function cloudService(platform: Platform): CloudService | null {
	const bound = platform?.env.CLOUD;
	if (bound) return bound;
	const base = dev ? DEV_CLOUD_URL : undefined;
	if (!base) return null;
	return {
		async fetch(request) {
			const from = new URL(request.url);
			const hasBody = request.method !== "GET" && request.method !== "HEAD";
			const res = await fetch(new URL(from.pathname + from.search, base), {
				method: request.method,
				headers: request.headers,
				body: hasBody ? await request.arrayBuffer() : undefined,
				redirect: "manual",
			});
			// fetch() already decoded the body, so the encoding and length headers no longer apply.
			const headers = new Headers(res.headers);
			headers.delete("content-encoding");
			headers.delete("content-length");
			return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
		},
	};
}

/** Calls apps/cloud, forwarding the browser's session cookie. */
export function cloudFetch(event: Pick<RequestEvent, "platform" | "request" | "url">, path: string, init?: RequestInit) {
	const cloud = cloudService(event.platform);
	if (!cloud) throw new Error("Cloud is not connected. Check the CLOUD service binding in wrangler.jsonc.");
	const headers = new Headers(init?.headers);
	const cookie = event.request.headers.get("cookie");
	if (cookie) headers.set("cookie", cookie);
	return cloud.fetch(new Request(new URL(path, event.url.origin), { ...init, headers }));
}

export async function cloudJson<T>(event: Parameters<typeof cloudFetch>[0], path: string): Promise<T> {
	const res = await cloudFetch(event, path);
	if (!res.ok) throw new Error(`Cloud ${path} failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
	return (await res.json()) as T;
}
