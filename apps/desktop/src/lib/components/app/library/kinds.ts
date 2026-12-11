import IconFileText from "@tabler/icons-svelte-runes/icons/file-text";
import IconFolders from "@tabler/icons-svelte-runes/icons/folders";
import IconMicrophone from "@tabler/icons-svelte-runes/icons/microphone";
import IconNotes from "@tabler/icons-svelte-runes/icons/notes";
import IconListDetails from "@tabler/icons-svelte-runes/icons/list-details";
import type { Kind } from "#lib/library.svelte.js";

export const KINDS: { value: Kind; label: string }[] = [
  { value: "", label: "All" },
  { value: "recording", label: "Recordings" },
  { value: "transcript", label: "Files" },
  { value: "note", label: "Notes" },
  { value: "summary", label: "Summaries" },
];

const ICONS = { recording: IconMicrophone, transcript: IconFileText, note: IconNotes, summary: IconListDetails } as const;
const NAMES: Record<string, string> = { recording: "Recording", transcript: "File transcript", note: "Note", summary: "Summary" };

export const kindIcon = (kind: string) => ICONS[kind as keyof typeof ICONS] ?? IconFolders;
export const kindName = (kind: string) => NAMES[kind] ?? "Item";
