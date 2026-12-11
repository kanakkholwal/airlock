import IconWorld from "@tabler/icons-svelte-runes/icons/world";
import IconBulb from "@tabler/icons-svelte-runes/icons/bulb";
import IconMail from "@tabler/icons-svelte-runes/icons/mail";
import IconSun from "@tabler/icons-svelte-runes/icons/sun";

export const IDEAS = [
	{ title: "Morning brief", hint: "Read the sites I follow", text: "Brief me every morning on the sites I follow.", icon: IconSun },
	{ title: "Summarizer", hint: "Boil text down", text: "Summarize anything I paste into it.", icon: IconBulb },
	{ title: "Email drafts", hint: "Asks before sending", text: "Draft replies to my emails and ask before sending.", icon: IconMail },
];

export const TOOLS = [
	{ title: "Browser", hint: "Read web pages", text: "Use the browser to read pages.", icon: IconWorld, tone: "bg-sky-600 text-white" },
	{ title: "Writing", hint: "Summarize and draft", text: "Summarize and draft text for me.", icon: IconBulb, tone: "bg-emerald-600 text-white" },
];
