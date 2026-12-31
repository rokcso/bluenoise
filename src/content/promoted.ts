import { hasFiberPromotion } from "@/src/content/fiber";
import {
	CARD_SEL,
	CELL_SEL,
	MEDIA_SEL,
	PLACEMENT_SEL,
} from "@/src/content/selectors";

/** X marks promoted articles via Relay fiber `promotion` props (or legacy placementTracking wrappers). */
export function isPromotedPost(article: Element): boolean {
	if (hasFiberPromotion(article)) return true;

	const cell = article.closest(CELL_SEL);
	if (!cell) return false;

	let node = article.parentElement;
	while (node) {
		if (node.matches(PLACEMENT_SEL)) return true;
		if (node === cell) return false;
		node = node.parentElement;
	}
	return false;
}

/** A promoted post whose payload is a video or image. */
export function isMediaAd(article: Element): boolean {
	return isPromotedPost(article) && Boolean(article.querySelector(MEDIA_SEL));
}

/** A promoted post whose payload is a link card. */
export function isCardAd(article: Element): boolean {
	if (!isPromotedPost(article)) return false;
	for (const card of article.querySelectorAll(CARD_SEL)) {
		const href = card.getAttribute("href");
		if (!href) return true;
		try {
			const host = new URL(href).hostname;
			if (host !== "x.com" && host !== "twitter.com") return true;
		} catch {
			return true;
		}
	}
	return false;
}
