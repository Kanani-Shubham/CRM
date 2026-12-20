FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
ENV DATABASE_PATH=/app/data/grow-socialee.db

VOLUME ["/app/data"]
EXPOSE 3001

CMD ["npm", "run", "start:prod"]
