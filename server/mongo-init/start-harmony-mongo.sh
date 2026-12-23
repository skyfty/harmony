#!/bin/bash
set -euo pipefail

key_file=/etc/mongodb/key/keyfile

umask 077
if [[ ! -s "$key_file" ]]; then
  openssl rand -base64 756 > "$key_file"
fi

chown mongodb:mongodb "$key_file"
chmod 0400 "$key_file"

exec /usr/local/bin/docker-entrypoint.sh mongod \
  --bind_ip_all \
  --auth \
  --keyFile "$key_file" \
  --replSet rs0
