FROM node:22-alpine AS runtime
WORKDIR /app
COPY package.json LICENSE README.md server.json ./
COPY bin ./bin
COPY src ./src
COPY types ./types
COPY skills ./skills
RUN addgroup -S lagdoc && adduser -S lagdoc -G lagdoc && chmod +x bin/lagdoctor.mjs
USER lagdoc
ENTRYPOINT ["node", "/app/bin/lagdoctor.mjs"]
CMD ["--help"]
