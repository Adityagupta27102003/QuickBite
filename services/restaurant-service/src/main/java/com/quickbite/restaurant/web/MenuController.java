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
import com.quickbite.shared.security.JwtPayload;
import com.quickbite.shared.web.ApiException;
import com.quickbite.shared.web.Bodies;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.bson.types.ObjectId;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/menus")
public class MenuController {
  private final Collections collections;
  private final RestaurantCache cache;
  private final Ownership ownership;
  private final Bodies bodies;
  private final ObjectMapper mapper;

  public MenuController(Collections collections, RestaurantCache cache, Ownership ownership, Bodies bodies,
      ObjectMapper mapper) {
    this.collections = collections;
    this.cache = cache;
    this.ownership = ownership;
    this.bodies = bodies;
    this.mapper = mapper;
  }

  @GetMapping("/{restaurantId}")
  public ResponseEntity<?> menu(@PathVariable String restaurantId) {
    ObjectId oid = Docs.objectId(restaurantId);
    if (oid == null) throw new ApiException(404, "Restaurant not found");

    String cacheKey = RestaurantCache.menuKey(restaurantId);
    String cached = cache.get(cacheKey);
    if (cached != null) return RestaurantController.raw(cached);

    List<Document> items = collections.menuItems()
        .find(Filters.and(Filters.eq("restaurantId", oid), Filters.eq("isAvailable", true)))
        .sort(Sorts.ascending("category", "name"))
        .into(new ArrayList<>());

    Map<String, Object> payload = ApiResponse.success(Docs.toJson(items));
    cache.put(cacheKey, json(payload), RestaurantCache.MENU_TTL);
    return ResponseEntity.ok(payload);
  }

  @PostMapping("/{restaurantId}")
  public ResponseEntity<Map<String, Object>> add(@AuthenticationPrincipal JwtPayload user,
      @PathVariable String restaurantId, @RequestBody(required = false) JsonNode json) {
    Document restaurant = ownership.ownedRestaurant(restaurantId, user.userId());
    Requests.CreateMenuItem body = bodies.parse(json, Requests.CreateMenuItem.class);

    Date now = new Date();
    Document item = new Document("_id", new ObjectId())
        .append("restaurantId", restaurant.getObjectId("_id"))
        .append("name", body.name());
    if (body.description() != null) item.append("description", body.description());
    item.append("price", body.price())
        .append("category", body.category())
        .append("isVeg", body.isVeg())
        .append("isAvailable", body.isAvailable());
    if (body.imageUrl() != null) item.append("imageUrl", body.imageUrl());
    item.append("customizations", Requests.customizationDocs(body.customizations()))
        .append("createdAt", now)
        .append("updatedAt", now)
        .append("__v", 0);
    collections.menuItems().insertOne(item);

    cache.dropMenu(restaurantId);
    return ResponseEntity.status(201).body(ApiResponse.success(Docs.toJson(item), "Menu item added"));
  }

  @PatchMapping("/{restaurantId}/{itemId}")
  public Map<String, Object> update(@AuthenticationPrincipal JwtPayload user, @PathVariable String restaurantId,
      @PathVariable String itemId, @RequestBody(required = false) JsonNode json) {
    Document restaurant = ownership.ownedRestaurant(restaurantId, user.userId());
    ObjectId itemOid = itemId(itemId);
    Requests.UpdateMenuItem body = bodies.parse(json, Requests.UpdateMenuItem.class);

    Bson match = Filters.and(Filters.eq("_id", itemOid), Filters.eq("restaurantId", restaurant.getObjectId("_id")));
    Document updated = set(match, new Document(body.changes()));
    if (updated == null) throw new ApiException(404, "Menu item not found");

    cache.dropMenu(restaurantId);
    return ApiResponse.success(Docs.toJson(updated), "Menu item updated");
  }

  @DeleteMapping("/{restaurantId}/{itemId}")
  public Map<String, Object> delete(@AuthenticationPrincipal JwtPayload user, @PathVariable String restaurantId,
      @PathVariable String itemId) {
    Document restaurant = ownership.ownedRestaurant(restaurantId, user.userId());
    ObjectId itemOid = itemId(itemId);

    long deleted = collections.menuItems().deleteOne(Filters.and(Filters.eq("_id", itemOid),
        Filters.eq("restaurantId", restaurant.getObjectId("_id")))).getDeletedCount();
    if (deleted == 0) throw new ApiException(404, "Menu item not found");

    cache.dropMenu(restaurantId);
    return ApiResponse.success(null, "Menu item deleted");
  }

  @PostMapping("/{restaurantId}/{itemId}/image")
  public Map<String, Object> uploadImage(@AuthenticationPrincipal JwtPayload user, @PathVariable String restaurantId,
      @PathVariable String itemId, @RequestPart(value = "image", required = false) MultipartFile image) {
    Uploads.checkType(image);
    Document restaurant = ownership.ownedRestaurant(restaurantId, user.userId());
    ObjectId itemOid = itemId(itemId);
    Bson match = Filters.and(Filters.eq("_id", itemOid), Filters.eq("restaurantId", restaurant.getObjectId("_id")));
    if (collections.menuItems().find(match).first() == null) throw new ApiException(404, "Menu item not found");

    String path = Uploads.save(image);
    Document updated = set(match, new Document("imageUrl", path));

    cache.dropMenu(restaurantId);
    return ApiResponse.success(Docs.toJson(updated), "Image uploaded");
  }

  private static ObjectId itemId(String itemId) {
    ObjectId oid = Docs.objectId(itemId);
    if (oid == null) throw new ApiException(404, "Menu item not found");
    return oid;
  }

  private Document set(Bson match, Document changes) {
    if (changes.isEmpty()) return collections.menuItems().find(match).first();
    changes.append("updatedAt", new Date());
    return collections.menuItems().findOneAndUpdate(match, RestaurantController.withVersionBump(changes),
        new FindOneAndUpdateOptions().returnDocument(ReturnDocument.AFTER));
  }

  private String json(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }
}
