<script lang="ts">
import type { ComponentProps } from "svelte";
import ComposerChip from "./composer-chip.svelte";

let props: ComponentProps<typeof ComposerChip> = $props();
</script>

<!-- The mode chip, such as permissions; render it through a DropdownMenuTrigger child. -->
<ComposerChip data-composer="mode" menu {...props} />
