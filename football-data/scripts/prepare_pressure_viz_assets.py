from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[2]
APP_ASSETS = ROOT / "visualizations" / "france-spain-3d-pressure" / "assets"


def circular_portrait(source: Path, destination: Path, size: int = 300) -> None:
    with Image.open(source) as image:
        portrait = image.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((3, 3, size - 3, size - 3), fill=255)
    output = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    output.paste(portrait, (0, 0), mask)
    destination.parent.mkdir(parents=True, exist_ok=True)
    output.save(destination, optimize=True)


def prepare_player_portraits() -> int:
    count = 0
    for source in sorted((ROOT / "player-pictures").rglob("*.webp")):
        team = source.parent.name
        destination = APP_ASSETS / "players" / team / f"{source.stem}.png"
        circular_portrait(source, destination)
        count += 1
    return count


def prepare_team_logos() -> int:
    count = 0
    for source in sorted((ROOT / "team-logos" / "world-cup-26").glob("*.png")):
        destination = APP_ASSETS / "teams" / source.name
        destination.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(source) as image:
            image.convert("RGBA").resize((300, 300), Image.Resampling.LANCZOS).save(destination, optimize=True)
        count += 1
    return count


def main() -> None:
    player_count = prepare_player_portraits()
    logo_count = prepare_team_logos()
    print(f"Prepared {player_count} player portraits and {logo_count} team logos in {APP_ASSETS}")


if __name__ == "__main__":
    main()
