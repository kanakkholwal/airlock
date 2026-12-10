const FIELD = /^[\dA-Za-z*,/-]+$/;

/** Most often a scheduled agent may run. Bounds cost: each run can spend up to its budget. */
const MIN_INTERVAL_MINUTES = 15;

/**
 * Why a cron cannot be used, or null. Five fields, UTC. Only the minute field is checked for
 * frequency: `*`, ranges, short steps and long lists all fire more often than the minimum.
 */
export function cronIssue(cron: string): string | null {
	const fields = cron.trim().split(/\s+/);
	if (fields.length !== 5 || !fields.every((f) => FIELD.test(f))) {
		return 'A schedule is five cron fields in UTC, like "0 7 * * *" for 07:00 every day.';
	}
	const minute = fields[0] ?? "";
	const step = minute.match(/^\*\/(\d+)$/);
	const tooOften =
		minute === "*" ||
		minute.includes("-") ||
		(step !== null && Number(step[1]) < MIN_INTERVAL_MINUTES) ||
		minute.split(",").length > 60 / MIN_INTERVAL_MINUTES;
	return tooOften ? `A scheduled agent can run at most every ${MIN_INTERVAL_MINUTES} minutes.` : null;
}
