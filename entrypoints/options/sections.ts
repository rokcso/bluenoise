/**
 * Which settings page a URL asks for.
 *
 * The options page is a single document that switches sections, so every entry
 * point is a URL: the nav, the popup's gear button, a bookmark someone kept, and
 * the back button. That makes this mapping the one place where "which page am I
 * on" is decided, and the reason it lives apart from the nav markup: the nav is
 * a rendering of `NAV_SECTIONS`, never a second source of truth.
 *
 * Old ids are kept deliberately. Restructuring the settings page in 0.6.1 renamed
 * every section, but a URL written before that still names a page whose content
 * exists — it just moved — so it is redirected rather than dropped on the first
 * section, which would look like the link did nothing.
 */

import type { SettingsSection } from "../popup/App";

export interface NavSection {
	id: SettingsSection;
	/** i18n key for the nav label and the page heading. */
	label: string;
}

/** Nav order is the order a user needs the pages, not alphabetical. */
export const NAV_SECTIONS: readonly NavSection[] = [
	{ id: "filtering", label: "filtering" },
	{ id: "rules", label: "rules" },
	{ id: "page-cleanup", label: "page_cleanup" },
	{ id: "diagnostics", label: "diagnostics" },
	{ id: "appearance", label: "appearance" },
] as const;

/** Section ids from 0.6.0 and earlier, and where their content lives now. */
export const LEGACY_SECTIONS: Readonly<Record<string, SettingsSection>> = {
	general: "appearance",
	"keyword-rules": "rules",
	"account-rules": "rules",
	backup: "rules",
	advanced: "diagnostics",
	makeover: "page-cleanup",
	// The status page is gone; filtering is where its questions are answered now.
	status: "filtering",
	about: "appearance",
};

/** The first page, used when a URL asks for nothing recognizable. */
export const DEFAULT_SECTION: SettingsSection = NAV_SECTIONS[0].id;

/** Resolve a `?section=` value (or a full search string) to a real page. */
export function resolveSection(requested: string | null): SettingsSection {
	if (!requested) return DEFAULT_SECTION;
	if (NAV_SECTIONS.some((section) => section.id === requested))
		return requested as SettingsSection;
	return LEGACY_SECTIONS[requested] ?? DEFAULT_SECTION;
}

/** Resolve `window.location.search` without repeating the parsing at every caller. */
export function sectionFromSearch(search: string): SettingsSection {
	return resolveSection(new URLSearchParams(search).get("section"));
}
