# The one extension, compiled against the jars of Keycloak itself, whose image has no compiler.
# A stage of its own, so that Dependabot sees the version.
FROM quay.io/keycloak/keycloak:26.8.4 AS libraries

FROM eclipse-temurin:25.0.5.1_2-jdk-noble AS providers
COPY --from=libraries /opt/keycloak/lib/lib/main /keycloak-libs
COPY providers /providers
# For the Java of the Keycloak image.
RUN javac --release 21 -Xlint:all,-path,-processing -cp '/keycloak-libs/*' -d /classes $(find /providers/src -name '*.java') \
    && cp -r /providers/META-INF /classes/ \
    && jar --create --file /sunquizzed.jar -C /classes .

FROM quay.io/keycloak/keycloak:26.8.4 AS build
# Options that are fixed when Keycloak is built.
ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_HTTP_RELATIVE_PATH=/auth
COPY --from=providers /sunquizzed.jar /opt/keycloak/providers/
RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:26.8.4
# Plain HTTP behind nginx, which alone may reach it: it names the address that the browser uses.
# One instance: its caches are not shared (ADR 0009). The health checks ask every second at start.
ENV KC_CACHE=local \
    KC_LOG_LEVEL=info,io.smallrye.health:warn \
    KC_HTTP_ENABLED=true \
    KC_HOSTNAME_STRICT=false \
    KC_PROXY_HEADERS=xforwarded \
    KC_BOOTSTRAP_ADMIN_USERNAME=admin
# The build changes nothing outside this directory, besides the extension that it was given.
COPY --from=build /opt/keycloak/lib/quarkus/ /opt/keycloak/lib/quarkus/
COPY --from=build /opt/keycloak/providers/ /opt/keycloak/providers/
COPY realm.json /opt/keycloak/data/import/realm.json
COPY themes /opt/keycloak/themes
COPY realm-settings /opt/keycloak/realm-settings
COPY bin/ /usr/local/bin/
# Any user may run the image, and Keycloak writes below its data directory.
USER root
# A browser keeps a theme's file for 30 days, and its address changes only with Keycloak's version:
# a changed look gets an address of its own.
RUN cd /opt/keycloak/themes/sunquizzed/login \
    && v=$(cat resources/css/sunquizzed.css resources/theme/calm.css resources/theme/fonts/* | sha256sum | cut -c 1-8) \
    && sed -i "s/^styles=.*/styles=theme\/calm.css?v=$v css\/sunquizzed.css?v=$v/" theme.properties
RUN chmod 755 /usr/local/bin/start-keycloak /usr/local/bin/reset-password \
    && chmod -R a+rwX /opt/keycloak/data
USER 1000
ENTRYPOINT ["/usr/local/bin/start-keycloak"]
