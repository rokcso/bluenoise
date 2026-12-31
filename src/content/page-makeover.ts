import type { AppConfig } from "@/src/contracts/config";

const PREMIUM_ATTR = "data-bluenoise-hide-premium";
const PREMIUM_FEATURE_PROMPT_ATTR =
	"data-bluenoise-hide-premium-feature-prompt";
const FOOTER_ATTR = "data-bluenoise-hide-footer";
const TRENDS_ATTR = "data-bluenoise-hide-trends";
const FOLLOW_ATTR = "data-bluenoise-hide-follow";
const TITLE_COUNT_ATTR = "data-bluenoise-hide-title-count";
const BADGES_ATTR = "data-bluenoise-hide-notification-badges";
const NEW_POSTS_ATTR = "data-bluenoise-hide-new-posts";
const GROK_ATTR = "data-bluenoise-hide-grok";
const POST_GROK_ATTR = "data-bluenoise-hide-post-grok";
const MESSAGE_ATTR = "data-bluenoise-hide-message";
const CUSTOM_HIDDEN_ATTR = "data-bluenoise-custom-hidden";
const SIDEBAR_ATTR = "data-bluenoise-collapse-sidebar";
const RIGHT_SIDEBAR_ATTR = "data-bluenoise-hide-right-sidebar";
const COLUMN_WIDTH_ATTR = "data-bluenoise-column-width";
const NAV_EXTRAS_ATTR = "data-bluenoise-hide-nav-extras";
const FOR_YOU_TAB_ATTR = "data-bluenoise-hide-for-you-tab";
const TOPIC_TABS_ATTR = "data-bluenoise-hide-topic-tabs";
const POST_METRICS_ATTR = "data-bluenoise-hide-post-metrics";
const SPORTS_ATTR = "data-bluenoise-hide-sports";

const LIVE_STREAMS_HEADING_RE = /^(?:X 上的直播|live on x)$/i;
const RELEVANT_PEOPLE_HEADING_RE = /^(?:相关用户|相关人士|relevant people)$/i;
const FOLLOW_HEADING_RE = /^(?:推荐关注|who to follow)$/i;
const DISCOVER_MORE_HEADING_RE = /^(?:发现更多|discover more)$/i;
const MOBILE_LIVE_BUTTON_RE =
	/^(?:Broadcast|Space|直播|广播|空间)(?:\s*[,，:]|\b)/i;

const LOGO_LINK_SEL = 'a[aria-label="X"]';
const BIRD_MARK = "data-bluenoise-bird-logo";
const REPLACED_LOGO_MARK = "data-bluenoise-replaced-logo";
const VIRTUAL_ROW_SEL =
	'li[data-index], div[data-index], [data-testid="cellInnerDiv"]';
const TITLE_COUNT_RE = /^\(\d+\+?\)\s*/;
const CLEAN_FAVICON = "https://x.com/favicon.ico";

export interface PageMakeoverController {
	apply(config: AppConfig): void;
	reset(): void;
}

export function findNewPostsPromptButton(label: Element): Element | null {
	const pill = label.parentElement;
	if (!pill?.querySelector('[data-testid="userAvatars"], img')) return null;
	return label.closest("button");
}

export function isMobileLiveDockRail(rail: Element): boolean {
	return [...rail.querySelectorAll("button[aria-label]")].some((button) =>
		MOBILE_LIVE_BUTTON_RE.test(button.getAttribute("aria-label") ?? ""),
	);
}

export function reconcileHiddenElements(
	previous: ReadonlySet<HTMLElement>,
	next: ReadonlySet<HTMLElement>,
): Set<HTMLElement> {
	for (const element of previous)
		if (!next.has(element)) element.removeAttribute(CUSTOM_HIDDEN_ATTR);
	for (const element of next)
		if (!previous.has(element)) element.setAttribute(CUSTOM_HIDDEN_ATTR, "");
	return new Set(next);
}

/** Split-pane app views whose second column is primary UI, not the right sidebar. */
export function isSplitPaneAppPath(pathname: string): boolean {
	return (
		pathname === "/settings" ||
		pathname.startsWith("/settings/") ||
		pathname === "/messages" ||
		pathname.startsWith("/messages/") ||
		pathname === "/i/chat" ||
		pathname.startsWith("/i/chat/")
	);
}

function findPrimaryColumn(): Element | null {
	return (
		document.querySelector("[data-app-frame] main") ??
		document.querySelector("main") ??
		document.querySelector('[data-testid="primaryColumn"]')
	);
}

