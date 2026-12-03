# Go tasks for the service module (Go "Organizing a Go module" server layout: cmd/ commands, internal/ packages;
# backend Go design §2, §10). Run from service/api. DB tests need the compose postgres service
# (docker compose --profile infra up -d postgres) and use their own database ac_test (IR171).
GO ?= GOTOOLCHAIN=auto go

gen:
	$(GO) run ./cmd/gen/ops

seed:
	$(GO) run ./cmd/seed

# lint runs every golangci-lint linter and formatter check of .golangci.yml (staticcheck among them) on the module, as
# CI's go-lint job and scripts/check.sh do; it must report 0 issues (CLAUDE.md, lint rules 5). Like vuln, it runs on
# the module's own toolchain.
lint:
	GOTOOLCHAIN=$(TOOLCHAIN) go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.15.0 run ./...

# unit tests next to the code (no database)
test-unit:
	$(GO) vet ./...
	$(GO) test -count=1 $$($(GO) list ./... | grep -v /test/)

# a fresh test database runs each suite in about a minute; one that kept every earlier run's rows took 12–20 minutes
TEST_TIMEOUT ?= 30m

# the integration suite runs in SHARDS processes at once, each on a fresh database of its own (scripts/test-shards.sh:
# ac_test_s1 ... for one server, ac_test_cluster_s1 ... for the split services)
SHARDS ?= 3
shards = SHARDS=$(SHARDS) TIMEOUT=$(TEST_TIMEOUT) sh scripts/test-shards.sh

# DB integration tests of the HTTP API (test/integration, black box through internal/server)
test-integration:
	$(shards)

# the integration suite against the split services: one server per domain on its own database role behind the
# gateway (IR194); any cross-domain table access fails. Its own fresh databases (ac_test_cluster_s1 ...), so it can run
# beside make test (make test-all).
test-cluster: test-cluster-run

# hostile inputs to every operation, after the whole suite, which gives the test accepted requests to spoil (IR961): ROUNDS
# inputs per operation and caller. security.yml runs it and fuzz every night.
ROUNDS ?= 15
test-hostile: testdb
	AC_HOSTILE_ROUNDS=$(ROUNDS) $(GO) test -count=1 -timeout 120m ./test/integration

# the fuzz tests of what reads outside data (IR964), each for FUZZ_TIME
FUZZ_TIME ?= 1m
fuzz:
	FUZZ_TIME=$(FUZZ_TIME) sh scripts/fuzz.sh

# everything on a fresh ac_test (AC_TEST_DATABASE_URL / AC_TEST_OWNER_DATABASE_URL override it for the package tests)
test: testdb test-run

# the packages on ac_test, then the integration suite in its shards
test-run:
	$(GO) vet ./...
	$(GO) test -count=1 -timeout $(TEST_TIMEOUT) $$($(GO) list ./... | grep -v /test/)
	RESET=$(RESET) $(shards)

test-cluster-run:
	RESET=$(RESET) CLUSTER=1 $(shards)

# both suites at once, each on its own database (about the time of the slower one). The databases are rebuilt one
# after the other first: their migrations update the cluster-wide login roles. The full logs stay in .test-all/.
test-all: testdb
	@RESET=only $(shards) && RESET=only CLUSTER=1 $(shards) && mkdir -p .test-all; \
	$(MAKE) test-run RESET=0 > .test-all/test.log 2>&1 & a=$$!; \
	$(MAKE) test-cluster-run RESET=0 > .test-all/test-cluster.log 2>&1 & b=$$!; \
	wait $$a; ra=$$?; wait $$b; rb=$$?; \
	grep -E '^(FAIL|--- FAIL|panic)' .test-all/test.log; echo "make test: exit $$ra"; \
	grep -E '^(FAIL|--- FAIL|panic)' .test-all/test-cluster.log; echo "make test-cluster: exit $$rb"; \
	[ $$ra -eq 0 ] && [ $$rb -eq 0 ]

