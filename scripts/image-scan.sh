#!/bin/sh
# Scans container images for known vulnerabilities of their packages (IR962) and fails on a high or critical one that has
# a fix: sh scripts/image-scan.sh ac-gateway:dev ac-admin-web:dev
# Grype reads each image from a file, so the scanner gets no access to Docker. The file and the vulnerability database stay
# in the temporary directory that the first line names.
set -eu
grype=ghcr.io/anchore/grype:v0.122.1@sha256:661583704a253c0448ed63998b5ea2cd9d5a76ee71eedc4aed439b8ce3e93a1c
work=$(mktemp -d)
echo "working in $work"
mkdir "$work/db"
failed=""
broken=""
for image in "$@"; do
  echo "== $image"
  docker save "$image" -o "$work/image.tar"
  status=0
  docker run --rm --user "$(id -u):$(id -g)" --tmpfs /tmp:mode=1777 -e GRYPE_DB_CACHE_DIR=/db -e HOME=/tmp \
    -v "$work/db:/db" -v "$work/image.tar:/image.tar:ro" \
    "$grype" docker-archive:/image.tar --only-fixed --fail-on high -q || status=$?
  case $status in
    0) ;;
    2) failed="$failed $image" ;; # Grype's answer to --fail-on
    *) broken="$broken $image" ;;
  esac
done
[ -z "$broken" ] || echo "not scanned, Grype failed:$broken" >&2
[ -z "$failed" ] || { echo "high or critical vulnerabilities with a fix:$failed" >&2; exit 1; }
[ -z "$broken" ]
