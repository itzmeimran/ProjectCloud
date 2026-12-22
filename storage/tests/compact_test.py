"""Run with python -I -B after preparing the Windows thumbnail worker."""
import io
import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "worker"))
import compact
from compact import Image, av


class CompactTest(unittest.TestCase):
    def check_output(self, result):
        size, data = result
        self.assertLessEqual(max(size), 512)
        self.assertLessEqual(len(data), 32768)
        with Image.open(io.BytesIO(data), formats=["WEBP"]) as check:
            check.load()
            self.assertEqual(check.size, size)
            return check.copy()

    def image(self, image):
        source = io.BytesIO()
        image.save(source, format="PNG")
        compact.src = io.BytesIO(source.getvalue())
        return self.check_output(compact.render(False, source.tell()))

    def test_transparency(self):
        tile = self.image(Image.new("RGBA", (1024, 512), (0, 90, 30, 110)))
        self.assertEqual(tile.size, (512, 256))
        self.assertEqual(tile.getpixel((1, 1))[3], 110)

    def test_noise(self):
        self.image(Image.effect_noise((512, 512), 75))

    def test_jpeg_decoder_fallback(self):
        from PIL import JpegImagePlugin
        data = io.BytesIO()
        Image.new("RGB", (640, 320), "blue").save(data, format="JPEG")
        with patch.object(JpegImagePlugin.JpegImageFile, "draft", side_effect=OSError):
            image = compact.photo(data.getvalue())
        self.assertEqual(image.size, (512, 256))
        self.assertGreater(image.getpixel((1,1))[2], 245)

    def test_video(self):
        media = io.BytesIO()
        with av.open(media, mode="w", format="mp4") as mux:
            stream = mux.add_stream("mpeg4", rate=24)
            stream.codec_context.width, stream.codec_context.height = 320, 240
            frame = av.VideoFrame.from_image(Image.new("RGB", (320,240), "red"))
            for packet in stream.encode(frame) + stream.encode(None):
                mux.mux(packet)
        original = compact.Ranges
        try:
            compact.Ranges = lambda _: io.BytesIO(media.getvalue())
            tile = self.check_output(compact.render(True, len(media.getvalue())))
            self.assertEqual(tile.size, (320, 240))
        finally:
            compact.Ranges = original


if __name__ == "__main__":
    unittest.main()
