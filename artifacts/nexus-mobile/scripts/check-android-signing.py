#!/usr/bin/env python3
"""Check the Android release signing secrets before the long build.

Secrets (GitHub Actions):
- ANDROID_KEYSTORE_BASE64: base64 text of the keystore file (main way)
- ANDROID_KEYSTORE_PATH: OR a file path on the runner, OR base64 text
  pasted here by mistake (decoded too, with a note in the log)
- ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD

Behavior:
- No signing secret set at all: warn, exit 0 (unsigned AAB path).
- Any secret set: all are required. A missing secret, a missing file,
  a bad base64 text, a bad password, or a bad alias fails fast, exit 1.
- The check opens the keystore with keytool, then loads the key with a
  small Java program, because keytool does not test the key password.
  It needs a JDK (javac/java), which the CI job sets up for Gradle.
  It never prints a password or the base64 text.

On success it writes the verified file path and
ANDROID_SIGNING_CONFIGURED=true to GITHUB_ENV for the build steps.
"""
import base64
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile


def fail(message):
    print(f"::error::Android signing check failed: {message}")
    return 1


def looks_like_base64(value):
    # Base64 of a JKS file starts with '/'. So do not reject a leading
    # '/'. A real path is short, or ends with a keystore extension.
    return (
        len(value) >= 200
        and not value.startswith(("./", "~/"))
        and not re.search(r"\.(jks|keystore|p12|pfx)$", value, re.I)
        and re.fullmatch(r"[A-Za-z0-9+/=]+", value) is not None
    )


def key_readable(keystore_path, store_password, key_password, alias):
    """True when Java can load the key with the key password."""
    source = (
        "import java.io.*; import java.security.*;\n"
        "public class KCheck { public static void main(String[] a) throws Exception {\n"
        "  KeyStore ks = KeyStore.getInstance(KeyStore.getDefaultType());\n"
        "  try (InputStream in = new FileInputStream(a[0])) { ks.load(in, a[1].toCharArray()); }\n"
        "  ks.getKey(a[3], a[2].toCharArray()); } }\n"
    )
    with tempfile.TemporaryDirectory() as tmp:
        src = pathlib.Path(tmp, "KCheck.java")
        src.write_text(source)
        if subprocess.run(["javac", "-d", tmp, str(src)]).returncode != 0:
            return False
        return subprocess.run(
            ["java", "-cp", tmp, "KCheck", str(keystore_path),
             store_password, key_password, alias]
        ).returncode == 0


def main():
    path_value = (os.environ.get("ANDROID_KEYSTORE_PATH") or "").strip()
    b64_value = (os.environ.get("ANDROID_KEYSTORE_BASE64") or "").strip()
    store_password = os.environ.get("ANDROID_KEYSTORE_PASSWORD") or ""
    alias = (os.environ.get("ANDROID_KEY_ALIAS") or "").strip()
    key_password = os.environ.get("ANDROID_KEY_PASSWORD") or ""

    if not (path_value or b64_value or store_password or alias or key_password):
        print("::warning::Android signing not configured: the AAB will be "
              "unsigned and Google Play will refuse it")
        return 0

    missing = []
    if not path_value and not b64_value:
        missing.append("ANDROID_KEYSTORE_PATH or ANDROID_KEYSTORE_BASE64")
    if not store_password:
        missing.append("ANDROID_KEYSTORE_PASSWORD")
    if not alias:
        missing.append("ANDROID_KEY_ALIAS")
    if not key_password:
        missing.append("ANDROID_KEY_PASSWORD")
    if missing:
        return fail("signing secrets are incomplete, missing: " + ", ".join(missing))

    keystore_path = pathlib.Path(path_value)
    if b64_value or looks_like_base64(path_value):
        # ANDROID_KEYSTORE_BASE64 wins. Base64 in the path secret works too.
        try:
            raw = base64.b64decode(b64_value or path_value, validate=True)
        except Exception:
            return fail("the keystore base64 text does not decode. Re-copy it.")
        if not raw:
            return fail("the keystore base64 text decodes to an empty file.")
        if not b64_value:
            print("Android signing check: ANDROID_KEYSTORE_PATH holds base64 "
                  "text. Move it to ANDROID_KEYSTORE_BASE64.")
        keystore_path = pathlib.Path(tempfile.gettempdir()) / "nexus-release-keystore.jks"
        keystore_path.write_bytes(raw)
        print("Android signing check: base64 keystore decoded")
    elif not keystore_path.is_file():
        return fail("keystore file not found at ANDROID_KEYSTORE_PATH. "
                    "Check the path, or use ANDROID_KEYSTORE_BASE64.")

    if not shutil.which("keytool") or not shutil.which("javac"):
        return fail("keytool/javac not found on PATH. The CI job sets up Java 21 first.")

    proc = subprocess.run(
        ["keytool", "-list", "-keystore", str(keystore_path),
         "-storepass", store_password, "-alias", alias],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    if proc.returncode != 0:
        output = (proc.stdout + proc.stderr).decode("utf-8", "replace").lower()
        if "password" in output:
            return fail("the keystore password is wrong. Check ANDROID_KEYSTORE_PASSWORD.")
        if "alias" in output or "does not exist" in output:
            return fail(f"alias '{alias}' is not in the keystore. "
                        "Check ANDROID_KEY_ALIAS.")
        return fail("the file is not a readable keystore, or a password is wrong.")

    if not key_readable(keystore_path, store_password, key_password, alias):
        return fail("the key password is wrong, or the key cannot be read "
                    "with ANDROID_KEY_PASSWORD. Note: a PKCS12 keystore "
                    "needs the same password for the store and for the key.")

    print("Android signing check: keystore, alias and key password OK")
    env_file = os.environ.get("GITHUB_ENV")
    if env_file:
        with open(env_file, "a") as fh:
            fh.write(f"ANDROID_KEYSTORE_PATH={keystore_path}\n")
            fh.write("ANDROID_SIGNING_CONFIGURED=true\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
