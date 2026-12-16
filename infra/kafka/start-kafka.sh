#!/usr/bin/env bash
# Disposable validation fixture only. No external listeners, credentials or production data.
set -euo pipefail
: "${NODE_ID:?NODE_ID required}" "${NODE_ROLE:?NODE_ROLE required}"
config=/tmp/flight-lab.properties
cat > "$config" <<PROPERTIES
process.roles=${NODE_ROLE}
node.id=${NODE_ID}
controller.quorum.voters=101@controller-1:9093,102@controller-2:9093,103@controller-3:9093
controller.listener.names=CONTROLLER
listener.security.protocol.map=PLAINTEXT:PLAINTEXT,CONTROLLER:PLAINTEXT
inter.broker.listener.name=PLAINTEXT
log.dirs=/var/lib/kafka/data
num.partitions=6
default.replication.factor=3
min.insync.replicas=2
unclean.leader.election.enable=false
auto.create.topics.enable=false
offsets.topic.replication.factor=3
transaction.state.log.replication.factor=3
transaction.state.log.min.isr=2
group.initial.rebalance.delay.ms=0
PROPERTIES
if [ "$NODE_ROLE" = controller ]; then
  echo 'listeners=CONTROLLER://0.0.0.0:9093' >> "$config"
else
  printf 'listeners=PLAINTEXT://0.0.0.0:9092\nadvertised.listeners=PLAINTEXT://broker-%s:9092\n' "$NODE_ID" >> "$config"
fi
# Pin metadata and feature levels rather than relying on image defaults.
/opt/kafka/bin/kafka-storage.sh format --ignore-formatted \
  --cluster-id 'MkU3OEVBNTcwNTJENDM2Qk' --config "$config" \
  --release-version 4.0-IV3 --feature eligible.leader.replicas.version=0 --feature kraft.version=0
exec /opt/kafka/bin/kafka-server-start.sh "$config"
