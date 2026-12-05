FROM node:22-bookworm-slim AS storefront
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY packages/webpulse-core/package.json packages/webpulse-core/package.json
RUN npm ci --include=dev
COPY frontend frontend
COPY packages/webpulse-core packages/webpulse-core
ENV VITE_SAME_ORIGIN=1
RUN npm run build

FROM python:3.13-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 webpulse
WORKDIR /app/backend
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=webpulse:webpulse backend /app/backend
COPY --from=storefront --chown=webpulse:webpulse /app/frontend/dist /app/frontend/dist
USER webpulse
EXPOSE 10000
CMD ["python", "-m", "app.deploy"]
