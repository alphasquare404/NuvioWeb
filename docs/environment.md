# Environment configuration

## Configuration files

| Setup          | File                                                                                                                               | Apply changes                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Docker Compose | Copy `.env.example` to `.env` beside `docker-compose.yml`. It includes hosted backend defaults.                                    | Run `docker compose up -d --force-recreate`.                                                                       |
| Node preview   | Copy `local.example.properties` to `local.properties` at the repository root. Set the backend URL and public anon key for sign-in. | Run `npm run build` again if settings were baked into the bundle, then restart the preview and reload the browser. |

Docker writes the browser-public allowlist to `nuvio.env.js` when the container
starts. Other values are scoped to the host or the service that consumes them.
Keep real `.env` and `local.properties` files out of Git. A value marked
browser-public can be read by anyone using the app.

## Self-hosting modes

### Frontend-only self-hosting (recommended)

Run the NuvioWeb containers yourself and keep the default Nuvio backend values
from `.env.example`:

```text
NuvioWeb self-host -> hosted Nuvio backend
```

This is the easiest setup. You do not need a Supabase project, a separate
Nuvio backend, or a newly generated Supabase anon key. The provided anon key is
a browser-public publishable client identifier, not a password, service-role
key, database password, or other private server secret.

Using this mode self-hosts the frontend only. Profile and account data use the
hosted Nuvio backend.

### Full self-hosting (advanced)

Run NuvioWeb plus an official compatible Nuvio backend. Replace these values in
`.env` with the values from that backend:

| Backend output    | NuvioWeb variable         |
| ----------------- | ------------------------- |
| `BACKEND_URL`     | `NUVIO_SUPABASE_URL`      |
| `PUBLISHABLE_KEY` | `NUVIO_SUPABASE_ANON_KEY` |

The official backend can provide these values with `./nuvio credentials`. Leave
`NUVIO_SUPABASE_FALLBACK_URL` empty unless you operate a fallback backend. A
compatible backend can expose its discovery document at
`<BACKEND_URL>/.well-known/nuvio`.

Do not create a random empty Supabase project: it is not a compatible Nuvio
backend.

## Variable reference

### Backend and web server

| Variable                      | Required | Visibility                | Default                                             | Purpose and empty behavior                                                                                                                                                                                                                                                                                          |
| ----------------------------- | -------- | ------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NUVIO_SUPABASE_URL`          | Yes      | Browser-public            | `https://api.nuvio.tv`                              | Hosted Nuvio backend URL. Keep the default for frontend-only deployment; replace it with `BACKEND_URL` for full self-hosting. Empty disables normal account/backend access.                                                                                                                                         |
| `NUVIO_SUPABASE_ANON_KEY`     | Yes      | Browser-public            | Hosted Nuvio publishable anon key in `.env.example` | Public client identifier for the backend. Keep the default for frontend-only deployment; replace it with `PUBLISHABLE_KEY` for full self-hosting. Empty prevents account sign-in. Never use a service-role key here.                                                                                                |
| `NUVIO_SUPABASE_FALLBACK_URL` | Optional | Browser-public            | `https://api-two.nuvioapp.space`                    | Fallback hosted backend URL. For full self-hosting, leave empty unless you run a fallback.                                                                                                                                                                                                                          |
| `NUVIO_PORT`                  | Optional | Host-only Compose setting | `4173`                                              | Host port mapped to Nginx. Change it when `4173` is unavailable.                                                                                                                                                                                                                                                    |
| `YOUTUBE_PROXY_URL`           | Optional | Browser-public            | `youtube-proxy.html`                                | Browser proxy helper path for YouTube-related playback. Empty disables that override.                                                                                                                                                                                                                               |
| `TV_LOGIN_WEB_BASE_URL`       | Optional | Browser-public            | Empty                                               | Address the television sign-in QR code points at. Empty uses the address the app is served from, which is correct unless the television build is served from somewhere the phone scanning the code cannot reach.                                                                                                    |
| `TMDB_API_KEY`                | Optional | Browser-public            | Empty                                               | Built-in TMDB key used as a fallback. A key entered in Settings by the person using the app always takes precedence, so this only covers anyone who has not set one. When this is set, TMDB starts enabled unless the user turns it off. Empty means every user supplies their own key and enables TMDB themselves. |

### Return-to-NuvioWeb notifications (optional)

This optional feature sends a notification after an external player reports
playback progress or completion. Tapping it returns the user to the installed
NuvioWeb PWA. It is a convenience only: external playback and external-return
progress/completion reporting continue to work when notifications are not
available.

