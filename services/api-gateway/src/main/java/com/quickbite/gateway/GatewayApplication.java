package com.quickbite.gateway;

import com.quickbite.shared.env.Env;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * The single public entry point: forwards /api/v1/* to the service that owns
 * it, relays the notification socket, and rate limits the API. /internal/* is
 * deliberately not routed - those endpoints are for services, not browsers.
 */
@SpringBootApplication
public class GatewayApplication {
  public static void main(String[] args) {
    Env.exportToSystemProperties();
    // One line per request, as morgan('combined') logged before.
    System.setProperty("reactor.netty.http.server.accessLogEnabled", "true");
    SpringApplication.run(GatewayApplication.class, args);
  }
}
