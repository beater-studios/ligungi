# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

FROM node:24.23.0-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS build
# Git commit of the build; .git is not in the context, so the deploy passes it in.
ARG LIGUNGI_COMMIT=dev
# Public site token of Cloudflare Web Analytics; empty means no analytics and no cookie notice. It is sent to every
# visitor's browser, so it is not a secret.
# hadolint ignore=DL3064
ARG VITE_CF_ANALYTICS_TOKEN=
# hadolint ignore=DL3064
ENV LIGUNGI_COMMIT=$LIGUNGI_COMMIT \
    VITE_CF_ANALYTICS_TOKEN=$VITE_CF_ANALYTICS_TOKEN
WORKDIR /app
COPY package.json package-lock.json .npmrc tsconfig.base.json ./
# Package tarballs installed with file: dependencies (vendor/README.md).
COPY vendor ./vendor
COPY packages ./packages
COPY apps ./apps
COPY scripts ./scripts
# The rules specification is published as llms-full.txt.
COPY docs/rules.md ./docs/rules.md
RUN npm ci --ignore-scripts --no-audit --no-fund && npm run build

FROM node:24.23.0-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c
ARG LIGUNGI_COMMIT=dev
LABEL org.opencontainers.image.title="ligungi" \
      org.opencontainers.image.source="https://github.com/beater-studios/ligungi" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      org.opencontainers.image.revision="$LIGUNGI_COMMIT"
WORKDIR /app
ENV LIGUNGI_COMMIT=$LIGUNGI_COMMIT \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    STATIC_DIR=/app/apps/web/dist \
    DATABASE_PATH=/data/ligungi.db
COPY --from=build /app/package.json /app/package-lock.json /app/.npmrc ./
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/server ./apps/server
COPY --from=build /app/scripts/build-info.ts ./scripts/build-info.ts
COPY --from=build /app/apps/web/package.json ./apps/web/package.json
COPY --from=build /app/apps/web/dist ./apps/web/dist
# Alpine's security fixes (OpenSSL, busybox and others) reach its repository before a rebuilt node image, so every build
# takes them.
RUN apk upgrade --no-cache
# Production dependencies of the server only (the equivalent of a pruned tree). Then the npm cache and the
# package managers themselves are removed: the server never needs them at runtime.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund --workspace @ligungi/server --include-workspace-root=false \
    && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
       /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* /root/.npm /tmp/* \
    && mkdir -p /data && chown node:node /data
# The image's node user, by id so the host and orchestrators can tell it is not root.
USER 1000:1000
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["sh", "-c", "wget -qO /dev/null http://127.0.0.1:${PORT}/api/health || exit 1"]
CMD ["node", "--disable-warning=ExperimentalWarning", "apps/server/src/main.ts"]