| Variable                     | Required | Visibility      | Purpose and empty behavior                                                                                                                                                     |
| ---------------------------- | -------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NUVIO_WEB_PUSH_PUBLIC_KEY`  | Optional | Browser-public  | Public VAPID key used when a user enables return notifications. Empty leaves the feature unavailable.                                                                          |
| `NUVIO_WEB_PUSH_PRIVATE_KEY` | Optional | **Server-only** | Private VAPID key used only by `external-return-bridge` to send notifications. Never expose it to browser runtime configuration or logs. Empty leaves the feature unavailable. |
| `NUVIO_WEB_PUSH_SUBJECT`     | Optional | Server-only     | VAPID contact URI, such as `mailto:admin@example.com` or a suitable HTTPS URI. Empty leaves the feature unavailable.                                                           |

Generate a VAPID pair with `npx --yes web-push@3.6.7 generate-vapid-keys`.
Copy the two keys to the matching variables above and set the contact URI
separately. Use HTTPS in production. For local development, browsers can
treat localhost as a secure context.

When Push is unavailable or denied, external playback and progress reporting
continue. The manual or callback-based return to the installed PWA is still available.

### Return to NuvioWeb by Shortcuts Automation (optional, iPhone)

On iPhone or iPad, add NuvioWeb to the Home Screen. Create a Shortcut with an
**Open URL** action for `webapp://<your host>/` (iOS 16.4 or newer), then use
a Shortcuts Automation to run it when the external player closes.

`AUTOMATION_SHORTCUT_URL` is an optional, browser-public iCloud share link.
Set it only for a Shortcut published for this deployment's address. When empty,
NuvioWeb shows the URL and manual setup instructions.

### Optional integrations

See [Connect Seerr to NuvioWeb](seerr-cors.md) for browser sign-in and reverse proxy setup.

| Variable               | Required | Visibility      | Default                     | Purpose and empty behavior                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | -------- | --------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SIMKL_CLIENT_ID`      | Optional | Browser-public  | Empty                       | Enables Simkl integration when configured. Obtain the public client identifier from [Simkl API documentation](https://api.simkl.com/). Empty leaves Simkl unavailable.                                                                                                                                                                                                                |
| `SIMKL_APP_NAME`       | Optional | Browser-public  | `nuvio`                     | Display/application name passed to Simkl. Leave the default unless your Simkl registration requires another value.                                                                                                                                                                                                                                                                    |
| `PREMIUMIZE_CLIENT_ID` | Optional | Browser-public  | Empty                       | Enables Premiumize Device Code authentication. Register an OAuth client through [Premiumize API documentation](https://www.premiumize.me/api). Empty keeps Premiumize connection unavailable.                                                                                                                                                                                         |
| `TRAKT_CLIENT_ID`      | Optional | Browser-public  | Empty                       | Public Trakt application identifier for browser sign-in. Obtain it from the [Trakt application settings](https://app.trakt.tv/settings/apps). Empty keeps Trakt sign-in unavailable; it is the only value the bridge now requires.                                                                                                                                                    |
| `TRAKT_CLIENT_SECRET`  | Optional | **Server-only** | Empty                       | Private Trakt application credential, for applications that were issued one. It is passed only to `trakt-auth-bridge`, never written to `nuvio.env.js` or exposed to browser JavaScript. Trakt no longer issues a secret to applications that sign users in and treats it as deprecated for that purpose, so leaving it empty is now normal: the bridge sends it only when it exists. |
| `TRAKT_REDIRECT_URI`   | Optional | **Server-only** | `urn:ietf:wg:oauth:2.0:oob` | Redirect URI registered with Trakt; it must match the application configuration. Empty uses the Compose default. See [Trakt authentication](https://docs.trakt.tv/reference/auth).                                                                                                                                                                                                    |
| `MDBLIST_CLIENT_ID`    | Optional | **Server-only** | Empty                       | MDBList application identifier used only by `mdblist-bridge` for device authorization. Each browser user connects their own MDBList account; this is never a shared user token. Empty keeps MDBList sign-in unavailable.                                                                                                                                                              |

Use the visibility column for each setting. Keep provider credentials, access
and refresh tokens, service-role keys, database passwords, and signing keys
out of browser runtime configuration.

### Advanced browser-public endpoint overrides

These are optional endpoints used by the browser build. Leave them blank to use
the application defaults unless you intentionally operate compatible services.

| Variable                        | Default                    | Purpose and empty behavior                                                              |
| ------------------------------- | -------------------------- | --------------------------------------------------------------------------------------- |
| `INTRODB_API_URL`               | `https://api.introdb.app/` | Intro metadata API base URL. Empty uses the app default.                                |
| `IMDB_RATINGS_API_BASE_URL`     | Empty                      | Optional IMDb ratings endpoint override. Empty uses the app default behavior.           |
| `IMDB_TAPFRAME_API_BASE_URL`    | Empty                      | Optional legacy-compatible IMDb endpoint override. Empty uses the app default behavior. |
| `AVATAR_PUBLIC_BASE_URL`        | Empty                      | Optional public avatar endpoint override. Empty uses the app default behavior.          |
| `UNIQUE_CONTRIBUTIONS_BASE_URL` | Empty                      | Optional contributions endpoint override. Empty uses the app default behavior.          |
| `DONATIONS_BASE_URL`            | Empty                      | Optional donations API endpoint override. Empty uses the app default behavior.          |
| `DONATIONS_DONATE_URL`          | Empty                      | Optional donation-page URL override. Empty uses the app default behavior.               |
| `SPONSOR_NAMES`                 | Empty                      | Optional comma-separated sponsor names. Empty uses the built-in default.                |

