/**
 * The AI note: a small, quiet line under a reply the detector flagged.
 *
 * This is not the debug chip that was removed in 0.6.1. That one annotated every
 * tweet for the developer; this one appears only when there is something to say,
 * and it says what was actually found — "对比框架" rather than "AI 0.83".
 *
 * Label mode is the whole reason this module is separate from marking.ts: a
 * labelled reply keeps its place, its text and its interactions. Only the filter
 * mode goes through the ordinary presentation pipeline.
 */

import { t } from "@/lib/i18n";
import { rowOf } from "@/src/content/selectors";

/** Class on the note; also how teardown and re-labelling find it again. */
export const AI_LABEL_CLASS = "bluenoise-ai-label";

/** Marks the row that carries a note, so teardown can find it cheaply. */
const AI_ROW_ATTR = "data-bluenoise-ai-label";

export interface AiLabelInfo {
	/** Model score 0-100, or null when only local evidence exists. */
	score: number | null;
	/** Tell ids, translated into the interface's own words. */
	tells: string[];
	filtered: boolean;
}

export interface AiLabeler {
	mark(article: Element, info: AiLabelInfo): void;
	clearAll(): void;
}

/** Readable names for the tells; unknown ids are dropped rather than shown raw. */
function tellText(ids: string[]): string {
	const known = ids.filter((id) => t(`ai_tell_${id}`) !== `ai_tell_${id}`);
	return known
		.slice(0, 3)
		.map((id) => t(`ai_tell_${id}`))
		.join(t("ai_tell_separator"));
}

export function aiLabelText(info: AiLabelInfo): string {
	const tells = tellText(info.tells);
	if (info.score !== null) {
		const base = t("ai_label", String(info.score));
		return tells ? `${base}${t("ai_label_between")}${tells}` : base;
	}
	const base = t("ai_label_local");
	return tells ? `${base}${t("ai_label_between")}${tells}` : base;
}

export function createAiLabeler(): AiLabeler {
	function rowFor(article: Element): Element | null {
		return rowOf(article);
	}

	function mark(article: Element, info: AiLabelInfo): void {
		const row = rowFor(article);
		if (!row) return;
		let label = row.querySelector<HTMLElement>(`.${AI_LABEL_CLASS}`);
		if (!label) {
			label = document.createElement("div");
			label.className = AI_LABEL_CLASS;
			// A diagnostic for the reader, not content: never focusable, never read
			// out as if it were part of the post.
			label.setAttribute("aria-hidden", "true");
			row.setAttribute(AI_ROW_ATTR, "");
			row.appendChild(label);
		}
		const text = aiLabelText(info);
		// Writing identical text on every pass would emit a mutation the observer
		// then reacts to; only write when the words actually changed.
		if (label.textContent !== text) label.textContent = text;
		const tone = info.filtered ? "is-filtered" : "is-labelled";
		const className = `${AI_LABEL_CLASS} ${tone}`;
		if (label.className !== className) label.className = className;
	}

	function clearAll(): void {
		for (const label of document.querySelectorAll(`.${AI_LABEL_CLASS}`)) {
			label.remove();
		}
		for (const row of document.querySelectorAll(`[${AI_ROW_ATTR}]`)) {
			row.removeAttribute(AI_ROW_ATTR);
		}
	}

	return { mark, clearAll };
}
