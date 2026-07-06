# AIROOM Auth API — Node 24 (нужен встроенный node:sqlite, без нативной сборки)
FROM node:24-slim

WORKDIR /app

# зависимости отдельным слоем (лучше кешируется)
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

# исходники
COPY src ./src

# непривилегированный пользователь + каталог данных (sqlite)
RUN useradd -r -u 10001 -m -d /home/app appuser \
 && mkdir -p /app/data \
 && chown -R appuser:appuser /app
USER appuser

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8717 \
    DATA_DIR=/app/data

EXPOSE 8717
VOLUME ["/app/data"]

# healthcheck через встроенный fetch (Node 24)
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8717/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/index.js"]
