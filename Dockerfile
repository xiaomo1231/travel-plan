FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir -p /app/data && chown node:node /app/data
COPY forecast-service.js meal-trial.js maintenance.mjs transfer.js pulse.js availability.js discovery.js push.js chat-travel.js stays.js access.js reroute.js planning.js rounds.js guide-queue.js planner.js trip-actions.js display.js server.js monitor.js bridge.js profiles.js dianping.js browser.js reader.js media.js prices.js plan-prices.js archives.js routes.js ./
COPY public ./public
USER node
ENV HOST=0.0.0.0 PORT=4317
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4317/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.js"]

FROM base AS browser
USER root
RUN apt-get update && apt-get install -y --no-install-recommends chromium tigervnc-standalone-server xauth xkb-data x11-xkb-utils fonts-noto-cjk ca-certificates && \
    apt-get clean && mkdir -p /app/profiles && chown node:node /app/profiles
COPY checks/window.mjs ./checks/window.mjs
ENV HOME=/tmp/travel-home TRAVEL_VIRTUAL_BROWSER=1 TRAVEL_BROWSER=chromium BROWSER_PROFILE_DIR=/app/profiles
USER node
CMD ["sh","-c","umask 077 && mkdir -p /tmp/travel-home && exec node server.js"]

FROM base AS lite
