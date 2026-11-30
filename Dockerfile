FROM node:20-alpine

WORKDIR /app

# Copy dependency manifests first for optimal Docker layer caching
COPY package*.json ./

# Install production dependencies only
RUN npm ci --omit=dev

# Copy application source code
COPY src/ ./src/

EXPOSE 4000

CMD ["node", "src/server.js"]
