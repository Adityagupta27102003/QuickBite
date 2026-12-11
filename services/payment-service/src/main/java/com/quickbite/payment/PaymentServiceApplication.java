package com.quickbite.payment;

import com.quickbite.shared.env.Env;
import com.quickbite.shared.env.Secrets;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class PaymentServiceApplication {
  public static void main(String[] args) {
    Env.exportToSystemProperties();
    Secrets.checkAtBoot("JWT_SECRET");
    SpringApplication.run(PaymentServiceApplication.class, args);
  }
}
