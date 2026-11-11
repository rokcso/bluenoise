/**
 * Settings primitives shared by every section of both the popup and the options
 * page. They hold no configuration logic: a section decides what a row means,
 * these decide only how a row looks.
 */

import { t } from "@/lib/i18n";
import { TwitterIcon, XFillIcon } from "@/src/ui/icons";

export function PageHeading({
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

export function SettingsGroup({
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

export function SettingsPanel({ children }: { children: React.ReactNode }) {
	return (
		<section className="settings-panel">
			<div className="settings-panel-body">{children}</div>
		</section>
	);
}

export function SettingsRow({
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

export function SettingsDivider() {
	return <div className="settings-divider" aria-hidden="true" />;
}

export function XPlatformIcon({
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

export function TwitterPlatformIcon() {
	return (
		<TwitterIcon
			aria-label={t("twitter_platform")}
			className="mx-0.5 inline-block h-[0.9em] w-[0.9em] align-[-0.12em] text-[#1D9BF0]"
		/>
	);
}

export function BinarySwitch({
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

export function XToggle({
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
