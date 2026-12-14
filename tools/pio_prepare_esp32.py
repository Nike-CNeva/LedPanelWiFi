Import("env")

from pathlib import Path, PurePosixPath
from zipfile import ZipFile
import shutil

project = Path(env.subst("$PROJECT_DIR"))
archive_root = project / "libraries" / "для esp32 core 3.0.7 FastLed 3.9.4"
target_root = project / ".pio" / "extra_libs"

LIBRARIES = (
    ("FastLED.zip", "FastLED", "3.9.4"),
    ("ESPAsyncWebServer.zip", "ESPAsyncWebServer", None),
)


def extract_library(archive_name, library_name, expected_version=None):
    archive = archive_root / archive_name
    if not archive.is_file():
        raise RuntimeError("Required ESP32 library archive not found: " + str(archive))

    destination = target_root / library_name
    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir(parents=True, exist_ok=True)

    with ZipFile(archive, "r") as package:
        properties = [
            PurePosixPath(name)
            for name in package.namelist()
            if name == "library.properties" or name.endswith("/library.properties")
        ]
        if not properties:
            raise RuntimeError("library.properties not found in " + archive_name)

        properties.sort(key=lambda item: len(item.parts))
        root = properties[0].parent

        for member in package.infolist():
            name = PurePosixPath(member.filename)
            if name.is_absolute() or ".." in name.parts:
                raise RuntimeError("Unsafe path in " + archive_name + ": " + member.filename)

            if root.parts:
                if name.parts[:len(root.parts)] != root.parts:
                    continue
                relative = PurePosixPath(*name.parts[len(root.parts):])
            else:
                relative = name

            if not relative.parts or relative.parts[0] == "__MACOSX":
                continue

            output = destination.joinpath(*relative.parts)
            if member.is_dir():
                output.mkdir(parents=True, exist_ok=True)
                continue

            output.parent.mkdir(parents=True, exist_ok=True)
            with package.open(member, "r") as source, output.open("wb") as target:
                shutil.copyfileobj(source, target)

    metadata_file = destination / "library.properties"
    if not metadata_file.is_file():
        raise RuntimeError("Extracted library is incomplete: " + library_name)

    metadata = {}
    for line in metadata_file.read_text(encoding="utf-8", errors="replace").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            metadata[key.strip()] = value.strip()

    actual_version = metadata.get("version")
    if expected_version and actual_version != expected_version:
        raise RuntimeError(
            library_name + " version mismatch: expected " + expected_version +
            ", found " + str(actual_version)
        )

    print("Prepared " + library_name + " " + str(actual_version))


target_root.mkdir(parents=True, exist_ok=True)
for archive_name, library_name, expected_version in LIBRARIES:
    extract_library(archive_name, library_name, expected_version)
