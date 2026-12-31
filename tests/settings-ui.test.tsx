// @vitest-environment happy-dom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SettingsApp } from "@/entrypoints/popup/App";
import en from "@/public/_locales/en/messages.json";
import { SETTINGS_KEY } from "@/src/contracts/config";
import { DEBUG_LOG_KEY, type DebugLogEntry } from "@/src/contracts/debug-log";
import { DEFAULTS } from "@/src/domain/defaults";
import { installChromeMock } from "./helpers/chrome-mock";

/** The copy a user actually sees; asserting on it keeps the test honest. */
function copy(key: keyof typeof en): string {
	return en[key].message;
}

/**
 * These replace a set of tests that grepped App.tsx for strings. They render
 * the real settings screen against a fake `chrome` and assert what a user can
 * actually observe, so refactoring the markup no longer breaks them.
 */

function setup(
	settings: Record<string, unknown> = {},
	local: Record<string, unknown> = {},
) {
	const chrome = installChromeMock({
		sync: { [SETTINGS_KEY]: { ...DEFAULTS, ...settings } },
		local,
	});
	const view = render(<SettingsApp activeSection="filtering" />);
	return { chrome, view };
}

/** The slider is the only range input on the filtering page. */
function dimSlider(): HTMLInputElement {
	const slider = document.querySelector<HTMLInputElement>(
		'input[type="range"]',
	);
	if (!slider) throw new Error("dim opacity slider not rendered");
	return slider;
}

afterEach(cleanup);

describe("filtering settings", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	it("shows the stored dim opacity", async () => {
		setup({ mode: "dim", dimOpacity: 0.35 });

		await waitFor(() => expect(dimSlider().value).toBe("0.35"));
	});

	it("writes a new dim opacity to the settings that sync", async () => {
		const { chrome } = setup({ mode: "dim", dimOpacity: 0.35 });
		await waitFor(() => expect(dimSlider()).toBeTruthy());

		fireEvent.change(dimSlider(), { target: { value: "0.6" } });

		await waitFor(() => {
			const writes = chrome.writes.sync.flatMap((write) =>
				Object.entries(write),
			);
			expect(writes).toContainEqual([
				SETTINGS_KEY,
				expect.objectContaining({ dimOpacity: 0.6 }),
			]);
		});
	});

	it("previews the dim opacity on a sample post", async () => {
		setup({ mode: "dim", dimOpacity: 0.4 });
		await waitFor(() => expect(dimSlider()).toBeTruthy());

		const preview = document.querySelector<HTMLElement>(
			".pointer-events-none.select-none",
		);
		expect(preview?.style.opacity).toBe("0.4");
	});

	it("keeps the slider mounted but inert outside dim mode", async () => {
		setup({ mode: "collapse" });
		await waitFor(() => expect(dimSlider()).toBeTruthy());

		// The control stays mounted so its value survives a mode round-trip; it
		// is `inert` (not removed) so tabbing skips it and the height can animate.
		const reveal = document.querySelector<HTMLElement>(".settings-reveal");
		expect(reveal).not.toBeNull();
		expect(reveal?.inert).toBe(true);
		expect(reveal?.dataset.open).toBe("false");
	});

	it("makes the slider reachable again in dim mode", async () => {
		setup({ mode: "dim" });
		await waitFor(() => expect(dimSlider()).toBeTruthy());

		const reveal = document.querySelector<HTMLElement>(".settings-reveal");
		expect(reveal?.inert).toBe(false);
		expect(reveal?.dataset.open).toBe("true");
	});

	it("clamps out-of-range stored values instead of rendering them", async () => {
		setup({ mode: "dim", dimOpacity: 5 });
		await waitFor(() => expect(dimSlider()).toBeTruthy());

		// 5 is a corrupt value (the slider allows 0.05–1); the loader clamps it.
		expect(Number(dimSlider().value)).toBeLessThanOrEqual(1);
		expect(Number(dimSlider().min)).toBeGreaterThan(0);
	});
});

