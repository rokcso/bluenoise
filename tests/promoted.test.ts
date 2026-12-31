// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { isCardAd, isMediaAd, isPromotedPost } from "@/src/content/promoted";

function attachFiber(el: Element, props: Record<string, unknown>): void {
	(el as unknown as Record<string, unknown>).__reactFiber$test = {
		memoizedProps: props,
		return: null,
	};
}

describe("promoted post detection", () => {
	it("detects promoted posts via X's Relay fiber promotion prop", () => {
		const article = document.createElement("article");
		attachFiber(article, {
			promotion: { advertiserScreenName: "Acme", impressionId: "abc" },
		});

		expect(isPromotedPost(article)).toBe(true);
	});

	it("classifies media and external card ads on redesigned post DOM", () => {
		const article = document.createElement("article");
		article.innerHTML = `
			<div id="_r_1_-attachments">
				<a href="https://advertiser.example/offer"><img src="https://pbs.twimg.com/ad.jpg" /></a>
			</div>
		`;
		attachFiber(article, {
			promotion: { advertiserScreenName: "Acme" },
		});

		expect(isMediaAd(article)).toBe(true);
		expect(isCardAd(article)).toBe(true);
	});

	it("does not treat an x.com photo link as an external card ad", () => {
		const article = document.createElement("article");
		article.innerHTML = `
			<div id="_r_1_-attachments">
				<a href="https://x.com/Acme/status/123/photo/1"><img src="https://pbs.twimg.com/ad.jpg" /></a>
			</div>
		`;
		attachFiber(article, {
			promotion: { advertiserScreenName: "Acme" },
		});

		expect(isMediaAd(article)).toBe(true);
		expect(isCardAd(article)).toBe(false);
	});

	it("matches when legacy placementTracking wraps the article", () => {
		document.body.innerHTML = `
			<div data-testid="cellInnerDiv">
				<div data-testid="placementTracking">
					<article data-testid="tweet"></article>
				</div>
			</div>
		`;
		const article = document.querySelector("article");
		if (!article) throw new Error("missing article");
		expect(isPromotedPost(article)).toBe(true);
	});

	it("ignores placementTracking inside a normal post's media player", () => {
		document.body.innerHTML = `
			<div data-testid="cellInnerDiv">
				<article data-testid="tweet">
					<div data-testid="tweetPhoto">
						<div data-testid="placementTracking"></div>
					</div>
				</article>
			</div>
		`;
		const article = document.querySelector("article");
		if (!article) throw new Error("missing article");
		expect(isPromotedPost(article)).toBe(false);
	});
});
