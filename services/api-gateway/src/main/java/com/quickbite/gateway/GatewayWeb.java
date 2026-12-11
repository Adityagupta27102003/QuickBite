package com.quickbite.gateway;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.api.ApiResponse;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.reactive.error.ErrorWebExceptionHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.web.reactive.function.server.RouterFunction;
import org.springframework.web.reactive.function.server.RouterFunctions;
import org.springframework.web.reactive.function.server.ServerResponse;
import org.springframework.web.server.ResponseStatusException;
import reactor.core.publisher.Mono;

@Configuration
public class GatewayWeb {
  /** Which service each part of the API goes to - also what /health reports. */
  @Bean
  public RouterFunction<ServerResponse> health(
      @Value("${quickbite.services.user}") String user,
      @Value("${quickbite.services.restaurant}") String restaurant,
      @Value("${quickbite.services.order}") String order,
      @Value("${quickbite.services.notification}") String notification,
      @Value("${quickbite.services.payment}") String payment,
      @Value("${quickbite.services.tracking}") String tracking) {
    Map<String, Object> services = new LinkedHashMap<>();
    services.put("user", user);
    services.put("restaurant", restaurant);
    services.put("order", order);
    services.put("notification", notification);
    services.put("payment", payment);
    services.put("tracking", tracking);
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("status", "ok");
    body.put("service", "api-gateway");
    body.put("services", services);
    return RouterFunctions.route()
        .GET("/health", request -> ServerResponse.ok().contentType(MediaType.APPLICATION_JSON).bodyValue(body))
        .build();
  }

  /**
   * Anything no route matches gets the API's own 404 envelope; a service that
   * cannot be reached gets a 502 in the same envelope rather than a Spring
   * error page.
   */
  @Bean
  @Order(-2)
  public ErrorWebExceptionHandler apiErrors(ObjectMapper mapper) {
    return (exchange, error) -> {
      var response = exchange.getResponse();
      if (response.isCommitted()) return Mono.error(error);
      HttpStatusCode status = error instanceof ResponseStatusException rse ? rse.getStatusCode() : null;
      String message;
      if (status != null && status.value() == 404) {
        message = "Route not found";
      } else if (status != null && status.is4xxClientError()) {
        message = rse(error);
      } else {
        status = HttpStatus.BAD_GATEWAY;
        message = "Service unavailable";
      }
      response.setStatusCode(status);
      response.getHeaders().setContentType(MediaType.APPLICATION_JSON);
      byte[] bytes;
      try {
        bytes = mapper.writeValueAsBytes(ApiResponse.error(message));
      } catch (Exception e) {
        bytes = new byte[0];
      }
      return response.writeWith(Mono.just(response.bufferFactory().wrap(bytes)));
    };
  }

  private static String rse(Throwable error) {
    String reason = ((ResponseStatusException) error).getReason();
    return reason == null ? "Request failed" : reason;
  }
}
