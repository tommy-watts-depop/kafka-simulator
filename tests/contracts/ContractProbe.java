/* Compiled by the Java source-file launcher against jars from apache/kafka:4.1.2.
 * Throws on any unexpected outcome. No external JSON, build or test dependency.
 */
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.apache.kafka.clients.admin.*;
import org.apache.kafka.clients.consumer.*;
import org.apache.kafka.clients.producer.*;
import org.apache.kafka.common.*;
import org.apache.kafka.common.config.ConfigResource;
import org.apache.kafka.common.errors.*;
import org.apache.kafka.common.serialization.StringSerializer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.server.common.MetadataVersion;

public class ContractProbe {
  static final String TOPIC = "flight-lab-contract";
  static final String BOOTSTRAP = System.getenv().getOrDefault("BOOTSTRAP_SERVERS", "broker-1:9092,broker-2:9092,broker-3:9092");
  static final TopicPartition P0 = new TopicPartition(TOPIC, 0);
  static Properties properties() {
    Properties p = new Properties();
    p.put("bootstrap.servers", BOOTSTRAP);
    p.put("client.id", "flight-lab-contract");
    p.put("default.api.timeout.ms", "20000");
    return p;
  }
  static void require(boolean condition, String message) {
    if (!condition) throw new AssertionError(message);
  }
  interface CheckedCondition { boolean get() throws Exception; }
  static void eventually(String description, CheckedCondition condition) throws Exception {
    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(90);
    Exception last = null;
    while (System.nanoTime() < deadline) {
      try { if (condition.get()) return; } catch (Exception ex) { last = ex; }
      Thread.sleep(1000);
    }
    throw new AssertionError("Timed out waiting for " + description, last);
  }
  static TopicDescription describe(Admin admin) throws Exception {
    return admin.describeTopics(List.of(TOPIC)).allTopicNames().get(20, TimeUnit.SECONDS).get(TOPIC);
  }
  static void awaitIsr(Admin admin, int count) throws Exception {
    eventually("ISR=" + count + " on all partitions", () -> describe(admin).partitions().stream()
        .allMatch(p -> p.isr().size() == count && p.leader() != null && p.leader().id() > 0));
  }
  static void profile(Admin admin) throws Exception {
    var features = admin.describeFeatures().featureMetadata().get(20, TimeUnit.SECONDS).finalizedFeatures();
    var elr = features.get("eligible.leader.replicas.version");
    require(elr == null || elr.maxVersionLevel() == 0, "ELR must be disabled");
    var metadata = features.get("metadata.version");
    require(metadata != null && metadata.maxVersionLevel() == MetadataVersion.fromVersionString("4.0-IV3").featureLevel(), "Unexpected metadata profile");
  }
  static void setup(Admin admin) throws Exception {
    profile(admin);
    Map<Integer,List<Integer>> assignment = new LinkedHashMap<>();
    for (int p = 0; p < 6; p++) assignment.put(p, List.of(p % 3 + 1, (p + 1) % 3 + 1, (p + 2) % 3 + 1));
    admin.createTopics(List.of(new NewTopic(TOPIC, assignment).configs(Map.of(
        "min.insync.replicas", "2", "unclean.leader.election.enable", "false")))).all().get(30, TimeUnit.SECONDS);
    awaitIsr(admin, 3);
  }
  static void produce(boolean expectRejection, String phase) throws Exception {
    Properties p = properties();
    p.put("key.serializer", StringSerializer.class.getName()); p.put("value.serializer", StringSerializer.class.getName());
    p.put("acks", "all"); p.put("enable.idempotence", "false"); p.put("retries", "0");
    p.put("linger.ms", "0"); p.put("request.timeout.ms", "3000"); p.put("delivery.timeout.ms", "5000"); p.put("max.block.ms", "6000");
    try (KafkaProducer<String,String> producer = new KafkaProducer<>(p)) {
      if (expectRejection) {
        try { producer.send(new ProducerRecord<>(TOPIC, 0, "blocked", "must-not-be-acknowledged")).get(10, TimeUnit.SECONDS); }
        catch (ExecutionException ex) {
          Throwable cause = ex.getCause();
          require(cause instanceof NotEnoughReplicasException || cause instanceof NotEnoughReplicasAfterAppendException,
              "Expected an ISR rejection, not a generic timeout/network failure: " + cause);
          return;
        }
        throw new AssertionError("Write unexpectedly acknowledged below minimum ISR");
      }
      for (int n = 0; n < 12; n++) producer.send(new ProducerRecord<>(TOPIC, n % 6, phase + n, phase + ":" + n)).get(10, TimeUnit.SECONDS);
    }
  }
  static void read(int expected) throws Exception {
    Properties p = properties(); p.put("group.id", "flight-lab-probe"); p.put("group.protocol", "classic");
    p.put("key.deserializer", StringDeserializer.class.getName()); p.put("value.deserializer", StringDeserializer.class.getName());
    p.put("enable.auto.commit", "false"); p.put("auto.offset.reset", "earliest");
    try (KafkaConsumer<String,String> consumer = new KafkaConsumer<>(p)) {
      List<TopicPartition> partitions = new ArrayList<>(); for (int n = 0; n < 6; n++) partitions.add(new TopicPartition(TOPIC, n));
      consumer.assign(partitions); consumer.seekToBeginning(partitions);
      Set<String> keys = new HashSet<>(); long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
      while (keys.size() < expected && System.nanoTime() < deadline) for (var record : consumer.poll(Duration.ofMillis(500))) keys.add(record.key());
      require(keys.size() == expected, "Expected " + expected + " unique acknowledged records; found " + keys.size());
      consumer.commitSync();
    }
  }
  static Collection<AlterConfigOp> throttleOps(boolean enable, boolean topic) {
    List<AlterConfigOp> ops = new ArrayList<>();
    String[] keys = topic ? new String[]{"leader.replication.throttled.replicas", "follower.replication.throttled.replicas"}
        : new String[]{"leader.replication.throttled.rate", "follower.replication.throttled.rate"};
    for (int n = 0; n < keys.length; n++) {
      String value = enable ? (topic ? (n == 0 ? "0:1,0:2,0:3" : "0:4") : "1048576") : null;
      ops.add(new AlterConfigOp(new ConfigEntry(keys[n], value), enable ? AlterConfigOp.OpType.SET : AlterConfigOp.OpType.DELETE));
    }
    return ops;
  }
  static void throttle(Admin admin, boolean enable) throws Exception {
    Map<ConfigResource,Collection<AlterConfigOp>> changes = new LinkedHashMap<>();
    for (int n = 1; n <= 4; n++) changes.put(new ConfigResource(ConfigResource.Type.BROKER, String.valueOf(n)), throttleOps(enable, false));
    changes.put(new ConfigResource(ConfigResource.Type.TOPIC, TOPIC), throttleOps(enable, true));
    admin.incrementalAlterConfigs(changes).all().get(30, TimeUnit.SECONDS);
    if (!enable) {
      var configs = admin.describeConfigs(changes.keySet()).all().get(20, TimeUnit.SECONDS);
      for (var resource : changes.keySet()) for (var op : changes.get(resource)) {
        var entry = configs.get(resource).get(op.configEntry().name());
        require(entry == null || (entry.source() != ConfigEntry.ConfigSource.DYNAMIC_BROKER_CONFIG && entry.source() != ConfigEntry.ConfigSource.DYNAMIC_TOPIC_CONFIG), "Throttle remains configured");
      }
    }
  }
  static void reassign(Admin admin) throws Exception {
    eventually("four brokers", () -> admin.describeCluster().nodes().get(20, TimeUnit.SECONDS).size() == 4);
    throttle(admin, true);
    admin.alterPartitionReassignments(Map.of(P0, Optional.of(new NewPartitionReassignment(List.of(1,2,4))))).all().get(20, TimeUnit.SECONDS);
    eventually("completed replica placement", () -> {
      var active = admin.listPartitionReassignments(Set.of(P0)).reassignments().get(20, TimeUnit.SECONDS);
      var p = describe(admin).partitions().get(0);
      return !active.containsKey(P0) && p.replicas().stream().map(Node::id).toList().equals(List.of(1,2,4))
          && new HashSet<>(p.isr().stream().map(Node::id).toList()).equals(Set.of(1,2,4));
    });
    throttle(admin, false);
    read(36);
  }
  static Map<TopicPartition,Long> ends(Admin admin, List<TopicPartition> partitions) throws Exception {
    Map<TopicPartition,OffsetSpec> request = new LinkedHashMap<>();
    for (var p : partitions) request.put(p, OffsetSpec.latest());
    var result = admin.listOffsets(request).all().get(20, TimeUnit.SECONDS);
    Map<TopicPartition,Long> offsets = new LinkedHashMap<>();
    for (var p : partitions) offsets.put(p, result.get(p).offset());
    return offsets;
  }
  static void expand(Admin admin) throws Exception {
    var before = describe(admin);
    int oldCount = before.partitions().size(), newCount = oldCount + 2;
    List<TopicPartition> oldPartitions = new ArrayList<>();
    for (int i = 0; i < oldCount; i++) oldPartitions.add(new TopicPartition(TOPIC, i));
    var oldEnds = ends(admin, oldPartitions);
    Properties cp = properties();
    cp.put("group.id", "flight-lab-expansion"); cp.put("group.protocol", "classic");
    cp.put("key.deserializer", StringDeserializer.class.getName()); cp.put("value.deserializer", StringDeserializer.class.getName());
    cp.put("enable.auto.commit", "false"); cp.put("auto.offset.reset", "earliest"); cp.put("metadata.max.age.ms", "1000");
    try (KafkaConsumer<String,String> consumer = new KafkaConsumer<>(cp)) {
      consumer.subscribe(List.of(TOPIC));
      eventually("initial subscription assignments", () -> { consumer.poll(Duration.ofMillis(250)); return consumer.assignment().size() == oldCount; });
      admin.createPartitions(Map.of(TOPIC, NewPartitions.increaseTo(newCount))).all().get(30, TimeUnit.SECONDS);
      eventually("expanded topic metadata", () -> describe(admin).partitions().size() == newCount);
      awaitIsr(admin, 3);
      var after = describe(admin);
      for (int i = 0; i < oldCount; i++) {
        require(before.partitions().get(i).replicas().stream().map(Node::id).toList().equals(after.partitions().get(i).replicas().stream().map(Node::id).toList()), "Existing replica assignment changed");
      }
      require(ends(admin, oldPartitions).equals(oldEnds), "Existing log ends changed during expansion without production");
      List<TopicPartition> additions = new ArrayList<>();
      for (int i = oldCount; i < newCount; i++) {
        additions.add(new TopicPartition(TOPIC, i));
        require(after.partitions().get(i).replicas().size() == 3, "New partition replication factor changed");
      }
      require(ends(admin, additions).values().stream().allMatch(offset -> offset == 0L), "New partitions must start empty");
      var resource = new ConfigResource(ConfigResource.Type.TOPIC, TOPIC);
      require(admin.describeConfigs(List.of(resource)).all().get(20, TimeUnit.SECONDS).get(resource).get("min.insync.replicas").value().equals("2"), "Minimum ISR changed");
      boolean rejected = false;
      try { admin.createPartitions(Map.of(TOPIC, NewPartitions.increaseTo(oldCount))).all().get(20, TimeUnit.SECONDS); }
      catch (ExecutionException ex) { require(ex.getCause() instanceof InvalidPartitionsException, "Unexpected shrink failure: " + ex.getCause()); rejected = true; }
      require(rejected, "Shrinking unexpectedly succeeded");
      // Compare eventual discovery, never the simulator's illustrative millisecond delays.
      eventually("subscription discovers additional partitions", () -> { consumer.poll(Duration.ofMillis(250)); return consumer.assignment().size() == newCount; });
      Properties pp = properties();
      pp.put("key.serializer", StringSerializer.class.getName()); pp.put("value.serializer", StringSerializer.class.getName()); pp.put("acks", "all");
      try (KafkaProducer<String,String> producer = new KafkaProducer<>(pp)) {
        producer.send(new ProducerRecord<>(TOPIC, newCount - 1, "expanded", "new-partition-marker")).get(20, TimeUnit.SECONDS);
      }
      eventually("read new partition after subscription rebalance", () -> {
        for (var record : consumer.poll(Duration.ofMillis(250))) if ("new-partition-marker".equals(record.value()) && record.partition() == newCount - 1) return true;
        return false;
      });
      require(ends(admin, oldPartitions).equals(oldEnds), "Writing the new partition changed old logs");
    }
  }

  public static void main(String[] args) throws Exception {
    if (args.length < 1) throw new IllegalArgumentException("Expected setup, isr, produce, reject, read, reassign or expand");
    try (Admin admin = Admin.create(properties())) {
      switch (args[0]) {
        case "setup" -> setup(admin);
        case "isr" -> awaitIsr(admin, Integer.parseInt(args[1]));
        case "produce" -> produce(false, args[1]);
        case "reject" -> produce(true, "blocked");
        case "read" -> read(Integer.parseInt(args[1]));
        case "reassign" -> reassign(admin);
        case "expand" -> expand(admin);
        default -> throw new IllegalArgumentException("Unknown operation");
      }
    }
    System.out.println("FLIGHT_RESULT={\"operation\":\"" + args[0] + "\",\"passed\":true}");
  }
}
