package com.quickbite.shared.kafka;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.core.KafkaTemplate;

/**
 * Publishes events without ever blocking or failing the request that caused
 * them.
 *
 * The database row is already the source of truth when an event goes out, and
 * a dropped event is a far smaller problem than an order reported as failed
 * because the broker hiccupped. So publishing happens on its own thread - a
 * single thread, which keeps one instance's events in the order they were
 * raised - and a failure is logged, not thrown.
 *
 * Known gap, kept from the Node version on purpose: the order row and the event
 * are two separate writes (the dual-write problem). A transactional outbox
 * would close it.
 */
public class EventPublisher {
  private static final Logger log = LoggerFactory.getLogger(EventPublisher.class);

  private final KafkaTemplate<String, String> template;
  private final ObjectMapper mapper;
  private final ExecutorService sender = Executors.newSingleThreadExecutor(r -> {
    Thread thread = new Thread(r, "kafka-publisher");
    thread.setDaemon(true);
    return thread;
  });

  public EventPublisher(KafkaTemplate<String, String> template, ObjectMapper mapper) {
    this.template = template;
    this.mapper = mapper;
  }

  public void publish(String topic, Object payload) {
    String json;
    try {
      json = mapper.writeValueAsString(payload);
    } catch (JsonProcessingException e) {
      log.error("Could not serialise event for {}", topic, e);
      return;
    }
    sender.execute(() -> {
      try {
        template.send(topic, json).whenComplete((result, error) -> {
          if (error != null) log.error("Kafka publish error on {}: {}", topic, error.getMessage());
        });
      } catch (RuntimeException e) {
        log.error("Kafka publish error on {}: {}", topic, e.getMessage());
      }
    });
  }
}
