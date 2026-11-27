#!/bin/sh
# test_crush_shim.sh — bin/crush under a temporary HOME with a recording
# `polytoken` stub. Needs no Orca and no real Polytoken.

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SHIM="$HERE/../bin/crush"

PASS=0
FAIL=0
SKIP=0
BASE="/bin:/usr/bin:/sbin:/usr/sbin"
ok()   { PASS=$((PASS + 1)); echo "ok   - $1"; }
bad()  { FAIL=$((FAIL + 1)); echo "FAIL - $1${2:+: $2}"; }
skip() { SKIP=$((SKIP + 1)); echo "skip - $1"; }
inode() { ls -i "$1" 2>/dev/null | awk '{print $1}'; }

T=$(mktemp -d "${TMPDIR:-/tmp}/ptcs.XXXXXX") || { echo "mktemp failed"; exit 1; }
trap 'rm -rf "$T"' EXIT HUP INT TERM

# A stub that records how it was started: $0, argc, each arg on its own
# line, cwd and one env var. STUB_EXIT sets its exit status.
make_stub() { # dir [marker]
    mkdir -p "$1"
    cat > "$1/polytoken" <<EOF
#!/bin/sh
# stub ${2:-v1}
{
    printf 'self=%s\n' "\$0"
    printf 'argc=%s\n' "\$#"
    for a in "\$@"; do printf 'arg=<%s>\n' "\$a"; done
    printf 'cwd=%s\n' "\$(pwd -P)"
    printf 'marker=%s\n' "\${CRUSH_TEST_MARKER:-}"
} >> "\$STUB_LOG"
exit "\${STUB_EXIT:-0}"
EOF
    chmod 0755 "$1/polytoken"
}

new_home() { # name -> sets H, LOG, ALIAS
    H="$T/$1"
    mkdir -p "$H"
    LOG="$H/stub.log"
    ALIAS="$H/.local/share/polytoken-orca/crush"
    : > "$LOG"
}

run() { # extra-path-dir, then shim args; uses H and LOG
    _p=$1
    shift
    HOME="$H" PATH="$_p:$BASE" STUB_LOG="$LOG" XDG_DATA_HOME="" sh "$SHIM" "$@"
}

# --- 1. bare launch -> `<alias> new`, alias is the binary itself ----------------
new_home h1; make_stub "$H/bin"
run "$H/bin" > "$T/out" 2>&1
rc=$?
if [ $rc = 0 ] && grep -qx "self=$ALIAS" "$LOG" && grep -qx "argc=1" "$LOG" \
   && grep -qx "arg=<new>" "$LOG" && [ "$ALIAS" -ef "$H/bin/polytoken" ]; then
    ok "bare crush runs the hard-linked alias as: crush new"
else
    bad "bare launch" "rc=$rc log=$(tr '\n' ' ' < "$LOG") out=$(head -c 200 "$T/out")"
fi

# --- 2. Charm-only flags dropped, the rest kept in order -----------------------
: > "$LOG"
run "$H/bin" --yolo --model opus -y --facet plan > /dev/null 2>&1
if [ "$(grep -c '^arg=' "$LOG")" = 5 ] \
   && [ "$(grep '^arg=' "$LOG" | tr '\n' ' ')" = "arg=<new> arg=<--model> arg=<opus> arg=<--facet> arg=<plan> " ]; then
    ok "--yolo and -y dropped, other arguments passed to polytoken new in order"
else
    bad "flag mapping" "$(tr '\n' ' ' < "$LOG")"
fi

# --- 2b. a session subcommand replaces `new` (resume by hand) -------------------
: > "$LOG"
run "$H/bin" --yolo continue 0abc-slug > /dev/null 2>&1
run "$H/bin" attach > /dev/null 2>&1
run "$H/bin" --prompt continue > /dev/null 2>&1
if [ "$(grep -E '^(argc|arg)=' "$LOG" | tr '\n' ' ')" = "argc=2 arg=<continue> arg=<0abc-slug> argc=1 arg=<attach> argc=3 arg=<new> arg=<--prompt> arg=<continue> " ]; then
    ok "continue/attach as the first argument are kept as the subcommand; a value named continue is not"
else
    bad "session subcommands" "$(tr '\n' ' ' < "$LOG")"
fi

# --- 3. argument boundaries survive (spaces, quotes, empty) --------------------
: > "$LOG"
run "$H/bin" --prompt "fix the 'login' bug  now" "" > /dev/null 2>&1
if grep -qx "argc=4" "$LOG" && grep -qx "arg=<fix the 'login' bug  now>" "$LOG" && grep -qx "arg=<>" "$LOG"; then
    ok "arguments with spaces, quotes and an empty one keep their boundaries"
