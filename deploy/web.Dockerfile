# Builds the shop pages and the customer app, and serves both with Caddy.
# Build from the repository root: both use contracts/.
FROM node:22-slim AS build
WORKDIR /src
COPY admin/package.json admin/package-lock.json admin/
COPY mobile/package.json mobile/package-lock.json mobile/
RUN npm --prefix admin ci && npm --prefix mobile ci
COPY contracts contracts
COPY admin admin
COPY mobile mobile
ARG DOMAIN
ENV VITE_API_BASE_URL=https://api.$DOMAIN \
    VITE_PUBLIC_APP_BASE_URL=https://app.$DOMAIN \
    EXPO_PUBLIC_API_BASE_URL=https://api.$DOMAIN \
    EXPO_PUBLIC_APP_BASE_URL=https://app.$DOMAIN
RUN test -n "$DOMAIN" && npm --prefix admin run build && npm --prefix mobile run export:web

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/admin/dist /srv/admin
COPY --from=build /src/mobile/dist /srv/app
