// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
	createDebugAnnotator,
	DEBUG_BADGE_CLASS,
	type DebugVerdict,
	describeVerdict,
} from "@/src/content/debug-annotation";
import { installChromeMock } from "./helpers/chrome-mock";

// `t()` reads the message catalog through chrome.i18n.
installChromeMock();

function verdict(over: Partial<DebugVerdict> = {}): DebugVerdict {
	return {
		mainTweet: false,
		hit: null,
		reason: null,
		whitelisted: false,
		noActiveRules: false,
		...over,
	};
}

describe("debug chip wording", () => {
	it("says what produced a filtered verdict", () => {
		expect(
			describeVerdict(
				verdict({
					hit: "keyword:user",
					reason: {
						category: "keyword",
						kind: "plain",
						rule: "加微信",
						source: "user",
					},
				}),
			),
		).toContain("加微信");
		expect(
			describeVerdict(
				verdict({
					hit: "ai:noise",
					reason: { category: "ai", probability: 0.93 },
				}),
			),
		).toContain("93%");
		expect(
			describeVerdict(
				verdict({
					hit: "behavior:farm",
					reason: {
						category: "behavior",
						signal: "burst",
						replies: 8,
						windowSeconds: 60,
					},
				}),
			),
		).toContain("burst");
	});

	it("distinguishes the reasons a tweet was left alone", () => {
		const passed = describeVerdict(verdict());
		const whitelisted = describeVerdict(verdict({ whitelisted: true }));
		const noRules = describeVerdict(verdict({ noActiveRules: true }));
		const main = describeVerdict(verdict({ mainTweet: true }));

		// These are different situations and must not read the same.
		expect(new Set([passed, whitelisted, noRules, main]).size).toBe(4);
	});

	it("prefers the main-tweet explanation over anything else", () => {
		expect(describeVerdict(verdict({ mainTweet: true, hit: "ai:noise" }))).toBe(
			describeVerdict(verdict({ mainTweet: true })),
		);
	});
});

describe("debug chip DOM", () => {
	beforeEach(() => {
		document.body.innerHTML = `
			<div data-testid="cellInnerDiv" id="row">
				<article id="tweet"><span>hello</span></article>
			</div>`;
	});

	it("writes one chip on the row, not on the article", () => {
		const annotator = createDebugAnnotator();
		annotator.annotate(document.getElementById("tweet")!, verdict());
		const chips = document.querySelectorAll(`.${DEBUG_BADGE_CLASS}`);
		expect(chips).toHaveLength(1);
		expect(chips[0]?.parentElement?.id).toBe("row");
		annotator.clearAll();
	});

	it("updates in place instead of stacking chips on re-evaluation", () => {
		const annotator = createDebugAnnotator();
		const tweet = document.getElementById("tweet")!;
		annotator.annotate(tweet, verdict());
		annotator.annotate(
			tweet,
			verdict({
				hit: "ai:noise",
				reason: { category: "ai", probability: 0.91 },
			}),
		);
		const chips = document.querySelectorAll(`.${DEBUG_BADGE_CLASS}`);
		expect(chips).toHaveLength(1);
		expect(chips[0]?.textContent).toContain("91%");
		annotator.clearAll();
	});

	it("tones the chip by outcome", () => {
		const annotator = createDebugAnnotator();
		const tweet = document.getElementById("tweet")!;
		annotator.annotate(tweet, verdict());
		expect(
			document.querySelector(`.${DEBUG_BADGE_CLASS}`)?.className,
		).toContain("is-passed");
		annotator.annotate(
			tweet,
			verdict({
				hit: "keyword:user",
				reason: {
					category: "keyword",
					kind: "plain",
					rule: "x",
					source: "user",
				},
			}),
		);
		expect(
			document.querySelector(`.${DEBUG_BADGE_CLASS}`)?.className,
		).toContain("is-filtered");
		annotator.clearAll();
	});

	it("leaves nothing behind after clearAll", () => {
		const annotator = createDebugAnnotator();
		annotator.annotate(document.getElementById("tweet")!, verdict());
		annotator.clearAll();
		expect(document.querySelectorAll(`.${DEBUG_BADGE_CLASS}`)).toHaveLength(0);
		expect(document.querySelectorAll("[data-bluenoise-debug]")).toHaveLength(0);
	});
});
