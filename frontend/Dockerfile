FROM node:26.15.1-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.30.9-alpine
# TRUSTED_PROXY is the address or range of a proxy in front, whose X-Forwarded-For and
# X-Forwarded-Proto are believed; empty for none.
# BACKEND_URL and KEYCLOAK_URL are the addresses of the backend and Keycloak: scheme, host and port,
# without a path or trailing slash. The host must be a name the container's DNS server knows in full,
# or an IP address.
# PUBLIC_URL is the address that players use, if it is not an IP address or a local name; empty for
# none. Requests for other host names are refused.
# MEDIA_IMAGE_MB, MEDIA_SOUND_MB and MEDIA_VIDEO_MB are the backend's limits; the largest is the
# largest upload that is passed on. Uploaded files are served from /var/lib/sunquizzed/media.
ENV BACKEND_URL=http://backend:8080 \
    KEYCLOAK_URL=http://keycloak:8080 \
    KEYCLOAK_REALM=sunquizzed \
    PUBLIC_URL="" \
    TRUSTED_PROXY="" \
    MEDIA_IMAGE_MB=5 \
    MEDIA_SOUND_MB=5 \
    MEDIA_VIDEO_MB=50 \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER="^(NGINX_LOCAL_RESOLVERS|KEYCLOAK_REALM)$" \
    NGINX_ENVSUBST_OUTPUT_DIR=/tmp
RUN rm /etc/nginx/conf.d/default.conf
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY nginx/client-network.js /etc/nginx/
COPY nginx/default.conf.template /etc/nginx/templates/
COPY nginx/05-check-backend-url.sh nginx/06-trusted-proxy.sh nginx/07-public-host.sh nginx/08-media-limit.sh nginx/09-keycloak-realm.envsh nginx/09-login-google.sh /docker-entrypoint.d/
# The entrypoint skips scripts that are not executable, whatever the mode in the checkout.
RUN chmod 755 /docker-entrypoint.d/05-check-backend-url.sh /docker-entrypoint.d/06-trusted-proxy.sh \
    /docker-entrypoint.d/07-public-host.sh /docker-entrypoint.d/08-media-limit.sh \
    /docker-entrypoint.d/09-keycloak-realm.envsh /docker-entrypoint.d/09-login-google.sh
COPY --from=build /app/dist/sunquizzed/browser /usr/share/nginx/html
# The licences of the libraries in the bundle. Those of the fonts are in licenses/ already.
COPY --from=build /app/dist/sunquizzed/3rdpartylicenses.txt /usr/share/nginx/html/
USER 101
EXPOSE 8080
