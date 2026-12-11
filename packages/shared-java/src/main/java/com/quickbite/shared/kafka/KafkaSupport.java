package com.quickbite.shared.kafka;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.kafka.clients.admin.NewTopic;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaAdmin;
import org.springframework.kafka.core.KafkaTemplate;

/**
 * Builders for the Kafka beans every service declares the same way. Kept as
 * plain factory methods (not a component-scanned config) so each service
 * states exactly which pieces it uses.
 */
public final class KafkaSupport {
  private KafkaSupport() {}

  /**
   * Every topic, created up front. Auto-creation on first use would also work,
   * but declaring them means the first event of a fresh stack is not lost to a
   * consumer that subscribed before its topic existed.
   */
  public static KafkaAdmin.NewTopics allTopics() {
    return new KafkaAdmin.NewTopics(KafkaTopics.ALL.stream()
        .map(name -> TopicBuilder.name(name).partitions(1).replicas(1).build())
        .toArray(NewTopic[]::new));
  }

  public static EventPublisher publisher(KafkaTemplate<String, String> template, ObjectMapper mapper) {
    return new EventPublisher(template, mapper);
  }

  /**
   * The listener container factory, with the readiness tracker attached so
   * /health knows when partitions have been assigned.
   */
  public static ConcurrentKafkaListenerContainerFactory<String, String> listenerFactory(
      ConsumerFactory<String, String> consumerFactory, KafkaReadiness readiness) {
    ConcurrentKafkaListenerContainerFactory<String, String> factory = new ConcurrentKafkaListenerContainerFactory<>();
    factory.setConsumerFactory(consumerFactory);
    factory.getContainerProperties().setConsumerRebalanceListener(readiness);
    return factory;
  }
}
