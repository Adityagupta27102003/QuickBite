package com.quickbite.shared.web;

import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import com.quickbite.shared.api.ApiResponse;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindingResult;
import org.springframework.validation.FieldError;
import org.springframework.validation.ObjectError;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * Turns every failure into the {@code { success: false, error }} envelope.
 *
 * Validation answers with a single message - the first problem, in the order
 * the fields are declared - which is what the zod schemas in the Node services
 * did and what the frontend shows the user. Anything unexpected is logged and
 * answered with a bare 500, never a stack trace.
 */
@RestControllerAdvice
public class ApiExceptionHandler {
  private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);
  private static final Pattern INDEXED = Pattern.compile("^(.*?)\\[(\\d+)]$");

  @ExceptionHandler(ApiException.class)
  public ResponseEntity<Map<String, Object>> api(ApiException e) {
    return ResponseEntity.status(e.status()).body(ApiResponse.error(e.getMessage(), e.data()));
  }

  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<Map<String, Object>> invalid(MethodArgumentNotValidException e) {
    return ResponseEntity.badRequest().body(ApiResponse.error(firstError(e.getBindingResult())));
  }

  @ExceptionHandler(HttpMessageNotReadableException.class)
  public ResponseEntity<Map<String, Object>> unreadable(HttpMessageNotReadableException e) {
    return ResponseEntity.badRequest().body(ApiResponse.error(describeUnreadable(e)));
  }

  @ExceptionHandler(MaxUploadSizeExceededException.class)
  public ResponseEntity<Map<String, Object>> tooLarge(MaxUploadSizeExceededException e) {
    return ResponseEntity.badRequest().body(ApiResponse.error("File too large"));
  }

  @ExceptionHandler(MultipartException.class)
  public ResponseEntity<Map<String, Object>> multipart(MultipartException e) {
    return ResponseEntity.badRequest().body(ApiResponse.error("Request failed"));
  }

  @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
  public ResponseEntity<Map<String, Object>> mediaType(HttpMediaTypeNotSupportedException e) {
    // express.json() ignored other content types and left the body empty, so
    // validation then reported the first missing field.
    return ResponseEntity.badRequest().body(ApiResponse.error("Required"));
  }

  @ExceptionHandler({NoResourceFoundException.class, HttpRequestMethodNotSupportedException.class})
  public ResponseEntity<Map<String, Object>> notFound(Exception e) {
    return ResponseEntity.status(404).body(ApiResponse.error("Route not found"));
  }

  @ExceptionHandler(Exception.class)
  public ResponseEntity<Map<String, Object>> unexpected(Exception e) {
    log.error("Unhandled error", e);
    return ResponseEntity.status(500).body(ApiResponse.error("Internal server error"));
  }

  // ─── Validation messages ──────────────────────────────────────────

  static String firstError(BindingResult result) {
    Class<?> target = result.getTarget() == null ? null : result.getTarget().getClass();
    List<ObjectError> errors = new ArrayList<>(result.getAllErrors());
    errors.sort(Comparator.comparing(error -> orderKey(target, error), ApiExceptionHandler::compareKeys));
    return errors.isEmpty() ? "Invalid input" : errors.get(0).getDefaultMessage();
  }

  /**
   * Where a field sits in the request type, as a list of record-component
   * positions ("address.city" -> [3, 1]). Errors that are not a declared field
   * - cross-field rules like "drivers need a phone" - sort last, because zod
   * only ran those once every field was valid.
   */
  private static List<Integer> orderKey(Class<?> type, ObjectError error) {
    List<Integer> key = new ArrayList<>();
    if (!(error instanceof FieldError field)) {
      key.add(Integer.MAX_VALUE);
      return key;
    }
    Type current = type;
    for (String segment : field.getField().split("\\.")) {
      String name = segment;
      Integer arrayIndex = null;
      Matcher indexed = INDEXED.matcher(segment);
      if (indexed.matches()) {
        name = indexed.group(1);
        arrayIndex = Integer.parseInt(indexed.group(2));
      }
      int position = Integer.MAX_VALUE;
      Type next = null;
      Class<?> raw = rawClass(current);
      if (raw != null && raw.isRecord()) {
        RecordComponent[] components = raw.getRecordComponents();
        for (int i = 0; i < components.length; i++) {
          if (components[i].getName().equals(name)) {
            position = i;
            next = components[i].getGenericType();
            break;
          }
        }
      }
      key.add(position);
      if (arrayIndex != null) {
        key.add(arrayIndex);
        next = elementType(next);
      }
      current = next;
    }
    return key;
  }

  private static int compareKeys(List<Integer> a, List<Integer> b) {
    for (int i = 0; i < Math.min(a.size(), b.size()); i++) {
      int c = Integer.compare(a.get(i), b.get(i));
      if (c != 0) return c;
    }
    return Integer.compare(a.size(), b.size());
  }

  private static Class<?> rawClass(Type type) {
    if (type instanceof Class<?> c) return c;
    if (type instanceof ParameterizedType p && p.getRawType() instanceof Class<?> c) return c;
    return null;
  }

  private static Type elementType(Type type) {
    if (type instanceof ParameterizedType p && rawClass(p) != null
        && Collection.class.isAssignableFrom(rawClass(p))) {
      return p.getActualTypeArguments()[0];
    }
    return null;
  }

  /** "Expected number, received string" for a value of the wrong JSON type, as zod said it. */
  static String describeUnreadable(HttpMessageNotReadableException e) {
    String mismatch = describeMismatch(e.getMostSpecificCause());
    if (mismatch != null) return mismatch;
    String message = e.getMessage();
    if (message != null && message.startsWith("Required request body is missing")) return "Required";
    return "Invalid JSON body";
  }

  /** The zod-style message for a value of the wrong JSON type, or null if that is not what failed. */
  static String describeMismatch(Throwable cause) {
    if (cause instanceof MismatchedInputException mismatch && mismatch.getTargetType() != null) {
      String expected = jsonTypeOf(mismatch.getTargetType());
      String received = receivedType(mismatch);
      Class<?> target = mismatch.getTargetType();
      boolean integral = target == Integer.class || target == int.class || target == Long.class || target == long.class;
      if (integral && "number".equals(received)) return "Expected integer, received float";
      if (expected != null && received != null) return "Expected " + expected + ", received " + received;
      return "Invalid input";
    }
    return null;
  }

  static String jsonTypeOf(Class<?> type) {
    if (Number.class.isAssignableFrom(type) || type == int.class || type == double.class || type == long.class) {
      return "number";
    }
    if (type == String.class) return "string";
    if (type == Boolean.class || type == boolean.class) return "boolean";
    if (Collection.class.isAssignableFrom(type) || type.isArray()) return "array";
    if (type.isEnum()) return null;
    return "object";
  }

  private static String receivedType(MismatchedInputException e) {
    try {
      JsonToken token = e.getProcessor() instanceof com.fasterxml.jackson.core.JsonParser parser
          ? parser.currentToken()
          : null;
      if (token == null) return null;
      return switch (token) {
        case VALUE_STRING -> "string";
        case VALUE_NUMBER_INT, VALUE_NUMBER_FLOAT -> "number";
        case VALUE_TRUE, VALUE_FALSE -> "boolean";
        case START_ARRAY -> "array";
        case START_OBJECT -> "object";
        case VALUE_NULL -> "null";
        default -> null;
      };
    } catch (RuntimeException ignored) {
      return null;
    }
  }
}
