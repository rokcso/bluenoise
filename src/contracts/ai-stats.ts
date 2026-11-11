/**
 * Rolling counters for the AI passes, kept so the settings page can answer
 * "is this doing anything?" without asking the user to open DevTools.
 *
 * Written by the worker (which sees every request), read by the options page.
 * Local only: this is diagnostics, and it describes the user's own browsing.
 */

/** Storage key for the counters. */
export const AI_STATS_KEY = "ai-stats";

export interface AiStats {
	/** Local day the counters belong to, as YYYY-MM-DD. */
	day: string;
	/** Requests that left the browser today. */
	requests: number;
	/** Replies they covered. */
	replies: number;
	/** Verdicts at or above the gate. */
	filtered: number;
	/** Verdicts below the gate — the number that explains "it ran but did nothing". */
	belowThreshold: number;
	/** Last verdict, so the panel can show a concrete recent example. */
	last?: {
		at: number;
		probability: number;
		/** Which pass answered: "jev", "llm", or both joined with "+". */
		channel: string;
	};
}

/** Local calendar day, matching what a person means by "today". */
export function localDay(now: number): string {
	const date = new Date(now);
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${month}-${day}`;
}

export function emptyStats(now: number): AiStats {
	return {
		day: localDay(now),
		requests: 0,
		replies: 0,
		filtered: 0,
		belowThreshold: 0,
	};
}

/**
 * Read the counters, rolling them over when the day changed. A stale day is not
 * merged: "yesterday 400 requests" says nothing about today.
 */
export function parseAiStats(value: unknown, now: number): AiStats {
	const stored = value as Partial<AiStats> | undefined;
	if (!stored || typeof stored !== "object") return emptyStats(now);
	if (stored.day !== localDay(now)) return emptyStats(now);
	const num = (input: unknown): number =>
		typeof input === "number" && Number.isFinite(input) && input > 0
			? Math.floor(input)
			: 0;
	const last = stored.last;
	return {
		day: stored.day,
		requests: num(stored.requests),
		replies: num(stored.replies),
		filtered: num(stored.filtered),
		belowThreshold: num(stored.belowThreshold),
		...(last &&
		typeof last.at === "number" &&
		typeof last.probability === "number" &&
		typeof last.channel === "string"
			? {
					last: {
						at: last.at,
						probability: Math.min(1, Math.max(0, last.probability)),
						channel: last.channel,
					},
				}
			: {}),
	};
}

/** Fold one request into the counters. */
export function recordAiRequest(
	stats: AiStats,
	now: number,
	input: {
		replies: number;
		filtered: number;
		belowThreshold: number;
		last?: { probability: number; channel: string };
	},
): AiStats {
	const base = stats.day === localDay(now) ? stats : emptyStats(now);
	return {
		...base,
		requests: base.requests + 1,
		replies: base.replies + Math.max(0, input.replies),
		filtered: base.filtered + Math.max(0, input.filtered),
		belowThreshold: base.belowThreshold + Math.max(0, input.belowThreshold),
		...(input.last
			? {
					last: {
						at: now,
						probability: Math.min(1, Math.max(0, input.last.probability)),
						channel: input.last.channel,
					},
				}
			: base.last
				? { last: base.last }
				: {}),
	};
}
