package com.quickbite.user;

import com.quickbite.shared.env.Env;
import com.quickbite.shared.env.Secrets;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Accounts and sign-in: registration, login, token refresh and logout,
 * profiles, saved addresses, password reset by email, and an internal API
 * other services use to look up a driver's contact details.
 */
@SpringBootApplication
public class UserServiceApplication {
  public static void main(String[] args) {
    Env.exportToSystemProperties();
    // Fail before anything opens a connection if a secret is missing or weak.
    Secrets.checkAtBoot("JWT_SECRET", "JWT_REFRESH_SECRET", "INTERNAL_API_TOKEN");
    SpringApplication.run(UserServiceApplication.class, args);
  }
}