## Remux and transcoding

| Setting                      | Options                                                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `REMUX_MODE`                 | `off`, `client`, or `server`. An unset mode keeps legacy endpoint-based selection. Node can enable its existing relay with `REMUX_ENABLED=true`. Docker server mode uses the configured endpoint and existing FFmpeg copy/HLS relay. |
| `TRANSCODE_MODE`             | `none`, `client`, or `server`. An unset mode preserves legacy server audio delivery if an endpoint is configured. Compose server mode requires `TRANSCODE_ENDPOINT`; Node preview uses its local bridge.                             |
| `REMUX_CLIENT_CACHE_MAX_MIB` | Client disk-cache cap, 128–2048 MiB (default 2048), subject to the browser's storage quota. Client remux caches source ranges and client transcode caches fMP4 output.                                                               |

Remux copies encoded audio and video into another container. Client remux
needs HTTPS or another secure context, Workers, compatible MediaSource support,
writable OPFS, and CORS-readable byte ranges. Embedded subtitle support on
this route is text-only. Server remux copies audio and video with FFmpeg;
actual codec, container, and device support determine whether it can play.

Transcoding encodes audio to AAC and can copy the video. Full video conversion
is opt-in and requires a successful probe showing a video incompatibility.
Client full conversion uses WebCodecs for H.264/AAC up to 4K where supported,
without upscaling. Server full conversion produces H.264/AAC HLS up to 1080p.
Configure server access mode, token, concurrency, cache, and
`TRANSCODE_TIMEOUT_MS` as needed. Enter a relay token in **Settings → Playback
→ Audio & Video → Transcode token**.

Client remux sends media requests directly to the source. Server probing and
optional host URL assistance are configured independently. For their privacy,
requirements, and troubleshooting, see [playback probing](probing.md).

## Offline download relay

Saving a file for offline playback means reading its bytes, and a browser only
allows that when the media host sends CORS headers. A source can therefore play
and still fail to download. Set `OFFLINE_DOWNLOAD_RELAY_ENABLED=true` to let
those downloads pass through your server. In Docker, recreate the containers
afterwards. The default is `false`.

- The browser always tries the media host first. The relay is used only when
  that request is blocked or fails.
- The whole file uses your server's bandwidth in both directions, and the
  server receives the media URL, including any signature in it. This traffic is
  not counted by `RELAY_MONTHLY_EGRESS_BYTES`.
- It requires a signed-in account and is limited to three transfers per account
  and eight in total.
- Only public HTTPS addresses on the default port are fetched. Local network
  and connected media-server addresses are never sent to the relay.
- Static hosting without the Node server or `debrid-api-bridge` has no relay. A
  custom reverse proxy must pass `/api/debrid/media/download` without buffering.

## FFmpeg server dependency

Node preview looks for FFmpeg in this order: `FFMPEG_PATH`, the optional
`ffmpeg-static` binary, then `ffmpeg` on `PATH`. An explicit path is
authoritative. If optional dependencies or install scripts were skipped,
install FFmpeg on the server or set `FFMPEG_PATH`. The Docker transcode bridge
ships FFmpeg already and resolves that path **inside the container**.

The Node preview and transcode bridge check FFmpeg capabilities at startup.
Missing capabilities result in HTTP 503 for affected jobs. For diagnosis, check
the bridge health response and whether the configured binary supports MP4/HLS,
HTTP/HTTPS, AAC, and libx264. Enable the required remux or transcode mode
separately.
