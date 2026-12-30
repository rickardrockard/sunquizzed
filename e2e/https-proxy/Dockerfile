# An HTTPS proxy in front of the app, as someone who puts it online would have. Only for the tests.

# The certificate is made when the image is built, so that no key is kept in Git. The PostgreSQL
# image is used for its openssl, and is already needed by the stack.
FROM postgres:18.7-trixie AS certificate
RUN openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 \
      -subj /CN=first-door -addext 'subjectAltName=DNS:first-door,DNS:second-door' \
      -keyout /tmp/key.pem -out /tmp/cert.pem \
    && chmod 644 /tmp/key.pem

FROM nginx:1.30.9-alpine
COPY --from=certificate /tmp/cert.pem /tmp/key.pem /etc/nginx/
COPY nginx.conf /etc/nginx/nginx.conf
USER 101
