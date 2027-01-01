# syntax=docker/dockerfile:1

# Pin the base image by tag for now; pin to a digest in production deployments.
FROM node:22-alpine

LABEL org.opencontainers.image.title="Terressamation" \
      org.opencontainers.image.description="Free, self-hosted AI automation studio" \
      org.opencontainers.image.source="https://github.com/caydenwolfe/terressamation" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app

# Install all dependencies (including build tools and tsx, which the
# production start script uses) before switching NODE_ENV to production.
ENV NODE_ENV=development
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production \
    PORT=3000 \
    TERRESSAMATION_DATA_DIR=/data

RUN mkdir -p /data && chown -R node:node /app /data

USER node

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
