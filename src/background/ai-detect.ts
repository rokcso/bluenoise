/**
 * The worker half of the AI-flavour detector: cache, one request, and a health
 * check.
 *
 * It lives in the worker for two reasons that matter: the API key never enters
 * the page world, and the host permission is granted to the extension origin, so
 * the content script can ask for a verdict without being able to talk to the
 * endpoint itself.
 *
 * Every branch below ends in a verdict or in "no verdict". None of them ends in a
 * guess: a detector that invents scores when the network fails is worse than one
 * that stays quiet, because the user cannot tell the two apart.
 */

import {
	AI_CACHE_KEY,
	AI_CACHE_TTL_MS,
	AI_MAX_BATCH,
	AI_SECRETS_KEY,
	AI_TEXT_LIMIT,
	AI_TIMEOUT_MS,
	type AiCacheMap,
	type AiJudgeRequest,
	type AiJudgeResponse,
	type AiTestResult,
	type AiVerdict,
	parseAiCacheMap,
	parseAiSecrets,
} from "@/src/contracts/ai";
import { aiCacheKey } from "@/src/domain/ai-cache";
import {
	buildJudgeRequest,
	originPatternFor,
	parseJudgeResponse,
} from "@/src/domain/ai-prompt";
import { scanAiTells, type TellHit } from "@/src/domain/ai-tells";

/** Settings the detector needs; passed in so this module stays storage-thin. */
export interface DetectorSettings {
	aiEndpoint: string;
	aiModel: string;
	/** Whether the post under discussion is sent as context. */
	aiSendParent: boolean;
}

export interface DetectorDeps {
	settings(): Promise<DetectorSettings>;
	now(): number;
	/** Injected so tests never touch the network. */
	fetch(url: string, init: RequestInit): Promise<Response>;
	storage: {
		get(keys: string | string[]): Promise<Record<string, unknown>>;
		set(items: Record<string, unknown>): Promise<void>;
	};
	/**
	 * Whether the extension holds the host permission for an origin.
	 *
	 * Without it the browser applies ordinary CORS rules to a worker fetch, the
	 * preflight fails, and the request never reaches the model. Optional so a test
	 * can leave it out and behave as if the grant exists.
	 */
	hasOrigin?(pattern: string): Promise<boolean>;
}

export interface DetectorVerdicts {
	/** Keyed by candidate id. Absent means "ask again later", not "clean". */
	verdicts: Record<string, AiVerdict>;
	/** Cache hits, so the caller can label them without a second round trip. */
	cached: boolean;
	error?: string;
}

/**
 * Serializes cache writes.
 *
 * Merging into a fresh read narrows the lost-update window to microseconds, but
 * two batches can still both read before either writes. Chaining the
 * read-modify-write makes the merge exclusive, which is the only way "two tabs
 * open" stops meaning "pay twice".
 */
let cacheWriteChain: Promise<void> = Promise.resolve();

function mergeIntoCache(deps: DetectorDeps, fresh: AiCacheMap): Promise<void> {
	const run = async () => {
		const latest = parseAiCacheMap(
			(await deps.storage.get(AI_CACHE_KEY))[AI_CACHE_KEY],
			deps.now(),
		);
		await deps.storage.set({
			[AI_CACHE_KEY]: parseAiCacheMap({ ...latest, ...fresh }, deps.now()),
		});
	};
	// `run` on both paths: a failed write must not wedge every later one.
	cacheWriteChain = cacheWriteChain.then(run, run);
	return cacheWriteChain;
}

/** Read the key once per batch rather than per reply. */
async function readSecret(storage: DetectorDeps["storage"]): Promise<string> {
	const stored = await storage.get(AI_SECRETS_KEY);
	return parseAiSecrets(stored[AI_SECRETS_KEY]).apiKey;
}

/**
 * Whether the request may be made at all.
 *
 * Returns the machine-readable reason when it may not, so both the batch path and
 * the health check say the same thing instead of each inventing a failure.
 */
async function permissionError(
	endpoint: string,
	deps: DetectorDeps,
): Promise<string | null> {
	const pattern = originPatternFor(endpoint);
	if (!pattern) return "bad-endpoint";
	if (!deps.hasOrigin) return null;
	const granted = await deps.hasOrigin(pattern);
	return granted ? null : "no-permission";
}

/** What one round trip produced, with the failure named honestly. */
type JsonResponse =
	| { ok: true; payload: unknown; latencyMs: number }
	| { ok: false; error: string; latencyMs: number };

/**
 * One request, with the time budget covering the body as well as the headers.
 *
 * A cancelled fetch is reported as `timeout`, not as `network`: the two look
 * identical to a user and could not be less alike to fix. Reading the body inside
 * the budget matters too — a gateway can answer 200 immediately and then stall,
 * which the first version of this code allowed to hang indefinitely.
 */
async function requestJson(
	url: string,
	init: RequestInit,
	deps: DetectorDeps,
): Promise<JsonResponse> {
	const startedAt = deps.now();
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
	try {
		const response = await deps.fetch(url, {
			...init,
			signal: controller.signal,
		});
		if (!response.ok) {
			// Drain so the socket is not held open by an unread body.
			await response.body?.cancel().catch(() => {});
			return {
				ok: false,
				error: `http-${response.status}`,
				latencyMs: deps.now() - startedAt,
			};
		}
		let payload: unknown;
		try {
			payload = await response.json();
		} catch {
			return {
				ok: false,
				error: "bad-json",
				latencyMs: deps.now() - startedAt,
			};
		}
		return { ok: true, payload, latencyMs: deps.now() - startedAt };
	} catch (error) {
		const aborted = (error as { name?: string } | null)?.name === "AbortError";
		return {
			ok: false,
			error: aborted ? "timeout" : "network",
			latencyMs: deps.now() - startedAt,
		};
	} finally {
		clearTimeout(timer);
	}
}

