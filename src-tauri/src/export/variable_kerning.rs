//! Recover missing variable advances for OpenType PairPos format 1.
//! ttf-parser 0.25.1 keeps only the record array in PairSet::parse, so
//! variation offsets relative to the *whole* PairSet cannot be resolved.
//! Read only that missing XAdvance adjustment. Keep shaping, substitutions,
//! class kerning and any adjustments already applied by the shaper intact.
use ttf_parser::{
    Face, GlyphId, Tag,
    gpos::{PairAdjustment, PositioningSubtable},
    opentype_layout::{Coverage, LookupSubtable},
};

struct PairTable<'a> {
    coverage: Coverage<'a>,
    bytes: &'a [u8],
}

fn word(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}

impl<'a> LookupSubtable<'a> for PairTable<'a> {
    fn parse(bytes: &'a [u8], kind: u16) -> Option<Self> {
        // XAdvance and XAdvDevice on the first glyph, no second record.
        if kind != 2 || word(bytes, 4)? != 0x44 || word(bytes, 6)? != 0 {
            return None;
        }
        let PositioningSubtable::Pair(PairAdjustment::Format1 { coverage, .. }) =
            PositioningSubtable::parse(bytes, kind)?
        else {
            return None;
        };
        Some(Self { coverage, bytes })
    }
}

impl PairTable<'_> {
    fn adjustment(&self, face: &Face, left: GlyphId, right: u16, applied: i32) -> Option<i32> {
        let slot = usize::from(self.coverage.get(left)?);
        if slot >= usize::from(word(self.bytes, 8)?) {
            return None;
        }
        let offset = word(self.bytes, 10 + 2 * slot)?;
        let set = self.bytes.get(usize::from(offset)..)?;
        let count = usize::from(word(set, 0)?);
        let entries = set.get(2..2 + count * 6)?.as_chunks::<6>().0;
        let index = entries
            .binary_search_by_key(&right, |r| u16::from_be_bytes([r[0], r[1]]))
            .ok()?;
        let [_, _, a, b, hi, lo] = entries[index];
        let base = i32::from(i16::from_be_bytes([a, b]));
        let device = usize::from(u16::from_be_bytes([hi, lo]));
        if device == 0 || applied != base || word(set, device + 4)? != 0x8000 {
            return None;
        }
        let delta = face.tables().gdef?.glyph_variation_delta(
            word(set, device)?,
            word(set, device + 2)?,
            face.variation_coordinates(),
        )?;
        Some(delta.round() as i32)
    }
}

pub(super) fn missing_advance(face: &Face, left: u16, right: u16, advance: i32) -> Option<i32> {
    if !face.has_non_default_variation_coordinates() {
        return None;
    }
    let left = GlyphId(left);
    let applied = advance - i32::from(face.glyph_hor_advance(left)?);
    let gpos = face.tables().gpos?;
    let kern = gpos.features.find(Tag::from_bytes(b"kern"))?;
    for index in kern.lookup_indices {
        let lookup = gpos.lookups.get(index)?;
        for i in 0..lookup.subtables.len() {
            if let Some(table) = lookup.subtables.get::<PairTable>(i)
                && let Some(delta) = table.adjustment(face, left, right, applied)
            {
                return Some(delta);
            }
        }
    }
    None
}
