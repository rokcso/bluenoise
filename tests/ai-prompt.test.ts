/**
 * The model-facing half: what we ask for and how strictly we read the answer.
 *
 * The parser is where a feature like this earns or loses trust. A lenient one
 * ("no score? assume 0.5") quietly hides the wrong replies and nobody can tell
 * why, so every malformed case here has to end in "ignored", never "guessed".
 */

import { describe, expect, it } from "vitest";
import { AI_THRESHOLDS } from "@/src/contracts/ai";
import { aiCacheKey, aiFingerprint } from "@/src/domain/ai-cache";
import {
	AI_RUBRIC_VERSION,
	buildJudgeRequest,
	buildSystemPrompt,
	buildUserPrompt,
	chatCompletionsUrl,
	isUsableEndpoint,
	originPatternFor,
	parseJudgeResponse,
	thresholdFor,
	verdictHides,
} from "@/src/domain/ai-prompt";
import { scanAiTells } from "@/src/domain/ai-tells";

const reply = (content: unknown) => ({
	choices: [{ message: { content: JSON.stringify(content) } }],
});

const ITEMS = [{ id: "r1", text: "第一条回复" }];

describe("endpoint validation", () => {
	it("accepts https anywhere", () => {
		expect(isUsableEndpoint("https://api.example.com/v1")).toBe(true);
	});

	it("accepts plain http only for a model on this machine", () => {
		expect(isUsableEndpoint("http://localhost:11434/v1")).toBe(true);
		expect(isUsableEndpoint("http://127.0.0.1:1234/v1")).toBe(true);
		expect(isUsableEndpoint("http://api.example.com/v1")).toBe(false);
	});

	it("rejects nonsense and non-http schemes", () => {
		expect(isUsableEndpoint("")).toBe(false);
		expect(isUsableEndpoint("not a url")).toBe(false);
		expect(isUsableEndpoint("file:///etc/passwd")).toBe(false);
		expect(isUsableEndpoint("javascript:alert(1)")).toBe(false);
	});

	it("appends the chat path only when the user left it off", () => {
		expect(chatCompletionsUrl("https://api.example.com/v1")).toBe(
			"https://api.example.com/v1/chat/completions",
		);
		expect(chatCompletionsUrl("https://api.example.com/v1/")).toBe(
			"https://api.example.com/v1/chat/completions",
		);
		expect(
			chatCompletionsUrl("https://api.example.com/v1/chat/completions"),
		).toBe("https://api.example.com/v1/chat/completions");
	});
});

describe("origin pattern", () => {
	it("asks for the one host the endpoint lives on, not the whole web", () => {
		// A worker fetch bypasses CORS only for a host the extension holds. Asking
		// broadly would prompt the user for "all https sites" to call one endpoint.
		expect(originPatternFor("https://router.example.com/v1")).toBe(
			"https://router.example.com/*",
		);
	});

	it("keeps the port, because a local model usually runs on one", () => {
		expect(originPatternFor("http://localhost:11434/v1")).toBe(
			"http://localhost:11434/*",
		);
		expect(originPatternFor("https://api.example.com:8443/v1")).toBe(
			"https://api.example.com:8443/*",
		);
	});

	it("refuses to build a pattern from an endpoint that cannot be used", () => {
		expect(originPatternFor("http://api.example.com/v1")).toBeNull();
		expect(originPatternFor("")).toBeNull();
		expect(originPatternFor("nonsense")).toBeNull();
	});
});

