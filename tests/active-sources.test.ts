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

	it("runs the machine-writing pass on its switch alone", () => {
		// The pass exists to judge machine-written prose, so its rubric is always
		// present and no preference is needed to make it do something.
		const sources = resolveActiveSources({
			...DEFAULT_LLM_FIXTURE,
			aiLlmEnabled: true,
		});
		expect(sources.llm).toBe(true);
		expect(sources.ai).toBe(true);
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
		});
		expect(sources.jev).toBe(true);
		expect(sources.llm).toBe(true);
	});
});
