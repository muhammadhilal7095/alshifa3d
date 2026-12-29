# Build from the project root: docker build -f backend/Dockerfile .
FROM node:24-slim AS build
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 STORAGE_DIR=/data/files
WORKDIR /app/backend
COPY --from=build /app/backend/node_modules ./node_modules
COPY --from=build /app/backend/dist/src ./dist/src
COPY backend/package.json ./
COPY backend/assets ./assets
COPY database/migrations /app/database/migrations
RUN mkdir -p /data/files && chown -R node:node /data
USER node
EXPOSE 4000
CMD ["sh", "-c", "node dist/src/database/migrate.js && node dist/src/database/seed.js && exec node --enable-source-maps dist/src/main.js"]
