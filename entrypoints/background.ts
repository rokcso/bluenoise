import { setLanguage, t } from "@/lib/i18n";
import {
	AI_CACHE_KEY,
	AI_GATE_KEY,
	AI_SECRETS_KEY,
	type AiCacheMap,
	type AiCandidate,
	type AiEvaluateRequest,
	type AiEvaluateResponse,
	type AiGate,
	type AiGateMap,
	type AiSecrets,
	aiKeyFor,
	parseAiCacheMap,
	parseAiGateMap,
	parseAiSecrets,
} from "@/src/contracts/ai";
import {
	type AiProviderConfig,
	resolveJevProvider,
	resolveLlmProvider,
} from "@/src/contracts/ai-providers";
import {
	AI_STATS_KEY,
	parseAiStats,
	recordAiRequest,
} from "@/src/contracts/ai-stats";
import {
	type AppConfig,
	type KeywordSourceSnapshot,
	RULE_DATA_KEY,
	type RuleData,
	SETTINGS_KEY,
} from "@/src/contracts/config";
import {
	DEBUG_LOG_FLUSH_DELAY_MS,
	DEBUG_LOG_KEY,
	type DebugLogEntry,
	isDebugLogEntry,
	trimDebugLog,
} from "@/src/contracts/debug-log";
import {
	type AccountListSnapshot,
	DEFAULT_ACCOUNT_LIST_SOURCES,
	syncAccountListSource,
} from "@/src/domain/account-list";
import { resolveActiveSources } from "@/src/domain/active-sources";
import {
	AI_MAX_BATCH,
	AI_NOISE_THRESHOLD,
	aiFingerprint,
	buildAiRequest,
	parseAiResponse,
	readCachedProbability,
	withCachedVerdict,
} from "@/src/domain/ai-filter";
import {
	classifyFailure,
	emptyGate,
	gateBlock,
	parseRetryAfter,
	recordFailure,
	recordRequest,
	recordSuccess,
} from "@/src/domain/ai-gate";
import {
	buildLlmRequest,
	jevCachePartition,
	llmCachePartition,
	parseLlmResponse,
} from "@/src/domain/ai-llm";
import { scanAiTells, type TellHit } from "@/src/domain/ai-tells";
import {
	defaultConfig,
	defaultRuleData,
	loadConfig,
} from "@/src/domain/defaults";
import { fetchKeywordSource } from "@/src/domain/keywords";
import {
	addAccountRule,
	KEYWORD_SOURCES,
	loadRuleData,
	withAccountSnapshots,
	withKeywordSnapshots,
} from "@/src/domain/rules";

