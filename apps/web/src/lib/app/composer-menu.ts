import { GlobalIcon, LightbulbIcon, LetterIcon, SunIcon } from "@solar-icons/svelte/linear";

export const IDEAS = [
	{ title: "Morning brief", hint: "Read the sites I follow", text: "Brief me every morning on the sites I follow.", icon: SunIcon },
	{ title: "Summarizer", hint: "Boil text down", text: "Summarize anything I paste into it.", icon: LightbulbIcon },
	{ title: "Email drafts", hint: "Asks before sending", text: "Draft replies to my emails and ask before sending.", icon: LetterIcon },
];

export const TOOLS = [
	{ title: "Browser", hint: "Read web pages", text: "Use the browser to read pages.", icon: GlobalIcon, tone: "bg-sky-600 text-white" },
	{ title: "Writing", hint: "Summarize and draft", text: "Summarize and draft text for me.", icon: LightbulbIcon, tone: "bg-emerald-600 text-white" },
];
