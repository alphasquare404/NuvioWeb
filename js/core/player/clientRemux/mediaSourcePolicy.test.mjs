import assert from "node:assert/strict";
import test from "node:test";
import { classicRemuxMediaSource } from "./mediaSourcePolicy.mjs";

const safari =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.3 Safari/605.1.15";
const MediaSource = { isTypeSupported: () => true };

const scope = {
  location: { hostname: "nuviotest.alphasquare.my.id", search: "" },
  navigator: { userAgent: safari, maxTouchPoints: 0 },
  ManagedMediaSource: {},
  MediaSource
};

test("classic MSE is preferred for copy remux on the preview hostname", () => {
  assert.equal(classicRemuxMediaSource({ scope }), MediaSource);
  assert.equal(classicRemuxMediaSource({ scope, transcode: "audio" }), null);
  assert.equal(classicRemuxMediaSource({ scope, transcode: true }), null);
  assert.equal(classicRemuxMediaSource({ scope: { ...scope, MediaSource: undefined } }), null);
  assert.equal(
    classicRemuxMediaSource({
      scope: {
        ...scope,
        location: { hostname: "nuvio.alphasquare.my.id", search: "?remuxBuffer=60" }
      }
    }),
    null
  );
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

test("iPad standalone and desktop-style iPad user agents can activate preview without a query", () => {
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
