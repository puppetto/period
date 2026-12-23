#!/bin/sh
# Build a native Blood program with only the Darwin services Period uses.
set -eu
blood=$1
llvm=${LLVM_BIN:-/opt/homebrew/opt/llvm/bin}
if [ "$(uname -sm)" != "Darwin arm64" ] || [ ! -x "$llvm/llvm-link" ] ||
   [ ! -x "$llvm/opt" ] || [ ! -x "$llvm/llc" ]; then
    if [ "${REQUIRE_COMPACT:-0}" = 1 ]; then
        echo "The compact target requires Apple Silicon and LLVM_BIN with llvm-link, opt and llc." >&2
        exit 1
    fi
    echo "Building portable Period"
    exec "$blood" build --release --opt z --lto full -o period
fi

root=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/period-build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM

# Embed the same help and service templates as the portable entry point.
# Keep these read-only strings in the space already reserved for constants.
awk '
    /^priv const HELP:.*"""$/ {name="help"; next}
    /^        return """$/ {name=++unit == 1 ? "launchd" : "systemd"; next}
    !name {next}
    /^"""$/ {
        if (!started) exit 1
        if (name=="help") print "\"\\n\""
        print ";"
        started=0; name=""; next
    }
    {
        if (!started) print "static const char " name "_text[] __attribute__((section(\"__DATA_CONST,__const\"))) ="
        else print "\"\\n\""
        if (name!="help") {
            gsub(/%/,"%%")
            gsub(/\$(binary|home)/,"%@")
        }
        gsub(/"/,"\\\"")
        print "\"" $0 "\""
        started=1
    }
    END {if (unit!=2 || started) exit 1}
' options.blood unit.blood > "$work/templates.h"

(cd compact && "$blood" build --emit ir -o "$work/ir")
cd "$work"
# This adapter is specific to the pinned Blood 0.0.19 export format. Fail
# closed if the entry ABI changes. Foundation supplies argv and I/O directly.
entry=$(sed -n 's/^ .*call fastcc i8 \(@blood\$compact_compact\.main\$[0-9a-f]*\)().*/\1/p' ir/*-entry.ll)
test -n "$entry"
mv ir/*-entry.ll generated-entry.ll
mv ir/*-rt.ll runtime.ll
# Only fixed-layout values and opaque references cross this boundary. Keep the
# compiler's TLS storage and fatal checks. Unsupported runtime calls will be
# undefined symbols, so introducing one fails the link.
sed -n '/^target datalayout = /p; /^target triple = /p' generated-entry.ll > main.ll
grep '^@__blood_rt_tls = ' runtime.ll >> main.ll
cat >> main.ll <<EOF
declare void @abort() noreturn
define void @__blood_trap_integer_overflow(ptr %site) cold noreturn {
    call void @abort()
    unreachable
}
define void @__blood_trap_bounds(ptr %site, i64 %index, i64 %len) cold noreturn {
    call void @abort()
    unreachable
}
define void @__blood_trap_assertion_failed(ptr %site) cold noreturn {
    call void @abort()
    unreachable
}
declare fastcc i8 $entry()
define i32 @main(i32 %argc, ptr %argv, ptr %envp) {
    %code = call fastcc i8 $entry()
    %result = zext i8 %code to i32
    ret i32 %result
}
EOF

"$llvm/llvm-link" main.ll ir/*.ll -o all.bc
"$llvm/opt" -S -passes=internalize,globaldce -internalize-public-api-list=main all.bc -o all.ll
LC_ALL=C sed -E \
    -e '/^attributes #[0-9]+ = .*"target-cpu"/s/= \{ /= { optsize minsize /' \
    -e '/^define /s/ align (64|128) \{$/ align 4 {/' all.ll > size.ll
"$llvm/opt" -passes='default<Oz>,mergefunc,globaldce' size.ll -o period.bc
"$llvm/llc" -filetype=obj -mtriple=arm64-apple-macosx15.0 -enable-machine-outliner=always \
    -machine-outliner-reruns=2 period.bc -o period.o
# Place literal strings with the read-only constants. This uses the
# existing 16 KiB page instead of extending the executable text segment.
xcrun clang -Oz -mmacosx-version-min=15.0 -Wl,-dead_strip,-x -I. \
    -fno-objc-arc -fno-objc-exceptions -fno-objc-msgsend-selector-stubs \
    -fno-unwind-tables -fno-asynchronous-unwind-tables \
    -Wl,-rename_section,__TEXT,__cstring,__DATA_CONST,__cstring \
    period.o "$root/compact/host.m" -Wl,-delay-lcurl -framework Foundation -o period
codesign --verify ./period
wc -c period
if [ "$(wc -c < period)" -ge 100000 ]; then
    echo "Period exceeded its compact build limit of 99,999 bytes." >&2
    exit 1
fi
mv period "$root/period"
