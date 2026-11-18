/**
 * The lexical half of the AI-flavour detector.
 *
 * Two things matter here and nothing else: the tells find what a Chinese reader
 * would name as machine-shaped, and they do not fire on ordinary human writing.
 * The second half is the whole reason the feature can exist at all — a tell set
 * that flags normal prose produces the false positives this project keeps
 * refusing to ship.
 */

import { describe, expect, it } from "vitest";
import { scanAiTells, tellLabel, worthAsking } from "@/src/domain/ai-tells";

describe("ai tells", () => {
	it("finds the contrast frame", () => {
		const hits = scanAiTells("问题的关键不是效率，而是信任。");
		expect(hits.map((hit) => hit.id)).toContain("contrast");
	});

	it("finds a contrast frame written without the comma", () => {
		expect(
			scanAiTells("这件事并非失败而是转折").map((hit) => hit.id),
		).toContain("contrast");
	});

	it("finds triads even when they do not share the first clause", () => {
		// Three parallel clauses sharing an opening: the shape models produce most.
		expect(
			scanAiTells("会查文档，查日志，查指标。").map((hit) => hit.id),
		).toContain("triad");
	});

	it("finds the glib closing remark bolted onto a sentence", () => {
		expect(
			scanAiTells("我把方案翻来覆去看了一遍，这挺唬人的。").map(
				(hit) => hit.id,
			),
		).toContain("closingRemark");
	});

	it("does not treat ordinary exclamations as a close", () => {
		// "这也太…" and a bare "这挺好的" are how people talk.
		expect(scanAiTells("哈哈哈这也太好笑了").map((hit) => hit.id)).toEqual([]);
		expect(scanAiTells("这挺好的").map((hit) => hit.id)).toEqual([]);
	});

	it("finds inflated action and strained metaphor", () => {
		const ids = scanAiTells("为了这点需求掀桌子，最后沦为笑柄").map(
			(hit) => hit.id,
		);
		expect(ids).toEqual(
			expect.arrayContaining(["inflatedAction", "oddMetaphor"]),
		);
	});

	it("finds translationese and stock framing", () => {
		const ids = scanAiTells("说白了，这个流程还在被要求签字确认。").map(
			(hit) => hit.id,
		);
		expect(ids).toEqual(
			expect.arrayContaining(["stockOpening", "translationese"]),
		);
	});

	it("keeps one excerpt per tell, so the prompt and the label stay stable", () => {
		const hits = scanAiTells("不是效率而是信任。不是速度而是质量。");
		const contrast = hits.filter((hit) => hit.id === "contrast");
		expect(contrast).toHaveLength(1);
		expect(contrast[0]?.excerpt).toContain("而是");
	});

	it("leaves ordinary human writing alone", () => {
		// The corpus that matters: things people actually type on a timeline.
		const human = [
			"今天下午三点开会，别忘了带笔记本",
			"我也遇到过，重启一下就好了",
			"这个功能我用了两周，确实省事",
			"哈哈哈这也太好笑了",
			"求个链接，谢谢",
			"地铁上信号差，晚点回你",
		];
		for (const text of human) {
			expect(scanAiTells(text), text).toEqual([]);
		}
	});

	it("lets a short reply reach the model even when no tell fired", () => {
		// The case the model exists for: machine-shaped, short, and invisible to the
		// lexical patterns. Gating on tells used to drop exactly these.
		const short = "说得很有道理，收藏了";
		expect(scanAiTells(short)).toEqual([]);
		expect(worthAsking(short, 20, 8)).toBe(true);
	});

	it("still drops replies with nothing to judge", () => {
		expect(worthAsking("确实", 4, 8)).toBe(false);
		expect(worthAsking("哈哈", 4, 8)).toBe(false);
		expect(worthAsking("   ", 0, 8)).toBe(false);
	});

	it("finds the reversal family, not just 不是…而是", () => {
		// The same rhetorical move in newer clothes: the pattern list this replaces
		// only knew one of these, and machine writing moves on every few weeks.
		expect(
			scanAiTells("这哪是没流量，分明是精准拿捏平台流量密码的高认知自救。").map(
				(hit) => hit.id,
			),
		).toContain("contrast");
		// "难怪…其实" is the same move with looser surface form: left to the prompt,
		// because a regex for it fires on everyday sentences too.
		expect(
			scanAiTells("难怪你敢公开说，底气其实是工具替你分担了主业。").map(
				(hit) => hit.id,
			),
		).not.toContain("contrast");
	});

	it("finds the closing maxim, the strongest single signal", () => {
		expect(
			scanAiTells("前提一断，平衡立刻变拉扯。所以工具别只省时，得省心。").map(
				(hit) => hit.id,
			),
		).toContain("closingMaxim");
	});

	it("does not call an ordinary 所以 a maxim", () => {
		// "所以我就回去了" is an everyday conjunction, not advice.
		expect(
			scanAiTells("我没带伞，所以我先回去了").map((hit) => hit.id),
		).not.toContain("closingMaxim");
	});

	it("keeps the three shapes from the review out of the human corpus", () => {
		// These are the replies a reader reported as machine-written; the lexical
		// layer should at least have something to hand the model.
		const machine = [
			"这哪是没流量，分明是精准拿捏平台流量密码的高认知自救。",
			"难怪你说互存，底气其实是AI替你分担了主业——这前提一断，平衡立刻变拉扯。所以工具别只省时，得省心。",
		];
		for (const text of machine) {
			expect(scanAiTells(text).length, text).toBeGreaterThan(0);
		}
	});

	it("gives every tell a prompt label", () => {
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
