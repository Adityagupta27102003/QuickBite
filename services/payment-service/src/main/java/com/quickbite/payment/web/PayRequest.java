package com.quickbite.payment.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.quickbite.shared.web.ApiException;

/**
 * The pay request: a card or a UPI id, depending on {@code method}. Checked by
 * hand because it is a tagged union, with the zod messages the frontend shows.
 */
record PayRequest(String method, String number, String expiry, String cvv, String vpa) {

  static PayRequest parse(JsonNode body) {
    if (body == null || body.isMissingNode()) body = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode();
    if (!body.isObject()) throw new ApiException(400, "Expected object, received " + type(body));
    JsonNode method = body.get("method");
    String m = method != null && method.isTextual() ? method.asText() : null;
    if (!"card".equals(m) && !"upi".equals(m)) {
      throw new ApiException(400, "Invalid discriminator value. Expected 'card' | 'upi'");
    }
    if ("card".equals(m)) {
      JsonNode card = object(body.get("card"));
      String number = string(card.get("number"), 1, 32);
      String expiry = string(card.get("expiry"), 1, 10);
      String cvv = string(card.get("cvv"), 1, 8);
      JsonNode name = card.get("name");
      if (name != null) string(name, 0, 100);
      return new PayRequest(m, number, expiry, cvv, null);
    }
    JsonNode upi = object(body.get("upi"));
    return new PayRequest(m, null, null, null, string(upi.get("vpa"), 1, 100));
  }

  private static JsonNode object(JsonNode node) {
    if (node == null) throw new ApiException(400, "Required");
    if (!node.isObject()) throw new ApiException(400, "Expected object, received " + type(node));
    return node;
  }

  private static String string(JsonNode node, int min, int max) {
    if (node == null) throw new ApiException(400, "Required");
    if (!node.isTextual()) throw new ApiException(400, "Expected string, received " + type(node));
    String value = node.asText();
    // zod counted UTF-16 code units, as String.length() does.
    if (value.length() < min) throw new ApiException(400, "String must contain at least " + min + " character(s)");
    if (value.length() > max) throw new ApiException(400, "String must contain at most " + max + " character(s)");
    return value;
  }

  private static String type(JsonNode node) {
    if (node.isNull()) return "null";
    if (node.isArray()) return "array";
    if (node.isTextual()) return "string";
    if (node.isNumber()) return "number";
    if (node.isBoolean()) return "boolean";
    return "object";
  }
}
