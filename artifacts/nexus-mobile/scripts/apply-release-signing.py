#!/usr/bin/env python3
"""Add the release signing config to the generated Android build.gradle.

The Android release job passes four GitHub secrets to Gradle:

- ANDROID_KEYSTORE_PATH: path of the keystore file on the runner
- ANDROID_KEYSTORE_PASSWORD: password of the keystore
- ANDROID_KEY_ALIAS: name of the key inside the keystore
- ANDROID_KEY_PASSWORD: password of the key

When ANDROID_KEYSTORE_PATH is empty, the release build stays unsigned.
Google Play refuses an unsigned AAB, so this script prints a warning.
"""
import os
import pathlib
import sys

BLOCK = """
    signingConfigs {
        release {
            def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
"""


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: apply-release-signing.py <android/app/build.gradle>")
        return 2
    gradle = pathlib.Path(sys.argv[1])
    text = gradle.read_text()
    if "signingConfigs" not in text:
        text = text.replace("\n    buildTypes {", BLOCK + "\n    buildTypes {", 1)
        build_types_start = text.find("    buildTypes {")
        release_start = text.find("        release {", build_types_start)
        if release_start == -1:
            raise SystemExit("could not find the release block in build.gradle")
        insert_at = release_start + len("        release {\n")
        text = text[:insert_at] + "            signingConfig signingConfigs.release\n" + text[insert_at:]
        gradle.write_text(text)
    if os.environ.get("ANDROID_KEYSTORE_PATH"):
        print("Android signing: release builds use ANDROID_KEYSTORE_PATH")
    else:
        print(
            "::warning::Android signing not configured: "
            "ANDROID_KEYSTORE_PATH is empty, the AAB will be unsigned "
            "and Google Play will refuse it"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
