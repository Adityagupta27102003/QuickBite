package com.quickbite.restaurant.store;

import com.quickbite.shared.db.Db;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.bson.Document;
import org.bson.types.ObjectId;

/**
 * Mongo documents as JSON, the way mongoose's toJSON wrote them: ObjectIds as
 * hex strings, dates as ISO strings, and {@code _id}/{@code __v} kept.
 */
public final class Docs {
  private Docs() {}

  public static Map<String, Object> toJson(Document doc) {
    return toJsonMap(doc);
  }

  public static List<Map<String, Object>> toJson(List<Document> docs) {
    return docs.stream().map(Docs::toJsonMap).toList();
  }

  private static Map<String, Object> toJsonMap(Map<String, Object> doc) {
    Map<String, Object> out = new LinkedHashMap<>();
    doc.forEach((k, v) -> out.put(k, value(v)));
    return out;
  }

  @SuppressWarnings("unchecked")
  private static Object value(Object v) {
    if (v instanceof ObjectId id) return id.toHexString();
    if (v instanceof Date d) return Db.iso(d.toInstant());
    if (v instanceof Map<?, ?> m) return toJsonMap((Map<String, Object>) m);
    if (v instanceof List<?> list) {
      List<Object> out = new ArrayList<>(list.size());
      for (Object item : list) out.add(value(item));
      return out;
    }
    return v;
  }

  /** mongoose.isValidObjectId for the ids a URL can carry. */
  public static ObjectId objectId(String id) {
    return id != null && ObjectId.isValid(id) ? new ObjectId(id) : null;
  }
}
