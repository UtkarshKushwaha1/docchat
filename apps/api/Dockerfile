FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --workspace @docchat/api --include-workspace-root=false && npm cache clean --force
COPY apps/api apps/api
WORKDIR /app/apps/api
# Bake the embedding model into the image so the first start doesn't download it.
ENV MODEL_CACHE_DIR=/opt/model-cache
RUN npx tsx -e "import('./src/ingest/embed.ts').then(m => m.warmUpEmbeddings())"
ENV NODE_ENV=production
EXPOSE 4000
CMD ["npx", "tsx", "src/index.ts"]
