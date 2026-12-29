import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StageHero } from "../src/components/stage/StageHero";
import {
  balancedLines,
  busiestMoment,
  condensedWidth,
  headlineCover,
  headlineNote,
  headlinePhrase,
  largeCoverUrl,
  longestWord,
  topAlbumBy,
} from "../src/lib/headline";
import { getMockOverview, MOCK_DATA } from "../src/lib/mock/overview-data";
import { presetRange, type RangeSelection } from "../src/lib/range";

const TODAY = "2026-12-29"; // a Tuesday; weeks start on Sunday
const window = (from: string, to: string): RangeSelection => ({ kind: "window", from, to });
const lead = (sel: RangeSelection) => headlinePhrase(sel, TODAY).lead;

test("the headline names the period the way people say it", () => {
  assert.equal(lead(presetRange("all")), "It always comes back to");
  assert.equal(lead(window("2026-12-29", "2026-12-29")), "Today sounds like");
  assert.equal(lead(window("2026-12-28", "2026-12-28")), "Yesterday sounded like");
  assert.equal(lead(window("2026-03-05", "2026-03-05")), "Mar 5 sounded like");
  assert.equal(lead(window("2024-03-05", "2024-03-05")), "Mar 5, 2024 sounded like");
  assert.equal(lead(window("2026-12-27", "2027-01-02")), "This week sounds like");
  assert.equal(lead(window("2026-12-20", "2026-12-26")), "Last week sounded like");
  assert.equal(lead(window("2026-11-01", "2026-11-07")), "That week sounded like");
  assert.equal(lead(window("2026-12-01", "2026-12-31")), "This month sounds like");
  assert.equal(lead(window("2026-11-01", "2026-11-30")), "November sounded like");
  assert.equal(lead(window("2025-11-01", "2025-11-30")), "November 2025 sounded like");
  assert.equal(lead(window("2026-01-01", "2026-12-31")), "This year sounds like");
  assert.equal(lead(window("2025-01-01", "2025-12-31")), "2025 sounded like");
  assert.equal(lead(window("2026-12-10", "2026-12-30")), "These days sound like");
  assert.equal(lead(window("2026-02-10", "2026-04-02")), "Those days sounded like");
});

test("a period without plays still reads as a sentence", () => {
  const quiet = (sel: RangeSelection) => `Nothing played ${headlinePhrase(sel, TODAY).quiet}.`;
  assert.equal(quiet(window("2026-12-27", "2027-01-02")), "Nothing played this week.");
  assert.equal(quiet(window("2025-11-01", "2025-11-30")), "Nothing played in November 2025.");
  assert.equal(quiet(window("2026-03-05", "2026-03-05")), "Nothing played on Mar 5.");
  assert.equal(quiet(presetRange("all")), "Nothing played yet.");
});

