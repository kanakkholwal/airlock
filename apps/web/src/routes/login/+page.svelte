<script lang="ts">
  import { goto } from "$app/navigation";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@airlock/ui/components/ui/card/index.js";
  import { Input } from "@airlock/ui/components/ui/input/index.js";
  import { Label } from "@airlock/ui/components/ui/label/index.js";

  let mode = $state<"in" | "up">("in");
  let name = $state("");
  let email = $state("");
  let password = $state("");
  let busy = $state(false);
  let error = $state("");

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = "";
    const path = mode === "in" ? "/api/auth/sign-in/email" : "/api/auth/sign-up/email";
    const body = mode === "in" ? { email, password } : { name: name || email.split("@")[0], email, password };
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        await goto("/app", { invalidateAll: true });
        return;
      }
      const data = (await res.json().catch(() => null)) as { message?: string } | null;
      error = data?.message ?? "That did not work. Check your details and try again.";
    } catch {
      error = "Could not reach Airlock Cloud. Check your connection and try again.";
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Sign in · Airlock</title></svelte:head>

<main class="grid min-h-dvh place-items-center bg-background p-6">
  <Card class="w-full max-w-sm">
    <CardHeader>
      <CardTitle>{mode === "in" ? "Welcome back" : "Create your workspace"}</CardTitle>
      <CardDescription>
        {mode === "in" ? "Sign in to reach your agents from any device." : "One account, your agents on every device."}
      </CardDescription>
    </CardHeader>
    <CardContent>
      <form class="flex flex-col gap-4" onsubmit={submit}>
        {#if mode === "up"}
          <div class="flex flex-col gap-2">
            <Label for="name">Name</Label>
            <Input id="name" autocomplete="name" bind:value={name} />
          </div>
        {/if}
        <div class="flex flex-col gap-2">
          <Label for="email">Email</Label>
          <Input id="email" type="email" autocomplete="email" required bind:value={email} />
        </div>
        <div class="flex flex-col gap-2">
          <Label for="password">Password</Label>
          <Input
            id="password"
            type="password"
            autocomplete={mode === "in" ? "current-password" : "new-password"}
            minlength={8}
            required
            bind:value={password}
          />
        </div>
        {#if error}<p class="text-destructive text-sm" role="alert">{error}</p>{/if}
        <Button type="submit" loading={busy} loadingLabel="One moment">{mode === "in" ? "Sign in" : "Create account"}</Button>
        <Button type="button" variant="ghost" onclick={() => (mode = mode === "in" ? "up" : "in")}>
          {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
        </Button>
      </form>
    </CardContent>
  </Card>
</main>
