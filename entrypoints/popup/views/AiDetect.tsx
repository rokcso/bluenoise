/**
 * Settings for the AI-flavour detector.
 *
 * Two halves, deliberately separated: the detector itself (on/off, what a
 * verdict does, how strict) belongs with the other filters, while the model
 * credential and endpoint live behind one dialog — they are configuration, not a
 * filtering decision, and they are the only part that can cost money.
 *
 * The switch refuses to turn on without a usable endpoint and a key, because a
 * switch that is on while nothing can be detected is the exact failure mode this
 * feature has to avoid.
 */

import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import {
	AI_SECRETS_KEY,
	type AiSecrets,
	type AiTestResult,
	parseAiSecrets,
} from "@/src/contracts/ai";
import { isUsableEndpoint, originPatternFor } from "@/src/domain/ai-prompt";
import {
	SettingsDivider,
	SettingsGroup,
	SettingsPanel,
	SettingsRow,
	XToggle,
} from "../ui";

export interface AiSettingsProps {
	config: {
		aiDetectEnabled: boolean;
		aiDetectMode: "label" | "filter";
		aiDetectSensitivity: "strict" | "standard" | "loose";
		aiEndpoint: string;
		aiModel: string;
		aiSendParent: boolean;
	};
	update: (patch: Record<string, unknown>) => void;
}

/** Whether the stored configuration can actually reach a model. */
export function aiReady(
	endpoint: string,
	model: string,
	apiKey: string,
): boolean {
	return (
		isUsableEndpoint(endpoint) &&
		Boolean(model.trim()) &&
		Boolean(apiKey.trim())
	);
}

