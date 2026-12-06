import type { RequestEvent } from "@sveltejs/kit";

/** Calls apps/cloud through the service binding, forwarding the browser's session cookie. */
export function cloudFetch(event: Pick<RequestEvent, "platform" | "request" | "url">, path: string, init?: RequestInit) {
	const cloud = event.platform?.env.CLOUD;
	if (!cloud) throw new Error("The CLOUD service binding is missing. Check wrangler.jsonc.");
	const headers = new Headers(init?.headers);
	const cookie = event.request.headers.get("cookie");
	if (cookie) headers.set("cookie", cookie);
	return cloud.fetch(new Request(new URL(path, event.url.origin), { ...init, headers }));
}

export async function cloudJson<T>(event: Parameters<typeof cloudFetch>[0], path: string): Promise<T> {
	const res = await cloudFetch(event, path);
	if (!res.ok) throw new Error(`Cloud ${path} failed: ${res.status}`);
	return (await res.json()) as T;
}
