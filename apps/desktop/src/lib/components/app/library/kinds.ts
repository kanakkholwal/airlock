import { DocumentTextIcon, FolderWithFilesIcon, MicrophoneIcon, NotesIcon, TextFieldIcon } from "@solar-icons/svelte/linear";
import type { Kind } from "#lib/library.svelte.js";

export const KINDS: { value: Kind; label: string }[] = [
  { value: "", label: "All" },
  { value: "recording", label: "Recordings" },
  { value: "transcript", label: "Files" },
  { value: "note", label: "Notes" },
  { value: "summary", label: "Summaries" },
];

const ICONS = { recording: MicrophoneIcon, transcript: DocumentTextIcon, note: NotesIcon, summary: TextFieldIcon } as const;
const NAMES: Record<string, string> = { recording: "Recording", transcript: "File transcript", note: "Note", summary: "Summary" };

export const kindIcon = (kind: string) => ICONS[kind as keyof typeof ICONS] ?? FolderWithFilesIcon;
export const kindName = (kind: string) => NAMES[kind] ?? "Item";
