# Multi-stage build for optimized Cart Service Docker image
# Stage 1: Builder - compile TypeScript and install dependencies
FROM node:18-alpine AS builder

WORKDIR /app

# Copy package files first for better layer caching
COPY package*.json ./
COPY tsconfig*.json ./

# Install dependencies (including dev dependencies for building)
RUN npm ci --only=production && \
    npm ci --only=development

# Copy source code
COPY src ./src
COPY nest-cli.json ./

# Build the application
RUN npm run build

# Stage 2: Runtime - minimal image with only production dependencies
FROM node:18-alpine

WORKDIR /app

# Set Node environment to production
ENV NODE_ENV=production

# Copy package files from builder
COPY package*.json ./

# Install only production dependencies
RUN npm ci --only=production && \
    npm cache clean --force

# Copy built application from builder stage
COPY --from=builder /app/dist ./dist

# Create non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

USER nodejs

# Expose port for the application
EXPOSE 4000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:4000', (r) => {if (r.statusCode !== 200) throw new Error(r.statusCode)})"

# Start the application
CMD ["node", "dist/main.js"]
