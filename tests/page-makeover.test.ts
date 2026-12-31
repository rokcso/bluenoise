// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
	createPageMakeoverController,
	findNewPostsPromptButton,
	isMobileLiveDockRail,
	isSplitPaneAppPath,
	reconcileHiddenElements,
} from "@/src/content/page-makeover";
import { defaultConfig } from "@/src/domain/defaults";

const SAMPLE_BIRD_SVG =
	'<svg viewBox="0 0 248 204"><path fill="#1d9bf0" d="M10 10 L20 20"/></svg>';

beforeEach(() => {
	document.documentElement.className = "";
	for (const attr of [...document.documentElement.attributes]) {
		document.documentElement.removeAttribute(attr.name);
	}
	document.body.innerHTML = "";
	document.title = "主页 / X";
});

describe("new posts prompt detection", () => {
	it("hides the button when X wraps the pill contents in a div", () => {
		document.body.innerHTML = `
			<button id="pill-btn">
				<div>
					<div data-testid="userAvatars"></div>
					<div id="pill-label">See new posts</div>
				</div>
			</button>
		`;
		const button = document.getElementById("pill-btn");
		const label = document.getElementById("pill-label");
		if (!label) throw new Error("missing label");
		expect(findNewPostsPromptButton(label)).toBe(button);
	});
});

describe("mobile live dock detection", () => {
	function railWithLabel(label: string): Element {
		const rail = document.createElement("div");
		const btn = document.createElement("button");
		btn.setAttribute("aria-label", label);
		rail.append(btn);
		return rail;
	}

	it.each(["Broadcast, host", "Space, topic", "直播，主持人", "空间, 话题"])(
		"recognizes a live button labelled %s",
		(label) => {
			expect(isMobileLiveDockRail(railWithLabel(label))).toBe(true);
		},
	);

	it("does not treat an unrelated swipeable list as a live dock", () => {
		expect(isMobileLiveDockRail(railWithLabel("Open profile"))).toBe(false);
	});
});

describe("incremental makeover visibility", () => {
	it("does not reveal an element that remains hidden across applies", () => {
		const target = document.createElement("div");
		let setCount = 0;
		const origSet = target.setAttribute.bind(target);
		target.setAttribute = (name, value) => {
			setCount += 1;
			origSet(name, value);
		};

		let hidden = reconcileHiddenElements(new Set(), new Set([target]));
		hidden = reconcileHiddenElements(hidden, new Set([target]));

		expect(setCount).toBe(1);
		expect(hidden.has(target)).toBe(true);
	});
});

