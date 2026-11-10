/**
 * Lexical tells of machine-written prose.
 *
 * These come from a hand-built corpus of Chinese AI writing that a reader
 * collected and named: contrast frames ("不是…而是"), triads, a glib remark
 * bolted on the end ("这…挺…"), inflated action metaphors ("扒底裤", "掀桌子"),
 * translationese ("还在被要求签"), and stock structure.
 *
 * They are deliberately *evidence*, never a verdict. Any one of them appears in
 * plenty of human writing — "而是" is ordinary Chinese — so scoring them into a
 * filter would produce exactly the false positives this project keeps trying to
 * avoid. What they do well is give a model a short, checkable list of what was
 * actually found, instead of asking it to notice everything from scratch.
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
	| "stockOpening";

/** Longest excerpt kept per hit; enough to recognise, short enough to send. */
const EXCERPT_LIMIT = 24;
/** Upper bound per tell, so a long text cannot flood the prompt. */
const HITS_PER_TELL = 3;

interface TellPattern {
	id: TellId;
	/** English label used in the prompt. */
	label: string;
	test: RegExp;
}

const PATTERNS: TellPattern[] = [
	{
		id: "contrast",
		label: 'contrast frame ("不是…而是", "而非", "反直觉的是")',
		test: /不是[^，。；？！]{1,24}[，,]?\s*而是|而并非|并非[^，。]{1,20}而是|不是[^，。]{1,20}，?是[^，。]{1,20}/,
	},
	{
		id: "contrast",
		label: 'pseudo-insight pivot ("并不意味着", "不再取决于", "反而是")',
		test: /并不意味着|不再取决于|反直觉(?:的)?是|恰恰是|反而是/,
	},
	{
		id: "closingRemark",
		label: 'glib closing remark ("这…挺…", "这…太…了")',
		test: /这[^，。；？！]{0,10}(?:挺|太|真|可太)[^，。；？！]{0,10}/,
	},
	{
		id: "inflatedAction",
		label: 'inflated action or extremism ("拍桌子", "扒底裤", "拿命死磕")',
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
			if (head.length === size && b.startsWith(head)) {
				return `${a}，${b}`;
			}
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
 * Every tell found in one piece of text, capped and de-duplicated. Order follows
 * the pattern list so the same text always yields the same evidence.
 */
export function scanAiTells(text: string): TellHit[] {
	const hits: TellHit[] = [];
	const seen = new Set<TellId>();
	const counts = new Map<TellId, number>();

	for (const pattern of PATTERNS) {
		const count = counts.get(pattern.id) ?? 0;
		if (count >= HITS_PER_TELL) continue;
		const match = pattern.test.exec(text);
		if (!match) continue;
		counts.set(pattern.id, count + 1);
		// One representative excerpt per tell is enough; repeating it adds noise.
		if (seen.has(pattern.id)) continue;
		seen.add(pattern.id);
		hits.push({ id: pattern.id, excerpt: clip(match[0]) });
	}

	if (!seen.has("triad")) {
		const triad = triadExcerpt(text);
		if (triad) hits.push({ id: "triad", excerpt: clip(triad) });
	}

	return hits;
}

/** Human-readable label for a tell, for prompts and debugging. */
export function tellLabel(id: TellId): string {
	if (id === "triad")
		return "triad (three parallel clauses sharing an opening)";
	return PATTERNS.find((pattern) => pattern.id === id)?.label ?? id;
}

/**
 * The rubric handed to the model when it is asked to judge machine-written
 * prose. Phrased as things to weigh, with the two warnings that matter: style is
 * not proof, and padding is the strongest structural signal.
 */
export const AI_WRITING_RUBRIC = [
	"When the preference is about machine-written text, weigh these tells. None is proof on its own; they matter in combination, and plenty of human writing uses one of them.",
	"- Padding: motion that carries no information. The same fact, restated with added drama, or a conclusion announced instead of reached.",
	'- Contrast frames: "不是…而是", "并非…而是", "反直觉的是", "并不意味着", "不再取决于…而是取决于".',
	"- Triads: three short parallel clauses that share an opening word, often right after a contrast.",
	'- Glib closers: a short appraisal bolted onto the end to sound clever, typically "这…挺…".',
	'- Inflated action: "拍桌子", "掀桌子", "扒底裤", "敲黑板", "拿命死磕", "彻底反转", "替全人类".',
	'- Strained metaphor: "沦为…", "被困在…", "熔铸成…", scattered to make a point land harder.',
	'- Translationese: phrasing that follows an English sentence shape, e.g. "还在被要求签".',
	'- Stock framing: "说白了", "说真的", "换个角度", "某种程度上".',
	"Judge the writing, not the topic or the opinion. A human can write about AI in plain language; a machine can write about anything.",
].join("\n");
