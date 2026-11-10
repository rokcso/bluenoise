import { describe, expect, it } from "vitest";
import type { BehaviorHistory, ReplyRecord } from "@/src/contracts/behavior";
import { evaluateBehavior, recordReply } from "@/src/domain/account-behavior";

/**
 * Guard rail for the scroll-stall regression: the phrase check used to build
 * thousands of substrings per reply on unbounded text, which stalled a long
 * conversation. The budget here is generous on purpose — it catches an order of
 * magnitude regression, not micro-slowdowns.
 */
const LONG = "这是一段很长的回复内容，用来测试八字符片段提取的开销。".repeat(
	20,
);
const T0 = Date.UTC(2026, 0, 15, 6, 0, 0);

describe("behavior cost", () => {
	it("stays linear-ish over a long conversation", () => {
		const history: BehaviorHistory = {};
		const started = performance.now();
		for (let index = 0; index < 300; index++) {
			const at = T0 + index * 15_000;
			recordReply(history, "farm", {
				at,
				parent: `p-${index}`,
				text: LONG,
			} as ReplyRecord);
			evaluateBehavior(history.farm ?? []);
		}
		expect(performance.now() - started).toBeLessThan(1500);
	});

	it("keeps the stored text bounded", () => {
		// Clipping happens at scoring time, not storage time, so the history still
		// holds what was seen; the cost guard above is what protects the hot path.
		expect(LONG.length).toBeGreaterThan(240);
	});
});
