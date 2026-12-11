package com.quickbite.restaurant.store;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import jakarta.annotation.PostConstruct;
import org.bson.Document;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Component;

/**
 * The two collections, under the names mongoose gave them, with the indexes
 * its schemas declared. Documents are handled as plain BSON so their shape
 * stays exactly what is already stored.
 */
@Component
public class Collections {
  private final MongoTemplate mongo;

  public Collections(MongoTemplate mongo) {
    this.mongo = mongo;
  }

  public MongoCollection<Document> restaurants() {
    return mongo.getCollection("restaurants");
  }

  public MongoCollection<Document> menuItems() {
    return mongo.getCollection("menuitems");
  }

  public void ping() {
    mongo.getDb().runCommand(new Document("ping", 1));
  }

  /** Same specs, so same names, as mongoose's autoIndex created: re-creating is a no-op. */
  @PostConstruct
  void ensureIndexes() {
    restaurants().createIndex(Indexes.ascending("ownerId"), new IndexOptions().background(true));
    restaurants().createIndex(Indexes.compoundIndex(Indexes.text("name"), Indexes.text("cuisine")),
        new IndexOptions().background(true));
    restaurants().createIndex(Indexes.ascending("address.city"), new IndexOptions().background(true));
    menuItems().createIndex(Indexes.ascending("restaurantId"), new IndexOptions().background(true));
  }
}
