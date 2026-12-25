FROM node:24-alpine
WORKDIR /app
COPY server.mjs index.html ./
CMD ["node","server.mjs"]