describe("page makeover controller on redesigned X", () => {
	it("sets and clears root attributes for all layout and cleanup options", () => {
		const controller = createPageMakeoverController({
			birdSvg: SAMPLE_BIRD_SVG,
			isStatusPage: () => false,
		});
		const cfg = {
			...defaultConfig(),
			pageCleanupEnabled: true,
			collapseSidebar: true,
			hideRightSidebar: true,
			mainColumnWidth: "wide" as const,
			hideNavExtras: true,
			hideForYouTab: true,
			hideTopicTabs: true,
			hidePostMetrics: true,
			hidePostGrokButton: true,
			hideGrokButton: true,
			hideMessageButton: true,
		};

		controller.apply(cfg);

		expect(
			document.documentElement.hasAttribute("data-bluenoise-collapse-sidebar"),
		).toBe(true);
		expect(
			document.documentElement.hasAttribute(
				"data-bluenoise-hide-right-sidebar",
			),
		).toBe(true);
		expect(
			document.documentElement.getAttribute("data-bluenoise-column-width"),
		).toBe("wide");
		expect(
			document.documentElement.hasAttribute("data-bluenoise-hide-nav-extras"),
		).toBe(true);
		expect(
			document.documentElement.hasAttribute("data-bluenoise-hide-for-you-tab"),
		).toBe(true);
		expect(
			document.documentElement.hasAttribute("data-bluenoise-hide-topic-tabs"),
		).toBe(true);
		expect(
			document.documentElement.hasAttribute("data-bluenoise-hide-post-metrics"),
		).toBe(true);
		expect(
			document.documentElement.hasAttribute("data-bluenoise-hide-post-grok"),
		).toBe(true);

		controller.reset();

		expect(
			document.documentElement.hasAttribute("data-bluenoise-collapse-sidebar"),
		).toBe(false);
		expect(
			document.documentElement.hasAttribute(
				"data-bluenoise-hide-right-sidebar",
			),
		).toBe(false);
		expect(
			document.documentElement.hasAttribute("data-bluenoise-column-width"),
		).toBe(false);
		expect(
			document.documentElement.hasAttribute("data-bluenoise-hide-post-grok"),
		).toBe(false);
	});

	it("mounts a reversible blue bird sibling SVG without mutating X's multi-layer logo", () => {
		document.body.innerHTML = `
			<a aria-label="X" href="/home">
				<svg id="native-x-logo" viewBox="0 0 240 240">
					<defs><clipPath id="c"><path d="M0 0"/></clipPath></defs>
					<g><path d="M1 1"/></g>
				</svg>
			</a>
		`;
		const controller = createPageMakeoverController({
			birdSvg: SAMPLE_BIRD_SVG,
			isStatusPage: () => false,
		});
		const cfg = {
			...defaultConfig(),
			pageCleanupEnabled: true,
			useBlueBird: true,
		};

		controller.apply(cfg);

		const nativeSvg = document.getElementById("native-x-logo");
		if (!nativeSvg) throw new Error("missing native logo");
		const birdSvg = document.querySelector("svg[data-bluenoise-bird-logo]");
		expect(nativeSvg.hasAttribute("data-bluenoise-replaced-logo")).toBe(true);
		expect(nativeSvg.querySelector("clipPath path")?.getAttribute("d")).toBe(
			"M0 0",
		);
		expect(birdSvg).not.toBeNull();
		expect(birdSvg?.querySelector("path")?.getAttribute("d")).toBe(
			"M10 10 L20 20",
		);

		controller.apply({ ...cfg, useBlueBird: false });
		expect(nativeSvg.hasAttribute("data-bluenoise-replaced-logo")).toBe(false);
		expect(document.querySelector("svg[data-bluenoise-bird-logo]")).toBeNull();
	});

	it("hides Relevant people card on status pages and restores it on reset", () => {
		document.body.innerHTML = `
			<div data-app-frame>
				<main><article>Main post</article></main>
				<section id="relevant"><h2>相关用户</h2><div>User A</div></section>
				<section id="trends"><h2>有什么新鲜事</h2><div>Trend</div></section>
			</div>
		`;
		const controller = createPageMakeoverController({
			birdSvg: SAMPLE_BIRD_SVG,
			isStatusPage: () => true,
		});
		controller.apply({
			...defaultConfig(),
			pageCleanupEnabled: true,
			hideRelevantPeople: true,
		});

		expect(
			document
				.getElementById("relevant")
				?.hasAttribute("data-bluenoise-custom-hidden"),
		).toBe(true);
		expect(
			document
				.getElementById("trends")
				?.hasAttribute("data-bluenoise-custom-hidden"),
		).toBe(false);

		controller.reset();
		expect(
			document
				.getElementById("relevant")
				?.hasAttribute("data-bluenoise-custom-hidden"),
		).toBe(false);
	});

	it("hides Discover more and trailing virtualized rows on status pages", () => {
		document.body.innerHTML = `
			<div data-app-frame>
				<main>
					<li data-index="0" id="r0"><article>Reply</article></li>
					<li data-index="1" id="r1"><h2>发现更多</h2></li>
					<li data-index="2" id="r2"><article>Suggested post</article></li>
				</main>
			</div>
		`;
		const controller = createPageMakeoverController({
			birdSvg: SAMPLE_BIRD_SVG,
			isStatusPage: () => true,
		});
		controller.apply({
			...defaultConfig(),
			pageCleanupEnabled: true,
			hideDiscoverMore: true,
		});

		expect(
			document
				.getElementById("r0")
				?.hasAttribute("data-bluenoise-custom-hidden"),
		).toBe(false);
		expect(
			document
				.getElementById("r1")
				?.hasAttribute("data-bluenoise-custom-hidden"),
		).toBe(true);
		expect(
			document
				.getElementById("r2")
				?.hasAttribute("data-bluenoise-custom-hidden"),
		).toBe(true);
	});

	it("mounts the mobile blue bird inside x-button-slot alongside the native logo", () => {
		document.body.innerHTML = `
			<a aria-label="X" href="/home">
				<span class="x-button-slot" id="slot">
					<svg id="mobile-x-logo" viewBox="0 0 24 24"><path d="M0 0"/></svg>
				</span>
			</a>
		`;
		const controller = createPageMakeoverController({
			birdSvg: SAMPLE_BIRD_SVG,
			isStatusPage: () => false,
		});
		controller.apply({
			...defaultConfig(),
			pageCleanupEnabled: true,
			useBlueBird: true,
		});

		const slot = document.getElementById("slot");
		expect(slot?.querySelector("svg[data-bluenoise-bird-logo]")).not.toBeNull();
	});

	it("identifies split-pane app paths where right-sidebar hiding must stand down", () => {
		expect(isSplitPaneAppPath("/settings")).toBe(true);
		expect(isSplitPaneAppPath("/settings/account")).toBe(true);
		expect(isSplitPaneAppPath("/i/chat")).toBe(true);
		expect(isSplitPaneAppPath("/messages/123")).toBe(true);
		expect(isSplitPaneAppPath("/home")).toBe(false);
		expect(isSplitPaneAppPath("/ZacharyZhang/status/123")).toBe(false);
	});
});