else
    bad "argument boundaries" "$(tr '\n' ' ' < "$LOG")"
fi

# --- 4. cwd and environment pass through, exit status comes back ---------------
: > "$LOG"
mkdir -p "$H/work space"
( cd "$H/work space" && CRUSH_TEST_MARKER=kept STUB_EXIT=7 run "$H/bin" > /dev/null 2>&1 )
rc=$?
if [ $rc = 7 ] && grep -qx "cwd=$(cd "$H/work space" && pwd -P)" "$LOG" && grep -qx "marker=kept" "$LOG"; then
    ok "cwd and environment pass through; Polytoken's exit status is returned"
else
    bad "cwd/env/exit" "rc=$rc $(tr '\n' ' ' < "$LOG")"
fi

# --- 5. --version answers from the real binary, creates no alias ---------------
new_home h5; make_stub "$H/bin"
run "$H/bin" --version > /dev/null 2>&1
rc=$?
if [ $rc = 0 ] && grep -qx "self=$H/bin/polytoken" "$LOG" && grep -qx "arg=<--version>" "$LOG" \
   && grep -qx "argc=1" "$LOG" && [ ! -e "$ALIAS" ]; then
    ok "--version runs polytoken --version and does not start a session"
else
    bad "--version" "rc=$rc $(tr '\n' ' ' < "$LOG")"
fi

# --- 6. --help prints usage without Polytoken -----------------------------------
new_home h6
run "$H/nobin" --help > "$T/out" 2>&1
rc=$?
if [ $rc = 0 ] && grep -q "Polytoken" "$T/out" && [ ! -s "$LOG" ]; then
    ok "--help prints the shim usage and runs nothing"
else
    bad "--help" "rc=$rc"
fi

# --- 7. Polytoken missing -> 127 with a clear message, nothing created ----------
if [ -x /opt/homebrew/bin/polytoken ] || [ -x /usr/local/bin/polytoken ]; then
    skip "missing-polytoken refusal (a system-wide polytoken exists on this machine)"
else
    new_home h7
    run "$H/nobin" --yolo > "$T/out" 2>&1
    rc=$?
    if [ $rc = 127 ] && grep -q "polytoken was not found" "$T/out" && [ ! -e "$H/.local" ]; then
        ok "missing polytoken: exit 127, clear message, nothing created"
    else
        bad "missing polytoken" "rc=$rc out=$(head -c 200 "$T/out")"
    fi
fi

# --- 8. found in ~/.local/bin when it is not on PATH ----------------------------
new_home h8; make_stub "$H/.local/bin"
run "$H/nobin" > /dev/null 2>&1
rc=$?
if [ $rc = 0 ] && grep -qx "self=$ALIAS" "$LOG" && [ "$ALIAS" -ef "$H/.local/bin/polytoken" ]; then
    ok "polytoken in ~/.local/bin is found without PATH"
else
    bad "~/.local/bin fallback" "rc=$rc $(tr '\n' ' ' < "$LOG")"
fi

# --- 9. a symlinked polytoken links the real file, not the symlink --------------
new_home h9; make_stub "$H/real"; mkdir -p "$H/bin"
ln -s "$H/real/polytoken" "$H/bin/polytoken"
run "$H/bin" > /dev/null 2>&1
if [ ! -L "$ALIAS" ] && [ "$(inode "$ALIAS")" = "$(inode "$H/real/polytoken")" ]; then
    ok "symlinked polytoken: the alias is a hard link to the real binary"
else
    bad "symlinked polytoken" "alias=$(ls -l "$ALIAS" 2>&1)"
fi

# --- 10. the alias follows a replaced binary (self-update) ---------------------
new_home h10; make_stub "$H/bin"
run "$H/bin" > /dev/null 2>&1
before=$(inode "$ALIAS")
rm -f "$H/bin/polytoken"; make_stub "$H/bin" "v2 after update"
run "$H/bin" > /dev/null 2>&1
after=$(inode "$ALIAS")
if [ -n "$before" ] && [ "$before" != "$after" ] && [ "$ALIAS" -ef "$H/bin/polytoken" ] \
   && [ "$(ls -A "$H/.local/share/polytoken-orca" | wc -l | tr -d ' ')" = 1 ]; then
    ok "replaced polytoken binary: alias re-linked, no staging leftovers"
else
    bad "alias refresh" "before=$before after=$after"
fi

