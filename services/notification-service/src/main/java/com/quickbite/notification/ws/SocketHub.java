package com.quickbite.notification.ws;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.security.JwtService;
import java.io.IOException;
import java.net.URI;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * Every signed-in user's open sockets. Browsers' WebSocket API cannot send
 * headers, so the JWT comes as {@code ?token=} and is verified on connect; a
 * missing or bad one closes the socket with 4001, which the frontend treats
 * as "sign in again" rather than "reconnect".
 */
@Component
public class SocketHub extends TextWebSocketHandler {
  private static final Logger log = LoggerFactory.getLogger(SocketHub.class);
  static final String USER = "userId";

  private final Map<String, Set<WebSocketSession>> userSockets = new ConcurrentHashMap<>();
  private final JwtService jwt;
  private final ObjectMapper mapper;

  public SocketHub(JwtService jwt, ObjectMapper mapper) {
    this.jwt = jwt;
    this.mapper = mapper;
  }

  @Override
  public void afterConnectionEstablished(WebSocketSession session) throws IOException {
    URI uri = session.getUri();
    String token = uri == null ? null
        : UriComponentsBuilder.fromUri(uri).build().getQueryParams().getFirst("token");
    if (token != null) token = java.net.URLDecoder.decode(token, java.nio.charset.StandardCharsets.UTF_8);
    if (token == null || token.isEmpty()) {
      session.close(new CloseStatus(4001, "Missing token"));
      return;
    }
    JwtPayload payload = jwt.verify(token).orElse(null);
    if (payload == null) {
      session.close(new CloseStatus(4001, "Invalid token"));
      return;
    }

    // Sends can come from several Kafka threads at once; the decorator
    // serialises them per socket.
    WebSocketSession safe = new ConcurrentWebSocketSessionDecorator(session, 10_000, 512 * 1024);
    session.getAttributes().put(USER, payload.userId());
    session.getAttributes().put("safe", safe);
    userSockets.computeIfAbsent(payload.userId(), k -> ConcurrentHashMap.newKeySet()).add(safe);
  }

  @Override
  public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
    Object userId = session.getAttributes().get(USER);
    Object safe = session.getAttributes().get("safe");
    if (userId == null) return;
    userSockets.computeIfPresent((String) userId, (k, sockets) -> {
      sockets.remove(safe);
      return sockets.isEmpty() ? null : sockets;
    });
  }

  public void broadcastToUser(String userId, Object payload) {
    if (userId == null) return;
    Set<WebSocketSession> sockets = userSockets.get(userId);
    if (sockets == null || sockets.isEmpty()) return;
    String message;
    try {
      message = mapper.writeValueAsString(payload);
    } catch (Exception e) {
      log.error("Could not serialise socket message: {}", e.toString());
      return;
    }
    for (WebSocketSession ws : sockets) {
      if (!ws.isOpen()) continue;
      try {
        ws.sendMessage(new TextMessage(message));
      } catch (Exception e) {
        log.warn("Socket send failed: {}", e.toString());
      }
    }
  }
}
