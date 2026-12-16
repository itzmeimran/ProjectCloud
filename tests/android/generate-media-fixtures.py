"""Create non-sensitive Android decoder fixtures in a caller-supplied temporary directory."""
from pathlib import Path
import sys
import numpy as np
import tifffile
from pillow_heif import from_bytes
from pypdf import PdfWriter

target = Path(sys.argv[1])
target.mkdir(exist_ok=True, parents=True)
pixels = np.arange(320 * 240, dtype=np.uint16).reshape(240, 320)
image = from_bytes("RGB", (320, 240), bytes([65, 180, 90]) * 320 * 240)
image.save(target / "chart.heic", quality=80)
# Bayer mosaic with DNG version, camera, CFA layout, white level and calibration tags.
tags = [
    (50706, "B", 4, (1, 4, 0, 0), False),
    (50707, "B", 4, (1, 1, 0, 0), False),
    (50708, "s", 0, "CloudSpace Synthetic", False),
    (33421, "H", 2, (2, 2), False),
    (33422, "B", 4, (0, 1, 1, 2), False),
    (50717, "I", 1, 65535, False),
    (50721, "2i", 9, tuple(x for i in range(9) for x in (int(i % 4 == 0), 1)), False),
    (50728, "2I", 3, (1, 1, 1, 1, 1, 1), False),
    (50778, "H", 1, 21, False),
]
tifffile.imwrite(target / "chart.dng", pixels, photometric=32803, metadata=None, extratags=tags)
pdf = PdfWriter()
pdf.add_blank_page(width=400, height=600)
pdf.encrypt("fixture-only", algorithm="AES-128")
pdf.write(target / "protected.pdf")
