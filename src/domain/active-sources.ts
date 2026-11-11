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

export interface ActiveSources {
	/** Judgment pass: asks a model for a calibrated probability. */
	jev: boolean;
	/** Machine-writing pass: judges AI-generated prose, with an optional extra criterion. */
	llm: boolean;
	/** Whether any AI pass should receive replies at all. */
	ai: boolean;
	/** Reply-farm detection: local only, no model. */
	behavior: boolean;
}

export type SourceConfig = Pick<
	AppConfig,
	"aiFilterEnabled" | "aiLlmEnabled" | "behaviorFilterEnabled"
>;

export function resolveActiveSources(cfg: SourceConfig): ActiveSources {
	const jev = cfg.aiFilterEnabled;
	// The machine-writing pass always has its criterion, so the switch alone
	// decides whether it runs.
	const llm = cfg.aiLlmEnabled;
	return { jev, llm, ai: jev || llm, behavior: cfg.behaviorFilterEnabled };
}
