# nginx and the backend in one image (ADR 0026). The context is the repository:
#   docker buildx build -f hosting/Dockerfile --platform linux/amd64,linux/arm64 .
# Everything that runs something runs on the builder's own processor, and the last stage only copies,
# so that another processor needs no emulation. BuildKit names that processor; the default is for the
# builder without it.
FROM --platform=${BUILDPLATFORM:-linux/amd64} eclipse-temurin:25.0.5.1_2-jdk-noble AS backend
WORKDIR /build
COPY backend/.mvn .mvn
COPY backend/mvnw backend/pom.xml ./
RUN ./mvnw -B -ntp dependency:go-offline
COPY backend/src/main src/main
RUN ./mvnw -B -ntp package -Dmaven.test.skip=true \
    && java -Djarmode=tools -jar target/backend.jar extract --layers --destination extracted

FROM --platform=${BUILDPLATFORM:-linux/amd64} node:26.15.1-trixie-slim AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

# For an own Keycloak: our look and our extension in one jar, and the realm. The Keycloak image has no
# compiler.
FROM --platform=${BUILDPLATFORM:-linux/amd64} quay.io/keycloak/keycloak:26.8.4 AS keycloak

FROM --platform=${BUILDPLATFORM:-linux/amd64} eclipse-temurin:25.0.5.1_2-jdk-noble AS jar
COPY --from=keycloak /opt/keycloak/lib/lib/main /keycloak-libs
COPY keycloak/providers /providers
COPY keycloak/themes /jar/theme
COPY LICENSE /
# The styles get an address of their own when the look changes, as in keycloak/Dockerfile.
RUN javac --release 21 -Xlint:all,-path,-processing -cp '/keycloak-libs/*' -d /jar $(find /providers/src -name '*.java') \
    && cp -r /providers/META-INF /jar/ \
    && cp /LICENSE /jar/META-INF/ \
    && echo '{"themes":[{"name":"sunquizzed","types":["login"]}]}' > /jar/META-INF/keycloak-themes.json \
    && cd /jar/theme/sunquizzed/login \
    && v=$(cat resources/css/sunquizzed.css resources/theme/calm.css resources/theme/fonts/* | sha256sum | cut -c 1-8) \
    && sed -i "s/^styles=.*/styles=theme\/calm.css?v=$v css\/sunquizzed.css?v=$v/" theme.properties \
    && jar --create --file /sunquizzed-keycloak.jar -C /jar .

FROM --platform=${BUILDPLATFORM:-linux/amd64} node:26.15.1-trixie-slim AS realm
COPY hosting/realm.mjs keycloak/realm.json keycloak/realm-settings /in/
RUN mkdir /out && node /in/realm.mjs /in/realm.json /in/realm-settings /out/realm.json

# Files with their modes, which the last stage cannot set without running something.
FROM --platform=${BUILDPLATFORM:-linux/amd64} node:26.15.1-trixie-slim AS files
COPY LICENSE hosting/NOTICE /root-fs/usr/share/doc/sunquizzed/
COPY frontend/nginx/0*sh /root-fs/docker-entrypoint.d/
COPY hosting/start /root-fs/usr/local/bin/sunquizzed-start
COPY frontend/nginx/nginx.conf frontend/nginx/client-network.js /root-fs/etc/nginx/
COPY frontend/nginx/default.conf.template /root-fs/etc/nginx/templates/
COPY --from=realm /out/realm.json /root-fs/keycloak/
# For "keycloak-update".
COPY keycloak/realm-settings keycloak/bin/kc-admin keycloak/bin/apply-realm-settings /root-fs/keycloak/
COPY --from=jar /sunquizzed-keycloak.jar /root-fs/keycloak/
RUN chmod -R u=rwX,go=rX /root-fs && chmod 755 /root-fs/docker-entrypoint.d/* /root-fs/usr/local/bin/* \
    && install -d -m 0775 /media-root/media

FROM eclipse-temurin:25.0.5.1_2-jre-noble AS java

FROM nginx:1.30.9-trixie
# What a person sets is in docs/going-online.md. JAVA_HEAP is empty for the choice that "sunquizzed-start"
# makes.
ENV JAVA_HOME=/opt/java/openjdk \
    KEYCLOAK_URL=http://keycloak:8080 \
    KEYCLOAK_REALM=sunquizzed \
    PUBLIC_URL="" \
    TRUSTED_PROXY="" \
    GOOGLE_CLIENT_ID="" \
    GOOGLE_CLIENT_SECRET="" \
    MEDIA_IMAGE_MB=5 \
    MEDIA_SOUND_MB=5 \
    MEDIA_VIDEO_MB=50 \
    JAVA_HEAP="" \
    MALLOC_ARENA_MAX=2 \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER="^(NGINX_LOCAL_RESOLVERS|KEYCLOAK_REALM)$" \
    NGINX_ENVSUBST_OUTPUT_DIR=/tmp
COPY --from=java /opt/java/openjdk /opt/java/openjdk
# Most stable layers first.
COPY --from=backend /build/extracted/dependencies/ /app/
COPY --from=backend /build/extracted/spring-boot-loader/ /app/
COPY --from=backend /build/extracted/snapshot-dependencies/ /app/
COPY --from=backend /build/extracted/application/ /app/
# The mount point of the uploaded files: a new volume takes over its owner.
COPY --from=files --chown=10001:0 /media-root/ /var/lib/sunquizzed/
COPY --from=frontend /app/dist/sunquizzed/browser /usr/share/nginx/html
# The licences of the libraries in the bundle.
COPY --from=frontend /app/dist/sunquizzed/3rdpartylicenses.txt /usr/share/nginx/html/
COPY --from=files /root-fs/ /
# What "docker run <image> version" and the first line of the log say.
ARG VERSION=dev
ENV SUNQUIZZED_VERSION=$VERSION
# The base image names its own maintainer. The license is that of our code: what others made is in
# /usr/share/doc/sunquizzed/NOTICE.
LABEL maintainer="Rickard Henrikson" \
    org.opencontainers.image.licenses=MIT \
    org.opencontainers.image.title=sunquizzed \
    org.opencontainers.image.version=$VERSION
# The base image says SIGQUIT.
STOPSIGNAL SIGTERM
# A default only: any user id works.
USER 10001:0
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=120s \
    CMD curl -fsS -o /dev/null http://127.0.0.1:8081/actuator/health/readiness && curl -fsS -o /dev/null http://127.0.0.1:8080/
CMD []
ENTRYPOINT ["/usr/local/bin/sunquizzed-start"]
