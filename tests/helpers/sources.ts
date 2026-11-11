import type { SourceConfig } from "@/src/domain/active-sources";

export { resolveActiveSources } from "@/src/domain/active-sources";

/** A neutral configuration; each test flips only what it is about. */
export const DEFAULT_LLM_FIXTURE: SourceConfig = {
	aiFilterEnabled: false,
	aiLlmEnabled: false,
	aiLlmPreference: "",
	aiLlmAiWriting: true,
	behaviorFilterEnabled: false,
};
