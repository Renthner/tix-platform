#!/usr/bin/env bash
# TIX Platform - public demo kit: wipes the demo and seeds it again (docs/operations/DEMO.md).
#
#   ./reset-demo.sh            stop the application, remove its volumes, start it, seed the demo
#   ./reset-demo.sh --pull     fetch the newest image of TIX_VERSION first (update + reset)
#
# Run by the systemd timer (tix-demo-reset.timer) or by hand. Safe to repeat: a run that starts
# while another one is busy exits at once (lock); a failed run can simply be started again. Caddy
# and its certificate volumes are never touched (Let's Encrypt limits how often a certificate is
# issued), nor is cloudflared (Cloudflare Tunnel variant), so visitors see a short "being reset"
# page meanwhile. Output goes to the terminal / journal and to reset.log next to this script.
set -Eeuo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

PULL=0
for arg in "$@"; do
  case "$arg" in
    --pull) PULL=1 ;;
    -h | --help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      echo "unknown option: $arg (use --pull or --help)" >&2
      exit 2
      ;;
  esac
done

LOG_FILE="$DIR/reset.log"
# Keep the log small: start a new one above 5 MB.
if [ -f "$LOG_FILE" ] && [ "$(wc -c <"$LOG_FILE")" -gt 5242880 ]; then
  mv -f "$LOG_FILE" "$LOG_FILE.1"
fi
exec > >(tee -a "$LOG_FILE") 2>&1

log() { printf '%s [reset-demo] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
trap 'log "FAILED (line $LINENO) - see the messages above, then run ./reset-demo.sh again"' ERR

exec 9>"$DIR/.reset.lock"
if ! flock -n 9; then
  log "another reset is running - nothing to do"
  exit 0
fi

for f in docker-compose.yml docker-compose.override.yml Caddyfile .env; do
  if [ ! -f "$f" ]; then
    log "missing $DIR/$f (see DEMO.md)"
    exit 1
  fi
done
env_value() { sed -n "s/^$1=//p" .env | tail -n1 | tr -d '[:space:]'; }
# Cloudflare Tunnel variant: COMPOSE_FILE in .env names the files (the override is then no longer
# read automatically, so it must be listed too).
COMPOSE_FILES="$(env_value COMPOSE_FILE)"
if [ -n "$COMPOSE_FILES" ]; then
  IFS=':' read -r -a listed <<<"$COMPOSE_FILES"
  for f in "${listed[@]}"; do
    if [ ! -f "$f" ]; then
      log "COMPOSE_FILE in .env names $f, but $DIR/$f is missing (see DEMO.md)"
      exit 1
    fi
  done
  # Docker would create a missing bind-mount source as an empty folder.
  if [[ ":$COMPOSE_FILES:" == *":docker-compose.tunnel.yml:"* ]] && [ ! -f Caddyfile.tunnel ]; then
    log "missing $DIR/Caddyfile.tunnel (needed by docker-compose.tunnel.yml, see DEMO.md)"
    exit 1
  fi
fi

PROJECT="$(env_value COMPOSE_PROJECT_NAME)"
if [ -z "$PROJECT" ]; then
  log "set COMPOSE_PROJECT_NAME in .env (e.g. tix-demo)"
  exit 1
fi

# The volumes carry this folder as a label (docker-compose.override.yml): a reset never removes
# the volumes of another stack that happens to use the same project name.
export TIX_DEMO_KIT_DIR="$DIR"
compose() { docker compose --project-directory "$DIR" "$@"; }

# Never wipe an installation that is not a demo: the effective configuration (all compose files,
# .env) must switch demo mode on for the application.
if ! compose config tix 2>/dev/null | grep -Eq "^[[:space:]]+TIX_DEMO_MODE: [\"']?1[\"']?[[:space:]]*$"; then
  log "the compose configuration does not switch demo mode on (docker-compose.override.yml missing from COMPOSE_FILE?) - refusing to wipe this installation"
  exit 1
fi

# Containers of this project name that were started from another folder: refuse.
foreign="$(docker ps -a --filter "label=com.docker.compose.project=$PROJECT"   --format '{{.Label "com.docker.compose.project.working_dir"}}' | sort -u | grep -vxF "$DIR" || true)"
if [ -n "$foreign" ]; then
  log "project $PROJECT also has containers from $foreign - refusing (use another COMPOSE_PROJECT_NAME)"
  exit 1
fi

started=$(date +%s)
log "reset of project $PROJECT starts"
if [ "$PULL" = 1 ]; then
  log "pulling images"
  compose pull --quiet
fi

log "stopping the application (Caddy keeps answering)"
compose rm --stop --force tix postgres redis mailpit

VOLUMES="tix-data postgres-data redis-data"
for volume in $VOLUMES; do
  name="${PROJECT}_${volume}"
  docker volume inspect "$name" >/dev/null 2>&1 || continue
  owner="$(docker volume inspect --format '{{ index .Labels "org.tix.demo.kit-dir" }}' "$name")"
  if [ "$owner" != "$DIR" ]; then
    log "volume $name was not created by this demo kit ($DIR; label: ${owner:-none}) - refusing to remove it"
    exit 1
  fi
  docker volume rm "$name" >/dev/null
  log "removed volume $name"
done

log "starting (the migrations run on the empty database)"
# Wait for everything except cloudflared: it has no health check and only needs the internet - a
# Cloudflare hiccup or a wrong token must not fail the reset (it restarts by itself).
mapfile -t SERVICES < <(compose config --services | grep -vx cloudflared)
compose up -d --wait --wait-timeout 900 "${SERVICES[@]}"
compose up -d
for volume in $VOLUMES; do
  if ! docker volume inspect "${PROJECT}_${volume}" >/dev/null 2>&1; then
    log "volume ${PROJECT}_${volume} is missing after the start - check docker-compose.override.yml"
    exit 1
  fi
done

log "seeding the demo"
seed_log="$(mktemp)"
compose run --rm -T tix demo-seed --yes-create-demo-data | tee "$seed_log"
# After a wipe the seed must really create the demo (not find old data).
if ! grep -q '^demo-seed: done' "$seed_log"; then
  rm -f "$seed_log"
  log "demo-seed did not create a fresh demo (old data survived the wipe?) - check the volumes"
  exit 1
fi
rm -f "$seed_log"

if compose config --services | grep -qx cloudflared; then
  if [ -z "$(compose ps --status running --quiet cloudflared)" ]; then
    log "WARNING: cloudflared is not running - visitors cannot reach the demo (docker compose logs cloudflared; TUNNEL_TOKEN in .env?)"
  fi
fi

log "done in $(($(date +%s) - started)) s"
