# PlatformIO pre-build script: data/wifi.json is embedded in the firmware but not in git (passwords),
# so create an empty one (= access point mode) when it is missing, and stop on invalid JSON
# (the board would silently fall back to the access point).
import json
import os
import sys

Import("env")  # noqa: F821 (provided by PlatformIO)

path = os.path.join(env.subst("$PROJECT_DIR"), "data", "wifi.json")  # noqa: F821
if not os.path.exists(path):
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"ssid": "", "password": ""}, f, indent=2)
        f.write("\n")
    print("created empty data/wifi.json (fill in ssid / password to join your network)")
else:
    try:
        with open(path, encoding="utf-8") as f:
            json.load(f)
    except ValueError as e:
        sys.stderr.write("data/wifi.json is not valid JSON: %s\n" % e)
        env.Exit(1)  # noqa: F821
