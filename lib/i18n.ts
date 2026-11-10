import en from "@/public/_locales/en/messages.json";
import zhCN from "@/public/_locales/zh_CN/messages.json";

type Language = "auto" | "en" | "zh_CN";
type Messages = Record<string, { message: string }>;

let language: Language = "auto";

/** Set the message catalog used by extension pages and content UI. */
export function setLanguage(next: Language | undefined): void {
	language = next || "auto";
}

/**
 * Returns a localized message, interpolating $1/$2 placeholders.
 *
 * Never throws. Once the extension is reloaded or updated, `chrome.i18n` is
 * stripped from the still-running content script while `chrome` itself remains,
 * so touching it raises a TypeError — and a label is not worth taking a whole
 * scan down for. Both catalogs are bundled, so the fallback is the real text.
 */
export function t(key: string, ...args: string[]): string {
	const uiLanguage = readUiLanguage();
	const catalog: Messages =
		language === "zh_CN" || (language === "auto" && uiLanguage.startsWith("zh"))
			? zhCN
			: en;
	const template = catalog?.[key]?.message;
	if (template) {
		return template.replace(
			/\$(\d+)/g,
			(_, index: string) => args[+index - 1] ?? "",
		);
	}
	// Unknown key: ask the browser, which may know messages this build does not.
	try {
		return chrome.i18n?.getMessage(key, args) || key;
	} catch {
		return key;
	}
}

/** The UI language, or "" when the extension context is gone. */
function readUiLanguage(): string {
	try {
		return chrome.i18n?.getUILanguage()?.toLowerCase() ?? "";
	} catch {
		return "";
	}
}
