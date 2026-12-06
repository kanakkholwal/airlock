import { betterAuth } from "better-auth";
import { D1Dialect } from "kysely-d1";

/** Built per request: the D1 binding only exists inside a request on Workers. */
export function createAuth(env: Env) {
	return betterAuth({
		database: { dialect: new D1Dialect({ database: env.DB }), type: "sqlite" },
		secret: env.BETTER_AUTH_SECRET,
		baseURL: env.BETTER_AUTH_URL,
		emailAndPassword: { enabled: true, disableSignUp: env.ALLOW_SIGNUP !== "true" },
	});
}
