package com.quickbite.restaurant.web;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.FindOneAndUpdateOptions;
import com.mongodb.client.model.ReturnDocument;
import com.mongodb.client.model.Sorts;
import com.quickbite.restaurant.store.Collections;
import com.quickbite.restaurant.store.Docs;
import com.quickbite.restaurant.store.Ownership;
import com.quickbite.restaurant.store.RestaurantCache;
import com.quickbite.shared.api.ApiResponse;
import com.quickbite.shared.geo.Geo;
import com.quickbite.shared.geo.LatLng;
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Bodies;
import com.quickbite.shared.web.Pagination;
import jakarta.validation.Valid;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.bson.BsonRegularExpression;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.bson.types.ObjectId;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/restaurants")
public class RestaurantController {
  private final Collections collections;
  private final RestaurantCache cache;
  private final Ownership ownership;
  private final Bodies bodies;
  private final ObjectMapper mapper;

  public RestaurantController(Collections collections, RestaurantCache cache, Ownership ownership, Bodies bodies,
      ObjectMapper mapper) {
    this.collections = collections;
    this.cache = cache;
    this.ownership = ownership;
    this.bodies = bodies;
    this.mapper = mapper;
  }

  @GetMapping
  public ResponseEntity<?> list(@RequestParam(required = false) String city,
      @RequestParam(required = false) String cuisine, @RequestParam(required = false) String q,
      @RequestParam(required = false) String page, @RequestParam(required = false) String limit) {
    Pagination paging = Pagination.parse(page, limit);

    // Keys in the order JSON.stringify wrote them, absent ones left out, so
    // both implementations share cache entries.
    Map<String, Object> keyParts = new LinkedHashMap<>();
    if (city != null) keyParts.put("city", city);
    if (cuisine != null) keyParts.put("cuisine", cuisine);
    if (q != null) keyParts.put("q", q);
    keyParts.put("page", paging.page());
    keyParts.put("limit", paging.limit());
    String cacheKey = "restaurants:list:v" + cache.listVersion() + ":" + json(keyParts);

    String cached = cache.get(cacheKey);
    if (cached != null) return raw(cached);

    List<Bson> filters = new ArrayList<>();
    filters.add(Filters.eq("isOpen", true));
    if (city != null && !city.isEmpty()) filters.add(Filters.eq("address.city", cityMatcher(city)));
    if (cuisine != null && !cuisine.isEmpty()) {
      filters.add(Filters.in("cuisine", Arrays.stream(cuisine.split(",", -1)).map(String::strip).toList()));
    }
    if (q != null && !q.isEmpty()) filters.add(Filters.text(q));
    Bson filter = Filters.and(filters);

    List<Document> restaurants = collections.restaurants().find(filter)
        .sort(Sorts.orderBy(Sorts.descending("rating"), Sorts.descending("createdAt")))
        .skip(paging.offset()).limit(paging.limit())
        .into(new ArrayList<>());
    long total = collections.restaurants().countDocuments(filter);

    Map<String, Object> payload = ApiResponse.success(
        ApiResponse.page(Docs.toJson(restaurants), total, paging.page(), paging.limit()));
    cache.put(cacheKey, json(payload), RestaurantCache.LIST_TTL);
    return ResponseEntity.ok(payload);
  }

  /**
   * The cities that currently have restaurants, for the location picker -
   * grouped case-insensitively, since "Pune" and "pune " are the same place to
   * a customer and to order-service's delivery check.
   */
  @GetMapping("/cities")
  public ResponseEntity<?> cities() {
    String cacheKey = "restaurants:cities:v" + cache.listVersion();
    String cached = cache.get(cacheKey);
    if (cached != null) return raw(cached);

    Document trimmedCity = new Document("$trim", new Document("input", "$address.city"));
    List<Document> groups = collections.restaurants().aggregate(List.of(
        new Document("$group", new Document()
            .append("_id", new Document("$toLower", trimmedCity))
            .append("name", new Document("$first", trimmedCity))
            .append("restaurantCount", new Document("$sum", 1))
            .append("openCount", new Document("$sum",
                new Document("$cond", List.of("$isOpen", 1, 0))))),
        new Document("$sort", new Document("name", 1)))).into(new ArrayList<>());

    List<Map<String, Object>> cities = new ArrayList<>();
    for (Document g : groups) {
      String key = g.getString("_id");
      LatLng coordinates = Geo.coordinatesFor(key).orElse(null);
      Map<String, Object> city = new LinkedHashMap<>();
      city.put("key", Geo.cityKey(key));
      city.put("name", g.getString("name"));
      city.put("restaurantCount", g.get("restaurantCount"));
      city.put("openCount", g.get("openCount"));
      city.put("lat", coordinates == null ? null : coordinates.lat());
      city.put("lng", coordinates == null ? null : coordinates.lng());
      cities.add(city);
    }

    Map<String, Object> payload = ApiResponse.success(cities);
    cache.put(cacheKey, json(payload), RestaurantCache.LIST_TTL);
    return ResponseEntity.ok(payload);
  }

