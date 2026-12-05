FROM oven/bun:1.4.5 AS dependencies
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=dependencies /app /app
EXPOSE 4321
CMD ["node", "--import", "tsx", "apps/host/src/main.ts"]
