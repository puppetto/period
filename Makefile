BLOOD ?= $(if $(wildcard $(HOME)/.blood/bin/blood),$(HOME)/.blood/bin/blood,blood)
PREFIX ?= $(HOME)/.local
SOURCES := $(filter-out %_tests.blood,$(wildcard *.blood)) package.lock
COMPACT := $(wildcard compact/*.blood) compact/host.m

.PHONY: all check test test-cloud test-compat compact portable install clean
all: period

period: $(SOURCES) $(COMPACT) build-small.sh Makefile
	"$(BLOOD)" pkg fetch
	sh build-small.sh "$(BLOOD)"

compact:
	REQUIRE_COMPACT=1 sh build-small.sh "$(BLOOD)"

portable: period-portable

period-portable: $(SOURCES) Makefile
	"$(BLOOD)" pkg fetch
	"$(BLOOD)" build --release --opt z --lto full -o $@

check:
	"$(BLOOD)" check
	"$(BLOOD)" lint
	cd compact && "$(BLOOD)" check && "$(BLOOD)" lint

test: period check
	"$(BLOOD)" test --release --timeout 20
	sh tests/cli.sh ./period

test-compat: compact period-portable
	python3 tests/compat.py ./period-portable ./period
	python3 tests/calendar_parity.py ./period-portable ./period
	python3 tests/compact.py ./period

# Keep the optional Workers emulator out of the build and installation.
test-cloud: period
	@set -eu; work=$$(mktemp -d "$${TMPDIR:-/tmp}/period-worker.XXXXXXXX"); \
	trap 'rm -rf "$$work"' EXIT; \
	npm install --prefix "$$work" --no-audit --no-fund miniflare@4.20260730.0; \
	cp tests/cloud.mjs "$$work/test.mjs"; \
	node "$$work/test.mjs" ./period

install: period
	install -d "$(DESTDIR)$(PREFIX)/bin"
	install -m 755 period "$(DESTDIR)$(PREFIX)/bin/period"

clean:
	rm -f period period-portable
