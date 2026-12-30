# The version must match @playwright/test in package.json: the image holds that version's browsers.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /e2e
COPY package.json package-lock.json ./
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
RUN npm ci
COPY . .
# Playwright writes its results next to the tests.
RUN chown pwuser /e2e
USER pwuser
CMD ["npx", "playwright", "test"]
