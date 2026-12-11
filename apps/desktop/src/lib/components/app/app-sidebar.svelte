<script lang="ts">
  import { HoverMarquee } from "@airlock/ui/components/text/hover-marquee/index.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { exit } from "@tauri-apps/plugin-process";
  import IconBolt from "@tabler/icons-svelte-runes/icons/bolt";
  import IconChartBar from "@tabler/icons-svelte-runes/icons/chart-bar";
  import IconMessage from "@tabler/icons-svelte-runes/icons/message";
  import IconFolders from "@tabler/icons-svelte-runes/icons/folders";
  import IconCpu from "@tabler/icons-svelte-runes/icons/cpu";
  import IconFolderOpen from "@tabler/icons-svelte-runes/icons/folder-open";
  import IconWorld from "@tabler/icons-svelte-runes/icons/world";
  import IconHistory from "@tabler/icons-svelte-runes/icons/history";
  import IconSearch from "@tabler/icons-svelte-runes/icons/search";
  import IconDots from "@tabler/icons-svelte-runes/icons/dots";
  import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
  import IconEdit from "@tabler/icons-svelte-runes/icons/edit";
  import IconPower from "@tabler/icons-svelte-runes/icons/power";
  import IconSettings from "@tabler/icons-svelte-runes/icons/settings";
  import IconLayoutSidebar from "@tabler/icons-svelte-runes/icons/layout-sidebar";
  import { commands } from "../../../bindings";
  import { APP_URL } from "#lib/app-info.js";
  import { chat } from "#lib/chat.svelte.js";
  import { groupByRecency } from "#lib/chat-groups.js";
  import { inTauri } from "#lib/env.js";
  import { llm } from "#lib/llm.svelte.js";
  import DeleteChatDialog from "#lib/components/app/delete-chat-dialog.svelte";
  import Logo from "#lib/components/app/logo.svelte";
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "@airlock/ui/components/ui/dropdown-menu/index.js";
  import { Input } from "@airlock/ui/components/ui/input/index.js";
  import { InputGroup, InputGroupAddon, InputGroupInput } from "@airlock/ui/components/ui/input-group/index.js";
  import { ScrollArea } from "@airlock/ui/components/ui/scroll-area/index.js";
  import { Skeleton } from "@airlock/ui/components/ui/skeleton/index.js";

  // Decision (product): the sidebar answers four questions: where can I go, what did I talk
  // about, can I chat right now, and how do I leave. Chats group themselves by recency, a
  // search box appears only when the list is long enough to need one, and presses give
  // instant feedback (no scale or glide) because this is the most-clicked surface in the app.
  const SEARCH_FROM = 8;
  const STORAGE_KEY = "airlock-sidebar-collapsed";

  let collapsed = $state(typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY) === "1");
  let query = $state("");
  let searching = $state(false);
  function closeSearch() {
    query = "";
    searching = false;
  }
  let renamingId = $state<number | null>(null);
  let renameText = $state("");
  let deleting = $state<{ id: number; title: string } | null>(null);
  let deleteOpen = $state(false);

  function toggle() {
    collapsed = !collapsed;
    localStorage.setItem(STORAGE_KEY, collapsed ? "1" : "0");
  }

  // Decision (product): grouped by how often they are used, by spacing alone: things you do,
  // things you check, and one-time setup pinned above the status. The model status lives only
  // in the footer, so it is said once, in one wording, on every screen.
  type NavItem = { href: string; label: string; icon: import("svelte").Snippet };
  const work: NavItem[] = [
    { href: "/dictation", label: "Dictation", icon: dictationIcon },
    { href: "/library", label: "Library", icon: libraryIcon },
    { href: "/automations", label: "Automations", icon: automationsIcon },
  ];
  const review: NavItem[] = [
    { href: "/runs", label: "Activity", icon: activityIcon },
    { href: "/usage", label: "Usage", icon: usageIcon },
  ];
  const setup: NavItem[] = [
    { href: "/models", label: "Models", icon: modelsIcon },
    { href: "/settings", label: "Settings", icon: settingsIcon },
  ];

  const filtered = $derived(
    query.trim()
      ? chat.conversations.filter((c) => c.title.toLowerCase().includes(query.trim().toLowerCase()))
      : chat.conversations,
  );
  const groups = $derived(groupByRecency(filtered));
  const onChat = $derived(page.url.pathname === "/");

  const status = $derived.by(() => {
    const e = llm.engine;
    const name = llm.current?.name ?? "Model";
    if (e.state === "ready") return { label: `${name} ready`, dot: "bg-success" };
    if (e.state === "loading") return { label: `Loading ${name}`, dot: "bg-info animate-pulse" };
    if (e.state === "failed") return { label: "Engine problem", dot: "bg-destructive" };
    return { label: llm.downloaded.length > 0 ? "No model loaded" : "Set up a model", dot: "bg-muted-foreground/50" };
  });

  function newChat() {
    chat.newChat();
    void goto("/");
  }

  function openChat(id: number) {
    void chat.open(id);
    void goto("/");
  }

  function startRename(id: number, title: string) {
    renamingId = id;
    renameText = title;
  }

  async function commitRename() {
    const id = renamingId;
    renamingId = null;
    if (id !== null) await chat.rename(id, renameText);
  }

  function askDelete(id: number, title: string) {
    deleting = { id, title };
    deleteOpen = true;
  }

  // Closing the window does not quit (the app lives in the tray), so Quit sits in the footer menu.
  const row =
    "flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-sm text-muted-foreground outline-none transition-colors duration-100 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-background data-[active=true]:font-medium data-[active=true]:text-foreground dark:data-[active=true]:bg-card";
  // Chats are content, so their titles read a step stronger than the nav.
  const chatRow = row.replace("text-muted-foreground", "text-foreground/80");
