package com.quickbite.tracking.clients;

import com.fasterxml.jackson.databind.JsonNode;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.http.ServiceHttp;
import com.quickbite.shared.web.ApiException;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Fetches the order as the caller, by forwarding their own bearer token.
 *
 * Deliberately not a trusted internal read: order-service already decides who
 * may see an order, and that rule is tested there. Re-implementing it here
 * would mean two copies of an authorization rule, and the copy that drifts is
 * the one that leaks. So tracking answers exactly who order-service answers.
 */
@Component
public class OrderClient {
  private static final Logger log = LoggerFactory.getLogger(OrderClient.class);
  private final String baseUrl = Env.get("ORDER_SERVICE_URL", "http://localhost:3003");
  private final ServiceHttp http;

  public OrderClient(ServiceHttp http) {
    this.http = http;
  }

  /** The order as order-service shows it to this caller; its refusal is passed on as-is. */
  public JsonNode orderAs(String orderId, String bearerToken) {
    ServiceHttp.Reply reply;
    try {
      reply = http.get(baseUrl + "/api/v1/orders/" + ServiceHttp.segment(orderId),
          Map.of("Authorization", "Bearer " + bearerToken));
    } catch (RuntimeException e) {
      log.error("order-service unreachable: {}", e.getMessage());
      throw new ApiException(503, "Order service unavailable");
    }
    if (!reply.ok()) {
      JsonNode error = reply.body().path("error");
      String message = error.isTextual() && !error.asText().isEmpty() ? error.asText() : "Order not found";
      throw new ApiException(reply.status(), message);
    }
    return reply.data();
  }
}
