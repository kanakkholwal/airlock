<script lang="ts">
  import {
    DownloadCard,
    DownloadCardActions,
    DownloadCardCancel,
    DownloadCardContent,
    DownloadCardDescription,
    DownloadCardFooter,
    DownloadCardHeader,
    DownloadCardMedia,
    DownloadCardProgress,
    DownloadCardStats,
    DownloadCardText,
    DownloadCardTitle,
    type DownloadStep,
  } from "@airlock/ui/components/ui/download-card/index.js";

  // One place that turns Airlock's download state into the Baby UI Download Card, so every
  // download in the app, from an engine to a voice pack, reads the same way.
  let {
    title,
    detail,
    downloaded,
    total,
    bytesPerSecond = 0,
    phase = "downloading",
    oncancel,
    compact = false,
  }: {
    title: string;
    detail?: string;
    downloaded: number;
    total: number;
    bytesPerSecond?: number;
    phase?: "downloading" | "verifying";
    oncancel?: () => void;
    /** Inside a card that already names the file: just the bar and the numbers. */
    compact?: boolean;
  } = $props();

  // Verifying has no measurable progress, so its step has no unit and the bar runs indeterminate.
  const steps: DownloadStep[] = [
    { id: "download", label: "Download", unit: "bytes" },
    { id: "verify", label: "Verify" },
  ];
  const verifying = $derived(phase === "verifying");
</script>

<DownloadCard
  {steps}
  step={verifying ? "verify" : "download"}
  value={verifying ? undefined : downloaded}
  max={verifying ? undefined : total}
  rate={verifying ? undefined : bytesPerSecond}
  variant={compact ? "plain" : "framed"}
>
  <DownloadCardContent>
    {#if !compact}
      <DownloadCardHeader>
        <DownloadCardMedia />
        <DownloadCardText>
          <DownloadCardTitle>{title}</DownloadCardTitle>
          {#if detail}<DownloadCardDescription>{detail}</DownloadCardDescription>{/if}
        </DownloadCardText>
      </DownloadCardHeader>
    {/if}
    <DownloadCardProgress label={title} />
  </DownloadCardContent>
  <DownloadCardFooter>
    <DownloadCardStats />
    {#if oncancel}
      <DownloadCardActions><DownloadCardCancel onCancel={oncancel} /></DownloadCardActions>
    {/if}
  </DownloadCardFooter>
</DownloadCard>