describe("debug log panel", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	it("stays unmounted while debug logging is off", () => {
		installChromeMock({ sync: { [SETTINGS_KEY]: DEFAULTS } });
		render(<SettingsApp activeSection="diagnostics" />);

		expect(document.querySelector(".debug-log-viewport")).toBeNull();
	});

	it("mounts once debug logging is on", async () => {
		installChromeMock({
			sync: { [SETTINGS_KEY]: { ...DEFAULTS, debugLogging: true } },
			local: { "debug-log": [] },
		});
		render(<SettingsApp activeSection="diagnostics" />);

		await waitFor(() =>
			expect(document.querySelector(".debug-log-viewport")).not.toBeNull(),
		);
	});

	it("disables clearing while there is nothing logged", async () => {
		installChromeMock({
			sync: { [SETTINGS_KEY]: { ...DEFAULTS, debugLogging: true } },
			local: { [DEBUG_LOG_KEY]: [] },
		});
		render(<SettingsApp activeSection="diagnostics" />);

		const clear = (await screen.findByRole("button", {
			name: copy("debug_log_clear"),
		})) as HTMLButtonElement;

		// Nothing to clear: the button must not look actionable.
		expect(clear.disabled).toBe(true);
	});

	it("asks the worker to clear a log that has entries", async () => {
		const entry: DebugLogEntry = {
			id: "session:1",
			timestamp: 1,
			sessionId: "session",
			level: "info",
			event: "content.initialized",
			context: { path: "/home" },
			details: {},
		};
		const chrome = installChromeMock({
			sync: { [SETTINGS_KEY]: { ...DEFAULTS, debugLogging: true } },
			local: { [DEBUG_LOG_KEY]: [entry] },
		});
		render(<SettingsApp activeSection="diagnostics" />);

		const clear = (await screen.findByRole("button", {
			name: copy("debug_log_clear"),
		})) as HTMLButtonElement;
		await waitFor(() => expect(clear.disabled).toBe(false));

		fireEvent.click(clear);

		await waitFor(() =>
			expect(chrome.messages).toContainEqual(
				expect.objectContaining({ type: "BLUENOISE_DEBUG_CLEAR" }),
			),
		);
	});
});

describe("reorganized settings pages", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	it("puts the master switch on the filtering page, where a user looks for it", async () => {
		const chrome = installChromeMock({
			sync: { [SETTINGS_KEY]: { ...DEFAULTS, enabled: true } },
		});
		render(<SettingsApp activeSection="filtering" />);

		const toggle = await screen.findByRole("switch", {
			name: copy("enabled_on"),
		});
		fireEvent.click(toggle);

		await waitFor(() =>
			expect(
				chrome.writes.sync.flatMap((write) => Object.entries(write)),
			).toContainEqual([
				SETTINGS_KEY,
				expect.objectContaining({ enabled: false }),
			]),
		);
	});

	it("keeps keyword and account rules on one page", async () => {
		installChromeMock({ sync: { [SETTINGS_KEY]: DEFAULTS } });
		render(<SettingsApp activeSection="rules" />);

		// Four lists that used to live on three pages, plus the transfer tools.
		for (const label of [
			copy("my_keywords"),
			copy("whitelist_title"),
			copy("account_blacklist_title"),
			copy("account_whitelist_title"),
			copy("rule_backup"),
		]) {
			expect(await screen.findByText(label)).toBeTruthy();
		}
	});

	it("gives page cleanup its own master switch instead of hiding it in the popup", async () => {
		const chrome = installChromeMock({
			sync: {
				[SETTINGS_KEY]: { ...DEFAULTS, pageCleanupEnabled: true },
			},
		});
		render(<SettingsApp activeSection="page-cleanup" />);

		const master = await screen.findByRole("switch", {
			name: copy("makeover_enable"),
		});
		expect(master.getAttribute("aria-checked")).toBe("true");

		fireEvent.click(master);

		await waitFor(() =>
			expect(
				chrome.writes.sync.flatMap((write) => Object.entries(write)),
			).toContainEqual([
				SETTINGS_KEY,
				expect.objectContaining({ pageCleanupEnabled: false }),
			]),
		);
	});

	it("enables page cleanup when selecting a wide reading column or hiding the right sidebar", async () => {
		const chrome = installChromeMock({
			sync: {
				[SETTINGS_KEY]: { ...DEFAULTS, pageCleanupEnabled: false },
			},
		});
		render(<SettingsApp activeSection="page-cleanup" />);

		const wideButton = await screen.findByRole("button", {
			name: copy("column_width_wide"),
		});
		fireEvent.click(wideButton);

		await waitFor(() =>
			expect(
				chrome.writes.sync.flatMap((write) => Object.entries(write)),
			).toContainEqual([
				SETTINGS_KEY,
				expect.objectContaining({
					pageCleanupEnabled: true,
					mainColumnWidth: "wide",
				}),
			]),
		);

		const hideRightSwitch = screen.getByRole("switch", {
			name: copy("hide_right_sidebar"),
		});
		fireEvent.click(hideRightSwitch);

		await waitFor(() =>
			expect(
				chrome.writes.sync.flatMap((write) => Object.entries(write)),
			).toContainEqual([
				SETTINGS_KEY,
				expect.objectContaining({ hideRightSidebar: true }),
			]),
		);
	});
});

