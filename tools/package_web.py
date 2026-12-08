from pathlib import Path
import gzip
import shutil

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "web" / "dist"
TARGET = ROOT / "firmware" / "LedPanelWiFi_v1.14" / "data" / "web"
COMPRESSED_EXTENSIONS = {".html", ".js", ".css", ".json", ".svg", ".ico"}


def main():
    if not DIST.is_dir():
        raise SystemExit("Angular output directory does not exist: " + str(DIST))

    indexes = list(DIST.rglob("index.html"))
    if len(indexes) != 1:
        raise SystemExit("Expected exactly one built index.html, found " + str(len(indexes)))

    source_root = indexes[0].parent
    files = sorted(path for path in source_root.rglob("*") if path.is_file())
    if not files:
        raise SystemExit("Angular build output is empty")

    TARGET.mkdir(parents=True, exist_ok=True)

    # Keep the firmware's language, timezone and device-image resources under data/web/a.
    # Only replace generated Angular assets and its media directory.
    for existing in TARGET.iterdir():
        if existing.name == "a":
            continue
        if existing.is_dir():
            shutil.rmtree(existing)
        else:
            existing.unlink()

    total_source = 0
    total_packed = 0
    for source in files:
        relative = source.relative_to(source_root)
        destination = TARGET / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        total_source += source.stat().st_size

        if source.suffix.lower() in COMPRESSED_EXTENSIONS:
            destination = destination.with_name(destination.name + ".gz")
            with destination.open("wb") as raw:
                with gzip.GzipFile(
                    filename="",
                    mode="wb",
                    compresslevel=9,
                    fileobj=raw,
                    mtime=0,
                ) as packed:
                    with source.open("rb") as original:
                        shutil.copyfileobj(original, packed)
        else:
            shutil.copy2(source, destination)

        total_packed += destination.stat().st_size

    print("Packaged " + str(len(files)) + " Web assets")
    print("Source bytes: " + str(total_source))
    print("LittleFS Web bytes: " + str(total_packed))


if __name__ == "__main__":
    main()
