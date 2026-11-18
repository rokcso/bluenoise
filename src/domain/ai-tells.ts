/**
 * Lexical tells of machine-written Chinese.
 *
 * These are the shapes a reader keeps naming when they say a post "读起来像 AI":
 * the contrast frame, the triad, the glib closer, the strained metaphor. They
 * come from a hand-built corpus, and they are *evidence*, never a verdict — one
 * of them appears in plenty of human writing ("而是" is ordinary Chinese), so a
 * score built from them alone could never justify hiding anything.
 *
 * The three ways this module is used:
 *  1. as a gate, before deciding whether a reply is worth a paid request;
 *  2. as evidence handed to the model, so it confirms what was found instead of
 *     hunting from scratch (the reason the previous attempt was unstable);
 *  3. as the whole feature when the user has configured no model — labels only.
 */

/** One named pattern, with the excerpt that matched. */
export interface TellHit {
	id: TellId;
	/** The snippet that matched, trimmed for display. */
	excerpt: string;
}

export type TellId =
	| "contrast"
	| "triad"
	| "closingRemark"
	| "inflatedAction"
	| "oddMetaphor"
	| "translationese"
	| "stockOpening"
	| "closingMaxim";

/** Longest excerpt kept per hit; enough to recognise, short enough to send. */
const EXCERPT_LIMIT = 24;

interface TellPattern {
	id: TellId;
	/** English label, used in the prompt (the model answers in English). */
	label: string;
	test: RegExp;
}

const PATTERNS: TellPattern[] = [
	{
		id: "contrast",
		label: 'contrast frame ("不是…而是", "而非", "并不意味着")',
		// The reversal family: knock down a strawman, then state a deeper-sounding
		// claim. "不是…而是" was the only member the first version knew. "哪是…分明是"
		// joins it because it is just as specific; looser cousins like "难怪…其实"
		// are left to the prompt, where the model can weigh them instead of a regex
		// firing on every everyday sentence that happens to contain both words.
		test: /不是[^，。；？！]{1,24}[，,]?\s*而是|而并非|并非[^，。]{1,20}而是|不是[^，。]{1,20}，?是[^，。]{1,20}|并不意味着|不再取决于|反直觉(?:的)?是|恰恰是|反而是|这?哪[是里][^，。；？！]{1,24}[，,]\s*(?:分明|其实|简直)/,
	},
	{
		id: "closingRemark",
		label: 'glib closing remark bolted onto the end ("…，这…挺…")',
		// Only "挺", and only after a real clause: "这也太…" and "这挺好的" are
		// ordinary speech, so requiring the pattern to close a longer sentence is
		// what keeps this tell from flagging half the timeline.
		test: /(?<=[，,。.！？!？；;])\s*这[^，,。.！？!？]{0,10}挺[^，,。.！？!？]{0,10}[。.！？!？]?$/,
	},
	{
		id: "inflatedAction",
		label:
			'inflated action or extremism ("拍桌子", "扒底裤", "拿命死磕", "彻底反转")',
		test: /拍桌子|掀桌子|扒底裤|敲黑板|扎心窝|撕破脸|戳肺管子|拿命(?:死磕|拼)|彻底反转|格外沉重|替全人类|极度冷酷|不容置疑|狠狠|死死/,
	},
	{
		id: "oddMetaphor",
		label: 'strained metaphor ("沦为…", "被困在…", "像一台…")',
		test: /沦为[^，。；]{2,14}|被困在[^，。；]{2,14}|熔铸成[^，。；]{2,14}|人肉复读机|劣质硬盘|像一台[^，。]{1,12}|仿佛成了[^，。]{1,12}/,
	},
	{
		id: "translationese",
		label: 'translationese ("还在被要求签", "对…进行", "作为一个…的")',
		test: /还在被[^，。]{1,10}|被[^，。]{1,12}所[^，。]{1,12}|对[^，。]{1,12}进行(?:了)?[^，。]{1,12}|作为一个[^，。]{1,18}的|的存在的?[，。]/,
	},
	{
		id: "closingMaxim",
		label:
			'closing maxim (a rule or piece of advice in the last clause: "所以别只省时间", "说到底…")',
		// Needs a sentence boundary before it and a prescriptive marker inside, so
		// an ordinary mid-sentence "所以" does not count.
		test: /[。！？；][^。！？]{0,10}所以[^。！？]{0,24}(?:别只|不能只|不仅要|得|才是|比[^。！？]{1,8}重要)|说到底[，,][^。！？]{2,30}$/,
	},
	{
		id: "stockOpening",
		label: 'stock framing ("说白了", "说真的", "换个角度看")',
		test: /说白了|说真的|换个角度|不得不说|讲真|其实吧|某种程度上/,
	},
];

