import { describe, expect, it } from "vitest";
import {
	DEFAULT_SECTION,
	LEGACY_SECTIONS,
	NAV_SECTIONS,
	resolveSection,
	sectionFromSearch,
} from "@/entrypoints/options/sections";

describe("settings section resolution", () => {
	it("opens the page a current id names", () => {
		for (const section of NAV_SECTIONS) {
			expect(resolveSection(section.id)).toBe(section.id);
		}
	});

	it("lands a URL written before the restructure on the page that owns its content", () => {
		// A bookmark or the popup's old deep link must not look inert.
		expect(resolveSection("general")).toBe("appearance");
		expect(resolveSection("keyword-rules")).toBe("rules");
		expect(resolveSection("account-rules")).toBe("rules");
		expect(resolveSection("backup")).toBe("rules");
		expect(resolveSection("advanced")).toBe("diagnostics");
		expect(resolveSection("makeover")).toBe("page-cleanup");
		expect(resolveSection("status")).toBe("filtering");
		expect(resolveSection("about")).toBe("appearance");
	});

	it("never redirects to a page that does not exist", () => {
		for (const target of Object.values(LEGACY_SECTIONS)) {
			expect(NAV_SECTIONS.map((s) => s.id)).toContain(target);
		}
	});

	it("falls back to the first page for anything unrecognizable", () => {
		expect(resolveSection(null)).toBe(DEFAULT_SECTION);
		expect(resolveSection("")).toBe(DEFAULT_SECTION);
		expect(resolveSection("nope")).toBe(DEFAULT_SECTION);
	});

	it("reads the section out of a search string", () => {
		expect(sectionFromSearch("?section=rules")).toBe("rules");
		expect(sectionFromSearch("?section=status")).toBe("filtering");
		expect(sectionFromSearch("?utm=x")).toBe(DEFAULT_SECTION);
		expect(sectionFromSearch("")).toBe(DEFAULT_SECTION);
	});

	it("keeps every nav id unique, since it is iterated for the sidebar", () => {
		const ids = NAV_SECTIONS.map((s) => s.id);
		expect(new Set(ids).size).toBe(ids.length);
	});
});
