FROM node:22-bookworm-slim

ENV NEXT_TELEMETRY_DISABLED=1
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build?schema=public

RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql postgresql-client \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
RUN npx prisma generate && npm run build

ENV NODE_ENV=production
ENV PGDATA=/var/lib/postgresql/data
ENV PRODUCT_IMAGE_STORAGE_DIR=/app/data/product-images
ENV FINANCE_DOCUMENT_STORAGE_DIR=/app/data/finance-documents

RUN install -d -o node -g node /app/data/product-images /app/data/finance-documents \
  && chown -R node:node /app/.next
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000
CMD ["/usr/local/bin/docker-entrypoint.sh"]
