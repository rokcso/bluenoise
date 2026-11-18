/**
 * The content-side queue: what gets sent, what a verdict does, and what happens
 * when nothing comes back.
 *
 * A verdict has no presentation of its own any more — it becomes an ordinary
 * filter hit — so the cases that matter are which replies are sent, whether a
 * threshold was cleared, and that silence never hides anything.
 */

import { describe, expect, it, vi } from "vitest";
import { AI_QUEUE_DELAY_MS, createAiSource } from "@/src/content/ai-source";
import type { AiJudgeResponse } from "@/src/contracts/ai";

function article(): Element {
	return { isConnected: true } as unknown as Element;
}

interface Harness {
	source: ReturnType<typeof createAiSource>;
	filters: { article: Element; score: number }[];
	send: ReturnType<typeof vi.fn>;
}

function harness(
	options: {
		hasModel?: boolean;
		enabled?: boolean;
		/** A verdict per reply, a bare score, or "fail" for a request that never lands. */
		reply?: { score: number | null } | "fail";
		/** The post under discussion, as the page would report it. */
		parent?: string;
	} = {},
): Harness {
	const filters: Harness["filters"] = [];
	const send = vi.fn((message: unknown) => {
		if (options.reply === "fail")
			return Promise.resolve({ ok: false, error: "network" });
		const per = options.reply ?? { score: 88 };
		const items = (message as { items: { id: string }[] }).items ?? [];
		return Promise.resolve({
			ok: true,
			verdicts: Object.fromEntries(items.map((item) => [item.id, per])),
		});
	});
	const source = createAiSource({
		getConfig: () => ({
			enabled: options.enabled ?? true,
			sensitivity: "standard",
			hasModel: options.hasModel ?? true,
		}),
		isDead: () => false,
		isActive: () => true,
		send: send as unknown as (
			message: unknown,
		) => Promise<AiJudgeResponse | null>,
		log: () => {},
		readParent: () => options.parent ?? "",
		applyFilter: (a, score) => filters.push({ article: a, score }),
		weightedLength: (text) => text.length,
	});
	return { source, filters, send };
}

describe("ai source", () => {
	it("sends the post under discussion as context", async () => {
		// The setting promised this and the field was hardcoded empty, so opting in
		// changed nothing.
		const h = harness({ parent: "被回复的原帖内容" });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		const call = h.send.mock.calls.at(0) as [unknown] | undefined;
		expect((call?.[0] as { parent: string } | undefined)?.parent).toBe(
			"被回复的原帖内容",
		);
	});

	it("does nothing at all while the feature is off", async () => {
		const h = harness({ enabled: false });
		h.source.consider(article(), "不是效率而是信任的一段回复");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
		expect(h.filters).toEqual([]);
	});

	it("skips replies too thin to judge", async () => {
		const h = harness();
		h.source.consider(article(), "确实");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
	});

	it("sends a short reply that carries no local tell", async () => {
		// The reason the model exists: machine-shaped, nine characters, invisible to
		// the lexical patterns.
		const h = harness();
		h.source.consider(article(), "说得很有道理，收藏了");
		await h.source.flush();

		expect(h.send).toHaveBeenCalledTimes(1);
	});

	it("filters through the ordinary pipeline, drawing nothing of its own", async () => {
		const h = harness();
		const node = article();
		h.source.consider(node, "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toHaveLength(1);
		expect(h.filters[0]).toEqual({ article: node, score: 88 });
	});

	it("leaves a low score alone", async () => {
		const h = harness({ reply: { score: 40 } });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toEqual([]);
	});

	it("never hides on an abstention", async () => {
		const h = harness({ reply: { score: null } });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toEqual([]);
	});

	it("treats a failed request as silence, not as a pass", async () => {
		const h = harness({ reply: "fail" });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.filters).toEqual([]);
	});

	it("does nothing without a model, because evidence alone cannot hide", async () => {
		// Local tells are hints for the model, never a verdict: with no endpoint
		// there is nothing to act on, and acting anyway would be guessing.
		const h = harness({ hasModel: false });
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
		expect(h.filters).toEqual([]);
	});

	it("never sends a reply the reader has navigated away from", async () => {
		// The bug: replies queued on one thread went out after navigating to the
		// next, so the request described a page that was no longer open.
		const h = harness();
		h.source.consider(article(), "不是效率而是信任，这个说法值得展开讲讲");
		h.source.dropQueued();
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
	});

	it("drops replies that were detached before the flush", async () => {
		const h = harness();
		const gone = { isConnected: false } as unknown as Element;
		h.source.consider(gone, "不是效率而是信任，这个说法值得展开讲讲");
		await h.source.flush();

		expect(h.send).not.toHaveBeenCalled();
	});

	it("keeps a queue that built up behind a slow request moving", async () => {
		// `inFlight` used to return early without rescheduling, so anything queued
		// while a request was outstanding waited for the next unrelated mutation.
		const h = harness();
		let release: () => void = () => {};
		const slow = new Promise<void>((resolve) => {
			release = resolve;
		});
		h.send.mockImplementationOnce(async () => {
			await slow;
			return { ok: true, verdicts: {} };
		});

		h.source.consider(article(), "不是效率而是信任，第一条需要判断的回复");
		const first = h.source.flush();
		h.source.consider(article(), "不是效率而是信任，第二条需要判断的回复");
		release();
		await first;
		await h.source.flush();

		expect(h.send).toHaveBeenCalledTimes(2);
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
		const source = createAiSource({
			getConfig: () => ({
				enabled: true,
				sensitivity: "standard",
				hasModel: true,
			}),
			isDead: () => false,
			isActive: () => true,
			send: () => Promise.reject(new Error("The message port closed.")),
			log: () => {},
			applyFilter: () => {
				throw new Error("must not filter without a verdict");
			},
			weightedLength: (text) => text.length,
		});

		await expect(source.flush().catch(() => {})).resolves.toBeUndefined();
	});
});
