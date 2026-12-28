FROM node:20-slim

# Create app directory
WORKDIR /app

# Copy package manifests first for layer caching
COPY package*.json ./

# Install production dependencies (skip unnecessary dev tools)
RUN npm install --omit=dev

# Copy backend source code
COPY . .

# Default port (platforms like Render/Railway override via PORT env var)
ENV NODE_ENV=production
ENV PORT=5001

EXPOSE 5001

CMD ["npm", "start"]