export function createPageMakeoverController(options: {
	birdSvg: string;
	isStatusPage(): boolean;
}): PageMakeoverController {
	let cfg: AppConfig | null = null;
	let birdData: { viewBox: string; fill: string; path: string } | undefined;
	let titleBeforeCount = "";
	const originalFavicons = new Map<HTMLLinkElement, string>();
	let hiddenElements = new Set<HTMLElement>();

	function getBirdData(): { viewBox: string; fill: string; path: string } {
		if (birdData) return birdData;
		const doc = new DOMParser().parseFromString(
			options.birdSvg,
			"image/svg+xml",
		);
		const source = doc.querySelector("svg");
		const path = source?.querySelector("path");
		if (!source || !path) throw new Error("Invalid Twitter logo SVG");
		const next = {
			viewBox: source.getAttribute("viewBox") ?? "0 0 248 204",
			fill: path.getAttribute("fill") ?? "#1d9bf0",
			path: path.getAttribute("d") ?? "",
		};
		birdData = next;
		return next;
	}

	function createBirdSvg(): SVGSVGElement {
		const bird = getBirdData();
		const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		svg.setAttribute("viewBox", bird.viewBox);
		svg.setAttribute("aria-hidden", "true");
		svg.setAttribute(BIRD_MARK, "");
		svg.setAttribute("class", "bluenoise-bird-logo");
		const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
		path.setAttribute("d", bird.path);
		path.setAttribute("fill", bird.fill);
		svg.append(path);
		return svg;
	}

	function applyPageCustomizations(): void {
		if (!cfg) return;
		const enabled = cfg.pageCleanupEnabled;
		const nextHidden = new Set<HTMLElement>();
		const hide = (element: Element | null): void => {
			if (element instanceof HTMLElement) nextHidden.add(element);
		};
		const commitHidden = (): void => {
			hiddenElements = reconcileHiddenElements(hiddenElements, nextHidden);
		};

		// Title/favicon state must also be restored when the master switch is off.
		applyTitleAndFavicon();
		if (!enabled) {
			commitHidden();
			return;
		}

		const primary = findPrimaryColumn();

		if (cfg.hideRelevantPeople && options.isStatusPage()) {
			for (const section of document.querySelectorAll<HTMLElement>("section")) {
				if (section.querySelector("article")) continue;
				const heading = section.querySelector("h1, h2, h3");
				if (
					RELEVANT_PEOPLE_HEADING_RE.test(heading?.textContent?.trim() ?? "")
				) {
					hide(section);
				}
			}
		}

		if (cfg.hideTimelineFollowSuggestions && primary) {
			for (const row of primary.querySelectorAll<HTMLElement>(
				VIRTUAL_ROW_SEL,
			)) {
				if (row.querySelector("article")) continue;
				if (
					row.querySelector(
						'[data-who-to-follow], a[href^="/i/connect_people"]',
					)
				) {
					hide(row);
					continue;
				}
				const heading = row.querySelector("h2, h3");
				if (FOLLOW_HEADING_RE.test(heading?.textContent?.trim() ?? "")) {
					hide(row);
				}
			}
		}

		if (cfg.hideDiscoverMore && options.isStatusPage()) {
			const scope = primary ?? document;
			for (const heading of scope.querySelectorAll<HTMLElement>("h2, h3")) {
				if (!DISCOVER_MORE_HEADING_RE.test(heading.textContent?.trim() ?? ""))
					continue;
				const row = heading.closest<HTMLElement>(VIRTUAL_ROW_SEL);
				if (!row) continue;
				hide(row);
				// Discover more is the trailing recommendation block on a status page;
				// its virtualized entries render as following sibling rows.
				for (
					let next = row.nextElementSibling;
					next?.matches(VIRTUAL_ROW_SEL);
					next = next.nextElementSibling
				) {
					hide(next);
				}
			}
		}

		if (cfg.hideSportsScores) {
			for (const marker of document.querySelectorAll<HTMLElement>(
				'[data-testid$="_scores_sidebar"]',
			)) {
				hide(marker.closest("section") ?? marker.parentElement);
			}
		}

		if (cfg.hideLiveStreams) {
			for (const heading of document.querySelectorAll<HTMLElement>("h2, h3")) {
				if (!LIVE_STREAMS_HEADING_RE.test(heading.textContent?.trim() ?? ""))
					continue;
				const section = heading.closest<HTMLElement>("section");
				if (section && !section.querySelector("article")) {
					hide(section);
					continue;
				}
				const row = heading.closest<HTMLElement>(VIRTUAL_ROW_SEL);
				if (row) hide(row);
			}
			for (const rail of document.querySelectorAll<HTMLElement>(
				'#layers [data-testid="ScrollSnap-SwipeableList"]',
			)) {
				if (!isMobileLiveDockRail(rail)) continue;
				const dock = rail.closest<HTMLElement>("#layers > div") ?? rail;
				hide(dock);
			}
		}

		if (cfg.hideNewPostsPrompt && primary) {
			for (const label of primary.querySelectorAll<HTMLElement>(
				'[data-testid="pillLabel"]',
			)) {
				const button = findNewPostsPromptButton(label);
				if (button) hide(button);
			}
			// Redesigned X renders the "new posts" pill as a floating button carrying
			// stacked author avatars inside the main timeline column.
			for (const button of primary.querySelectorAll<HTMLButtonElement>(
				"button",
			)) {
				if (button.closest("article") || button.closest("[data-page-header]"))
					continue;
				if (button.closest("[data-composer]")) continue;
				const avatars = button.querySelectorAll('img[src*="profile_images"]');
				if (avatars.length >= 2) hide(button);
			}
		}

		commitHidden();
	}

	function applyTitleAndFavicon(): void {
		if (!cfg) return;
		const hide = cfg.pageCleanupEnabled && cfg.hideTitleCount;
		if (hide && document.title && TITLE_COUNT_RE.test(document.title)) {
			titleBeforeCount ||= document.title;
			document.title = document.title.replace(TITLE_COUNT_RE, "");
		} else if (!hide && titleBeforeCount) {
			if (!TITLE_COUNT_RE.test(document.title))
				document.title = titleBeforeCount;
			titleBeforeCount = "";
		}
		const links =
			document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
		if (hide) {
			for (const link of links) {
				if (!originalFavicons.has(link)) originalFavicons.set(link, link.href);
				link.href = CLEAN_FAVICON;
			}
		} else {
			for (const [link, href] of originalFavicons)
				if (link.isConnected) link.href = href;
			originalFavicons.clear();
		}
	}

	/**
	 * Mount a sibling bird SVG and hide X's native logo SVG rather than mutating
	 * paths in place. X's redesigned logo uses `<defs><clipPath>` and multiple
	 * `<g><path>` layers, which React reconciles back if edited inline.
	 */
	function applyLogo(): void {
		if (!cfg) return;
		const replace = cfg.pageCleanupEnabled && cfg.useBlueBird;
		for (const link of document.querySelectorAll<HTMLElement>(LOGO_LINK_SEL)) {
			const nativeSvg = link.querySelector<SVGSVGElement>(
				`svg:not([${BIRD_MARK}])`,
			);
			const birdSvg = link.querySelector<SVGSVGElement>(`svg[${BIRD_MARK}]`);
			if (replace) {
				if (nativeSvg && !nativeSvg.hasAttribute(REPLACED_LOGO_MARK)) {
					nativeSvg.setAttribute(REPLACED_LOGO_MARK, "");
				}
				if (!birdSvg) {
					const host = nativeSvg?.parentElement ?? link;
					host.append(createBirdSvg());
				}
			} else {
				birdSvg?.remove();
				nativeSvg?.removeAttribute(REPLACED_LOGO_MARK);
			}
		}
	}

	function setRootAttribute(
		name: string,
		value: boolean | string | null,
	): void {
		if (value === true) {
			document.documentElement.setAttribute(name, "");
		} else if (typeof value === "string" && value) {
			document.documentElement.setAttribute(name, value);
		} else {
			document.documentElement.removeAttribute(name);
		}
	}

	function apply(config: AppConfig): void {
		cfg = config;
		const enabled = config.pageCleanupEnabled;
		const splitPane = isSplitPaneAppPath(window.location.pathname);
		setRootAttribute(SIDEBAR_ATTR, enabled && config.collapseSidebar);
		setRootAttribute(
			RIGHT_SIDEBAR_ATTR,
			enabled && config.hideRightSidebar && !splitPane,
		);
		setRootAttribute(
			COLUMN_WIDTH_ATTR,
			enabled && config.mainColumnWidth !== "default" && !splitPane
				? config.mainColumnWidth
				: null,
		);
		setRootAttribute(NAV_EXTRAS_ATTR, enabled && config.hideNavExtras);
		setRootAttribute(FOR_YOU_TAB_ATTR, enabled && config.hideForYouTab);
		setRootAttribute(TOPIC_TABS_ATTR, enabled && config.hideTopicTabs);
		setRootAttribute(POST_METRICS_ATTR, enabled && config.hidePostMetrics);
		setRootAttribute(PREMIUM_ATTR, enabled && config.hidePremiumPromo);
		setRootAttribute(
			PREMIUM_FEATURE_PROMPT_ATTR,
			enabled && config.hidePremiumFeaturePrompt,
		);
		setRootAttribute(FOOTER_ATTR, enabled && config.hideFooter);
		setRootAttribute(TRENDS_ATTR, enabled && config.hideTrends);
		setRootAttribute(FOLLOW_ATTR, enabled && config.hideFollowSuggestions);
		setRootAttribute(TITLE_COUNT_ATTR, enabled && config.hideTitleCount);
		setRootAttribute(BADGES_ATTR, enabled && config.hideNotificationBadges);
		setRootAttribute(NEW_POSTS_ATTR, enabled && config.hideNewPostsPrompt);
		setRootAttribute(GROK_ATTR, enabled && config.hideGrokButton);
		setRootAttribute(POST_GROK_ATTR, enabled && config.hidePostGrokButton);
		setRootAttribute(MESSAGE_ATTR, enabled && config.hideMessageButton);
		setRootAttribute(SPORTS_ATTR, enabled && config.hideSportsScores);
		applyPageCustomizations();
		applyLogo();
	}

	return {
		apply,
		reset() {
			if (!cfg) return;
			apply({ ...cfg, pageCleanupEnabled: false });
		},
	};
}
