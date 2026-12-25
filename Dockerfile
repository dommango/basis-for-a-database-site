# The build needs Python (hub/export.py reads the committed sqlite archive) and
# Node (hub/build.mjs joins hub/src into one page). Railway's language detection
# picks one runtime, so the image is explicit instead. The runtime stage below
# ships without Python and the archive, since only the build needs them, and with just the
# files of hub/src the server runs or sends too (server/game/jam.js, server/game/jam-preview-script.js).
FROM node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -c "import sqlite3"

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

# Railway passes the deploying commit in as a build arg; the build stamps the page with it,
# since .git is not in the build context.
ARG RAILWAY_GIT_COMMIT_SHA

# Where the real archive is read from: unset, the committed archive/; set, a directory in the
# build context that holds db.sqlite, relisten-cache.json and lma-cache.json, so the archive
# can be supplied from outside the repository (see README's "The real archive").
ARG BISCO_ARCHIVE_DIR

# The real archive from the private data repo, cloned at build time instead of being in the
# build context: both come from Railway service variables, never a literal here, since this
# Dockerfile ships in the public code repo (see README's "The real archive from a separate data
# repo"). Unset, nothing below runs and the archive stays whatever BISCO_ARCHIVE_DIR above
# resolved to; where that holds no db.sqlite (any build of the public repo), export.py stops
# the build and names these two variables, rather than building a page with no data.
ARG BISCO_DATA_REPO_URL
ARG BISCO_DATA_REPO_TOKEN
# The data repo commit to build from. It is part of this layer's cache key, so a new data commit
# always re-clones, even on a redeploy of the same code commit; unset, the clone takes the data
# repo's default branch as it stands (and a cached clone may be reused).
ARG BISCO_DATA_REPO_SHA

RUN if [ -n "$BISCO_DATA_REPO_URL" ] || [ -n "$BISCO_DATA_REPO_TOKEN" ]; then \
      if [ -z "$BISCO_DATA_REPO_URL" ] || [ -z "$BISCO_DATA_REPO_TOKEN" ]; then \
        echo "BISCO_DATA_REPO_URL and BISCO_DATA_REPO_TOKEN must both be set, or neither" >&2; \
        exit 1; \
      fi; \
      git clone --depth 1 "https://x-access-token:${BISCO_DATA_REPO_TOKEN}@${BISCO_DATA_REPO_URL}" /tmp/bisco-data-repo \
      && if [ -n "$BISCO_DATA_REPO_SHA" ]; then \
           git -C /tmp/bisco-data-repo fetch --depth 1 origin "$BISCO_DATA_REPO_SHA" \
           && git -C /tmp/bisco-data-repo checkout --detach FETCH_HEAD; \
         fi \
      && git -C /tmp/bisco-data-repo rev-parse HEAD; \
    fi

# Set (to anything), the page is built from the invented fixture archive instead
# (hub/tests/fixture-archive.json, as npm run build:fixture does), so the image builds with no
# archive at all. CI builds it this way.
ARG BISCO_FIXTURE

# Both steps are offline and deterministic: export.py reads only local files and never goes
# to the network (the clone above, when it runs, is the one exception, and it finishes before
# this step starts).
RUN if [ -n "$BISCO_FIXTURE" ]; then \
      python3 -I hub/make_fixture_archive.py fixture-archive \
      && BISCO_ARCHIVE_DIR=fixture-archive \
         BISCO_GAZETTEER=fixture-archive/gazetteer.json \
         BISCO_UPCOMING=fixture-archive/upcoming.json \
         python3 -I hub/export.py; \
    elif [ -d /tmp/bisco-data-repo/archive ]; then \
      BISCO_ARCHIVE_DIR=/tmp/bisco-data-repo/archive \
      BISCO_GAZETTEER=/tmp/bisco-data-repo/archive/gazetteer.json \
      BISCO_UPCOMING=/tmp/bisco-data-repo/archive/upcoming.json \
      python3 -I hub/export.py; \
    else \
      python3 -I hub/export.py; \
    fi \
    && node hub/build.mjs

FROM node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

WORKDIR /app

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/hub/skeleton.mjs ./hub/skeleton.mjs
COPY --from=build --chown=node:node /app/hub/dist ./hub/dist
COPY --from=build --chown=node:node /app/hub/src/core/util.js /app/hub/src/core/lineup.js /app/hub/src/core/data.js /app/hub/src/core/player.js ./hub/src/core/
COPY --from=build --chown=node:node /app/hub/src/modules/name-that-jam-list.js /app/hub/src/modules/name-that-jam-game.js \
  /app/hub/src/modules/name-that-jam-level.js /app/hub/src/modules/name-that-jam-server.js /app/hub/src/modules/name-that-jam-fetch.js \
  /app/hub/src/modules/name-that-jam-sound.js /app/hub/src/modules/biscuits-cracked-mixer.js /app/hub/src/modules/biscuits-cracked-slice.js ./hub/src/modules/

ENV NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "server/index.js"]
