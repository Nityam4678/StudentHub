#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  echo "Usage: $0 {student|task} {deploy IMAGE|rollback} GHCR_USERNAME" >&2
  exit 2
}

[[ $# -ge 3 && $# -le 4 ]] || usage

app="$1"
mode="$2"
case "$app" in
  student)
    service="student-api"
    image_variable="STUDENT_API_IMAGE"
    compose_file="infrastructure/docker-compose/server-1.yml"
    compose_env="infrastructure/docker-compose/server-1.env"
    health_url="http://127.0.0.1/health"
    ;;
  task)
    service="task-api"
    image_variable="TASK_API_IMAGE"
    compose_file="infrastructure/docker-compose/server-2.yml"
    compose_env="infrastructure/docker-compose/server-2.env"
    ;;
  *)
    usage
    ;;
esac

root="$HOME/studenthub"
state_dir="$root/.deploy-state"
current_file="$state_dir/$app.current"
previous_file="$state_dir/$app.previous"

cd "$root"
[[ -f "$compose_file" && -f "$compose_env" ]] || {
  echo "Missing Compose configuration or environment file for $app" >&2
  exit 1
}

if [[ "$app" == "task" ]]; then
  bind_address="$(sed -n 's/^TASK_API_BIND_ADDRESS=//p' "$compose_env" | tail -n 1)"
  [[ "$bind_address" =~ ^[0-9.]+$ ]] || {
    echo "TASK_API_BIND_ADDRESS must be Server 2's private IPv4 address" >&2
    exit 1
  }
  health_url="http://${bind_address}:3002/health"
fi

current_image=""
if [[ -s "$current_file" ]]; then
  current_image="$(<"$current_file")"
else
  old_container="$(sudo docker compose --env-file "$compose_env" -f "$compose_file" ps --all -q "$service" | head -n 1)"
  if [[ -n "$old_container" ]]; then
    current_image="$(sudo docker inspect --format '{{.Config.Image}}' "$old_container")"
  fi
fi

if [[ "$mode" == "deploy" ]]; then
  [[ $# -eq 4 ]] || usage
  target_image="$3"
  ghcr_username="$4"
  [[ "$target_image" =~ ^ghcr\.io/[a-z0-9._/-]+:sha-[0-9a-f]{40}$ ]] || {
    echo "Deployment image must use a full commit-SHA tag from GHCR" >&2
    exit 1
  }
  previous_image="$current_image"
elif [[ "$mode" == "rollback" ]]; then
  [[ $# -eq 3 ]] || usage
  ghcr_username="$3"
  [[ -s "$previous_file" ]] || {
    echo "No previous image is recorded for $app" >&2
    exit 1
  }
  target_image="$(<"$previous_file")"
  previous_image="$current_image"
else
  usage
fi
[[ -n "$ghcr_username" ]] || usage

if [[ -z "$target_image" ]]; then
  echo "No target image is available for $app" >&2
  exit 1
fi

read -r ghcr_token || {
  echo "GHCR pull token must be sent to this script through stdin" >&2
  exit 1
}
[[ -n "$ghcr_token" ]] || {
  echo "GHCR pull token is empty" >&2
  exit 1
}

docker_config="$(mktemp -d)"
export DOCKER_CONFIG="$docker_config"

compose_with_image() {
  local image="$1"
  shift
  sudo env "DOCKER_CONFIG=$DOCKER_CONFIG" "$image_variable=$image" \
    docker compose --env-file "$compose_env" -f "$compose_file" "$@"
}

save_image_reference() {
  local image="$1"
  local temporary_file
  temporary_file="$(mktemp "${compose_env}.tmp.XXXXXX")"

  if ! awk -v key="$image_variable" -v value="$image" '
    BEGIN {
      prefix = key "="
      updated = 0
    }
    index($0, prefix) == 1 {
      if (!updated) {
        print prefix value
        updated = 1
      }
      next
    }
    { print }
    END {
      if (!updated) print prefix value
    }
  ' "$compose_env" > "$temporary_file"; then
    rm -f -- "$temporary_file"
    return 1
  fi

  chmod --reference="$compose_env" "$temporary_file"
  mv -f -- "$temporary_file" "$compose_env"
}

cleanup() {
  sudo env "DOCKER_CONFIG=$DOCKER_CONFIG" docker logout ghcr.io >/dev/null 2>&1 || true
  rm -rf -- "$docker_config"
}

rollback_on_error() {
  local status=$?
  trap - EXIT

  if [[ $status -ne 0 ]]; then
    if [[ -n "$previous_image" ]]; then
      echo "Deployment failed; restoring $app image $previous_image" >&2
      if ! compose_with_image "$previous_image" up -d --no-deps --no-build \
        --wait --wait-timeout 120 "$service"; then
        echo "Automatic rollback failed; previous image remains available locally." >&2
      elif [[ "$app" == "student" ]] &&
        ! compose_with_image "$previous_image" restart nginx; then
        echo "Student API was restored, but Nginx could not be restarted." >&2
      fi
    else
      echo "Deployment failed; no prior container exists to restore." >&2
    fi
  fi

  cleanup
  exit "$status"
}
trap rollback_on_error EXIT

printf '%s' "$ghcr_token" | docker login ghcr.io \
  --username "$ghcr_username" --password-stdin
unset ghcr_token

if [[ "$target_image" == ghcr.io/* ]]; then
  compose_with_image "$target_image" pull "$service"
else
  sudo env "DOCKER_CONFIG=$DOCKER_CONFIG" docker image inspect "$target_image" >/dev/null
fi

compose_with_image "$target_image" up -d --no-deps --no-build \
  --wait --wait-timeout 120 "$service"
if [[ "$app" == "student" ]]; then
  # Nginx resolves the Student API's Docker DNS name when it starts.
  compose_with_image "$target_image" restart nginx
fi
curl --fail --silent --show-error --retry 5 --retry-connrefused \
  --retry-delay 3 --max-time 10 "$health_url"

mkdir -p "$state_dir"
save_image_reference "$target_image"
if [[ -n "$previous_image" && "$previous_image" != "$target_image" ]]; then
  printf '%s\n' "$previous_image" > "$previous_file.tmp"
  mv -f "$previous_file.tmp" "$previous_file"
fi
printf '%s\n' "$target_image" > "$current_file.tmp"
mv -f "$current_file.tmp" "$current_file"

trap - EXIT
cleanup
echo "Deployed $app image $target_image"
