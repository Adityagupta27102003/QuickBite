package com.quickbite.shared.http;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.MissingNode;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

/** JSON GETs to another service, the way the Node services used fetch. */
public class ServiceHttp {
  public record Reply(int status, JsonNode body) {
    public boolean ok() {
      return status >= 200 && status < 300;
    }

    /** The envelope's {@code data}, or a missing node. */
    public JsonNode data() {
      return body.path("data");
    }
  }

  private final HttpClient client = HttpClient.newBuilder()
      .connectTimeout(Duration.ofSeconds(5))
      .build();
  private final ObjectMapper mapper;

  public ServiceHttp(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  /** Throws if the service cannot be reached at all - like fetch did. */
  public Reply get(String url, Map<String, String> headers) {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
        .timeout(Duration.ofSeconds(10))
        .GET();
    headers.forEach(request::header);
    try {
      HttpResponse<String> response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
      JsonNode body;
      try {
        body = mapper.readTree(response.body());
      } catch (IOException e) {
        body = MissingNode.getInstance();
      }
      return new Reply(response.statusCode(), body == null ? MissingNode.getInstance() : body);
    } catch (IOException e) {
      throw new UncheckedIOException("GET " + url + " failed: " + e.getMessage(), e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("Interrupted calling " + url, e);
    }
  }

  public Reply get(String url) {
    return get(url, Map.of());
  }

  /** One path segment, encoded so an id can never change which route is called. */
  public static String segment(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
  }
}
