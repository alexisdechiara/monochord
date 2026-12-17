# Self-hosting Monochord

Monochord ships as a generic Docker image built by GitHub Actions after
the checks (types, lint, unit tests) pass on `main`:

```
ghcr.io/alexisdechiara/monochord:latest   # latest main
ghcr.io/alexisdechiara/monochord:sha-<commit>   # pinned build
```

Images are published for `linux/amd64` and `linux/arm64`. Nothing specific to
one deployment is baked in: your site URL, your ListenBrainz account and your
secrets are all read from environment variables when the container starts.

## 1. Environment variables

Every variable is optional. On the first visit, a setup wizard asks for
the owner's ListenBrainz token and saves the answers in
`DATA_DIR/instance.json`; variables always win over the wizard.
[`.env.example`](../.env.example) documents each one. A typical `.env`:

```env
# Public URL of your instance (no trailing slash)
SITE_URL=https://music.example.com

# Reserve the instance for your ListenBrainz account. Without it, the
# first person to finish the setup wizard becomes the owner.
OWNER_USERNAME=

# Data location inside the container: SQLite database, backups, settings (keep /data and mount a volume)
DATA_DIR=/data
```

| Variable | Description |
|---|---|
| `SITE_URL` | Public URL, used for metadata, sitemap and share links. |
| `OWNER_USERNAME` | ListenBrainz username the instance shows. Required with the MetaBrainz sign-in. |
| `LISTENBRAINZ_TOKEN` | Owner's ListenBrainz token (loves, deleting listens). Never sent to the browser. The wizard or the token sign-in can store it instead. |
| `AUTH_SECRET` | Session secret. Generated and stored in `DATA_DIR` when unset. |
| `AUTH_MUSICBRAINZ_ID` / `AUTH_MUSICBRAINZ_SECRET` | Optional "Sign in with MetaBrainz" (see below). Without them, the owner signs in by pasting their ListenBrainz token. |
| `AUTH_URL` | Public URL Auth.js uses for OAuth redirects (usually `SITE_URL`). |
| `TRUST_PROXY_HEADER` | Header that carries the visitor's IP for rate limiting: `x-forwarded-for` (default, rightmost entry), `x-real-ip` (only behind a proxy that overwrites it, like Traefik) or `none`. |
| `FANART_API_KEY` | fanart.tv key: artist photo and album cover fallback. |
| `DATA_DIR` | Data directory, default `/data`: `monochord.db` (SQLite), `backups/` (one copy a day, 7 kept), `instance.json`. |

### Optional: MetaBrainz sign-in

On <https://musicbrainz.org/account/applications>, register a web
application with the callback URL
`https://<your-domain>/api/auth/callback/musicbrainz`, then set
`AUTH_MUSICBRAINZ_ID`, `AUTH_MUSICBRAINZ_SECRET` and `OWNER_USERNAME`.

## 2. Run it

With Docker:

```sh
docker run -d --name monochord --restart unless-stopped \
  -p 127.0.0.1:3000:3000 --env-file .env -v monochord-data:/data \
  ghcr.io/alexisdechiara/monochord:latest
```

With Docker Compose, copy [`docker-compose.example.yml`](../docker-compose.example.yml)
to `docker-compose.yml` and run `docker compose up -d`.

Put a reverse proxy with HTTPS (Traefik, Caddy, nginx…) in front of port
3000, and don't publish the port on a public interface: the rate limits
key on the IP the proxy reports.

- **nginx**: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`
- **Caddy** and **Traefik** set `X-Forwarded-For` on their own.

**Volume**: with a named volume, nothing to do. With a bind mount
(`-v /srv/monochord:/data`), the folder must belong to the container's
user: `sudo chown 1001:1001 /srv/monochord`. Otherwise every cache write
fails (only a log line), and the listening history is downloaded again
at each restart. `GET /api/health` reports `"dataWritable": false` in
that case; the image's `HEALTHCHECK` uses the same route.

## Dokploy

Create an **Application** with source **Docker**, image
`ghcr.io/alexisdechiara/monochord:latest`, then:

- **Environment**: paste the variables above.
- **Advanced → Volumes**: a volume mounted at `/data`.
- **Domains**: your domain, container port `3000`, HTTPS with Let's Encrypt.

To redeploy automatically when a new image is published, copy the
application's webhook URL (Deployments tab) into a `DEPLOY_WEBHOOK_URL`
secret of your fork, or redeploy manually.

## Building the image yourself

```sh
docker build -t monochord .
```

The build is memory-hungry (Next.js); on a small VPS prefer the published
image.
