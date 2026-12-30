#!/usr/bin/env bash
set -Eeuo pipefail

project="${COMPOSE_PROJECT_NAME:?Set the Compose project name}"
metrics_file="${CONTAINER_HEALTH_METRICS_FILE:-/var/lib/node_exporter/textfile_collector/container_health.prom}"

[[ "$project" =~ ^[A-Za-z0-9_.-]+$ ]] || {
  echo "Invalid Compose project name" >&2
  exit 2
}

temporary_file="$(mktemp "${metrics_file}.XXXXXX")"
trap 'rm -f -- "$temporary_file"' EXIT

{
  printf '# HELP studenthub_container_running Whether a Compose container is running.\n'
  printf '# TYPE studenthub_container_running gauge\n'
  printf '# HELP studenthub_container_health Whether a health-checked Compose container is healthy.\n'
  printf '# TYPE studenthub_container_health gauge\n'

  container_ids="$(docker ps --all --quiet --filter "label=com.docker.compose.project=$project")"
  while IFS= read -r container_id; do
    [[ -n "$container_id" ]] || continue

    details="$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.service" }} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container_id")"
    read -r service state health <<< "$details"
    [[ "$service" =~ ^[A-Za-z0-9_.-]+$ ]] || {
      echo "Invalid Compose service label on container $container_id" >&2
      exit 1
    }

    running=0
    [[ "$state" == "running" ]] && running=1
    printf 'studenthub_container_running{project="%s",service="%s"} %s\n' \
      "$project" "$service" "$running"

    if [[ "$health" != "none" ]]; then
      healthy=0
      [[ "$state" == "running" && "$health" == "healthy" ]] && healthy=1
      printf 'studenthub_container_health{project="%s",service="%s"} %s\n' \
        "$project" "$service" "$healthy"
    fi
  done <<< "$container_ids"
} > "$temporary_file"

chmod 0644 "$temporary_file"
mv -f -- "$temporary_file" "$metrics_file"
trap - EXIT
