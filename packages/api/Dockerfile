FROM node:20-alpine AS build
COPY packages/api/package.json /app/package.json
COPY packages/indexer/migrations /app/migrations
COPY packages/api/test /app/test
COPY packages/api/src /app/src
COPY packages/api/.env /app/.env
COPY packages/api/index.js /app/index.js
COPY packages/api/scripts /app/scripts
WORKDIR /app/packages/api

RUN apk add git
RUN npm install
RUN npm run geoip

# Revalidate the release metadata even when the API source hasn't changed.
ADD https://api.github.com/repos/dashpay/docs-platform/releases/latest /tmp/platform-docs-release.json
RUN npm run platform-docs -- /tmp/platform-docs-release.json

FROM node:20-alpine AS api
WORKDIR /app
COPY --from=build /app /app
CMD ["npm", "start"]
