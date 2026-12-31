/**
 * Read the immutable numeric X user id from React internals.
 *
 * X does not expose the numeric user id in the DOM (there is no
 * `data-user-id` attribute), so the DOM is only good for the mutable @handle.
 * The React fiber attached to each element carries the user record
 * (`rest_id` / `legacy.id_str`). Matching by this immutable id is what keeps
 * account filtering working across @handle renames, mirroring MXGA's own
 * extension.
 *
 * This walks a bounded, budgeted subtree so it can never hang the page.
 */

const FIBER_KEY_PREFIX = "__reactFiber$";
/** Hard cap on visited objects while searching for the User node. */
const FIBER_WALK_BUDGET = 4000;
/** How many `.return` ancestor hops to try before giving up. */
const FIBER_MAX_ANCESTORS = 24;
/** Recursion depth into each props/state bag. */
const FIBER_MAX_DEPTH = 5;

function numericId(value: unknown): string | undefined {
	return typeof value === "string" && /^\d+$/.test(value) ? value : undefined;
}

function normalizeScreenName(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	return value.trim().replace(/^@+/, "").toLowerCase();
}

/** True for DOM/Window objects, which we must never recurse into. Guarded
 *  so the module also works in a bare Node test env where Node/Window may be
 *  undefined (avoids `instanceof undefined` throwing). */
function isDomNode(value: unknown): boolean {
	return (
		(typeof Node !== "undefined" && value instanceof Node) ||
		(typeof Window !== "undefined" && value instanceof Window)
	);
}

/**
 * Depth-first search for a `__typename === "User"` React node, optionally
 * constrained to a specific @handle. Returns the User node or null.
 */
function findUserNode(
	value: unknown,
	seen: Set<object>,
	depth: number,
	budget: { n: number },
	expectedHandle: string | undefined,
	// biome-ignore lint/suspicious/noExplicitAny: React internals are untyped
): any {
	if (!value || typeof value !== "object" || depth > FIBER_MAX_DEPTH)
		return null;
	if (seen.has(value)) return null;
	if (--budget.n <= 0) return null; // global work budget — never hang the page
	if (isDomNode(value)) return null;
	seen.add(value);
	try {
		const legacy = (value as Record<string, unknown>).legacy ?? value;
		if (
			(value as Record<string, unknown>).__typename === "User" &&
			legacy &&
			typeof legacy === "object" &&
			("followers_count" in legacy || "screen_name" in legacy)
		) {
			const screenName = normalizeScreenName(
				(legacy as Record<string, unknown>).screen_name,
			);
			if (!expectedHandle || !screenName || screenName === expectedHandle) {
				return value;
			}
		}
		for (const key of Object.keys(value)) {
			const found = findUserNode(
				(value as Record<string, unknown>)[key],
				seen,
				depth + 1,
				budget,
				expectedHandle,
			);
			if (found) return found;
		}
	} catch {
		/* a getter threw — skip this branch */
	}
	return null;
}

function decodeRelayUserId(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	try {
		const decoded = atob(value);
		const match = decoded.match(/^User:(\d+)$/);
		return match?.[1];
	} catch {
		return undefined;
	}
}

function getFiberRoot(el: Element): unknown {
	const fiberKey = Object.keys(el).find((k) => k.startsWith(FIBER_KEY_PREFIX));
	if (!fiberKey) return undefined;
	return (el as unknown as Record<string, unknown>)[fiberKey];
}

/**
 * Read a Relay `props.user` object attached directly to the author header's
 * React fiber on X's redesigned web app (`{ rest_id, __id: "VXNlcjo..." }`).
 */
function readRelayUserId(
	props: unknown,
	expectedHandle: string | undefined,
): string | undefined {
	if (!props || typeof props !== "object") return undefined;
	const user = (props as Record<string, unknown>).user;
	if (!user || typeof user !== "object" || isDomNode(user)) return undefined;
	const rec = user as Record<string, unknown>;
	const screenName = normalizeScreenName(
		rec.screen_name ??
			(rec.legacy as Record<string, unknown> | undefined)?.screen_name,
	);
	if (expectedHandle && screenName && screenName !== expectedHandle) {
		return undefined;
	}
	const relayId = decodeRelayUserId(rec.__id);
	if (relayId) return relayId;
	if (rec.__typename === "User" || "__fragments" in rec) {
		return numericId(rec.rest_id);
	}
	return undefined;
}

/**
 * Extract the numeric user id for the account whose tweet lives at `el`.
 * Passing the author header node lets X's Relay build resolve in a single hop;
 * falling back to the article covers older GraphQL trees.
 */
export function readFiberUserId(
	el: Element,
	expectedHandle?: string,
): string | undefined {
	try {
		const want = normalizeScreenName(expectedHandle);
		// biome-ignore lint/suspicious/noExplicitAny: React internals are untyped
		let node: any = getFiberRoot(el);
		if (!node) return undefined;
		const seen = new Set<object>();
		const budget = { n: FIBER_WALK_BUDGET };
		for (let i = 0; node && i < FIBER_MAX_ANCESTORS; i++) {
			const relayId = readRelayUserId(node.memoizedProps, want);
			if (relayId) return relayId;
			for (const bag of [node.memoizedProps, node.memoizedState]) {
				const user = findUserNode(bag, seen, 0, budget, want);
				if (user) {
					const restId = numericId(user.rest_id);
					const legacy = (user.legacy ?? user) as Record<string, unknown>;
					return restId ?? numericId(legacy.id_str);
				}
			}
			node = node.return;
		}
	} catch {
		/* X internals changed → graceful empty */
	}
	return undefined;
}

/** Read the tweet's numeric id from X's Relay fiber props (`tweet.permalink.restId`). */
export function readFiberTweetId(article: Element): string | null {
	try {
		// biome-ignore lint/suspicious/noExplicitAny: React internals are untyped
		let node: any = getFiberRoot(article);
		for (let i = 0; node && i < 12; i++) {
			const tweet = node.memoizedProps?.tweet;
			const id =
				numericId(tweet?.permalink?.restId) ??
				numericId(tweet?.rest_id) ??
				numericId(tweet?.restId);
			if (id) return id;
			node = node.return;
		}
	} catch {
		/* graceful fallback */
	}
	return null;
}

/** True when X's Relay fiber attaches a promotion payload to this article. */
export function hasFiberPromotion(article: Element): boolean {
	try {
		// biome-ignore lint/suspicious/noExplicitAny: React internals are untyped
		let node: any = getFiberRoot(article);
		for (let i = 0; node && i < 12; i++) {
			const promotion = node.memoizedProps?.promotion;
			if (promotion && typeof promotion === "object") return true;
			node = node.return;
		}
	} catch {
		/* graceful fallback */
	}
	return false;
}
