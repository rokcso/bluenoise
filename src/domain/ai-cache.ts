/**
 * Cache keys for model verdicts.
 *
 * A verdict is only reusable under the exact question that produced it, so the
 * key is a function of the text, the model, and the rubric version. Leaving the
 * model out — which the first version of this feature did — means switching from
 * a cheap model to a strict one keeps answering with the cheap model's opinions.
 */

import { AI_RUBRIC_VERSION } from "@/src/domain/ai-prompt";

const INVISIBLE_CHARS_RE =
	/[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;

/** FNV-1a; two seeds keep accidental collisions negligible for our sizes. */
function fnv1a(text: string, seed: number): number {
	let hash = seed;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash;
}

/**
 * Text-only fingerprint.
 *
 * Normalized so a reply that differs only in whitespace, case or invisible
 * characters reuses the verdict it already paid for. It is a function of the
 * text alone because the content script computes some of these keys before the
 * worker ever sees them.
 */
export function aiFingerprint(text: string): string {
	const normalized = text
		.toLowerCase()
		.replace(INVISIBLE_CHARS_RE, "")
		.replace(/\s+/g, " ")
		.trim();
	const a = fnv1a(normalized, 0x811c9dc5).toString(36);
	const b = fnv1a(normalized, 0x01000193).toString(36);
	return `${normalized.length.toString(36)}-${a}${b}`;
}

/** The key a verdict is stored under: text + model + rubric version. */
export function aiCacheKey(text: string, model: string): string {
	const modelKey = model.trim().toLowerCase().replace(/\s+/g, "") || "default";
	return `${aiFingerprint(text)}@${modelKey}@v${AI_RUBRIC_VERSION}`;
}
