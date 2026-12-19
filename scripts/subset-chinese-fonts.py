"""Build the two OFL Chinese subsets with fontTools 4.62.1, offline.

Pass a directory containing NotoSansSC.ttf and NotoSerifSC.ttf downloaded
from the pinned URLs in public/fonts/sources.json. No user files are read.
"""
import argparse
from io import BytesIO
from hashlib import sha256
from pathlib import Path

from fontTools import __version__, subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FACES = {
    "Sans": "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da",
    "Serif": "050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9",
}

# Extend GB 2312 with characters used in names, place names and photo labels.
# Do not harvest private names, locations or example photos from the workspace.
EXTRA = """
亞倫偉傑傾償內冊劉動區參吳呂喆單國園圖場塵壓壯夢奧妧婳婼媞媱嬛孫學宬實寧寬寶
專對導尛層岡島峽嵚巒師帶庫廈廣張強彧徠愛慶憶懷戶捲掃揚擇據攝數昇時晞暘曈曉曌
書東條梣楊楓業極榮構樂樓標樣樹橋機橦橫檔櫻權歐歲沄沖洢洸洺淯淺湉湊溫滿漁潔澂
澤濕濟濱濾瀏瀟灘灣為烏無煙燈燊玥珣珺現瑄瑋璟畫碼祎祐禛禤穎簡簽籠籤紀約紅紐絡
絲經維網緊線編緯縮繩繪繫羅義翀習聯聰聽膠臺與舊芃莀華萩萬葉蓮蔣蕭藍藝蘇蘋蘭處
術裏補裡製視覺覽計訊記設許詩誌語調諧諾謐謝譚讀變豎貓貴賈賓賢質賴赟趙車軌軒輕
輯轉週運過遠適選遼邊鄉鄠鄧鄭鈞銘錄錢錦錯錶鍾鎮鏡鐘鐵鑾镕長門閃間閱陝陣陳陸陽
際隨雙雜雲電霧靈靜韓韻順頭題風馬馮馳騰體魚鳥鳳鳴鴻鵝鵬鹮麗黃點龍
"""


def characters():
    # Only 5 slots in zones 16-87 are unassigned.
    encoded = b"".join(bytes((row, col)) for row in range(0xB0, 0xF8) for col in range(0xA1, 0xFF))
    base = encoded.decode("gb2312", errors="ignore")
    if len(base) != 6763:
        raise ValueError("Unexpected GB 2312 repertoire")
    return set(base + "".join(EXTRA.split()))


def build(source, kind):
    if sha256(source.read_bytes()).hexdigest() != FACES[kind]:
        raise ValueError(f"Unexpected upstream digest for {source.name}")
    font = TTFont(source, recalcTimestamp=False)
    cmap = set(font.getBestCmap())
    codes = set(map(ord, characters()))
    if not codes <= cmap:
        raise ValueError(f"Missing Han characters {sorted(codes - cmap)}")
    # Retain Latin, Greek, punctuation, camera units, symbols and fullwidth forms.
    for start, end in [
        (0x20, 0x024F), (0x0300, 0x03FF), (0x1E00, 0x1EFF), (0x2000, 0x22FF),
        (0x2460, 0x26FF), (0x3000, 0x303F), (0xFF01, 0xFFEF),
    ]:
        codes.update(cmap.intersection(range(start, end + 1)))
    codes.update(cmap.intersection(map(ord, "㎜㎝㎞㎡㎟㎠㎢㎐㎑㎒㎓㎏㏄㎳㎛")))
    settings = subset.Options()
    settings.name_IDs = ["*"]
    settings.name_languages = ["*"]
    # The renderer positions horizontal glyph runs itself, including rotated
    # captions. Keep the variable outlines and advance widths in both engines.
    settings.layout_features = []
    settings.hinting = False
    settings.drop_tables += ["vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB"]
    sub = subset.Subsetter(options=settings)
    sub.populate(unicodes=codes)
    sub.subset(font)
    instantiateVariableFont(font, {"wght": (400, 700)}, inplace=True)

    # Independent family and PostScript names for the modified fonts. Retain
    # upstream authorship, license and trademark entries without rewriting them.
    family = f"Yingkuang {kind} SC"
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("upstream", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "public/fonts")
    parser.add_argument("--check", action="store_true", help="Compare both generated files without writing")
    args = parser.parse_args()
    if __version__ != "4.62.1":
        parser.error("Reproducible builds require fontTools 4.62.1")
    outputs = {
        args.output / f"noto{kind.lower()}sc" / f"Yingkuang{kind}SC[wght].ttf":
        build(args.upstream / f"Noto{kind}SC.ttf", kind)
        for kind in FACES
    }
    for target, data in outputs.items():
        if args.check:
            if data != target.read_bytes():
                raise ValueError(f"Non-reproducible subset: {target.name}")
        else:
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(data)
        print(target.name, len(characters()), "Han characters", len(data), "bytes", sha256(data).hexdigest())


if __name__ == "__main__":
    main()