/** Local evidence for one reply, computed before the request is built. */
function tellsFor(text: string): TellHit[] {
	return scanAiTells(text);
}

/** Trimmed text as it will be sent, so the cache key matches what was judged. */
function sendable(text: string): string {
	return text.slice(0, AI_TEXT_LIMIT);
}

/**
 * Judge a batch: reuse cached verdicts, make one request, and parse what comes
 * back without inventing anything.
 */
export async function judgeBatch(
	request: AiJudgeRequest,
	deps: DetectorDeps,
): Promise<DetectorVerdicts> {
	const settings = await deps.settings();
	const items = request.items
		.filter((item) => typeof item?.text === "string" && item.text.trim())
		.slice(0, AI_MAX_BATCH);
	if (!items.length) return { verdicts: {}, cached: false };

	const cachedMap = parseAiCacheMap(
		(await deps.storage.get(AI_CACHE_KEY))[AI_CACHE_KEY],
		deps.now(),
	);
	const verdicts: Record<string, AiVerdict> = {};
	const pending: typeof items = [];
	for (const item of items) {
		const entry = cachedMap[aiCacheKey(sendable(item.text), settings.aiModel)];
		if (entry && deps.now() - entry.at <= AI_CACHE_TTL_MS) {
			verdicts[item.id] = { score: entry.score };
		} else {
			pending.push(item);
		}
	}
	if (!pending.length) return { verdicts, cached: true };

	const apiKey = await readSecret(deps.storage);
	if (!apiKey || !settings.aiEndpoint || !settings.aiModel)
		return { verdicts, cached: false, error: "not-configured" };

	const denied = await permissionError(settings.aiEndpoint, deps);
	if (denied) return { verdicts, cached: false, error: denied };

	const probe = buildJudgeRequest({
		endpoint: settings.aiEndpoint,
		model: settings.aiModel,
		apiKey,
		parent: settings.aiSendParent ? request.parent : "",
		items: pending.map((item) => ({
			id: item.id,
			text: sendable(item.text),
			tells: tellsFor(item.text),
		})),
	});

	const round = await requestJson(probe.url, probe.init, deps);
	if (!round.ok) return { verdicts, cached: false, error: round.error };

	const parsed = parseJudgeResponse(
		round.payload,
		pending.map((item) => item.id),
	);
	if (!parsed) return { verdicts, cached: false, error: "unparsable" };

	const fresh: AiCacheMap = {};
	for (const [id, verdict] of Object.entries(parsed)) {
		verdicts[id] = verdict;
		const item = pending.find((candidate) => candidate.id === id);
		if (!item || verdict.score === null) continue;
		fresh[aiCacheKey(sendable(item.text), settings.aiModel)] = {
			score: verdict.score,
			at: deps.now(),
		};
	}

	// Merge into the cache as it is *now*, not as it was before a round trip that
	// can take a minute: two batches can overlap (two X tabs, or one tab plus a
	// connection test), and writing back a stale snapshot erased whichever batch
	// finished first — those replies were then paid for again on the next visit.
	await mergeIntoCache(deps, fresh);

	return { verdicts, cached: false };
}

/**
 * The one sentence the connectivity check sends.
 *
 * Ordinary Chinese, not a canned trick question: the point is to find out whether
 * this endpoint, this model name and this key produce a parseable answer, and a
 * real sentence is the cheapest way to learn that.
 */
const PROBE_TEXT = "这个方案值得再看一遍，细节上还有几处可以推敲。";

/**
 * Check that the configured endpoint answers.
 *
 * Nothing is cached and no verdict is returned: this is a health check, and a
 * cached answer would be able to report "connected" for an endpoint that has
 * since started refusing the key.
 */
export async function testConnection(
	deps: DetectorDeps,
): Promise<AiTestResult> {
	const settings = await deps.settings();
	const apiKey = await readSecret(deps.storage);
	if (!apiKey || !settings.aiEndpoint || !settings.aiModel)
		return { ok: false, error: "not-configured" };

	const denied = await permissionError(settings.aiEndpoint, deps);
	if (denied) return { ok: false, error: denied };

	const probe = buildJudgeRequest({
		endpoint: settings.aiEndpoint,
		model: settings.aiModel,
		apiKey,
		parent: "",
		items: [{ id: "probe", text: PROBE_TEXT, tells: tellsFor(PROBE_TEXT) }],
	});

	const round = await requestJson(probe.url, probe.init, deps);
	if (!round.ok)
		return { ok: false, latencyMs: round.latencyMs, error: round.error };
	const parsed = parseJudgeResponse(round.payload, ["probe"]);
	if (!parsed?.probe)
		return { ok: false, latencyMs: round.latencyMs, error: "unparsable" };
	return { ok: true, latencyMs: round.latencyMs, score: parsed.probe.score };
}

/** Message handler the background entry point registers. */
export function createAiJudgeHandler(deps: DetectorDeps) {
	return async (request: AiJudgeRequest): Promise<AiJudgeResponse> => {
		try {
			const result = await judgeBatch(request, deps);
			return {
				ok: !result.error,
				verdicts: result.verdicts,
				error: result.error,
			};
		} catch (error) {
			return {
				ok: false,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	};
}