describe("prompt", () => {
	it("never asks for a probability", () => {
		// A chat model asked for 0-1 collapses onto a few round numbers; the
		// anchored bands are what made the previous version unusable.
		const system = buildSystemPrompt();
		expect(system).toContain("0-100");
		expect(system).not.toMatch(/probability/i);
	});

	it("makes abstention a legal answer", () => {
		expect(buildSystemPrompt()).toContain("abstain");
	});

	it("states the phenomenon instead of handing over a checklist", () => {
		// Two previous versions were lists — words, then seven structures — and both
		// made the model look inside the list rather than at the reply.
		const system = buildSystemPrompt();
		expect(system).toContain("not a set of phrases");
		expect(system).toContain("Work from that question, not from a checklist");
	});

	it("gives the one question a reader can verify for themselves", () => {
		expect(buildSystemPrompt()).toContain("what did you actually learn");
	});

	it("says what must not count as evidence", () => {
		const system = buildSystemPrompt();
		for (const notEvidence of ["slang", "typos", "emoji", "Being wrong"])
			expect(system, notEvidence).toContain(notEvidence);
	});

	it("keeps the examples as illustrations, not templates", () => {
		const system = buildSystemPrompt();
		expect(system).toContain("not a template to match");
		// Scores baked into the examples would pin the taxonomy down by example.
		expect(system).not.toMatch(/→ *\d\d/);
	});

	it("presents the local signals as hints, not as the definition", () => {
		expect(buildSystemPrompt()).toContain("hints from a pattern matcher");
	});

	it("asks for the score once, in one voice", () => {
		// The scale used to live both in the rubric and in the wrapper, so the model
		// was told the bands twice with slightly different wording.
		const system = buildSystemPrompt();
		const bands = system.match(/0-20:/g) ?? [];
		expect(bands).toHaveLength(1);
		expect(system.match(/abstain/g)?.length ?? 0).toBeLessThanOrEqual(2);
	});

	it("sends the parent post and the local tells as data", () => {
		const body = JSON.parse(
			buildUserPrompt("被回复的原帖", [
				{
					id: "r1",
					text: "不是效率而是信任",
					tells: scanAiTells("不是效率而是信任"),
				},
			]),
		);
		expect(body.parent_post).toBe("被回复的原帖");
		expect(body.replies[0].id).toBe("r1");
		expect(body.replies[0].local_signals.length).toBeGreaterThan(0);
		// Terse "id: excerpt" — a verbose label reads like a definition to match.
		expect(body.replies[0].local_signals[0]).toMatch(/^contrast: /);
	});

	it("omits the parent when the page has none", () => {
		const body = JSON.parse(buildUserPrompt("", ITEMS));
		expect(body.parent_post).toBeNull();
	});

	it("caps the text it sends", () => {
		const body = JSON.parse(
			buildUserPrompt("", [{ id: "r1", text: "字".repeat(5000) }]),
		);
		expect(body.replies[0].text.length).toBeLessThan(5000);
	});

	it("puts the key in the header, never in the body", () => {
		const request = buildJudgeRequest({
			endpoint: "https://api.example.com/v1",
			model: "m",
			apiKey: "sk-secret-value",
			parent: "",
			items: ITEMS,
		});
		expect((request.init.headers as Record<string, string>).Authorization).toBe(
			"Bearer sk-secret-value",
		);
		expect(String(request.init.body)).not.toContain("sk-secret-value");
	});
});

