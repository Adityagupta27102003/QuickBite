package com.quickbite.notification.web;

import com.quickbite.notification.store.NotificationStore;
import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Pagination;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {
  private final NotificationStore store;

  public NotificationController(NotificationStore store) {
    this.store = store;
  }

  @GetMapping
  public Map<String, Object> list(@AuthenticationPrincipal JwtPayload user,
      @RequestParam(required = false) String page, @RequestParam(required = false) String limit) {
    Pagination paging = Pagination.parse(page, limit);
    NotificationStore.Page result = store.list(user.userId(), paging.page(), paging.limit());
    return ApiResponse.success(ApiResponse.page(result.data(), result.total(), paging.page(), paging.limit()));
  }

  @GetMapping("/unread-count")
  public Map<String, Object> unread(@AuthenticationPrincipal JwtPayload user) {
    return ApiResponse.success(Map.of("count", store.unreadCount(user.userId())));
  }

  @PatchMapping("/{id}/read")
  public Map<String, Object> markRead(@AuthenticationPrincipal JwtPayload user, @PathVariable String id) {
    Map<String, Object> notification = store.markAsRead(user.userId(), id);
    if (notification == null) throw new ApiException(404, "Notification not found");
    return ApiResponse.success(notification, "Marked as read");
  }
}
