<script lang="ts">
import type { ComponentProps } from "svelte";
import DropdownMenuSeparator from "../../ui/dropdown-menu/dropdown-menu-separator.svelte";

let props: ComponentProps<typeof DropdownMenuSeparator> = $props();
</script>

<DropdownMenuSeparator {...props} />
