import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(
	new URL("../src/content/content.css", import.meta.url),
	"utf8",
);

describe("collapsed navigation sidebar styles", () => {
	it("drives X's native sidebar expansion CSS variables instead of mutating classes", () => {
		expect(css).toContain(
			"[data-bluenoise-collapse-sidebar] [data-app-frame-nav] > div",
		);
		expect(css).toContain("--x-sidebar-open: 0 !important;");
		expect(css).toContain("--x-sidebar-expanded: 0 !important;");
	});
});

describe("layout width and right-sidebar cleanup", () => {
	it("overrides X's native --x-main-column-width token for wide layouts", () => {
		expect(css).toContain(
			'[data-bluenoise-column-width="wide"] [data-app-frame]',
		);
		expect(css).toContain("--x-main-column-width: 720px !important;");
		expect(css).toContain(
			'[data-bluenoise-column-width="xwide"] [data-app-frame]',
		);
		expect(css).toContain("--x-main-column-width: 820px !important;");
	});

	it("scopes right-sidebar hiding to auxiliary sidebar panes without matching Settings search boxes", () => {
		expect(css).toContain("[data-bluenoise-hide-right-sidebar]");
		expect(css).toContain("[data-who-to-follow]");
		expect(css).toContain('nav a[href$="/tos"]');
		expect(css).not.toContain('[data-testid="SearchBox_Search_Input"]');
	});

	it("supports hiding the Grok tab and unread dots on X's mobile bottom bar", () => {
		expect(css).toContain("[data-bottom-bar]");
		expect(css).toMatch(
			/\[data-bottom-bar\]\s*>\s*div:has\(>\s*a\[href="\/i\/grok"\]\)/,
		);
	});
});

describe("redesigned X distraction rules", () => {
	it("targets Grok and Chat launchers in the floating xds-dock", () => {
		expect(css).toContain(
			'[data-slot="xds-dock-window"]:has([data-icon="icon-logo-grok"])',
		);
		expect(css).toContain(
			'[data-slot="xds-dock-window"]:has([data-icon="icon-chat"])',
		);
	});

	it("hides in-post Grok explain buttons without hiding sibling Bookmark/Share wrappers", () => {
		expect(css).toMatch(
			/\[data-bluenoise-hide-post-grok\]\s+article\s+button:has\(\[data-icon="icon-logo-grok"\]\)/,
		);
		expect(css).not.toContain(
			'div:has(> button > span > svg[data-icon="icon-logo-grok"])',
		);
	});

	it("never nests :has() inside :has() (invalid in CSS Selectors Level 4)", () => {
		// Find every `:has(` and verify no nested `:has(` appears before its matching `)`.
		for (
			let i = css.indexOf(":has(");
			i !== -1;
			i = css.indexOf(":has(", i + 5)
		) {
			let depth = 0;
			let body = "";
			for (let j = i + 4; j < css.length; j++) {
				const ch = css[j];
				if (ch === "(") depth++;
				else if (ch === ")") depth--;
				body += ch;
				if (depth === 0) break;
			}
			expect(body.slice(1, -1)).not.toContain(":has(");
		}
	});

	it("hides non-core left navigation entries without touching Home or Notifications", () => {
		expect(css).toContain("[data-bluenoise-hide-nav-extras]");
		expect(css).toContain('[href="/i/grok"]');
		expect(css).toContain('[href="/i/money"]');
		expect(css).toContain('[href="/i/calls"]');
		expect(css).toContain('[href="/compose/articles"]');
	});

	it("supports hiding the For You tab and extra topic tabs", () => {
		expect(css).toContain(
			'[data-bluenoise-hide-for-you-tab]\n\t[data-page-header]\n\t[role="tab"][data-pinned-timeline="for-you"]',
		);
		expect(css).toContain(
			'[data-bluenoise-hide-topic-tabs]\n\t[data-page-header]\n\t[role="tab"]:not([data-pinned-timeline])',
		);
	});

	it("hides sidebar sports score cards and Premium prompts", () => {
		expect(css).toContain("[data-bluenoise-hide-sports]");
		expect(css).toContain('div:has(> [data-testid$="_scores_sidebar"])');
		expect(css).toContain("[data-bluenoise-hide-premium-feature-prompt]");
		expect(css).toContain('a[href^="/i/premium"]');
		expect(css).not.toContain("你已解锁");
	});
});

describe("hover reveal styles", () => {
	it("uses an in-place overlay instead of a cloned tweet layer", () => {
		expect(css).toContain(".bluenoise-filtered.bluenoise-revealing::after");
		expect(css).toContain("mask-image: radial-gradient(");
		expect(css).not.toContain(".bluenoise-reveal {");
	});

	it("switches reveal and blur atomically without an opacity transition", () => {
		expect(css).not.toContain("transition: opacity");
		expect(css).not.toContain("filter 0.2s ease");
	});
});

describe("dim mode", () => {
	it("dims with opacity only, without per-row blur or backdrop filters", () => {
		expect(css).toContain("opacity: var(--bluenoise-opacity)");
		expect(css).not.toContain("filter: blur(6px)");
		expect(css).not.toContain("backdrop-filter");
	});

	it("keeps the reveal veil above the tweet's z-indexed content", () => {
		expect(css).toContain("isolation: isolate");
	});

	it("keeps the reveal veil as dim as the resting content", () => {
		expect(css).toContain("calc(1 - var(--bluenoise-opacity))");
	});
});

describe("collapsed filtering styles", () => {
	it("keeps the source row mounted behind a reversible placeholder", () => {
		expect(css).toContain('[data-bluenoise-mode="collapse"]');
		expect(css).toContain(":not(.bluenoise-collapse-placeholder)");
		expect(css).toContain(".bluenoise-collapse-expanded");
		expect(css).not.toContain(
			'[data-bluenoise-mode="collapse"] .bluenoise-filtered {\n\tdisplay: none',
		);
	});

	it("uses the post divider only while the source content is collapsed", () => {
		expect(css).toContain(
			`.bluenoise-filtered:not(.bluenoise-collapse-expanded)
	> .bluenoise-collapse-placeholder`,
		);
		expect(css).not.toContain(
			".bluenoise-collapse-expanded > .bluenoise-collapse-placeholder",
		);
	});

	it("softens collapse transitions and respects reduced motion", () => {
		expect(css).toContain("@keyframes bluenoise-collapse-enter");
		expect(css).toContain("prefers-reduced-motion: reduce");
		expect(css).toContain("animation: none");
	});
});
