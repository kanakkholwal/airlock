<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";

  // Old links (chat replies, notifications) point here; Activity now opens a run in place.
  onMount(() => void goto(`/runs?run=${encodeURIComponent(page.params.runId ?? "")}`, { replace: true }));
</script>
