FROM node:20-alpine AS deps
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --omit=dev

FROM node:20-alpine AS runner
WORKDIR /app

RUN addgroup -g 1001 appgroup && adduser -u 1001 -G appgroup -s /bin/sh -D appuser

COPY --from=deps /app/node_modules ./node_modules
COPY backend/ .
COPY frontend/ ./frontend/

RUN chown -R appuser:appgroup /app
USER appuser

EXPOSE 10000

ENV NODE_ENV=production
ENV PORT=10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "require('http').get('http://localhost:10000/health', r => process.exit(r.statusCode===200?0:1))"

CMD ["node", "server.js"]
