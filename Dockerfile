FROM python:3.12-slim AS backend
WORKDIR /opt/finverity
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY backend backend
COPY shared shared
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM node:22-alpine AS frontend-build
WORKDIR /opt/finverity/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
ARG VITE_API_URL=http://localhost:8000
RUN VITE_API_URL="$VITE_API_URL" npm run build

FROM nginx:alpine AS frontend
COPY --from=frontend-build /opt/finverity/frontend/dist /usr/share/nginx/html
COPY deploy-nginx.conf /etc/nginx/conf.d/default.conf
