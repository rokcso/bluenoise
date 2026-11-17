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
	SlidersIcon,
	SunIcon,
	WindowIcon,
} from "@/src/ui/icons";
import {
	PageHeading,
	SettingsDivider,
	SettingsGroup,
	SettingsPanel,
	TwitterPlatformIcon,
	XPlatformIcon,
	XToggle,
} from "../ui";

export type MakeoverKey =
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
	);
}
