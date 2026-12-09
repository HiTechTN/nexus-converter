#!/usr/bin/env bash
# Install a fresh Android SDK (command-line tools + packages).
#
# Used by the release and CI workflows. Writes ANDROID_HOME and
# ANDROID_SDK_ROOT to $GITHUB_ENV and platform-tools to $GITHUB_PATH
# when those files exist (no-op locally).
#
# Why this script exists: `yes | sdkmanager --licenses` under
# `set -o pipefail` returns 141 (SIGPIPE) when sdkmanager exits
# before reading all input. That killed the Android job at the
# "Setup Android SDK" step on v2.0.3 and v2.0.4. Here the license
# step runs with pipefail off, and its result is checked by the
# license files it must create.
set -euo pipefail

SDK_DIR="${ANDROID_SDK_DIR:-$HOME/android-sdk}"
TOOLS_ZIP="${TOOLS_ZIP:-/tmp/cmdline-tools.zip}"
TOOLS_TMP="${TOOLS_TMP:-/tmp/android-cmdline-tools}"
TOOLS_URL="https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
PACKAGES=("platform-tools" "platforms;android-34" "build-tools;34.0.0")

rm -rf "$SDK_DIR" "$TOOLS_TMP" "$TOOLS_ZIP"
mkdir -p "$SDK_DIR/cmdline-tools"

curl --retry 3 --retry-delay 5 -fsSL -o "$TOOLS_ZIP" "$TOOLS_URL"
unzip -qo "$TOOLS_ZIP" -d "$TOOLS_TMP"
mv "$TOOLS_TMP/cmdline-tools" "$SDK_DIR/cmdline-tools/latest"

SDKMANAGER="$SDK_DIR/cmdline-tools/latest/bin/sdkmanager"
test -x "$SDKMANAGER"

# Accept all licenses. Do not use pipefail here: `yes` gets SIGPIPE
# (exit 141) when sdkmanager stops reading, which is success.
set +o pipefail
yes | "$SDKMANAGER" --sdk_root="$SDK_DIR" --licenses > /dev/null
set -o pipefail
test -f "$SDK_DIR/licenses/android-sdk-license"

"$SDKMANAGER" --sdk_root="$SDK_DIR" "${PACKAGES[@]}"

test -d "$SDK_DIR/platforms/android-34"
test -x "$SDK_DIR/platform-tools/adb"
test -x "$SDK_DIR/build-tools/34.0.0/apksigner"

if [ -n "${GITHUB_ENV:-}" ]; then
  echo "ANDROID_HOME=$SDK_DIR" >> "$GITHUB_ENV"
  echo "ANDROID_SDK_ROOT=$SDK_DIR" >> "$GITHUB_ENV"
fi
if [ -n "${GITHUB_PATH:-}" ]; then
  echo "$SDK_DIR/platform-tools" >> "$GITHUB_PATH"
fi

"$SDKMANAGER" --sdk_root="$SDK_DIR" --list_installed | head -n 40
echo "Android SDK ready at $SDK_DIR"
