package com.quickbite.restaurant.kafka;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.model.Filters;
import com.quickbite.restaurant.store.Collections;
import com.quickbite.restaurant.store.Docs;
import com.quickbite.restaurant.store.RestaurantCache;
import com.quickbite.shared.kafka.KafkaTopics;
import java.util.List;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/** Folds each submitted review's score into its restaurant's rating. */
@Component
public class ReviewListener {
  private static final Logger log = LoggerFactory.getLogger(ReviewListener.class);

  public enum Outcome { APPLIED, IGNORED, UNKNOWN_RESTAURANT, MALFORMED }

  private final Collections collections;
  private final RestaurantCache cache;
  private final ObjectMapper mapper;

  public ReviewListener(Collections collections, RestaurantCache cache, ObjectMapper mapper) {
    this.collections = collections;
    this.cache = cache;
    this.mapper = mapper;
  }

  @KafkaListener(topics = KafkaTopics.REVIEW_SUBMITTED)
  public void onMessage(String raw) {
    if (raw == null) return;
    // A throw here would have the container retry the message, so one bad
    // event must not stall the partition.
    try {
      handle(raw);
    } catch (Exception e) {
      log.error("Failed to process review.submitted: {}", e.toString());
    }
  }

  public Outcome handle(String raw) {
    JsonNode event;
    try {
      event = mapper.readTree(raw);
    } catch (Exception e) {
      log.error("Failed to process review.submitted: unparseable message");
      return Outcome.MALFORMED;
    }

    // A rating outside 1-5 would skew the average permanently, and the
    // producer is a separate service - so the bound is re-checked here.
    JsonNode restaurantId = event.path("restaurantId");
    JsonNode rating = event.path("rating");
    if (!restaurantId.isTextual() || restaurantId.asText().isEmpty() || !rating.isNumber()) return Outcome.IGNORED;
    double value = rating.asDouble();
    if (value != Math.rint(value) || value < 1 || value > 5) {
      log.error("review.submitted carried an out-of-range rating: {}", rating);
      return Outcome.IGNORED;
    }

    String id = restaurantId.asText();
    if (!apply(id, (int) value)) {
      log.error("review.submitted for unknown restaurant {}", id);
      return Outcome.UNKNOWN_RESTAURANT;
    }

    // The new score has to be visible on the next read.
    cache.invalidateRestaurant(id);
    log.info("★ rating {} applied to {}", (int) value, id);
    return Outcome.APPLIED;
  }

  boolean apply(String restaurantId, int rating) {
    ObjectId oid = Docs.objectId(restaurantId);
    if (oid == null) return false;
    return collections.restaurants().updateOne(Filters.eq("_id", oid), ratingUpdatePipeline(rating))
        .getMatchedCount() > 0;
  }

  /**
   * One atomic pipeline update, so concurrent reviews cannot read-modify-write
   * over each other (fetch, average, save would lose one of two at once).
   */
  public static List<Document> ratingUpdatePipeline(int rating) {
    Document average = new Document("$divide", List.of(
        new Document("$add", List.of(new Document("$multiply", List.of("$rating", "$ratingCount")), rating)),
        new Document("$add", List.of("$ratingCount", 1))));
    return List.of(new Document("$set", new Document()
        .append("rating", new Document("$round", List.of(average, 2)))
        .append("ratingCount", new Document("$add", List.of("$ratingCount", 1)))));
  }
}
