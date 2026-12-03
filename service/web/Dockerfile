# syntax=docker/dockerfile:1.7
# AC Project web apps (Next.js App Router): one image per entry point, built from the npm workspace in service/
# (IR178). Build with --build-arg APP=customer | partner | technician | admin | portal; context service/web/.
# The version and digest stand in the FROM itself, where Dependabot updates them (IR962): a new digest also builds the
# layers below again, so the Debian upgrade of the runtime is not the one a build cache kept.
FROM node:26.14.0-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS node

FROM node AS deps
WORKDIR /src
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY customer/package.json customer/
COPY partner/package.json partner/
COPY technician/package.json technician/
COPY admin/package.json admin/
COPY portal/package.json portal/
RUN --mount=type=cache,target=/root/.npm npm ci

FROM node AS build
ARG APP
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /src ./
COPY shared shared
COPY ${APP} ${APP}
# the build the app names (IR856): the deployed tag in the shared test environment (compose passes IMAGE_TAG), so an
# open page can see that the app was deployed since it loaded; declared here so the layers above stay cached
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
RUN npm run typecheck -w ${APP} && npm run build -w ${APP}

# The runtime is the official Node image, not distroless: distroless's Node 22 line stopped at 22.22.0 without the fixes
# of 22.23.x (docker scout, IR408), and the web now runs on Node 26 (IR441). The server runs as the image's non-root `node` user; npm, npx and corepack are removed,
# as the server only needs node. The Debian packages are upgraded to their security fixes (docker scout, IR408).
FROM node AS runtime
ARG APP
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN apt-get update && apt-get upgrade -y && apt-get clean && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# standalone output keeps the workspace layout (outputFileTracingRoot = service/web/)
COPY --from=build --chown=node:node /src/${APP}/.next/standalone ./
COPY --from=build --chown=node:node /src/${APP}/.next/static ./${APP}/.next/static
WORKDIR /app/${APP}
USER 1000:1000
EXPOSE 3000
CMD ["node", "server.js"]
