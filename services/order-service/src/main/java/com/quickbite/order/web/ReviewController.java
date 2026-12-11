package com.quickbite.order.web;

import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.kafka.EventPublisher;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.shared.model.OrderStatus;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Pagination;
import jakarta.validation.Valid;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Reviews live here rather than in restaurant-service because only
 * order-service can verify the reviewer actually received the order. The
 * rating reaches restaurant-service over Kafka, keeping the dependency
 * one-directional (order -> restaurant).
 */
@RestController
@RequestMapping("/api/v1/reviews")
public class ReviewController {
  private final Db db;
  private final EventPublisher events;

  public ReviewController(Db db, EventPublisher events) {
    this.db = db;
    this.events = events;
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> submit(@AuthenticationPrincipal JwtPayload user,
      @Valid @RequestBody Requests.SubmitReview body) {
    Map<String, Object> order = db.one("SELECT user_id, restaurant_id, status FROM orders WHERE id = ?",
            body.orderId())
        .orElseThrow(() -> new ApiException(404, "Order not found"));
    if (!user.userId().equals(order.get("user_id"))) {
      throw new ApiException(403, "You can only review your own orders");
    }
    if (!OrderStatus.DELIVERED.toString().equals(order.get("status"))) {
      throw new ApiException(409, "You can only review delivered orders");
    }

    // The UNIQUE constraint on order_id is the real guard; this check just
    // turns the common case into a friendly message.
    if (!db.query("SELECT id FROM reviews WHERE order_id = ?", body.orderId()).isEmpty()) {
      throw new ApiException(409, "You have already reviewed this order");
    }

    Map<String, Object> review;
    try {
      review = db.one("""
          INSERT INTO reviews (order_id, user_id, restaurant_id, rating, comment)
          VALUES (?,?,?,?,?) RETURNING *""",
          body.orderId(), user.userId(), order.get("restaurant_id"), body.rating(), body.comment()).orElseThrow();
    } catch (DuplicateKeyException e) {
      // Another request reviewed this order between the check and the insert.
      throw new ApiException(409, "You have already reviewed this order");
    }

    Map<String, Object> event = new LinkedHashMap<>();
    event.put("reviewId", review.get("id"));
    event.put("orderId", body.orderId());
    event.put("restaurantId", order.get("restaurant_id"));
    event.put("userId", user.userId());
    event.put("rating", body.rating());
    event.put("timestamp", Db.iso(Instant.now()));
    events.publish(KafkaTopics.REVIEW_SUBMITTED, event);

    return ResponseEntity.status(201).body(ApiResponse.success(review, "Thanks for your review"));
  }

  /** Public: a restaurant's reviews, newest first. */
  @GetMapping("/restaurant/{restaurantId}")
  public Map<String, Object> forRestaurant(@PathVariable String restaurantId,
      @RequestParam(required = false) String page, @RequestParam(required = false) String limit) {
    Pagination paging = Pagination.parse(page, limit);
    List<Map<String, Object>> reviews = db.query("""
        SELECT id, rating, comment, created_at FROM reviews
        WHERE restaurant_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?""",
        restaurantId, paging.limit(), paging.offset());
    long total = ((Number) db.one("SELECT COUNT(*) FROM reviews WHERE restaurant_id = ?", restaurantId)
        .orElseThrow().get("count")).longValue();
    Object avg = db.one("SELECT AVG(rating)::numeric(3,2) AS avg FROM reviews WHERE restaurant_id = ?", restaurantId)
        .orElseThrow().get("avg");

    Map<String, Object> data = ApiResponse.page(reviews, total, paging.page(), paging.limit());
    data.put("averageRating", avg == null ? 0 : avg);
    return ApiResponse.success(data);
  }

  /** Lets the UI know which of the customer's orders still need a review. */
  @GetMapping("/mine")
  public Map<String, Object> mine(@AuthenticationPrincipal JwtPayload user) {
    return ApiResponse.success(db.query("SELECT order_id FROM reviews WHERE user_id = ?", user.userId())
        .stream().map(row -> row.get("order_id")).toList());
  }
}
