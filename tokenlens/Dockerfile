FROM node:24-slim AS ui
WORKDIR /ui
COPY package*.json ./
RUN npm ci
COPY web web
COPY index.html tsconfig.json ./
RUN npm run build
FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py ./
COPY --from=ui /ui/dist dist
CMD ["sh","-c","python ledger.py azure sim && exec python -m uvicorn app:app --host 0.0.0.0 --port 8731"]
