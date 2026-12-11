package com.quickbite.order;

import com.quickbite.shared.env.Env;
import com.quickbite.shared.env.Secrets;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class OrderServiceApplication {
  public static void main(String[] args) {
    Env.exportToSystemProperties();
    Secrets.checkAtBoot("JWT_SECRET", "INTERNAL_API_TOKEN");
    SpringApplication.run(OrderServiceApplication.class, args);
  }
}
