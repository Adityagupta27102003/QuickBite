package com.quickbite.restaurant.store;

import com.mongodb.client.model.Filters;
import com.quickbite.shared.web.ApiException;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.springframework.stereotype.Component;

@Component
public class Ownership {
  private final Collections collections;

  public Ownership(Collections collections) {
    this.collections = collections;
  }

  /** The restaurant, if it exists and {@code userId} owns it; otherwise the 404 or 403 to answer with. */
  public Document ownedRestaurant(String restaurantId, String userId) {
    ObjectId id = Docs.objectId(restaurantId);
    if (id == null) throw new ApiException(404, "Restaurant not found");
    Document restaurant = collections.restaurants().find(Filters.eq("_id", id)).first();
    if (restaurant == null) throw new ApiException(404, "Restaurant not found");
    if (!userId.equals(restaurant.getString("ownerId"))) {
      throw new ApiException(403, "You do not own this restaurant");
    }
    return restaurant;
  }
}
