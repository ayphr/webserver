FROM oven/bun:1-alpine

WORKDIR /app
COPY index.ts ./index.ts

USER bun
EXPOSE 8080

CMD ["bun", "run", "index.ts"]
