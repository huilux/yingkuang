"""Build the offline Inter text face with a fixed optical size and variable weight."""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from fontTools import __version__
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

UPSTREAM_SHA256 = "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031"
TARGET = Path(__file__).resolve().parents[1] / "public/fonts/inter/YingkuangInterText[wght].ttf"


def build(source):
    data = source.read_bytes()
    if sha256(data).hexdigest() != UPSTREAM_SHA256:
        raise ValueError("Unexpected upstream Inter digest")
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    # Both the native text shaper and the rasterizer use the default optical
    # size. Remove that axis so a canvas cannot select a display master when
    # measuring a large em. Keep all weights and the original glyph coverage.
    instantiateVariableFont(font, {"opsz": 14}, inplace=True)
    if [axis.axisTag for axis in font["fvar"].axes] != ["wght"]:
        raise ValueError("Unexpected Inter variation axes")
    family = "Yingkuang Inter Text"
    ps = family.replace(" ", "")
    names = {
        1: family, 2: "Regular", 3: f"{font['head'].fontRevision:.3f};YK;{ps}-Regular",
        4: family, 6: ps + "-Regular", 16: family, 17: "Regular", 21: family, 22: "Regular", 25: ps,
    }
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())
    output = BytesIO()
    font.save(output)
    return output.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("upstream", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if __version__ != "4.62.1":
        parser.error("Reproducible builds require fontTools 4.62.1")
    result = build(args.upstream)
    if args.check:
        if result != TARGET.read_bytes():
            raise ValueError("Bundled Inter text face differs from build")
    else:
        TARGET.write_bytes(result)
    print(TARGET.name, len(result), sha256(result).hexdigest())
