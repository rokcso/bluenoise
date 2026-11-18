/**
 * Content-side AI-flavour detection: collect, ask, and hand the verdict to the
 * filter pipeline that already exists.
 *
 * There is deliberately no presentation of its own. A reply the detector is sure
 * about is filtered exactly like a keyword match — dimmed, collapsed or hidden
 * according to the one setting that decides how filtered things look — so the
 * feature adds a source of hits and nothing new to learn.
 *
 * The queue exists so a timeline that renders fifty replies produces one request
 * instead of fifty, and so a reply that scrolls past before the flush is never
 * paid for. A failed request is silence, never a pass: missing verdicts leave the
 * reply alone.
 */

import type { AiJudgeResponse } from "@/src/contracts/ai";
import { AI_MAX_BATCH, AI_MIN_SIGNAL_WEIGHTED } from "@/src/contracts/ai";
import { thresholdFor, verdictHides } from "@/src/domain/ai-prompt";
import { worthAsking } from "@/src/domain/ai-tells";

export interface AiSourceOptions {
	/** Current settings; read per batch so a change applies without a reload. */
	getConfig(): {
		enabled: boolean;
		sensitivity: "strict" | "standard" | "loose";
		/** Whether a model is configured at all. Local evidence alone cannot hide. */
		hasModel: boolean;
	};
	isDead(): boolean;
	isActive(): boolean;
	send(message: unknown): Promise<AiJudgeResponse | null>;
	log(event: string, details: Record<string, unknown>, level?: string): void;
	/** The post under discussion, when the page has one. */
	readParent?(): string;
	/** Apply a verdict that cleared the threshold as an ordinary filter hit. */
	applyFilter(article: Element, score: number): void;
	/** Weighted length, matching how X counts a character. */
	weightedLength(text: string): number;
}

export interface AiSource {
	/** Consider one reply. Ignored when the feature is off or the reply is thin. */
	consider(article: Element, text: string): void;
	/**
	 * Forget what is queued for the page being left.
	 *
	 * Reputation aside, the requests must describe what the reader is looking at:
	 * without this, replies queued on one thread were sent after navigating to the
	 * next, so the model was judging a page that was no longer open.
	 */
	dropQueued(): void;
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
		if (options.isDead()) return;
		if (inFlight) {
			// A queue that accumulated behind a slow request must not sit there until
			// the next mutation happens to schedule it again.
			if (queue.length) schedule();
			return;
		}
		const cfg = options.getConfig();
		if (!cfg.enabled || !options.isActive()) {
			queue = [];
			return;
		}
		// Drop replies the reader has scrolled away from or navigated past: asking
		// about a row that is no longer on the page spends a request on text nobody
		// is looking at, and is why a request could describe a different thread.
		queue = queue.filter((item) => item.article.isConnected);
		const batch = queue.slice(0, AI_MAX_BATCH);
		queue = queue.slice(batch.length);
		if (!batch.length) return;
		// Anything left over goes out on the next tick.
		if (queue.length) schedule();

		// Local evidence can label or gate, never hide: without a model there is
		// nothing to act on, and acting anyway would be guessing.
		if (!cfg.hasModel) return;

		const threshold = thresholdFor(cfg.sensitivity);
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
				// The post a reply answers is context the setting promises to send;
				// it was hardcoded empty, so the switch did nothing.
				parent: options.readParent?.() ?? "",
				items,
			});
			if (!response?.verdicts || response.ok === false) {
				options.log("ai.request-failed", {
					error: response?.error ?? "no-response",
					queued: batch.length,
				});
				return;
			}

			for (const [id, verdict] of Object.entries(response.verdicts)) {
				const item = ids.get(id);
				if (!item || !item.article.isConnected) continue;
				if (!verdictHides(verdict, threshold) || verdict.score === null)
					continue;
				options.applyFilter(item.article, verdict.score);
			}
		} finally {
			inFlight = false;
		}
	}

	return {
		dropQueued() {
			queue = [];
			if (timer) clearTimeout(timer);
			timer = undefined;
		},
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