export default defineBackground(() => {
	let syncInFlight = false;
	let pendingDebugLogs: DebugLogEntry[] = [];
	let debugFlushTimer: ReturnType<typeof setTimeout> | undefined;
	let debugWrite = Promise.resolve();

	function flushDebugLogs(): void {
		debugFlushTimer = undefined;
		const batch = pendingDebugLogs;
		pendingDebugLogs = [];
		if (!batch.length) return;
		debugWrite = debugWrite
			.then(async () => {
				const stored = await chrome.storage.local.get(DEBUG_LOG_KEY);
				const existing = Array.isArray(stored[DEBUG_LOG_KEY])
					? stored[DEBUG_LOG_KEY].filter(isDebugLogEntry)
					: [];
				await chrome.storage.local.set({
					[DEBUG_LOG_KEY]: trimDebugLog([...existing, ...batch]),
				});
			})
			.catch((error) =>
				console.error("[BlueNoise] Failed to persist debug logs:", error),
			);
	}

	function queueDebugLog(entry: unknown): void {
		if (!isDebugLogEntry(entry)) return;
		// Drop undefined properties and detach the message payload before batching.
		pendingDebugLogs.push(JSON.parse(JSON.stringify(entry)) as DebugLogEntry);
		if (!debugFlushTimer)
			debugFlushTimer = setTimeout(flushDebugLogs, DEBUG_LOG_FLUSH_DELAY_MS);
	}

	function clearDebugLogs(): Promise<void> {
		if (debugFlushTimer) clearTimeout(debugFlushTimer);
		debugFlushTimer = undefined;
		pendingDebugLogs = [];
		debugWrite = debugWrite.then(() =>
			chrome.storage.local.remove(DEBUG_LOG_KEY),
		);
		return debugWrite;
	}

	async function readState() {
		const [synced, local] = await Promise.all([
			chrome.storage.sync.get(SETTINGS_KEY),
			chrome.storage.local.get(RULE_DATA_KEY),
		]);
		return {
			settings: loadConfig(synced[SETTINGS_KEY] ?? defaultConfig()),
			rules: loadRuleData(local[RULE_DATA_KEY] ?? defaultRuleData()),
		};
	}

	/**
	 * Write `rule-data` without discarding fields this run did not produce.
	 *
	 * A sync is slow — the whitelist alone can paginate over twenty requests — and
	 * the user keeps editing while it runs (a ⋯-menu blacklist, a keyword typed in
	 * the popup, a context-menu add). Writing back the snapshot that was read
	 * before the download silently dropped those edits: a rule the user typed,
	 * gone, with no undo. So the read happens as late as possible, immediately
	 * before the write, and the callback only replaces the subtree this run
	 * fetched.
	 */
	async function updateRuleData(
		mutate: (latest: RuleData) => RuleData,
	): Promise<void> {
		const stored = await chrome.storage.local.get(RULE_DATA_KEY);
		const latest = loadRuleData(stored[RULE_DATA_KEY] ?? defaultRuleData());
		await chrome.storage.local.set({ [RULE_DATA_KEY]: mutate(latest) });
	}

	// ==================== Experimental: Jev second pass ====================

	/**
	 * Keys are read here, never in the content script: the page-world script has
	 * no business holding a credential, and this keeps the network call inside
	 * the worker where host permissions apply.
	 */
	async function readAiSecrets(): Promise<AiSecrets> {
		const stored = await chrome.storage.local.get(AI_SECRETS_KEY);
		return parseAiSecrets(stored[AI_SECRETS_KEY]);
	}

	/**
	 * One judging channel: a provider, its parser, and where its verdicts are
	 * cached. The two experimental passes are the same machinery with different
	 * prompts, so they share everything below and differ only here.
	 */
	interface AiChannel {
		name: "jev" | "llm";
		/** Cache partition; the LLM partition includes the preference it was asked. */
		partition: string;
		provider: AiProviderConfig;
		apiKey: string;
		build(
			request: AiEvaluateRequest,
			items: AiCandidate[],
		): { url: string; init: RequestInit };
		parse(
			payload: unknown,
			items: AiCandidate[],
		): Record<string, number> | null;
	}

	/** Style evidence per reply, found locally before the request goes out. */
	function scanTellsById(items: AiCandidate[]): Record<string, TellHit[]> {
		const found: Record<string, TellHit[]> = {};
		for (const item of items) {
			const hits = scanAiTells(item.text);
			if (hits.length) found[item.id] = hits;
		}
		return found;
	}

	/**
	 * Resolve the channels that should run for this batch. Each pass is
	 * independently opt-in, and a pass whose provider or key is missing is
	 * skipped rather than failing the other one.
	 */
	async function resolveChannels(
		cfg: AppConfig,
		secrets: AiSecrets,
	): Promise<AiChannel[]> {
		const channels: AiChannel[] = [];

		const sources = resolveActiveSources(cfg);
		if (sources.jev) {
			const provider = resolveJevProvider(
				cfg.aiProviders,
				cfg.aiFilterProviderId,
			);
			const apiKey = aiKeyFor(secrets, provider.id);
			if (provider.endpoint && provider.model && apiKey) {
				channels.push({
					name: "jev",
					// The model is part of the key: switching models on the same
					// provider must not reuse the previous model's verdicts. This
					// retires caches written before the model was included, which is
					// the correct trade — they no longer describe what will be asked.
					partition: jevCachePartition(provider.id, provider.model),
					provider,
					apiKey,
					build: (request, items) => ({
						url: provider.endpoint,
						init: {
							method: "POST",
							headers: {
								Authorization: `Bearer ${apiKey}`,
								"Content-Type": "application/json",
							},
							body: JSON.stringify(
								buildAiRequest(provider.model, request.parent, items),
							),
						},
					}),
					parse: parseAiResponse,
				});
			}
		}

		if (sources.llm) {
			const provider = resolveLlmProvider(cfg.aiProviders, cfg.aiLlmProviderId);
			const apiKey = provider ? aiKeyFor(secrets, provider.id) : "";
			if (provider?.endpoint && provider.model && apiKey) {
				channels.push({
					name: "llm",
					partition: llmCachePartition(
						provider.id,
						provider.model,
						cfg.aiLlmPreference,
					),
					provider,
					apiKey,
					build: (request, items) => ({
						url: provider.endpoint,
						init: buildLlmRequest(
							provider,
							{
								preference: cfg.aiLlmPreference,
								parent: request.parent,
								aiWriting: cfg.aiLlmAiWriting,
							},
							items,
							// Only worth scanning when the rubric is in play.
							cfg.aiLlmAiWriting ? scanTellsById(items) : undefined,
						),
					}),
					parse: parseLlmResponse,
				});
			}
		}

		return channels;
	}

	/**
	 * Run one channel end to end: reuse cached verdicts, skip the request when
	 * everything is cached, respect the per-provider quota guard, and only then
	 * pay for a call.
	 */
	async function runChannel(
		channel: AiChannel,
		request: AiEvaluateRequest,
		items: AiCandidate[],
		cacheMap: AiCacheMap,
		gateMap: AiGateMap,
	): Promise<{ probabilities: Record<string, number>; error?: string }> {
		const now = Date.now();
		const cache = cacheMap[channel.partition] ?? {};
		const storedGate = gateMap[channel.provider.id] ?? emptyGate();
		const probabilities: Record<string, number> = {};
		const pending: AiCandidate[] = [];

		for (const item of items) {
			const cached = readCachedProbability(
				cache,
				aiFingerprint(item.text),
				now,
			);
			if (cached === null) pending.push(item);
			else probabilities[item.id] = cached;
		}
		if (!pending.length) return { probabilities };

		const blocked = gateBlock(storedGate, now);
		if (blocked) return { probabilities, error: blocked };

		const gate = recordRequest(storedGate, now);
		const writeGate = async (next: AiGate) => {
			gateMap[channel.provider.id] = next;
			await chrome.storage.local.set({ [AI_GATE_KEY]: gateMap });
		};
		await writeGate(gate);

		let next = cache;
		try {
			const probe = channel.build(request, pending);
			const response = await fetch(probe.url, probe.init);
			if (!response.ok) {
				await writeGate(
					recordFailure(
						gate,
						classifyFailure(response.status),
						parseRetryAfter(response.headers.get("retry-after"), now),
						Date.now(),
					),
				);
				return { probabilities, error: `http-${response.status}` };
			}
			const parsed = channel.parse(await response.json(), pending);
			if (!parsed || !Object.keys(parsed).length) {
				await writeGate(recordFailure(gate, "server", null, Date.now()));
				return { probabilities, error: "unexpected-response" };
			}
			for (const item of pending) {
				const probability = parsed[item.id];
				if (probability === undefined) continue;
				probabilities[item.id] = probability;
				next = withCachedVerdict(
					next,
					aiFingerprint(item.text),
					probability,
					now,
				);
			}
			await writeGate(recordSuccess(gate, Date.now()));
			cacheMap[channel.partition] = next;
			await chrome.storage.local.set({ [AI_CACHE_KEY]: cacheMap });
			return { probabilities };
		} catch (error) {
			await writeGate(recordFailure(gate, "network", null, Date.now()));
			return {
				probabilities,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}

	/**
	 * Judge replies with every enabled pass, reusing stored verdicts so identical
	 * text is paid for once. Both passes answer on the same 0–1 scale and share
	 * one gate downstream, so the merge is a plain maximum: whichever pass is more
	 * confident about a reply decides it.
	 */
	async function evaluateWithAi(
		request: AiEvaluateRequest,
	): Promise<AiEvaluateResponse> {
		// Providers are resolved from settings on every batch: the user may switch
		// models, edit the preference, or toggle a pass while a scan is running.
		const { settings: cfg } = await readState();
		const channels = await resolveChannels(cfg, await readAiSecrets());
		if (!channels.length) return { ok: false, error: "no-channel" };

		const items: AiCandidate[] = request.items
			.slice(0, AI_MAX_BATCH)
			.filter((item) => typeof item?.text === "string" && item.text.trim());
		if (!items.length) return { ok: true, probabilities: {} };

		const [cacheMap, gateMap] = await Promise.all([
			readAiCacheMap(),
			readAiGateMap(),
		]);

		const merged: Record<string, number> = {};
		const channelsById: Record<string, string[]> = {};
		const errors: string[] = [];
		for (const channel of channels) {
			const result = await runChannel(
				channel,
				request,
				items,
				cacheMap,
				gateMap,
			);
			for (const [id, probability] of Object.entries(result.probabilities)) {
				const known = merged[id];
				if (known === undefined || probability > known)
					merged[id] = probability;
				const names = channelsById[id] ?? [];
				if (!names.includes(channel.name)) names.push(channel.name);
				channelsById[id] = names;
			}
			if (result.error) errors.push(`${channel.name}:${result.error}`);
		}

		if (!Object.keys(merged).length && errors.length) {
			return { ok: false, error: errors.join(","), probabilities: merged };
		}

		// Counters for the status panel: the log answers "did it run", the panel
		// answers "has it ever done anything", which is the question people ask.
		const scores = Object.values(merged);
		const filtered = scores.filter(
			(score) => score >= AI_NOISE_THRESHOLD,
		).length;
		const lastId = Object.keys(merged).at(-1);
		await recordAiStats({
			replies: scores.length,
			filtered,
			belowThreshold: scores.length - filtered,
			...(lastId
				? {
						last: {
							probability: merged[lastId] ?? 0,
							channel: (channelsById[lastId] ?? []).join("+") || "cached",
						},
					}
				: {}),
		});

		return { ok: true, probabilities: merged, channels: channelsById };
	}

	/** Fold this batch into today's counters. Failure to write is not fatal. */
	async function recordAiStats(input: {
		replies: number;
		filtered: number;
		belowThreshold: number;
		last?: { probability: number; channel: string };
	}): Promise<void> {
		try {
			const stored = await chrome.storage.local.get(AI_STATS_KEY);
			const current = parseAiStats(stored[AI_STATS_KEY], Date.now());
			await chrome.storage.local.set({
				[AI_STATS_KEY]: recordAiRequest(current, Date.now(), input),
			});
		} catch {
			// Diagnostics only; never fail a verdict over bookkeeping.
		}
	}

	async function readAiCacheMap(): Promise<AiCacheMap> {
		const stored = await chrome.storage.local.get(AI_CACHE_KEY);
		return parseAiCacheMap(stored[AI_CACHE_KEY]);
	}

	/**
	 * The guards are persisted rather than held in module variables: MV3 stops
	 * the worker between batches, and a cooldown that evaporates on suspension
	 * would let every new scan retry a key the provider just rejected.
	 */
	async function readAiGateMap(): Promise<AiGateMap> {
		const stored = await chrome.storage.local.get(AI_GATE_KEY);
		return parseAiGateMap(stored[AI_GATE_KEY]);
	}

	// Public keyword sources change slowly; refresh them twice per day.
	chrome.runtime.onInstalled.addListener(async (details) => {
		chrome.alarms.create("keyword-sync", {
			delayInMinutes: 1,
			periodInMinutes: 720,
		});
		chrome.alarms.create("account-list-sync", {
			delayInMinutes: 2,
			periodInMinutes: 360,
		});
		if (details.reason !== "install") return;

		const state = await readState();
		await Promise.all([
			chrome.storage.sync.set({ [SETTINGS_KEY]: state.settings }),
			chrome.storage.local.set({ [RULE_DATA_KEY]: state.rules }),
		]);
		void syncAccounts();

		// The community list isn't bundled; fetch it on install. If it fails, the
		// popup will retry when opened.
		void syncMissingSubscriptions();
	});
	chrome.runtime.onStartup.addListener(() => {
		chrome.alarms.create("account-list-sync", {
			delayInMinutes: 1,
			periodInMinutes: 360,
		});
		void syncAccounts();
	});
	chrome.alarms.onAlarm.addListener((alarm) => {
		if (alarm.name === "keyword-sync") void syncAllSubscriptions();
		if (alarm.name === "account-list-sync") void syncAccounts();
	});
	if (chrome.contextMenus) {
		// Service workers can start more than once while the extension is alive.
		// Remove the previous instances before registering the fixed-id items.
		const menuItems = [
			{
				id: "add-keyword-allow",
				title: t("contextMenu_addKeywordWhitelist"),
			},
			{
				id: "add-account-allow",
				title: t("contextMenu_addAccountWhitelist"),
			},
			{
				id: "add-keyword-block",
				title: t("contextMenu_addKeyword"),
			},
			{
				id: "add-account-block",
				title: t("contextMenu_addAccount"),
			},
		] as const;
		const removePrev = (index: number): void => {
			if (index >= menuItems.length) return;
			const item = menuItems[index];
			// Reading lastError prevents Chrome from reporting an unchecked error
			// when this is the first worker start and no item exists yet.
			chrome.contextMenus.remove(item.id, () => {
				void chrome.runtime.lastError;
				removePrev(index + 1);
			});
		};
		removePrev(0);
		// Localize the items with the user's chosen language (not just the
		// browser locale) by seeding the message catalog from stored config.
		readState().then(({ settings: cfg }) => {
			setLanguage(cfg.language);
			for (const item of menuItems) {
				chrome.contextMenus?.create(
					{
						id: item.id,
						title: item.title,
						contexts: ["selection"],
						documentUrlPatterns: ["https://x.com/*", "https://twitter.com/*"],
					},
					() => void chrome.runtime.lastError,
				);
			}
		});
	}
	chrome.contextMenus?.onClicked.addListener((info) => {
		if (!info.selectionText) return;
		const selection = info.selectionText.trim();
		if (!selection) return;
		if (
			info.menuItemId === "add-keyword-block" ||
			info.menuItemId === "add-keyword-allow"
		) {
			void readState().then(({ rules }) => {
				const keyword = selection;
				const list =
					info.menuItemId === "add-keyword-allow"
						? rules.keywords.user.allow
						: rules.keywords.user.block;
				if (list.includes(keyword)) return;
				return chrome.storage.local.set({
					[RULE_DATA_KEY]: {
						...rules,
						keywords: {
							...rules.keywords,
							user: {
								...rules.keywords.user,
								[info.menuItemId === "add-keyword-allow" ? "allow" : "block"]: [
									...list,
									keyword,
								],
							},
						},
					},
				});
			});
		} else if (
			info.menuItemId === "add-account-block" ||
			info.menuItemId === "add-account-allow"
		) {
			void readState().then(({ rules }) => {
				// Accept a numeric X user id or an @handle; anything else is ignored.
				const next = addAccountRule(
					rules,
					info.menuItemId === "add-account-allow" ? "allow" : "block",
					{ handle: selection },
				);
				if (!next) return;
				return chrome.storage.local.set({
					[RULE_DATA_KEY]: next,
				});
			});
		}
	});

	// Badge count.
	chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
		if (message?.type === "BLUENOISE_COUNT") {
			const count = Number(message.count) || 0;
			const tabId = sender.tab?.id;
			if (tabId === undefined) return false;
			chrome.action
				.setBadgeText({ tabId, text: count > 0 ? String(count) : "" })
				.catch(() => {});
			chrome.action
				// A muted teal keeps the count legible without competing with the icon.
				.setBadgeBackgroundColor({ tabId, color: "#3f6f72" })
				.catch(() => {});
			sendResponse({ ok: true });
		} else if (message?.type === "BLUENOISE_DEBUG_LOG") {
			queueDebugLog(message.entry);
		} else if (message?.type === "BLUENOISE_DEBUG_CLEAR") {
			clearDebugLogs()
				.then(() => sendResponse({ ok: true }))
				.catch((error) =>
					sendResponse({
						ok: false,
						error: error instanceof Error ? error.message : String(error),
					}),
				);
			return true;
		} else if (message?.type === "BLUENOISE_ENSURE_SUBSCRIPTIONS") {
			// Opening the popup retries a failed first-install download without
			// replacing a successfully stored snapshot.
			void syncMissingSubscriptions();
		} else if (message?.type === "BLUENOISE_SYNC_ACCOUNT_LIST") {
			const sourceId =
				typeof message.sourceId === "string" ? message.sourceId : undefined;
			syncAccounts(sourceId ? [sourceId] : undefined)
				.then(() => sendResponse({ ok: true }))
				.catch((error) =>
					sendResponse({
						ok: false,
						error: error instanceof Error ? error.message : String(error),
					}),
				);
			return true;
		} else if (message?.type === "BLUENOISE_AI_EVALUATE") {
			evaluateWithAi(message as AiEvaluateRequest)
				.then(sendResponse)
				.catch((error) =>
					sendResponse({
						ok: false,
						error: error instanceof Error ? error.message : String(error),
					}),
				);
			return true;
		}
		return false;
	});

	async function syncAccounts(sourceIds?: string[]): Promise<void> {
		const { settings, rules } = await readState();
		const sources = DEFAULT_ACCOUNT_LIST_SOURCES.filter(
			(source) =>
				(!sourceIds || sourceIds.includes(source.id)) &&
				settings.accountSourceEnabled[source.id],
		);
		const previousSnapshots = { ...rules.accounts.external };
		/** Only the sources this run fetched; everything else keeps the stored value. */
		const fetched: Record<string, AccountListSnapshot> = {};
		await Promise.all(
			sources.map(async (source) => {
				try {
					fetched[source.id] = await syncAccountListSource(
						source,
						previousSnapshots[source.id],
					);
				} catch (error) {
					const previous = previousSnapshots[source.id];
					fetched[source.id] = {
						version: previous?.version ?? 0,
						blacklistIds: previous?.blacklistIds ?? [],
						blacklistHandles: previous?.blacklistHandles ?? [],
						whitelistIds: previous?.whitelistIds ?? [],
						whitelistHandles: previous?.whitelistHandles ?? [],
						blacklistCount: previous?.blacklistCount ?? 0,
						whitelistCount: previous?.whitelistCount ?? 0,
						syncedAt: previous?.syncedAt ?? Date.now(),
						sources: previous?.sources ?? [source.id],
						syncError: String(error instanceof Error ? error.message : error),
					};
				}
			}),
		);
		if (!sources.length) return;
		await updateRuleData((latest) => withAccountSnapshots(latest, fetched));
	}

	/** Fetch and store snapshots for subscriptions that have never synced. */
	async function syncMissingSubscriptions(): Promise<void> {
		if (syncInFlight) return;
		syncInFlight = true;
		try {
			const { rules } = await readState();
			const fetched: Record<string, KeywordSourceSnapshot> = {};
			for (const source of KEYWORD_SOURCES) {
				if (rules.keywords.external[source.id]?.keywords) continue;
				try {
					fetched[source.id] = {
						keywords: await fetchKeywordSource(source),
						syncedAt: Date.now(),
					};
				} catch {
					/* Keep the missing snapshot; the next popup open retries. */
				}
			}
			if (!Object.keys(fetched).length) return;
			await updateRuleData((latest) =>
				withKeywordSnapshots(latest, fetched, { onlyIfMissing: true }),
			);
		} catch {
			// Storage failures are harmless; the next popup open retries.
		} finally {
			syncInFlight = false;
		}
	}
	async function syncAllSubscriptions(): Promise<void> {
		if (syncInFlight) return;
		syncInFlight = true;
		try {
			const { settings, rules } = await readState();
			const previousSnapshots = { ...rules.keywords.external };
			/** Only the sources this run fetched; everything else keeps the stored value. */
			const fetched: Record<string, KeywordSourceSnapshot> = {};
			await Promise.all(
				KEYWORD_SOURCES.map(async (source) => {
					if (!settings.keywordSourceEnabled[source.id]) return;
					try {
						fetched[source.id] = {
							keywords: await fetchKeywordSource(source),
							syncedAt: Date.now(),
							syncError: "",
						};
					} catch (error) {
						fetched[source.id] = {
							keywords: previousSnapshots[source.id]?.keywords ?? null,
							syncedAt: previousSnapshots[source.id]?.syncedAt ?? 0,
							syncError: String(error instanceof Error ? error.message : error),
						};
					}
				}),
			);
			if (!Object.keys(fetched).length) return;
			await updateRuleData((latest) => withKeywordSnapshots(latest, fetched));
		} finally {
			syncInFlight = false;
		}
	}
});
