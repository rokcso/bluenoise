import { describe, expect, it } from "vitest";
import {
	AI_WRITING_RUBRIC,
	scanAiTells,
	tellLabel,
} from "@/src/domain/ai-tells";

/** Sentences taken from the reference collection of AI writing tells. */
const SAMPLES = {
	contrast:
		"欧洲人如今最烦的不是中国货卖得便宜，而是烦中国人一旦吃透了某项技术就把价格压到地板价。",
	closingRemark: "实际上，餐桌底下的脚都被踩麻了，这信号太明显。",
	inflated:
		"宁可亲手砸碎自己几十年的纯爱人设，也要把这盆脏水死死锁在个人家务事里。",
	metaphor:
		"老师沦为了人肉复读机，学生被困在枯燥题海里比拼谁更像一台劣质硬盘。",
	translationese:
		"那张让每个老师签字画押的承诺书，为什么在一个绝笔信事件之后，还在被要求签。",
	triad: "调查组会查那封信里的事，查违规套利的流水，查吃空饷的名单。",
};

describe("style scanning", () => {
	it("finds contrast frames", () => {
		const hits = scanAiTells(SAMPLES.contrast);
		expect(hits.map((hit) => hit.id)).toContain("contrast");
		// The excerpt is what the user sees, so it must be the matched text.
		expect(hits.find((hit) => hit.id === "contrast")?.excerpt).toContain(
			"而是",
		);
	});

	it("finds a glib closing remark", () => {
		expect(scanAiTells(SAMPLES.closingRemark).map((h) => h.id)).toContain(
			"closingRemark",
		);
	});

	it("finds inflated action and strained metaphor", () => {
		expect(scanAiTells(SAMPLES.inflated).map((h) => h.id)).toContain(
			"inflatedAction",
		);
		expect(scanAiTells(SAMPLES.metaphor).map((h) => h.id)).toContain(
			"oddMetaphor",
		);
	});

	it("finds translationese", () => {
		expect(scanAiTells(SAMPLES.translationese).map((h) => h.id)).toContain(
			"translationese",
		);
	});

	it("finds a triad by its shared opening", () => {
		const hits = scanAiTells(SAMPLES.triad);
		expect(hits.map((hit) => hit.id)).toContain("triad");
	});

	it("stays quiet on ordinary human writing", () => {
		// A plain sentence with a fact, a typo and no stock structure.
		expect(scanAiTells("今天下午三点开会，我可能会迟到十分钟")).toEqual([]);
		expect(scanAiTells("这个 bug 我查了一晚上，最后发现是缓存没清")).toEqual(
			[],
		);
		expect(scanAiTells("")).toEqual([]);
	});

	it("does not fire on a single clause that merely repeats a word", () => {
		// Triad detection needs three consecutive clauses, not a repeated word.
		expect(scanAiTells("我查了一下").map((h) => h.id)).not.toContain("triad");
	});

	it("returns one excerpt per tell and caps the excerpt length", () => {
		const hits = scanAiTells(
			`${SAMPLES.contrast} 反过来，反直觉的是，这并不意味着一件事。`,
		);
		const ids = hits.map((hit) => hit.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const hit of hits) expect(hit.excerpt.length).toBeLessThanOrEqual(25);
	});

	it("labels every tell for the prompt", () => {
		for (const id of [
			"contrast",
			"triad",
			"closingRemark",
			"inflatedAction",
			"oddMetaphor",
			"translationese",
			"stockOpening",
		] as const) {
			expect(tellLabel(id).length).toBeGreaterThan(3);
		}
	});
});

describe("the rubric given to the model", () => {
	it("warns that style is not proof", () => {
		// The whole point of sending evidence instead of a verdict.
		expect(AI_WRITING_RUBRIC).toMatch(/None is proof on its own/);
		expect(AI_WRITING_RUBRIC).toMatch(/plenty of human writing uses one/);
	});

	it("names the signals collected from the corpus", () => {
		for (const needle of [
			"不是…而是",
			"Triads",
			"这…挺…",
			"拍桌子",
			"Translationese",
			"Padding",
		]) {
			expect(AI_WRITING_RUBRIC).toContain(needle);
		}
	});
});
