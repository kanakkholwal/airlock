<script lang="ts">
  import { goto } from "$app/navigation";
  import { Button } from "@airlock/ui/components/ui/button/index.js";

  let { data, children } = $props();

  async function signOut() {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    await goto("/login", { invalidateAll: true });
  }
</script>

<div class="min-h-dvh bg-background">
  <header class="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-4">
    <a href="/app" class="font-heading font-semibold text-lg">Airlock Cloud</a>
    <div class="flex items-center gap-3">
      <span class="hidden text-muted-foreground text-sm sm:inline">{data.user?.email}</span>
      <Button variant="ghost" size="sm" onclick={signOut}>Sign out</Button>
    </div>
  </header>
  <main class="mx-auto max-w-4xl px-6 pb-16">{@render children()}</main>
</div>