describe("every setting explains itself", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	// A row with a control but no description is a setting the user has to
	// guess at. Rendering each page and reading the DOM keeps that promise
	// honest as rows are added or moved.
	const pages = [
		["filtering"],
		["rules"],
		["page-cleanup"],
		["diagnostics"],
		["appearance"],
	] as const;

	for (const [page] of pages) {
		it(`describes every control on the ${page} page`, async () => {
			installChromeMock({ sync: { [SETTINGS_KEY]: DEFAULTS } });
			render(<SettingsApp activeSection={page} />);

			await screen.findByRole("heading", { level: 1 });

			const rows = [...document.querySelectorAll(".settings-row")];
			expect(rows.length).toBeGreaterThan(0);
			const naked = rows.filter(
				(row) => !row.querySelector(".settings-row-description"),
			);
			expect(naked.map((row) => row.textContent?.slice(0, 40) ?? "?")).toEqual(
				[],
			);
		});
	}

	it("describes every rule list, not just the switch rows", async () => {
		installChromeMock({ sync: { [SETTINGS_KEY]: DEFAULTS } });
		render(<SettingsApp activeSection="rules" />);
		await screen.findByRole("heading", { level: 1 });

		// The four list editors are textareas, not switch rows, so they carry
		// their own hint line. Each must be there before the list itself.
		for (const hint of [
			copy("my_keywords_hint"),
			copy("whitelist_hint"),
			copy("account_blacklist_hint"),
			copy("account_whitelist_hint"),
		]) {
			expect(await screen.findByText(hint)).toBeTruthy();
		}
	});
});

describe("ai flavour detection", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	it("refuses to switch on before a model is configured, and says so", async () => {
		const chrome = installChromeMock({ sync: { [SETTINGS_KEY]: DEFAULTS } });
		render(<SettingsApp activeSection="filtering" />);

		const toggle = await screen.findByRole("switch", {
			name: copy("ai_detect_enable"),
		});
		fireEvent.click(toggle);

		// Nothing was enabled, and the configuration panel opened instead.
		expect(
			chrome.writes.sync.flatMap((write) => Object.entries(write)),
		).not.toContainEqual([
			SETTINGS_KEY,
			expect.objectContaining({ aiDetectEnabled: true }),
		]);
		expect(await screen.findByText(copy("ai_not_ready"))).toBeTruthy();
	});

	it("turns on once an endpoint, a model and a key exist", async () => {
		const chrome = installChromeMock({
			sync: {
				[SETTINGS_KEY]: {
					...DEFAULTS,
					aiEndpoint: "https://api.example.com/v1",
					aiModel: "gpt-4o-mini",
				},
			},
			local: { "ai-detect-secrets": { apiKey: "sk-test" } },
		});
		render(<SettingsApp activeSection="filtering" />);

		const toggle = await screen.findByRole("switch", {
			name: copy("ai_detect_enable"),
		});
		await waitFor(() =>
			expect(toggle.getAttribute("aria-checked")).toBe("false"),
		);
		fireEvent.click(toggle);

		await waitFor(() =>
			expect(
				chrome.writes.sync.flatMap((write) => Object.entries(write)),
			).toContainEqual([
				SETTINGS_KEY,
				expect.objectContaining({ aiDetectEnabled: true }),
			]),
		);
	});

	it("is off by default, and has no presentation setting of its own", async () => {
		// A verdict is dimmed, collapsed or hidden by the same setting as every
		// other filtered post, so there is nothing extra to configure.
		expect(DEFAULTS.aiDetectEnabled).toBe(false);
		expect(DEFAULTS.aiSendParent).toBe(true);
		expect(DEFAULTS).not.toHaveProperty("aiDetectMode");
	});
});

