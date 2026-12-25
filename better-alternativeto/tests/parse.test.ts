import { describe, expect, test } from "bun:test";
import {
  EMPTY_FILTER,
  activeFacets,
  isFilterActive,
  matchesFilter,
  parseAbout,
  parseLikes,
  repoNote,
  restoreFilter,
  slugFromHref,
  urlWithSort,
  urlWithoutFacet,
  type CardData,
} from "../src/parse";

/** Verbatim shape of the RSC flight payload, taken from a live response. */
const RSC_SAMPLE =
  'a:{"pageType":"AppAbout"},"mainItem":{"pricingInfoHtml":"","categories":[{"name":"Development"}],' +
  '"features":[],"properties":[],' +
  '"externalLinks":[{"name":"Official Website","url":"https://sencho.io","type":"Official"},' +
  '{"name":"X","url":"https://x.com/Sencho_docker","type":"Social"},' +
  '{"name":"GitHub","url":"https://github.com/Studio-Saelix/sencho","type":"Source"}],' +
  '"platformsWithNote":[],"codeLanguageItem":{"id":"30418"}}';

describe("parseAbout", () => {
  test("pulls the links out of a flight payload", () => {
    const links = parseAbout(RSC_SAMPLE)!.links;
    expect(links[0]).toEqual({
      name: "Official Website",
      url: "https://sencho.io",
      type: "Official",
    });
    expect(links.map((l) => l.type)).toEqual(["Official", "Social", "Source"]);
  });

  test("a ] inside a URL does not cut the array short", () => {
    const data = parseAbout(
      '"externalLinks":[{"name":"Play","url":"https://x.test/?a[]=1&q=\\"]","type":"Appstore"}]',
    );
    expect(data!.links[0].url).toBe('https://x.test/?a[]=1&q="]');
  });

  test("an app with no links is empty, not a failure", () => {
    expect(parseAbout('"externalLinks":[]')).toEqual({ links: [], repo: undefined });
  });

  test("error and challenge pages are a failure, so they are never cached as empty", () => {
    expect(parseAbout("<!DOCTYPE html><title>Just a moment...</title>")).toBeNull();
    expect(parseAbout('"externalLinks":[{"name":]')).toBeNull();
  });

  test("links that are not http(s) or have no url are dropped", () => {
    const data = parseAbout(
      '"externalLinks":[{"name":"A","type":"Official"},{"name":"B","url":"javascript:alert(1)","type":"Official"}]',
    );
    expect(data!.links).toEqual([]);
  });

  test("repo info is the main app's, not a related app's", () => {
    const meta = (date: string, archived = false) =>
      `"itemMetaData":{"ghStars":5,"ghPushedAt":"${date}","ghArchived":${archived}}`;
    const data = parseAbout(
      `{${meta("2001-01-01T00:00:00Z")}},"mainItem":{"externalLinks":[],${meta("2026-12-20T00:00:00Z", true)}}`,
    );
    expect(data!.repo).toEqual({ pushedAt: Date.parse("2026-12-20T00:00:00Z"), archived: true });
  });

  test("the year-1 placeholder means there is no repo", () => {
    const data = parseAbout(
      '"mainItem":{"externalLinks":[],"itemMetaData":{"ghPushedAt":"0001-01-01T00:00:00Z"}}',
    );
    expect(data!.repo).toBeUndefined();
  });
});

describe("repoNote", () => {
  const now = Date.parse("2026-12-26T00:00:00Z");
  const ago = (days: number) => ({ pushedAt: now - days * 86_400_000, archived: false });

  test.each([
    [0, "today", false],
    [3, "3d", false],
    [90, "3mo", false],
    [800, "2y", true],
  ])("%s days -> %s", (days, text, stale) => {
    expect(repoNote(ago(days), now)).toEqual({ text, stale });
  });

  test("archived beats the age", () => {
    expect(repoNote({ ...ago(1), archived: true }, now)).toEqual({ text: "archived", stale: true });
  });
});

describe("slugFromHref", () => {
  test.each([
    ["/software/sencho/about/", "sencho"],
    ["/software/arcane--docker-management-ui/about/", "arcane--docker-management-ui"],
    ["/software/vlc-media-player/", "vlc-media-player"],
    ["/browse/all/?category=ai-tools", null],
    [null, null],
  ])("%s -> %s", (href, expected) => {
    expect(slugFromHref(href)).toBe(expected);
  });
});

describe("parseLikes", () => {
  test.each([
    ["486 likes", 486],
    ["1 like", 1],
    ["1,204 likes", 1204],
    ["Like Sencho", 0],
    [null, 0],
  ])("%s -> %s", (text, expected) => {
    expect(parseLikes(text)).toBe(expected);
  });
});

