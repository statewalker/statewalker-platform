# The kitchen sink in a container (README.md). Build it from the repository's root:
#   docker build -f apps/kitchen-sink/server/Dockerfile --build-arg HOST=kitchen.example.org .
FROM node:24-slim
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
COPY . .
# the address people open; the projects' pages are on names below s.<it>
ARG HOST=kitchen.example.org
RUN corepack pnpm install --frozen-lockfile \
  && PEERSHARE_SESSION_ZONE=s.$HOST PEERSHARE_PARENT_ZONE=$HOST \
    corepack pnpm --filter "@statewalker/kitchen-sink.app^..." run build \
  && cd apps/kitchen-sink \
  && node scripts/build.ts \
  && node scripts/server.ts prepare \
  && rm -rf "$(corepack pnpm store path)" \
  && install -d -o node -g node -m 700 /data
USER node
VOLUME /data
WORKDIR /app/apps/kitchen-sink
ENTRYPOINT ["node", "scripts/server.ts"]
CMD ["start", "/data/kitchen-sink", "--listen", "0.0.0.0"]
