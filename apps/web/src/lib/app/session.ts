import { goto } from "$app/navigation";

export async function signOut(): Promise<void> {
	await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
	await goto("/login", { invalidateAll: true });
}
