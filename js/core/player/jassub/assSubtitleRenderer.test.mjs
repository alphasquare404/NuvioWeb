import assert from "node:assert/strict";
import test from "node:test";
import { AssSubtitleRenderer } from "./assSubtitleRenderer.js";

function fakeInstance() {
  const calls = [];
  const instance = {
    calls,
    ready: Promise.resolve(),
    renderer: {
      addFonts: async (fonts) => {
        calls.push(["addFonts", fonts]);
      },
      freeTrack: async () => {
        calls.push(["freeTrack"]);
      },
      setTrack: async (content) => {
        calls.push(["setTrack", content]);
      }
    },
    manualRender: async (data) => {
      calls.push(["manualRender", data]);
    },
    destroy: async () => {
      calls.push(["destroy"]);
    }
  };
  return instance;
}

test("a script swap adds newly delivered fonts before replacing the libass track", async () => {
  const renderer = new AssSubtitleRenderer({ canvas: {} });
  const instance = fakeInstance();
  renderer.instance = instance;
  renderer.appliedContent = "old script";
  const font = Uint8Array.of(1, 2, 3);
  await renderer.show({ content: "new script", fonts: [font] });
  assert.equal(renderer.appliedContent, "new script");
  assert.deepEqual(
    instance.calls.slice(0, 3).map(([name]) => name),
    ["addFonts", "freeTrack", "setTrack"]
  );
  assert.equal(instance.calls[0][1][0], font);
  assert.equal(instance.calls[2][1], "new script");
});

test("a rejected font attachment never blocks the script swap", async () => {
  const renderer = new AssSubtitleRenderer({ canvas: {} });
  const instance = fakeInstance();
  instance.renderer.addFonts = async () => {
    throw Error("bad font");
  };
  renderer.instance = instance;
  renderer.appliedContent = "old";
  await renderer.show({ content: "new", fonts: [Uint8Array.of(1)] });
  assert.equal(renderer.appliedContent, "new");
  assert.deepEqual(
    instance.calls.map(([name]) => name),
    ["freeTrack", "setTrack"]
  );
});

test("the renderer serializes overlapping show calls and applies only the latest script", async () => {
  const renderer = new AssSubtitleRenderer({ canvas: {} });
  const instance = fakeInstance();
  renderer.instance = instance;
  renderer.appliedContent = "old";
  const first = renderer.show({ content: "intermediate" });
  const second = renderer.show({ content: "final" });
  await Promise.all([first, second]);
  const applied = instance.calls.filter(([name]) => name === "setTrack").map(([, value]) => value);
  assert.equal(applied.at(-1), "final");
  assert.ok(applied.includes("intermediate"));
});

test("rendering passes media time and the current picture size to libass", async () => {
  const renderer = new AssSubtitleRenderer({ canvas: {}, videoWidth: 1920, videoHeight: 1080 });
  const instance = fakeInstance();
  renderer.instance = instance;
  renderer.appliedContent = "script";
  await renderer.renderAt(97.25, { width: 640, height: 360 });
  const call = instance.calls.find(([name]) => name === "manualRender");
  assert.equal(call[1].mediaTime, 97.25);
  assert.equal(call[1].width, 640);
  assert.equal(call[1].height, 360);
});
