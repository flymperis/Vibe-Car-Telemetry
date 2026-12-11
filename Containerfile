# Stage 1: Build React PWA
FROM docker.io/library/node:22-alpine AS web-builder
WORKDIR /build/web
COPY web/package*.json ./
RUN npm ci || npm install
COPY web/ ./
RUN npm run build

# Stage 2: Production runtime
FROM docker.io/library/node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8095
ENV DATA_DIR=/app/data

COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY server/ ./server/
COPY clients/iphone-ashell/ ./clients/iphone-ashell/
COPY --from=web-builder /build/web/dist ./web/dist

RUN mkdir -p /app/data
VOLUME ["/app/data"]
EXPOSE 8095

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8095/api/v1/health || exit 1

CMD ["node", "server/index.js"]
