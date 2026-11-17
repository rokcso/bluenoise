/**
 * The worker half of the AI-flavour detector: cache, quota, and one request.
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
	AI_QUOTA_KEY,
	AI_SECRETS_KEY,
	AI_SESSION_MAX_REQUESTS,
	AI_TEXT_LIMIT,
	AI_TIMEOUT_MS,
	type AiCacheMap,
	type AiJudgeRequest,
	type AiJudgeResponse,
	type AiVerdict,
	parseAiCacheMap,
	parseAiQuota,
	parseAiSecrets,
} from "@/src/contracts/ai";
import { aiCacheKey } from "@/src/domain/ai-cache";
import { buildJudgeRequest, parseJudgeResponse } from "@/src/domain/ai-prompt";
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
}

export interface DetectorVerdicts {
	/** Keyed by candidate id. Absent means "ask again later", not "clean". */
	verdicts: Record<string, AiVerdict>;
	/** Cache hits, so the caller can label them without a second round trip. */
	cached: boolean;
	error?: string;
}

/** Read the key and quota once per batch rather than per reply. */
async function readSecret(storage: DetectorDeps["storage"]): Promise<string> {
	const stored = await storage.get(AI_SECRETS_KEY);
	return parseAiSecrets(stored[AI_SECRETS_KEY]).apiKey;
}

async function spendQuota(
	storage: DetectorDeps["storage"],
): Promise<{ allowed: boolean; used: number }> {
	const stored = await storage.get(AI_QUOTA_KEY);
	const { count } = parseAiQuota(stored[AI_QUOTA_KEY]);
	if (count >= AI_SESSION_MAX_REQUESTS) return { allowed: false, used: count };
	const next = count + 1;
	await storage.set({ [AI_QUOTA_KEY]: { count: next } });
	return { allowed: true, used: next };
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
 * Judge a batch: reuse cached verdicts, refuse to spend past the session limit,
 * and parse what comes back without inventing anything.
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
			verdicts[item.id] = { score: entry.score, tells: entry.tells };
		} else {
			pending.push(item);
		}
	}
	if (!pending.length) return { verdicts, cached: true };

	const apiKey = await readSecret(deps.storage);
	if (!apiKey || !settings.aiEndpoint || !settings.aiModel)
		return { verdicts, cached: false, error: "not-configured" };

	const quota = await spendQuota(deps.storage);
	if (!quota.allowed)
		return {
			verdicts,
			cached: false,
			error: `quota-${AI_SESSION_MAX_REQUESTS}`,
		};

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

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
	let response: Response;
	try {
		response = await deps.fetch(probe.url, {
			...probe.init,
			signal: controller.signal,
		});
	} catch {
		// A dead endpoint must not read as "these replies are fine": the caller
		// labels from local evidence and asks again next scan.
		return { verdicts, cached: false, error: "network" };
	} finally {
		clearTimeout(timer);
	}

	if (!response.ok) {
		// 429 and 5xx deserve another scan; an auth failure needs the user.
		return {
			verdicts,
			cached: false,
			error: `http-${response.status}`,
		};
	}

	let payload: unknown;
	try {
		payload = await response.json();
	} catch {
		return { verdicts, cached: false, error: "bad-json" };
	}

	const parsed = parseJudgeResponse(
		payload,
		pending.map((item) => item.id),
	);
	if (!parsed) return { verdicts, cached: false, error: "unparsable" };

	const nextCache: AiCacheMap = { ...cachedMap };
	for (const [id, verdict] of Object.entries(parsed)) {
		verdicts[id] = verdict;
		const item = pending.find((candidate) => candidate.id === id);
		if (!item || verdict.score === null) continue;
		nextCache[aiCacheKey(sendable(item.text), settings.aiModel)] = {
			score: verdict.score,
			tells: verdict.tells ?? [],
			at: deps.now(),
		};
	}
	await deps.storage.set({
		[AI_CACHE_KEY]: parseAiCacheMap(nextCache, deps.now()),
	});

	return { verdicts, cached: false };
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
