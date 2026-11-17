/**
 * The worker side of the detector, with `fetch` injected.
 *
 * What matters here is not the happy path but every way a model endpoint can
 * misbehave: no key, auth failure, a rate limit, a timeout, prose instead of
 * JSON, a score on the wrong scale. Each of them must end in "no verdict", so the
 * content script keeps showing only what it can actually defend.
 */

import { describe, expect, it, vi } from "vitest";
import { type DetectorSettings, judgeBatch } from "@/src/background/ai-detect";
import {
	AI_CACHE_KEY,
	AI_QUOTA_KEY,
	AI_SECRETS_KEY,
	AI_SESSION_MAX_REQUESTS,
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
	const fetchMock = vi.fn(
		options.response ??
			(() =>
				Promise.resolve(
					new Response(
						JSON.stringify({
							choices: [
								{
									message: {
										content: JSON.stringify({
											verdicts: [{ id: "r1", score: 88, tells: ["contrast"] }],
										}),
									},
								},
							],
						}),
						{ status: 200 },
					),
				)),
	);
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

	it("never sends anything without a key", async () => {
		const { deps, fetchMock } = setup({ seed: { [AI_SECRETS_KEY]: {} } });
		const result = await judgeBatch(request(), deps);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result.error).toBe("not-configured");
		expect(result.verdicts).toEqual({});
	});

	it("stops at the session quota instead of spending without end", async () => {
		const { deps, fetchMock } = setup({
			seed: { [AI_QUOTA_KEY]: { count: AI_SESSION_MAX_REQUESTS } },
		});
		const result = await judgeBatch(request(), deps);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result.error).toBe(`quota-${AI_SESSION_MAX_REQUESTS}`);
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
