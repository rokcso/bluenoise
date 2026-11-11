import { describe, expect, it } from "vitest";
import {
	type AiStats,
	emptyStats,
	localDay,
	parseAiStats,
	recordAiRequest,
} from "@/src/contracts/ai-stats";

const NOON = Date.UTC(2026, 10, 11, 4, 0, 0);

describe("ai stats", () => {
	it("rolls the counters over on a new day", () => {
		// "Yesteday 400 requests" says nothing about today.
		const yesterday: AiStats = {
			...emptyStats(NOON),
			day: "2026-11-10",
			requests: 400,
			replies: 900,
		};
		const parsed = parseAiStats(yesterday, NOON);
		expect(parsed.requests).toBe(0);
		expect(parsed.replies).toBe(0);
		expect(parsed.day).toBe(localDay(NOON));
	});

	it("keeps today's counters", () => {
		const today: AiStats = {
			...emptyStats(NOON),
			requests: 3,
			replies: 12,
			filtered: 2,
			belowThreshold: 10,
		};
		expect(parseAiStats(today, NOON).requests).toBe(3);
	});

	it("adds one request at a time", () => {
		const first = recordAiRequest(emptyStats(NOON), NOON, {
			replies: 5,
			filtered: 1,
			belowThreshold: 4,
			last: { probability: 0.91, channel: "llm" },
		});
		expect(first.requests).toBe(1);
		expect(first.replies).toBe(5);
		expect(first.last).toEqual({ at: NOON, probability: 0.91, channel: "llm" });

		const second = recordAiRequest(first, NOON, {
			replies: 2,
			filtered: 0,
			belowThreshold: 2,
		});
		expect(second.requests).toBe(2);
		expect(second.replies).toBe(7);
		// A batch without a verdict keeps the last one on display.
		expect(second.last?.channel).toBe("llm");
	});

	it("records the below-threshold count that explains a silent pass", () => {
		const stats = recordAiRequest(emptyStats(NOON), NOON, {
			replies: 10,
			filtered: 0,
			belowThreshold: 10,
		});
		expect(stats.filtered).toBe(0);
		expect(stats.belowThreshold).toBe(10);
	});

	it("ignores junk and clamps the probability", () => {
		expect(parseAiStats("nonsense", NOON).requests).toBe(0);
		expect(
			parseAiStats({ day: localDay(NOON), requests: -5 }, NOON).requests,
		).toBe(0);
		const parsed = parseAiStats(
			{
				day: localDay(NOON),
				last: { at: 1, probability: 5, channel: "jev" },
			},
			NOON,
		);
		expect(parsed.last?.probability).toBe(1);
	});
});
