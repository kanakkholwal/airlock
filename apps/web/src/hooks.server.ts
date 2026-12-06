import type { Handle } from "@sveltejs/kit/hooks";
import { cloudFetch, cloudService } from "#lib/server/cloud.js";

const SIGNED_IN_AREA = /^\/app(\/|$)/;

// Returned, not thrown: a redirect thrown inside `handle` surfaces as a 500 on SvelteKit 3.
const see = (location: string) => new Response(null, { status: 303, headers: { location } });

async function sessionUser(event: Parameters<Handle>[0]["event"]): Promise<App.Locals["user"]> {
	try {
		const res = await cloudFetch(event, "/api/auth/get-session");
		const body = res.ok ? ((await res.json()) as { user?: App.Locals["user"] } | null) : null;
		return body?.user ?? null;
	} catch {
		// Cloud unreachable: treat as signed out so /login still renders instead of a 500.
		return null;
	}
}

/**
 * Decision (architecture): one deployment. This Worker serves the site and the workspace; the
 * agents API lives in apps/cloud (Durable Objects cannot be exported from SvelteKit) and is
 * reached through a service binding. `/api/*` is proxied same-origin so session cookies stay
 * first-party on every device.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;

	if (pathname.startsWith("/api/")) {
		const cloud = cloudService(event.platform);
		if (!cloud) return new Response("Cloud is not connected.", { status: 503 });
		try {
			return await cloud.fetch(event.request);
		} catch {
			return Response.json({ error: "Airlock Cloud is not reachable right now." }, { status: 502 });
		}
	}

	if (SIGNED_IN_AREA.test(pathname) || pathname === "/login") {
		event.locals.user = await sessionUser(event);
		if (SIGNED_IN_AREA.test(pathname) && !event.locals.user) return see("/login");
		if (pathname === "/login" && event.locals.user) return see("/app");
	}

	return resolve(event);
};
