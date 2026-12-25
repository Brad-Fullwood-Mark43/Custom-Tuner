FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund
COPY advisor.js home.html home.css server.mjs theme.css truck.webp cummins.svg login.html index.html engine.cjs bridge.mjs workbench.js ./
COPY docs/analysis.md ./docs/analysis.md
CMD ["node","server.mjs"]
