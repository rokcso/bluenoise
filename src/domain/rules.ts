import type {
	AppConfig,
	KeywordSourceSnapshot,
	KeywordSubscription,
	RuleData,
	RuleView,
} from "@/src/contracts/config";
import {
	type AccountIdentity,
	type AccountListSnapshot,
	accountIdentityToStored,
	addAccountToList,
} from "@/src/domain/account-list";

export const KEYWORD_SOURCES: Omit<
	KeywordSubscription,
	"enabled" | "keywords" | "syncedAt" | "etag" | "syncError"
>[] = [
	{
		id: "bluenoise",
		name: "BlueNoise",
		homepageUrl: "https://github.com/rokcso/bluenoise",
		url: "https://raw.githubusercontent.com/rokcso/bluenoise/refs/heads/main/data/keywords.txt",
		allowEmpty: true,
	},
	{
		id: "x-spam-filter",
		name: "X Spam Filter",
		homepageUrl: "https://github.com/ZPVIP/x-spam-filter",
		url: "https://raw.githubusercontent.com/ZPVIP/x-spam-filter/main/keywords.txt",
	},
	{
		id: "x-comment-blocker",
		name: "X Comment Blocker",
		homepageUrl: "https://github.com/amahteru/x-comment-blocker",
		url: "https://raw.githubusercontent.com/amahteru/x-comment-blocker/refs/heads/main/keywords.txt",
	},
];

export function loadRuleData(value: unknown): RuleData {
	const data = value as Partial<RuleData> | undefined;
	return {
		keywords: {
			user: {
				block: data?.keywords?.user?.block ?? [],
				allow: data?.keywords?.user?.allow ?? [],
			},
			external: data?.keywords?.external ?? {},
		},
		accounts: {
			user: {
				allow: data?.accounts?.user?.allow ?? [],
				block: data?.accounts?.user?.block ?? [],
			},
			external: data?.accounts?.external ?? {},
		},
	};
}

export function addAccountRule(
	rules: RuleData,
	list: "allow" | "block",
	identity: AccountIdentity,
): RuleData | null {
	const stored = accountIdentityToStored(identity);
	if (!stored) return null;
	const next = addAccountToList(rules.accounts.user[list], stored);
	if (!next) return null;
	return {
		...rules,
		accounts: {
			...rules.accounts,
			user: { ...rules.accounts.user, [list]: next },
		},
	};
}

export function createRuleView(settings: AppConfig, rules: RuleData): RuleView {
	return {
		keywordSourceEnabled: settings.keywordSourceEnabled,
		userKeywords: rules.keywords.user.block,
		whitelist: rules.keywords.user.allow,
		accountWhitelist: rules.accounts.user.allow,
		accountBlacklist: rules.accounts.user.block,
		subscriptions: KEYWORD_SOURCES.map((source) => ({
			...source,
			enabled: settings.keywordSourceEnabled[source.id] ?? false,
			keywords: rules.keywords.external[source.id]?.keywords ?? null,
			syncedAt: rules.keywords.external[source.id]?.syncedAt ?? 0,
			etag: rules.keywords.external[source.id]?.etag,
			syncError: rules.keywords.external[source.id]?.syncError,
		})),
	};
}

/**
 * Fold freshly downloaded account snapshots into the stored rules.
 *
 * Merge, never replace. A sync is slow — the community whitelist paginates over
 * up to twenty requests — and the user keeps editing while it runs. Writing back
 * the rule data that was read before the download silently dropped those edits,
 * so only the sources this run actually fetched are overwritten and every other
 * subtree is carried over as it is stored right now.
 */
export function withAccountSnapshots(
	rules: RuleData,
	fetched: Record<string, AccountListSnapshot>,
): RuleData {
	return {
		...rules,
		accounts: {
			...rules.accounts,
			external: { ...rules.accounts.external, ...fetched },
		},
	};
}

/**
 * Same rule for keyword snapshots. `onlyIfMissing` is for the install-time fill,
 * which must not overwrite a list another sync already stored while this one was
 * downloading.
 */
export function withKeywordSnapshots(
	rules: RuleData,
	fetched: Record<string, KeywordSourceSnapshot>,
	options: { onlyIfMissing?: boolean } = {},
): RuleData {
	const external = { ...rules.keywords.external };
	for (const [id, snapshot] of Object.entries(fetched)) {
		if (options.onlyIfMissing && external[id]?.keywords) continue;
		external[id] = snapshot;
	}
	return { ...rules, keywords: { ...rules.keywords, external } };
}
