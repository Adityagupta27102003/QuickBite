package com.quickbite.order.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.order.clients.RestaurantClient;
import com.quickbite.order.clients.UserClient;
import com.quickbite.order.domain.StateMachine;
import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.db.Db;
import com.quickbite.shared.kafka.EventPublisher;
import com.quickbite.shared.kafka.KafkaTopics;
import com.quickbite.shared.model.OrderStatus;
import com.quickbite.shared.model.PaymentMethod;
import com.quickbite.shared.model.PaymentStatus;
import com.quickbite.shared.model.UserRole;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.util.Js;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Pagination;
import jakarta.validation.Valid;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/orders")
public class OrderController {
  static final Map<OrderStatus, String> STATUS_TOPIC = Map.of(
      OrderStatus.CONFIRMED, KafkaTopics.ORDER_CONFIRMED,
      OrderStatus.PREPARING, KafkaTopics.ORDER_PREPARING,
      OrderStatus.READY, KafkaTopics.ORDER_READY,
      OrderStatus.PICKED_UP, KafkaTopics.ORDER_PICKED_UP,
      OrderStatus.DELIVERED, KafkaTopics.ORDER_DELIVERED,
      OrderStatus.CANCELLED, KafkaTopics.ORDER_CANCELLED);

  private static final String WITH_ITEMS = """
      SELECT o.*, COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
      FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
      """;

  private final Db db;
  private final RestaurantClient restaurants;
  private final UserClient users;
  private final EventPublisher events;
  private final ObjectMapper mapper;

