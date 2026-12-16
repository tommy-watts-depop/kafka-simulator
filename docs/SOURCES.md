# Primary references for the selected model

The profile is fixed deliberately; these references are not a claim that 4.1 is
current. Reviewed during the v0.1 bootstrap. Future behaviour changes need a pinned
source/profile review and tests rather than silently following the latest docs.

1. [Kafka 4.1 Docker image documentation](https://kafka.apache.org/41/getting-started/docker/)
   identifies the official `apache/kafka:4.1.2` image used by the fixture.
2. [Producer settings](https://kafka.apache.org/41/configuration/producer-configs/)
   explains batching, acknowledgements, retries, and client settings. The model uses
   only a small supported subset and does not reproduce defaults generally.
3. [Topic settings](https://kafka.apache.org/41/configuration/topic-configs/)
   covers minimum ISR and related durability settings.
4. [Kafka design](https://kafka.apache.org/41/design/design/)
   provides the replication, pull-consumption, and log/offset conceptual reference.
5. [Basic operations](https://kafka.apache.org/41/operations/basic-kafka-operations/)
   covers explicit reassignment, migration throttling, verification, and cleanup.
6. [Eligible Leader Replicas](https://kafka.apache.org/41/operations/eligible-leader-replicas/)
   documents the feature's defaults and disabling it. The fixture does not inherit
   the image's default feature profile.
7. [Partition.scala at tag 4.1.2](https://github.com/apache/kafka/blob/4.1.2/core/src/main/scala/kafka/cluster/Partition.scala)
   is the implementation reference for strict minimum-ISR high-watermark gating and
   more detailed ISR eligibility omitted by this model.
8. [StorageTool.scala at tag 4.1.2](https://github.com/apache/kafka/blob/4.1.2/core/src/main/scala/kafka/tools/StorageTool.scala)
   documents accepted metadata/feature formatting flags in the actual tagged source.
9. [Official JVM Dockerfile at tag 4.1.2](https://github.com/apache/kafka/blob/4.1.2/docker/jvm/Dockerfile)
   establishes the distribution layout and container entrypoint assumptions reviewed
   when constructing the local validation fixture.

No Apache Kafka implementation source is vendored into the simulator. The Java
probe uses official client APIs available in the pinned image. Third-party jars are
copied only inside disposable Docker volumes during validation, not redistributed
inside this repository.

## Partition-expansion references (v0.2)

- Kafka 4.1 basic operations (reference 5): adding partitions, no shrinking, no
  redistribution of existing records, and keyed routing caveats.
- [Kafka 4.1 consumer configuration](https://kafka.apache.org/41/configuration/consumer-configs/):
  `auto.offset.reset` and the warning about latest offsets during partition expansion.
- [Kafka 4.1 Admin API](https://kafka.apache.org/41/javadoc/org/apache/kafka/clients/admin/Admin.html):
  `createPartitions` is the API used by the supplied live contract.
- [NewPartitions API](https://kafka.apache.org/41/javadoc/org/apache/kafka/clients/admin/NewPartitions.html):
  `increaseTo` uses the new total, not the number of additional partitions.
