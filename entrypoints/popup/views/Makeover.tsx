/**
 * The X interface cleanup section: layout, distraction, and branding switches.
 *
 * Every sub-feature is inert while the master switch is off, so turning one on
 * here also turns the master on — otherwise a sub-toggle in the settings page
 * would appear to do nothing.
 */

import { t } from "@/lib/i18n";
import type { AppConfig } from "@/src/contracts/config";
import {
	LayoutIcon,
	LayoutRightIcon,
	MessageIcon,
	RssIcon,
	WindowIcon,
} from "@/src/ui/icons";
import {
	PageHeading,
	SettingsDivider,
	SettingsGroup,
	SettingsPanel,
	SettingsRow,
	TwitterPlatformIcon,
	XPlatformIcon,
	XToggle,
} from "../ui";

export type MakeoverKey =
	| "collapseSidebar"
	| "hideRightSidebar"
	| "hideNavExtras"
	| "hideTitleCount"
	| "hideNotificationBadges"
	| "hideForYouTab"
	| "hideTopicTabs"
	| "hideNewPostsPrompt"
	| "hideTimelineFollowSuggestions"
	| "hideDiscoverMore"
	| "hidePostMetrics"
	| "hideGrokButton"
	| "hidePostGrokButton"
	| "hideMessageButton"
	| "hideTrends"
	| "hideFollowSuggestions"
	| "hideRelevantPeople"
	| "hideLiveStreams"
	| "hideSportsScores"
	| "hideFooter"
	| "hidePremiumPromo"
	| "hidePremiumFeaturePrompt"
	| "useBlueBird";

const WIDTH_OPTIONS: readonly {
	value: AppConfig["mainColumnWidth"];
	labelKey: string;
}[] = [
	{ value: "default", labelKey: "column_width_default" },
	{ value: "wide", labelKey: "column_width_wide" },
	{ value: "xwide", labelKey: "column_width_xwide" },
];

export function MakeoverPage({
	config,
	update,
}: {
	config: AppConfig;
	update: (p: Partial<AppConfig>) => void;
}) {
	/** Turning on any sub-feature also enables the master switch. */
	function toggleMakeover(key: MakeoverKey) {
		return (enabled: boolean) => {
			const patch: Partial<AppConfig> = { [key]: enabled };
			if (enabled && !config.pageCleanupEnabled)
				patch.pageCleanupEnabled = true;
			update(patch);
		};
	}

	function selectColumnWidth(width: AppConfig["mainColumnWidth"]) {
		const patch: Partial<AppConfig> = { mainColumnWidth: width };
		if (width !== "default" && !config.pageCleanupEnabled)
			patch.pageCleanupEnabled = true;
		update(patch);
	}

	return (
		<>
			<PageHeading
				title={t("page_cleanup")}
				description={t("page_cleanup_hint")}
			/>
			<SettingsGroup
				label={t("master_switch")}
				icon={XPlatformIcon}
				labelClassName="font-normal"
			>
				<SettingsPanel>
					<XToggle
						label={t("makeover_enable")}
						hint={t("makeover_enable_hint")}
						checked={config.pageCleanupEnabled}
						onChange={(v) => update({ pageCleanupEnabled: v })}
					/>
				</SettingsPanel>
			</SettingsGroup>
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
					<SettingsDivider />
					<XToggle
						label={t("hide_right_sidebar")}
						hint={t("hide_right_sidebar_hint")}
						checked={config.hideRightSidebar}
						onChange={toggleMakeover("hideRightSidebar")}
					/>
					<SettingsDivider />
					<SettingsRow
						label={t("main_column_width")}
						description={t("main_column_width_hint")}
						control={
							<fieldset
								aria-label={t("main_column_width")}
								className="m-0 inline-flex shrink-0 border-0 rounded-lg bg-x-hover p-0.5"
							>
								{WIDTH_OPTIONS.map((option) => {
									const active = config.mainColumnWidth === option.value;
									return (
										<button
											key={option.value}
											type="button"
											aria-pressed={active}
											onClick={() => selectColumnWidth(option.value)}
											className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
												active
													? "bg-x-bg text-x-fg shadow-xs"
													: "text-x-muted hover:text-x-fg"
											}`}
										>
											{t(option.labelKey)}
										</button>
									);
								})}
							</fieldset>
						}
					/>
					<SettingsDivider />
					<XToggle
						label={t("hide_nav_extras")}
						hint={t("hide_nav_extras_hint")}
						checked={config.hideNavExtras}
						onChange={toggleMakeover("hideNavExtras")}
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
					<SettingsDivider />
					<XToggle
						label={t("hide_for_you_tab")}
						hint={t("hide_for_you_tab_hint")}
						checked={config.hideForYouTab}
						onChange={toggleMakeover("hideForYouTab")}
					/>
					<SettingsDivider />
					<XToggle
						label={t("hide_topic_tabs")}
						hint={t("hide_topic_tabs_hint")}
						checked={config.hideTopicTabs}
						onChange={toggleMakeover("hideTopicTabs")}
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
					<SettingsDivider />
					<XToggle
						label={t("hide_post_metrics")}
						hint={t("hide_post_metrics_hint")}
						checked={config.hidePostMetrics}
						onChange={toggleMakeover("hidePostMetrics")}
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
						label={t("hide_relevant_people")}
						hint={t("hide_relevant_people_hint")}
						checked={config.hideRelevantPeople}
						onChange={toggleMakeover("hideRelevantPeople")}
					/>
					<SettingsDivider />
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
						label={t("hide_post_grok_button")}
						hint={t("hide_post_grok_button_hint")}
						checked={config.hidePostGrokButton}
						onChange={toggleMakeover("hidePostGrokButton")}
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
	);
}
