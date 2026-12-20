FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY .output/public/ /srv/
# Reuse the fingerprinted preload URLs generated for the static host.
RUN awk '/^  Link:/ { print "header +Link `" substr($0, 9) "`" }' /srv/_headers \
      | sort -u > /etc/caddy/hints.caddy \
    && test -s /etc/caddy/hints.caddy \
    && caddy validate --config /etc/caddy/Caddyfile
USER 1000:1000
EXPOSE 3000
