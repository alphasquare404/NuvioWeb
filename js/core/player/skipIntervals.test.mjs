import test from "node:test";
import assert from "node:assert/strict";
import {
  bestAnimeSkipIntervals,
  chapterTitleToSkipType,
  findActiveSkipInterval,
  mapAniSkipPayload,
  mapChaptersToSkipIntervals,
  mapIntroDbSegmentsToSkipIntervals,
  animeSkipTimestampsToIntervals,
  mergeSkipIntervalsByPriority,
  segmentCategory,
  skipIntervalAutoSkipCategory
} from "./skipIntervals.js";

test("every provider's type lands in one category, and post-credits is not a skip category", () => {
  assert.equal(segmentCategory("intro"), "opening");
  assert.equal(segmentCategory("op"), "opening");
  assert.equal(segmentCategory("mixed-op"), "opening");
  assert.equal(segmentCategory("outro"), "ending");
  assert.equal(segmentCategory("ed"), "ending");
  assert.equal(segmentCategory("ending"), "ending");
  assert.equal(segmentCategory("movie-credits"), "ending");
  assert.equal(segmentCategory("recap"), "recap");
  assert.equal(segmentCategory("post-credits"), "post-credits");
  assert.equal(segmentCategory("chapter-01"), null);
  assert.equal(skipIntervalAutoSkipCategory({ type: "op" }), "intro");
  assert.equal(skipIntervalAutoSkipCategory({ type: "recap" }), "recap");
  assert.equal(skipIntervalAutoSkipCategory({ type: "ed" }), "outro");
  assert.equal(skipIntervalAutoSkipCategory({ type: "post-credits" }), null);
});

test("IntroDB episodes keep their three segments and skip unusable values", () => {
  const intervals = mapIntroDbSegmentsToSkipIntervals({
    intro: { start_sec: 343, end_sec: 438 },
    recap: { start_sec: 10, end_sec: 40 },
    outro: { start_sec: 100, end_sec: 100 }
  });
  assert.deepEqual(intervals, [
    { startTime: 10, endTime: 40, type: "recap", provider: "introdb" },
    { startTime: 343, endTime: 438, type: "intro", provider: "introdb" }
  ]);
});

test("IntroDB movie credits are trimmed where the post-credits scene starts", () => {
  const intervals = mapIntroDbSegmentsToSkipIntervals(
    {
      outro: { start_sec: 5000, end_sec: 5600 },
      post_credits: { start_sec: 5400, end_sec: 5480 }
    },
    { isMovie: true }
  );
  assert.deepEqual(intervals, [
    { startTime: 5000, endTime: 5400, type: "movie-credits", provider: "introdb" },
    { startTime: 5400, endTime: 5480, type: "post-credits", provider: "introdb" }
  ]);
});

test("AniSkip's own end times are used as they arrive, unknown types included", () => {
  const intervals = mapAniSkipPayload({
    found: true,
    results: [
      { skipType: "op", interval: { startTime: 28.783, endTime: 118.783 } },
      { skipType: "ed", interval: { startTime: 1387.996, endTime: 1500 } },
      { skipType: "unknown", interval: { startTime: 0, endTime: 5 } }
    ]
  });
  assert.deepEqual(intervals, [
    { startTime: 0, endTime: 5, type: "unknown", provider: "aniskip" },
    { startTime: 28.783, endTime: 118.783, type: "op", provider: "aniskip" },
    { startTime: 1387.996, endTime: 1500, type: "ed", provider: "aniskip" }
  ]);
  // A type with no category is kept with its source but can never win a merge.
  assert.deepEqual(mergeSkipIntervalsByPriority([intervals]), [
    { startTime: 28.783, endTime: 118.783, type: "op", provider: "aniskip" },
    { startTime: 1387.996, endTime: 1500, type: "ed", provider: "aniskip" }
  ]);
  assert.deepEqual(mapAniSkipPayload({ found: false, results: [] }), []);
});

test("Anime-Skip timestamps become intervals and only an ending may stay open", () => {
  const intervals = animeSkipTimestampsToIntervals(
    [
      { at: 30, type: { name: "Intro" } },
      { at: 120, type: { name: "Recap" } },
      { at: 1370, type: { name: "Credits" } }
    ],
    1400
  );
  assert.deepEqual(intervals, [
    { startTime: 30, endTime: 120, type: "op", provider: "animeskip" },
    { startTime: 120, endTime: 1370, type: "recap", provider: "animeskip" },
    { startTime: 1370, endTime: 1400, type: "ed", provider: "animeskip" }
  ]);
  // An open intro with nothing after it would swallow the episode, so it is dropped.
  assert.deepEqual(animeSkipTimestampsToIntervals([{ at: 10, type: { name: "Intro" } }], 1400), []);
  // An open ending in the first half is not an ending either.
  assert.deepEqual(
    animeSkipTimestampsToIntervals([{ at: 10, type: { name: "Credits" } }], 1400),
    []
  );
  // Without a duration there is nothing to close an open ending with, so it stays open.
  const open = animeSkipTimestampsToIntervals([{ at: 1370, type: { name: "Credits" } }]);
  assert.equal(open[0].endTime, Number.MAX_SAFE_INTEGER);
});

