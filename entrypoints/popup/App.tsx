import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/i18n";
import {
	AI_PROVIDER,
	AI_PROVIDER_TEST_KEY,
	AI_SECRETS_KEY,
	type AiProviderTest,
	aiKeyFor,
	parseAiProviderTests,
	parseAiSecrets,
} from "@/src/contracts/ai";
import {
	type AiProviderConfig,
	type AiProviderKind,
	createProviderId,
	originPatternFor,
	providersOfKind,
	resolveJevProvider,
	resolveLlmProvider,
} from "@/src/contracts/ai-providers";
import type {
	KeywordSubscription,
	RuleView,
	AppConfig as SettingsConfig,
} from "@/src/contracts/config";
import { RULE_DATA_KEY } from "@/src/contracts/config";
import {
	DEBUG_LOG_KEY,
	DEBUG_LOG_MAX_ENTRIES,
	type DebugLogEntry,
	debugLogToJsonl,
	isDebugLogEntry,
} from "@/src/contracts/debug-log";
import {
	type AccountListSnapshot,
	DEFAULT_ACCOUNT_LIST_SOURCES,
	MXGA_DATA_URL,
	MXGA_REPO_URL,
} from "@/src/domain/account-list";
import { llmCriteriaUsable, llmPreferenceUsable } from "@/src/domain/ai-llm";
import { buildProviderProbe, judgeProbeResponse } from "@/src/domain/ai-test";
import {
	defaultRuleData,
	MAX_DIM_OPACITY,
	MIN_DIM_OPACITY,
} from "@/src/domain/defaults";
import { fetchKeywordSource } from "@/src/domain/keywords";
import { loadRuleData } from "@/src/domain/rules";
import {
	applyUserRulesImport,
	exportUserRules,
	type ImportPreview,
	parseUserRulesImport,
} from "@/src/domain/user-rules-transfer";

type AppConfig = SettingsConfig & RuleView;

import {
	AppearanceIcon,
	CheckIcon,
	ChevronDownIcon,
	DatabaseIcon,
	DeleteIcon,
	DiagnosticsIcon,
	DownloadIcon,
	ExperimentalIcon,
	ExternalLinkIcon,
	EyeIcon,
	EyeOffIcon,
	KeyIcon,
	LayoutIcon,
	LayoutRightIcon,
	ListFilterIcon,
	LoaderIcon,
	MessageIcon,
	MonitorIcon,
	MoonIcon,
	RefreshIcon,
	RssIcon,
	SearchIcon,
	SettingsIcon,
	ShieldCheckIcon,
	SlidersIcon,
	SunIcon,
	ToolbarIcon,
	TwitterIcon,
	UploadIcon,
	UserSlashIcon,
	WindowIcon,
	XFillIcon,
} from "@/src/ui/icons";
import { useConfig } from "./useConfig";
import { useTheme } from "./useTheme";

export default function App() {
	const { config, update } = useConfig();

	useTheme(config?.theme);

	if (!config) {
		return <div className="p-4 text-sm text-x-muted">{t("loading")}</div>;
	}

	return (
		<main className="bluenoise-popup flex w-[440px] flex-col overflow-hidden bg-x-bg text-x-fg">
			<header className="flex items-center gap-3 border-b border-x-border px-6 pb-5 pt-5">
				<Logo />
				<div className="flex min-w-0 flex-1 flex-col">
					<span
						className="text-[17px] font-semibold leading-tight tracking-[-0.03em]"
						translate="no"
					>
						BlueNoise
					</span>
					<span className="mt-1 text-xs text-x-muted">{t("tagline")}</span>
				</div>
				<button
					type="button"
					aria-label={t("open_settings")}
					onClick={() =>
						window.open(
							chrome.runtime.getURL("options.html?section=general"),
							"_blank",
							"noopener",
						)
					}
					className="grid h-9 w-9 cursor-pointer place-items-center rounded-full text-x-muted transition-colors hover:bg-x-hover hover:text-x-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
				>
					<SettingsIcon aria-hidden="true" className="h-[18px] w-[18px]" />
				</button>
			</header>

			<div className="space-y-3 px-6 py-5">
				<div className="flex items-center justify-between gap-4">
					<span className="text-sm font-medium text-x-fg">
						{t("filter_status_label")}
					</span>
					<MasterSwitch config={config} update={update} />
				</div>
				<EffectSettings compact config={config} update={update} />
				<div className="flex items-center justify-between gap-4">
					<span className="flex items-center gap-1.5 text-sm font-medium text-x-fg">
						<XFillIcon aria-label={t("x_platform")} className="h-4 w-4" />
						{t("makeover")}
					</span>
					<PageCleanupSwitch config={config} update={update} />
				</div>
			</div>
		</main>
	);
}

export type SettingsSection =
	| "general"
	| "keyword-rules"
	| "account-rules"
	| "backup"
	| "filtering"
	| "ai-models"
	| "advanced"
	| "experimental"
	| "makeover"
	| "about";

