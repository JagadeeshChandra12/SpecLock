FROM node:22-alpine AS builder
WORKDIR /app

# Copy shared domain modules and mcp-server package
COPY lib ./lib
COPY mcp-server/package*.json ./mcp-server/
RUN npm --prefix mcp-server ci

COPY mcp-server/tsconfig.json ./mcp-server/
COPY mcp-server/src ./mcp-server/src
RUN npm --prefix mcp-server run build

FROM node:22-alpine AS runner
WORKDIR /app/mcp-server
ENV NODE_ENV=production
ENV START_MCP_SERVER=true

COPY --from=builder /app/mcp-server/package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/mcp-server/dist ./dist

EXPOSE 3001
CMD ["node", "dist/mcp-server/src/index.js"]
