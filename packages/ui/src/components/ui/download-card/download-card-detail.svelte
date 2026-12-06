<script lang="ts">
import type { Snippet } from "svelte";
import { cn } from "../../../lib/cn.js";
import { downloadCard } from "./variants";

let { class: classProp, children }: { class?: string; children?: Snippet } = $props();
</script>

<p data-slot="download-card-detail" class={cn(downloadCard().detail(), classProp)}>
	{@render children?.()}
</p>
