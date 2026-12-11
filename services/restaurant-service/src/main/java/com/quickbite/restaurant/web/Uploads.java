package com.quickbite.restaurant.web;

import com.quickbite.restaurant.config.RestaurantConfig;
import com.quickbite.shared.web.ApiException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.web.multipart.MultipartFile;

/** Image uploads: 5 MB (set in application.yml), common image types only, random names. */
final class Uploads {
  private static final Set<String> ALLOWED_MIME_TYPES = Set.of("image/jpeg", "image/png", "image/webp", "image/gif");

  private Uploads() {}

  /** Rejects a file of the wrong type - before anything else, as multer's filter did. */
  static void checkType(MultipartFile file) {
    if (file != null && !ALLOWED_MIME_TYPES.contains(file.getContentType())) {
      throw new ApiException(400, "Only JPEG, PNG, WEBP, or GIF images are allowed");
    }
  }

  /** Saves the file under a random name, keeping its extension, and returns its public path. */
  static String save(MultipartFile file) {
    if (file == null || file.isEmpty()) throw new ApiException(400, "No image file provided");
    String filename = UUID.randomUUID() + extension(file.getOriginalFilename());
    try (InputStream in = file.getInputStream()) {
      Files.copy(in, RestaurantConfig.UPLOADS_DIR.resolve(filename), StandardCopyOption.REPLACE_EXISTING);
    } catch (IOException e) {
      throw new IllegalStateException("Could not store upload", e);
    }
    return "/uploads/" + filename;
  }

  /** path.extname, lowercased: the last dot of the base name onward, or nothing. */
  static String extension(String originalName) {
    if (originalName == null) return "";
    String base = originalName.substring(Math.max(originalName.lastIndexOf('/'), originalName.lastIndexOf('\\')) + 1);
    int dot = base.lastIndexOf('.');
    if (dot <= 0) return "";
    String ext = base.substring(dot).toLowerCase(Locale.ROOT);
    // Only a plain extension: the name is chosen here, never by the uploader.
    return ext.matches("\\.[a-z0-9]{1,10}") ? ext : "";
  }
}
