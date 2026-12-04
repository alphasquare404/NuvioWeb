import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { retainAdaptiveSourceHistory } from "./adaptiveSourceHistory.mjs";

class MediaEvents extends EventEmitter {
  on(name, callback) {
    super.on(name, callback);
    return () => super.off(name, callback);
  }
}

class Source extends MediaEvents {
  refs = 0;

  ref() {
    this.refs++;
    return { free: () => this.refs-- };
  }
}

test("adaptive Decode keeps recent compressed media sources available for a rewind", () => {
  const input = new MediaEvents();
  const controller = new AbortController();
  const history = retainAdaptiveSourceHistory(input, controller.signal);
  const video = new Source();
  const audio = new Source();

  history.update(20);
  input.emit("source", { source: video, isRoot: false });
  input.emit("source", { source: audio, isRoot: false });
  history.update(50);
  assert.equal(video.refs, 1);
  assert.equal(audio.refs, 1);

  video.emit("read");
  history.update(57);
  assert.equal(audio.refs, 0);
  assert.equal(video.refs, 1);
  controller.abort();
  assert.equal(video.refs, 0);
  assert.equal(input.listenerCount("source"), 0);
});
