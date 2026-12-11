# syntax=docker/dockerfile:1.7
# Built from the repository root (see docker-compose.yml): the Maven reactor
# needs the parent pom and packages/shared-java alongside this service.
FROM maven:3.9.9-eclipse-temurin-21 AS build
WORKDIR /src
# Trust any locally-provided CA certs (see docker/ca-certs/README.md) before
# Maven reaches the network - Java reads only its own trust store.
COPY docker/ca-certs/ /tmp/ca-certs/
RUN for f in /tmp/ca-certs/*.pem; do [ -f "$f" ] && keytool -importcert -noprompt -cacerts \
      -storepass changeit -alias "$(basename "$f" .pem)" -file "$f"; done; true
COPY . .
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    mvn -q -B -pl services/restaurant-service -am package -DskipTests

FROM eclipse-temurin:21-jre-alpine
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build /src/services/restaurant-service/target/restaurant-service.jar app.jar
# Uploaded images live on a volume, which an earlier (root) image may already
# own. The container starts as root only to hand that directory to the app
# user, then drops to it before Java starts.
RUN mkdir -p /app/services/restaurant-service/uploads && chown app:app /app/services/restaurant-service/uploads
ENV UPLOADS_DIR=/app/services/restaurant-service/uploads \
    APP_ENV=production \
    JAVA_OPTS="-Xmx256m -XX:+UseSerialGC -XX:TieredStopAtLevel=1"
EXPOSE 3002
ENTRYPOINT ["sh", "-c", "chown app:app \"$UPLOADS_DIR\" && exec su -s /bin/sh app -c 'exec java $JAVA_OPTS -jar /app/app.jar'"]
