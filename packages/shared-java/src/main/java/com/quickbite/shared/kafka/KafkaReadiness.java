package com.quickbite.shared.kafka;

import java.time.Instant;
import java.util.Collection;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.DescribeClusterOptions;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.common.TopicPartition;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.kafka.listener.ConsumerAwareRebalanceListener;

/**
 * What /health reports about Kafka: is the broker reachable, and - for a
 * service that consumes - has the consumer actually joined its group and been
 * given partitions?
 *
 * The second half matters. A consumer that has not been assigned yet would
 * miss an event published right now, so a service only calls itself healthy
 * once it would really receive one. CI waits on exactly that before it runs
 * the smoke test.
 */
public class KafkaReadiness implements ConsumerAwareRebalanceListener {
  private final KafkaAdmin admin;
  private final boolean consumes;
  private final AtomicBoolean assigned = new AtomicBoolean(false);
  private volatile Instant brokerCheckedAt = Instant.EPOCH;
  private volatile boolean brokerReachable;

  public KafkaReadiness(KafkaAdmin admin, boolean consumes) {
    this.admin = admin;
    this.consumes = consumes;
  }

  /** Null when ready, otherwise what is not ready yet. */
  public String problem() {
    if (!brokerReachable()) return "Kafka not connected";
    if (consumes && !assigned.get()) return "Kafka consumer not connected";
    return null;
  }

  private boolean brokerReachable() {
    // Cached briefly: a health check polled every few seconds should not open
    // an admin connection each time.
    if (Instant.now().isBefore(brokerCheckedAt.plusSeconds(5))) return brokerReachable;
    try (AdminClient client = AdminClient.create(admin.getConfigurationProperties())) {
      client.describeCluster(new DescribeClusterOptions().timeoutMs(3000)).nodes().get(4, TimeUnit.SECONDS);
      brokerReachable = true;
    } catch (Exception e) {
      brokerReachable = false;
    }
    brokerCheckedAt = Instant.now();
    return brokerReachable;
  }

  @Override
  public void onPartitionsAssigned(Consumer<?, ?> consumer, Collection<TopicPartition> partitions) {
    if (!partitions.isEmpty()) assigned.set(true);
  }
}