export function AiDetectSettings({ config, update }: AiSettingsProps) {
	const [dialogOpen, setDialogOpen] = useState(false);
	const [apiKey, setApiKey] = useState("");
	const [saved, setSaved] = useState(false);
	const [test, setTest] = useState<
		| { state: "idle" }
		| { state: "testing" }
		| { state: "done"; result: AiTestResult }
	>({ state: "idle" });

	useEffect(() => {
		void chrome.storage.local.get(AI_SECRETS_KEY).then((stored) => {
			setApiKey(parseAiSecrets(stored[AI_SECRETS_KEY]).apiKey);
		});
	}, []);

	const ready = aiReady(config.aiEndpoint, config.aiModel, apiKey);

	/**
	 * Ask for the one origin this endpoint needs.
	 *
	 * An extension bypasses CORS only for a host it holds a permission for, and
	 * that grant has to be requested from a click. Without this call the request
	 * leaves as a plain cross-origin fetch, the preflight fails, and the user sees
	 * a CORS error instead of a model answer.
	 */
	async function ensureOrigin(): Promise<boolean> {
		const pattern = originPatternFor(config.aiEndpoint);
		if (!pattern) return false;
		try {
			const granted = await chrome.permissions.contains({ origins: [pattern] });
			if (granted) return true;
			return await chrome.permissions.request({ origins: [pattern] });
		} catch {
			return false;
		}
	}

	async function runTest() {
		setTest({ state: "testing" });
		if (!(await ensureOrigin())) {
			setTest({ state: "done", result: { ok: false, error: "no-permission" } });
			return;
		}
		try {
			const result = (await chrome.runtime.sendMessage({
				type: "BLUENOISE_AI_TEST",
			})) as AiTestResult | undefined;
			setTest({
				state: "done",
				result: result ?? { ok: false, error: "network" },
			});
		} catch {
			setTest({ state: "done", result: { ok: false, error: "network" } });
		}
	}

	/** One line the user can act on, instead of an HTTP code. */
	function testText(result: AiTestResult): string {
		if (result.ok)
			return t(
				"ai_test_ok",
				String(result.latencyMs ?? 0),
				String(result.score ?? "—"),
			);
		const error = result.error ?? "network";
		if (error === "not-configured") return t("ai_test_not_configured");
		if (error === "no-permission") return t("ai_test_no_permission");
		if (error === "timeout") return t("ai_test_timeout");
		if (error === "bad-json") return t("ai_test_unparsable");
		if (error === "bad-endpoint") return t("ai_test_not_configured");
		if (error === "network") return t("ai_test_network");
		if (error === "unparsable") return t("ai_test_unparsable");
		if (error.startsWith("http-401") || error.startsWith("http-403"))
			return t("ai_test_auth");
		if (error.startsWith("http-429")) return t("ai_test_rate");
		return t("ai_test_http", error.replace("http-", ""));
	}

	async function saveKey(next: string) {
		setApiKey(next);
		setSaved(true);
		await chrome.storage.local.set({
			[AI_SECRETS_KEY]: { apiKey: next } satisfies AiSecrets,
		});
	}

	const sensitivityOptions = [
		{ value: "strict", label: t("ai_sensitivity_strict") },
		{ value: "standard", label: t("ai_sensitivity_standard") },
		{ value: "loose", label: t("ai_sensitivity_loose") },
	] as const;

	return (
		<>
			<SettingsGroup
				label={t("ai_detect_group")}
				description={t("ai_detect_group_hint")}
				action={
					<button
						type="button"
						onClick={() => setDialogOpen((open) => !open)}
						className="cursor-pointer rounded-full border border-x-border px-3 py-1.5 text-xs text-x-fg transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
					>
						{t("ai_model_configure")}
					</button>
				}
			>
				<SettingsPanel>
					<XToggle
						label={t("ai_detect_enable")}
						hint={t("ai_detect_enable_hint")}
						checked={config.aiDetectEnabled}
						onChange={(enabled: boolean) => {
							// Refuse to switch on something that cannot work yet, and say why.
							if (enabled && !ready) {
								setDialogOpen(true);
								return;
							}
							if (enabled) {
								void ensureOrigin().then((granted) => {
									if (!granted) {
										setDialogOpen(true);
										setTest({
											state: "done",
											result: { ok: false, error: "no-permission" },
										});
										return;
									}
									update({ aiDetectEnabled: true });
								});
								return;
							}
							update({ aiDetectEnabled: false });
						}}
					/>
					{config.aiDetectEnabled && (
						<>
							<SettingsDivider />
							<SettingsRow
								label={t("ai_detect_mode")}
								description={t("ai_detect_mode_hint")}
								control={
									<select
										value={config.aiDetectMode}
										onChange={(event) =>
											update({ aiDetectMode: event.target.value })
										}
										className="cursor-pointer rounded-lg border border-x-border bg-x-bg px-2.5 py-1.5 text-xs text-x-fg outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
									>
										<option value="label">{t("ai_detect_mode_label")}</option>
										<option value="filter">{t("ai_detect_mode_filter")}</option>
									</select>
								}
							/>
							<SettingsDivider />
							<SettingsRow
								label={t("ai_detect_sensitivity")}
								description={t("ai_detect_sensitivity_hint")}
								control={
									<select
										value={config.aiDetectSensitivity}
										onChange={(event) =>
											update({ aiDetectSensitivity: event.target.value })
										}
										className="cursor-pointer rounded-lg border border-x-border bg-x-bg px-2.5 py-1.5 text-xs text-x-fg outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
									>
										{sensitivityOptions.map((option) => (
											<option key={option.value} value={option.value}>
												{option.label}
											</option>
										))}
									</select>
								}
							/>
						</>
					)}
				</SettingsPanel>

				{dialogOpen && (
					<SettingsPanel>
						<SettingsRow
							label={t("ai_endpoint")}
							description={t("ai_endpoint_hint")}
							control={
								<input
									type="url"
									value={config.aiEndpoint}
									placeholder="https://api.example.com/v1"
									onChange={(event) =>
										update({ aiEndpoint: event.target.value })
									}
									className="w-56 rounded-lg border border-x-border bg-x-bg px-2.5 py-1.5 text-xs text-x-fg outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
								/>
							}
						/>
						<SettingsDivider />
						<SettingsRow
							label={t("ai_model_name")}
							description={t("ai_model_name_hint")}
							control={
								<input
									type="text"
									value={config.aiModel}
									placeholder="gpt-4o-mini"
									onChange={(event) => update({ aiModel: event.target.value })}
									className="w-56 rounded-lg border border-x-border bg-x-bg px-2.5 py-1.5 text-xs text-x-fg outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
								/>
							}
						/>
						<SettingsDivider />
						<SettingsRow
							label={t("ai_api_key")}
							description={
								saved && ready ? t("ai_api_key_saved") : t("ai_api_key_hint")
							}
							control={
								<input
									type="password"
									value={apiKey}
									placeholder="sk-…"
									onChange={(event) => {
										setSaved(false);
										setApiKey(event.target.value);
									}}
									onBlur={(event) => void saveKey(event.target.value.trim())}
									className="w-56 rounded-lg border border-x-border bg-x-bg px-2.5 py-1.5 text-xs text-x-fg outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40"
								/>
							}
						/>
						<SettingsDivider />
						<XToggle
							label={t("ai_send_parent")}
							hint={t("ai_send_parent_hint")}
							checked={config.aiSendParent}
							onChange={(v: boolean) => update({ aiSendParent: v })}
						/>
						<SettingsDivider />
						<SettingsRow
							label={t("ai_test_action")}
							description={
								test.state === "done"
									? testText(test.result)
									: test.state === "testing"
										? t("ai_test_testing")
										: t("ai_test_hint")
							}
							control={
								<button
									type="button"
									disabled={!ready || test.state === "testing"}
									onClick={() => void runTest()}
									className="cursor-pointer rounded-full border border-x-border px-3 py-1.5 text-xs text-x-fg transition-colors hover:bg-x-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-x-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
								>
									{t("ai_test_button")}
								</button>
							}
						/>
						{!ready && (
							<>
								<SettingsDivider />
								<SettingsRow
									label={t("ai_not_ready")}
									description={t("ai_not_ready_hint")}
									control={<span aria-hidden="true" />}
								/>
							</>
						)}
					</SettingsPanel>
				)}
			</SettingsGroup>
		</>
	);
}