test("a failed load names the period instead of claiming nothing was played", () => {
  const failed = (sel: RangeSelection) => `Couldn't load ${headlinePhrase(sel, TODAY).period}.`;
  assert.equal(failed(window("2026-12-29", "2026-12-29")), "Couldn't load today.");
  assert.equal(failed(window("2026-03-05", "2026-03-05")), "Couldn't load Mar 5.");
  assert.equal(failed(window("2026-12-27", "2027-01-02")), "Couldn't load this week.");
  assert.equal(failed(window("2025-11-01", "2025-11-30")), "Couldn't load November 2025.");
  assert.equal(failed(window("2025-01-01", "2025-12-31")), "Couldn't load 2025.");
  assert.equal(failed(window("2026-02-10", "2026-04-02")), "Couldn't load those days.");
  assert.equal(failed(presetRange("all")), "Couldn't load the full history.");

  const render = (props: Partial<React.ComponentProps<typeof StageHero>>) =>
    renderToStaticMarkup(
      React.createElement(StageHero, {
        range: window("2026-12-01", "2026-12-31"),
        todayKey: TODAY,
        timeZone: "UTC",
        granularity: "day",
        topTracks: [],
        topArtists: [],
        topAlbums: [],
        activityCadence: [],
        onOpenRecap: () => {},
        onOpenProfile: () => {},
        ...props,
      }),
    );
  const broken = render({ hasFailed: true, onRetry: () => {} });
  assert.match(broken, /role="alert"/);
  // Each line of the headline is its own span, so compare the words without the tags
  assert.match(broken.replace(/<[^>]+>/g, ""), /^Couldn&#x27;t load this month\./);
  assert.match(broken, /Try again/);
  assert.doesNotMatch(broken, /Nothing played/);
  assert.match(render({ hasFailed: true, isRetrying: true, onRetry: () => {} }), /disabled=""[^>]*>Trying again/);

  const quiet = render({});
  assert.match(quiet, /Nothing played/);
  assert.doesNotMatch(quiet, /Try again|role="alert"/);
});

test("busiestMoment adds six-hour blocks up to days, in the listener's time zone", () => {
  const buckets = [
    { startTime: "2026-12-27T00:00:00.000Z", count: 9 },
    { startTime: "2026-12-28T06:00:00.000Z", count: 6 },
    { startTime: "2026-12-28T18:00:00.000Z", count: 7 },
  ];
  assert.deepEqual(busiestMoment(buckets, "block6h", "UTC"), { label: "Busiest day", value: "Monday" });
  // The Sunday block is still Saturday evening in New York
  assert.deepEqual(busiestMoment(buckets.slice(0, 1), "block6h", "America/New_York"), {
    label: "Busiest day",
    value: "Saturday",
  });
  assert.deepEqual(busiestMoment([{ startTime: "2026-12-28T00:00:00.000Z", count: 2 }], "hour", "UTC"), {
    label: "Busiest hour",
    value: "12 am",
  });
  assert.deepEqual(busiestMoment([{ startTime: "2026-03-01T00:00:00.000Z", count: 2 }], "month", "UTC"), {
    label: "Busiest month",
    value: "March",
  });
  assert.equal(busiestMoment([{ startTime: "2026-12-28T00:00:00.000Z", count: 0 }], "hour", "UTC"), null);
  assert.equal(busiestMoment([], "day", "UTC"), null);
});

test("covers are asked for in 640px, and only for addresses that carry a size", () => {
  const small = "https://i.scdn.co/image/ab67616d00001e02de3c04b5fc750b68899b20a9";
  assert.equal(largeCoverUrl(small), "https://i.scdn.co/image/ab67616d0000b273de3c04b5fc750b68899b20a9");
  assert.equal(largeCoverUrl(largeCoverUrl(small)), largeCoverUrl(small));
  assert.equal(largeCoverUrl("https://example.com/cover.jpg"), "https://example.com/cover.jpg");
});

const sample = MOCK_DATA.overview["1w"];
const [artist] = sample.topArtists;

test("the cover is the top artist's own, or the top song's when theirs is missing", () => {
  const own = sample.topTracks.find((t) => t.artist === artist.name && t.albumImageUrl);
  assert.ok(own);
  const reversed = [...sample.topTracks].reverse();
  assert.equal(headlineCover(artist, reversed)?.album, own.album);

  const others = sample.topTracks.filter((t) => t.artist !== artist.name);
  assert.equal(headlineCover(artist, others)?.album, others.find((t) => t.albumImageUrl)?.album);
  assert.equal(headlineCover(artist, sample.topTracks.map((t) => ({ ...t, albumImageUrl: undefined }))), null);
  assert.equal(headlineCover(undefined, []), null);
});

test("the note names the artist only when it is not the one in the headline", () => {
  const track = { ...sample.topTracks[0], name: "Weird Fishes", artist: artist.name, artistId: artist.id, artistKey: artist.key, plays: 1 };
  assert.equal(headlineNote(artist, track), "Weird Fishes leads with 1 play.");
  assert.equal(
    headlineNote(artist, { ...track, name: "Alright", artist: "Kendrick Lamar", artistId: "x", artistKey: "x", plays: 1500 }),
    "Alright by Kendrick Lamar is the top song, with 1,500 plays.",
  );
  assert.equal(headlineNote(artist, undefined), null);
});

test("the top album belongs to the top artist when there is one", () => {
  const albums = [...sample.topAlbums].sort((a, b) => Number(a.artist === artist.name) - Number(b.artist === artist.name));
  assert.equal(topAlbumBy(artist, albums)?.artist, artist.name);
  assert.equal(topAlbumBy(undefined, albums), albums[0]);
  assert.equal(topAlbumBy(artist, []), undefined);
});

test("names are measured so they can be set as large as they fit", () => {
  assert.deepEqual(balancedLines("Radiohead"), ["Radiohead"]);
  assert.deepEqual(balancedLines("King Gizzard & The Lizard Wizard"), ["King Gizzard &", "The Lizard Wizard"]);

  assert.ok(condensedWidth("MMMM") > condensedWidth("IIII") * 2);
  assert.equal(condensedWidth("Beyoncé"), condensedWidth("BEYONCE"));
  assert.equal(condensedWidth("宇多田"), 3);

  assert.equal(longestWord("Florence + The Machine."), 8);
  assert.equal(longestWord("宇多田ヒカル."), 13, "six wide characters and the full stop stay on one line");
  assert.equal(longestWord("ゲスの極み乙女と仲間たち."), 13, "longer names in wide scripts may break");
  assert.equal(longestWord(""), 1);
});

function hero(props: Partial<React.ComponentProps<typeof StageHero>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(StageHero, {
      range: window("2026-12-27", "2027-01-02"),
      todayKey: TODAY,
      timeZone: "UTC",
      granularity: "block6h",
      topTracks: sample.topTracks,
      topArtists: sample.topArtists,
      topAlbums: sample.topAlbums,
      activityCadence: sample.activityCadence,
      onOpenRecap: () => {},
      onOpenProfile: () => {},
      ...props,
    }),
  );
}
const plainText = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

