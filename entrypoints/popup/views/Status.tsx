/**
 * The status section: what is switched on, what the AI passes have actually
 * done today, and what the behavior source is remembering.
 *
 * Every question this answers was previously answerable only through DevTools.
 * A filter that silently does nothing and a filter that is switched off look
 * identical from the outside, so the panel leads with per-source state and then
 * with real numbers.
 */

import { useCallback, useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import {
	AI_PROVIDER_TEST_KEY,
	AI_SECRETS_KEY,
	aiKeyFor,
	parseAiProviderTests,
	parseAiSecrets,
} from "@/src/contracts/ai";
import { resolveLlmProvider } from "@/src/contracts/ai-providers";
import {
	AI_STATS_KEY,
	type AiStats,
	parseAiStats,
} from "@/src/contracts/ai-stats";
import {
	BEHAVIOR_HISTORY_KEY,
	parseBehaviorHistory,
} from "@/src/contracts/behavior";
import type { AppConfig, RuleView } from "@/src/contracts/config";
import { resolveActiveSources } from "@/src/domain/active-sources";
import { PageHeading, SettingsGroup, SettingsPanel, SettingsRow } from "../ui";

type ViewConfig = AppConfig & RuleView;

/** One row of the source table. */
function SourceRow({
	label,
	state,
	detail,
}: {
	label: string;
	state: "on" | "off" | "partial";
	detail?: string;
}) {
	const tone =
		state === "on"
			? "bg-emerald-500"
			: state === "partial"
				? "bg-amber-500"
				: "bg-x-border";
	const text =
		state === "on"
			? t("status_on")
			: state === "partial"
				? t("status_partial")
				: t("status_off");
	return (
		<SettingsRow
			label={label}
			description={detail}
			control={
				<span className="flex shrink-0 items-center gap-2 text-xs text-x-muted">
					<span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden="true" />
					{text}
				</span>
			}
		/>
	);
}

export function StatusPage({ config }: { config: ViewConfig }) {
	const [stats, setStats] = useState<AiStats | null>(null);
	const [keyed, setKeyed] = useState<Record<string, boolean>>({});
	const [tested, setTested] = useState<
		Record<string, { ok: boolean; at: number }>
	>({});
	const [behaviorCount, setBehaviorCount] = useState<number | null>(null);
	const [clearing, setClearing] = useState(false);

	const refresh = useCallback(async () => {
		const [local] = await Promise.all([
			chrome.storage.local.get([
				AI_STATS_KEY,
				AI_SECRETS_KEY,
				AI_PROVIDER_TEST_KEY,
				BEHAVIOR_HISTORY_KEY,
			]),
		]);
		setStats(parseAiStats(local[AI_STATS_KEY], Date.now()));
		const secrets = parseAiSecrets(local[AI_SECRETS_KEY]);
		const providerIds = config.aiProviders.map((provider) => provider.id);
		setKeyed(
			Object.fromEntries(
				providerIds.map((id) => [id, Boolean(aiKeyFor(secrets, id))]),
			),
		);
		const tests = parseAiProviderTests(local[AI_PROVIDER_TEST_KEY]);
		setTested(
			Object.fromEntries(
				Object.entries(tests).map(([id, entry]) => [
					id,
					{ ok: entry.ok, at: entry.at },
				]),
			),
		);
		setBehaviorCount(
			Object.keys(parseBehaviorHistory(local[BEHAVIOR_HISTORY_KEY])).length,
		);
	}, [config.aiProviders]);

	useEffect(() => {
		void refresh();
		const onChange = (
			_changes: Record<string, chrome.storage.StorageChange>,
			area: string,
		) => {
			if (area === "local") void refresh();
		};
		chrome.storage.onChanged.addListener(onChange);
		return () => chrome.storage.onChanged.removeListener(onChange);
	}, [refresh]);

	const sources = resolveActiveSources(config);
	const jevProvider = config.aiProviders.find(
		(provider) => provider.id === config.aiFilterProviderId,
	);
	const llmProvider = resolveLlmProvider(
		config.aiProviders,
		config.aiLlmProviderId,
	);

	/** Why a pass is not counting as active, in the user's terms. */
	function aiDetail(providerId: string | undefined): string {
		if (!providerId) return t("status_no_model");
		if (!keyed[providerId]) return t("status_no_key");
		const test = tested[providerId];
		if (!test) return t("status_untested");
		return test.ok ? t("status_tested_ok") : t("status_tested_failed");
	}

	async function clearBehavior() {
		setClearing(true);
		try {
			await chrome.storage.local.remove(BEHAVIOR_HISTORY_KEY);
			await refresh();
		} finally {
			setClearing(false);
		}
	}

	const matcherCount = config.userKeywords.length + config.whitelist.length;
	const accountCount =
		config.accountBlacklist.length + config.accountWhitelist.length;

	return (
		<>
			<PageHeading title={t("status")} description={t("status_hint")} />

			<SettingsGroup label={t("status_sources")}>
				<SettingsPanel>
					<SourceRow
						label={t("status_keyword_source")}
						state={matcherCount > 0 ? "on" : "off"}
						detail={t("status_keyword_detail", String(matcherCount))}
					/>
					<SourceRow
						label={t("status_account_source")}
						state={accountCount > 0 ? "on" : "off"}
						detail={t("status_account_detail", String(accountCount))}
					/>
					<SourceRow
						label={t("status_jev_source")}
						state={
							sources.jev
								? keyed[config.aiFilterProviderId]
									? "on"
									: "partial"
								: "off"
						}
						detail={aiDetail(config.aiFilterProviderId)}
					/>
					<SourceRow
						label={t("status_llm_source")}
						state={
							sources.llm
								? llmProvider && keyed[llmProvider.id]
									? "on"
									: "partial"
								: "off"
						}
						detail={aiDetail(llmProvider?.id)}
					/>
					<SourceRow
						label={t("status_behavior_source")}
						state={sources.behavior ? "on" : "off"}
						detail={t("status_behavior_detail", String(behaviorCount ?? 0))}
					/>
				</SettingsPanel>
			</SettingsGroup>

			<SettingsGroup
				label={t("status_ai_today")}
				description={t("status_ai_today_hint")}
			>
				<SettingsPanel>
					<SettingsRow
						label={t("status_requests")}
						control={
							<span className="text-xs tabular-nums text-x-fg">
								{stats?.requests ?? 0}
							</span>
						}
					/>
					<SettingsRow
						label={t("status_replies")}
						control={
							<span className="text-xs tabular-nums text-x-fg">
								{stats?.replies ?? 0}
							</span>
						}
					/>
					<SettingsRow
						label={t("status_filtered")}
						control={
							<span className="text-xs tabular-nums text-x-fg">
								{stats?.filtered ?? 0}
							</span>
						}
					/>
					<SettingsRow
						label={t("status_below")}
						description={t("status_below_hint")}
						control={
							<span className="text-xs tabular-nums text-x-fg">
								{stats?.belowThreshold ?? 0}
							</span>
						}
					/>
					<SettingsRow
						label={t("status_last")}
						control={
							<span className="text-xs text-x-muted">
								{stats?.last
									? t(
											"status_last_value",
											String(Math.round(stats.last.probability * 100)),
											stats.last.channel,
										)
									: t("status_never")}
							</span>
						}
					/>
				</SettingsPanel>
			</SettingsGroup>

			<SettingsGroup
				label={t("status_behavior_history")}
				description={t(
					"status_behavior_history_hint",
					String(behaviorCount ?? 0),
				)}
			>
				<SettingsPanel>
					<SettingsRow
						label={t("status_clear_behavior")}
						control={
							<button
								type="button"
								onClick={() => void clearBehavior()}
								disabled={clearing || !behaviorCount}
								className="cursor-pointer rounded-full border border-x-border px-3 py-1.5 text-xs text-x-fg transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
							>
								{t("status_clear")}
							</button>
						}
					/>
				</SettingsPanel>
			</SettingsGroup>
		</>
	);
}
