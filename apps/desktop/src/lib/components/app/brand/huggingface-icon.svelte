<script lang="ts">
  import { BRANDS } from "#lib/brands.js";
  import BrandLogo from "./brand-logo.svelte";

  // Fits the `icon` prop of SettingsGroup and SettingRow, which pass only a size.
  let { size = 16, class: className = "" }: { size?: number | string; class?: string } = $props();
</script>

<BrandLogo brand={BRANDS.huggingface} {size} class={className} />
