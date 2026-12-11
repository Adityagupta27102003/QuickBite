package com.quickbite.shared.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import org.springframework.stereotype.Component;
import org.springframework.validation.BeanPropertyBindingResult;
import org.springframework.validation.beanvalidation.SpringValidatorAdapter;

/**
 * Parses and validates a request body at a point the handler chooses.
 *
 * Most endpoints validate up front with {@code @Valid}. A few checked
 * ownership first in the Node services - a stranger editing someone else's
 * restaurant got 403/404 whatever they sent - and keep that order by taking
 * the body as JSON and calling this after the check.
 */
@Component
public class Bodies {
  private final ObjectMapper mapper;
  private final SpringValidatorAdapter validator;

  public Bodies(ObjectMapper mapper, jakarta.validation.Validator validator) {
    this.mapper = mapper;
    this.validator = new SpringValidatorAdapter(validator);
  }

  /** A missing body counts as {@code {}}, as express.json() left it. */
  public <T> T parse(JsonNode body, Class<T> type) {
    JsonNode json = body == null || body.isNull() || body.isMissingNode()
        ? JsonNodeFactory.instance.objectNode()
        : body;
    if (!json.isObject()) throw new ApiException(400, "Expected object, received " + jsonType(json));
    NullCheck.check(json, type);
    T value;
    try {
      value = mapper.treeToValue(json, type);
    } catch (Exception e) {
      String message = ApiExceptionHandler.describeMismatch(e);
      throw new ApiException(400, message == null ? "Invalid input" : message);
    }
    BeanPropertyBindingResult result = new BeanPropertyBindingResult(value, "body");
    validator.validate(value, result);
    if (result.hasErrors()) throw new ApiException(400, ApiExceptionHandler.firstError(result));
    return value;
  }

  private static String jsonType(JsonNode node) {
    if (node.isArray()) return "array";
    if (node.isTextual()) return "string";
    if (node.isNumber()) return "number";
    if (node.isBoolean()) return "boolean";
    return "object";
  }
}
