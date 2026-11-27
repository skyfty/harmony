from pathlib import Path

from PIL import Image, ImageDraw


SOURCE = Path(r"D:\Downloads\微信图片_20261126124252_3517_8.jpg")
OUTPUT = Path(r"D:\harmony\output\elevator_cutout")

# Coordinates follow the original 1440 x 1080 photo. Each shape is kept as a
# separate element so the wall between the elevator parts remains transparent.
PARTS = {
    "left_elevator_door": [
        (356, 349),
        (595, 350),
        (607, 788),
        (356, 788),
    ],
    "vent": [
        (629, 290),
        (752, 290),
        (753, 339),
        (628, 339),
    ],
    "left_control_panel": [
        (605, 498),
        (638, 498),
        (638, 605),
        (604, 605),
    ],
    "right_control_panel": [
        (743, 497),
        (775, 497),
        (775, 601),
        (742, 601),
    ],
    "right_elevator_door": [
        (789, 350),
        (1045, 351),
        (1052, 787),
        (798, 787),
    ],
}


def alpha_mask(size: tuple[int, int], polygon: list[tuple[int, int]]) -> Image.Image:
    scale = 4
    mask = Image.new("L", (size[0] * scale, size[1] * scale), 0)
    draw = ImageDraw.Draw(mask)
    draw.polygon([(x * scale, y * scale) for x, y in polygon], fill=255)
    return mask.resize(size, Image.Resampling.LANCZOS)


def checkerboard(size: tuple[int, int], square: int = 16) -> Image.Image:
    board = Image.new("RGB", size, (238, 238, 238))
    draw = ImageDraw.Draw(board)
    for y in range(0, size[1], square):
        for x in range(0, size[0], square):
            if (x // square + y // square) % 2:
                draw.rectangle(
                    (x, y, x + square - 1, y + square - 1),
                    fill=(205, 205, 205),
                )
    return board


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    components_dir = OUTPUT / "components"
    components_dir.mkdir(exist_ok=True)

    source = Image.open(SOURCE).convert("RGB")
    all_parts = sorted(PARTS)
    union = (
        min(point[0] for name in all_parts for point in PARTS[name]) - 2,
        min(point[1] for name in all_parts for point in PARTS[name]) - 2,
        max(point[0] for name in all_parts for point in PARTS[name]) + 2,
        max(point[1] for name in all_parts for point in PARTS[name]) + 2,
    )

    crop = source.crop(union)
    composite_alpha = Image.new("L", crop.size, 0)

    for name, polygon in PARTS.items():
        local_polygon = [
            (x - union[0], y - union[1])
            for x, y in polygon
        ]
        mask = alpha_mask(crop.size, local_polygon)
        composite_alpha.paste(mask, (0, 0), mask)

        part_bbox = (
            min(x for x, _ in local_polygon),
            min(y for _, y in local_polygon),
            max(x for x, _ in local_polygon),
            max(y for _, y in local_polygon),
        )
        part = crop.crop(part_bbox)
        part_mask = mask.crop(part_bbox)
        part.putalpha(part_mask)
        part.save(components_dir / f"{name}.png")

    cutout = crop.copy()
    cutout.putalpha(composite_alpha)
    cutout.save(OUTPUT / "elevator_cutout.png")

    preview = checkerboard(crop.size)
    preview.paste(cutout, (0, 0), cutout)
    preview.save(OUTPUT / "elevator_cutout_preview.png")

    print(f"cutout={OUTPUT / 'elevator_cutout.png'}")
    print(f"size={cutout.size}")
    print(f"alpha_bbox={cutout.getchannel('A').getbbox()}")


if __name__ == "__main__":
    main()
