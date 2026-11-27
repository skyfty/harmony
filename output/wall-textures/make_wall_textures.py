from pathlib import Path
from collections import deque

from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parent
REFERENCE = Path(r"D:\Downloads\11401872178_2128419834.jpg")


def background_alpha(image: Image.Image) -> Image.Image:
    rgba = image.convert("RGBA")
    source = rgba.load()
    alpha = Image.new("L", image.size, 255)
    mask = alpha.load()
    width, height = image.size
    visited = bytearray(width * height)
    queue = deque()

    def is_background(x: int, y: int) -> bool:
        r, g, b, _ = source[x, y]
        return min(r, g, b) >= 238 and max(r, g, b) - min(r, g, b) <= 16

    for x in range(width):
        queue.extend(((x, 0), (x, height - 1)))
    for y in range(height):
        queue.extend(((0, y), (width - 1, y)))

    while queue:
        x, y = queue.popleft()
        index = y * width + x
        if visited[index] or not is_background(x, y):
            continue
        visited[index] = 1
        mask[x, y] = 0
        if x > 0:
            queue.append((x - 1, y))
        if x + 1 < width:
            queue.append((x + 1, y))
        if y > 0:
            queue.append((x, y - 1))
        if y + 1 < height:
            queue.append((x, y + 1))

    # Remove the red and yellow belts, including their pale anti-aliased fringe.
    # The stanchion itself is neutral metal, so any visible chroma is belt residue.
    for y in range(height):
        for x in range(width):
            r, g, b, _ = source[x, y]
            is_red = r > 165 and g < 130 and b < 110
            is_yellow = r > 175 and g > 155 and b < 115
            is_colored_belt_fringe = (
                max(r, g, b) - min(r, g, b) >= 14
                and (r >= g or g >= b)
            )
            if is_red or is_yellow or is_colored_belt_fringe:
                mask[x, y] = 0

    # Feather only the alpha edge to avoid hard saw-tooth outlines.
    soft_alpha = alpha.filter(ImageFilter.GaussianBlur(0.55))
    rgba.putalpha(soft_alpha)
    return rgba


def make_post() -> Image.Image:
    reference = Image.open(REFERENCE).convert("RGB")
    # Left stanchion, including the wide base and the two black retractor heads.
    crop = reference.crop((0, 132, 218, 684))
    post = background_alpha(crop)
    bbox = post.getchannel("A").getbbox()
    if bbox:
        post = post.crop(bbox)
    canvas = Image.new("RGBA", (post.width + 8, post.height + 8), (0, 0, 0, 0))
    canvas.alpha_composite(post, (4, 4))
    return canvas


def make_belts() -> Image.Image:
    width, height = 1024, 768
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    def draw_belt(center_y: int, color: tuple[int, int, int, int]) -> None:
        band_height = 25
        top = center_y - band_height // 2
        bottom = center_y + band_height // 2
        draw.rounded_rectangle(
            (-8, top, width + 8, bottom),
            radius=7,
            fill=color,
        )
        highlight = tuple(min(255, channel + 24) for channel in color[:3]) + (125,)
        draw.rectangle(
            (0, top + 4, width, top + 7),
            fill=highlight,
        )
        shadow = tuple(max(0, channel - 34) for channel in color[:3]) + (145,)
        draw.rectangle(
            (0, bottom - 6, width, bottom - 2),
            fill=shadow,
        )

    # Match the belt centers in the reference: red near the top, yellow near mid-height.
    draw_belt(round(height * (1 - 0.91)), (255, 32, 22, 255))
    draw_belt(round(height * (1 - 0.535)), (255, 244, 0, 255))
    return image


def checkerboard(size: tuple[int, int], cell: int = 16) -> Image.Image:
    image = Image.new("RGBA", size, (238, 238, 238, 255))
    draw = ImageDraw.Draw(image)
    for y in range(0, size[1], cell):
        for x in range(0, size[0], cell):
            if ((x // cell) + (y // cell)) % 2:
                draw.rectangle((x, y, x + cell - 1, y + cell - 1), fill=(205, 205, 205, 255))
    return image


def make_preview(post: Image.Image, belts: Image.Image) -> Image.Image:
    preview_width = 1200
    preview_height = 720
    preview = checkerboard((preview_width, preview_height))
    post_width = round(post.width * (preview_height - 40) / post.height)
    fitted_post = post.resize((post_width, preview_height - 40), Image.Resampling.LANCZOS)
    bay = belts.resize((760, 228), Image.Resampling.LANCZOS)
    left_x = 130
    right_x = 850
    preview.alpha_composite(bay, (left_x, 220))
    preview.alpha_composite(fitted_post, (40, 20))
    preview.alpha_composite(fitted_post, (right_x, 20))
    return preview.convert("RGB")


def main() -> None:
    post = make_post()
    belts = make_belts()
    post.save(ROOT / "retractable-barrier-post.png")
    belts.save(ROOT / "retractable-barrier-belts.png")
    make_preview(post, belts).save(ROOT / "retractable-barrier-preview.jpg", quality=94)
    print(f"post={post.size} belts={belts.size}")


if __name__ == "__main__":
    main()
