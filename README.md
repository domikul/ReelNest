# ReelNest

ReelNest is a private home for saved Instagram content, designed for
intentional browsing instead of an endless feed. It is a single-library,
local application with no accounts or sign-in: it includes an Instagram
saved-post export importer, a paginated library, and related personal
content-management features.

## Project layout

- `backend/` — Java 21 and Spring Boot REST API, importer, and paginated library API.
- `frontend/` — React, TypeScript, and Vite application.
- `docker-compose.yml` — local PostgreSQL database.

## Prerequisites

- Java 21
- Apache Maven 3.9 or newer
- Node.js 20.19+ or 22.12+, with npm
- Docker Engine or Docker Desktop with the Compose plugin

## Run locally

1. Start PostgreSQL from the repository root:

   ```powershell
   docker compose up -d db
   ```

2. In a terminal at the repository root, start the backend:

   ```sh
   mvn -f backend/pom.xml spring-boot:run
   ```

   Spring Boot applies the Flyway migrations at startup. The health endpoint
   is available at <http://localhost:8080/api/health>. By default the backend
   accepts browser requests from the local Vite origins
   `http://localhost:5173` and `http://127.0.0.1:5173`.

3. In another terminal, start the frontend:

   ```sh
   cd frontend
   npm ci
   npm run dev
   ```

   Open the local URL printed by Vite (usually <http://localhost:5173>).
   When the library is empty, choose your Instagram `saved_posts.html` export
   and select **Import saved posts**. Import a newer export at any time to
   update the library; existing posts are updated and new ones are added.
   Choose light, dark, or system appearance from the theme selector.

   To start over, select **Clean up data** and confirm the popup. This
   permanently deletes every imported post and all favorites, notes,
   categories, collections, view history, and watch sessions, after which you
   can load a fresh export. The backend exposes this as `DELETE /api/library`.

ReelNest has no authentication: anyone who can reach the backend port can read
or delete the library. Run it only on a trusted local machine and do not expose
the backend or frontend dev server to a network.

Stop the database with `docker compose down`. Database data is kept in the
`postgres_data` Docker volume; to remove that local data, run
`docker compose down --volumes`.

## Docker deployment

The production Compose stack runs PostgreSQL, the Spring Boot API, and an Nginx
container that serves the React build and proxies `/api` to the backend.

Start it from the repository root:

```sh
POSTGRES_PASSWORD='replace-with-a-long-random-password' \
WEB_PORT=8088 \
docker compose up -d --build
```

Open <http://localhost:8088>. The public health endpoint is
<http://localhost:8088/api/health>. PostgreSQL is internal to the Compose
network and is not published as a host port.

For Coolify, deploy this repository with the Docker Compose build pack and
select `docker-compose.yml`. Set these environment variables in Coolify:

| Variable | Required | Purpose |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | Yes | PostgreSQL and backend database password |
| `POSTGRES_DB` | No | Database name, default `reelnest_dev` |
| `POSTGRES_USER` | No | Database user, default `reelnest` |
| `WEB_PORT` | No | Published host port, default `8088` |
| `REELNEST_CORS_ALLOWED_ORIGINS` | No | Exact public origin(s), only if cross-origin access is required |

Use Coolify's domain routing for service `web`, and point the domain at container
port `80`. No separate public route is needed for `backend` or `db`. Because the
Nginx container is the public entry point, the browser calls `/api` on the same
origin and no separate frontend API URL is required.

The Compose database volume persists imports and all library data across
recreates. Back it up as a database volume or by using PostgreSQL dumps. The
`Clean up data` action in ReelNest deletes application data but does not remove
the PostgreSQL volume.

## Build and test

Run backend tests and package the application:

```sh
mvn -f backend/pom.xml test
mvn -f backend/pom.xml package
```

Run frontend tests and create a production build:

```sh
cd frontend
npm ci
npm test
npm run build
```

Backend tests include PostgreSQL integration coverage. Start the database with
`docker compose up -d db` before running `mvn -f backend/pom.xml test`. The
integration tests use separate `reelnest_import_test` and
`reelnest_library_test` schemas and do not truncate the development schema. Set
`REELNEST_TEST_DATABASE_URL` to use a different test database URL.

Migration V11 removed the earlier account tables and permanently deleted all
data that had been stored before it, so an upgraded local database starts empty.

The library API uses `GET /api/posts?page=0&size=20` for
server-side pagination (page numbering starts at zero; page sizes are 1–100),
and supports `q`, `favorite=true|false`, `categoryId`, and `collectionId`
query parameters for server-side search and filtering. Search covers the
persisted original URL, imported source metadata (including caption and creator
username), personal notes, and assigned category names. Add `month=YYYY-MM`
(with an IANA `timeZone`, defaulting to the server's) to list only posts saved
in that month, and `order=random&seed=<number>` for a random order that stays
consistent across pages for the same seed. `GET /api/posts/months?timeZone=...`
returns the months that have saved posts with their post counts, newest first.
The library's **Saved month** filter and **Random order** switch use these.
`GET /api/imports/latest` returns the most recent finished import (or 204 when
there is none); the **Manage data** panel shows when the last file was uploaded
and how many posts it added and updated.
`GET /api/posts/{id}` for details, `DELETE /api/posts/{id}` to permanently remove
a post together with its favorite, note, category, collection and watch-session
entries (watch sessions left empty are removed; a later import of an export that
still contains the post adds it again), and
`PUT /api/posts/{id}/favorite` with `{"favorite":true}` or
`{"favorite":false}` to set favorite state idempotently. Current imported
records provide the saved date, original Instagram URL, caption, and creator
username when present in the Instagram `saved_posts.html` export. The importer
stores only these normalized post fields; it does not retain the uploaded HTML,
download media, or infer unavailable post types and thumbnails. The browser
sends its IANA time zone so localized saved dates are converted consistently.
Captions are displayed as plain text on library cards, post details, and in the
viewer, and are included in search. Record a post-details view with
`PUT /api/posts/{id}/view`, then list
up to 20 recently viewed posts with
`GET /api/posts/recently-watched?size=8`. The history stores the most recent
view time separately from imported source metadata; it does not track
playback. The web app records these views but does not currently show a
Recently Watched section. Personal notes are separate from
imported source metadata. The post-details **Open post viewer** action opens
the single-post layouts.
Reel/video, carousel, and image types have distinct fallback layouts, but the
current importer/API does not supply post type or media references. Existing
imported posts therefore show the unknown-type and unavailable-media state
while retaining any imported caption and creator username. For supported
Instagram `/p/` and `/reel/` URLs, the viewer attempts a sandboxed Instagram
embed and always provides a safe
"Open original on Instagram" fallback when the URL is valid. Unsupported,
blocked, or unavailable embeds fall back to the original post link; the viewer
does not scrape Instagram, download media, or claim that an embed is playable.
Library cards also load supported captioned Instagram embeds lazily as they
approach the viewport; the post details viewer remains the place to open the
original post.
Imported captions are rendered separately as plain text, so they remain visible
when Instagram omits them from the embed. Card previews use a larger,
non-scrolling frame; unusually long posts may not fit completely. Loading card
previews sends requests to Instagram, and previews may be blocked or unavailable.
Previous/next navigation stays within the ordered posts on the current library
or collection page. On-screen controls,
desktop arrow keys, and horizontal touch swipes are supported; navigation stops
at each set boundary and never advances automatically.
Use `GET /api/posts/{id}/notes` to view a note, `PUT /api/posts/{id}/notes` with
`{"note":"..."}` to create or update it, and `DELETE /api/posts/{id}/notes`
to remove it. Notes must contain non-whitespace text and may be up to 5,000
characters.
Manage categories with `GET /api/categories`, `POST /api/categories`,
`PUT /api/categories/{id}`, and `DELETE /api/categories/{id}`. Category names
are trimmed, unique without regard to case, and limited to 80 characters.
View a post's categories with `GET /api/posts/{id}/categories`; assign or
remove one with `PUT` or `DELETE /api/posts/{id}/categories/{categoryId}`.
Category and assignment data are stored separately from imported post
metadata, so imports do not overwrite them. Deleting a category removes its
post assignments.
Manage collections with `GET /api/collections`, `POST /api/collections`,
`PUT /api/collections/{id}`, and `DELETE /api/collections/{id}`. Collection
names are trimmed, unique without regard to case, and limited to 80
characters. View paginated posts with
`GET /api/collections/{id}/posts?page=0&size=20`; view a post's collection
memberships with `GET /api/posts/{id}/collections`. Add or remove a post with
`PUT` or `DELETE /api/posts/{postId}/collections/{collectionId}`. Collections
and memberships are separate from imported post metadata; deleting a
collection removes its memberships.

Create a curated session with `POST /api/watch-sessions` and an ordered
`postIds` array (1–100 distinct saved posts); an optional name may be up to 80
characters. `GET /api/watch-sessions` lists the 50 most recently created
sessions, and `GET /api/watch-sessions/{id}` returns posts in their saved
session order plus the current position. Use
`PUT /api/watch-sessions/{id}/progress` with `{"currentPosition":1}` to persist
the current zero-based position; setting it to the post count marks the
session complete. Session metadata, ordered membership, and progress are
separate from imported post data.

## Environment variables

The defaults below are for local development only; do not use them in a
deployed environment.

| Variable | Used by | Default | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_DB` | Docker Compose | `reelnest_dev` | Local database name |
| `POSTGRES_USER` | Docker Compose | `reelnest` | Local database user |
| `POSTGRES_PASSWORD` | Docker Compose | `local_dev_password` | Local database password |
| `POSTGRES_PORT` | Docker Compose | `5432` | Host port for PostgreSQL |
| `DATABASE_URL` | Backend | `jdbc:postgresql://localhost:5432/reelnest_dev` | JDBC connection URL |
| `DATABASE_USERNAME` | Backend | `reelnest` | Database user |
| `DATABASE_PASSWORD` | Backend | `local_dev_password` | Database password |
| `SERVER_PORT` | Backend | `8080` | Backend HTTP port |
| `REELNEST_CORS_ALLOWED_ORIGINS` | Backend | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated exact origins allowed to make browser API requests |

Set backend variables in the environment where the Maven command runs.
Set Compose variables in that command's environment or in an untracked root
`.env` file. Wildcard CORS origins are rejected. ReelNest has no
authentication, so do not deploy it to a shared or public network without
adding access control in front of it.

## Scope and next milestones

The backend importer accepts the saved-post export format; the library
displays imported saved dates, original post links, captions, and creators.
Favorites, notes, categories, collections, search, view history,
the post viewer, and watch sessions all belong to the single local library and
can be removed together with **Clean up data**. Future milestones can add data
portability tools.
No personal Instagram export data is required or included in Git.