/** Split into clauses on the punctuation a writer would actually pause at. */
function clausesOf(text: string): string[] {
	return text
		.split(/[，,、；;。！？!?]/)
		.map((clause) => clause.trim())
		.filter(Boolean);
}

/**
 * Parallel clauses sharing an opening ("会查A，查B，查C").
 *
 * The first clause often carries a lead-in, so requiring all three to start the
 * same way misses the common shape. Two consecutive clauses sharing an opening,
 * inside a sentence of at least three clauses, is the reliable version.
 */
function triadExcerpt(text: string): string | null {
	const clauses = clausesOf(text);
	if (clauses.length < 3) return null;
	for (let i = 0; i + 1 < clauses.length; i++) {
		const a = clauses[i] ?? "";
		const b = clauses[i + 1] ?? "";
		if (a.length < 3 || b.length < 3) continue;
		for (const size of [2, 1]) {
			const head = a.slice(0, size);
			if (head.length === size && b.startsWith(head)) return `${a}，${b}`;
		}
	}
	return null;
}

function clip(text: string): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length <= EXCERPT_LIMIT
		? flat
		: `${flat.slice(0, EXCERPT_LIMIT)}…`;
}

/**
 * Every tell found in one piece of text, one representative excerpt each.
 * Order follows the pattern list, so the same text always yields the same
 * evidence — which is what makes the labels and the cache comparable.
 */
export function scanAiTells(text: string): TellHit[] {
	const hits: TellHit[] = [];
	for (const pattern of PATTERNS) {
		const match = pattern.test.exec(text);
		if (!match) continue;
		hits.push({ id: pattern.id, excerpt: clip(match[0]) });
	}
	if (!hits.some((hit) => hit.id === "triad")) {
		const triad = triadExcerpt(text);
		if (triad) hits.push({ id: "triad", excerpt: clip(triad) });
	}
	return hits;
}

/**
 * The short form sent to the model: an id and the text that matched.
 *
 * Deliberately terse. The verbose label ("contrast frame (\"不是…而是\"…)") reads
 * like a definition the model is asked to match; `id: excerpt` reads like what it
 * is — something a scanner noticed, for the model to agree with or ignore.
 */
export function tellHint(id: TellId, excerpt: string): string {
	return `${id}: “${excerpt}”`;
}

/** Prompt-facing label for a tell id. */
export function tellLabel(id: TellId): string {
	if (id === "triad")
		return "triad (three parallel clauses sharing an opening)";
	return PATTERNS.find((pattern) => pattern.id === id)?.label ?? id;
}

/** Whether a string is a tell id we know how to show. */
export function isTellId(value: unknown): value is TellId {
	return PATTERNS.some((pattern) => pattern.id === value) || value === "triad";
}

/**
 * Whether a reply has enough text to be judged at all.
 *
 * Length is the only question asked here, on purpose. The tells are evidence
 * that travels *with* the request, never a key to the door: gating on them meant
 * a short machine-written reply that happens to use none of the seven patterns
 * was never shown to the model — which is precisely the case the model exists
 * for. The bar is low because a batched request costs the same either way.
 */
export function worthAsking(
	text: string,
	weightedLength: number,
	minWeighted = 8,
): boolean {
	if (!text.trim()) return false;
	return weightedLength >= minWeighted;
}