describe("ai connection check", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	it("stays disabled until there is something to test", async () => {
		installChromeMock({ sync: { [SETTINGS_KEY]: DEFAULTS } });
		render(<SettingsApp activeSection="filtering" />);

		// Open the configuration panel via the configure button.
		fireEvent.click(
			await screen.findByRole("button", { name: copy("ai_model_configure") }),
		);

		const test = (await screen.findByRole("button", {
			name: copy("ai_test_button"),
		})) as HTMLButtonElement;
		expect(test.disabled).toBe(true);
		expect(await screen.findByText(copy("ai_not_ready"))).toBeTruthy();
	});

	it("reports a readable reason when the endpoint answers with prose", async () => {
		installChromeMock({
			sync: {
				[SETTINGS_KEY]: {
					...DEFAULTS,
					aiEndpoint: "https://api.example.com/v1",
					aiModel: "gpt-4o-mini",
				},
			},
			local: { "ai-detect-secrets": { apiKey: "sk-test" } },
			messageReplies: {
				BLUENOISE_AI_TEST: { ok: false, error: "unparsable" },
			},
		});
		render(<SettingsApp activeSection="filtering" />);

		fireEvent.click(
			await screen.findByRole("button", { name: copy("ai_model_configure") }),
		);
		const test = (await screen.findByRole("button", {
			name: copy("ai_test_button"),
		})) as HTMLButtonElement;
		await waitFor(() => expect(test.disabled).toBe(false));

		fireEvent.click(test);

		expect(await screen.findByText(copy("ai_test_unparsable"))).toBeTruthy();
	});
});

describe("ai endpoint permission", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	it("asks the browser for the endpoint's origin when the connection is tested", async () => {
		// The bug this pins: the manifest declared an optional host permission and
		// nothing ever requested it, so every call died in CORS preflight.
		const chrome = installChromeMock({
			sync: {
				[SETTINGS_KEY]: {
					...DEFAULTS,
					aiEndpoint: "https://router.example.com/v1",
					aiModel: "gpt-4o-mini",
				},
			},
			local: { "ai-detect-secrets": { apiKey: "sk-test" } },
			messageReplies: {
				BLUENOISE_AI_TEST: { ok: false, error: "unparsable" },
			},
		});
		render(<SettingsApp activeSection="filtering" />);

		fireEvent.click(
			await screen.findByRole("button", { name: copy("ai_model_configure") }),
		);
		const test = (await screen.findByRole("button", {
			name: copy("ai_test_button"),
		})) as HTMLButtonElement;
		await waitFor(() => expect(test.disabled).toBe(false));
		fireEvent.click(test);

		await waitFor(() =>
			expect(chrome.requestedOrigins).toEqual(["https://router.example.com/*"]),
		);
	});

	it("explains a refused grant instead of leaving a browser error", async () => {
		installChromeMock({
			sync: {
				[SETTINGS_KEY]: {
					...DEFAULTS,
					aiEndpoint: "https://router.example.com/v1",
					aiModel: "gpt-4o-mini",
				},
			},
			local: { "ai-detect-secrets": { apiKey: "sk-test" } },
			grantOrigin: false,
		});
		render(<SettingsApp activeSection="filtering" />);

		fireEvent.click(
			await screen.findByRole("button", { name: copy("ai_model_configure") }),
		);
		const test = (await screen.findByRole("button", {
			name: copy("ai_test_button"),
		})) as HTMLButtonElement;
		await waitFor(() => expect(test.disabled).toBe(false));
		fireEvent.click(test);

		expect(await screen.findByText(copy("ai_test_no_permission"))).toBeTruthy();
	});
});
