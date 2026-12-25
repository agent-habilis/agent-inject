# syntax=docker/dockerfile:1.7
#
# The web app as a container image: Bun handing out a static `dist/`.
#
# Hermetic by construction. The wasm the app loads is rebuilt from
# `crates/agent-inject-wasm-client/` here rather than copied off a developer's
# machine, so the image cannot ship whatever `dist/` happened to be lying around
# in a checkout. `scripts/wasm-asset.ts` documents that staleness.
#
# Nothing below restates how the wasm is built: `bun run build` does that
# itself, through `scripts/build-wasm.ts`. This file only supplies the
# toolchain that script expects to find.
#
# Driven by `cargo task publish-web-image` (tasks/src/publish_web_image.rs),
# which passes `--ssh default`: the install fetches visage, a private repo, over
# the SSH agent of the build.

# --------------------------------------------------------------------------
# Stage 1: the whole build. Wasm binary, glue, bundle, and the server.
# --------------------------------------------------------------------------
FROM rust:1.100-bookworm AS build

# Pinned, and lifted from the official image rather than piped from an install
# script. Keep it in step with `packageManager` in `package.json`, which CI
# reads.
COPY --from=oven/bun:1.5.0 /usr/local/bin/bun /usr/local/bin/bun

# `ring`'s C core is compiled for wasm32 and gcc cannot emit it. Debian's clang
# can, which is what `build-wasm.ts` looks for on PATH. `llvm` supplies
# `llvm-ar`, since GNU `ar` does not understand wasm objects. git and ssh are
# for visage, the view library of the web app: a private repo on GitHub.
RUN apt-get update \
 && apt-get install -y --no-install-recommends clang llvm git openssh-client \
 && rm -rf /var/lib/apt/lists/*
# GitHub's published host key (https://api.github.com/meta): the clone checks
# the server against it.
RUN echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' \
    > /etc/ssh/ssh_known_hosts

WORKDIR /app

# Ahead of any source: rustup reads this file and materialises the pinned
# toolchain on the first cargo call, and that download should not be repeated
# for a source edit.
COPY rust-toolchain.toml ./
RUN rustup show && rustup target add wasm32-unknown-unknown

# The prebuilt CLI, because `cargo install wasm-bindgen-cli` is minutes of
# compiling on every cache miss. Keep this in step with the `wasm-bindgen`
# version in `crates/agent-inject-wasm-client/Cargo.lock`. wasm-bindgen checks
# its own schema against the binary's and fails when they diverge, and
# `build-wasm.ts` prints the install line to fix it.
ARG WASM_BINDGEN_VERSION=0.2.126
RUN set -eux; \
    triple="$(uname -m)-unknown-linux-gnu"; \
    curl -fsSL "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${WASM_BINDGEN_VERSION}/wasm-bindgen-${WASM_BINDGEN_VERSION}-${triple}.tar.gz" \
      | tar -xz -C /usr/local/bin --strip-components=1 --wildcards '*/wasm-bindgen'; \
    wasm-bindgen --version

# Load-bearing: this file carries `--cfg getrandom_backend="wasm_js"` for
# wasm32, without which getrandom refuses to build at all. Cargo finds it by
# walking up from the working directory, and a nested `[workspace]` does not
# stop that walk, so `/app/crates/agent-inject-wasm-client` reaches
# `/app/.cargo/config.toml`.
COPY .cargo/config.toml .cargo/config.toml

# The wasm client is its own workspace and is never built from the root, but its
# path deps take `edition.workspace = true` from the ROOT manifest, so the root
# workspace has to be well formed. `members` names `tasks` as a literal path, so
# it has to exist even though nothing here compiles it.
COPY Cargo.toml Cargo.lock ./
COPY tasks/ tasks/
COPY crates/ crates/

# `packages/` comes along whole before the install: every member is named with
# `workspace:*`, and `--frozen-lockfile` fails if a member's manifest is absent.
# The cache mount keeps a re-run of the install cheap. The install reaches
# visage over SSH through the agent of the build (`docker build --ssh
# default`): this step sees the agent's socket only while it runs, and never
# the key. The image keeps neither.
COPY package.json bun.lock ./
COPY packages/ packages/
RUN --mount=type=cache,target=/root/.bun/install/cache \
    --mount=type=ssh \
    GIT_SSH_COMMAND='ssh -o StrictHostKeyChecking=yes' \
    bun install --frozen-lockfile

# Named rather than `COPY . ./`: this set has to stay one-to-one with
# `BUILD_INPUTS` in `tasks/src/publish_web_image.rs`, which decides whether a tag
# gets the `-dirty` suffix.
COPY scripts/ scripts/
COPY types/ types/
COPY tsconfig.base.json tsconfig.json bunfig.toml ./

# One step, because `bun run build` is self-contained: it builds the wasm, the
# glue, the bundle, and the content-addressed binary with its precompressed
# siblings.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/app/crates/agent-inject-wasm-client/target \
    bun run build

# Bundled rather than copied with its imports, so the runtime image carries no
# source tree.
RUN bun build ./scripts/serve.ts --target=bun --outfile=/app/out/scripts/serve.js

# --------------------------------------------------------------------------
# Stage 2: runtime.
# --------------------------------------------------------------------------
FROM oven/bun:1.5.0-slim AS runtime
WORKDIR /app

ENV PORT=3000

# The checkout's layout, reproduced: `serve.js` resolves `../dist/` against its
# own module URL, so `scripts/` beside `dist/` is what makes it need no
# configuration.
COPY --from=build --chown=bun:bun /app/dist/ ./dist/
COPY --from=build --chown=bun:bun /app/out/scripts/serve.js ./scripts/serve.js

USER bun
EXPOSE 3000

# `/app/` is the SPA shell, read from `dist/` per request, so this fails when
# `dist/` is missing or unreadable, not merely when the process has died.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["bun", "-e", "process.exit((await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/app/`)).ok ? 0 : 1)"]

CMD ["bun", "./scripts/serve.js"]
