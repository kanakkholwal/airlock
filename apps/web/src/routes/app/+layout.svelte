<script lang="ts">
  import { page } from "$app/state";
  import { shell } from "#lib/app/shell.svelte.js";
  import Sidebar from "#lib/app/Sidebar.svelte";
  import { Sheet, SheetContent, SheetTitle } from "@airlock/ui/components/ui/sheet/index.js";

  /* Decision (product): one shell for every signed-in screen. The sidebar is the agent list, the
     inset panel is whatever you are doing. The panel sits one tone lighter than the sidebar, so the
     two read as separate without a border. On a phone the sidebar opens from a sheet. */

  let { data, children } = $props();

  const user = $derived(data.user ? { name: data.user.name, email: data.user.email } : null);

  // Opening a chat from the sheet should also close the sheet.
  $effect(() => {
    void page.url.pathname;
    shell.menu = false;
  });
</script>

<div class="grid h-dvh bg-card md:grid-cols-[15rem_minmax(0,1fr)] md:p-2 md:pl-0">
  <aside class="hidden min-h-0 md:block" aria-label="Agents">
    <Sidebar agents={data.agents} {user} pathname={page.url.pathname} selected={page.params.name} />
  </aside>
  <main class="flex min-h-0 min-w-0 flex-col overflow-hidden bg-background md:rounded-2xl">
    {@render children()}
  </main>
</div>

<Sheet bind:open={shell.menu}>
  <SheetContent side="left" class="w-[min(17rem,88vw)] bg-card p-0">
    <SheetTitle class="sr-only">Agents</SheetTitle>
    <Sidebar agents={data.agents} {user} pathname={page.url.pathname} selected={page.params.name} />
  </SheetContent>
</Sheet>
