"""Isolated image/video decoder. Only framed media and dimensions cross the pipes."""
import io
import os
import struct
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "runtime", "python"))
import av
from PIL import Image, ImageOps
import pillow_heif

pillow_heif.options.DECODE_THREADS = 1
pillow_heif.options.DEPTH_IMAGES = False
pillow_heif.options.AUX_IMAGES = False
pillow_heif.register_heif_opener()
Image.MAX_IMAGE_PIXELS = 100_000_000
src, dst = sys.stdin.buffer, sys.stdout.buffer


class Ranges(io.RawIOBase):
    def __init__(self, length):
        self.length = length
        self.pos = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, pos, whence=0):
        new = (0, self.pos, self.length)[whence] + pos
        if new < 0:
            raise OSError("negative seek")
        self.pos = new
        return new

    def read(self, count=-1):
        n = min(self.length-self.pos, 262144, count if count >= 0 else self.length)
        if n <= 0:
            return b""
        dst.write(struct.pack(">iq", n, self.pos))
        dst.flush()
        data = src.read(n)
        if len(data) != n:
            raise EOFError()
        self.pos += n
        return data


def photo(data):
    image = Image.open(io.BytesIO(data), formats=["JPEG","PNG","WEBP","HEIF","AVIF","GIF"])
    if image.width * image.height > 100_000_000:
        raise ValueError("large image")
    try:
        image.draft("RGB", (768, 768))
        image.thumbnail((512, 512), Image.Resampling.LANCZOS)
        return ImageOps.exif_transpose(image)
    except OSError:
        # Some camera JPEGs read successfully with FFmpeg but not libjpeg.
        # Decode the same digest-verified bytes, never a filename or URL.
        if image.format != "JPEG" or not data.startswith(b"\xff\xd8\xff"):
            raise
        decoder = av.CodecContext.create("mjpeg", "r")
        decoder.thread_count = 1
        frame = decoder.decode(av.Packet(data))[0]
        if frame.width * frame.height > 100_000_000:
            raise ValueError("large frame")
        result = frame.to_image()
        result.thumbnail((512,512), Image.Resampling.LANCZOS)
        result.getexif()[274] = image.getexif().get(274, 1)
        return ImageOps.exif_transpose(result)


def render(video, length):
    if video:
        with av.open(Ranges(length), mode="r", format="mov",
                     options={"enable_drefs": "0", "use_absolute_path": "0"}) as container:
            stream = container.streams.video[0]
            if stream.codec_context.width * stream.codec_context.height > 64_000_000:
                raise ValueError("large video")
            stream.codec_context.thread_count = 2
            frame = next(container.decode(stream))
            rotation = int(frame.rotation) % 360
            image = frame.to_image()
            if rotation in (90, 180, 270):
                image = image.rotate(rotation, expand=True)
    else:
        data = src.read(length)
        if len(data) != length:
            raise EOFError("Incomplete frame")
        image = photo(data)
    image = image.convert("RGBA" if image.has_transparency_data else "RGB")
    image.info.clear()
    for edge, quality in [(512,82),(448,80),(384,78),(320,76),(288,74),(256,72),
                          (224,70),(192,68),(160,68),(128,68),(96,68)]:
        tile = ImageOps.contain(image, (edge,edge), Image.Resampling.LANCZOS) if max(image.size)>edge else image
        output = io.BytesIO()
        tile.save(output, format="WEBP", quality=quality, method=4)
        if 0 < output.tell() <= 32768:
            output.seek(0)
            with Image.open(output, formats=["WEBP"]) as check:
                check.load()
                if check.size != tile.size:
                    raise ValueError("size mismatch")
            return tile.size, output.getvalue()
    raise ValueError("too large")


if __name__ == "__main__":
    while header := src.read(9):
        try:
            (w, h), data = render(*struct.unpack(">?q", header))
            dst.write(struct.pack(">iii", -len(data), w, h) + data)
            dst.flush()
        except Exception as exc:
            print(type(exc).__name__, file=sys.stderr, flush=True)
            break
