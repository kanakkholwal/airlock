<script lang="ts">
import type { ComponentProps } from "svelte";
import DropdownMenu from "#lib/components/ui/dropdown-menu/dropdown-menu.svelte";

let { open = $bindable(false), ...rest }: ComponentProps<typeof DropdownMenu> = $props();
</script>

<DropdownMenu bind:open {...rest} />
