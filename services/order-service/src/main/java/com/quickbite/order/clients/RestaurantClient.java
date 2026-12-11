package com.quickbite.order.clients;

import com.fasterxml.jackson.databind.JsonNode;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.http.ServiceHttp;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Component;

/** Restaurant and menu lookups, through restaurant-service's public API. */
@Component
public class RestaurantClient {
  private final String baseUrl = Env.get("RESTAURANT_SERVICE_URL", "http://localhost:3002");
  private final ServiceHttp http;

  public RestaurantClient(ServiceHttp http) {
    this.http = http;
  }

  /** The restaurant document, or null if restaurant-service does not have it. */
  public JsonNode restaurant(String restaurantId) {
    ServiceHttp.Reply reply = http.get(baseUrl + "/api/v1/restaurants/" + ServiceHttp.segment(restaurantId));
    return reply.ok() ? reply.data() : null;
  }

  /** The restaurant's available menu items (empty if it has none or is unknown). */
  public List<JsonNode> menuItems(String restaurantId) {
    ServiceHttp.Reply reply = http.get(baseUrl + "/api/v1/menus/" + ServiceHttp.segment(restaurantId));
    List<JsonNode> items = new ArrayList<>();
    if (reply.ok()) reply.data().forEach(items::add);
    return items;
  }
}
