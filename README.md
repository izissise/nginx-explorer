<p align="center">
  <img src="logo.svg" alt="nginx-explorer" width="260"/>
</p>

<p align="center">
  A minimal, zero-dependency file manager powered entirely by Nginx.
</p>

<p align="center">
  <a href="https://github.com/izissise/nginx-explorer/actions/workflows/test.yml"><img alt="Tests" src="https://github.com/izissise/nginx-explorer/actions/workflows/test.yml/badge.svg"/></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg"/></a>
  <a href="https://github.com/izissise/nginx-explorer/commits/master"><img alt="Last commit" src="https://img.shields.io/github/last-commit/izissise/nginx-explorer"/></a>
  <a href="https://github.com/izissise/nginx-explorer/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/izissise/nginx-explorer?style=social"/></a>
  <img alt="Backend" src="https://img.shields.io/badge/backend-nginx-009639?logo=nginx&logoColor=white"/>
  <img alt="Frontend" src="https://img.shields.io/badge/frontend-vanilla%20JS-f7df1e?logo=javascript&logoColor=black"/>
</p>

---

![screenshot](https://github.com/user-attachments/assets/1cc7fcb0-d7f3-46ad-ab87-209bbc8aa8e4)

## Why nginx-explorer?

Most self-hosted file managers require a Python, Node, or PHP backend. nginx-explorer needs **only Nginx**. The entire application is three `.js` files, one `.css` file, and an Nginx config — no build step, no `npm install`, no app server.

- **No backend code** — Nginx handles file serving, auth, and routing
- **No JavaScript dependencies** — vanilla JS, runs in any browser
- **LAN auto-login** — local network clients get access without credentials
- **Multi-user with per-path ACL** — each user can be scoped to different directory trees
- **Chunked uploads** — reliably transfer large files without timeouts
- **Film player** — ▶️ in the list plays a film in the page. Subtitles from `.srt` files next to the film (`film.srt`, `film.fr.srt`…) or in a `Subs/` folder (`Subs/film/2_English.srt`, `Subs/film.fr.srt`, or `Subs/2_English.srt` for a single film; `Subs/` can also be in `Extras/` or `Extras/release/`; starts with the last language chosen, or else the one of the browser), and from inside `.mkv`, `.webm`, `.mp4`, `.m4v` and `.mov` films: text (SRT, ASS/SSA, WebVTT, `mov_text`) and, in `.mkv`, pictures (Blu-ray PGS, DVD VobSub). They are chosen with the 💬 button of the player. A film starts again where it was left, on the same browser. Most browsers cannot play AC-3, E-AC-3 and DTS sound: the player says so, VLC plays it. 🎞️, in the list and in the player, or `1` on a remote, opens the film in VLC (Android) or downloads a playlist for it (computers, `.m3u`: tell the browser once to always open these files. When another player opens on Linux: `xdg-mime default vlc.desktop audio/x-mpegurl application/vnd.apple.mpegurl`)
- **Choice of the sound** — when a film (`.mkv`, `.webm`, `.mp4`, `.m4v`, `.mov`) has several, 🗣️ or the key 2 goes to the next one, and the next films start with the same. Most browsers cannot do it: the page hides the other sounds from them, by changing a few bytes of what they receive (the file stays as it is). This needs https (or localhost), except in Safari and on the TVs that can change the sound themselves. The TV has to be able to play that sound
- **Tags of films** — the format, pixels, codecs, sound and subtitle languages are shown next to a shorter name, without the name of the show when the folder already says it, even written a bit differently (the real name is in the tooltip, and is the one that is downloaded). Each has a symbol and a color: 📦 file, 📺 picture, 🎬 video codec, 🎨 colors, 🔊 sound, 🗣️ spoken languages, 💬 subtitles, 📥 what it was made from. Each kind has its place, the same for all files; several languages or sounds are a small stack of tags, that opens over the page under the mouse (on the TV pages: when the tile is selected). Files are sorted by the names that are shown. They come from the name, then from the film itself (`.mkv`, `.webm`, `.mp4`, `.m4v`, `.mov`): the browser reads about 16 KB of each film on screen, once, and keeps the result
- **Previews** — on the TV pages, a small frame of each film and a small copy of each photo replace their icons. The browser makes them once and keeps them, for what is on screen only, one at a time, with range requests: the index of a film and a single key frame (`.mkv`, `.webm`, `.mp4`, `.m4v`, `.mov`), the first 64 KB of a photo, where cameras and phones put a small copy. A big photo without one keeps its icon
- **TV pages** — big tiles and a player for the arrows, OK and Back of a remote. Used by itself on a TV, the 🛋️ button shows them elsewhere, and leaves them. In a film, the colored buttons of the remote (or other ones, see `BUTTONS` in `tv.js`) are for its start, the previous subtitles, the previous and the next film. When the TV browser moves a cursor instead of sending the arrows (Hisense/VIDAA), each move selects the next tile; that browser always draws its cursor: 🪤 installs the site as an app of the TV, without cursor. These TVs make previews on https pages only, and not of H.265 films: the selected tile shows its film instead. When the network is too slow for a film, it waits until enough is loaded and says how long
- **VLC with a login** — VLC does not have the cookie of the browser, so 🎞️ gives it a link signed for this user: it reads the files of that folder (and of the ones in it), for a day, and lists nothing. Who gets the link can do the same. Uses the `secure_link` module, that the `nginx` image has. To do without it, remove the part `VLC links` of `nginx-explorer.conf`: nothing else needs it, and VLC then plays only what needs no login
- **Subtitle files in VLC** — VLC does not take them from a web page. On a computer, 🎞️ names them in the address of the film (`film.mkv?srt=film.srt&srt=…`), for a VLC add-on that is not in this repository; without it the film plays without them. VLC on Android cannot, use the player of the page
- **Photo viewer** — on the TV pages, with the name of the photo and what the camera wrote in it: date, camera, settings, and the location, a link to its map
- **Smart media mode** — auto-detects photo galleries and TV episode directories and sorts accordingly
- **Brute-force protection** — login rate-limited to 1 request/minute per IP via `limit_req`
- **Hardened container** — runs with `--cap-drop=ALL`, read-only mounts, and a tmpfs temp dir

## Quick start

Serve the current directory on port 8080:

```bash
git clone https://github.com/izissise/nginx-explorer.git
nginx-explorer/ngxp.sh download_icons
nginx-explorer/ngxp.sh servethis
```

Requires: Docker or Podman.

## Docker / Podman deployment

`ngxp.sh servethis` is a convenience wrapper. For a permanent or customised deployment, use the container directly.
Add `--userns=keep-id` when using **Podman** to map the container UID to your host user.

```bash
NGXP=/path/to/nginx-explorer   # repo checkout
FILES=/path/to/your/files
UPLOADS=/path/to/upload/destination

docker run --rm -it \
  --user="$(id -u):$(id -g)" \
  --cap-drop=ALL \
  --tmpfs=/tmp:rw,noexec,nosuid,size=70m \
  -p 8080:8080 \
  -v "$FILES:/home/user/downloads:ro" \
  -v "$UPLOADS:/home/user/uploads:rw" \
  -v "$NGXP/docker_nginx.conf:/etc/nginx/nginx.conf:ro" \
  -v "$NGXP/nginx-explorer.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$NGXP/icons:/var/www/ngxp/icons:ro" \
  -v "$NGXP/main.js:/var/www/ngxp/main.js:ro" \
  -v "$NGXP/video.js:/var/www/ngxp/video.js:ro" \
  -v "$NGXP/tv.js:/var/www/ngxp/tv.js:ro" \
  -v "$NGXP/main.css:/var/www/ngxp/main.css:ro" \
  -v "$NGXP/basic.htpasswd:/opt/ngxp/basic.htpasswd:ro" \
  -v "$NGXP/accessuri.map:/opt/ngxp/accessuri.map:ro" \
  nginx
```

### Volume map

| Container path                   | Purpose                                 | Writable? |
|----------------------------------|-----------------------------------------|-----------|
| `/home/user/downloads`           | Files served for listing and download   | No        |
| `/home/user/uploads`             | Destination for uploaded chunks         | **Yes**   |
| `/var/www/ngxp/`                 | JS, CSS, icons (app assets)             | No        |
| `/opt/ngxp/basic.htpasswd`       | User credentials                        | No        |
| `/opt/ngxp/accessuri.map`        | User → paths mapping                    | No        |
| `/etc/nginx/nginx.conf`          | Base Nginx config (`docker_nginx.conf`) | No        |
| `/etc/nginx/conf.d/default.conf` | nginx-explorer Nginx config             | No        |

The `--tmpfs=/tmp` mount is required — Nginx uses `/tmp` for upload buffering and its own internals. Without it the container will fail to start under `--cap-drop=ALL`.

## How it works

Nginx's built-in `autoindex` generates the directory listing HTML. nginx-explorer injects itself into that HTML via `sub_filter`, replacing the `<html>` tag with a `<script>` tag that bootstraps the JS UI. No server-side templating, no dynamic code path — the same standard Nginx that serves static files powers the entire application.

Authentication is handled entirely through Nginx maps:

1. A `POST /___ngxp/login` endpoint validates HTTP Basic Auth credentials (bcrypt-5, rate-limited to 1 req/min per IP)
2. On success, Nginx sets a cookie containing `user|secret|allowed_paths`
3. Subsequent requests are validated by matching the cookie's secret against `accessuri.map` using regex maps — no session store, no database

## Scripts (`ngxp.sh`)

`ngxp.sh` is the single entry point for all local operations:

| Command                                                   | Description                                                                                                                                                                                         |
|-----------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `download_icons`                                          | Downloads the KDE Breeze icon pack (32×32 SVGs) into `icons/`. Run once before first use. Skips if already present.                                                                                 |
| `servethis`                                               | Adds a `lan_anon` user with access to `/`, then starts an Nginx container serving `$PWD` on port 8080. LAN clients browse without a login prompt.                                                   |
| `dev`                                                     | Starts a dev server with several pre-created test users (`root`, `sub`, `upload`, `xx`) and mounts `~/Downloads`. Useful for iterating on the UI.                                                   |
| `user_add <htpasswd> <accessmap> <user> <pass> <path...>` | Atomically creates or replaces a user in both `basic.htpasswd` (bcrypt-5 hash) and `accessuri.map` (random 128-char hex secret). Accepts multiple paths.                                            |
| `upload_fixup <upload_dir>`                               | Scans `upload_dir` for chunk metadata files (identified by the `#ngxpupload_meta` magic prefix), validates chunk sizes, concatenates them into the original file in the current directory, and removes the temporary chunks. An upload whose chunks do not match its metadata is reported, left in place, and makes the command exit non-zero; the other uploads are still processed. |
| `test`                                                    | Downloads BATS and its assertion libraries on first run, then runs all `test/*.bats` integration test files in parallel Nginx containers.                                                            |

## Configuration

### Adding users

```bash
./ngxp.sh user_add basic.htpasswd accessuri.map <username> <password> <path> [<path2> ...]
```

Example — a user with access to two separate directory trees:

```bash
./ngxp.sh user_add basic.htpasswd accessuri.map alice secret123 /photos /documents
```

### accessuri.map

Each line maps a username to its secret token and allowed paths:

```
alice alice|<secret>|/photos|/documents;
```

The secret is generated automatically by `user_add`. Users cannot forge cookies without knowing it. You can grant a user access to multiple disjoint trees by listing multiple paths.

### Default paths

| Path                       | Default                    |
|----------------------------|----------------------------|
| Files (listing/download)   | `/home/user/downloads`     |
| Upload destination         | `/home/user/uploads/`      |
| App files (JS, CSS, icons) | `/var/www/ngxp/`           |
| User access map            | `/opt/ngxp/accessuri.map`  |
| Passwords file             | `/opt/ngxp/basic.htpasswd` |

## LAN vs WAN access

Clients on RFC-1918 ranges (`192.168.x.x`, `10.x.x.x`) and loopback are classified as `lan_anon` by Nginx's `geo` block; all other clients are classified as `wan_anon`. These are treated as regular usernames looked up in `accessuri.map`.

**If `lan_anon` or `wan_anon` are not present in `accessuri.map`, anonymous access is blocked by default** — the path check fails and Nginx returns 401. The `servethis` command automatically adds `lan_anon` with access to `/`. For a fully private setup (login required from everywhere), simply don't add either entry.

## Uploads

Files are uploaded in chunks of `upload-max-size` bytes, advertised in the html header built in `nginx-explorer.conf`, each chunk stored as a temporary file. That size is the `client_max_body_size` of the upload location minus a 20 MiB margin (256 MiB - 20 MiB = 236 MiB). Nginx cannot compute one from the other, so change both when changing the limit: `./ngxp.sh test` fails otherwise. To reassemble the chunks into the original file, run:

```bash
./ngxp.sh upload_fixup /path/to/uploads/
```

A metadata file (prefixed `#ngxpupload_meta`) is created alongside the chunks, recording the original filename, chunk count, sizes, and file numbers needed for reconstruction. The upload endpoint can be removed entirely from `nginx-explorer.conf` to disable uploads.

## Development

```bash
./ngxp.sh dev          # Start dev server (mounts ~/Downloads, port 8080)
./ngxp.sh test         # Run integration tests (BATS + Docker/Podman)
```

Run a single test file:

```bash
./test/bats/bin/bats test/auth.bats
```

Run a single test by name:

```bash
./test/bats/bin/bats test/auth.bats --filter "login success"
```

On the dev server the page reloads by itself when `main.js`, `video.js`, `tv.js` or `main.css` changes.

Frontend unit tests (QUnit) are available at `http://localhost:8080/___ngxp/qunit.html` when the dev server is running.

## Embedding in an existing Nginx setup

Copy the relevant `location` blocks from `nginx-explorer.conf` into your server config. The `___ngxp` prefix is reserved for all app routes to avoid colliding with directory names. If you have a directory literally named `___ngxp`, it will not be listable.

## Blog posts

Three in-depth posts covering how nginx-explorer works internally:

- [Nginx Explorer — File Listing](https://blog.izissise.net/posts/ngxp-listing/) — Build a file-sharing interface using Nginx's `autoindex` and `sub_filter` for CSS/JS injection.
- [Nginx Explorer — Cookie Authentication](https://blog.izissise.net/posts/ngxp-cookie-auth/) — Implement per-user, per-path cookie authentication using only Nginx `map` directives.
- [Nginx Explorer — Upload](https://blog.izissise.net/posts/ngxp-upload/) — Enable large file uploads via chunked JS uploads and server-side Bash reassembly.

## License

[MIT](LICENSE)
