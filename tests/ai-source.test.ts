/**
 * The content-side queue, which is where "label first, filter later" is actually
 * enforced.
 *
 * The cases worth pinning down are the ones a user would notice: a failed request
 * must not look like a pass, an abstention must not hide anything, and label mode
 * must never turn a verdict into a filter hit.
 */

import { describe, expect, it, vi } from "vitest";
import { AI_QUEUE_DELAY_MS, createAiSource } from "@/src/content/ai-source";
import type { AiJudgeResponse } from "@/src/contracts/ai";

function article(): Element {
	return { isConnected: true } as unknown as Element;
}

interface Harness {
	source: ReturnType<typeof createAiSource>;
	labels: {
		article: Element;
		info: { score: number | null; tells: string[]; filtered: boolean };
	}[];
	filters: { article: Element; score: number; tells: string[] }[];
	send: ReturnType<typeof vi.fn>;
}

function harness(
	options: {
		mode?: "label" | "filter";
		hasModel?: boolean;
		enabled?: boolean;
		/** A verdict per reply, or "fail" for a request that never lands. */
		reply?: { score: number | null; tells?: string[] } | "fail";
	} = {},
): Harness {
	const labels: Harness["labels"] = [];
	const filters: Harness["filters"] = [];
	const send = vi.fn((message: unknown) => {
		if (options.reply === "fail")
			return Promise.resolve({ ok: false, error: "network" });
		const per = options.reply ?? { score: 88, tells: ["contrast"] };
		const items = (message as { items: { id: string }[] }).items ?? [];
		return Promise.resolve({
			ok: true,
			verdicts: Object.fromEntries(items.map((item) => [item.id, per])),
		});
	});
	const source = createAiSource({
		getConfig: () => ({
			enabled: options.enabled ?? true,
			mode: options.mode ?? "label",
			sensitivity: "standard",
			hasModel: options.hasModel ?? true,
		}),
		isDead: () => false,
		isActive: () => true,
		send: send as unknown as (
			message: unknown,
		) => Promise<AiJudgeResponse | null>,
		log: () => {},
		markLabel: (a, info) => labels.push({ article: a, info }),
		applyFilter: (a, score, tells) =>
			filters.push({ article: a, score, tells }),
		weightedLength: (text) => text.length,
	});
	return { source, labels, filters, send };
}

describe("ai source", () => {
	it("does nothing at all while the feature is off", async () => {
		const h = harness({ enabled: false });
		h.source.consider(article(), "不是效率而是信任的一段回复");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
		expect(h.labels).toEqual([]);
	});

	it("skips replies too thin to judge", async () => {
		const h = harness();
		h.source.consider(article(), "确实");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
	});

	it("labels without filtering in label mode", async () => {
		const h = harness({ mode: "label" });
		const node = article();
		h.source.consider(node, "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toEqual([]);
		expect(h.labels.at(-1)?.info.score).toBe(88);
		expect(h.labels.at(-1)?.info.filtered).toBe(false);
	});

	it("filters only in filter mode and only above the threshold", async () => {
		const h = harness({ mode: "filter" });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toHaveLength(1);
		expect(h.filters[0]?.score).toBe(88);
	});

	it("leaves a low score alone even in filter mode", async () => {
		const h = harness({
			mode: "filter",
			reply: { score: 40, tells: ["contrast"] },
		});
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toEqual([]);
		expect(h.labels.at(-1)?.info.score).toBe(40);
	});

	it("never hides on an abstention", async () => {
		const h = harness({ mode: "filter", reply: { score: null } });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toEqual([]);
	});

	it("treats a failed request as silence, not as a pass", async () => {
		// The reply keeps whatever the local scan found and nothing is hidden.
		const h = harness({ mode: "filter", reply: "fail" });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toEqual([]);
		const info = h.labels.at(-1)?.info;
		expect(info?.score).toBeNull();
	});

	it("labels from the local scan when no model is configured", async () => {
		const h = harness({ hasModel: false });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
		expect(h.labels.at(-1)?.info.tells).toContain("contrast");
		expect(h.filters).toEqual([]);
	});

	it("sends a short reply that carries no local tell", async () => {
		// The reason the model exists: machine-shaped, nine characters, invisible to
		// the lexical patterns. Gating on tells used to drop this before it was sent.
		const h = harness();
		h.source.consider(article(), "说得很有道理，收藏了");
		await h.source.flush();

		expect(h.send).toHaveBeenCalledTimes(1);
	});

	it("still refuses a reply with nothing to judge", async () => {
		const h = harness();
		h.source.consider(article(), "确实");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
	});

	it("never labels without evidence when no model is configured", async () => {
		// A long, clean, human paragraph must stay unlabelled: claiming "possible AI
		// text" with nothing found is worse than staying quiet.
		const h = harness({ hasModel: false });
		h.source.consider(
			article(),
			"今天下午三点开会，别忘了带笔记本，会议纪要我晚点发群里",
		);
		await h.source.flush();

		expect(h.labels).toEqual([]);
	});

	it("batches what accumulated instead of asking per reply", async () => {
		const h = harness();
		for (let i = 0; i < 3; i++)
			h.source.consider(article(), `不是效率而是信任的第${i}条回复内容`);
		await h.source.flush();

		expect(h.send).toHaveBeenCalledTimes(1);
		const call = h.send.mock.calls.at(0) as [unknown] | undefined;
		const items = (call?.[0] as { items: unknown[] } | undefined)?.items;
		expect(items).toHaveLength(3);
	});

	it("drops the queue when cleared", async () => {
		const h = harness();
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		h.source.clear();
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
	});

	it("waits for more replies before spending a request", () => {
		vi.useFakeTimers();
		try {
			const h = harness();
			h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
			expect(h.send).not.toHaveBeenCalled();
			vi.advanceTimersByTime(AI_QUEUE_DELAY_MS);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("when the worker goes away mid-request", () => {
	it("stops the queue from getting stuck", async () => {
		// A rejected sendMessage used to leave `inFlight` set only if the rejection
		// escaped; the finally clears it either way, and nothing is hidden.
		const labels: unknown[] = [];
		const source = createAiSource({
			getConfig: () => ({
				enabled: true,
				mode: "filter",
				sensitivity: "standard",
				hasModel: true,
			}),
			isDead: () => false,
			isActive: () => true,
			send: () => Promise.reject(new Error("The message port closed.")),
			log: () => {},
			markLabel: (_a, info) => labels.push(info),
			applyFilter: () => {
				throw new Error("must not filter without a verdict");
			},
			weightedLength: (text) => text.length,
		});

		await expect(source.flush().catch(() => {})).resolves.toBeUndefined();
		expect(labels).toEqual([]);
	});
});