# --- 11. ln fails (other filesystem) -> copy, then left alone while identical ---
new_home h11; make_stub "$H/bin"; mkdir -p "$H/fake"
printf '#!/bin/sh\necho "fake-ln: injected failure" >&2\nexit 1\n' > "$H/fake/ln"
chmod 0755 "$H/fake/ln"
run "$H/fake:$H/bin" > /dev/null 2>&1
rc=$?
copy=$(inode "$ALIAS")
run "$H/fake:$H/bin" > /dev/null 2>&1
if [ $rc = 0 ] && [ -n "$copy" ] && [ "$copy" != "$(inode "$H/bin/polytoken")" ] \
   && cmp -s "$ALIAS" "$H/bin/polytoken" && [ -x "$ALIAS" ] && [ "$copy" = "$(inode "$ALIAS")" ] \
   && [ "$(grep -c "^self=$ALIAS\$" "$LOG")" = 2 ]; then
    ok "ln failure: alias is an executable copy, reused while identical"
else
    bad "copy fallback" "rc=$rc copy=$copy"
fi

# --- 12. alias cannot be created -> error, Polytoken not started ----------------
new_home h12; make_stub "$H/bin"
mkdir -p "$H/.local"; : > "$H/.local/share"   # a file where the folder must go
run "$H/bin" > "$T/out" 2>&1
rc=$?
if [ $rc = 1 ] && grep -q "polytoken-orca" "$T/out" && [ ! -s "$LOG" ]; then
    ok "alias folder cannot be created: exit 1, clear message, nothing launched"
else
    bad "alias failure" "rc=$rc out=$(head -c 200 "$T/out") log=$(tr '\n' ' ' < "$LOG")"
fi

# --- 13. XDG_DATA_HOME (absolute) moves the alias; a relative one is ignored ----
new_home h13; make_stub "$H/bin"
HOME="$H" PATH="$H/bin:$BASE" STUB_LOG="$LOG" XDG_DATA_HOME="$H/xdg" sh "$SHIM" > /dev/null 2>&1
HOME="$H" PATH="$H/bin:$BASE" STUB_LOG="$LOG" XDG_DATA_HOME="relative/dir" sh "$SHIM" > /dev/null 2>&1
if grep -qx "self=$H/xdg/polytoken-orca/crush" "$LOG" && grep -qx "self=$ALIAS" "$LOG"; then
    ok "XDG_DATA_HOME is honoured when absolute and ignored when relative"
else
    bad "XDG_DATA_HOME" "$(grep '^self=' "$LOG" | tr '\n' ' ')"
fi

# --- 14. installed as documented: a `crush` symlink on PATH, run by name --------
new_home h14; make_stub "$H/bin"
ln -s "$SHIM" "$H/bin/crush"
chmod_ok=1; [ -x "$SHIM" ] || chmod_ok=0
HOME="$H" PATH="$H/bin:$BASE" STUB_LOG="$LOG" XDG_DATA_HOME="" crush --yolo > "$T/out" 2>&1
rc=$?
if [ $chmod_ok = 1 ] && [ $rc = 0 ] && grep -qx "self=$ALIAS" "$LOG" && grep -qx "argc=1" "$LOG"; then
    ok "a crush symlink on PATH resolves to the shim and launches Polytoken"
else
    bad "PATH symlink install" "rc=$rc executable=$chmod_ok out=$(head -c 200 "$T/out")"
fi

# --- 14b. used as Charm's command in Orca: run by full path, no PATH entry -------
# Orca types `<command> '--yolo'` into the terminal's shell; polytoken itself
# is found in ~/.local/bin even though nothing of ours is on PATH.
new_home h14b; make_stub "$H/.local/bin"
HOME="$H" PATH="$BASE" STUB_LOG="$LOG" XDG_DATA_HOME="" sh -c "'$SHIM' '--yolo' --model opus" > "$T/out" 2>&1
rc=$?
if [ $rc = 0 ] && grep -qx "self=$ALIAS" "$LOG" \
   && [ "$(grep '^arg=' "$LOG" | tr '\n' ' ')" = "arg=<new> arg=<--model> arg=<opus> " ]; then
    ok "run by full path as an Orca command override: --yolo dropped, Polytoken started as crush"
else
    bad "full-path command override" "rc=$rc out=$(head -c 200 "$T/out") log=$(tr '\n' ' ' < "$LOG")"
fi

# --- 15. never passes an orchestrator flag --------------------------------------
if ! grep -q "orchestrator" "$SHIM" && ! grep -qi "herdr" "$SHIM"; then
    ok "the shim never mentions an orchestrator or herdr"
else
    bad "orchestrator flag present in shim"
fi

echo "----"
echo "pass=$PASS fail=$FAIL skip=$SKIP"
[ "$FAIL" = 0 ]
