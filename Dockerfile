FROM rust:1-slim-bookworm AS build
WORKDIR /src
# Dependencies first, against a stub main: this layer stays cached until Cargo.lock changes.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -r src
COPY . .
# COPY keeps the source's mtime, which can be older than the stub's build: force a rebuild.
RUN touch src/main.rs && cargo build --release --locked

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=build /src/target/release/homepage /homepage
ENV HOMEPAGE_CONFIG=/config/config.yaml
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["/homepage", "healthcheck"]
ENTRYPOINT ["/homepage"]
