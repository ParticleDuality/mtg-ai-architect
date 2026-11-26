# Stage 1: Build the React + Vite frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/
RUN npm ci

COPY frontend ./frontend
ARG VITE_PROXY_HEADER="flgLX4Qco7_1BjNgEQqlVEBiWHOt8jVa"
ENV VITE_PROXY_HEADER=${VITE_PROXY_HEADER}
RUN npm run build --prefix frontend

# Stage 2: Minimal production runtime (Express proxy + static frontend)
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV API_BACKEND_HOST=0.0.0.0

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
RUN npm ci --omit=dev --workspace=backend

COPY backend/server.js ./backend/server.js
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

USER node
EXPOSE 8080

CMD ["node", "backend/server.js"]
