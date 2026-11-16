/**
 * The status section: what is switched on and what the behavior source is
 * remembering.
 *
 * Every question this answers was previously answerable only through DevTools.
 * A filter that silently does nothing and a filter that is switched off look
 * identical from the outside, so the panel leads with per-source state and then
 * with real numbers.
 */

import { useCallback, useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import {
	BEHAVIOR_HISTORY_KEY,
	parseBehaviorHistory,
} from "@/src/contracts/behavior";
import type { AppConfig, RuleView } from "@/src/contracts/config";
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
	const [behaviorCount, setBehaviorCount] = useState<number | null>(null);
	const [clearing, setClearing] = useState(false);

	const refresh = useCallback(async () => {
		const local = await chrome.storage.local.get([BEHAVIOR_HISTORY_KEY]);
		setBehaviorCount(
			Object.keys(parseBehaviorHistory(local[BEHAVIOR_HISTORY_KEY])).length,
		);
	}, []);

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
						label={t("status_behavior_source")}
						state={config.behaviorFilterEnabled ? "on" : "off"}
						detail={t("status_behavior_detail", String(behaviorCount ?? 0))}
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
