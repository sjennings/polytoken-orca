#!/bin/sh
# test_uninstall_pi_bridge.sh — legacy/uninstall-pi-bridge.sh safety tests,
# run under a temporary HOME holding a hand-built copy of what the retired
# Pi masquerade installed. Includes sequenced mv-failure injection proving
# the hooks.json transaction (validate → stage → commit last → rollback).

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
UNINST="$HERE/../legacy/uninstall-pi-bridge.sh"

PASS=0
FAIL=0
BASE="/bin:/usr/bin:/sbin:/usr/sbin"
ok()  { PASS=$((PASS + 1)); echo "ok   - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "FAIL - $1${2:+: $2}"; }
mode_of() { ls -l "$1" 2>/dev/null | cut -c 1-10; }

command -v jq >/dev/null 2>&1 || { echo "jq is required for these tests"; exit 1; }

T=$(mktemp -d "${TMPDIR:-/tmp}/ptup.XXXXXX") || { echo "mktemp failed"; exit 1; }
trap 'rm -rf "$T"' EXIT HUP INT TERM

# fake mv for failure injection (fails the Nth call, otherwise the real mv)
MV_REAL=$(command -v mv)
mkdir -p "$T/bin"
cat > "$T/bin/mv" <<EOF
#!/bin/sh
if [ -n "\$FAKE_MV_FAIL_AT" ] && [ -n "\$FAKE_MV_COUNT_FILE" ]; then
    n=\$(cat "\$FAKE_MV_COUNT_FILE" 2>/dev/null || echo 0)
    n=\$((n + 1))
    echo "\$n" > "\$FAKE_MV_COUNT_FILE"
    if [ "\$n" = "\$FAKE_MV_FAIL_AT" ]; then
        echo "fake-mv: injected failure #\$n" >&2
        exit 1
    fi
fi
exec "$MV_REAL" "\$@"
EOF
chmod 0755 "$T/bin/mv"

MANAGED_NAMES="orca-pi-bridge-session-start orca-pi-bridge-pre-user-prompt orca-pi-bridge-pre-tool-use orca-pi-bridge-notification orca-pi-bridge-post-tool-use orca-pi-bridge-post-tool-use-failure orca-pi-bridge-stop"
MANAGED_JSON='["orca-pi-bridge-session-start","orca-pi-bridge-pre-user-prompt","orca-pi-bridge-pre-tool-use","orca-pi-bridge-notification","orca-pi-bridge-post-tool-use","orca-pi-bridge-post-tool-use-failure","orca-pi-bridge-stop"]'

# Unrelated entries as found on the operator's machine: another tool's hook,
# an `orca-*` name that is not ours, and the foreign orca-managed-polytoken-*
# family. All must survive.
UNRELATED='[{"name":"cc-discord-notify-stop","event":"stop","handler":{"bash":"echo notify"}},{"name":"orca-custom-hook","event":"stop","handler":{"bash":"echo custom"}},{"name":"orca-managed-polytoken-stop","event":"stop","handler":{"bash":"echo foreign"}},{"name":"my-own-hook","event":"pre_tool_use","matcher":"shell_exec","handler":{"bash":"echo mine"}}]'

managed_left() { # hooks-file -> number of managed entries still present
    jq --argjson m "$MANAGED_JSON" '[ .[] | select(.name as $n | $m | index($n)) ] | length' "$1"
}

# Builds the retired install under $1: hooks.json = unrelated[0..1] + the
# seven managed entries + unrelated[2..], both scripts 0755, the backups
# folder, and (with $2 = shim) the ~/.local/bin/pi symlink to the wrapper.
make_install() { # home [shim]
    _conf="$1/.config/polytoken"
    _bridge="$_conf/orca-bridge"
    mkdir -p "$_bridge/backups" "$1/.local/bin"
    _managed=$(for n in $MANAGED_NAMES; do
        printf '{"name":"%s","event":"stop","handler":{"bash":"\\"$HOME\\"/.config/polytoken/orca-bridge/orca-pi-hook.sh"}}\n' "$n"
    done | jq -s -c '.')
    jq -n -c --argjson u "$UNRELATED" --argjson m "$_managed" '$u[0:2] + $m + $u[2:]' > "$_conf/hooks.json"
    printf '#!/bin/sh\n# wrapper fixture\nexec polytoken new\n' > "$_bridge/pi-polytoken"
    printf '#!/bin/sh\n# hook fixture\nexit 0\n' > "$_bridge/orca-pi-hook.sh"
    chmod 0755 "$_bridge/pi-polytoken" "$_bridge/orca-pi-hook.sh"
    printf '[]\n' > "$_bridge/backups/hooks.json.20260918"
    if [ "${2:-}" = shim ]; then
        ln -s "$_bridge/pi-polytoken" "$1/.local/bin/pi"
    fi
}

# --- 1. full removal: only the seven names go, everything else is kept ----------
H1="$T/h1"; make_install "$H1" shim
J1="$H1/.config/polytoken/hooks.json"; D1="$H1/.config/polytoken/orca-bridge"
HOME="$H1" PATH="$BASE" sh "$UNINST" > "$T/out" 2>&1
rc=$?
if [ $rc = 0 ] && [ "$(managed_left "$J1")" = 0 ] \
   && [ "$(jq -c '.' "$J1")" = "$(printf '%s' "$UNRELATED" | jq -c '.')" ] \
   && [ ! -e "$D1" ] && [ ! -e "$H1/.local/bin/pi" ] && [ ! -L "$H1/.local/bin/pi" ]; then
    ok "removes exactly the seven managed entries, the scripts, the folder and our pi shim"
else
    bad "full removal" "rc=$rc left=$(managed_left "$J1" 2>/dev/null) out=$(head -c 200 "$T/out")"
fi

# --- 2. second run is a no-op ----------------------------------------------------
cp "$J1" "$T/after1.json"
HOME="$H1" PATH="$BASE" sh "$UNINST" > "$T/out" 2>&1
rc=$?
if [ $rc = 0 ] && grep -q "nothing to uninstall" "$T/out" && cmp -s "$J1" "$T/after1.json"; then
    ok "second run: nothing to uninstall, hooks.json byte-identical"
else
    bad "idempotent re-run" "rc=$rc"
fi

# --- 3. a pi that is not our shim is never touched ------------------------------
H3="$T/h3"; make_install "$H3"
ln -s /usr/bin/true "$H3/.local/bin/pi"
HOME="$H3" PATH="$BASE" sh "$UNINST" > /dev/null 2>&1
rc=$?
if [ $rc = 0 ] && [ "$(readlink "$H3/.local/bin/pi" 2>/dev/null)" = "/usr/bin/true" ] \
   && [ "$(managed_left "$H3/.config/polytoken/hooks.json")" = 0 ]; then
    ok "a pi symlink pointing elsewhere (the real Pi) is preserved"
else
    bad "foreign pi preserved" "rc=$rc pi=$(readlink "$H3/.local/bin/pi" 2>/dev/null)"
fi

# --- 4. first mv fails (staging): nothing changes --------------------------------
H4="$T/h4"; make_install "$H4" shim
J4="$H4/.config/polytoken/hooks.json"; D4="$H4/.config/polytoken/orca-bridge"
cp "$J4" "$T/orig4.json"; cp "$D4/pi-polytoken" "$T/wrap4"; cp "$D4/orca-pi-hook.sh" "$T/hook4"
rm -f "$T/mvcount"
FAKE_MV_FAIL_AT=1 FAKE_MV_COUNT_FILE="$T/mvcount" HOME="$H4" PATH="$T/bin:$BASE" sh "$UNINST" > /dev/null 2>&1
rc=$?
if [ $rc != 0 ] && cmp -s "$J4" "$T/orig4.json" \
   && cmp -s "$D4/pi-polytoken" "$T/wrap4" && cmp -s "$D4/orca-pi-hook.sh" "$T/hook4" \
   && [ "$(readlink "$H4/.local/bin/pi")" = "$D4/pi-polytoken" ]; then
    ok "mv failure while staging: hooks.json byte-identical, scripts and shim untouched"
else
    bad "staging failure" "rc=$rc"
fi

# --- 5. hooks.json commit fails after the renames: everything is restored --------
rm -f "$T/mvcount"
FAKE_MV_FAIL_AT=3 FAKE_MV_COUNT_FILE="$T/mvcount" HOME="$H4" PATH="$T/bin:$BASE" sh "$UNINST" > "$T/out" 2>&1
rc=$?
leftovers=$(ls -A "$H4/.config/polytoken" 2>/dev/null | grep -c '^\.uninstall-pi-bridge' || true)
if [ $rc != 0 ] && grep -q "rolling back" "$T/out" && cmp -s "$J4" "$T/orig4.json" \
   && cmp -s "$D4/pi-polytoken" "$T/wrap4" && cmp -s "$D4/orca-pi-hook.sh" "$T/hook4" \
   && [ "$(mode_of "$D4/pi-polytoken")" = "-rwxr-xr-x" ] && [ "$(mode_of "$D4/orca-pi-hook.sh")" = "-rwxr-xr-x" ] \
   && [ "$(readlink "$H4/.local/bin/pi")" = "$D4/pi-polytoken" ] && [ "${leftovers:-0}" = 0 ]; then
    ok "hooks.json commit failure: config, scripts (byte+mode) and shim restored, no staging leftovers"
else
    bad "commit rollback" "rc=$rc leftovers=${leftovers:-?} out=$(head -c 200 "$T/out")"
fi

# --- 6. malformed hooks.json: refuse without touching anything -------------------
H6="$T/h6"; make_install "$H6"
J6="$H6/.config/polytoken/hooks.json"
printf '["scalar-before", %s]\n' "$(jq -c '.[2]' "$J6")" > "$T/malformed.json"
cp "$T/malformed.json" "$J6"
HOME="$H6" PATH="$BASE" sh "$UNINST" > "$T/out" 2>&1
rc=$?
if [ $rc != 0 ] && cmp -s "$J6" "$T/malformed.json" && grep -q "malformed" "$T/out" \
   && [ -e "$H6/.config/polytoken/orca-bridge/pi-polytoken" ]; then
    ok "malformed hooks array: refuses (fail closed), nothing mutated"
else
    bad "malformed refusal" "rc=$rc out=$(head -c 200 "$T/out")"
fi

# --- 7. no jq on PATH: refuse while managed entries are present ------------------
H7="$T/h7"; make_install "$H7"
J7="$H7/.config/polytoken/hooks.json"; cp "$J7" "$T/orig7.json"
mkdir -p "$T/nojq"
for tool in sh cat grep mktemp mkdir cp mv rm ln ls readlink rmdir; do
    real=$(PATH="$BASE" command -v "$tool" 2>/dev/null) && ln -sf "$real" "$T/nojq/$tool"
done
HOME="$H7" PATH="$T/nojq" sh "$UNINST" > "$T/out" 2>&1
rc=$?
if [ $rc != 0 ] && cmp -s "$J7" "$T/orig7.json" && grep -q "jq is required" "$T/out" \
   && [ -e "$H7/.config/polytoken/orca-bridge/orca-pi-hook.sh" ]; then
    ok "without jq: refuses to edit hooks.json that holds managed entries"
else
    bad "no-jq refusal" "rc=$rc out=$(head -c 200 "$T/out")"
fi

# --- 8. nothing installed ---------------------------------------------------------
H8="$T/h8"; mkdir -p "$H8"
HOME="$H8" PATH="$BASE" sh "$UNINST" > "$T/out" 2>&1
rc=$?
if [ $rc = 0 ] && grep -q "nothing to uninstall" "$T/out"; then
    ok "nothing installed: exits 0"
else
    bad "nothing installed" "rc=$rc out=$(cat "$T/out")"
fi

echo "----"
echo "pass=$PASS fail=$FAIL"
[ "$FAIL" = 0 ]