describe("response parsing", () => {
	it("reads scores and tells back", () => {
		const verdicts = parseJudgeResponse(
			reply({ verdicts: [{ id: "r1", score: 88, tells: ["contrast"] }] }),
			["r1"],
		);
		expect(verdicts?.r1).toEqual({ score: 88, tells: ["contrast"] });
	});

	it("tolerates a fenced answer", () => {
		const payload = {
			choices: [
				{
					message: {
						content: '```json\n{"verdicts":[{"id":"r1","score":71}]}\n```',
					},
				},
			],
		};
		expect(parseJudgeResponse(payload, ["r1"])?.r1?.score).toBe(71);
	});

	it("records an abstention instead of inventing a score", () => {
		const verdicts = parseJudgeResponse(
			reply({ verdicts: [{ id: "r1", abstain: true }] }),
			["r1"],
		);
		expect(verdicts?.r1).toEqual({ score: null });
	});

	it("drops ids we never asked about", () => {
		const verdicts = parseJudgeResponse(
			reply({
				verdicts: [
					{ id: "r1", score: 90 },
					{ id: "invented", score: 90 },
				],
			}),
			["r1"],
		);
		expect(Object.keys(verdicts ?? {})).toEqual(["r1"]);
	});

	it("drops scores outside the promised scale rather than clamping them", () => {
		// A model that answers 0.95 is answering a different question.
		const verdicts = parseJudgeResponse(
			reply({
				verdicts: [
					{ id: "a", score: 0.95 },
					{ id: "b", score: 140 },
					{ id: "c", score: -3 },
					{ id: "d", score: "90" },
				],
			}),
			["a", "b", "c", "d"],
		);
		expect(verdicts).toEqual({});
	});

	it("drops tell ids it cannot explain in the interface", () => {
		const verdicts = parseJudgeResponse(
			reply({
				verdicts: [{ id: "r1", score: 80, tells: ["contrast", "made-up"] }],
			}),
			["r1"],
		);
		expect(verdicts?.r1?.tells).toEqual(["contrast"]);
	});

	it("returns null for prose, a missing message, or a broken payload", () => {
		expect(parseJudgeResponse(reply(null), ["r1"])).toBeNull();
		expect(
			parseJudgeResponse(
				{ choices: [{ message: { content: "I think these are all fine." } }] },
				["r1"],
			),
		).toBeNull();
		expect(parseJudgeResponse({}, ["r1"])).toBeNull();
		expect(parseJudgeResponse(null, ["r1"])).toBeNull();
		expect(parseJudgeResponse(reply({ verdicts: "no" }), ["r1"])).toBeNull();
	});
});

describe("gate", () => {
	it("maps each sensitivity to its own threshold", () => {
		expect(thresholdFor("strict")).toBe(AI_THRESHOLDS.strict);
		expect(thresholdFor("standard")).toBe(AI_THRESHOLDS.standard);
		expect(thresholdFor("loose")).toBe(AI_THRESHOLDS.loose);
		expect(AI_THRESHOLDS.strict).toBeGreaterThan(AI_THRESHOLDS.loose);
	});

	it("never hides on an abstention", () => {
		expect(verdictHides({ score: null }, AI_THRESHOLDS.loose)).toBe(false);
	});

	it("hides at or above the threshold, not below it", () => {
		expect(verdictHides({ score: 70 }, 70)).toBe(true);
		expect(verdictHides({ score: 69 }, 70)).toBe(false);
	});
});

describe("cache keys", () => {
	it("ignores whitespace, case and invisible characters in the text", () => {
		expect(aiFingerprint("Hello there")).toBe(aiFingerprint("hello  there"));
		expect(aiFingerprint("信\u200b任")).toBe(aiFingerprint("信任"));
	});

	it("separates different texts", () => {
		expect(aiFingerprint("第一条")).not.toBe(aiFingerprint("第二条"));
	});

	it("keys on the model, so switching models cannot reuse a verdict", () => {
		expect(aiCacheKey("同一段文字", "gpt-4o-mini")).not.toBe(
			aiCacheKey("同一段文字", "deepseek-chat"),
		);
	});

	it("normalizes the model name it keys on", () => {
		expect(aiCacheKey("文本", " GPT-4o ")).toBe(aiCacheKey("文本", "gpt-4o"));
	});
});

describe("rubric version", () => {
	it("is part of the cache key, so a new question never reuses an old answer", () => {
		// Bumping the rubric is what retires verdicts produced under the previous
		// prompt; without it a rewritten rubric would keep serving old judgements.
		expect(aiCacheKey("同一段文字", "m")).toContain(`v${AI_RUBRIC_VERSION}`);
	});

	it("was bumped when the rubric was rewritten away from a phrase list", () => {
		expect(AI_RUBRIC_VERSION).toBeGreaterThanOrEqual(2);
	});
});
