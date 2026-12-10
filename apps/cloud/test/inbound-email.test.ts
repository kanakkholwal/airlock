import { describe, expect, it } from "vitest";
import { agentNameFrom, bareAddress, routeInbound } from "../src/inbound-email";

function db(users: Record<string, string>, agents: [string, string][]) {
	return {
		prepare: (query: string) => ({
			bind: (...args: string[]) => ({
				first: async () => {
					if (query.includes("FROM user")) {
						const id = users[args[0] ?? ""];
						return id ? { id } : null;
					}
					return agents.some(([u, n]) => u === args[0] && n === args[1]) ? { 1: 1 } : null;
				},
			}),
		}),
	} as unknown as D1Database;
}

describe("inbound email", () => {
	it("reads the agent name from a plus tag or an agents subdomain", () => {
		expect(agentNameFrom("agents+daily-briefing@example.com")).toBe("daily-briefing");
		expect(agentNameFrom("daily-briefing@agents.example.com")).toBe("daily-briefing");
		expect(agentNameFrom("hello@example.com")).toBeNull();
		expect(agentNameFrom("agents+../evil@example.com")).toBeNull();
	});
	it("matches the sender however the name is written", () => {
		expect(bareAddress('"Me" <Me@Example.com>')).toBe("me@example.com");
	});
	it("routes only the owner's mail to an agent they own", async () => {
		const env = { DB: db({ "me@example.com": "u1" }, [["u1", "briefing"]]) };
		expect(await routeInbound(env, "Me <me@example.com>", "agents+briefing@example.com")).toEqual({ ok: true, agentId: "u1:briefing" });
		expect(await routeInbound(env, "stranger@evil.example", "agents+briefing@example.com")).toMatchObject({ ok: false });
		expect(await routeInbound(env, "me@example.com", "agents+someone-else@example.com")).toMatchObject({ ok: false });
		expect(await routeInbound(env, "me@example.com", "hello@example.com")).toMatchObject({ ok: false });
	});
});