# swagger builds the API description from the swag annotations of the operation handlers (IR220, REST routes IR222):
# swag formats the annotations, writes Swagger 2.0 JSON that the gateway embeds (GET /swagger.json, Swagger UI at
# /docs) and the copy in the design docs. scripts/swag_annotate.py --check (fed the mounted routes and parameters by
# cmd/gen/restdoc) fails when an annotation block or a route stub is missing or stale.
swagger:
	$(GO) run ./cmd/gen/restdoc | python3 scripts/swag_annotate.py --routes - --check
	$(GO) tool swag fmt -d ./internal,./cmd
	$(GO) tool swag init -g cmd/gateway/main.go -d . --parseInternal --overridesFile .swaggo -o internal/gateway/swagger --outputTypes json
	mkdir -p ../../docs/02-design/api && cp internal/gateway/swagger/swagger.json ../../docs/02-design/api/swagger.json

# migrations: 000001 is frozen (IR785); a schema change is a new internal/migrations/NNNNNN_name.up.sql with ALTERs,
# and the same change in docs/02-design/db/schema.sql (TestMigrationsMatchSchema checks they agree)
migrations:
	@echo "000001_init.up.sql is frozen: add internal/migrations/NNNNNN_name.up.sql with the ALTERs, and the same change to docs/02-design/db/schema.sql"

# resetdb rebuilds the development database "ac"; testdb / testdb-cluster rebuild the test databases (the suites
# leave their rows behind, so every suite run starts from a fresh one)
resetdb:
	sh scripts/resetdb.sh

testdb:
	DB=ac_test sh scripts/resetdb.sh

testdb-cluster:
	DB=ac_test_cluster sh scripts/resetdb.sh

testdb-exists:
	@docker exec $${PG_CONTAINER:-ac-project-postgres-1} psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'ac_test'" | grep -q 1 || DB=ac_test sh scripts/resetdb.sh

test-fresh: test

# coverage of internal/... from every test package (unit + integration), merged into coverage.out. The packages run on a
# fresh ac_test; the integration suite runs on a fresh database of its own (ac_test_s1, as its first shard does), because
# it expects the seed only and the package tests leave their rows behind (on one database it fails with 404s).
cover: testdb
	rm -rf .cover && mkdir -p .cover
	for p in $$($(GO) list -f '{{if or .TestGoFiles .XTestGoFiles}}{{.ImportPath}}{{end}}' ./... | grep -v /test/integration); do \
		$(GO) test -count=1 -coverpkg=./internal/... -coverprofile=.cover/$$(echo $$p | tr / _).out $$p >.cover/last.log 2>&1 || { cat .cover/last.log; exit 1; }; done
	DB=ac_test_s1 sh scripts/resetdb.sh >.cover/last.log 2>&1 || { cat .cover/last.log; exit 1; }
	AC_TEST_DB=ac_test_s1 $(GO) test -count=1 -timeout $(TEST_TIMEOUT) -coverpkg=./internal/... -coverprofile=.cover/integration.out ./test/integration >.cover/last.log 2>&1 || { cat .cover/last.log; exit 1; }
	python3 scripts/covermerge.py coverage.out .cover/*.out

# vuln checks the modules against the Go vulnerability database (govulncheck reports only what the code reaches;
# it needs the network; IR364). It runs on the module's own toolchain: govulncheck checks the standard library of the
# Go it runs with, and `go run pkg@version` alone picks the newest Go 1.26 release instead (IR503).
TOOLCHAIN := $(shell sed -n 's/^toolchain //p' go.mod)
vuln:
	GOTOOLCHAIN=$(TOOLCHAIN) go run golang.org/x/vuln/cmd/govulncheck@v1.9.0 ./...

.PHONY: test-hostile fuzz swagger gen seed lint test test-run test-unit test-integration test-cluster test-cluster-run test-all cover migrations resetdb testdb testdb-cluster testdb-exists test-fresh vuln
