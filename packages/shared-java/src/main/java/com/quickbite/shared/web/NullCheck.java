package com.quickbite.shared.web;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.Pattern;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.util.Collection;
import java.util.Iterator;

/**
 * zod tells "missing" from "null": a field that is absent is {@code Required},
 * a field sent as {@code null} is {@code Expected number, received null} unless
 * the schema said {@code .nullable()}. Java binds both to null, so this walks
 * the JSON against the request record before binding and reports a null the
 * way zod did. Fields marked {@link NullAllowed} accept it.
 */
public final class NullCheck {
  private NullCheck() {}

  public static void check(JsonNode json, Type type) {
    Class<?> raw = rawClass(type);
    if (raw == null || json == null) return;
    if (raw.isRecord() && json.isObject()) {
      for (RecordComponent rc : raw.getRecordComponents()) {
        JsonNode value = json.get(rc.getName());
        if (value == null) continue;
        if (value.isNull()) {
          if (rc.isAnnotationPresent(NullAllowed.class)) continue;
          throw new ApiException(400, "Expected " + expected(rc) + ", received null");
        }
        check(value, rc.getGenericType());
      }
    } else if (Collection.class.isAssignableFrom(raw) && json.isArray()
        && type instanceof ParameterizedType p) {
      Type element = p.getActualTypeArguments()[0];
      for (Iterator<JsonNode> it = json.elements(); it.hasNext(); ) {
        JsonNode item = it.next();
        if (item.isNull()) throw new ApiException(400, "Expected " + typeName(rawClass(element)) + ", received null");
        check(item, element);
      }
    }
  }

  /** A string field validated as an enum reports its options, as z.enum() did. */
  private static String expected(RecordComponent rc) {
    Pattern pattern = rc.getAccessor().getAnnotation(Pattern.class);
    if (pattern != null && pattern.message().startsWith("Invalid enum value. Expected ")) {
      String options = pattern.message().substring("Invalid enum value. Expected ".length());
      int end = options.indexOf(", received");
      if (end > 0) return options.substring(0, end);
    }
    return typeName(rc.getType());
  }

  private static String typeName(Class<?> type) {
    if (type == null) return "object";
    String name = ApiExceptionHandler.jsonTypeOf(type);
    return name == null ? "object" : name;
  }

  private static Class<?> rawClass(Type type) {
    if (type instanceof Class<?> c) return c;
    if (type instanceof ParameterizedType p && p.getRawType() instanceof Class<?> c) return c;
    return null;
  }
}
