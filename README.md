<div align="center">

  <img src="assets/brand/app_logo_wordmark.png" alt="NuvioWeb" width="300" />
  <br />
  <br />

[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![License][license-shield]][license-url]

  <p>
    An independent community fork of Nuvio for browser and PWA playback.
    <br />
    Desktop • Mobile • Tablet • Offline-capable PWA
  </p>

</div>

## About

NuvioWeb is an independent, GPL-3.0-licensed community fork of Nuvio, maintained by alphasquare.

It provides a client-side playback interface with support for the Stremio addon ecosystem, enabling content discovery and source resolution through user-installed extensions.

NuvioWeb is based on the original Nuvio project and preserves credit and attribution to its upstream maintainers and main repository.

## Development

Use Node.js 22 (the version used by CI) and npm.

1. Run `git clone https://github.com/alphasquare404/NuvioWeb.git`, enter the `NuvioWeb` directory, and run `npm ci`. To work on the next update, switch to `development` before installing.
2. Copy `local.example.properties` to `local.properties`. For hosted sign-in, copy the default backend URL and public anon key from `.env.example`. For your own backend, use its URL and publishable key. See the [environment guide](docs/environment.md).
3. Build and start the Node preview.

   ```bash
   npm run build
   npm run serve
   ```

Open `http://localhost:4173`. The preview listens on all network interfaces by default. Set `HOST=127.0.0.1` in the server process environment for access from this machine only, or set `PORT` to change the port. See [Contributing](CONTRIBUTING.md) for validation and pull requests.

## Self-host with Docker

### Quick deploy

On an AMD64 Linux host with Docker Compose and `curl`, download the published configuration into a dedicated directory.

```bash
mkdir -p nuvioweb
cd nuvioweb

curl -fsSL \
  https://raw.githubusercontent.com/alphasquare404/NuvioWeb/web/docker-compose.yml \
  -o docker-compose.yml
curl -fsSL \
  https://raw.githubusercontent.com/alphasquare404/NuvioWeb/web/.env.example \
  -o .env

docker compose pull
docker compose up -d
docker compose ps
```

The template uses the hosted Nuvio backend. Open `http://SERVER_IP:4173` after the six services start. Set `NUVIO_PORT` in `.env` to change the host port. See the [environment guide](docs/environment.md) for compatible self-hosted backends and optional integrations.

### Release channels and updates

| Tag | Meaning |
| --- | --- |
| `stable` | Latest official release. The Compose default. |
| `nightly` | Most recent build published from `web`. |
| `latest` | Most recently published build from either channel. |
| `X.Y.Z` | A specific numbered release. |

To switch channels, set all six `image:` entries in `docker-compose.yml` to the same tag. Run `docker compose pull` and `docker compose up -d` to apply the selected channel. Use `docker compose logs -f nuvioweb` to follow frontend logs and `docker compose down` to stop the stack.

### HTTPS and playback configuration

Put a reverse proxy such as Nginx Proxy Manager, Caddy, or Traefik in front of host port `4173` for HTTPS. Use HTTPS for production PWA and Web Push features. For advanced setup, see [environment configuration](docs/environment.md), [playback probing](docs/probing.md), and [connecting Seerr](docs/seerr-cors.md).

## Project Structure

- `js/` contains app logic, UI screens, platform adapters, and player code.
- `css/` contains shared responsive styling.
- `assets/` contains icons, branding, and bundled assets.
- `docs/` contains documentation and static runtime helper pages.
- `scripts/` contains browser build, serving, and metadata tooling.
- `dist/` contains generated build output.

## Origins / Credits

This browser/PWA project builds on important community work:

- **tapframe/NuvioTV**
  The original project that shaped Nuvio's product direction.
  https://github.com/tapframe/NuvioTV

- **WhiteGiso/NuvioTV-WebOS**
  An early inspiration for this web codebase.
  https://github.com/WhiteGiso/NuvioTV-WebOS

NuvioWeb builds on that foundation for browsers and installed PWAs. It also
includes web/community work by WhiteGiso, edoedac0, and other contributors.

## Legal & DMCA

NuvioWeb functions solely as a client-side interface for browsing metadata and playing media provided by user-installed extensions and/or user-provided sources. It is intended for content the user owns or is otherwise authorized to access.

NuvioWeb is not affiliated with any third-party extensions, catalogs, sources, or content providers. It does not host, store, or distribute any media content.

For comprehensive legal information, including our full disclaimer, third-party extension policy, and DMCA/Copyright information, please visit our [Legal & Disclaimer Page](https://nuvioapp.space/legal).

## Built With

- JavaScript
- HTML
- CSS
- Node.js build tooling
- Stremio addon ecosystem

## Star History

<a href="https://star-history.dera.page/#alphasquare404/NuvioWeb&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://star-history.dera.page/svg?repos=alphasquare404/NuvioWeb&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://star-history.dera.page/svg?repos=alphasquare404/NuvioWeb&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://star-history.dera.page/svg?repos=alphasquare404/NuvioWeb&type=date&legend=top-left" />
 </picture>
</a>

<!-- MARKDOWN LINKS & IMAGES -->

[contributors-shield]: https://img.shields.io/github/contributors/alphasquare404/NuvioWeb.svg?style=for-the-badge
[contributors-url]: https://github.com/alphasquare404/NuvioWeb/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/alphasquare404/NuvioWeb.svg?style=for-the-badge
[forks-url]: https://github.com/alphasquare404/NuvioWeb/network/members
[stars-shield]: https://img.shields.io/github/stars/alphasquare404/NuvioWeb.svg?style=for-the-badge
[stars-url]: https://github.com/alphasquare404/NuvioWeb/stargazers
[issues-shield]: https://img.shields.io/github/issues/alphasquare404/NuvioWeb.svg?style=for-the-badge
[issues-url]: https://github.com/alphasquare404/NuvioWeb/issues
[license-shield]: https://img.shields.io/github/license/alphasquare404/NuvioWeb.svg?style=for-the-badge
[license-url]: https://github.com/alphasquare404/NuvioWeb/blob/web/LICENSE
