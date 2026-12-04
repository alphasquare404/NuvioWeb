import assert from "node:assert/strict";
import test from "node:test";
import { classicRemuxMediaSource } from "./mediaSourcePolicy.mjs";

const safari =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.3 Safari/605.1.15";
const MediaSource = { isTypeSupported: () => true };

const scope = {
  navigator: { userAgent: safari, maxTouchPoints: 0 },
  ManagedMediaSource: {},
  MediaSource
};

test("classic MSE is preferred for Safari copy remux on any hostname", () => {
  const hosts = ["nuviotest.alphasquare.my.id", "nuvio.alphasquare.my.id", "watch.example.com"];
  for (const hostname of hosts) {
    assert.equal(
      classicRemuxMediaSource({ scope: { ...scope, location: { hostname } } }),
      MediaSource,
      hostname
    );
  }
});

test("classic MSE preference requires Safari support and copy remux", () => {
  assert.equal(classicRemuxMediaSource({ scope, transcode: "audio" }), null);
  assert.equal(classicRemuxMediaSource({ scope, transcode: true }), null);
  assert.equal(classicRemuxMediaSource({ scope: { ...scope, MediaSource: undefined } }), null);
  assert.equal(
    classicRemuxMediaSource({
      scope: {
        ...scope,
        navigator: { userAgent: safari.replace("Version/26.6.3", "Chrome/159.0.0.0") }
      }
    }),
    null
  );
});

test("classic MSE is preferred for installed iPad apps with mobile and desktop user agents", () => {
  for (const userAgent of [
    "Mozilla/5.0 (iPad; CPU OS 26_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    safari
  ]) {
    assert.equal(
      classicRemuxMediaSource({
        scope: { ...scope, navigator: { userAgent, standalone: true, maxTouchPoints: 5 } }
      }),
      MediaSource
    );
  }
});