</script>

<svelte:window
  onkeydown={(e) => {
    const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && !typing) {
      e.preventDefault();
      toggle();
    }
  }}
/>

{#snippet navLink(item: NavItem)}
  <a
    href={item.href}
    class={row}
    data-active={page.url.pathname === item.href}
    aria-current={page.url.pathname === item.href ? "page" : undefined}
    aria-label={item.label}
    title={collapsed ? item.label : undefined}
  >
    <span class="flex size-5 shrink-0 items-center justify-center">{@render item.icon()}</span>
    {#if !collapsed}<span class="truncate">{item.label}</span>{/if}
  </a>
{/snippet}

{#snippet dictationIcon()}<IconMicrophone size={18} />{/snippet}
{#snippet libraryIcon()}<IconFolders size={18} />{/snippet}
{#snippet automationsIcon()}<IconBolt size={18} />{/snippet}
{#snippet activityIcon()}<IconHistory size={18} />{/snippet}
{#snippet usageIcon()}<IconChartBar size={18} />{/snippet}
{#snippet modelsIcon()}<IconCpu size={18} />{/snippet}
{#snippet settingsIcon()}<IconSettings size={18} />{/snippet}

<aside
  aria-label="Airlock navigation"
  class="relative flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-(--sidebar) transition-[width] duration-200 ease-out motion-reduce:transition-none {collapsed ? 'w-14' : 'w-64'}"
>
  <div class="flex h-12 shrink-0 items-center gap-2 px-3">
    <span class="flex size-8 shrink-0 items-center justify-center"><Logo size={22} /></span>
    {#if !collapsed}
      <span class="min-w-0 flex-1 truncate font-heading text-base font-bold tracking-tight">Airlock</span>
      <Button variant="ghost" size="icon-sm" aria-label="Collapse sidebar" onclick={toggle}>
        <IconLayoutSidebar size={18} />
      </Button>
    {/if}
  </div>

  <div class="flex flex-col gap-0.5 px-2 pt-1">
    <button
      type="button"
      class={row}
      data-active={onChat && chat.conversationId === null}
      aria-label="New chat"
      title={collapsed ? "New chat" : undefined}
      onclick={newChat}
    >
      <span class="flex size-5 shrink-0 items-center justify-center"><IconEdit size={18} /></span>
      {#if !collapsed}<span class="truncate">New chat</span>{/if}
    </button>

    {#each work as item (item.href)}{@render navLink(item)}{/each}
  </div>
  <div class="flex flex-col gap-0.5 px-2 pt-3">
    {#each review as item (item.href)}{@render navLink(item)}{/each}
  </div>

  {#if collapsed}
    <div class="mt-auto flex flex-col gap-0.5 px-2 pb-1">
      {#each setup as item (item.href)}{@render navLink(item)}{/each}
    </div>
    <div class="flex flex-col items-center gap-1 px-2 pb-3">
      <Button variant="ghost" size="icon-sm" aria-label="Expand sidebar" onclick={toggle}>
        <IconLayoutSidebar size={18} />
      </Button>
      <span class="flex size-8 items-center justify-center" title={status.label} role="img" aria-label={status.label}>
        <span class="size-2 rounded-full {status.dot}"></span>
      </span>
    </div>
  {:else}
    <div class="mt-4 flex min-h-0 flex-1 flex-col">
      <!-- Search opens in place of the heading, so the list never carries an idle box. -->
      <div class="flex h-8 items-center gap-1 ps-4 pe-2">
        {#if searching}
          <InputGroup size="sm" class="-ms-2 bg-foreground/[0.05] shadow-none hover:bg-foreground/[0.07] hover:shadow-none">
            <InputGroupAddon><IconSearch size={14} /></InputGroupAddon>
            <InputGroupInput
              type="search"
              placeholder="Search chats"
              aria-label="Search chats"
              autofocus
              bind:value={query}
              onkeydown={(e: KeyboardEvent) => {
                if (e.key === "Escape") closeSearch();
              }}
              onblur={() => {
                if (!query.trim()) closeSearch();
              }}
              class="[&::-webkit-search-cancel-button]:appearance-none"
            />
          </InputGroup>
        {:else}
          <h2 class="flex-1 text-xs font-medium text-muted-foreground">Chats</h2>
          {#if chat.conversations.length >= SEARCH_FROM}
            <Button variant="ghost" size="icon-xs" aria-label="Search chats" title="Search chats" onclick={() => (searching = true)}>
              <IconSearch size={14} />
            </Button>
          {/if}
        {/if}
      </div>

      <!-- A direct flex child, so the list shrinks and the footer below can never be pushed out. -->
      <ScrollArea maxHeight="100%" scrollbar="hover" class="mx-2 min-h-0 flex-1">
        <div>
          {#if !chat.listLoaded}
            <div class="flex flex-col gap-1 px-1 pt-1" role="status" aria-label="Loading chats">
              {#each [64, 48, 72, 56] as w (w)}
                <Skeleton class="h-8 rounded-lg" style="width: {w}%" />
              {/each}
            </div>
          {:else if chat.conversations.length === 0}
            <div class="mx-1 mt-1 flex flex-col items-start gap-2 rounded-xl bg-foreground/[0.04] p-3">
              <span class="flex size-7 items-center justify-center rounded-lg bg-background text-muted-foreground dark:bg-card"><IconMessage size={16} /></span>
              <div>
                <p class="text-sm font-medium">No chats yet</p>
                <p class="text-xs text-muted-foreground text-pretty">Everything you ask stays on this computer and lands here.</p>
              </div>
              <Button size="sm" variant="secondary" class="gap-1.5" onclick={newChat}><IconEdit size={14} />Start a chat</Button>
            </div>
          {:else if groups.length === 0}
            <div class="flex flex-col items-start gap-1 px-2 pt-2">
              <p class="text-sm text-muted-foreground">No chats match “{query}”.</p>
              <button type="button" class="rounded text-xs text-primary hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onclick={closeSearch}>Clear search</button>
            </div>
          {:else}
            {#each groups as group (group.label)}
              <section class="pb-2">
                <h3 class="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
                <ul class="flex flex-col gap-0.5">
                  {#each group.items as c (c.id)}
                    <li class="group/chat relative">
                      {#if renamingId === c.id}
                        <Input
                          class="h-8"
                          aria-label="Chat title"
                          bind:value={renameText}
                          autofocus
                          onkeydown={(e) => {
                            if (e.key === "Enter") void commitRename();
                            if (e.key === "Escape") renamingId = null;
                          }}
                          onblur={() => void commitRename()}
                        />
                      {:else}
                        <button
                          type="button"
                          class="{chatRow} pr-9"
                          data-active={onChat && chat.conversationId === c.id}
                          title={c.title}
                          onclick={() => openChat(c.id)}
                        >
                          <HoverMarquee text={c.title} class="flex-1 text-start" />
                        </button>
                        <div
                          class="absolute inset-y-0 right-1 flex items-center opacity-0 transition-opacity duration-100 group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 has-[[data-state=open]]:opacity-100"
                        >
                          <DropdownMenu>
                            <DropdownMenuTrigger>
                              {#snippet child({ props })}
                                <Button {...props} variant="ghost" size="icon-sm" aria-label={`Actions for ${c.title}`}>
                                  <IconDots size={16} />
                                </Button>
                              {/snippet}
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onclick={() => startRename(c.id, c.title)}>Rename</DropdownMenuItem>
                              <DropdownMenuItem onclick={() => askDelete(c.id, c.title)}>Delete</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      {/if}
                    </li>
                  {/each}
                </ul>
              </section>
            {/each}
          {/if}
        </div>
      </ScrollArea>

      <div class="flex shrink-0 flex-col gap-0.5 px-2 pt-2">
        {#each setup as item (item.href)}{@render navLink(item)}{/each}
      </div>
      <div class="flex shrink-0 items-center gap-1 p-2">
        <a
          href="/models"
          class="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg bg-foreground/[0.05] px-3 text-sm outline-none transition-colors duration-100 hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span class="size-2 shrink-0 rounded-full {status.dot}"></span>
          <span class="truncate">{status.label}</span>
        </a>
        <DropdownMenu>
          <DropdownMenuTrigger>
            {#snippet child({ props })}
              <Button {...props} variant="ghost" size="icon-sm" aria-label="App menu">
                <IconDots size={18} />
              </Button>
            {/snippet}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuItem onclick={() => inTauri() && commands.openAppDataDir()}>
              <IconFolderOpen size={16} />Open data folder
            </DropdownMenuItem>
            <DropdownMenuItem onclick={() => inTauri() && openUrl(APP_URL)}>
              <IconWorld size={16} />Website
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onclick={() => inTauri() && exit(0)}>
              <IconPower size={16} />Quit Airlock
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  {/if}
  <!-- The rail: the whole right edge is a click target for collapse and expand. -->
  <button
    type="button"
    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
    title={collapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
    tabindex="-1"
    onclick={toggle}
    class="absolute inset-y-0 right-0 z-10 w-2 outline-none focus-visible:ring-2 focus-visible:ring-ring after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-transparent after:transition-colors after:duration-100 hover:after:bg-foreground/20 cursor-pointer"
  ></button>
</aside>

<DeleteChatDialog bind:open={deleteOpen} id={deleting?.id ?? null} title={deleting?.title ?? "This chat"} />
