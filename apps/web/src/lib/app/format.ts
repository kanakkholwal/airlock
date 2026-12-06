/** "daily-briefing" becomes "Daily briefing". */
export function titleOf(name: string): string {
	const spaced = name.replace(/[-_]+/g, " ").trim();
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function initials(name: string): string {
	const letters = name
		.split(/[-_\s]+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part.charAt(0).toUpperCase());
	return letters.join("") || "?";
}

/** The few cron shapes the builder writes, in words. Anything else reads as plain "Scheduled". */
export function scheduleLabel(cron: string | undefined): string | null {
	if (!cron) return null;
	const daily = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron.trim());
	if (!daily) return "Scheduled";
	const hour = Number(daily[2]);
	const minute = daily[1]?.padStart(2, "0");
	const suffix = hour >= 12 ? "pm" : "am";
	return `Daily at ${hour % 12 || 12}:${minute} ${suffix}`;
}

export function preview(agent: { lastMessage: string | null; description?: string; instructions: string }): string {
	return agent.lastMessage ?? agent.description ?? agent.instructions;
}

/** Time of day today, "Yesterday", a weekday this week, otherwise a short date. Browser only (needs the local zone). */
export function when(iso: string | null, now = new Date()): string {
	if (!iso) return "";
	const date = new Date(iso);
	const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
	if (days <= 0) return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
	if (days === 1) return "Yesterday";
	if (days < 7) return new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date);
	return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(date);
}
