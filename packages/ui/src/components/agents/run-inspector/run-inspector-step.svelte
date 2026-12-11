<script lang="ts">
import IconAlertTriangle from "@tabler/icons-svelte-runes/icons/alert-triangle";
import IconFolderOpen from "@tabler/icons-svelte-runes/icons/folder-open";
import IconWorld from "@tabler/icons-svelte-runes/icons/world";
import IconHeartHandshake from "@tabler/icons-svelte-runes/icons/heart-handshake";
import IconMail from "@tabler/icons-svelte-runes/icons/mail";
import IconSearch from "@tabler/icons-svelte-runes/icons/search";
import IconNotebook from "@tabler/icons-svelte-runes/icons/notebook";
import IconPencil from "@tabler/icons-svelte-runes/icons/pencil";
import IconSettings from "@tabler/icons-svelte-runes/icons/settings";
import IconShieldExclamation from "@tabler/icons-svelte-runes/icons/shield-exclamation";
import IconUsersGroup from "@tabler/icons-svelte-runes/icons/users-group";
import {
	ApprovalGate,
	ApprovalGateActions,
	ApprovalGateArgs,
	ApprovalGateBody,
	ApprovalGateHeader,
	ApprovalGateReceipt,
	type ApprovalArgs,
	type ApprovalStatus,
	ApprovalGateSummary,
	ApprovalGateTitle,
} from "../approval-gate/index.js";
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle } from "../../ui/code-block/index.js";
import { FileDiff } from "../../ui/file-diff/index.js";
import { TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "../trace/index.js";
import { diffLines, duration, host, prettyArgs, stepTitle } from "./format";
import type { Step, StepKind } from "./types";

let {
	step,
	live = false,
	onDecide,
}: {
	step: Step;
	live?: boolean;
	/** Answers the step's approval; resolves once the backend has acted. */
	onDecide?: (approvalId: string, approve: boolean) => Promise<void>;
} = $props();

const ICONS: Record<StepKind, typeof IconWorld> = {
	searched: IconSearch,
	read: IconWorld,
	opened: IconFolderOpen,
	changed: IconPencil,
	sent: IconMail,
	delegated: IconUsersGroup,
	used: IconSettings,
	asked: IconHeartHandshake,
	blocked: IconShieldExclamation,
};
const RESOLUTION = { approved: "You approved it", rejected: "You declined it", expired: "Nobody answered in time" } as const;

const failed = $derived(step.ok === false || step.kind === "blocked");
// A tool call with no end yet is still running, but only while the run itself is live.
const status = $derived(failed ? "error" : step.ok === undefined && live && step.kind !== "asked" ? "running" : undefined);
const Icon = $derived(failed && step.kind !== "blocked" ? IconAlertTriangle : ICONS[step.kind]);
const detail = $derived(
	[step.kind === "asked" ? (step.resolution ? RESOLUTION[step.resolution] : "Waiting for your answer") : step.tool, duration(step.ms)]
		.filter(Boolean)
		.join(" · "),
);
const hasBody = $derived(Boolean(step.args || step.preview || step.card));

// An unanswered request gets the Approval Gate instead of a collapsed detail.
const awaiting = $derived(step.kind === "asked" && !step.resolution && Boolean(step.approvalId && onDecide));
let decided = $state<ApprovalStatus>("pending");
let busy = $state(false);
const args = $derived<ApprovalArgs>(
	step.request && typeof step.request === "object" && !Array.isArray(step.request) ? (step.request as ApprovalArgs) : { value: (step.request ?? null) as ApprovalArgs[string] },
);

async function decide(approve: boolean) {
	if (!step.approvalId || !onDecide) return;
	busy = true;
	try {
		await onDecide(step.approvalId, approve);
		decided = approve ? "approved" : "denied";
	} finally {
		busy = false;
	}
}
</script>

{#snippet line()}
	<TraceLine {status}>
		<TraceIcon><Icon size={16} /></TraceIcon>
		<TraceTitle>{stepTitle(step)}</TraceTitle>
		<TraceDescription>{detail}</TraceDescription>
	</TraceLine>
{/snippet}

{#if awaiting}
	{@render line()}
	<div class="py-2">
		<ApprovalGate
			variant="card"
			status={decided}
			now={Date.now()}
			{busy}
			request={{ tool: step.tool, title: `Use ${step.tool}`, summary: "The agent stopped here and is waiting for your answer. Check the inputs below.", args, risk: "medium" }}
		>
			<ApprovalGateReceipt />
			<ApprovalGateBody>
				<ApprovalGateHeader />
				<ApprovalGateTitle headingLevel={4} />
				<ApprovalGateSummary />
				<ApprovalGateArgs />
				<ApprovalGateActions onApprove={() => decide(true)} onDeny={() => decide(false)} />
			</ApprovalGateBody>
		</ApprovalGate>
	</div>
{:else if hasBody}
	<TraceCollapsible>
		<TraceCollapsibleTrigger>{@render line()}</TraceCollapsibleTrigger>
		<TraceCollapsibleContent>
			<div class="flex flex-col gap-2 py-2">
				{#if step.card?.kind === "search"}
					<ul class="flex flex-col gap-1 text-sm">
						{#each step.card.results as r (r.url)}
							<li class="truncate">
								<a class="text-foreground underline-offset-4 hover:underline" href={r.url} target="_blank" rel="noreferrer">{r.title}</a>
								<span class="text-muted-foreground"> · {host(r.url)}</span>
							</li>
						{/each}
					</ul>
				{:else if step.card?.kind === "page"}
					<p class="truncate text-sm">
						<a class="underline-offset-4 hover:underline" href={step.card.url} target="_blank" rel="noreferrer">{step.card.title ?? step.card.url}</a>
						<span class="text-muted-foreground"> · {step.card.chars.toLocaleString()} characters</span>
					</p>
				{:else if step.card?.kind === "pages"}
					<ul class="flex flex-col gap-0.5 text-sm text-muted-foreground">
						{#each step.card.urls.slice(0, 8) as url (url)}<li class="truncate">{url}</li>{/each}
						{#if step.card.urls.length > 8}<li>and {step.card.urls.length - 8} more</li>{/if}
					</ul>
				{:else if step.card?.kind === "message"}
					<p class="text-sm"><span class="text-muted-foreground">To</span> {step.card.to} · {step.card.subject}</p>
				{:else if step.card?.kind === "note"}
					<p class="flex items-start gap-2 text-sm"><IconNotebook size={16} class="mt-0.5 shrink-0 text-muted-foreground" />{step.card.text}</p>
				{:else if step.card?.kind === "diff"}
					<FileDiff filename={step.card.path} lines={diffLines(step.card.patch)} />
				{/if}
				{#if step.args}
					<CodeBlock size="sm">
						<CodeBlockHeader>
							<CodeBlockTitle>Input</CodeBlockTitle>
							<CodeBlockCopyButton value={step.args} />
						</CodeBlockHeader>
						<CodeBlockContent code={prettyArgs(step.args)} wrap />
					</CodeBlock>
				{/if}
				{#if step.preview && !step.card}
					<CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
						<CodeBlockHeader><CodeBlockTitle>{failed ? "Error" : "Output"}</CodeBlockTitle></CodeBlockHeader>
						<CodeBlockContent code={step.preview} wrap />
					</CodeBlock>
				{/if}
			</div>
		</TraceCollapsibleContent>
	</TraceCollapsible>
{:else}
	{@render line()}
{/if}
