/**
 * Storage left behind by the AI passes that 0.6.1 removed.
 *
 * Deleting the code does not delete the data. A 0.6.0 install that had a pass
 * switched on still has the model's API key in local storage, the verdict cache
 * and rate-limit state beside it, and six fields in the synced settings object
 * that nothing reads any more. The keys are the reason this is a migration and
 * not a comment: a credential the user cannot see, in a feature the interface
 * no longer mentions, is exactly the kind of leftover that outlives its purpose.
 *
 * Runs once per install/update rather than on every worker start: an update is
 * the only event that can produce this state, and repeating the work on every
 * browser start would be a write path nobody asked for.
 */

import { SETTINGS_KEY } from "@/src/contracts/config";

/** Local-storage keys owned by the removed passes. */
export const LEGACY_AI_KEYS = [
	"ai-secrets",
	"ai-filter-cache",
	"ai-gate",
	"ai-provider-tests",
	"ai-stats",
] as const;

/** Settings fields the same passes wrote into the synced object. */
export const LEGACY_AI_SETTINGS_FIELDS = [
	"aiFilterEnabled",
	"aiProviders",
	"aiFilterProviderId",
	"aiLlmEnabled",
	"aiLlmProviderId",
	"aiLlmPreference",
] as const;

/** The slice of a storage area this migration needs; injected so it is testable. */
export interface StorageLike {
	remove(keys: string[]): Promise<void>;
}

export interface ReadWriteStorageLike extends StorageLike {
	get(keys: string): Promise<Record<string, unknown>>;
	set(items: Record<string, unknown>): Promise<void>;
}

export interface LegacyStorageAreas {
	local: StorageLike;
	sync: ReadWriteStorageLike;
}

/**
 * Remove every trace of the removed passes.
 *
 * The synced settings are rewritten rather than deleted: the object still holds
 * the switches the extension does use, and dropping the whole key would silently
 * reset every preference a user had set. Only the six stale fields go.
 */
export async function clearLegacyAiStorage({
	local,
	sync,
}: LegacyStorageAreas): Promise<void> {
	await local.remove([...LEGACY_AI_KEYS]);

	const stored = await sync.get(SETTINGS_KEY);
	const settings = stored[SETTINGS_KEY];
	if (!settings || typeof settings !== "object") return;
	const remaining = { ...(settings as Record<string, unknown>) };
	let stripped = false;
	for (const field of LEGACY_AI_SETTINGS_FIELDS) {
		if (!(field in remaining)) continue;
		delete remaining[field];
		stripped = true;
	}
	if (!stripped) return;
	await sync.set({ [SETTINGS_KEY]: remaining });
}
