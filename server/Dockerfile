FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY index.js db.js middleware.js admin.html ./
COPY routes ./routes
EXPOSE 3000
USER node
CMD ["node", "index.js"]
