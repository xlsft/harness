FROM scratch
ARG TARGETARCH
COPY --chmod=755 telegram-${TARGETARCH}/telegram-bot-api /usr/local/bin/telegram-bot-api
