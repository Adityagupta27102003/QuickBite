package com.quickbite.shared.web;

/**
 * An expected failure with an HTTP status and a message for the client, e.g.
 * {@code throw new ApiException(404, "Order not found")}. The global handler
 * turns it into {@code { success: false, error }} with that status, so
 * controllers read as a straight line of checks.
 */
public class ApiException extends RuntimeException {
  private final int status;
  private final transient Object data;

  public ApiException(int status, String message) {
    this(status, message, null);
  }

  /** With a payload alongside the error, e.g. a declined payment and its remaining attempts. */
  public ApiException(int status, String message, Object data) {
    super(message, null, false, false);
    this.status = status;
    this.data = data;
  }

  public int status() {
    return status;
  }

  public Object data() {
    return data;
  }
}
