/**
 * The content-side behavior source, because that is where the per-account rules
 * and the cross-account ones are assembled. The pure scoring lives in
 * `account-behavior.test.ts`; this file proves the wiring: what gets recorded,
 * what gets written back, and that a thread echo is measured against the right
 * conversation.
 */

import { describe, expect, it } from "vitest";
import { createBehaviorSource } from "@/src/content/behavior-source";
import type { BehaviorHistory } from "@/src/contracts/behavior";

const T0 = Date.UTC(2026, 0, 15, 6, 0, 0); // 06:00 UTC: midday in +08, never night.
const THREAD = "1900000000000000001";
const LINE = "看我主页有惊喜，绝对真实可靠";

function setup(stored: BehaviorHistory = {}) {
	const saved: BehaviorHistory[] = [];
	const source = createBehaviorSource({
		load: () => Promise.resolve(stored),
		save: (changed) => {
			Object.assign(stored, changed);
			saved.push(changed);
			return Promise.resolve();
		},
		log: () => {},
		// Timers are irrelevant to these assertions; keep the test synchronous.
		setTimer: () => 0 as unknown as ReturnType<typeof setTimeout>,
		clearTimer: () => {},
	});
	return { source, saved, stored };
}

describe("behavior source", () => {
	it("records the replies that pass, because their timing is the evidence", async () => {
		const { source, saved } = setup();
		await source.ready();

		expect(
			source.judge({ handle: "alpha", at: T0, parent: THREAD, text: LINE }),
		).toBeNull();
		expect(
			source.judge({
				handle: "alpha",
				at: T0 + 5_000,
				parent: THREAD,
				text: LINE,
			}),
		).toBeNull();

		await source.flush();
		expect(saved.at(-1)?.alpha).toHaveLength(2);
	});

	it("flags an account whose fast replies are echoed by other accounts", async () => {
		const { source } = setup();
		await source.ready();

		// Two other accounts post the same line under the same post.
		source.judge({ handle: "alpha", at: T0, parent: THREAD, text: LINE });
		source.judge({
			handle: "beta",
			at: T0 + 1_000,
			parent: THREAD,
			text: LINE,
		});

		// The third account then replies four times in 24 seconds.
		let verdict = null;
		for (const offset of [8_000, 16_000, 24_000, 32_000]) {
			verdict =
				source.judge({
					handle: "gamma",
					at: T0 + offset,
					parent: THREAD,
					text: LINE,
				}) ?? verdict;
		}

		expect(verdict?.signals.map((s) => s.id)).toEqual(
			expect.arrayContaining(["threadReuse", "cadence"]),
		);
		expect(verdict?.threadReuseAccounts).toBe(3);
	});

	it("a wide echo hides without any other signal", async () => {
		const { source } = setup();
		await source.ready();

		// Six accounts, one identical line, one thread: no speed, no volume
		// beyond that. This is the shape a farm takes when it posts from many
		// cheap accounts instead of one fast one.
		let verdict = null;
		for (const [index, handle] of ["a", "b", "c", "d", "e", "f"].entries()) {
			verdict =
				source.judge({
					handle,
					at: T0 + index * 40_000,
					parent: THREAD,
					text: LINE,
				}) ?? verdict;
		}

		expect(verdict?.signals.map((s) => s.id)).toContain("threadReuse");
		expect(verdict?.threadReuseAccounts).toBeGreaterThanOrEqual(6);
	});

	it("never groups posts from the home timeline into one thread", async () => {
		const { source } = setup();
		await source.ready();

		// Three unrelated accounts posting the same words on the timeline are not
		// evidence of anything: they were never in the same conversation.
		source.judge({ handle: "alpha", at: T0, parent: null, text: LINE });
		source.judge({ handle: "beta", at: T0 + 1_000, parent: null, text: LINE });
		const verdict = source.judge({
			handle: "gamma",
			at: T0 + 2_000,
			parent: null,
			text: LINE,
		});

		expect(verdict).toBeNull();
	});

	it("groups by thread, so a different post does not count as an echo", async () => {
		const { source } = setup();
		await source.ready();

		source.judge({ handle: "alpha", at: T0, parent: THREAD, text: LINE });
		source.judge({
			handle: "beta",
			at: T0 + 1_000,
			parent: "another",
			text: LINE,
		});

		let verdict = null;
		for (const offset of [8_000, 16_000, 24_000, 32_000]) {
			verdict =
				source.judge({
					handle: "gamma",
					at: T0 + offset,
					parent: THREAD,
					text: LINE,
				}) ?? verdict;
		}

		// Only alpha echoes in this thread, which is not enough.
		expect(verdict?.signals.map((s) => s.id) ?? []).not.toContain(
			"threadReuse",
		);
	});

	it("normalizes the handle so a leading @ or capitals cannot split an account", async () => {
		const { source, stored } = setup();
		await source.ready();

		source.judge({ handle: "@Alpha", at: T0, parent: THREAD, text: LINE });
		source.judge({
			handle: "alpha",
			at: T0 + 1_000,
			parent: THREAD,
			text: LINE,
		});
		await source.flush();

		expect(Object.keys(stored)).toEqual(["alpha"]);
		expect(stored.alpha).toHaveLength(2);
	});
});
