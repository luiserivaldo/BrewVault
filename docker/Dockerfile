FROM node:26.7.0-bookworm-slim

ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git poppler-utils \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* .npmrc ./
COPY apps/cli/package.json apps/cli/package.json
COPY apps/desktop/package.json apps/desktop/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/ai/package.json packages/ai/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/images/package.json packages/images/package.json
COPY packages/markdown/package.json packages/markdown/package.json
COPY packages/renderer/package.json packages/renderer/package.json
RUN npm ci --include=dev \
    && npx playwright install --with-deps chromium

COPY . .
RUN npm run build

USER node

ENTRYPOINT ["node", "apps/cli/dist/index.js"]
CMD ["doctor"]