  public OrderController(Db db, RestaurantClient restaurants, UserClient users, EventPublisher events,
      ObjectMapper mapper) {
    this.db = db;
    this.restaurants = restaurants;
    this.users = users;
    this.events = events;
    this.mapper = mapper;
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> place(@AuthenticationPrincipal JwtPayload user,
      @Valid @RequestBody Requests.PlaceOrder body) {
    JsonNode restaurant = restaurants.restaurant(body.restaurantId());
    if (restaurant == null) throw new ApiException(404, "Restaurant not found");
    if (!restaurant.path("isOpen").asBoolean(false)) throw new ApiException(409, "Restaurant is currently closed");
    String restaurantCity = restaurant.path("address").path("city").asText("");
    if (!restaurantCity.strip().toLowerCase(Locale.ROOT)
        .equals(body.deliveryAddress().city().strip().toLowerCase(Locale.ROOT))) {
      throw new ApiException(409, "This restaurant only delivers within " + restaurantCity);
    }

    Map<String, JsonNode> menuById = new HashMap<>();
    for (JsonNode item : restaurants.menuItems(body.restaurantId())) menuById.put(item.path("_id").asText(), item);

    List<Map<String, Object>> orderItems = new ArrayList<>();
    double subtotal = 0;
    for (Requests.Item item : body.items()) {
      JsonNode menuItem = menuById.get(item.menuItemId());
      if (menuItem == null) {
        throw new ApiException(400, "Menu item " + item.menuItemId() + " not found on this restaurant");
      }
      if (!menuItem.path("isAvailable").asBoolean(false)) {
        throw new ApiException(409, menuItem.path("name").asText() + " is currently unavailable");
      }
      double price = menuItem.path("price").asDouble();
      subtotal += price * item.quantity();
      Map<String, Object> line = new LinkedHashMap<>();
      line.put("menuItemId", item.menuItemId());
      line.put("name", menuItem.path("name").asText());
      line.put("price", price);
      line.put("quantity", item.quantity());
      if (item.customizations() != null) line.put("customizations", item.customizations());
      orderItems.add(line);
    }

    double minOrderAmount = restaurant.path("minOrderAmount").asDouble(0);
    if (subtotal < minOrderAmount) {
      throw new ApiException(409, "Minimum order amount is " + Js.numberToString(minOrderAmount));
    }

    double deliveryFee = restaurant.path("deliveryFee").asDouble(0);
    double totalAmount = subtotal + deliveryFee;
    JsonNode address = mapper.valueToTree(body.deliveryAddress());

    String orderId = db.transaction(() -> {
      String id = (String) db.one("""
          INSERT INTO orders (user_id, restaurant_id, status, total_amount, delivery_fee, delivery_address, payment_method, notes)
          VALUES (?,?,?,?,?,?,?,?) RETURNING id""",
          user.userId(), body.restaurantId(), OrderStatus.PENDING, totalAmount, deliveryFee, address,
          body.paymentMethod(), body.notes()).orElseThrow().get("id");
      for (Map<String, Object> line : orderItems) {
        db.update("""
            INSERT INTO order_items (order_id, menu_item_id, name, price, quantity, customizations)
            VALUES (?,?,?,?,?,?)""",
            id, line.get("menuItemId"), line.get("name"), line.get("price"), line.get("quantity"),
            line.get("customizations"));
      }
      return id;
    });

    Map<String, Object> event = new LinkedHashMap<>();
    event.put("orderId", orderId);
    event.put("userId", user.userId());
    event.put("restaurantId", body.restaurantId());
    event.put("items", orderItems.stream().map(line -> {
      Map<String, Object> summary = new LinkedHashMap<>();
      summary.put("menuItemId", line.get("menuItemId"));
      summary.put("name", line.get("name"));
      summary.put("quantity", line.get("quantity"));
      summary.put("price", line.get("price"));
      return summary;
    }).toList());
    event.put("totalAmount", totalAmount);
    event.put("deliveryAddress", address);
    event.put("paymentMethod", body.paymentMethod());
    event.put("timestamp", Db.iso(Instant.now()));
    events.publish(KafkaTopics.ORDER_PLACED, event);

    Map<String, Object> data = new LinkedHashMap<>();
    data.put("id", orderId);
    data.put("status", OrderStatus.PENDING);
    data.put("totalAmount", totalAmount);
    data.put("paymentMethod", body.paymentMethod());
    data.put("items", orderItems);
    return ResponseEntity.status(201).body(ApiResponse.success(data, "Order placed successfully"));
  }

  @GetMapping("/my")
  public Map<String, Object> mine(@AuthenticationPrincipal JwtPayload user,
      @RequestParam(required = false) String page, @RequestParam(required = false) String limit) {
    Pagination paging = Pagination.parse(page, limit);
    List<Map<String, Object>> orders = db.query(WITH_ITEMS + """
        WHERE o.user_id = ?
        GROUP BY o.id
        ORDER BY o.created_at DESC
        LIMIT ? OFFSET ?""", user.userId(), paging.limit(), paging.offset());
    long total = count("SELECT COUNT(*) FROM orders WHERE user_id = ?", user.userId());
    return ApiResponse.success(ApiResponse.page(orders, total, paging.page(), paging.limit()));
  }

  /**
   * A restaurant's order list, optionally filtered by status - server-side, so
   * the live kitchen queue stays complete however long the history grows.
   */
  @GetMapping("/restaurant/{restaurantId}")
  public Map<String, Object> forRestaurant(@AuthenticationPrincipal JwtPayload user,
      @PathVariable String restaurantId, @RequestParam(required = false) String page,
      @RequestParam(required = false) String limit, @RequestParam(required = false) String status) {
    JsonNode restaurant = restaurants.restaurant(restaurantId);
    if (restaurant == null) throw new ApiException(404, "Restaurant not found");
    if (!user.userId().equals(restaurant.path("ownerId").asText())) {
      throw new ApiException(403, "You do not own this restaurant");
    }

    Pagination paging = Pagination.parse(page, limit);
    List<String> statuses = null;
    if (status != null && !status.isEmpty()) {
      statuses = Arrays.stream(status.split(",", -1)).map(String::strip).toList();
      for (String s : statuses) {
        if (OrderStatus.from(s) == null) throw new ApiException(400, "Unknown status: " + s);
      }
    }

    List<Map<String, Object>> orders;
    long total;
    if (statuses != null) {
      orders = db.query(WITH_ITEMS + """
          WHERE o.restaurant_id = ? AND o.status = ANY(?)
          GROUP BY o.id
          ORDER BY o.created_at DESC
          LIMIT ? OFFSET ?""", restaurantId, statuses, paging.limit(), paging.offset());
      total = count("SELECT COUNT(*) FROM orders WHERE restaurant_id = ? AND status = ANY(?)", restaurantId, statuses);
    } else {
      orders = db.query(WITH_ITEMS + """
          WHERE o.restaurant_id = ?
          GROUP BY o.id
          ORDER BY o.created_at DESC
          LIMIT ? OFFSET ?""", restaurantId, paging.limit(), paging.offset());
      total = count("SELECT COUNT(*) FROM orders WHERE restaurant_id = ?", restaurantId);
    }
    return ApiResponse.success(ApiResponse.page(orders, total, paging.page(), paging.limit()));
  }

  /** Unclaimed orders ready for pickup, plus this driver's own deliveries still under way. */
  @GetMapping("/available")
  public Map<String, Object> available(@AuthenticationPrincipal JwtPayload user,
      @RequestParam(required = false) String page, @RequestParam(required = false) String limit) {
    Pagination paging = Pagination.parse(page, limit);
    List<Map<String, Object>> orders = db.query(WITH_ITEMS + """
        WHERE o.status = ? OR (o.status = ? AND o.driver_id = ?)
        GROUP BY o.id
        ORDER BY o.created_at ASC
        LIMIT ? OFFSET ?""",
        OrderStatus.READY, OrderStatus.PICKED_UP, user.userId(), paging.limit(), paging.offset());
    long total = count("SELECT COUNT(*) FROM orders WHERE status = ? OR (status = ? AND driver_id = ?)",
        OrderStatus.READY, OrderStatus.PICKED_UP, user.userId());
    return ApiResponse.success(ApiResponse.page(orders, total, paging.page(), paging.limit()));
  }

  @GetMapping("/{id}")
  public Map<String, Object> get(@AuthenticationPrincipal JwtPayload user, @PathVariable String id) {
    Map<String, Object> order = db.one(WITH_ITEMS + "WHERE o.id = ? GROUP BY o.id", id)
        .orElseThrow(() -> new ApiException(404, "Order not found"));
    authorizeOrderAccess(order, user);
    return ApiResponse.success(order);
  }

  /**
   * The name and phone of the driver carrying an order, for the customer who
   * placed it - and only while the food is on its way, so a driver's number is
   * not a permanent part of anyone's order history.
   */
  @GetMapping("/{id}/driver")
  public Map<String, Object> driver(@AuthenticationPrincipal JwtPayload user, @PathVariable String id) {
    Map<String, Object> order = db.one("SELECT user_id, status, driver_id FROM orders WHERE id = ?", id)
        .orElseThrow(() -> new ApiException(404, "Order not found"));
    if (!user.hasRole(UserRole.CUSTOMER) || !user.userId().equals(order.get("user_id"))) {
      throw new ApiException(403, "You do not have access to this order");
    }
    if (!OrderStatus.PICKED_UP.toString().equals(order.get("status")) || order.get("driver_id") == null) {
      throw new ApiException(409, "Driver details are shared only while your order is on its way");
    }
    JsonNode contact = users.contact((String) order.get("driver_id"));
    if (contact == null) throw new ApiException(502, "Could not load the driver details");
    return ApiResponse.success(contact);
  }

  @PatchMapping("/{id}/status")
  public Map<String, Object> updateStatus(@AuthenticationPrincipal JwtPayload user, @PathVariable String id,
      @Valid @RequestBody Requests.UpdateStatus body) {
    OrderStatus next = OrderStatus.from(body.status());
    Map<String, Object> order = db.one("SELECT * FROM orders WHERE id = ?", id)
        .orElseThrow(() -> new ApiException(404, "Order not found"));
    String current = (String) order.get("status");

    List<UserRole> allowed = StateMachine.allowedRoles(OrderStatus.from(current), next);
    UserRole role = UserRole.from(user.role());
    if (allowed == null || !allowed.contains(role)) {
      throw new ApiException(409, "Cannot transition order from " + current + " to " + next);
    }

    if (role == UserRole.CUSTOMER && !user.userId().equals(order.get("user_id"))) {
      throw new ApiException(403, "You do not have access to this order");
    }
    if (role == UserRole.RESTAURANT_OWNER) {
      JsonNode restaurant = restaurants.restaurant((String) order.get("restaurant_id"));
      if (restaurant == null || !user.userId().equals(restaurant.path("ownerId").asText())) {
        throw new ApiException(403, "You do not own this restaurant");
      }
    }
    // An online order is only real once it is paid; cash is paid at the door.
    // Checked after ownership, so a stranger still gets a 403, not a hint.
    if (next == OrderStatus.CONFIRMED
        && !PaymentMethod.COD.toString().equals(order.get("payment_method"))
        && !PaymentStatus.PAID.toString().equals(order.get("payment_status"))) {
      throw new ApiException(409, "Waiting for the customer to complete payment");
    }
    if (role == UserRole.DRIVER && next == OrderStatus.DELIVERED && !user.userId().equals(order.get("driver_id"))) {
      throw new ApiException(403, "Only the driver who picked up this order can mark it delivered");
    }

    if (role == UserRole.DRIVER && next == OrderStatus.PICKED_UP) {
      // Atomic claim: the WHERE re-checks status='ready', so of two drivers
      // racing for the same order only one gets a row back.
      boolean claimed = !db.query("""
          UPDATE orders SET status = ?, driver_id = ?, updated_at = NOW()
          WHERE id = ? AND status = ? RETURNING id""",
          next, user.userId(), id, OrderStatus.READY).isEmpty();
      if (!claimed) throw new ApiException(409, "This order was already picked up by another driver");
    } else {
      db.update("UPDATE orders SET status = ?, updated_at = NOW() WHERE id = ?", next, id);
    }

    String topic = STATUS_TOPIC.get(next);
    if (topic != null) {
      // On pickup the driver is whoever just claimed it; otherwise whatever the row held.
      Object driverId = next == OrderStatus.PICKED_UP ? user.userId() : order.get("driver_id");
      Map<String, Object> event = new LinkedHashMap<>();
      event.put("orderId", id);
      event.put("userId", order.get("user_id"));
      event.put("restaurantId", order.get("restaurant_id"));
      event.put("status", next);
      if (driverId != null) event.put("driverId", driverId);
      event.put("timestamp", Db.iso(Instant.now()));
      events.publish(topic, event);

      Map<String, Object> metadata = new LinkedHashMap<>();
      metadata.put("orderId", id);
      metadata.put("status", next);
      Map<String, Object> notification = new LinkedHashMap<>();
      notification.put("userId", order.get("user_id"));
      notification.put("type", "order_update");
      notification.put("title", "Order update");
      notification.put("message", "Your order is now " + next);
      notification.put("metadata", metadata);
      notification.put("timestamp", Db.iso(Instant.now()));
      events.publish(KafkaTopics.NOTIFICATION_SEND, notification);
    }

    return ApiResponse.success(null, "Order status updated to " + next);
  }

  private void authorizeOrderAccess(Map<String, Object> order, JwtPayload user) {
    UserRole role = UserRole.from(user.role());
    if (role == UserRole.CUSTOMER) {
      if (!user.userId().equals(order.get("user_id"))) {
        throw new ApiException(403, "You do not have access to this order");
      }
      return;
    }
    if (role == UserRole.RESTAURANT_OWNER) {
      JsonNode restaurant = restaurants.restaurant((String) order.get("restaurant_id"));
      if (restaurant == null || !user.userId().equals(restaurant.path("ownerId").asText())) {
        throw new ApiException(403, "You do not have access to this order");
      }
      return;
    }
    if (role == UserRole.DRIVER) {
      // Unclaimed orders are visible to any driver deciding whether to take
      // them; once claimed, only the assigned driver.
      String status = (String) order.get("status");
      if (OrderStatus.READY.toString().equals(status)) return;
      boolean claimedState = OrderStatus.PICKED_UP.toString().equals(status)
          || OrderStatus.DELIVERED.toString().equals(status);
      if (claimedState && Objects.equals(order.get("driver_id"), user.userId())) return;
      throw new ApiException(403, "This order is not available to you");
    }
    throw new ApiException(403, "Forbidden");
  }

  private long count(String sql, Object... params) {
    return ((Number) db.one(sql, params).orElseThrow().get("count")).longValue();
  }
}
