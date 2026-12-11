package com.quickbite.notification;

import com.quickbite.shared.env.Env;
import com.quickbite.shared.env.Secrets;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class NotificationServiceApplication {
  public static void main(String[] args) {
    Env.exportToSystemProperties();
    Secrets.checkAtBoot("JWT_SECRET");
    SpringApplication.run(NotificationServiceApplication.class, args);
  }
}
