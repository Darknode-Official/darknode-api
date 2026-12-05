FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# Reproducible installs once package-lock.json is committed; plain install until then.
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev --no-audit --no-fund; fi
COPY src ./src
RUN mkdir -p data
EXPOSE 3000
CMD ["node", "src/index.js"]
