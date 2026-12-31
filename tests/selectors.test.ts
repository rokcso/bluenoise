// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
	ARTICLE_SEL,
	readAuthorIdentity,
	readTweetText,
	rowOf,
	tweetIdOf,
} from "@/src/content/selectors";

describe("redesigned X DOM selectors", () => {
	it("marks the virtualized row for single-article cells", () => {
		document.body.innerHTML = `
			<div data-index="0" id="row0">
				<div data-href="/alice/status/100">
					<article role="none">
						<div id="_r_1_-author"><a href="/alice">Alice</a></div>
						<span id="_r_1_-text">Hello new X</span>
						<a id="_r_1_-time" href="/alice/status/100">1h</a>
					</article>
				</div>
			</div>
		`;
		const article = document.querySelector("article");
		if (!article) throw new Error("missing article");
		expect(rowOf(article)).toBe(document.getElementById("row0"));
		expect(tweetIdOf(article)).toBe("100");
		expect(readTweetText(article)).toBe("Hello new X");
		expect(readAuthorIdentity(article, false)).toEqual({
			id: undefined,
			handle: "alice",
		});
	});

	it("scopes rowOf to the individual post frame when a status-page li[data-index] holds multiple replies", () => {
		document.body.innerHTML = `
			<li data-index="1" id="shared-li">
				<div data-href="/reply1/status/201" id="frame-1">
					<article role="none" id="a1"><a id="_r_1_-time" href="/reply1/status/201">2h</a></article>
				</div>
				<div data-href="/author/status/202" id="frame-2">
					<article role="none" id="a2"><a id="_r_2_-time" href="/author/status/202">1h</a></article>
				</div>
			</li>
		`;
		const a1 = document.getElementById("a1");
		const a2 = document.getElementById("a2");
		if (!a1 || !a2) throw new Error("missing articles");
		expect(rowOf(a1)).toBe(document.getElementById("frame-1"));
		expect(rowOf(a2)).toBe(document.getElementById("frame-2"));
	});

	it("ignores embedded quoted tweet links when resolving tweetIdOf", () => {
		document.body.innerHTML = `
			<div data-href="/outer/status/555">
				<article role="none">
					<div data-slot="embedded-tweet-frame">
						<a href="/quoted/status/999">Quoted</a>
					</div>
				</article>
			</div>
		`;
		const article = document.querySelector("article");
		if (!article) throw new Error("missing article");
		expect(tweetIdOf(article)).toBe("555");
	});

	it("excludes embedded quoted tweet articles from ARTICLE_SEL", () => {
		document.body.innerHTML = `
			<article role="none" id="outer">
				<div data-slot="embedded-tweet-frame">
					<article id="quoted">Quoted post</article>
				</div>
			</article>
		`;
		const matched = [...document.querySelectorAll(ARTICLE_SEL)];
		expect(matched.map((el) => el.id)).toEqual(["outer"]);
	});
});