test("the community entry covering more categories wins", () => {
  const best = bestAnimeSkipIntervals([
    {
      baseDuration: 1400,
      timestamps: [{ at: 1370, type: { name: "Credits" } }]
    },
    {
      baseDuration: 1400,
      timestamps: [
        { at: 30, type: { name: "Intro" } },
        { at: 1370, type: { name: "Credits" } }
      ]
    }
  ]);
  assert.deepEqual(
    best.map(({ type }) => type),
    ["op", "ed"]
  );
});

test("priority decides per category, so a curated source is not diluted", () => {
  const introdb = [{ startTime: 10, endTime: 40, type: "intro", provider: "introdb" }];
  const chapter = [
    { startTime: 5, endTime: 45, type: "intro", provider: "chapter" },
    { startTime: 1300, endTime: 1400, type: "outro", provider: "chapter" }
  ];
  const aniskip = [
    { startTime: 12, endTime: 50, type: "op", provider: "aniskip" },
    { startTime: 100, endTime: 130, type: "recap", provider: "aniskip" }
  ];
  const merged = mergeSkipIntervalsByPriority([introdb, chapter, aniskip]);
  assert.deepEqual(merged, [
    { startTime: 10, endTime: 40, type: "intro", provider: "introdb" },
    { startTime: 100, endTime: 130, type: "recap", provider: "aniskip" },
    { startTime: 1300, endTime: 1400, type: "outro", provider: "chapter" }
  ]);
});

test("chapter titles are mapped only when they name a known segment", () => {
  assert.equal(chapterTitleToSkipType("Opening"), "intro");
  assert.equal(chapterTitleToSkipType("OP 1"), "intro");
  assert.equal(chapterTitleToSkipType("Intro"), "intro");
  assert.equal(chapterTitleToSkipType("Recap"), "recap");
  assert.equal(chapterTitleToSkipType("Previously On"), "recap");
  assert.equal(chapterTitleToSkipType("Ending"), "outro");
  assert.equal(chapterTitleToSkipType("ED 2"), "outro");
  assert.equal(chapterTitleToSkipType("End Credits"), "outro");
  assert.equal(chapterTitleToSkipType("Post-Credits Scene"), "post-credits");
  assert.equal(chapterTitleToSkipType("Chapter 01"), null);
  assert.equal(chapterTitleToSkipType("Preview"), null);
  assert.equal(chapterTitleToSkipType(""), null);
});

test("a chapter is a skip target only when its title and position agree", () => {
  const durationSeconds = 1400;
  const chapters = [
    { startTime: 0, endTime: 30, title: "Opening Credits" },
    { startTime: 30, endTime: 60, title: "Chapter 01" },
    { startTime: 1300, endTime: 1380, title: "Ending" },
    { startTime: 1380, endTime: 1400, title: "End Credits" }
  ];
  assert.deepEqual(mapChaptersToSkipIntervals(chapters, { durationSeconds }), [
    { startTime: 0, endTime: 30, title: "Opening Credits", type: "intro", provider: "chapter" },
    { startTime: 1300, endTime: 1380, title: "Ending", type: "outro", provider: "chapter" },
    { startTime: 1380, endTime: 1400, title: "End Credits", type: "outro", provider: "chapter" }
  ]);
  // A chapter titled "Ending" in the first half is a scene name, not the ending.
  assert.deepEqual(
    mapChaptersToSkipIntervals([{ startTime: 30, endTime: 60, title: "Ending" }], {
      durationSeconds
    }),
    []
  );
  // Films get credits and the scene after them, which is a destination, not a skip.
  assert.deepEqual(
    mapChaptersToSkipIntervals(
      [
        { startTime: 5000, endTime: 5400, title: "Credits" },
        { startTime: 5400, endTime: 5480, title: "Post-Credits" }
      ],
      { durationSeconds: 5600, isMovie: true }
    ),
    [
      {
        startTime: 5000,
        endTime: 5400,
        title: "Credits",
        type: "movie-credits",
        provider: "chapter"
      },
      {
        startTime: 5400,
        endTime: 5480,
        title: "Post-Credits",
        type: "post-credits",
        provider: "chapter"
      }
    ]
  );
});

test("the active interval never becomes a post-credits scene", () => {
  const intervals = [
    { startTime: 100, endTime: 130, type: "recap", provider: "aniskip" },
    { startTime: 5400, endTime: 5480, type: "post-credits", provider: "introdb" }
  ];
  assert.equal(findActiveSkipInterval(intervals, 110)?.type, "recap");
  assert.equal(findActiveSkipInterval(intervals, 5405), null);
});