  @GetMapping("/mine")
  public Map<String, Object> mine(@AuthenticationPrincipal JwtPayload user) {
    return ApiResponse.success(Docs.toJson(collections.restaurants()
        .find(Filters.eq("ownerId", user.userId()))
        .sort(Sorts.descending("createdAt"))
        .into(new ArrayList<>())));
  }

  @GetMapping("/{id}")
  public ResponseEntity<?> get(@PathVariable String id) {
    ObjectId oid = Docs.objectId(id);
    if (oid == null) throw new ApiException(404, "Restaurant not found");

    String cacheKey = RestaurantCache.detailKey(id);
    String cached = cache.get(cacheKey);
    if (cached != null) return raw(cached);

    Document restaurant = collections.restaurants().find(Filters.eq("_id", oid)).first();
    if (restaurant == null) throw new ApiException(404, "Restaurant not found");

    Map<String, Object> payload = ApiResponse.success(Docs.toJson(restaurant));
    cache.put(cacheKey, json(payload), RestaurantCache.DETAIL_TTL);
    return ResponseEntity.ok(payload);
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> create(@AuthenticationPrincipal JwtPayload user,
      @Valid @RequestBody Requests.CreateRestaurant body) {
    Date now = new Date();
    Document doc = new Document("_id", new ObjectId()).append("name", body.name());
    if (body.description() != null) doc.append("description", body.description());
    doc.append("ownerId", user.userId())
        .append("cuisine", body.cuisine())
        .append("address", new Document(body.address().toDocument()));
    if (body.phone() != null) doc.append("phone", body.phone());
    if (body.email() != null) doc.append("email", body.email());
    doc.append("isOpen", true)
        .append("rating", 0)
        .append("ratingCount", 0)
        .append("deliveryFee", body.deliveryFee())
        .append("minOrderAmount", body.minOrderAmount())
        .append("avgPreparationTime", body.avgPreparationTime())
        .append("images", body.images())
        .append("createdAt", now)
        .append("updatedAt", now)
        .append("__v", 0);
    collections.restaurants().insertOne(doc);

    cache.bumpListVersion();
    return ResponseEntity.status(201).body(ApiResponse.success(Docs.toJson(doc), "Restaurant created"));
  }

  @PatchMapping("/{id}")
  public Map<String, Object> update(@AuthenticationPrincipal JwtPayload user, @PathVariable String id,
      @RequestBody(required = false) JsonNode json) {
    Document restaurant = ownership.ownedRestaurant(id, user.userId());
    Requests.UpdateRestaurant body = bodies.parse(json, Requests.UpdateRestaurant.class);

    Document updated = set(restaurant.getObjectId("_id"), new Document(body.changes()));
    cache.invalidateRestaurant(id);
    return ApiResponse.success(Docs.toJson(updated), "Restaurant updated");
  }

  @DeleteMapping("/{id}")
  public Map<String, Object> delete(@AuthenticationPrincipal JwtPayload user, @PathVariable String id) {
    Document restaurant = ownership.ownedRestaurant(id, user.userId());
    ObjectId oid = restaurant.getObjectId("_id");
    collections.restaurants().deleteOne(Filters.eq("_id", oid));
    collections.menuItems().deleteMany(Filters.eq("restaurantId", oid));
    cache.dropMenu(id);
    cache.invalidateRestaurant(id);
    return ApiResponse.success(null, "Restaurant deleted");
  }

  @PostMapping("/{id}/image")
  public Map<String, Object> uploadImage(@AuthenticationPrincipal JwtPayload user, @PathVariable String id,
      @RequestPart(value = "image", required = false) MultipartFile image) {
    Uploads.checkType(image);
    Document restaurant = ownership.ownedRestaurant(id, user.userId());
    String path = Uploads.save(image);

    Document updated = set(restaurant.getObjectId("_id"), new Document("images", List.of(path)));
    cache.invalidateRestaurant(id);
    return ApiResponse.success(Docs.toJson(updated), "Image uploaded");
  }

  /** Applies {@code changes} (and a new updatedAt, as mongoose's save did) and returns the result. */
  private Document set(ObjectId id, Document changes) {
    if (changes.isEmpty()) return collections.restaurants().find(Filters.eq("_id", id)).first();
    changes.append("updatedAt", new Date());
    return collections.restaurants().findOneAndUpdate(Filters.eq("_id", id), withVersionBump(changes),
        new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
  }

  /** A $set of {@code changes}; replacing an array also bumps __v, as mongoose did. */
  static Document withVersionBump(Document changes) {
    Document update = new Document("$set", changes);
    if (changes.values().stream().anyMatch(v -> v instanceof List<?>)) {
      update.append("$inc", new Document("__v", 1));
    }
    return update;
  }

  /**
   * An exact, case-insensitive, whitespace-tolerant match on a city name. The
   * input is escaped: it must never be read as a pattern, where {@code .*}
   * would match every city.
   */
  static BsonRegularExpression cityMatcher(String city) {
    return new BsonRegularExpression("^\\s*" + escapeRegex(city.strip()) + "\\s*$", "i");
  }

  static String escapeRegex(String value) {
    return value.replaceAll("[.*+?^${}()|\\[\\]\\\\]", "\\\\$0");
  }

  private String json(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  static ResponseEntity<String> raw(String json) {
    return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(json);
  }
}
