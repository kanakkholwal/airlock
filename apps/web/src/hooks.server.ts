import { redirect } from "@sveltejs/kit";
import type { Handle } from "@sveltejs/kit/hooks";
import { cloudFetch } from "#lib/server/cloud.js";

const SIGNED_IN_AREA = /^\/app(\/|$)/;

/**
 * Decision (architecture): one deployment. This Worker serves the site and the workspace; the
 * agents API lives in apps/cloud (Durable Objects cannot be exported from SvelteKit) and is
 * reached through a service binding. `/api/*` is proxied same-origin so session cookies stay
 * first-party on every device.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;

	if (pathname.startsWith("/api/")) {
		const cloud = event.platform?.env.CLOUD;
		if (!cloud) return new Response("Cloud is not connected.", { status: 503 });
		return cloud.fetch(event.request);
	}

	if (SIGNED_IN_AREA.test(pathname) || pathname === "/login") {
		const res = await cloudFetch(event, "/api/auth/get-session");
		const body = res.ok ? ((await res.json()) as { user?: App.Locals["user"] } | null) : null;
		event.locals.user = body?.user ?? null;
		if (SIGNED_IN_AREA.test(pathname) && !event.locals.user) redirect(303, "/login");
		if (pathname === "/login" && event.locals.user) redirect(303, "/app");
	}

	return resolve(event);
};
