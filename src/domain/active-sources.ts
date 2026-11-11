/**
 * Which filtering sources are active for a configuration.
 *
 * Three places need this answer: the evaluator (should this reply be handed to
 * the worker), the content script (should the queue flush), and the worker
 * (which channels to run). They were written separately and drifted — enabling
 * only the preference pass queued nothing at all, and the pass ran zero times
 * while looking switched on.
 *
 * One predicate, consumed by all three, is what keeps a fourth source from
 * re-introducing the same class of bug.
 */

import type { AppConfig } from "@/src/contracts/config";
import { llmCriteriaUsable } from "@/src/domain/ai-llm";

export interface ActiveSources {
	/** Judgment pass: asks a model for a calibrated probability. */
	jev: boolean;
	/** Preference pass: applies a written criterion, or the AI-writing rubric. */
	llm: boolean;
	/** Whether any AI pass should receive replies at all. */
	ai: boolean;
	/** Reply-farm detection: local only, no model. */
	behavior: boolean;
}

export type SourceConfig = Pick<
	AppConfig,
	| "aiFilterEnabled"
	| "aiLlmEnabled"
	| "aiLlmPreference"
	| "aiLlmAiWriting"
	| "behaviorFilterEnabled"
>;

export function resolveActiveSources(cfg: SourceConfig): ActiveSources {
	const jev = cfg.aiFilterEnabled;
	// A pass with no criterion cannot do anything, so it does not count as active:
	// queueing for it would only produce a request the worker must reject.
	const llm =
		cfg.aiLlmEnabled &&
		llmCriteriaUsable(cfg.aiLlmPreference, cfg.aiLlmAiWriting);
	return { jev, llm, ai: jev || llm, behavior: cfg.behaviorFilterEnabled };
}
