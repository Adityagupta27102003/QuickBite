package com.quickbite.shared.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Type;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;

/** Runs {@link NullCheck} on every {@code @RequestBody} record before Jackson binds it. */
@ControllerAdvice
public class NullCheckAdvice extends RequestBodyAdviceAdapter {
  private final ObjectMapper mapper;

  public NullCheckAdvice(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public boolean supports(MethodParameter parameter, Type targetType,
      Class<? extends HttpMessageConverter<?>> converterType) {
    return targetType instanceof Class<?> c && c.isRecord();
  }

  @Override
  public HttpInputMessage beforeBodyRead(HttpInputMessage input, MethodParameter parameter, Type targetType,
      Class<? extends HttpMessageConverter<?>> converterType) throws IOException {
    byte[] bytes = input.getBody().readAllBytes();
    if (bytes.length > 0) {
      JsonNode tree = null;
      try {
        tree = mapper.readTree(bytes);
      } catch (IOException malformed) {
        // Left for the converter, which reports malformed JSON as it always has.
      }
      NullCheck.check(tree, targetType);
    }
    HttpHeaders headers = input.getHeaders();
    return new HttpInputMessage() {
      @Override
      public InputStream getBody() {
        return new ByteArrayInputStream(bytes);
      }

      @Override
      public HttpHeaders getHeaders() {
        return headers;
      }
    };
  }
}