test("StageHero reads as one sentence and leads to the recap and the artist", () => {
  const markup = hero();
  const title = plainText(markup.match(/<h2[^>]*>(.*?)<\/h2>/)?.[1] ?? "");
  assert.equal(title, `This week sounds like ${artist.name}.`);
  assert.match(markup, /<button[^>]*>Open the recap/);
  assert.ok(plainText(markup).includes(`See ${artist.name}`));
  // The picture repeats what the words say, so screen readers skip it
  assert.match(markup, /class="hero-subject[^"]*"[^>]*aria-hidden="true"/);
});

test("StageHero without plays has no buttons to nowhere, and none while loading", () => {
  const empty = hero({ topTracks: [], topArtists: [], topAlbums: [], activityCadence: [] });
  assert.equal(plainText(empty), "Nothing played this week.");
  assert.doesNotMatch(empty, /<button/);

  const loading = hero({ topTracks: [], topArtists: [], topAlbums: [], isLoading: true });
  assert.match(loading, /aria-busy="true"/);
  assert.equal(plainText(loading), "");
  assert.match(loading, /record-bone/);
});

test("sample data fits the length of the period on screen", () => {
  const now = new Date("2026-12-29T12:00:00Z");
  const minutes = (from: string, to: string) =>
    Number(getMockOverview(window(from, to), "UTC", now).metrics[0].replace(/,/g, ""));
  const day = minutes("2026-12-28", "2026-12-28");
  const week = minutes("2026-12-20", "2026-12-26");
  const month = minutes("2026-11-01", "2026-11-30");
  const year = minutes("2025-01-01", "2025-12-31");
  assert.ok(day < week && week < month && month < year, `${day} < ${week} < ${month} < ${year}`);
});

test("sample songs never have more plays than their artist or album", () => {
  const problems: string[] = [];
  for (const [key, data] of Object.entries(MOCK_DATA.overview)) {
    for (const track of data.topTracks) {
      const by = data.topArtists.find((a) => a.name === track.artist);
      const on = data.topAlbums.find((a) => a.name === track.album && a.artist === track.artist);
      if (by && track.plays > by.count) problems.push(`${key}: ${track.name} ${track.plays} > ${by.name} ${by.count}`);
      if (on && track.plays > on.count) problems.push(`${key}: ${track.name} ${track.plays} > ${on.name} ${on.count}`);
    }
  }
  assert.deepEqual(problems, []);
});
