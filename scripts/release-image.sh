#!/usr/bin/env bash
# Builds the MMP image for amd64 and arm64 and, with --push, publishes it to Docker Hub and to
# GitHub's container registry. This is the manual twin of .github/workflows/release.yml.
#
#   npm run release:image                  build both architectures, push nothing (a check)
#   npm run release:image -- --push        build and push <image>:<version> (+ 5.0, 5, latest) to every image
#   npm run release:image -- --push --latest
#                                          also move `latest` for a pre-release, e.g. while testing an alpha
#
# IMAGES picks where to push (space separated). The version comes from apps/server/package.json.
# Pushing needs a login to each registry: `docker login` for Docker Hub, `docker login ghcr.io` for GitHub.
set -euo pipefail

IMAGES="${IMAGES:-crazything1/mmp ghcr.io/crazy-thing/mmp}"
PLATFORMS="${PLATFORMS:-linux/amd64,linux/arm64}"
PUSH=false
FORCE_LATEST=false
for arg in "$@"; do
  case "$arg" in
    --push) PUSH=true ;;
    --latest) FORCE_LATEST=true ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

# The registry an image lives in: the first part of its name if that looks like a host, else Docker Hub.
registry_of() {
  local first="${1%%/*}"
  if [[ "$first" == *.* || "$first" == *:* || "$first" == localhost ]]; then echo "$first"; else echo "docker.io"; fi
}

# Prints the account Docker is logged in to a registry as, from the credential store or config.json.
registry_user() {
  local registry="$1" key store
  key="$registry"
  [[ "$registry" == docker.io ]] && key="https://index.docker.io/v1/"
  store="$(node -p "try { require(require('os').homedir() + '/.docker/config.json').credsStore || '' } catch { '' }" 2>/dev/null)"
  if [[ -n "$store" ]] && command -v "docker-credential-$store" >/dev/null; then
    "docker-credential-$store" list 2>/dev/null | KEY="$key" node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const m=JSON.parse(s);process.stdout.write(m[process.env.KEY]||m['https://'+process.env.KEY]||'')}catch{}})"
  else
    KEY="$key" node -e "try{const a=require(require('os').homedir()+'/.docker/config.json').auths||{};if(a[process.env.KEY])process.stdout.write('(logged in)')}catch{}"
  fi
}

cd "$(dirname "$0")/.."
VERSION="$(node -p "require('./apps/server/package.json').version")"
REVISION="$(git rev-parse --short HEAD 2>/dev/null || echo uncommitted)"

if ! docker info >/dev/null 2>&1; then
  echo "Docker isn't running. Start Docker Desktop and try again." >&2
  exit 1
fi

TAG_NAMES=("$VERSION")
if [[ "$VERSION" != *-* ]]; then
  MAJOR="${VERSION%%.*}"
  MINOR="${VERSION#*.}"; MINOR="${MINOR%%.*}"
  TAG_NAMES+=("$MAJOR.$MINOR" "$MAJOR" "latest")
elif $FORCE_LATEST; then
  TAG_NAMES+=("latest")
fi

TAG_ARGS=()
for image in $IMAGES; do
  for tag in "${TAG_NAMES[@]}"; do TAG_ARGS+=(--tag "$image:$tag"); done
done

if $PUSH; then
  if [[ -n "$(git status --porcelain 2>/dev/null)" || "$REVISION" == uncommitted ]]; then
    echo "Warning: building from uncommitted changes. The image won't match any commit." >&2
  fi
  missing=false
  for image in $IMAGES; do
    registry="$(registry_of "$image")"
    if [[ -z "$(registry_user "$registry")" ]]; then
      echo "Not logged in to $registry (for $image)." >&2
      if [[ "$registry" == ghcr.io ]]; then
        echo "  Run: gh auth refresh -s write:packages && gh auth token | docker login ghcr.io -u <github-user> --password-stdin" >&2
      else
        echo "  Run: docker login $([[ "$registry" == docker.io ]] || echo "$registry ")-u ${image%%/*}" >&2
      fi
      missing=true
    fi
  done
  $missing && exit 1
fi

echo "Images:    $IMAGES"
echo "Version:   $VERSION (revision $REVISION)"
echo "Platforms: $PLATFORMS"
echo "Tags:      ${TAG_NAMES[*]}"
echo "Push:      $PUSH"
echo

OUTPUT=()
if $PUSH; then OUTPUT=(--push); fi

docker buildx build \
  --platform "$PLATFORMS" \
  "${TAG_ARGS[@]}" \
  --label "org.opencontainers.image.title=MMP" \
  --label "org.opencontainers.image.description=Modpack Management Panel: modpack server, admin panel and file hosting" \
  --label "org.opencontainers.image.version=$VERSION" \
  --label "org.opencontainers.image.revision=$REVISION" \
  --label "org.opencontainers.image.source=https://github.com/crazy-thing/mmp" \
  ${OUTPUT[@]+"${OUTPUT[@]}"} \
  .

echo
if $PUSH; then
  echo "Published. On any computer with Docker:"
  for image in $IMAGES; do echo "  docker pull $image:$VERSION"; done
  if [[ "$VERSION" == *-* ]] && ! $FORCE_LATEST; then
    echo "  (pre-release: set MMP_VERSION=$VERSION in .env, since it isn't tagged latest)"
  fi
else
  echo "Both architectures built. Nothing was pushed. Add --push to publish."
fi
