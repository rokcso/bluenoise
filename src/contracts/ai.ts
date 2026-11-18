/**
 * Contract for the AI-flavour detector.
 *
 * One question, one provider. The question is narrow on purpose — "does this
 * read as machine-written?" — because the version this replaces asked a model
 * two different things (is this noise, is this machine prose) and shared one
 * threshold between them, so neither answer meant anything precise.
 *
 * Everything the worker needs to talk to a model lives here: the request and
 * response shapes, the limits that keep a batch cheap, and the storage keys.
 * The key itself is never part of a settings object, so it cannot reach a rules
 * export or the synced profile.
 */

/** API key for the user's endpoint. `storage.local` only. */
export const AI_SECRETS_KEY = "ai-detect-secrets";
/** Verdicts, keyed by text fingerprint + model + rubric version. */
export const AI_CACHE_KEY = "ai-detect-cache";

/** Verdicts older than this are re-asked rather than trusted forever. */
export const AI_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Upper bound on stored verdicts, so `storage.local` cannot grow without end. */
export const AI_CACHE_MAX_ENTRIES = 2000;

/** Replies per request. Enough to amortise the prompt, few enough to stay cheap. */
export const AI_MAX_BATCH = 20;
/** Per-reply character budget; long posts add cost, not signal. */
export const AI_TEXT_LIMIT = 400;
/** Budget for the post under discussion, the context a single reply lacks. */
export const AI_PARENT_LIMIT = 800;
/**
 * How long one request may take, headers and body together.
 *
 * The first version allowed 15 s, which a gateway plus a model answering about
 * twenty replies routinely exceeds — every request died as a cancelled fetch and
 * the interface reported it as an unreachable endpoint.
 */
export const AI_TIMEOUT_MS = 60_000;

/** How eager the detector is. Mapped to a score, so the numbers stay in one place. */
export type AiSensitivity = "strict" | "standard" | "loose";

/**
 * Score (0-100) at or above which a reply counts as machine-written.
 *
 * The version this replaces used a single 90 for everything, which meant only
 * the most obvious cases ever qualified — the reason the feature felt dead.
 * Standard sits at 70: "probably machine-written" rather than "certainly".
 */
export const AI_THRESHOLDS: Record<AiSensitivity, number> = {
	strict: 80,
	standard: 70,
	loose: 55,
};

/**
 * Below this weighted length nothing is sent to a model.
 *
 * Deliberately low: "确实" and "哈哈" carry no style to judge, but a nine-character
 * machine-written reply does, and gating on the local tells instead meant those
 * never reached the model at all. Weighted, because X counts a CJK character as
 * two, so 8 is about four Chinese characters.
 */
export const AI_MIN_SIGNAL_WEIGHTED = 8;

/** One reply on its way to the model. No handle: the author is not the question. */
export interface AiCandidate {
	/** Page-scoped id; the model echoes it back. */
	id: string;
	text: string;
}

/** What the model said about one reply. */
export interface AiVerdict {
	/** 0-100, or null when the model declined to judge. */
	score: number | null;
	/** Tell ids it confirmed, for the label's explanation. */
	tells?: string[];
}

export interface AiJudgeRequest {
	type: "BLUENOISE_AI_JUDGE";
	/** Post under discussion, or "" when the page has none. */
	parent: string;
	items: AiCandidate[];
}

export interface AiJudgeResponse {
	ok: boolean;
	/** Keyed by candidate id. Missing ids were skipped, not filtered. */
	verdicts?: Record<string, AiVerdict>;
	/** Machine-readable reason when `ok` is false. */
	error?: string;
}

/**
 * What a connectivity check found.
 *
 * This exists because the alternative is a switch whose state the user cannot
 * verify: without it, a wrong key and a working detector look identical until a
 * reply happens to be judged.
 */
export interface AiTestResult {
	ok: boolean;
	/** Round trip in ms, when a response arrived at all. */
	latencyMs?: number;
	/** The score the model gave the probe, when the answer parsed. */
	score?: number | null;
	/** Machine-readable failure: not-configured, network, http-401, unparsable. */
	error?: string;
}

/** The stored key. One endpoint, so one credential. */
export interface AiSecrets {
	apiKey: string;
}

export interface AiCacheEntry {
	/** 0-100. */
	score: number;
	tells: string[];
	at: number;
}

export type AiCacheMap = Record<string, AiCacheEntry>;

export function parseAiSecrets(value: unknown): AiSecrets {
	const stored = value as Partial<AiSecrets> | undefined;
	const apiKey = typeof stored?.apiKey === "string" ? stored.apiKey.trim() : "";
	return { apiKey };
}

export function isAiCacheEntry(value: unknown): value is AiCacheEntry {
	const entry = value as Partial<AiCacheEntry> | undefined;
	return (
		typeof entry?.score === "number" &&
		Number.isFinite(entry.score) &&
		entry.score >= 0 &&
		entry.score <= 100 &&
		typeof entry.at === "number" &&
		Array.isArray(entry.tells)
	);
}

/** Drop junk and expired entries; keep the map bounded. */
export function parseAiCacheMap(value: unknown, now = Date.now()): AiCacheMap {
	if (!value || typeof value !== "object") return {};
	const cache: AiCacheMap = {};
	for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
		if (!isAiCacheEntry(entry)) continue;
		if (now - entry.at > AI_CACHE_TTL_MS) continue;
		cache[key] = {
			score: entry.score,
			tells: entry.tells.filter(
				(tell): tell is string => typeof tell === "string",
			),
			at: entry.at,
		};
	}
	const keys = Object.keys(cache);
	if (keys.length <= AI_CACHE_MAX_ENTRIES) return cache;
	const keep = keys
		.sort((a, b) => (cache[b]?.at ?? 0) - (cache[a]?.at ?? 0))
		.slice(0, AI_CACHE_MAX_ENTRIES);
	const capped: AiCacheMap = {};
	for (const key of keep) {
		const entry = cache[key];
		if (entry) capped[key] = entry;
	}
	return capped;
}
