package com.quickbite.shared.env;

/** A configuration problem that must stop the service before it serves anything. */
public class EnvException extends RuntimeException {
  public EnvException(String message) {
    super(message);
  }
}
