# Mini Hermes — minimal Telegram group bot (zero dependencies, long polling).
# No inbound port: it polls Telegram with getUpdates, so this image works
# on any container host without exposing anything.
FROM node:20-alpine
WORKDIR /app
COPY server.js .
# Keep the runtime small: cap the Node heap so the container stays
# comfortably under the 256 MB target.
ENV NODE_ENV=production
ENV NODE_OPTIONS=--max-old-space-size=192
USER node
CMD ["node", "server.js"]
