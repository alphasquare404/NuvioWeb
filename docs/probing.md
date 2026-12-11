# Playback probing

Probing reads metadata from a media source so the player can assess codec and container compatibility. The deployment selects where that work runs with `PROBE_MODE`. Playback and probe preferences in the player are separate.

## Choose a mode

| Mode | Behaviour |
| --- | --- |
| `server` (default) | Uses an ffprobe endpoint. The Node preview uses `/api/probe`; standalone static hosting needs a reachable `PROBE_ENDPOINT`. |
| `client` | Runs ffprobe WASM in the browser against the source. The source must allow CORS and byte ranges. |
| `off` | Disables probing. Playback can still try the source, with less information for choosing a route. |

Set the mode in `.env` for Docker and recreate the containers. For the Node
preview, set it in `local.properties` or in the server process environment,
which takes precedence. Set `FFPROBE_PATH` on the Node host if you need a
specific ffprobe executable. For standalone static hosting, set the mode in
the build configuration or the public runtime configuration. Reload open
clients after applying the change. See [configuration files](environment.md#configuration-files).

Explicit modes take precedence over the legacy `PROBE_ENABLED` switch.
Use `off` to disable probing on new deployments. Invalid modes resolve to `off`.

## Browser requirements and limits

- Serve the full `dist` directory, including `assets/libs/ffprobe/`. Serve WASM
  as `application/wasm`. A custom CSP must allow same-origin workers,
  WebAssembly execution, and connections to media sources.
- The source and readable redirects must pass CORS and honour single byte ranges
  with HTTP 206. Expose `Content-Range` where possible. If it is hidden, the
  browser needs a readable HEAD response with the full `Content-Length` and
  exact partial lengths on ranged responses.
- Browser requests omit cookies. A signed URL still carries any credentials
  embedded in it. Client probing has no automatic server-probe fallback.
  `MEDIA_URL_HOST_RESOLVE_ENABLED` is a separate, opt-in setting that lets the
  host resolve supported addon links and can send the required source descriptor
  or credentials to that host. Leave it off to keep this resolution on-device.
- `PROBE_CLIENT_CONCURRENCY` defaults to one worker. Use `2` only where device
  memory and connection capacity allow it. The second worker starts after the
  first successful metadata result. The browser loads WASM on demand and limits
  the bytes read per probe. See the [ffprobe notice](ffprobe-wasm-NOTICE.txt).

## How results affect playback

Filename labels and filters use estimates. With filename routing enabled, a
filename and device estimate can guide an initial Direct or copy-remux attempt.
With it disabled, the player starts from its normal fallback order unless it
gets measured metadata. The selected-source player probes when configured to
always probe, when the filename is Unknown, or when an estimate suggests
transcoding. Transcoding requires measured metadata and an enabled, compatible
route. Already prepared manifests and connected media-server streams can skip
this selected-source probe.

Successful metadata can be reused when the app can establish a strong file
identity. Two releases of the same episode need their own result. Some failures
are remembered briefly to avoid repeating bounded reads. Unknown can indicate
missing evidence, an unavailable source, a range or CORS error, or an exhausted
probe budget. Try manual playback when a file has no conclusive result.

## Verify and troubleshoot

| Symptom | Check |
| --- | --- |
| Server probing unavailable | Check the configured endpoint and ffprobe on the host. For static hosting, verify that the endpoint is reachable from the browser. |
| Client probing fails on one source | In the browser Network panel, check CORS, redirects, HTTP 206, and response lengths. A server that serves the whole file in response to a range request cannot be used by this probe. |
| Client probing fails on every source | Check the WASM MIME type, CSP, and that the worker and WASM assets were deployed with the rest of `dist`. |
| Unknown or slow results on a device | Try one worker, check whether the same file has a successful result, and inspect whether the probe hit a timeout or byte limit. |

For temporary Node diagnostics, set `NUVIO_CLIENT_PROBE_DEBUG=1` in the server
process environment, restart, and reload. Look for `[ClientProbe]` events in
the in-app Console for queue timing, worker stages, and failure reasons. Unset
the flag afterward. Remove signed URLs and credentials from anything you share.
