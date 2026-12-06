<script lang="ts">
  import { Button } from "@airlock/ui/components/ui/button/index.js";
  import { HamburgerMenuIcon } from "@solar-icons/svelte/linear";
  import type { Snippet } from "svelte";
  import { shell } from "./shell.svelte";

  let { children }: { children?: Snippet } = $props();
</script>

<!-- Below the desktop breakpoint the sidebar lives in a sheet; this bar is what opens it. -->
<div class="flex items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-1 md:hidden">
  <Button type="button" variant="ghost" size="icon" aria-label="Open agents" onclick={() => (shell.menu = true)}><HamburgerMenuIcon size={20} /></Button>
  {@render children?.()}
</div>
