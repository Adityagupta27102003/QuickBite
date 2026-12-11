package com.quickbite.restaurant;

import com.quickbite.shared.env.Env;
import com.quickbite.shared.env.Secrets;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class RestaurantServiceApplication {
  public static void main(String[] args) {
    Env.exportToSystemProperties();
    Secrets.checkAtBoot("JWT_SECRET");
    SpringApplication.run(RestaurantServiceApplication.class, args);
  }
}
