<script lang="ts">
import type { ComponentProps } from "svelte";
import Badge from "@airlock/ui/components/ui/badge/badge.svelte";
import { cn } from "@airlock/ui/lib/cn.js";
import { orbitHeroState } from "./context";

let { class: classProp, ...rest }: ComponentProps<typeof Badge> = $props();
const hero = orbitHeroState();
</script>

<!-- The pill above the headline. -->
<Badge variant="outline" {...rest} class={cn(hero.styles.badge(), classProp)} />
