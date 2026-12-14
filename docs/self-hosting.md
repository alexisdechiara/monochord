# Self-hosting Monochord

Monochord ships as a generic Docker image built by GitHub Actions on every
push to `main`:

```
ghcr.io/alexisdechiara/monochord:latest   # latest main
ghcr.io/alexisdechiara/monochord:sha-<commit>   # pinned build
```

Images are published for `linux/amd64` and `linux/arm64`. Nothing specific to
one deployment is baked in: your site URL, your ListenBrainz account and your
secrets are all read from environment variables when the container starts.

## 1. Create the MusicBrainz OAuth app

On <https://musicbrainz.org/account/applications>, register a web application
with the callback URL:

```
https://<your-domain>/api/auth/callback/musicbrainz
```

Keep the client ID and secret for the next step.

## 2. Environment variables

Create a `.env` file:

```env
# Public URL of your instance (no trailing slash)
SITE_URL=https://music.example.com
AUTH_URL=https://music.example.com

# Random secret, e.g. `openssl rand -base64 32`
AUTH_SECRET=

# MusicBrainz OAuth app (step 1)
AUTH_MUSICBRAINZ_ID=
AUTH_MUSICBRAINZ_SECRET=

# Your ListenBrainz username and user token
# (https://listenbrainz.org/settings/)
OWNER_USERNAME=
LISTENBRAINZ_TOKEN=

# JSON cache location inside the container (keep /data and mount a volume)
DATA_DIR=/data
```

| Variable | Required | Description |
|---|---|---|
| `SITE_URL` | yes | Public URL of the instance, used for metadata, sitemap and share links. |
| `AUTH_URL` | yes | Same URL, used by Auth.js for OAuth callbacks. |
| `AUTH_SECRET` | yes | Secret used to sign sessions. |
| `AUTH_MUSICBRAINZ_ID` / `AUTH_MUSICBRAINZ_SECRET` | yes | MusicBrainz OAuth credentials. |
| `OWNER_USERNAME` | yes | ListenBrainz username whose profile the instance shows. |
| `LISTENBRAINZ_TOKEN` | yes | ListenBrainz user token of the owner. Never sent to the browser. |
| `DATA_DIR` | no | Cache directory, default `/data`. |

## 3. Run it

With Docker:

```sh
docker run -d --name monochord --restart unless-stopped \
  -p 3000:3000 --env-file .env -v monochord-data:/data \
  ghcr.io/alexisdechiara/monochord:latest
```

With Docker Compose, copy [`docker-compose.example.yml`](../docker-compose.example.yml)
to `docker-compose.yml` and run `docker compose up -d`.

Put a reverse proxy with HTTPS (Traefik, Caddy, nginx…) in front of port 3000.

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
