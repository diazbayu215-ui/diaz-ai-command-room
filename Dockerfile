# Image kecil untuk VPS atau hosting container. Cara memakainya ada di docs/DEPLOYMENT.md.
# Kunci API dan kode akses TIDAK masuk ke image; berikan saat container dijalankan.

FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 BUILD_STANDALONE=true
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build \
  && cp -r public .next/standalone/ \
  && cp -r .next/static .next/standalone/.next/

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 DATA_DIR=/data
COPY --from=build /app/.next/standalone ./
# Catatan biaya disimpan di /data. Pasang volume di sana supaya batas anggaran bertahan setelah pembaruan.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/manifest.webmanifest').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.js"]
