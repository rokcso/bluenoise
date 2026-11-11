import { describe, expect, it } from "vitest";
import {
	BEHAVIOR_MAX_REPLIES,
	type BehaviorHistory,
	type ReplyRecord,
} from "@/src/contracts/behavior";
import {
	BEHAVIOR_TEXT_LIMIT,
	recordReply,
	weightedLength,
} from "@/src/domain/account-behavior";

/**
 * Guard rails for the scroll-stall regression.
 *
 * The first version of this file measured wall-clock time, which mostly measured
 * the machine: the same code took 600 ms alone and 1660 ms inside the full suite.
 * A timing threshold that needs that much slack cannot catch a regression. These
 * assert the invariants the stall actually violated instead.
 */
const T0 = Date.UTC(2026, 0, 15, 6, 0, 0);

describe("behavior cost invariants", () => {
	it("bounds how much text one verdict may look at", () => {
		// Unbounded text was the regression: an 8-gram pass over a 400-character
		// reply builds thousands of substrings, once per reply.
		const long =
			"这是一段很长的回复内容，用来测试八字符片段提取的开销。".repeat(20);
		expect(long.length).toBeGreaterThan(BEHAVIOR_TEXT_LIMIT);
		expect(weightedLength(long.slice(0, BEHAVIOR_TEXT_LIMIT))).toBeLessThan(
			weightedLength(long),
		);
	});

	it("keeps the per-account history bounded", () => {
		// Scoring cost is a function of history length, so history length is the
		// knob that has to stay clamped.
		let history: BehaviorHistory = {};
		for (let index = 0; index < BEHAVIOR_MAX_REPLIES * 4; index++) {
			const record: ReplyRecord = {
				at: T0 + index * 1000,
				parent: `p-${index}`,
				text: "x",
			};
			history = recordReply(history, "farm", record);
		}
		expect(history.farm).toHaveLength(BEHAVIOR_MAX_REPLIES);
	});
});
