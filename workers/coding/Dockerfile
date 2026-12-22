FROM node:22.22.0-bookworm-slim AS js
FROM debian:13.1-slim
COPY --from=js /usr/local/bin/node /usr/local/bin/node
RUN rm /etc/apt/sources.list.d/debian.sources && echo 'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20261101T000000Z trixie main' >/etc/apt/sources.list && apt-get update && apt-get install --no-install-recommends -y gcc g++ libc6-dev python3 openjdk-21-jdk-headless && rm -rf /var/lib/apt/lists/*
ENV LANG=C.UTF-8
USER 65534:65534
