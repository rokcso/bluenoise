// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { clearLegacyAiStorage } from "@/src/background/legacy-storage";
import { RULE_DATA_KEY, SETTINGS_KEY } from "@/src/contracts/config";
import { installChromeMock } from "./helpers/chrome-mock";

function local() {
	return chrome.storage.local as unknown as {
		remove(keys: string[]): Promise<void>;
		get(keys?: string | string[]): Promise<Record<string, unknown>>;
		set(items: Record<string, unknown>): Promise<void>;
	};
}

function sync() {
	return chrome.storage.sync as unknown as {
		remove(keys: string[]): Promise<void>;
		get(keys?: string | string[]): Promise<Record<string, unknown>>;
		set(items: Record<string, unknown>): Promise<void>;
	};
}

/** What a 0.6.0 install with a pass switched on actually stored. */
function upgradeFrom060() {
	return installChromeMock({
		local: {
			"ai-secrets": { byProvider: { typesafe: { apiKey: "ts_live_secret" } } },
			"ai-filter-cache": { typesafe: { abc: { p: 0.9, at: 1 } } },
			"ai-gate": { typesafe: { requests: 3 } },
			"ai-provider-tests": { typesafe: { ok: true, at: 1 } },
			"ai-stats": { day: "2026-11-10", requests: 12 },
			[RULE_DATA_KEY]: { keywords: { user: { block: ["加微信"] } } },
		},
		sync: {
			[SETTINGS_KEY]: {
				enabled: true,
				mode: "dim",
				dimOpacity: 0.3,
				behaviorFilterEnabled: true,
				aiFilterEnabled: true,
				aiProviders: [{ id: "typesafe" }],
				aiFilterProviderId: "typesafe",
				aiLlmEnabled: true,
				aiLlmProviderId: "gateway",
				aiLlmPreference: "no engagement bait",
			},
		},
	});
}

beforeEach(() => {
	document.body.innerHTML = "";
});

describe("legacy AI storage cleanup", () => {
	it("removes the stored API key and the state built around it", async () => {
		upgradeFrom060();

		await clearLegacyAiStorage({ local: local(), sync: sync() });

		expect(Object.keys(local().get ? await local().get() : {})).not.toContain(
			"ai-secrets",
		);
		const stored = await local().get();
		expect(stored["ai-secrets"]).toBeUndefined();
		expect(stored["ai-filter-cache"]).toBeUndefined();
		expect(stored["ai-gate"]).toBeUndefined();
		expect(stored["ai-provider-tests"]).toBeUndefined();
		expect(stored["ai-stats"]).toBeUndefined();
	});

	it("leaves the data the extension still reads untouched", async () => {
		upgradeFrom060();

		await clearLegacyAiStorage({ local: local(), sync: sync() });

		const stored = await local().get();
		expect(stored[RULE_DATA_KEY]).toEqual({
			keywords: { user: { block: ["加微信"] } },
		});
	});

	it("drops the dead settings fields and keeps every live preference", async () => {
		upgradeFrom060();

		await clearLegacyAiStorage({ local: local(), sync: sync() });

		const settings = (await sync().get(SETTINGS_KEY))[SETTINGS_KEY] as Record<
			string,
			unknown
		>;
		// The six fields the passes wrote are gone.
		for (const gone of [
			"aiFilterEnabled",
			"aiProviders",
			"aiFilterProviderId",
			"aiLlmEnabled",
			"aiLlmProviderId",
			"aiLlmPreference",
		]) {
			expect(settings).not.toHaveProperty(gone);
		}
		// Everything the user actually chose survives, including the local
		// reply-farm switch that arrived in the same release.
		expect(settings).toMatchObject({
			enabled: true,
			mode: "dim",
			dimOpacity: 0.3,
			behaviorFilterEnabled: true,
		});
	});

	it("is a no-op on an install that never had the passes", async () => {
		const chromeMock = installChromeMock({
			local: { [RULE_DATA_KEY]: { keywords: { user: { block: [] } } } },
			sync: { [SETTINGS_KEY]: { enabled: true, mode: "dim" } },
		});

		await clearLegacyAiStorage({ local: local(), sync: sync() });

		// Nothing to strip, so the settings are not rewritten at all.
		expect(chromeMock.writes.sync).toHaveLength(0);
	});

	it("survives a settings key that was never written", async () => {
		installChromeMock({});

		await expect(
			clearLegacyAiStorage({ local: local(), sync: sync() }),
		).resolves.toBeUndefined();
	});
});
