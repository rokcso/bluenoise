/**
 * On-page verdict labels for debugging.
 *
 * The settings page has a debug switch, but the log it produces lives in
 * DevTools — which means "did the AI pass actually run, and what did it decide
 * about *this* reply?" is still a question the page cannot answer. This module
 * answers it in place: when debug logging is on, every tweet gets a small chip
 * stating what BlueNoise concluded, including the ones it left alone.
 *
 * Why this is worth the DOM noise: a filter that silently does nothing is
 * indistinguishable from a filter that is switched off. For the AI passes in
 * particular, "the request failed" and "the model said no" looked identical from
 * the outside, which is exactly the confusion this removes.
 *
 * The chip is presentation only. It never changes a verdict, and `clearAll()`
 * removes every trace when the switch is turned off.
 */

import { t } from "@/lib/i18n";
import type { FilterReason } from "@/src/content/filter-reason";
import { rowOf } from "@/src/content/selectors";

/** Class on the chip element; also how `clearAll` finds them again. */
export const DEBUG_BADGE_CLASS = "bluenoise-debug-badge";
/** Marks the row a chip was attached to, so teardown can find it cheaply. */
const DEBUG_ROW_ATTR = "data-bluenoise-debug";

/** What `evaluate()` decided, in the terms the chip displays. */
export interface DebugVerdict {
	/** True when the tweet is the opened post, which is never filtered. */
	mainTweet: boolean;
	/** Hit marker, e.g. "keyword:user" or "ai:noise"; null when nothing matched. */
	hit: string | null;
	/** Reason attached to the hit, when there is one. */
	reason: FilterReason | null;
	/** The user allowlisted this account or rule. */
	whitelisted: boolean;
	/** No rule, account list or source was active for this article. */
	noActiveRules: boolean;
}

export interface DebugAnnotator {
	/** Show (or refresh) the chip for one tweet. */
	annotate(article: Element, verdict: DebugVerdict): void;
	/** Remove every chip this module wrote. */
	clearAll(): void;
}

/**
 * Short label for a reason. Deliberately terser than the user-facing filter
 * label: this is read while scanning a list, next to a source id.
 */
function reasonDetail(reason: FilterReason | null): string {
	if (!reason) return "";
	if (reason.category === "keyword") {
		return `${reason.kind === "regex" ? "regex" : "keyword"} ${reason.rule}`;
	}
	if (reason.category === "account") return `account ${reason.source}`;
	if (reason.category === "ai") {
		return `ai ${Math.round(reason.probability * 100)}%`;
	}
	if (reason.category === "behavior") {
		return `behavior ${reason.signal} ${reason.replies}`;
	}
	return `preset ${reason.type}`;
}

/** The line the chip shows: outcome first, then what produced it. */
export function describeVerdict(verdict: DebugVerdict): string {
	if (verdict.mainTweet) return t("debug_badge_main_tweet");
	if (verdict.whitelisted) return t("debug_badge_whitelisted");
	if (verdict.hit) {
		const detail = reasonDetail(verdict.reason);
		return detail
			? `${t("debug_badge_filtered")} · ${detail}`
			: t("debug_badge_filtered");
	}
	if (verdict.noActiveRules) return t("debug_badge_no_rules");
	return t("debug_badge_passed");
}

/** Colour tone, so the three outcomes are distinguishable at a glance. */
function toneOf(verdict: DebugVerdict): string {
	if (verdict.mainTweet || verdict.whitelisted) return "is-neutral";
	if (verdict.hit) return "is-filtered";
	return "is-passed";
}

export function createDebugAnnotator(): DebugAnnotator {
	function annotate(article: Element, verdict: DebugVerdict): void {
		const row = rowOf(article);
		let chip = row.querySelector<HTMLElement>(`.${DEBUG_BADGE_CLASS}`);
		if (!chip) {
			chip = document.createElement("span");
			chip.className = DEBUG_BADGE_CLASS;
			// Read-only text for the user, but it must not be clickable, focusable,
			// or announced as content — it is a diagnostic overlay.
			chip.setAttribute("aria-hidden", "true");
			row.setAttribute(DEBUG_ROW_ATTR, "");
			row.appendChild(chip);
		}
		const text = describeVerdict(verdict);
		const className = `${DEBUG_BADGE_CLASS} ${toneOf(verdict)}`;
		// Only write what changed: textContent assignment emits a characterData
		// mutation, and the observer re-scans on mutations — writing identical text
		// on every pass is how a diagnostic turns into a feedback loop.
		if (chip.textContent !== text) chip.textContent = text;
		if (chip.className !== className) chip.className = className;
	}

	function clearAll(): void {
		for (const chip of document.querySelectorAll(`.${DEBUG_BADGE_CLASS}`)) {
			chip.remove();
		}
		for (const row of document.querySelectorAll(`[${DEBUG_ROW_ATTR}]`)) {
			row.removeAttribute(DEBUG_ROW_ATTR);
		}
	}

	return { annotate, clearAll };
}