/** Full configuration screen rendered from the extension's Options page. */
export function SettingsApp({
	activeSection = "keyword-rules",
}: {
	activeSection?: SettingsSection;
}) {
	const { config, update } = useConfig();

	useTheme(config?.theme);

	useEffect(() => {
		if (config?.subscriptions?.some((s) => s.keywords === null)) {
			void chrome.runtime.sendMessage({
				type: "BLUENOISE_ENSURE_SUBSCRIPTIONS",
			});
		}
	}, [config?.subscriptions]);

	type MakeoverKey =
		| "collapseSidebar"
		| "hideTitleCount"
		| "hideNotificationBadges"
		| "hideNewPostsPrompt"
		| "hideGrokButton"
		| "hideMessageButton"
		| "hideTrends"
		| "hideFollowSuggestions"
		| "hideTimelineFollowSuggestions"
		| "hideDiscoverMore"
		| "hideLiveStreams"
		| "hideSportsScores"
		| "hideFooter"
		| "hidePremiumPromo"
		| "hidePremiumFeaturePrompt"
		| "useBlueBird";

	/**
	 * Turning on any makeover sub-feature also enables the makeover master switch
	 * (pageCleanupEnabled): sub-features are inert while the master is off, and
	 * the master switch only lives in the popup, so users toggling a sub-feature
	 * here would otherwise see no effect at all.
	 */
	const toggleMakeover = (key: MakeoverKey) => (enabled: boolean) => {
		const patch: Partial<AppConfig> = { [key]: enabled };
		if (enabled && !config?.pageCleanupEnabled) patch.pageCleanupEnabled = true;
		update(patch);
	};

	if (!config) {
		return <div className="p-4 text-sm text-x-muted">{t("loading")}</div>;
	}

	return (
		<main className="bluenoise-options min-h-screen bg-x-bg text-x-fg">
			<div className="options-workspace" key={activeSection}>
				{activeSection === "general" && (
					<>
						<PageHeading title={t("general")} />
						<SettingsGroup
							label={t("appearance")}
							icon={AppearanceIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<GeneralSettings config={config} update={update} />
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("extension")}
							icon={ToolbarIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<ExtensionSettings config={config} update={update} />
							</SettingsPanel>
						</SettingsGroup>
					</>
				)}

				{activeSection === "keyword-rules" && (
					<>
						<PageHeading title={t("keywords")} />
						<div className="options-panel-stack">
							<SettingsGroup
								label={t("my_keywords")}
								icon={ListFilterIcon}
								labelClassName="font-normal"
							>
								<div className="rules-keywords-control">
									<TextListEditor
										value={config.userKeywords}
										onChange={(v) => update({ userKeywords: v })}
										hint={t("my_keywords_hint")}
										placeholder={t("my_keywords_placeholder")}
									/>
								</div>
							</SettingsGroup>
							<SettingsGroup
								label={t("whitelist_title")}
								icon={ShieldCheckIcon}
								labelClassName="font-normal"
							>
								<div className="rules-keywords-control">
									<TextListEditor
										value={config.whitelist}
										onChange={(v) => update({ whitelist: v })}
										hint={t("whitelist_hint")}
										placeholder={t("whitelist_placeholder")}
									/>
								</div>
							</SettingsGroup>
							<SettingsGroup
								label={t("external_keywords")}
								icon={DatabaseIcon}
								labelClassName="font-normal"
							>
								<SettingsPanel>
									<SourceToggles config={config} update={update} />
								</SettingsPanel>
							</SettingsGroup>
						</div>
					</>
				)}

				{activeSection === "account-rules" && (
					<>
						<PageHeading title={t("accounts")} />
						<SettingsGroup
							label={t("account_blacklist_title")}
							icon={UserSlashIcon}
							labelClassName="font-normal"
						>
							<AccountListSettings
								section="localBlacklist"
								config={config}
								update={update}
							/>
						</SettingsGroup>
						<SettingsGroup
							label={t("account_whitelist_title")}
							icon={ShieldCheckIcon}
							labelClassName="font-normal"
						>
							<AccountListSettings
								section="localWhitelist"
								config={config}
								update={update}
							/>
						</SettingsGroup>
						<SettingsGroup
							label={t("external_account_sources")}
							icon={DatabaseIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<AccountListSettings
									section="source"
									config={config}
									update={update}
								/>
							</SettingsPanel>
						</SettingsGroup>
					</>
				)}

				{activeSection === "backup" && (
					<>
						<PageHeading title={t("rule_backup_title")} />
						<SettingsGroup
							label={t("rule_backup")}
							icon={DatabaseIcon}
							labelClassName="font-normal"
						>
							<UserRulesTransfer config={config} update={update} />
						</SettingsGroup>
					</>
				)}

				{activeSection === "makeover" && (
					<>
						<PageHeading
							title={
								<>
									<XPlatformIcon /> {t("makeover")}
								</>
							}
						/>
						<SettingsGroup
							label={t("makeover_layout")}
							icon={LayoutIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={t("collapse_sidebar")}
									hint={t("collapse_sidebar_hint")}
									checked={config.collapseSidebar}
									onChange={toggleMakeover("collapseSidebar")}
								/>
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("makeover_distractions_tab_nav")}
							icon={WindowIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={t("hide_title_count")}
									hint={t("hide_title_count_hint")}
									checked={config.hideTitleCount}
									onChange={toggleMakeover("hideTitleCount")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_notification_badges")}
									hint={t("hide_notification_badges_hint")}
									checked={config.hideNotificationBadges}
									onChange={toggleMakeover("hideNotificationBadges")}
								/>
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("makeover_distractions_timeline")}
							icon={RssIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={t("hide_new_posts_prompt")}
									hint={t("hide_new_posts_prompt_hint")}
									checked={config.hideNewPostsPrompt}
									onChange={toggleMakeover("hideNewPostsPrompt")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_timeline_follow_suggestions")}
									hint={t("hide_timeline_follow_suggestions_hint")}
									checked={config.hideTimelineFollowSuggestions}
									onChange={toggleMakeover("hideTimelineFollowSuggestions")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_discover_more")}
									hint={t("hide_discover_more_hint")}
									checked={config.hideDiscoverMore}
									onChange={toggleMakeover("hideDiscoverMore")}
								/>
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("makeover_distractions_sidebar")}
							icon={LayoutRightIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={t("hide_live_streams")}
									hint={t("hide_live_streams_hint")}
									checked={config.hideLiveStreams}
									onChange={toggleMakeover("hideLiveStreams")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_sports_scores")}
									hint={t("hide_sports_scores_hint")}
									checked={config.hideSportsScores}
									onChange={toggleMakeover("hideSportsScores")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_trends")}
									hint={t("hide_trends_hint")}
									checked={config.hideTrends}
									onChange={toggleMakeover("hideTrends")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_follow_suggestions")}
									hint={t("hide_follow_suggestions_hint")}
									checked={config.hideFollowSuggestions}
									onChange={toggleMakeover("hideFollowSuggestions")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_footer")}
									hint={t("hide_footer_hint")}
									checked={config.hideFooter}
									onChange={toggleMakeover("hideFooter")}
								/>
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("makeover_distractions_floating")}
							icon={MessageIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={t("hide_grok_button")}
									hint={t("hide_grok_button_hint")}
									checked={config.hideGrokButton}
									onChange={toggleMakeover("hideGrokButton")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_message_button")}
									hint={t("hide_message_button_hint")}
									checked={config.hideMessageButton}
									onChange={toggleMakeover("hideMessageButton")}
								/>
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("makeover_branding")}
							icon={XPlatformIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={
										<>
											{t("hide_premium_promo_before_platform")}
											<XPlatformIcon />
											{t("hide_premium_promo_after_platform")}
										</>
									}
									switchLabel={`${t("hide_premium_promo")} ${t("x_platform")}`}
									hint={t("hide_premium_promo_hint")}
									checked={config.hidePremiumPromo}
									onChange={toggleMakeover("hidePremiumPromo")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("hide_premium_feature_prompt")}
									hint={t("hide_premium_feature_prompt_hint")}
									checked={config.hidePremiumFeaturePrompt}
									onChange={toggleMakeover("hidePremiumFeaturePrompt")}
								/>
								<SettingsDivider />
								<XToggle
									label={t("use_blue_bird")}
									hint={
										<>
											{t("use_blue_bird_hint_before")}
											<XPlatformIcon />
											{t("use_blue_bird_hint_between")}
											<TwitterPlatformIcon />
											{t("use_blue_bird_hint_after")}
										</>
									}
									checked={config.useBlueBird}
									onChange={toggleMakeover("useBlueBird")}
								/>
							</SettingsPanel>
						</SettingsGroup>
					</>
				)}

				{activeSection === "filtering" && (
					<>
						<PageHeading title={t("filtering")} />
						<SettingsGroup
							label={t("content_filters")}
							icon={SlidersIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={t("filter_media_ads")}
									hint={t("filter_media_ads_hint")}
									checked={config.filterMediaAds}
									onChange={(v) => update({ filterMediaAds: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("filter_card_ads")}
									hint={t("filter_card_ads_hint")}
									checked={config.filterCardAds}
									onChange={(v) => update({ filterCardAds: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("filter_parody_accounts")}
									hint={t("filter_parody_accounts_hint")}
									checked={config.filterParodyAccounts}
									onChange={(v) => update({ filterParodyAccounts: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("filter_fan_accounts")}
									hint={t("filter_fan_accounts_hint")}
									checked={config.filterFanAccounts}
									onChange={(v) => update({ filterFanAccounts: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("filter_commentary_accounts")}
									hint={t("filter_commentary_accounts_hint")}
									checked={config.filterCommentaryAccounts}
									onChange={(v) => update({ filterCommentaryAccounts: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("filter_automated_accounts")}
									hint={t("filter_automated_accounts_hint")}
									checked={config.filterAutomatedAccounts}
									onChange={(v) => update({ filterAutomatedAccounts: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("behavior_filter")}
									hint={t("behavior_filter_hint")}
									checked={config.behaviorFilterEnabled}
									onChange={(v) => update({ behaviorFilterEnabled: v })}
								/>
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("treatment")}
							icon={SlidersIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<EffectSettings
									config={config}
									update={update}
									description={t("filter_effect_hint")}
								/>
								{/* Dim opacity is meaningless outside Dim mode. It stays mounted so
								    the slider keeps its state, and collapses through CSS so the
								    height animates instead of jumping when the mode changes. */}
								<div
									className="settings-reveal"
									data-open={config.mode === "dim"}
									inert={config.mode !== "dim"}
								>
									<div className="settings-reveal-inner">
										<SettingsDivider />
										<SettingsRow
											label={t("dim_opacity")}
											description={t("dim_opacity_hint")}
											control={
												<div className="flex shrink-0 items-center gap-2">
													<input
														type="range"
														min={MIN_DIM_OPACITY}
														max={MAX_DIM_OPACITY}
														step={0.05}
														value={config.dimOpacity}
														onChange={(event) =>
															update({
																dimOpacity: Number(event.target.value),
															})
														}
														aria-label={t("dim_opacity")}
														aria-valuetext={`${Math.round(config.dimOpacity * 100)}%`}
														className="h-1.5 w-36 cursor-pointer accent-x-accent"
													/>
													<span className="w-9 text-right text-xs tabular-nums text-x-muted">
														{Math.round(config.dimOpacity * 100)}%
													</span>
												</div>
											}
										/>
										<DimPreview opacity={config.dimOpacity} />
									</div>
								</div>
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("filter_display")}
							icon={SlidersIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<XToggle
									label={t("show_actual_reply_count")}
									hint={t("show_actual_reply_count_hint")}
									checked={config.showActualReplyCount}
									onChange={(v) => update({ showActualReplyCount: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("show_filter_reason")}
									hint={t("show_filter_reason_hint")}
									checked={config.showFilterReason}
									onChange={(v) => update({ showFilterReason: v })}
								/>
								<SettingsDivider />
								<XToggle
									label={t("reveal_on_hover")}
									hint={t("reveal_on_hover_hint")}
									checked={config.revealOnHover}
									onChange={(v) => update({ revealOnHover: v })}
								/>
							</SettingsPanel>
						</SettingsGroup>
					</>
				)}

				{activeSection === "advanced" && (
					<>
						<PageHeading title={t("advanced")} />
						<SettingsGroup
							label={t("matching")}
							icon={SearchIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<Advanced section="matching" config={config} update={update} />
							</SettingsPanel>
						</SettingsGroup>
						<SettingsGroup
							label={t("diagnostics")}
							icon={DiagnosticsIcon}
							labelClassName="font-normal"
						>
							<SettingsPanel>
								<Advanced
									section="diagnostics"
									config={config}
									update={update}
								/>
							</SettingsPanel>
							<AnimatedDebugLogPanel visible={config.debugLogging} />
						</SettingsGroup>
					</>
				)}

				{activeSection === "about" && <AboutPage />}

				{activeSection === "ai-models" && (
					<AiModelsPage config={config} update={update} />
				)}

				{activeSection === "experimental" && (
					<>
						<PageHeading title={t("experimental")} />
						<SettingsGroup
							label={t("ai_filter_group")}
							description={t(
								"ai_filter_privacy",
								resolveJevProvider(
									config.aiProviders,
									config.aiFilterProviderId,
								).label,
							)}
							icon={ExperimentalIcon}
							labelClassName="font-normal"
						>
							<AiSecondPass config={config} update={update} />
						</SettingsGroup>
						<SettingsGroup
							label={t("ai_llm_group")}
							description={t("ai_llm_privacy")}
							icon={MessageIcon}
							labelClassName="font-normal"
						>
							<AiLlmPass config={config} update={update} />
						</SettingsGroup>
					</>
				)}
			</div>
		</main>
	);
}

function AboutPage() {
	const version = chrome.runtime.getManifest().version;

	return (
		<>
			<PageHeading
				title={t("about")}
				description={
					<>
						{t("about_intro_before_platform")}
						<XPlatformIcon />
						{t("about_intro_after_platform")}
					</>
				}
			/>
			<section className="about-hero" aria-labelledby="about-idea-title">
				<div className="about-brand" aria-hidden="true">
					<img src="/icons/icon-128.png" alt="" />
					<span>{version}</span>
				</div>
				<div>
					<h2 id="about-idea-title">{t("about_idea_title")}</h2>
					<p>
						<XPlatformIcon />
						{t("about_idea_body_after_platform")}
						<XPlatformIcon />
						{t("about_idea_body_after_api")}
					</p>
				</div>
			</section>
			<div className="about-grid">
				<section className="about-card" aria-labelledby="about-name-title">
					<h2 id="about-name-title">{t("about_name_title")}</h2>
					<p>{t("about_name_body")}</p>
				</section>
				<section className="about-card" aria-labelledby="about-open-title">
					<h2 id="about-open-title">{t("about_open_title")}</h2>
					<p>{t("about_open_body")}</p>
				</section>
			</div>
			<a
				href="https://coryso.com/?utm_source=bluenoise&utm_medium=extension&utm_campaign=about"
				target="_blank"
				rel="noreferrer"
				className="about-studio"
			>
				<div>
					<h2>
						{t("about_studio_title")}
						<ExternalLinkIcon aria-hidden="true" />
					</h2>
					<p>{t("about_studio_body")}</p>
				</div>
			</a>
			<nav className="about-actions" aria-label={t("about_links_label")}>
				<a
					href="https://github.com/rokcso/bluenoise"
					target="_blank"
					rel="noreferrer"
					className="about-action about-action-primary"
				>
					{t("about_github")}
					<ExternalLinkIcon aria-hidden="true" />
				</a>
				<a
					href="https://x.com/intent/follow?screen_name=rokcso"
					target="_blank"
					rel="noreferrer"
					className="about-action"
				>
					{t("follow_maker")}
					<ExternalLinkIcon aria-hidden="true" />
				</a>
			</nav>
		</>
	);
}

function XPlatformIcon({
	className,
	"aria-hidden": ariaHidden,
}: {
	className?: string;
	"aria-hidden"?: boolean | "true" | "false";
}) {
	return (
		<XFillIcon
			aria-hidden={ariaHidden}
			aria-label={ariaHidden ? undefined : t("x_platform")}
			className={
				className ?? "mx-0.5 inline-block h-[0.9em] w-[0.9em] align-[-0.12em]"
			}
		/>
	);
}

function TwitterPlatformIcon() {
	return (
		<TwitterIcon
			aria-label={t("twitter_platform")}
			className="mx-0.5 inline-block h-[0.9em] w-[0.9em] align-[-0.12em] text-[#1D9BF0]"
		/>
	);
}

function AccountListSettings({
	section,
	config,
	update,
}: {
	section: "localBlacklist" | "localWhitelist" | "source";
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	const [snapshots, setSnapshots] = useState<
		Record<string, AccountListSnapshot>
	>({});
	const [syncingSource, setSyncingSource] = useState<string | null>(null);

	useEffect(() => {
		let active = true;
		chrome.storage.local.get(RULE_DATA_KEY).then((result) => {
			if (active)
				setSnapshots(loadRuleData(result[RULE_DATA_KEY]).accounts.external);
		});
		const onChanged = (
			changes: { [key: string]: chrome.storage.StorageChange },
			area: string,
		) => {
			if (area === "local" && changes[RULE_DATA_KEY]) {
				setSnapshots(
					loadRuleData(changes[RULE_DATA_KEY].newValue).accounts.external,
				);
			}
		};
		chrome.storage.onChanged.addListener(onChanged);
		return () => {
			active = false;
			chrome.storage.onChanged.removeListener(onChanged);
		};
	}, []);

	async function sync(sourceId: string) {
		setSyncingSource(sourceId);
		try {
			await chrome.runtime.sendMessage({
				type: "BLUENOISE_SYNC_ACCOUNT_LIST",
				sourceId,
			});
		} finally {
			setSyncingSource(null);
		}
	}
	if (section === "localBlacklist" || section === "localWhitelist") {
		const isBlacklist = section === "localBlacklist";
		return (
			<div className="rules-keywords-control">
				<TextListEditor
					value={
						isBlacklist ? config.accountBlacklist : config.accountWhitelist
					}
					onChange={(v) =>
						update(
							isBlacklist ? { accountBlacklist: v } : { accountWhitelist: v },
						)
					}
					hint={t(
						isBlacklist ? "account_blacklist_hint" : "account_whitelist_hint",
					)}
					placeholder={t(
						isBlacklist
							? "account_blacklist_placeholder"
							: "account_whitelist_placeholder",
					)}
				/>
			</div>
		);
	}
	const sources = DEFAULT_ACCOUNT_LIST_SOURCES;

	return (
		<div>
			{sources
				.map((source) => {
					const snapshot = snapshots[source.id];
					const status = snapshot
						? source.format === "one-per-line" ||
							source.includeWhitelist === false
							? `${t("account_blacklist_count", String(snapshot.blacklistCount))} · ${t("last_synced", new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(snapshot.syncedAt))}`
							: t(
									"account_status",
									String(snapshot.blacklistCount),
									String(snapshot.whitelistCount),
									new Intl.DateTimeFormat(undefined, {
										dateStyle: "medium",
										timeStyle: "short",
									}).format(snapshot.syncedAt),
								)
						: t("not_synced");
					const enabled = config.accountSourceEnabled[source.id] ?? false;
					const metadata = snapshot?.syncError || status;
					return (
						<div
							key={source.id}
							className="flex items-center justify-between gap-4 py-3"
						>
							<div className="min-w-0 flex-1">
								<a
									href={source.homepageUrl ?? MXGA_REPO_URL}
									target="_blank"
									rel="noreferrer"
									className="inline-flex w-fit items-center gap-1 text-sm font-medium transition-colors hover:text-x-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
								>
									{source.name}
									<ExternalLinkIcon
										className="h-3.5 w-3.5"
										aria-hidden="true"
									/>
								</a>
								<span className="mt-1 block truncate text-xs text-x-muted">
									{metadata}
								</span>
								{source.format === "one-per-line" && (
									<a
										href={source.blacklistUrl}
										target="_blank"
										rel="noreferrer"
										className="mt-1 block truncate text-xs text-x-muted underline decoration-x-border underline-offset-2 transition-colors hover:text-x-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
										title={source.blacklistUrl}
									>
										{source.blacklistUrl}
									</a>
								)}
								{source.id === "mxga" && (
									<a
										href={MXGA_DATA_URL}
										target="_blank"
										rel="noreferrer"
										className="mt-1 block truncate text-xs text-x-muted underline decoration-x-border underline-offset-2 transition-colors hover:text-x-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
										title={t("account_source_link")}
									>
										{t("account_source_link")}
									</a>
								)}
							</div>
							<div className="flex shrink-0 items-center gap-1">
								<button
									type="button"
									onClick={() => void sync(source.id)}
									disabled={syncingSource !== null}
									className="flex cursor-pointer items-center gap-1 rounded-full border border-x-border px-2.5 py-1 text-xs text-x-fg hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
								>
									{syncingSource === source.id ? (
										<LoaderIcon
											aria-hidden="true"
											className="h-3 w-3 animate-spin"
										/>
									) : (
										<RefreshIcon aria-hidden="true" className="h-3 w-3" />
									)}
									{t("sync")}
								</button>
								<BinarySwitch
									checked={enabled}
									label={source.name}
									onChange={(v) => {
										update({
											accountSourceEnabled: {
												...config.accountSourceEnabled,
												[source.id]: v,
											},
										});
										if (v)
											void chrome.runtime.sendMessage({
												type: "BLUENOISE_SYNC_ACCOUNT_LIST",
												sourceId: source.id,
											});
									}}
								/>
							</div>
						</div>
					);
				})
				.map((node, i) => (
					<div key={sources[i].id}>
						{i > 0 && <SettingsDivider />}
						{node}
					</div>
				))}
		</div>
	);
}

function UserRulesTransfer({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	const [message, setMessage] = useState("");
	const [pendingImport, setPendingImport] = useState<ImportPreview | null>(
		null,
	);
	const exportRules = () => {
		const rules = defaultRuleData();
		rules.keywords.user = {
			block: config.userKeywords,
			allow: config.whitelist,
		};
		rules.accounts.user = {
			block: config.accountBlacklist,
			allow: config.accountWhitelist,
		};
		const blob = new Blob([JSON.stringify(exportUserRules(rules), null, 2)], {
			type: "application/json",
		});
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = `bluenoise-user-rules-${new Date().toISOString().slice(0, 10)}.json`;
		link.click();
		URL.revokeObjectURL(url);
	};
	const importRules = async (file: File) => {
		try {
			const preview = parseUserRulesImport(await file.text(), {
				preserveDuplicates: true,
			});
			setPendingImport(preview);
		} catch (error) {
			setMessage(error instanceof Error ? error.message : String(error));
		}
	};
	const applyImport = (mode: "replace" | "merge" | "append") => {
		if (!pendingImport) return;
		const current = defaultRuleData();
		current.keywords.user = {
			block: config.userKeywords,
			allow: config.whitelist,
		};
		current.accounts.user = {
			block: config.accountBlacklist,
			allow: config.accountWhitelist,
		};
		const next = applyUserRulesImport(current, pendingImport.rules, mode);
		update({
			userKeywords: next.keywords.user.block,
			whitelist: next.keywords.user.allow,
			accountBlacklist: next.accounts.user.block,
			accountWhitelist: next.accounts.user.allow,
		});
		setMessage(
			t(
				mode === "replace"
					? "rule_import_success_replace"
					: mode === "append"
						? "rule_import_success_append"
						: "rule_import_success_merge",
				String(pendingImport.ignored),
			),
		);
		setPendingImport(null);
	};
	return (
		<div>
			<SettingsPanel>
				<SettingsRow
					label={t("rule_export_title")}
					description={t("rule_export_description")}
					control={
						<button
							type="button"
							onClick={exportRules}
							className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-x-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
						>
							<DownloadIcon className="h-3.5 w-3.5" aria-hidden="true" />
							{t("rule_export_action")}
						</button>
					}
				/>
				<SettingsDivider />
				<SettingsRow
					label={t("rule_import_title")}
					description={t("rule_import_description")}
					control={
						<button
							type="button"
							onClick={() => input.current?.click()}
							className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-x-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
						>
							<UploadIcon className="h-3.5 w-3.5" aria-hidden="true" />
							{t("rule_import_action")}
						</button>
					}
				/>
			</SettingsPanel>
			<input
				ref={input}
				type="file"
				accept="application/json,.json"
				className="hidden"
				onChange={(event) => {
					const file = event.target.files?.[0];
					if (file) void importRules(file);
					event.currentTarget.value = "";
				}}
			/>
			{message && <p className="mt-3 text-xs text-x-muted">{message}</p>}
			{pendingImport && (
				<ImportModeDialog
					preview={pendingImport}
					onCancel={() => setPendingImport(null)}
					onSelect={applyImport}
				/>
			)}
		</div>
	);
}

function ImportModeDialog({
	preview,
	onCancel,
	onSelect,
}: {
	preview: ImportPreview;
	onCancel: () => void;
	onSelect: (mode: "replace" | "merge" | "append") => void;
}) {
	const [mode, setMode] = useState<"replace" | "merge" | "append">("merge");
	const total =
		preview.rules.keywords.block.length +
		preview.rules.keywords.allow.length +
		preview.rules.accounts.block.length +
		preview.rules.accounts.allow.length;
	return (
		<div
			className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4"
			role="dialog"
			aria-modal="true"
			aria-label={t("rule_import_dialog_title")}
		>
			<div className="w-full max-w-md rounded-xl border border-x-border bg-x-bg p-5 shadow-xl">
				<h2 className="text-base font-semibold">
					{t("rule_import_dialog_title")}
				</h2>
				<p className="mt-2 text-sm text-x-muted">
					{t(
						"rule_import_dialog_summary",
						String(total),
						String(preview.ignored),
					)}
				</p>
				<div className="mt-4 grid gap-2">
					<button
						type="button"
						onClick={() => setMode("merge")}
						aria-pressed={mode === "merge"}
						className={`rounded-lg border p-3 text-left text-sm ${mode === "merge" ? "border-x-accent bg-x-hover" : "border-x-border"}`}
					>
						<strong>{t("rule_import_mode_merge")}</strong>
						<span className="mt-1 block text-xs text-x-muted">
							{t("rule_import_mode_merge_description")}
						</span>
					</button>
					<button
						type="button"
						onClick={() => setMode("append")}
						aria-pressed={mode === "append"}
						className={`rounded-lg border p-3 text-left text-sm ${mode === "append" ? "border-x-accent bg-x-hover" : "border-x-border"}`}
					>
						<strong>{t("rule_import_mode_append")}</strong>
						<span className="mt-1 block text-xs text-x-muted">
							{t("rule_import_mode_append_description")}
						</span>
					</button>
					<button
						type="button"
						onClick={() => setMode("replace")}
						aria-pressed={mode === "replace"}
						className={`rounded-lg border p-3 text-left text-sm text-x-red ${mode === "replace" ? "border-x-red bg-x-hover" : "border-x-red/20"}`}
					>
						<strong>{t("rule_import_mode_replace")}</strong>
						<span className="mt-1 block text-xs text-x-muted">
							{t("rule_import_mode_replace_description")}
						</span>
					</button>
				</div>
				<div className="mt-4 flex justify-end gap-2">
					<button
						type="button"
						onClick={onCancel}
						className="rounded-full px-3 py-1.5 text-sm text-x-muted hover:bg-x-hover"
					>
						{t("cancel")}
					</button>
					<button
						type="button"
						onClick={() => onSelect(mode)}
						className="rounded-full bg-x-accent px-4 py-1.5 text-sm font-medium text-x-accent-fg"
					>
						{t("rule_import_confirm")}
					</button>
				</div>
			</div>
		</div>
	);
}

/* ---------- Brand ---------- */

function Logo() {
	return (
		<div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-x-border bg-x-surface">
			<img
				src="/icons/icon-48.png"
				alt=""
				width={48}
				height={48}
				className="h-full w-full object-cover"
			/>
		</div>
	);
}

/* ---------- Master switch ---------- */

function MasterSwitch({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	return (
		<BinarySwitch
			checked={config.enabled}
			label={config.enabled ? t("enabled_on") : t("enabled_off")}
			onChange={(enabled) => update({ enabled })}
		/>
	);
}

function PageCleanupSwitch({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	return (
		<BinarySwitch
			checked={config.pageCleanupEnabled}
			label={
				config.pageCleanupEnabled ? t("x_makeover_on") : t("x_makeover_off")
			}
			onChange={(pageCleanupEnabled) => update({ pageCleanupEnabled })}
		/>
	);
}

/** Shared binary switch with an in-rail thumb for both states. */
function BinarySwitch({
	checked,
	onChange,
	label,
}: {
	checked: boolean;
	onChange: (value: boolean) => void;
	label: string;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			onClick={() => onChange(!checked)}
			className={`binary-switch ${checked ? "is-on" : "is-off"}`}
		>
			<span className="binary-switch-track" aria-hidden="true" />
			<span className="binary-switch-thumb" aria-hidden="true" />
		</button>
	);
}

/* ---------- Effect settings (segmented control + slider) ---------- */

function EffectSettings({
	config,
	update,
	compact = false,
	description,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
	compact?: boolean;
	description?: string;
}) {
	const options = [
		{ value: "dim", label: t("mode_dim") },
		{ value: "collapse", label: t("mode_collapse") },
		{ value: "hide", label: t("mode_hide") },
	] as const;
	const activeIndex = options.findIndex((o) => o.value === config.mode);

	return (
		<section>
			{compact ? (
				<SettingsRow
					label={t("filter_effect")}
					description={description}
					control={
						<div className="relative grid h-9 w-fit shrink-0 grid-cols-3 rounded-full border border-x-border bg-x-bg p-1">
							<div
								className="absolute bottom-1 left-1 top-1 w-[calc(33.333%-2.667px)] rounded-full bg-x-accent transition-transform duration-200"
								style={{ transform: `translateX(${activeIndex * 100}%)` }}
							/>
							{options.map((opt) => (
								<button
									key={opt.value}
									type="button"
									onClick={() => update({ mode: opt.value })}
									aria-pressed={config.mode === opt.value}
									className={`relative z-10 cursor-pointer rounded-full px-3 text-sm font-semibold transition-colors focus-visible:outline-none ${
										config.mode === opt.value
											? "text-x-accent-fg"
											: "text-x-muted hover:text-x-fg"
									}`}
								>
									{opt.label}
								</button>
							))}
						</div>
					}
				/>
			) : (
				<>
					<span className="mb-2 block">
						<span className="text-xs font-medium text-x-muted">
							{t("filter_effect")}
						</span>
						{description && (
							<span className="text-xs leading-5 text-x-muted">
								{description}
							</span>
						)}
					</span>
					<div className="relative grid h-10 w-full grid-cols-3 rounded-full border border-x-border bg-x-bg p-1">
						<div
							className="absolute bottom-1 left-1 top-1 w-[calc(33.333%-2.667px)] rounded-full bg-x-accent transition-transform duration-200"
							style={{ transform: `translateX(${activeIndex * 100}%)` }}
						/>
						{options.map((opt) => (
							<button
								key={opt.value}
								type="button"
								onClick={() => update({ mode: opt.value })}
								aria-pressed={config.mode === opt.value}
								className={`relative z-10 cursor-pointer rounded-full px-3 text-sm font-semibold transition-colors focus-visible:outline-none ${
									config.mode === opt.value
										? "text-x-accent-fg"
										: "text-x-muted hover:text-x-fg"
								}`}
							>
								{opt.label}
							</button>
						))}
					</div>
				</>
			)}
		</section>
	);
}

/** Inline sample so the dim opacity is observable on the settings page. */
function DimPreview({ opacity }: { opacity: number }) {
	return (
		<div className="mb-1 rounded-lg border border-x-border bg-x-bg px-4 py-3">
			<span className="mb-2 block text-xs font-medium text-x-muted">
				{t("dim_opacity_preview")}
			</span>
			<div style={{ opacity }} className="pointer-events-none select-none">
				<div className="flex items-center gap-2">
					<img
						src="/icons/icon-48.png"
						alt=""
						className="h-8 w-8 shrink-0 rounded-full"
					/>
					<div className="min-w-0">
						<div className="text-sm font-semibold text-x-fg">BlueNoise</div>
						<div className="text-xs text-x-muted">@bluenoise</div>
					</div>
				</div>
				<p className="mt-2 text-sm leading-6 text-x-fg">
					{t("dim_opacity_preview_text")}
				</p>
			</div>
		</div>
	);
}

/* ---------- Accordion ---------- */

function PageHeading({
	title,
	description,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
}) {
	return (
		<header className="options-page-heading">
			<h1 className="options-page-title">{title}</h1>
			{description && <p>{description}</p>}
		</header>
	);
}

function SettingsGroup({
	label,
	description,
	icon: Icon,
	labelClassName,
	action,
	children,
}: {
	label: string;
	description?: string;
	icon?: React.ElementType;
	labelClassName?: string;
	/** Trailing control on the title line, e.g. an "add" button. */
	action?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<section className="settings-group">
			<div className="settings-group-label flex items-start justify-between gap-3">
				<div className="min-w-0">
					<div className="flex items-center gap-2">
						{Icon && (
							<Icon className="h-4 w-4 text-x-muted" aria-hidden="true" />
						)}
						<h2 className={labelClassName}>{label}</h2>
					</div>
					{description && <p>{description}</p>}
				</div>
				{action && <div className="shrink-0">{action}</div>}
			</div>
			{children}
		</section>
	);
}

function SettingsPanel({ children }: { children: React.ReactNode }) {
	return (
		<section className="settings-panel">
			<div className="settings-panel-body">{children}</div>
		</section>
	);
}

function SettingsRow({
	label,
	description,
	control,
}: {
	label: React.ReactNode;
	description?: React.ReactNode;
	control: React.ReactNode;
}) {
	return (
		<div className="settings-row">
			<div className="settings-row-copy">
				<span className="text-sm">{label}</span>
				{description && (
					<span className="settings-row-description">{description}</span>
				)}
			</div>
			{control}
		</div>
	);
}

function SettingsDivider() {
	return <div className="settings-divider" aria-hidden="true" />;
}

/* ---------- Sources ---------- */

function SourceToggles({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	return (
		<div className="flex flex-col">
			{config.subscriptions.map((source, index) => (
				<div key={source.id}>
					{index > 0 && <SettingsDivider />}
					<SourceToggle source={source} config={config} update={update} />
				</div>
			))}
		</div>
	);
}

function SourceToggle({
	source,
	config,
	update,
}: {
	source: KeywordSubscription;
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	const [syncing, setSyncing] = useState(false);
	const [error, setError] = useState("");
	async function sync() {
		setSyncing(true);
		setError("");
		try {
			const words = await fetchKeywordSource(source);
			update({
				subscriptions: config.subscriptions.map((s) =>
					s.id === source.id
						? { ...s, keywords: words, syncedAt: Date.now() }
						: s,
				),
			});
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setSyncing(false);
		}
	}

	const subtitle = source.keywords
		? t(
				source.keywords.length === 1
					? "keyword_count_one"
					: "keyword_count_other",
				String(source.keywords.length),
			)
		: t("not_synced");
	const syncStatus = source.syncedAt
		? `${subtitle} · ${t("last_synced", new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(source.syncedAt))}`
		: subtitle;
	return (
		<div className={source.enabled ? "" : "opacity-70"}>
			<div className="flex items-center justify-between gap-4 py-3">
				<div className="min-w-0 flex-1">
					<a
						href={source.homepageUrl}
						target="_blank"
						rel="noreferrer"
						className="inline-flex items-center gap-1 text-sm font-medium transition-colors hover:text-x-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
					>
						{source.name}
						<ExternalLinkIcon className="h-3.5 w-3.5" aria-hidden="true" />
					</a>
					<span className="mt-1 block text-xs text-x-muted">{syncStatus}</span>
					<a
						href={source.url}
						target="_blank"
						rel="noreferrer"
						className="mt-1 block truncate text-xs text-x-muted underline decoration-x-border underline-offset-2 transition-colors hover:text-x-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
						title={source.url}
					>
						{source.url}
					</a>
				</div>
				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={sync}
						disabled={syncing}
						className="flex cursor-pointer items-center gap-1 rounded-full border border-x-border px-2.5 py-1 text-xs text-x-fg hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
					>
						{syncing ? (
							<LoaderIcon aria-hidden="true" className="h-3 w-3 animate-spin" />
						) : (
							<RefreshIcon aria-hidden="true" className="h-3 w-3" />
						)}
						{t("sync")}
					</button>
					<BinarySwitch
						checked={source.enabled}
						label={source.name}
						onChange={(enabled) =>
							update({
								subscriptions: config.subscriptions.map((s) =>
									s.id === source.id ? { ...s, enabled } : s,
								),
							})
						}
					/>
				</div>
			</div>

			{error && <p className="pb-3 break-words text-xs text-x-red">{error}</p>}
		</div>
	);
}

/* ---------- Keywords / whitelist textareas ---------- */

function TextListEditor({
	value,
	onChange,
	hint,
	placeholder,
}: {
	value: string[];
	onChange: (v: string[]) => void;
	hint: string;
	placeholder: string;
}) {
	const [draft, setDraft] = useState(value.join("\n"));

	useEffect(() => {
		setDraft(value.join("\n"));
	}, [value]);

	function commit(next: string) {
		onChange(
			next
				.split("\n")
				.map((s) => s.trim())
				.filter(Boolean),
		);
	}

	return (
		<label className="keyword-editor flex flex-col gap-1.5">
			<span className="text-xs text-x-muted">{hint}</span>
			<textarea
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={(e) => commit(e.target.value)}
				onKeyDown={(e) => {
					if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
						e.preventDefault();
						commit(draft);
						e.currentTarget.blur();
					}
				}}
				name="keywords"
				autoComplete="off"
				autoCapitalize="none"
				autoCorrect="off"
				spellCheck={false}
				placeholder={placeholder}
				className="keyword-editor-input w-full resize-y rounded-lg border border-x-border bg-x-bg p-3 font-mono text-xs text-x-fg outline-none focus:border-x-accent focus-visible:ring-2 focus-visible:ring-x-accent/30"
			/>
		</label>
	);
}

/* ---------- Advanced ---------- */

/* ---------- Experimental: Jev second pass ---------- */

/**
 * Opt-in second pass: replies no rule matched are sent to Jev, and a verdict
 * above the confidence threshold becomes an ordinary filter hit.
 *
 * The API key never touches `AppConfig` (which syncs) or `RuleData` (which is
 * exported). It is written straight to `storage.local`, and the origin is
 * requested at runtime so a default install keeps its existing permissions.
 */
function AiSecondPass({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	const [error, setError] = useState("");
	const [apiKey, setApiKey] = useState("");
	// The key arrives one microtask after mount, but the switch gates on it. Until
	// that lands a click would report "add a key" for a key that exists, so the
	// panel advertises hydration and tests can wait for it instead of sleeping.
	const [keyReady, setKeyReady] = useState(false);
	const provider = resolveJevProvider(
		config.aiProviders,
		config.aiFilterProviderId,
	);
	const jevProviders = providersOfKind(config.aiProviders, "jev");
	const providerLabel = provider.label || provider.id;

	// Mirror the selected provider's key so the toggle can gate on it
	// synchronously: the origin request has to sit inside the click's user
	// gesture, and an await before it would drop that gesture.
	useEffect(() => {
		const read = () =>
			chrome.storage.local.get(AI_SECRETS_KEY).then((stored) => {
				setApiKey(
					aiKeyFor(parseAiSecrets(stored[AI_SECRETS_KEY]), provider.id),
				);
				setKeyReady(true);
			});
		void read();
		const onChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			area: string,
		) => {
			if (area === "local" && changes[AI_SECRETS_KEY]) void read();
		};
		chrome.storage.onChanged.addListener(onChange);
		return () => chrome.storage.onChanged.removeListener(onChange);
	}, [provider.id]);

	async function toggle(enabled: boolean) {
		setError("");
		if (enabled) {
			// Check the key first. Without one there is nothing to send, and the
			// permission dialog would pop for a switch that cannot turn on; that
			// dialog also tears this page down, which is what made the switch
			// look broken (and reload) on every click.
			if (!apiKey) {
				setError(t("ai_filter_key_required"));
				return;
			}
			const origin = originPatternFor(provider.endpoint);
			if (!origin) {
				setError(t("ai_filter_endpoint_required"));
				return;
			}
			// The worker can only reach the endpoint once the user grants its
			// origin; asking here keeps the install-time permission list unchanged.
			const granted = await chrome.permissions
				.request({ origins: [origin] })
				.catch(() => false);
			if (!granted) {
				setError(t("ai_filter_permission_denied"));
				return;
			}
		}
		update({ aiFilterEnabled: enabled });
	}

	return (
		<div data-bluenoise-key-ready={keyReady ? "1" : "0"}>
			<SettingsPanel>
				<XToggle
					label={t("ai_filter_enable")}
					hint={t("ai_filter_enable_hint", providerLabel)}
					checked={config.aiFilterEnabled}
					onChange={(v) => void toggle(v)}
				/>
				<SettingsDivider />
				<SettingsRow
					label={t("ai_filter_model")}
					description={t("ai_filter_model_hint")}
					control={
						<div className="w-40 shrink-0 self-center">
							<SelectMenu
								value={provider.id}
								ariaLabel={t("ai_filter_model")}
								options={jevProviders.map((option) => ({
									value: option.id,
									label: option.label || option.id,
								}))}
								onChange={(next) => update({ aiFilterProviderId: next })}
							/>
						</div>
					}
				/>
			</SettingsPanel>
			<div className="mt-3 flex flex-col gap-2 text-xs text-x-muted">
				<p>{t("ai_filter_provider", providerLabel, provider.model || "—")}</p>
				{provider.builtin && (
					<a
						href={AI_PROVIDER.docsUrl}
						target="_blank"
						rel="noreferrer"
						className="inline-flex w-fit items-center gap-1 underline decoration-x-border underline-offset-2 transition-colors hover:text-x-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
					>
						{t("ai_filter_docs")}
						<ExternalLinkIcon className="h-3.5 w-3.5" aria-hidden="true" />
					</a>
				)}
			</div>
			{error && <p className="mt-3 text-xs text-x-muted">{error}</p>}
		</div>
	);
}

/** A provider form in flight. `isNew` decides append vs. replace on save. */
type AiProviderDraft = AiProviderConfig & { isNew: boolean };

/**
 * The preference pass: the user writes what they do not want to see, and a chat
 * model judges unmatched replies against that text. Independent of the judgment
 * pass above, including its model choice.
 */
function AiLlmPass({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	const [error, setError] = useState("");
	const [apiKey, setApiKey] = useState("");
	const llmProviders = providersOfKind(config.aiProviders, "llm");
	const provider = resolveLlmProvider(
		config.aiProviders,
		config.aiLlmProviderId,
	);
	const providerLabel = provider ? provider.label || provider.id : "";
	const providerId = provider?.id ?? "";
	// Typed locally and committed on blur, like the keyword editor. Writing on
	// every keystroke would mean one sync write per character (the quota is 120
	// per minute) and, through the matching-keys list, a full page re-scan.
	const [draftPreference, setDraftPreference] = useState(
		config.aiLlmPreference,
	);
	useEffect(() => {
		// Adopt changes made elsewhere: another tab, or the preset button.
		setDraftPreference(config.aiLlmPreference);
	}, [config.aiLlmPreference]);

	function commitPreference(next: string) {
		if (next === config.aiLlmPreference) return;
		update({ aiLlmPreference: next });
	}

	// The AI-writing rubric is enough on its own; a written preference is optional.
	const criteriaReady = llmCriteriaUsable(
		draftPreference,
		config.aiLlmAiWriting,
	);

	// Same synchronous mirror as the judgment pass: the origin request must stay
	// inside the click's user gesture.
	useEffect(() => {
		const read = () =>
			chrome.storage.local.get(AI_SECRETS_KEY).then((stored) => {
				const secrets = parseAiSecrets(stored[AI_SECRETS_KEY]);
				setApiKey(providerId ? aiKeyFor(secrets, providerId) : "");
			});
		void read();
		const onChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			area: string,
		) => {
			if (area === "local" && changes[AI_SECRETS_KEY]) void read();
		};
		chrome.storage.onChanged.addListener(onChange);
		return () => chrome.storage.onChanged.removeListener(onChange);
	}, [providerId]);

	async function toggle(enabled: boolean) {
		setError("");
		if (enabled) {
			if (!llmProviders.length || !provider) {
				setError(t("ai_llm_provider_required"));
				return;
			}
			if (!apiKey) {
				setError(t("ai_llm_key_required"));
				return;
			}
			const origin = originPatternFor(provider.endpoint);
			if (!origin) {
				setError(t("ai_filter_endpoint_required"));
				return;
			}
			const granted = await chrome.permissions
				.request({ origins: [origin] })
				.catch(() => false);
			if (!granted) {
				setError(t("ai_filter_permission_denied"));
				return;
			}
		}
		update({ aiLlmEnabled: enabled });
	}

	return (
		<>
			<SettingsPanel>
				<XToggle
					label={t("ai_llm_enable")}
					hint={t(
						"ai_llm_enable_hint",
						providerLabel || t("ai_llm_no_provider"),
					)}
					checked={config.aiLlmEnabled}
					onChange={(v) => void toggle(v)}
				/>
				<SettingsDivider />
				<SettingsRow
					label={t("ai_llm_model")}
					description={t("ai_llm_model_hint")}
					control={
						<div className="w-40 shrink-0 self-center">
							{llmProviders.length ? (
								<SelectMenu
									value={provider?.id ?? ""}
									ariaLabel={t("ai_llm_model")}
									options={llmProviders.map((option) => ({
										value: option.id,
										label: option.label || option.id,
									}))}
									onChange={(next) => update({ aiLlmProviderId: next })}
								/>
							) : (
								<span className="block text-right text-xs text-x-muted">
									{t("ai_llm_no_provider")}
								</span>
							)}
						</div>
					}
				/>
			</SettingsPanel>
			<div className="mt-3 flex flex-col gap-1.5">
				<label className="text-xs text-x-muted" htmlFor="ai-llm-preference">
					{t("ai_llm_preference")}
				</label>
				<textarea
					id="ai-llm-preference"
					value={draftPreference}
					onChange={(event) => setDraftPreference(event.target.value)}
					onBlur={(event) => commitPreference(event.target.value)}
					onKeyDown={(event) => {
						if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
							event.preventDefault();
							commitPreference(draftPreference);
							event.currentTarget.blur();
						}
						// Esc discards the draft and restores what is stored.
						if (event.key === "Escape")
							setDraftPreference(config.aiLlmPreference);
					}}
					rows={4}
					placeholder={t("ai_llm_preference_placeholder")}
					className="rules-keywords-control w-full resize-y rounded-lg border border-x-border bg-x-bg p-3 text-xs leading-5 text-x-fg outline-none focus:border-x-accent focus-visible:ring-2 focus-visible:ring-x-accent/30"
				/>
				<span
					className={`text-xs ${criteriaReady ? "text-x-muted" : "text-x-red"}`}
				>
					{!llmPreferenceUsable(draftPreference) && !config.aiLlmAiWriting
						? t("ai_llm_preference_required")
						: criteriaReady
							? t("ai_llm_preference_hint")
							: t("ai_llm_preference_required")}
				</span>
			</div>
			<div className="mt-3 flex flex-col gap-2 text-xs text-x-muted">
				<XToggle
					label={t("ai_llm_ai_writing")}
					hint={t("ai_llm_ai_writing_hint")}
					checked={config.aiLlmAiWriting}
					onChange={(v) => update({ aiLlmAiWriting: v })}
				/>
				<p>
					{provider
						? t("ai_filter_provider", providerLabel, provider.model || "—")
						: t("ai_llm_no_provider")}
				</p>
			</div>
			{error && <p className="mt-3 text-xs text-x-muted">{error}</p>}
		</>
	);
}

/** One choice in a {@link SelectMenu}. */
interface SelectOption {
	value: string;
	label: string;
}

/** Fixed coordinates for the portalled panel. */
interface MenuPlacement {
	left: number;
	width: number;
	top?: number;
	bottom?: number;
}

const MENU_ESTIMATED_HEIGHT = 240;

/**
 * shadcn-style select: a trigger button plus a listbox panel.
 *
 * The panel is portalled to `document.body` and positioned with `fixed`, not
 * nested in the trigger. Settings panels clip their contents
 * (`.settings-panel { overflow: hidden }`), so an in-flow or absolutely
 * positioned menu is cut off — or worse, drags the panel's height around.
 */
function SelectMenu({
	value,
	options,
	onChange,
	ariaLabel,
}: {
	value: string;
	options: SelectOption[];
	onChange: (value: string) => void;
	ariaLabel: string;
}) {
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(0);
	const [placement, setPlacement] = useState<MenuPlacement | null>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const listRef = useRef<HTMLDivElement>(null);

	const selectedIndex = Math.max(
		0,
		options.findIndex((option) => option.value === value),
	);
	const selected = options[selectedIndex];

	useEffect(() => {
		if (open) setActive(selectedIndex);
	}, [open, selectedIndex]);

	useEffect(() => {
		// The panel holds focus so the arrow keys work without a second click.
		if (open) listRef.current?.focus();
	}, [open]);

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: MouseEvent) => {
			const target = event.target as Node;
			if (triggerRef.current?.contains(target)) return;
			if (listRef.current?.contains(target)) return;
			setOpen(false);
		};
		// Fixed coordinates would drift away from the trigger, so any reflow
		// closes the menu instead of letting it float mid-air.
		const onReflow = () => setOpen(false);
		document.addEventListener("mousedown", onPointerDown);
		window.addEventListener("resize", onReflow);
		window.addEventListener("scroll", onReflow, true);
		return () => {
			document.removeEventListener("mousedown", onPointerDown);
			window.removeEventListener("resize", onReflow);
			window.removeEventListener("scroll", onReflow, true);
		};
	}, [open]);

	function openMenu() {
		const trigger = triggerRef.current;
		if (!trigger) return;
		const rect = trigger.getBoundingClientRect();
		const below = window.innerHeight - rect.bottom;
		// Open upwards when there is not enough room underneath.
		setPlacement({
			left: rect.left,
			width: rect.width,
			...(below < MENU_ESTIMATED_HEIGHT && rect.top > below
				? { bottom: window.innerHeight - rect.top + 4 }
				: { top: rect.bottom + 4 }),
		});
		setOpen(true);
	}

	function close() {
		setOpen(false);
		triggerRef.current?.focus();
	}

	function onListKeyDown(event: React.KeyboardEvent) {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const step = event.key === "ArrowDown" ? 1 : -1;
			setActive((index) => (index + step + options.length) % options.length);
			return;
		}
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			const option = options[active];
			if (!option) return;
			onChange(option.value);
			close();
		}
	}

	return (
		<>
			<button
				ref={triggerRef}
				type="button"
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-label={ariaLabel}
				onClick={() => (open ? close() : openMenu())}
				onKeyDown={(event) => {
					if (
						event.key === "ArrowDown" ||
						event.key === "Enter" ||
						event.key === " "
					) {
						event.preventDefault();
						openMenu();
					}
				}}
				className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-x-border bg-x-bg px-2.5 py-1.5 text-xs text-x-fg outline-none transition-colors hover:bg-x-hover focus-visible:ring-2 focus-visible:ring-x-accent/40"
			>
				<span className="truncate">{selected?.label ?? ""}</span>
				<ChevronDownIcon
					className={`h-3.5 w-3.5 shrink-0 text-x-muted transition-transform ${open ? "rotate-180" : ""}`}
					aria-hidden="true"
				/>
			</button>
			{open &&
				placement &&
				createPortal(
					<div
						ref={listRef}
						role="listbox"
						aria-label={ariaLabel}
						tabIndex={-1}
						onKeyDown={onListKeyDown}
						style={{
							position: "fixed",
							left: placement.left,
							top: placement.top,
							bottom: placement.bottom,
							minWidth: placement.width,
						}}
						className="z-[100] max-h-60 overflow-auto rounded-lg border border-x-border bg-x-bg p-1 shadow-xl outline-none"
					>
						{options.map((option, index) => (
							<button
								key={option.value}
								type="button"
								role="option"
								aria-selected={option.value === value}
								onMouseEnter={() => setActive(index)}
								onClick={() => {
									onChange(option.value);
									close();
								}}
								className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
									index === active ? "bg-x-hover" : ""
								} ${option.value === value ? "text-x-fg" : "text-x-muted"}`}
							>
								<span className="truncate">{option.label}</span>
								{option.value === value && (
									<CheckIcon
										className="h-3.5 w-3.5 shrink-0"
										aria-hidden="true"
									/>
								)}
							</button>
						))}
					</div>,
					document.body,
				)}
		</>
	);
}

const PROVIDER_FIELD_CLASS =
	"w-full rounded-lg border border-x-border bg-x-bg p-2.5 text-xs text-x-fg outline-none focus:border-x-accent focus-visible:ring-2 focus-visible:ring-x-accent/30";

/**
 * Modal shell. Mirrors the shadcn Dialog markup (`fixed inset-0` overlay plus a
 * raised card) without pulling in a primitive library the project does not use;
 * the existing rule-import dialog already speaks this dialect.
 */
function Dialog({
	title,
	description,
	children,
	footer,
	onClose,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
	children: React.ReactNode;
	footer: React.ReactNode;
	onClose: () => void;
}) {
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	return (
		<div
			className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4"
			role="dialog"
			aria-modal="true"
			aria-label={typeof title === "string" ? title : undefined}
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className="w-full max-w-md rounded-xl border border-x-border bg-x-bg p-5 shadow-xl">
				<h2 className="text-base font-semibold">{title}</h2>
				{description && (
					<p className="mt-1 text-xs text-x-muted">{description}</p>
				)}
				<div className="mt-4 flex flex-col gap-3">{children}</div>
				<div className="mt-5 flex items-center justify-end gap-2">{footer}</div>
			</div>
		</div>
	);
}

/** One configured provider, collapsed to what a picker needs. */
/** Connection state of one provider, as a dot beside its name. */
function ProviderTestDot({ test }: { test?: AiProviderTest }) {
	const label = !test
		? t("ai_model_test_untested")
		: test.ok
			? t("ai_model_test_ok")
			: t("ai_model_test_failed");
	// Untested reads as an empty ring, so a dot always means "tested".
	const tone = !test
		? "border border-x-border bg-transparent"
		: test.ok
			? "bg-emerald-500"
			: "bg-x-red";
	return (
		<span
			role="img"
			aria-label={label}
			title={test?.detail ? `${label} (${test.detail})` : label}
			className={`h-2 w-2 shrink-0 rounded-full ${tone}`}
		/>
	);
}

function AiProviderRow({
	provider,
	hasKey,
	test,
	onEdit,
}: {
	provider: AiProviderConfig;
	hasKey: boolean;
	test?: AiProviderTest;
	onEdit: () => void;
}) {
	return (
		<div className="flex items-center justify-between gap-3 border-t border-x-border pt-3 first:border-t-0 first:pt-0">
			<div className="flex min-w-0 flex-col gap-0.5">
				<span className="flex min-w-0 items-center gap-2">
					<span className="truncate text-sm font-medium">
						{provider.label || t("ai_model_untitled")}
					</span>
					<ProviderTestDot test={test} />
				</span>
				<span className="truncate font-mono text-[11px] text-x-muted">
					{provider.endpoint || "—"} · {provider.model || "—"}
				</span>
				<span className="text-[11px] text-x-muted">
					{hasKey ? t("ai_model_key_set") : t("ai_model_key_unset")}
				</span>
			</div>
			<button
				type="button"
				onClick={onEdit}
				className="shrink-0 cursor-pointer rounded-full border border-x-border px-3 py-1.5 text-xs text-x-fg transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
			>
				{t("ai_model_edit")}
			</button>
		</div>
	);
}

/** The provider form. Edits a draft; nothing is persisted until Save. */
function AiProviderDialog({
	draft,
	initialKey,
	test,
	onClose,
	onSave,
	onTested,
	onRemove,
}: {
	draft: AiProviderDraft;
	initialKey: string;
	test?: AiProviderTest;
	onClose: () => void;
	onSave: (draft: AiProviderDraft, apiKey: string) => void;
	onTested: (test: AiProviderTest) => void;
	onRemove?: () => void;
}) {
	const [form, setForm] = useState(draft);
	const [apiKey, setApiKey] = useState(initialKey);
	const [revealed, setRevealed] = useState(false);
	const [testing, setTesting] = useState(false);
	const [testError, setTestError] = useState("");
	const fieldId = `ai-provider-${draft.id}`;
	const title = draft.isNew
		? t(draft.kind === "jev" ? "ai_model_add_jev" : "ai_model_add_llm")
		: t("ai_model_edit_title");

	function patch(next: Partial<AiProviderDraft>) {
		setForm((current) => ({ ...current, ...next }));
	}

	/**
	 * Probe the endpoint with the values currently in the form, not the saved
	 * ones: the point of the button is to check a URL before committing to it.
	 */
	async function runTest() {
		setTestError("");
		const probe = buildProviderProbe(form, apiKey.trim());
		if (!probe) {
			setTestError(t("ai_model_test_incomplete"));
			return;
		}
		const origin = originPatternFor(form.endpoint);
		if (!origin) {
			setTestError(t("ai_filter_endpoint_required"));
			return;
		}
		// Testing without a grant would only produce a network error that says
		// nothing about the provider.
		const granted = await chrome.permissions
			.request({ origins: [origin] })
			.catch(() => false);
		if (!granted) {
			setTestError(t("ai_filter_permission_denied"));
			return;
		}
		setTesting(true);
		try {
			const response = await fetch(probe.url, probe.init);
			const payload = await response.json().catch(() => null);
			const verdict = judgeProbeResponse(form.kind, response.status, payload);
			onTested({
				ok: verdict.ok,
				at: Date.now(),
				...(verdict.detail ? { detail: verdict.detail } : {}),
			});
		} catch (error) {
			onTested({
				ok: false,
				at: Date.now(),
				detail: error instanceof Error ? error.message : String(error),
			});
		} finally {
			setTesting(false);
		}
	}

	return (
		<Dialog
			title={title}
			description={t("ai_model_dialog_hint")}
			onClose={onClose}
			footer={
				<>
					{onRemove && (
						<button
							type="button"
							onClick={onRemove}
							className="mr-auto cursor-pointer rounded-full px-3 py-1.5 text-sm text-x-red transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
						>
							{t("ai_model_remove")}
						</button>
					)}
					<button
						type="button"
						onClick={onClose}
						className="cursor-pointer rounded-full px-3 py-1.5 text-sm text-x-muted transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
					>
						{t("cancel")}
					</button>
					<button
						type="button"
						onClick={() => onSave(form, apiKey)}
						className="cursor-pointer rounded-full bg-x-accent px-4 py-1.5 text-sm font-medium text-x-accent-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
					>
						{t("ai_model_save")}
					</button>
				</>
			}
		>
			<label className="flex flex-col gap-1.5" htmlFor={`${fieldId}-label`}>
				<span className="text-xs text-x-muted">{t("ai_model_label")}</span>
				<input
					id={`${fieldId}-label`}
					value={form.label}
					onChange={(event) => patch({ label: event.target.value })}
					placeholder={t("ai_model_untitled")}
					className={PROVIDER_FIELD_CLASS}
				/>
			</label>
			<label className="flex flex-col gap-1.5" htmlFor={`${fieldId}-endpoint`}>
				<span className="text-xs text-x-muted">{t("ai_model_endpoint")}</span>
				<input
					id={`${fieldId}-endpoint`}
					value={form.endpoint}
					onChange={(event) => patch({ endpoint: event.target.value })}
					placeholder={
						draft.kind === "jev"
							? "https://api.typesafe.ai/v1/systemone"
							: "https://api.openai.com/v1/chat/completions"
					}
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					className={`${PROVIDER_FIELD_CLASS} font-mono`}
				/>
			</label>
			<label className="flex flex-col gap-1.5" htmlFor={`${fieldId}-model`}>
				<span className="text-xs text-x-muted">{t("ai_model_model")}</span>
				<input
					id={`${fieldId}-model`}
					value={form.model}
					onChange={(event) => patch({ model: event.target.value })}
					placeholder={draft.kind === "jev" ? "jev-latest" : "gpt-4o-mini"}
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					className={`${PROVIDER_FIELD_CLASS} font-mono`}
				/>
			</label>
			<div className="flex flex-col gap-1.5">
				<div className="flex items-center justify-between gap-2">
					<label className="text-xs text-x-muted" htmlFor={`${fieldId}-key`}>
						{t("ai_model_key")}
					</label>
					{/* Testing belongs beside the credential it tests, not in its own bar. */}
					<button
						type="button"
						onClick={() => void runTest()}
						disabled={testing}
						className="cursor-pointer rounded-md px-1.5 py-0.5 text-xs text-x-muted underline decoration-x-border underline-offset-2 transition-colors hover:text-x-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40 disabled:cursor-progress disabled:opacity-60"
					>
						{testing ? t("ai_model_testing") : t("ai_model_test")}
					</button>
				</div>
				<div className="relative">
					<input
						id={`${fieldId}-key`}
						type={revealed ? "text" : "password"}
						value={apiKey}
						onChange={(event) => setApiKey(event.target.value)}
						name={AI_SECRETS_KEY}
						autoComplete="off"
						autoCapitalize="none"
						autoCorrect="off"
						spellCheck={false}
						placeholder="ts_…"
						className={`${PROVIDER_FIELD_CLASS} pr-11 font-mono`}
					/>
					<button
						type="button"
						onClick={() => setRevealed((shown) => !shown)}
						aria-label={t(
							revealed ? "ai_filter_key_hide" : "ai_filter_key_show",
						)}
						aria-controls={`${fieldId}-key`}
						aria-pressed={revealed}
						title={t(revealed ? "ai_filter_key_hide" : "ai_filter_key_show")}
						className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-x-muted transition-colors hover:bg-x-hover hover:text-x-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
					>
						{revealed ? (
							<EyeOffIcon className="h-4 w-4" aria-hidden="true" />
						) : (
							<EyeIcon className="h-4 w-4" aria-hidden="true" />
						)}
					</button>
				</div>
				<span className="flex min-w-0 items-center gap-1.5 text-xs text-x-muted">
					<ProviderTestDot test={test} />
					<span className="truncate">
						{testError
							? testError
							: !test
								? t("ai_model_test_untested")
								: test.ok
									? t("ai_model_test_ok")
									: `${t("ai_model_test_failed")}${test.detail ? ` · ${test.detail}` : ""}`}
					</span>
				</span>
			</div>
		</Dialog>
	);
}

/**
 * The provider registry screen. Configured models are listed, not spread out:
 * the form only exists inside a dialog, so the page stays readable as the list
 * grows.
 */
function AiModelsPage({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	const [draft, setDraft] = useState<AiProviderDraft | null>(null);
	const [draftKey, setDraftKey] = useState("");
	const [keyed, setKeyed] = useState<Record<string, boolean>>({});
	const [tests, setTests] = useState<Record<string, AiProviderTest>>({});

	useEffect(() => {
		const read = () =>
			chrome.storage.local.get(AI_SECRETS_KEY).then((stored) => {
				const { byProvider } = parseAiSecrets(stored[AI_SECRETS_KEY]);
				setKeyed(
					Object.fromEntries(
						Object.entries(byProvider).map(([id, entry]) => [
							id,
							Boolean(entry.apiKey),
						]),
					),
				);
			});
		void read();
		const onChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			area: string,
		) => {
			if (area === "local" && changes[AI_SECRETS_KEY]) void read();
		};
		chrome.storage.onChanged.addListener(onChange);
		return () => chrome.storage.onChanged.removeListener(onChange);
	}, []);

	useEffect(() => {
		const read = () =>
			chrome.storage.local.get(AI_PROVIDER_TEST_KEY).then((stored) => {
				setTests(parseAiProviderTests(stored[AI_PROVIDER_TEST_KEY]));
			});
		void read();
		const onChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			area: string,
		) => {
			if (area === "local" && changes[AI_PROVIDER_TEST_KEY]) void read();
		};
		chrome.storage.onChanged.addListener(onChange);
		return () => chrome.storage.onChanged.removeListener(onChange);
	}, []);

	/** Cache a probe result so the list can show it without re-testing. */
	function recordTest(providerId: string, test: AiProviderTest) {
		setTests((current) => ({ ...current, [providerId]: test }));
		void chrome.storage.local.get(AI_PROVIDER_TEST_KEY).then((stored) => {
			const map = parseAiProviderTests(stored[AI_PROVIDER_TEST_KEY]);
			map[providerId] = test;
			return chrome.storage.local.set({ [AI_PROVIDER_TEST_KEY]: map });
		});
	}

	function openNew(kind: AiProviderKind) {
		setDraft({
			id: createProviderId(),
			kind,
			label: "",
			endpoint: "",
			model: "",
			isNew: true,
		});
		setDraftKey("");
	}

	async function openEdit(provider: AiProviderConfig) {
		// Read the key before mounting the dialog: the form takes its initial
		// value once, so a late arrival would show an empty field.
		const stored = await chrome.storage.local.get(AI_SECRETS_KEY);
		setDraftKey(aiKeyFor(parseAiSecrets(stored[AI_SECRETS_KEY]), provider.id));
		setDraft({ ...provider, isNew: false });
	}

	function save(next: AiProviderDraft, apiKey: string) {
		const { isNew, ...provider } = next;
		update({
			aiProviders: isNew
				? [...config.aiProviders, provider]
				: config.aiProviders.map((entry) =>
						entry.id === provider.id ? { ...entry, ...provider } : entry,
					),
		});
		void chrome.storage.local.get(AI_SECRETS_KEY).then((stored) => {
			const { byProvider } = parseAiSecrets(stored[AI_SECRETS_KEY]);
			const trimmed = apiKey.trim();
			// An empty field deletes the entry rather than storing "".
			if (trimmed) byProvider[provider.id] = { apiKey: trimmed };
			else delete byProvider[provider.id];
			return chrome.storage.local.set({ [AI_SECRETS_KEY]: { byProvider } });
		});
		setDraft(null);
	}

	function remove(id: string) {
		const next = config.aiProviders.filter((provider) => provider.id !== id);
		update({
			aiProviders: next,
			// Move the selection off the removed provider now, rather than waiting
			// for the next load to repair it.
			...(config.aiFilterProviderId === id
				? { aiFilterProviderId: resolveJevProvider(next, "").id }
				: {}),
		});
		// Drop its key too; a credential with no provider cannot be used again.
		void chrome.storage.local.get(AI_SECRETS_KEY).then((stored) => {
			const { byProvider } = parseAiSecrets(stored[AI_SECRETS_KEY]);
			if (!(id in byProvider)) return;
			delete byProvider[id];
			return chrome.storage.local.set({ [AI_SECRETS_KEY]: { byProvider } });
		});
		void chrome.storage.local.get(AI_PROVIDER_TEST_KEY).then((stored) => {
			const map = parseAiProviderTests(stored[AI_PROVIDER_TEST_KEY]);
			if (!(id in map)) return;
			delete map[id];
			return chrome.storage.local.set({ [AI_PROVIDER_TEST_KEY]: map });
		});
		setDraft(null);
	}

	/** The group's add entry point, rendered on the title line. */
	function addButton(kind: AiProviderKind) {
		return (
			<button
				type="button"
				onClick={() => openNew(kind)}
				className="cursor-pointer rounded-full border border-x-border px-3 py-1.5 text-xs text-x-fg transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
			>
				{t(kind === "jev" ? "ai_model_add_jev" : "ai_model_add_llm")}
			</button>
		);
	}

	function renderGroup(kind: AiProviderKind, providers: AiProviderConfig[]) {
		return (
			<SettingsPanel>
				{providers.length === 0 ? (
					<p className="text-xs text-x-muted">
						{t(kind === "jev" ? "ai_models_jev_empty" : "ai_models_llm_empty")}
					</p>
				) : (
					providers.map((provider) => (
						<AiProviderRow
							key={provider.id}
							provider={provider}
							hasKey={Boolean(keyed[provider.id])}
							test={tests[provider.id]}
							onEdit={() => void openEdit(provider)}
						/>
					))
				)}
			</SettingsPanel>
		);
	}

	return (
		<>
			<PageHeading title={t("ai_models")} description={t("ai_models_hint")} />
			<SettingsGroup
				label={t("ai_models_jev")}
				description={t("ai_models_jev_hint")}
				icon={ExperimentalIcon}
				labelClassName="font-normal"
				action={addButton("jev")}
			>
				{renderGroup("jev", providersOfKind(config.aiProviders, "jev"))}
			</SettingsGroup>
			<SettingsGroup
				label={t("ai_models_llm")}
				description={t("ai_models_llm_hint")}
				icon={KeyIcon}
				labelClassName="font-normal"
				action={addButton("llm")}
			>
				{renderGroup("llm", providersOfKind(config.aiProviders, "llm"))}
			</SettingsGroup>
			{draft && (
				<AiProviderDialog
					key={draft.id}
					draft={draft}
					initialKey={draftKey}
					test={tests[draft.id]}
					onClose={() => setDraft(null)}
					onSave={save}
					onTested={(test) => recordTest(draft.id, test)}
					{...(!draft.isNew && !draft.builtin
						? { onRemove: () => remove(draft.id) }
						: {})}
				/>
			)}
		</>
	);
}

function Advanced({
	section,
	config,
	update,
}: {
	section: "matching" | "diagnostics";
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	return (
		<div className="flex flex-col">
			{section === "matching" ? (
				<>
					<XToggle
						label={t("match_names")}
						hint={t("match_names_hint")}
						checked={config.matchNames}
						onChange={(v) => update({ matchNames: v })}
					/>
					<SettingsDivider />
					<XToggle
						label={t("ignore_spaces")}
						hint={t("ignore_spaces_hint")}
						checked={config.ignoreSpaces}
						onChange={(v) => update({ ignoreSpaces: v })}
					/>
					<SettingsDivider />
					<XToggle
						label={t("case_sensitive")}
						hint={t("case_sensitive_hint")}
						checked={config.caseSensitive}
						onChange={(v) => update({ caseSensitive: v })}
					/>
				</>
			) : (
				<XToggle
					label={t("debug_logging")}
					hint={t("debug_logging_hint")}
					checked={config.debugLogging}
					onChange={(v) => update({ debugLogging: v })}
				/>
			)}
		</div>
	);
}

function AnimatedDebugLogPanel({ visible }: { visible: boolean }) {
	const [mounted, setMounted] = useState(visible);

	useEffect(() => {
		if (visible) setMounted(true);
	}, [visible]);

	if (!mounted) return null;

	return (
		<div
			className={`debug-log-transition ${visible ? "is-entering" : "is-exiting"}`}
			onAnimationEnd={(event) => {
				if (event.target === event.currentTarget && !visible) setMounted(false);
			}}
		>
			<DebugLogPanel />
		</div>
	);
}

function DebugLogPanel() {
	const [entries, setEntries] = useState<DebugLogEntry[]>([]);
	const [clearing, setClearing] = useState(false);
	const scrollRef = useRef<HTMLDivElement>(null);
	const followLatest = useRef(true);

	useEffect(() => {
		const load = () =>
			chrome.storage.local.get(DEBUG_LOG_KEY).then((stored) => {
				const next = Array.isArray(stored[DEBUG_LOG_KEY])
					? stored[DEBUG_LOG_KEY].filter(isDebugLogEntry)
					: [];
				setEntries(next);
			});
		void load();
		const onChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			area: string,
		) => {
			if (area !== "local" || !changes[DEBUG_LOG_KEY]) return;
			const value = changes[DEBUG_LOG_KEY].newValue;
			setEntries(Array.isArray(value) ? value.filter(isDebugLogEntry) : []);
		};
		chrome.storage.onChanged.addListener(onChange);
		return () => chrome.storage.onChanged.removeListener(onChange);
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: New entries require a post-render scroll.
	useEffect(() => {
		if (!followLatest.current) return;
		const viewport = scrollRef.current;
		if (viewport) viewport.scrollTop = viewport.scrollHeight;
	}, [entries]);

	function downloadLogs() {
		const blob = new Blob([debugLogToJsonl(entries)], {
			type: "application/x-ndjson;charset=utf-8",
		});
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = `bluenoise-debug-${new Date().toISOString().replaceAll(":", "-")}.jsonl`;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	async function clearLogs() {
		setClearing(true);
		try {
			await chrome.runtime.sendMessage({ type: "BLUENOISE_DEBUG_CLEAR" });
			setEntries([]);
		} finally {
			setClearing(false);
		}
	}

	return (
		<section className="debug-log-panel" aria-label={t("debug_log_title")}>
			<header className="debug-log-header">
				<div>
					<h3>{t("debug_log_title")}</h3>
					<span className="debug-log-status">
						<i aria-hidden="true" /> {t("debug_log_recording")}
					</span>
				</div>
				<span className="debug-log-count">
					{entries.length} / {DEBUG_LOG_MAX_ENTRIES}
				</span>
			</header>
			<div
				ref={scrollRef}
				className="debug-log-viewport"
				onScroll={(event) => {
					const el = event.currentTarget;
					followLatest.current =
						el.scrollHeight - el.scrollTop - el.clientHeight < 24;
				}}
			>
				{entries.length ? (
					entries.map((entry) => (
						<div className={`debug-log-entry is-${entry.level}`} key={entry.id}>
							<div className="debug-log-entry-line">
								<time dateTime={new Date(entry.timestamp).toISOString()}>
									{formatDebugTime(entry.timestamp)}
								</time>
								<strong>{entry.event}</strong>
								<span>{entry.context.path}</span>
							</div>
							<pre>{JSON.stringify(entry.details, null, 2)}</pre>
						</div>
					))
				) : (
					<div className="debug-log-empty">{t("debug_log_empty")}</div>
				)}
			</div>
			<footer className="debug-log-footer">
				<p>{t("debug_log_privacy")}</p>
				<div className="debug-log-actions">
					<button
						type="button"
						onClick={clearLogs}
						disabled={clearing || !entries.length}
					>
						<DeleteIcon aria-hidden="true" />
						{t("debug_log_clear")}
					</button>
					<button
						type="button"
						onClick={downloadLogs}
						disabled={!entries.length}
					>
						<DownloadIcon aria-hidden="true" />
						{t("debug_log_download")}
					</button>
				</div>
			</footer>
		</section>
	);
}

function formatDebugTime(timestamp: number): string {
	return new Date(timestamp).toLocaleTimeString([], {
		hour12: false,
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		fractionalSecondDigits: 3,
	});
}

function GeneralSettings({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	const themeOptions = [
		{
			value: "auto",
			label: t("theme_auto"),
			icon: <MonitorIcon aria-hidden="true" className="h-3.5 w-3.5" />,
		},
		{
			value: "light",
			label: t("theme_light"),
			icon: <SunIcon aria-hidden="true" className="h-3.5 w-3.5" />,
		},
		{
			value: "dark",
			label: t("theme_dark"),
			icon: <MoonIcon aria-hidden="true" className="h-3.5 w-3.5" />,
		},
	] as const;
	const activeIndex = themeOptions.findIndex(
		(opt) => opt.value === config.theme,
	);
	return (
		<div className="flex flex-col">
			<SettingsRow
				label={t("theme")}
				description={t("theme_hint")}
				control={
					<div className="relative grid shrink-0 grid-cols-3 rounded-full border border-x-border bg-x-bg p-1">
						<div
							className="theme-segment-indicator absolute bottom-1 left-1 top-1 w-[calc(33.333%_-_4px)] rounded-full bg-x-accent transition-transform duration-200"
							style={{ transform: `translateX(${activeIndex * 100}%)` }}
						/>
						{themeOptions.map((opt) => (
							<button
								key={opt.value}
								type="button"
								onClick={() => update({ theme: opt.value })}
								aria-pressed={config.theme === opt.value}
								className={`relative z-10 flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold transition-colors ${
									config.theme === opt.value
										? "bg-x-accent text-x-accent-fg"
										: "text-x-muted hover:text-x-fg"
								}`}
							>
								{opt.icon}
								{opt.label}
							</button>
						))}
					</div>
				}
			/>
			<SettingsDivider />
			<SettingsRow
				label={t("language")}
				description={t("language_hint")}
				control={
					<select
						value={config.language}
						onChange={(event) =>
							update({ language: event.target.value as AppConfig["language"] })
						}
						className="cursor-pointer self-center rounded-lg border border-x-border bg-x-bg px-2.5 py-1.5 text-xs text-x-fg outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
					>
						<option value="auto">{t("language_auto")}</option>
						<option value="zh_CN">{t("language_chinese")}</option>
						<option value="en">{t("language_english")}</option>
					</select>
				}
			/>
		</div>
	);
}

function ExtensionSettings({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	return (
		<XToggle
			label={t("show_badge_count")}
			hint={t("show_badge_count_hint")}
			checked={config.showBadgeCount}
			onChange={(showBadgeCount) => update({ showBadgeCount })}
		/>
	);
}

function XToggle({
	label,
	checked,
	onChange,
	hint,
	switchLabel,
}: {
	label: React.ReactNode;
	checked: boolean;
	onChange: (v: boolean) => void;
	hint?: React.ReactNode;
	switchLabel?: string;
}) {
	return (
		<SettingsRow
			label={label}
			description={hint}
			control={
				<BinarySwitch
					checked={checked}
					label={
						switchLabel ?? (typeof label === "string" ? label : t("x_platform"))
					}
					onChange={onChange}
				/>
			}
		/>
	);
}
