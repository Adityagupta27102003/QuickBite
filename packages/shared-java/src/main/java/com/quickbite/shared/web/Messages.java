package com.quickbite.shared.web;

/**
 * Validation messages, worded exactly as zod worded them in the Node services,
 * so the frontend shows users the same text it always has. Constants because
 * annotation attributes must be.
 */
public final class Messages {
  public static final String REQUIRED = "Required";
  public static final String INVALID_EMAIL = "Invalid email";
  public static final String INVALID_UUID = "Invalid uuid";
  public static final String MIN_1 = "String must contain at least 1 character(s)";
  public static final String MIN_2 = "String must contain at least 2 character(s)";
  public static final String MIN_8 = "String must contain at least 8 character(s)";
  public static final String MIN_32 = "String must contain at least 32 character(s)";
  public static final String MAX_8 = "String must contain at most 8 character(s)";
  public static final String MAX_10 = "String must contain at most 10 character(s)";
  public static final String MAX_20 = "String must contain at most 20 character(s)";
  public static final String MAX_32 = "String must contain at most 32 character(s)";
  public static final String MAX_100 = "String must contain at most 100 character(s)";
  public static final String MAX_128 = "String must contain at most 128 character(s)";
  public static final String MAX_150 = "String must contain at most 150 character(s)";
  public static final String MAX_500 = "String must contain at most 500 character(s)";
  public static final String MAX_1000 = "String must contain at most 1000 character(s)";
  public static final String POSITIVE = "Number must be greater than 0";
  public static final String NON_NEGATIVE = "Number must be greater than or equal to 0";
  public static final String AT_LEAST_1 = "Number must be greater than or equal to 1";
  public static final String AT_MOST_5 = "Number must be less than or equal to 5";
  public static final String INTEGER = "Expected integer, received float";
  public static final String ARRAY_MIN_1 = "Array must contain at least 1 element(s)";

  /** zod's email check, so the same addresses pass and fail as before. */
  public static final String EMAIL_REGEX =
      "^(?!\\.)(?!.*\\.\\.)([A-Z0-9_'+\\-\\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\\-]*\\.)+[A-Z]{2,}$";
  public static final String UUID_REGEX =
      "^[0-9a-fA-F]{8}\\b-[0-9a-fA-F]{4}\\b-[0-9a-fA-F]{4}\\b-[0-9a-fA-F]{4}\\b-[0-9a-fA-F]{12}$";

  private Messages() {}
}
