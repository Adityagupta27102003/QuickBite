package com.quickbite.order.clients;

import com.fasterxml.jackson.databind.JsonNode;
import com.quickbite.shared.env.Env;
import com.quickbite.shared.http.ServiceHttp;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * A user's name and phone from user-service's internal API. Null when the user
 * does not exist or user-service cannot answer; callers decide what that means
 * for the person asking.
 */
@Component
public class UserClient {
  private final String baseUrl = Env.get("USER_SERVICE_URL", "http://localhost:3001");
  private final String internalToken = Env.get("INTERNAL_API_TOKEN", "");
  private final ServiceHttp http;

  public UserClient(ServiceHttp http) {
    this.http = http;
  }

  public JsonNode contact(String userId) {
    ServiceHttp.Reply reply = http.get(baseUrl + "/internal/users/" + ServiceHttp.segment(userId) + "/contact",
        Map.of("x-internal-token", internalToken));
    return reply.ok() ? reply.data() : null;
  }
}
