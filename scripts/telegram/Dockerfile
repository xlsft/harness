# syntax=docker/dockerfile:1
ARG DEBIAN_TAG=trixie-slim
# Telegram Bot API 10.5, built with its pinned TDLib submodule.
FROM debian:${DEBIAN_TAG} AS telegram-build
ARG TELEGRAM_REVISION=5df614c91dab8662cfbb24a501ec89949fdcfebb
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates git g++ make cmake gperf libssl-dev zlib1g-dev
WORKDIR /telegram
RUN git init && git fetch --depth=1 https://github.com/tdlib/telegram-bot-api.git "$TELEGRAM_REVISION" \
    && git checkout FETCH_HEAD && git submodule update --init --recursive --depth=1 \
    && cmake -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX=/out \
    && cmake --build build --target install --parallel 2 && strip /out/bin/telegram-bot-api \
    && /out/bin/telegram-bot-api --version

FROM scratch AS telegram-export
ARG TARGETARCH
COPY --from=telegram-build /out/bin/telegram-bot-api /telegram-${TARGETARCH}/telegram-bot-api
