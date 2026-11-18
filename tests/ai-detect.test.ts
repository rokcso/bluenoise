/**
 * The worker side of the detector, with `fetch` injected.
 *
 * What matters here is not the happy path but every way a model endpoint can
 * misbehave: no key, auth failure, a rate limit, a timeout, prose instead of
 * JSON, a score on the wrong scale. Each of them must end in "no verdict", so the
 * content script keeps showing only what it can actually defend.
 */

import { describe, expect, it, vi } from "vitest";
import {
	type DetectorSettings,
	judgeBatch,
	testConnection,
} from "@/src/background/ai-detect";
import {
	AI_CACHE_KEY,
	AI_SECRETS_KEY,
	AI_TIMEOUT_MS,
} from "@/src/contracts/ai";
import { aiCacheKey } from "@/src/domain/ai-cache";

const NOW = Date.UTC(2026, 0, 15, 6, 0, 0);

const SETTINGS: DetectorSettings = {
	aiEndpoint: "https://api.example.com/v1",
	aiModel: "test-model",
	aiSendParent: true,
};

function storageOf(seed: Record<string, unknown> = {}) {
	const state: Record<string, unknown> = { ...seed };
	return {
		state,
		writes: [] as Record<string, unknown>[],
		get: (keys: string | string[]) =>
			Promise.resolve(
				Object.fromEntries(
					(Array.isArray(keys) ? keys : [keys])
						.filter((key) => key in state)
						.map((key) => [key, state[key]]),
				),
			),
		set: (items: Record<string, unknown>) => {
			Object.assign(state, items);
			return Promise.resolve();
		},
	};
}

function setup(
	options: {
		settings?: Partial<DetectorSettings>;
		seed?: Record<string, unknown>;
		response?: () => Promise<Response>;
	} = {},
) {
	const storage = storageOf({
		[AI_SECRETS_KEY]: { apiKey: "sk-test" },
		...(options.seed ?? {}),
	});
	/**
	 * Answer whatever ids were asked about, the way a model echoes them back.
	 * A fixed id here would make every request look unparsable.
	 */
	const answerAll = (_url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body)) as {
			messages: { role: string; content: string }[];
		};
		const asked = JSON.parse(body.messages[1]?.content ?? "{}") as {
			replies?: { id: string }[];
		};
		const verdicts = (asked.replies ?? []).map((reply) => ({
			id: reply.id,
			score: 88,
			tells: ["contrast"],
		}));
		return Promise.resolve(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: JSON.stringify({ verdicts }) } }],
				}),
				{ status: 200 },
			),
		);
	};
	const fetchMock = vi.fn(options.response ?? answerAll);
	return {
		storage,
		fetchMock,
		deps: {
			settings: () =>
				Promise.resolve({ ...SETTINGS, ...(options.settings ?? {}) }),
			now: () => NOW,
			fetch: fetchMock as unknown as typeof fetch,
			storage,
		},
	};
}

const request = (text = "不是效率而是信任") => ({
	type: "BLUENOISE_AI_JUDGE" as const,
	parent: "原帖",
	items: [{ id: "r1", text }],
});

