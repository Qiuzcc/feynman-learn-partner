# Shared by application and maintenance commands. Never execute dotenv as shell.
prepare_selfhost_env() {
  if [ ! -f "$1" ] || [ -L "$1" ] || [ ! -r "$1" ]; then
    echo "无法读取自托管配置 $1，请先运行 pnpm selfhost:init" >&2
    return 1
  fi
  if ! awk '
    /^[[:space:]]*(export[[:space:]]+)?COMPOSE_PROJECT_NAME[[:space:]]*[=:]/ { invalid = 1 }
    /^[[:space:]]*(export[[:space:]]+)?SELFHOST_MODE[[:space:]]*[=:]/ {
      count++
      if ($0 !~ /^[[:space:]]*SELFHOST_MODE=1[[:space:]]*$/) invalid = 1
    }
    END { exit (invalid || count != 1) }
  ' < "$1"; then
    echo "$1 中须单独保留一行 SELFHOST_MODE=1，且不得设置 COMPOSE_PROJECT_NAME" >&2
    return 1
  fi

  # Compose gives exported variables priority over --env-file.
  unset POSTGRES_PASSWORD APP_DB_PASSWORD OBSERVABILITY_DB_PASSWORD \
    BACKEND_SECRET BACKEND_ENCRYPTION_KEY BACKEND_REGISTRATION_OPEN \
    BACKEND_OBSERVABILITY_ENABLED SELFHOST_MODE SELFHOST_DOMAIN \
    COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES COMPOSE_ENV_FILES \
    COMPOSE_DISABLE_ENV_FILE COMPOSE_PATH_SEPARATOR
}
