/** Docker examples shared by the setup guide and the landing page. */
export const commands = {
  local: 'docker run -d --name harness -p 127.0.0.1:3000:3000 -v harness-data:/data --stop-timeout 20 ghcr.io/xlsft/harness:latest',
  compose: `services:
  harness:
    image: ghcr.io/xlsft/harness:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
    volumes:
      - harness-data:/data
    environment:
      HARNESS_PUBLIC_URL: https://harness.example.com
      HARNESS_TRUST_PROXY: "true"
      HARNESS_ADMIN_EMAIL: you@example.com
      HARNESS_ADMIN_PASSWORD: \${HARNESS_ADMIN_PASSWORD}
      HARNESS_SECRET: \${HARNESS_SECRET}
    stop_grace_period: 20s

volumes:
  harness-data:`,
  up: 'docker compose up -d',
  image: 'docker build -f deploy/Dockerfile.agent -t harness-agent .',
  runner: `sudo install -d /var/lib/harness-runner/cache
HARNESS_SERVER_URL=https://harness.example.com docker compose -f compose.runner.yml up -d`,
  upgrade: `docker compose pull
docker compose up -d
docker compose logs --tail 80 harness`,
  logs: `docker ps -a --filter name=harness
docker logs --tail 80 harness`
} as const
