import { describe, expect, it } from "vitest";
import { DEFAULT_LLM_FIXTURE, resolveActiveSources } from "./helpers/sources";

describe("active sources", () => {
	it("counts either AI pass on its own", () => {
		// The bug this guards: enabling only the preference pass queued nothing,
		// because the queue gate asked about the judgment pass alone.
		expect(
			resolveActiveSources({
				...DEFAULT_LLM_FIXTURE,
				aiFilterEnabled: false,
				aiLlmEnabled: true,
			}).ai,
		).toBe(true);
		expect(
			resolveActiveSources({
				...DEFAULT_LLM_FIXTURE,
				aiFilterEnabled: true,
				aiLlmEnabled: false,
			}).ai,
		).toBe(true);
		expect(
			resolveActiveSources({
				...DEFAULT_LLM_FIXTURE,
				aiFilterEnabled: false,
				aiLlmEnabled: false,
			}).ai,
		).toBe(false);
	});

	it("does not count a pass that has no criterion", () => {
		// Queueing for a pass with nothing to judge only yields a rejected request.
		const sources = resolveActiveSources({
			...DEFAULT_LLM_FIXTURE,
			aiFilterEnabled: false,
			aiLlmEnabled: true,
			aiLlmPreference: "",
			aiLlmAiWriting: false,
		});
		expect(sources.llm).toBe(false);
		expect(sources.ai).toBe(false);
	});

	it("treats the AI-writing rubric as a criterion", () => {
		const sources = resolveActiveSources({
			...DEFAULT_LLM_FIXTURE,
			aiLlmEnabled: true,
			aiLlmPreference: "",
			aiLlmAiWriting: true,
		});
		expect(sources.llm).toBe(true);
	});

	it("reports behavior independently of the AI passes", () => {
		const sources = resolveActiveSources({
			...DEFAULT_LLM_FIXTURE,
			aiFilterEnabled: false,
			aiLlmEnabled: false,
			behaviorFilterEnabled: true,
		});
		expect(sources.behavior).toBe(true);
		expect(sources.ai).toBe(false);
	});

	it("names each pass so the worker can decide per channel", () => {
		const sources = resolveActiveSources({
			...DEFAULT_LLM_FIXTURE,
			aiFilterEnabled: true,
			aiLlmEnabled: true,
			aiLlmPreference: "spam",
		});
		expect(sources.jev).toBe(true);
		expect(sources.llm).toBe(true);
	});
});
