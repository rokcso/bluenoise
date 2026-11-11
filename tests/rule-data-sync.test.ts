import { describe, expect, it } from "vitest";
import type { RuleData } from "@/src/contracts/config";
import type { AccountListSnapshot } from "@/src/domain/account-list";
import {
	loadRuleData,
	withAccountSnapshots,
	withKeywordSnapshots,
} from "@/src/domain/rules";

function rules(): RuleData {
	return loadRuleData({
		keywords: {
			user: { block: ["旧词"], allow: ["白名单词"] },
			external: { "x-spam-filter": { keywords: ["spam"], syncedAt: 1 } },
		},
		accounts: {
			user: { allow: [], block: ["@noisy"] },
			external: {},
		},
	});
}

const mxga: AccountListSnapshot = {
	version: 7,
	blacklistIds: ["42"],
	blacklistHandles: ["spammer"],
	whitelistIds: [],
	whitelistHandles: [],
	blacklistCount: 2,
	whitelistCount: 0,
	syncedAt: 9,
	sources: ["mxga"],
};

describe("synced snapshots are merged, never written back wholesale", () => {
	// The bug this guards: a sync read rule-data before its (slow) download and
	// then wrote that snapshot back, so a keyword or account the user added in
	// between disappeared without a trace.
	it("keeps a rule the user added while the download was running", () => {
		const beforeSync = rules();
		// The user edits while the sync is in flight.
		const edited = loadRuleData({
			...beforeSync,
			keywords: {
				...beforeSync.keywords,
				user: {
					block: [...beforeSync.keywords.user.block, "用户刚加的词"],
					allow: beforeSync.keywords.user.allow,
				},
			},
		});

		const merged = withAccountSnapshots(edited, { mxga });

		expect(merged.keywords.user.block).toEqual(["旧词", "用户刚加的词"]);
		expect(merged.accounts.user.block).toEqual(["@noisy"]);
		expect(merged.accounts.external.mxga?.blacklistCount).toBe(2);
	});

	it("keeps snapshots from sources this run did not fetch", () => {
		const current = loadRuleData({
			...rules(),
			accounts: {
				...rules().accounts,
				external: { bluenoise: { ...mxga, sources: ["bluenoise"] } },
			},
		});

		const merged = withAccountSnapshots(current, { mxga });

		expect(merged.accounts.external.bluenoise).toBeDefined();
		expect(merged.accounts.external.mxga?.version).toBe(7);
	});

	it("keeps keyword lists and their errors when only accounts were fetched", () => {
		const merged = withAccountSnapshots(rules(), { mxga });
		expect(merged.keywords.external["x-spam-filter"]?.keywords).toEqual([
			"spam",
		]);
	});

	it("does not overwrite a list another sync already filled in", () => {
		const current = loadRuleData({
			...rules(),
			keywords: {
				...rules().keywords,
				external: {
					"x-comment-blocker": { keywords: ["已同步"], syncedAt: 5 },
				},
			},
		});

		const merged = withKeywordSnapshots(
			current,
			{ "x-comment-blocker": { keywords: ["下载中"], syncedAt: 3 } },
			{ onlyIfMissing: true },
		);
		expect(merged.keywords.external["x-comment-blocker"]?.keywords).toEqual([
			"已同步",
		]);
	});

	it("does replace the source a refresh actually downloaded", () => {
		const merged = withKeywordSnapshots(rules(), {
			"x-spam-filter": { keywords: ["新词"], syncedAt: 5 },
		});
		expect(merged.keywords.external["x-spam-filter"]?.keywords).toEqual([
			"新词",
		]);
	});
});