describe("worker detection", () => {
	it("returns the model's verdict and caches it", async () => {
		const { deps, storage } = setup();
		const result = await judgeBatch(request(), deps);

		expect(result.verdicts.r1?.score).toBe(88);
		const cache = storage.state[AI_CACHE_KEY] as Record<string, unknown>;
		expect(Object.keys(cache)).toEqual([
			aiCacheKey("不是效率而是信任", "test-model"),
		]);
	});

	it("does not pay twice for the same text", async () => {
		const { deps, fetchMock } = setup();
		await judgeBatch(request(), deps);
		const second = await judgeBatch(request(), deps);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(second.cached).toBe(true);
		expect(second.verdicts.r1?.score).toBe(88);
	});

	it("keeps the verdicts of a batch that finished while another was in flight", async () => {
		// The write used a snapshot read before a round trip that can take a minute,
		// so the later write erased the earlier batch — those replies were then paid
		// for again on the next visit.
		const { deps, storage, fetchMock } = setup();
		const first = judgeBatch(
			{
				type: "BLUENOISE_AI_JUDGE",
				parent: "",
				items: [{ id: "a", text: "第一批需要判断的回复内容" }],
			},
			deps,
		);
		const second = judgeBatch(
			{
				type: "BLUENOISE_AI_JUDGE",
				parent: "",
				items: [{ id: "b", text: "第二批需要判断的回复内容" }],
			},
			deps,
		);
		await Promise.all([first, second]);

		const cache = storage.state[AI_CACHE_KEY] as Record<string, unknown>;
		expect(Object.keys(cache)).toHaveLength(2);
		expect(fetchMock).toHaveBeenCalledTimes(2);

		// Both must now be served from cache.
		await judgeBatch(
			{
				type: "BLUENOISE_AI_JUDGE",
				parent: "",
				items: [{ id: "c", text: "第一批需要判断的回复内容" }],
			},
			deps,
		);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("never sends anything without a key", async () => {
		const { deps, fetchMock } = setup({ seed: { [AI_SECRETS_KEY]: {} } });
		const result = await judgeBatch(request(), deps);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result.error).toBe("not-configured");
		expect(result.verdicts).toEqual({});
	});

	it("reports an auth failure so the user can fix the key", async () => {
		const { deps } = setup({
			response: () => Promise.resolve(new Response("nope", { status: 401 })),
		});
		expect((await judgeBatch(request(), deps)).error).toBe("http-401");
	});

	it("reports a rate limit without pretending to know the answer", async () => {
		const { deps } = setup({
			response: () =>
				Promise.resolve(new Response("slow down", { status: 429 })),
		});
		const result = await judgeBatch(request(), deps);
		expect(result.error).toBe("http-429");
		expect(result.verdicts).toEqual({});
	});

	it("survives a dead network", async () => {
		const { deps } = setup({
			response: () => Promise.reject(new Error("ECONNREFUSED")),
		});
		expect((await judgeBatch(request(), deps)).error).toBe("network");
	});

	it("refuses prose instead of JSON", async () => {
		const { deps } = setup({
			response: () =>
				Promise.resolve(
					new Response(
						JSON.stringify({
							choices: [{ message: { content: "These look fine to me!" } }],
						}),
						{ status: 200 },
					),
				),
		});
		const result = await judgeBatch(request(), deps);
		expect(result.error).toBe("unparsable");
		expect(result.verdicts).toEqual({});
	});

	it("caches nothing when the model abstained", async () => {
		const { deps, storage } = setup({
			response: () =>
				Promise.resolve(
					new Response(
						JSON.stringify({
							choices: [
								{
									message: {
										content: JSON.stringify({
											verdicts: [{ id: "r1", abstain: true }],
										}),
									},
								},
							],
						}),
						{ status: 200 },
					),
				),
		});
		const result = await judgeBatch(request(), deps);

		expect(result.verdicts.r1).toEqual({ score: null });
		// An abstention is not an opinion worth reusing: the next scan may carry
		// more context.
		expect(storage.state[AI_CACHE_KEY]).toEqual({});
	});

	it("omits the parent post when the user turned that off", async () => {
		const { deps, fetchMock } = setup({ settings: { aiSendParent: false } });
		await judgeBatch(request(), deps);

		const call = fetchMock.mock.calls.at(0) as
			| [string, RequestInit]
			| undefined;
		const body = String(call?.[1].body ?? "");
		expect(JSON.parse(body).messages[1].content).not.toContain("原帖");
	});

	it("keeps the key out of the stored cache", async () => {
		const { deps, storage } = setup();
		await judgeBatch(request(), deps);
		expect(JSON.stringify(storage.state[AI_CACHE_KEY])).not.toContain(
			"sk-test",
		);
	});
});

describe("connection check", () => {
	it("reports the round trip and the score the model gave", async () => {
		const { deps } = setup();
		const result = await testConnection(deps);

		expect(result.ok).toBe(true);
		expect(result.score).toBe(88);
		expect(typeof result.latencyMs).toBe("number");
	});

	it("says so when nothing is configured", async () => {
		const { deps, fetchMock } = setup({ seed: { [AI_SECRETS_KEY]: {} } });
		const result = await testConnection(deps);

		expect(result).toEqual({ ok: false, error: "not-configured" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("names an auth failure so the user knows what to fix", async () => {
		const { deps } = setup({
			response: () => Promise.resolve(new Response("nope", { status: 401 })),
		});
		expect((await testConnection(deps)).error).toBe("http-401");
	});

	it("reports a dead endpoint", async () => {
		const { deps } = setup({
			response: () => Promise.reject(new Error("ENOTFOUND")),
		});
		expect((await testConnection(deps)).error).toBe("network");
	});

	it("calls out an endpoint that answers with prose", async () => {
		const { deps } = setup({
			response: () =>
				Promise.resolve(
					new Response(
						JSON.stringify({
							choices: [{ message: { content: "Sure! Looks good." } }],
						}),
						{ status: 200 },
					),
				),
		});
		expect((await testConnection(deps)).error).toBe("unparsable");
	});

	it("never writes a cached verdict for the probe", async () => {
		// A health check must not be able to report "connected" later from cache,
		// after the endpoint has started refusing the key.
		const { deps, storage } = setup();
		await testConnection(deps);
		expect(storage.state[AI_CACHE_KEY]).toBeUndefined();
	});
});

describe("host permission", () => {
	it("refuses to call an endpoint the browser has not granted", async () => {
		// Without the grant the fetch leaves under CORS rules and dies in preflight,
		// which reaches the user as an unexplainable browser error.
		const { deps, fetchMock } = setup();
		const result = await judgeBatch(request(), {
			...deps,
			hasOrigin: () => Promise.resolve(false),
		});

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result.error).toBe("no-permission");
	});

	it("calls it once the grant exists", async () => {
		const { deps, fetchMock } = setup();
		const result = await judgeBatch(request(), {
			...deps,
			hasOrigin: () => Promise.resolve(true),
		});

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(result.verdicts.r1?.score).toBe(88);
	});

	it("says so in the health check, before spending a round trip", async () => {
		const { deps, fetchMock } = setup();
		const result = await testConnection({
			...deps,
			hasOrigin: () => Promise.resolve(false),
		});

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result.error).toBe("no-permission");
	});

	it("asks for the endpoint's own origin", async () => {
		const seen: string[] = [];
		const { deps } = setup();
		await testConnection({
			...deps,
			hasOrigin: (pattern) => {
				seen.push(pattern);
				return Promise.resolve(true);
			},
		});

		expect(seen).toEqual(["https://api.example.com/*"]);
	});
});

describe("a slow endpoint", () => {
	it("is reported as a timeout, not as an unreachable endpoint", async () => {
		// The bug behind "every completion is reported cancelled": a 15 s budget
		// aborted requests a gateway plus a model routinely needs longer than, and
		// the abort was reported as `network`, which points at the wrong thing.
		const abort = Object.assign(new Error("The operation was aborted."), {
			name: "AbortError",
		});
		const { deps } = setup({ response: () => Promise.reject(abort) });

		expect((await judgeBatch(request(), deps)).error).toBe("timeout");
		expect((await testConnection(deps)).error).toBe("timeout");
	});

	it("allows a request that takes far longer than the old 15 s budget", () => {
		// A model judging twenty replies is not a 200 ms API call.
		expect(AI_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
	});

	it("reports unreadable JSON separately from an unreadable answer", async () => {
		const { deps } = setup({
			response: () =>
				Promise.resolve(
					new Response("<html>gateway error</html>", { status: 200 }),
				),
		});
		expect((await judgeBatch(request(), deps)).error).toBe("bad-json");
	});
});
