FROM node:22-slim
# The PostgreSQL 17 tools (pg_dump, pg_restore, psql) for the Backups tab: back up now, test a copy,
# restore. They must match the database's version (postgres:17 in docker-compose.yml).
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-common ca-certificates \
 && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
 && apt-get install -y --no-install-recommends postgresql-client-17 \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3000
CMD ["sh", "-c", "npm run migrate && npm start"]