describe("matchesFilter", () => {
  const card: CardData = {
    title: "Sencho",
    description: "Self-hosted Docker Compose management platform.",
    likes: 6,
    links: [{ name: "GitHub", url: "https://github.com/x", type: "Source" }],
  };

  test("an empty filter keeps everything", () => {
    expect(matchesFilter(card, EMPTY_FILTER)).toBe(true);
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
  });

  test("every search term must match, case-insensitively", () => {
    expect(matchesFilter(card, { ...EMPTY_FILTER, query: "docker sencho" })).toBe(true);
    expect(matchesFilter(card, { ...EMPTY_FILTER, query: "docker kubernetes" })).toBe(false);
  });

  test("a leading minus excludes, and a lone minus is ignored", () => {
    expect(matchesFilter(card, { ...EMPTY_FILTER, query: "docker -sencho" })).toBe(false);
    expect(matchesFilter(card, { ...EMPTY_FILTER, query: "docker -kubernetes -" })).toBe(true);
  });

  test("likes bounds are inclusive and an empty max means unbounded", () => {
    expect(matchesFilter(card, { ...EMPTY_FILTER, minLikes: 6 })).toBe(true);
    expect(matchesFilter(card, { ...EMPTY_FILTER, minLikes: 7 })).toBe(false);
    expect(matchesFilter(card, { ...EMPTY_FILTER, maxLikes: 6 })).toBe(true);
    expect(matchesFilter(card, { ...EMPTY_FILTER, maxLikes: 5 })).toBe(false);
    expect(matchesFilter({ ...card, likes: 99999 }, { ...EMPTY_FILTER, maxLikes: NaN })).toBe(true);
  });

  test("link toggles read the fetched links", () => {
    expect(matchesFilter(card, { ...EMPTY_FILTER, needsSource: true })).toBe(true);
    expect(matchesFilter(card, { ...EMPTY_FILTER, needsOfficial: true })).toBe(false);
  });

  test("cards whose links have not loaded yet stay visible", () => {
    const pending: CardData = { ...card, links: undefined };
    expect(matchesFilter(pending, { ...EMPTY_FILTER, needsOfficial: true })).toBe(true);
  });

  test("a card with no links at all fails the link toggles", () => {
    expect(matchesFilter({ ...card, links: [] }, { ...EMPTY_FILTER, needsSource: true })).toBe(
      false,
    );
  });
});

describe("facet chips", () => {
  test("lists the facets in the URL and skips pagination and sort", () => {
    expect(activeFacets("?category=ai-tools&platform=mac&sort=likes&p=3")).toEqual([
      { key: "category", value: "ai-tools", label: "Category" },
      { key: "platform", value: "mac", label: "Platform" },
    ]);
  });

  test("unknown facets fall back to their raw key rather than being hidden", () => {
    expect(activeFacets("?somethingNew=x")).toEqual([
      { key: "somethingNew", value: "x", label: "somethingNew" },
    ]);
  });

  test("removing a facet keeps the others and resets the page", () => {
    const url = "https://alternativeto.net/browse/all/?category=ai-tools&platform=mac&p=4";
    expect(urlWithoutFacet(url, "platform", "mac")).toBe(
      "https://alternativeto.net/browse/all/?category=ai-tools",
    );
  });

  test("removing one value of a repeated facet keeps the other", () => {
    const url = "https://alternativeto.net/browse/all/?platform=mac&platform=linux";
    expect(urlWithoutFacet(url, "platform", "mac")).toBe(
      "https://alternativeto.net/browse/all/?platform=linux",
    );
  });

  test("maps AlternativeTo specific facet keys like cost and license-opensource", () => {
    expect(activeFacets("?cost=free&license-opensource=opensource&page=2")).toEqual([
      { key: "cost", value: "free", label: "Cost" },
      { key: "license-opensource", value: "opensource", label: "Licensing" },
    ]);
  });

  test("removing a facet resets page query parameter as well as p", () => {
    const url = "https://alternativeto.net/browse/all/?cost=free&page=3";
    expect(urlWithoutFacet(url, "cost", "free")).toBe("https://alternativeto.net/browse/all/");
  });
});

describe("urlWithSort", () => {
  const base = "https://alternativeto.net/software/vlc-media-player/?platform=linux&p=3";

  test("sets the sort, keeps facets and returns to page 1", () => {
    expect(urlWithSort(base, "likes")).toBe(
      "https://alternativeto.net/software/vlc-media-player/?platform=linux&sort=likes",
    );
  });

  test("the default ranking has no parameter", () => {
    expect(urlWithSort(`${base}&sort=views`, "")).toBe(
      "https://alternativeto.net/software/vlc-media-player/?platform=linux",
    );
  });
});

describe("restoreFilter", () => {
  test("nothing stored, or junk, is the empty filter", () => {
    expect(restoreFilter(null)).toEqual(EMPTY_FILTER);
    expect(restoreFilter("{oops")).toEqual(EMPTY_FILTER);
    expect(restoreFilter('{"minLikes":"9","needsSource":1}')).toEqual(EMPTY_FILTER);
  });

  test("a saved filter round-trips, including the unbounded max", () => {
    const saved = { ...EMPTY_FILTER, query: "ai", minLikes: 5, needsSource: true };
    expect(restoreFilter(JSON.stringify(saved))).toEqual(saved);
  });
});
