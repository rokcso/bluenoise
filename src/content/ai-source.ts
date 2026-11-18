/**
 * Content-side AI-flavour detection: collect, ask, then label or filter.
 *
 * The queue exists so a timeline that renders fifty replies produces one request
 * instead of fifty, and so a reply that scrolls past before the batch flushes is
 * simply never paid for.
 *
 * Two rules this module exists to enforce:
 *
 *  - a verdict never hides anything unless the user asked for that. In `label`
 *    mode the reply keeps its place and gets a small note saying what was found.
 *  - a failed request is silence, not a pass. Missing verdicts leave the reply
 *    alone; they are never read as "this one is clean".
 */

import type { AiJudgeResponse, AiVerdict } from "@/src/contracts/ai";
import { AI_MAX_BATCH, AI_MIN_SIGNAL_WEIGHTED } from "@/src/contracts/ai";
import { thresholdFor, verdictHides } from "@/src/domain/ai-prompt";
import { scanAiTells, worthAsking } from "@/src/domain/ai-tells";

export interface AiSourceOptions {
	/** Current settings; read per batch so a change applies without a reload. */
	getConfig(): {
		enabled: boolean;
		mode: "label" | "filter";
		sensitivity: "strict" | "standard" | "loose";
		/** Whether a model is configured at all. */
		hasModel: boolean;
	};
	isDead(): boolean;
	isActive(): boolean;
	send(message: unknown): Promise<AiJudgeResponse | null>;
	log(event: string, details: Record<string, unknown>, level?: string): void;
	/** Draw the note, with or without a model verdict. */
	markLabel(
		article: Element,
		info: { score: number | null; tells: string[]; filtered: boolean },
	): void;
	/** Turn a strong verdict into an ordinary filter hit. */
	applyFilter(article: Element, score: number, tells: string[]): void;
	/** Weighted length, matching how X counts a character. */
	weightedLength(text: string): number;
}

export interface AiSource {
	/** Consider one reply. Ignored when the feature is off or the reply is thin. */
	consider(article: Element, text: string): void;
	/** Send what has accumulated. Safe to call when the queue is empty. */
	flush(): Promise<void>;
	/** Drop everything pending and detach. */
	clear(): void;
}

interface Queued {
	article: Element;
	text: string;
}

/** How long to wait for more replies before spending a request. */
export const AI_QUEUE_DELAY_MS = 600;

export function createAiSource(options: AiSourceOptions): AiSource {
	let queue: Queued[] = [];
	let timer: ReturnType<typeof setTimeout> | undefined;
	let inFlight = false;
	let sequence = 0;

	function clear(): void {
		if (timer) clearTimeout(timer);
		timer = undefined;
		queue = [];
	}

	function schedule(): void {
		if (timer) return;
		timer = setTimeout(() => {
			timer = undefined;
			void flush();
		}, AI_QUEUE_DELAY_MS);
	}

	async function flush(): Promise<void> {
		if (inFlight || options.isDead()) return;
		const cfg = options.getConfig();
		if (!cfg.enabled || !options.isActive()) {
			queue = [];
			return;
		}
		const batch = queue.slice(0, AI_MAX_BATCH);
		queue = queue.slice(batch.length);
		if (!batch.length) return;
		// Anything left over goes out on the next tick.
		if (queue.length) schedule();

		const threshold = thresholdFor(cfg.sensitivity);

		if (!cfg.hasModel) {
			// Local-only mode: label what the lexical tells found, hide nothing.
			// No tells means no evidence, and a label with no evidence would be a
			// claim about the text that nothing in this browser supports.
			for (const item of batch) {
				const local = localOnly(item.text);
				if (local.tells.length) options.markLabel(item.article, local);
			}
			return;
		}

		inFlight = true;
		try {
			const ids = new Map<string, Queued>();
			const items = batch.map((item, index) => {
				const id = `r${++sequence}-${index}`;
				ids.set(id, item);
				return { id, text: item.text };
			});

			const response = await options.send({
				type: "BLUENOISE_AI_JUDGE",
				parent: "",
				items,
			});
			if (!response?.ok && !response?.verdicts) {
				options.log("ai.request-failed", {
					error: response?.error ?? "no-response",
					queued: batch.length,
				});
				// No verdict: leave the replies alone rather than imply they passed.
				for (const item of batch) {
					if (!item.article.isConnected) continue;
					const local = localOnly(item.text);
					// Only the lexical evidence is left, and only when there is some:
					// a failed request must not look like "this reply passed".
					if (local.tells.length) options.markLabel(item.article, local);
				}
				return;
			}

			for (const [id, verdict] of Object.entries(response.verdicts ?? {})) {
				const item = ids.get(id);
				if (!item || !item.article.isConnected) continue;
				applyVerdict(item, verdict, threshold, cfg.mode);
			}
		} finally {
			inFlight = false;
		}
	}

	function applyVerdict(
		item: Queued,
		verdict: AiVerdict,
		threshold: number,
		mode: "label" | "filter",
	): void {
		const tells = verdict.tells ?? [];
		const hides = mode === "filter" && verdictHides(verdict, threshold);
		if (hides && verdict.score !== null) {
			options.applyFilter(item.article, verdict.score, tells);
			return;
		}
		// Label mode, an abstention, or a score under the threshold: show what was
		// found and leave the reply where it is.
		if (verdict.score === null && !tells.length) return;
		options.markLabel(item.article, {
			score: verdict.score,
			tells,
			filtered: false,
		});
	}

	/** What the lexical scan found, with no model opinion attached. */
	function localOnly(text: string): {
		score: number | null;
		tells: string[];
		filtered: boolean;
	} {
		return {
			score: null,
			tells: scanAiTells(text).map((hit) => hit.id),
			filtered: false,
		};
	}

	return {
		consider(article, text) {
			const cfg = options.getConfig();
			if (!cfg.enabled || options.isDead() || !options.isActive()) return;
			if (!text.trim()) return;
			if (
				!worthAsking(text, options.weightedLength(text), AI_MIN_SIGNAL_WEIGHTED)
			)
				return;
			queue.push({ article, text });
			schedule();
		},
		flush,
		clear,
	};
}
