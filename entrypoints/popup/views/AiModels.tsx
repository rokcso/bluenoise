/**
 * The AI settings surfaces: the provider registry, and the two passes that use
 * it. Split out of App.tsx, which had grown into a single file holding every
 * section of both the popup and the options page.
 *
 * The passes share one shape — read a key from `storage.local`, gate the switch
 * on it, request the endpoint's origin inside the click, and never let the key
 * reach `AppConfig` (which syncs) or `RuleData` (which is exported).
 */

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
import type { AppConfig } from "@/src/contracts/config";
import { llmCriteriaUsable, llmPreferenceUsable } from "@/src/domain/ai-llm";
import { buildProviderProbe, judgeProbeResponse } from "@/src/domain/ai-test";
import {
	CheckIcon,
	ChevronDownIcon,
	ExperimentalIcon,
	ExternalLinkIcon,
	EyeIcon,
	EyeOffIcon,
	KeyIcon,
} from "@/src/ui/icons";
import {
	PageHeading,
	SettingsDivider,
	SettingsGroup,
	SettingsPanel,
	SettingsRow,
	XToggle,
} from "../ui";

/**
 * Opt-in second pass: replies no rule matched are sent to Jev, and a verdict
 * above the confidence threshold becomes an ordinary filter hit.
 *
 * The API key never touches `AppConfig` (which syncs) or `RuleData` (which is
 * exported). It is written straight to `storage.local`, and the origin is
 * requested at runtime so a default install keeps its existing permissions.
 */
export function AiSecondPass({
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
export function AiLlmPass({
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
						onClick={() => void onSave(form, apiKey)}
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
export function AiModelsPage({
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

	async function save(next: AiProviderDraft, apiKey: string) {
		// The worker can only reach this endpoint once its origin is granted, and
		// only a click may ask. Saving used to skip this, so retargeting a provider
		// that is already switched on left the pass failing with a bare "Failed to
		// fetch" until the user happened to press Test. Best effort: a half-typed
		// endpoint is still allowed to be saved, as everywhere else in this form.
		const origin = originPatternFor(next.endpoint);
		if (origin)
			await chrome.permissions
				.request({ origins: [origin] })
				.catch(() => false);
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
