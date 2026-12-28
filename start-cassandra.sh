#!/usr/bin/env bash
# Downloads the arm64v8/cassandra image and starts a single-node server.
# Settings can be overridden, e.g.: MAX_HEAP_SIZE=1G ./start-cassandra.sh
# (they only take effect when the container is first created).
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

IMAGE="${IMAGE:-arm64v8/cassandra:5.0}"
CONTAINER_NAME="${CONTAINER_NAME:-cassandra1}"
NODE_IP="${NODE_IP:-127.0.1.1}"
DATA_DIR="${DATA_DIR:-$SCRIPT_DIR/database1}"
MAX_HEAP_SIZE="${MAX_HEAP_SIZE:-2G}"
WAIT_SECONDS="${WAIT_SECONDS:-180}"

if docker container inspect "$CONTAINER_NAME" >/dev/null 2>&1; then
    echo "Container '$CONTAINER_NAME' already exists, starting it..."
    docker start "$CONTAINER_NAME" >/dev/null
else
    echo "Downloading $IMAGE..."
    docker pull "$IMAGE"

    mkdir -p "$DATA_DIR"

    echo "Creating container '$CONTAINER_NAME'..."
    # --user keeps the files in DATA_DIR owned by the current user.
    docker run -d \
        --name "$CONTAINER_NAME" \
        --user "$(id -u):$(id -g)" \
        -p "$NODE_IP:9042:9042" \
        -v "$DATA_DIR:/var/lib/cassandra" \
        -e CASSANDRA_BROADCAST_ADDRESS="$NODE_IP" \
        -e MAX_HEAP_SIZE="$MAX_HEAP_SIZE" \
        "$IMAGE" >/dev/null
fi

echo "Waiting for Cassandra to accept connections (up to ${WAIT_SECONDS}s)..."
deadline=$((SECONDS + WAIT_SECONDS))
until docker exec "$CONTAINER_NAME" cqlsh -e "DESCRIBE CLUSTER" >/dev/null 2>&1; do
    if [[ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER_NAME")" != "true" ]]; then
        echo "Error: the container stopped. Recent logs:" >&2
        docker logs --tail 30 "$CONTAINER_NAME" >&2
        exit 1
    fi
    if ((SECONDS >= deadline)); then
        echo "Error: timed out. Check: docker logs $CONTAINER_NAME" >&2
        exit 1
    fi
    sleep 3
done

echo "Cassandra is ready at $NODE_IP:9042"
echo "  CQL shell: docker exec -it $CONTAINER_NAME cqlsh"
echo "  Stop:      docker stop $CONTAINER_NAME"
