package com.quickbite.user.mail;

import com.quickbite.shared.env.Env;
import jakarta.mail.internet.MimeMessage;
import java.util.Properties;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

/**
 * Outgoing email. Only password reset uses it today.
 *
 * With SMTP_HOST set, mail goes out over SMTP - in Docker that is the Mailpit
 * container, viewable at http://localhost:8025. Without it, a development run
 * prints the message so the reset flow still works with nothing else running.
 * Production refuses that fallback: a reset link in the logs is a working key
 * to someone's account.
 */
@Component
public class Mailer {
  private static final Logger log = LoggerFactory.getLogger(Mailer.class);

  public record Mail(String to, String subject, String text, String html) {}

  private final JavaMailSenderImpl smtp = build();
  private final ExecutorService sender = Executors.newSingleThreadExecutor(r -> {
    Thread t = new Thread(r, "mailer");
    t.setDaemon(true);
    return t;
  });

  private static JavaMailSenderImpl build() {
    String host = Env.get("SMTP_HOST").orElse(null);
    if (host == null) return null;
    JavaMailSenderImpl s = new JavaMailSenderImpl();
    s.setHost(host);
    s.setPort(Integer.parseInt(Env.get("SMTP_PORT", "587")));
    boolean secure = "true".equals(Env.get("SMTP_SECURE", "false"));
    Properties props = s.getJavaMailProperties();
    if (secure) {
      s.setProtocol("smtps");
      props.put("mail.smtps.ssl.enable", "true");
    }
    Env.get("SMTP_USER").ifPresent(user -> {
      s.setUsername(user);
      s.setPassword(Env.get("SMTP_PASSWORD", ""));
      props.put(secure ? "mail.smtps.auth" : "mail.smtp.auth", "true");
    });
    props.put("mail.smtp.connectiontimeout", "10000");
    props.put("mail.smtp.timeout", "10000");
    return s;
  }

  /** Sends in the background; the returned future fails if sending does. */
  public CompletableFuture<Void> send(Mail mail) {
    return CompletableFuture.runAsync(() -> deliver(mail), sender);
  }

  void deliver(Mail mail) {
    if (smtp == null) {
      if (Env.isProduction()) throw new IllegalStateException("SMTP_HOST is not set, so email cannot be sent");
      log.info("📧 [dev, SMTP_HOST unset] To: {}\n   Subject: {}\n\n{}\n", mail.to(), mail.subject(), mail.text());
      return;
    }
    try {
      MimeMessage message = smtp.createMimeMessage();
      MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
      helper.setFrom(Env.get("MAIL_FROM", "QuickBite <no-reply@quickbite.local>"));
      helper.setTo(mail.to());
      helper.setSubject(mail.subject());
      helper.setText(mail.text(), mail.html());
      smtp.send(message);
    } catch (Exception e) {
      throw new IllegalStateException(e.getMessage(), e);
    }
  }
}
