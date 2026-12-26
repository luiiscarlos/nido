//! The picture of a signature: what is accepted and what is kept of it.
//!
//! Only PNG, JPEG and GIF, told apart by their bytes and not by what the window says, small in
//! weight and in size. PNG and JPEG are kept without what they carry besides the picture (text,
//! camera, place, date): the person sends a logo, not where it was made.

use nido_domain::error::{Error, Result};
use nido_domain::model::SignatureImage;

/// Heaviest picture, in bytes. It travels in every message that is signed with it.
pub const MAX_BYTES: usize = 256 << 10;
/// Longest side, in pixels: a picture that is bigger is not a signature.
pub const MAX_SIDE: u32 = 1200;

fn refused(why: &str) -> Error {
    Error::Storage(format!("invalid picture: {why}"))
}

/// The picture as it will be kept, or why it is not accepted.
pub fn accept(data: &[u8]) -> Result<SignatureImage> {
    if data.len() > MAX_BYTES {
        return Err(refused("too big"));
    }
    let (content_type, data, (width, height)) = if let Some(rest) = data.strip_prefix(PNG) {
        ("image/png", png(rest)?, dimensions_png(data)?)
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        ("image/gif", gif(data)?, dimensions_gif(data)?)
    } else if data.starts_with(&[0xFF, 0xD8]) {
        let (kept, size) = jpeg(data)?;
        ("image/jpeg", kept, size)
    } else {
        return Err(refused("not a PNG, JPEG or GIF"));
    };
    if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE {
        return Err(refused("size"));
    }
    Ok(SignatureImage {
        content_type: content_type.into(),
        data,
    })
}

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";

fn be32(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

fn dimensions_png(data: &[u8]) -> Result<(u32, u32)> {
    // The first chunk is IHDR: length (4), name (4), width (4), height (4).
    if data.get(12..16) != Some(b"IHDR") {
        return Err(refused("damaged"));
    }
    be32(data, 16)
        .zip(be32(data, 20))
        .ok_or_else(|| refused("damaged"))
}

fn dimensions_gif(data: &[u8]) -> Result<(u32, u32)> {
    let side = |at: usize| {
        data.get(at..at + 2)
            .map(|b| u32::from(u16::from_le_bytes([b[0], b[1]])))
    };
    side(6).zip(side(8)).ok_or_else(|| refused("damaged"))
}

/// The chunks that make the picture; text, time, EXIF and the like are left out.
fn png(mut rest: &[u8]) -> Result<Vec<u8>> {
    const KEEP: [&[u8; 4]; 8] = [
        b"IHDR", b"PLTE", b"tRNS", b"IDAT", b"IEND", b"gAMA", b"sRGB", b"cHRM",
    ];
    let mut out = PNG.to_vec();
    let mut ended = false;
    while !rest.is_empty() {
        let length = be32(rest, 0).ok_or_else(|| refused("damaged"))? as usize;
        let end = length.checked_add(12).ok_or_else(|| refused("damaged"))?;
        let chunk = rest.get(..end).ok_or_else(|| refused("damaged"))?;
        let name: &[u8; 4] = chunk[4..8].try_into().expect("four bytes");
        if KEEP.contains(&name) {
            out.extend_from_slice(chunk);
        }
        ended = name == b"IEND";
        rest = &rest[end..];
        if ended {
            break;
        }
    }
    ended.then_some(out).ok_or_else(|| refused("damaged"))
}

/// The segments that make the picture; comments and the camera's notes (APP1 and others) are
/// left out, and so is whatever follows the end of the picture. APP0 (JFIF) and APP14 (Adobe,
/// which says how the colors are made) stay.
fn jpeg(data: &[u8]) -> Result<(Vec<u8>, (u32, u32))> {
    let mut out = vec![0xFF, 0xD8];
    let mut at = 2;
    let mut size = None;
    let mut scanned = false;
    loop {
        if data.get(at) != Some(&0xFF) {
            return Err(refused("damaged"));
        }
        let marker = *data.get(at + 1).ok_or_else(|| refused("damaged"))?;
        match marker {
            0xFF => at += 1, // padding
            0xD9 if scanned => {
                out.extend_from_slice(&[0xFF, 0xD9]);
                break;
            }
            0x00 | 0x01 | 0xD0..=0xD9 => return Err(refused("damaged")),
            _ => {
                let length = data
                    .get(at + 2..at + 4)
                    .map(|b| usize::from(u16::from_be_bytes([b[0], b[1]])))
                    .filter(|l| *l >= 2)
                    .ok_or_else(|| refused("damaged"))?;
                let segment = data
                    .get(at..at + 2 + length)
                    .ok_or_else(|| refused("damaged"))?;
                if matches!(marker, 0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF) {
                    // Precision (1), height (2), width (2).
                    let h = segment
                        .get(5..7)
                        .map(|b| u32::from(u16::from_be_bytes([b[0], b[1]])));
                    let w = segment
                        .get(7..9)
                        .map(|b| u32::from(u16::from_be_bytes([b[0], b[1]])));
                    size = w.zip(h);
                }
                match marker {
                    // JFIF without the little picture that it can carry (it may show more than the
                    // picture does); and the Adobe note of how the colors are made.
                    0xE0 if segment.get(4..9) == Some(b"JFIF\0") && length >= 16 => {
                        // Marker, length, "JFIF", version, density and the size of the thumbnail.
                        out.extend_from_slice(&segment[..18]);
                        let n = out.len();
                        out[n - 16..n - 14].copy_from_slice(&16u16.to_be_bytes());
                        out[n - 2..].copy_from_slice(&[0, 0]);
                    }
                    0xEE if segment.get(4..9) == Some(b"Adobe") && length == 14 => {
                        out.extend_from_slice(segment);
                    }
                    // Notes of any other program, comments and reserved extensions.
                    0xE0..=0xFE => {}
                    _ => out.extend_from_slice(segment),
                }
                at += 2 + length;
                if marker == 0xDA {
                    // The scan: up to the next marker that is not a stuffed 0xFF or a restart.
                    let start = at;
                    while at < data.len()
                        && !(data[at] == 0xFF
                            && data
                                .get(at + 1)
                                .is_some_and(|m| *m != 0 && !(0xD0..=0xD7).contains(m)))
                    {
                        at += 1;
                    }
                    out.extend_from_slice(&data[start..at]);
                    scanned = true;
                }
            }
        }
    }
    Ok((out, size.ok_or_else(|| refused("damaged"))?))
}

/// The blocks that make the picture; comments and what other programs write in it are left out.
/// The loop count of an animation stays.
fn gif(data: &[u8]) -> Result<Vec<u8>> {
    let packed = *data.get(10).ok_or_else(|| refused("damaged"))?;
    let table = |packed: u8| {
        if packed & 0x80 != 0 {
            3 << ((packed & 7) + 1)
        } else {
            0
        }
    };
    // Header, screen descriptor and the global table.
    let mut at = 13 + table(packed);
    let mut out = data.get(..at).ok_or_else(|| refused("damaged"))?.to_vec();
    // The sub-blocks that end at a zero length.
    let blocks = |mut at: usize| -> Result<usize> {
        loop {
            let length = usize::from(*data.get(at).ok_or_else(|| refused("damaged"))?);
            at += 1 + length;
            if length == 0 {
                return Ok(at);
            }
        }
    };
    loop {
        match *data.get(at).ok_or_else(|| refused("damaged"))? {
            0x3B => {
                out.push(0x3B);
                return Ok(out);
            }
            0x21 => {
                let label = *data.get(at + 1).ok_or_else(|| refused("damaged"))?;
                let end = blocks(at + 2)?;
                let whole = data.get(at..end).ok_or_else(|| refused("damaged"))?;
                // 0xF9: the pause and transparency of a frame. 0xFF: the looping of NETSCAPE.
                let keep = (label == 0xF9 && whole.len() == 8)
                    || (label == 0xFF
                        && whole.len() == 19
                        && whole.get(2) == Some(&11)
                        && whole.get(3..14) == Some(b"NETSCAPE2.0"));
                if keep {
                    out.extend_from_slice(whole);
                }
                at = end;
            }
            0x2C => {
                // Descriptor (10 bytes), its own table, the code size and the data.
                let packed = *data.get(at + 9).ok_or_else(|| refused("damaged"))?;
                let end = blocks(at + 10 + table(packed) + 1)?;
                out.extend_from_slice(data.get(at..end).ok_or_else(|| refused("damaged"))?);
                at = end;
            }
            _ => return Err(refused("damaged")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chunk(name: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut c = (body.len() as u32).to_be_bytes().to_vec();
        c.extend_from_slice(name);
        c.extend_from_slice(body);
        c.extend_from_slice(&[0, 0, 0, 0]); // the checksum is not looked at
        c
    }

    fn png_of(width: u32, height: u32, extra: &[Vec<u8>]) -> Vec<u8> {
        let mut ihdr = width.to_be_bytes().to_vec();
        ihdr.extend_from_slice(&height.to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
        let mut v = PNG.to_vec();
        v.extend(chunk(b"IHDR", &ihdr));
        for e in extra {
            v.extend_from_slice(e);
        }
        v.extend(chunk(b"IDAT", b"pixels"));
        v.extend(chunk(b"IEND", b""));
        v
    }

    fn segment(marker: u8, body: &[u8]) -> Vec<u8> {
        let mut s = vec![0xFF, marker];
        s.extend_from_slice(&((body.len() + 2) as u16).to_be_bytes());
        s.extend_from_slice(body);
        s
    }

    /// The body of a JFIF segment: version, density and a thumbnail of `w` by `h` with its pixels.
    fn jfif(w: u8, h: u8, pixels: &[u8]) -> Vec<u8> {
        let mut v = b"JFIF\0".to_vec();
        v.extend_from_slice(&[1, 1, 0, 0, 1, 0, 1, w, h]);
        v.extend_from_slice(pixels);
        v
    }

    fn jpeg_of(width: u16, height: u16, extra: &[Vec<u8>]) -> Vec<u8> {
        let mut v = vec![0xFF, 0xD8];
        v.extend(segment(0xE0, &jfif(0, 0, &[])));
        for e in extra {
            v.extend_from_slice(e);
        }
        let mut sof = vec![8];
        sof.extend_from_slice(&height.to_be_bytes());
        sof.extend_from_slice(&width.to_be_bytes());
        sof.extend_from_slice(&[1, 1, 0x11, 0]);
        v.extend(segment(0xC0, &sof));
        v.extend(segment(0xDA, &[1, 1, 0, 0, 0x3F, 0]));
        v.extend_from_slice(b"scan\xFF\xD9");
        v
    }

    #[test]
    fn a_png_is_kept_without_what_it_says_about_where_it_was_made() {
        let text = chunk(b"tEXt", b"Location\0Somewhere");
        let exif = chunk(b"eXIf", b"GPS");
        let kept = accept(&png_of(64, 32, &[text, exif])).unwrap();
        assert_eq!(kept.content_type, "image/png");
        for gone in [&b"tEXt"[..], b"eXIf", b"Somewhere", b"GPS"] {
            assert!(!kept.data.windows(gone.len()).any(|w| w == gone));
        }
        assert!(kept.data.windows(4).any(|w| w == b"IDAT"));
        assert_eq!(kept.data, png_of(64, 32, &[]));
    }

    #[test]
    fn a_jpeg_is_kept_without_its_camera_notes_nor_comments() {
        let exif = segment(0xE1, b"Exif\0\0GPS-data");
        let comment = segment(0xFE, b"made at home");
        let kept = accept(&jpeg_of(64, 32, &[exif, comment])).unwrap();
        assert_eq!(kept.content_type, "image/jpeg");
        for gone in [&b"GPS-data"[..], b"made at home"] {
            assert!(!kept.data.windows(gone.len()).any(|w| w == gone));
        }
        assert_eq!(kept.data, jpeg_of(64, 32, &[]));
    }

    #[test]
    fn a_jpeg_keeps_a_plain_jfif_and_loses_thumbnails_and_unknown_notes() {
        // The JFIF goes without its thumbnail, even if it says it has one.
        let mut whole = vec![0xFF, 0xD8];
        whole.extend(segment(0xE0, &jfif(2, 2, b"thumbnail-pix")));
        whole.extend(segment(0xE0, b"JFXX\0\x10thumb-jpeg"));
        whole.extend(segment(0xF5, b"reserved"));
        whole.extend(segment(0xEE, b"Adobe\0\x64\0\0\0\0\x01"));
        whole.extend(segment(0xEE, b"Adobe-with-a-long-secret-attached"));
        let rest = jpeg_of(64, 32, &[]);
        whole.extend_from_slice(&rest[2 + 2 + 2 + 14..]);
        let kept = accept(&whole).unwrap().data;
        for gone in [&b"thumbnail"[..], b"JFXX", b"reserved", b"secret"] {
            assert!(!kept.windows(gone.len()).any(|w| w == gone), "{gone:?}");
        }
        assert!(kept.windows(5).any(|w| w == b"Adobe"));
        let mut plain = vec![0xFF, 0xD8];
        plain.extend(segment(0xE0, &jfif(0, 0, &[])));
        plain.extend(segment(0xEE, b"Adobe\0\x64\0\0\0\0\x01"));
        plain.extend_from_slice(&rest[2 + 2 + 2 + 14..]);
        assert_eq!(kept, plain);
    }

    #[test]
    fn what_follows_the_end_of_a_jpeg_and_what_hides_between_its_scans_is_left_out() {
        let mut whole = jpeg_of(64, 32, &[]);
        whole.extend_from_slice(&segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0GPS-xmp"));
        whole.extend_from_slice(b"tail-after-eoi");
        let kept = accept(&whole).unwrap();
        assert_eq!(kept.data, jpeg_of(64, 32, &[]));
        // A progressive one has several scans, with notes in between.
        let mut two = jpeg_of(64, 32, &[]);
        two.truncate(two.len() - 2); // without the end
        two.extend_from_slice(&segment(0xE1, b"GPS-between"));
        two.extend(segment(0xDA, &[1, 1, 0, 0, 0x3F, 0]));
        two.extend_from_slice(b"more\xFF\x00stuffed\xFF\xD0restart\xFF\xD9");
        let kept = accept(&two).unwrap();
        assert!(!kept.data.windows(11).any(|w| w == b"GPS-between"));
        assert!(
            kept.data
                .ends_with(b"more\xFF\x00stuffed\xFF\xD0restart\xFF\xD9")
        );
        // With no end of the picture it is damaged.
        let mut cut = jpeg_of(64, 32, &[]);
        cut.truncate(cut.len() - 2);
        assert!(accept(&cut).is_err());
    }

    #[test]
    fn a_gif_is_kept_without_its_comments_and_other_programs_notes() {
        let mut gif = b"GIF89a".to_vec();
        gif.extend_from_slice(&[10, 0, 20, 0, 0x80, 0, 0]); // a global table of two colors
        gif.extend_from_slice(&[0, 0, 0, 255, 255, 255]);
        gif.extend_from_slice(&[0x21, 0xFE, 4, b'n', b'o', b't', b'e', 0]);
        gif.extend_from_slice(&[0x21, 0xFF, 11]);
        gif.extend_from_slice(b"XMP DataXMP");
        gif.extend_from_slice(&[3, b'G', b'P', b'S', 0]);
        gif.extend_from_slice(&[0x21, 0xF9, 4, 0, 0, 0, 0, 0]);
        // A pause block that carries more than it should is not kept.
        gif.extend_from_slice(&[0x21, 0xF9, 5, 1, 2, 3, 4, 5, 3, b'P', b'I', b'I', 0]);
        let frame = [0x2C, 0, 0, 0, 0, 10, 0, 20, 0, 0, 2, 2, 0x44, 0x01, 0];
        gif.extend_from_slice(&frame);
        gif.extend_from_slice(&[0x3B]);
        gif.extend_from_slice(b"after");
        let kept = accept(&gif).unwrap();
        for gone in [&b"note"[..], b"XMP", b"GPS", b"after", b"PII"] {
            assert!(!kept.data.windows(gone.len()).any(|w| w == gone));
        }
        assert!(kept.data.ends_with(&[0x3B]));
        assert!(kept.data.windows(frame.len()).any(|w| w == frame));
        assert!(kept.data.windows(3).any(|w| w == [0x21, 0xF9, 4]));
    }

    #[test]
    fn a_gif_is_accepted_by_its_header() {
        let mut gif = b"GIF89a".to_vec();
        gif.extend_from_slice(&[10, 0, 20, 0, 0, 0, 0, 0x3B]);
        let kept = accept(&gif).unwrap();
        assert_eq!(kept.content_type, "image/gif");
        assert_eq!(kept.data, gif);
    }

    #[test]
    fn what_is_not_a_small_plain_picture_is_refused() {
        // What the window says it is does not count: only the bytes.
        for bad in [
            &b"<svg xmlns='http://www.w3.org/2000/svg'/>"[..],
            b"%PDF-1.7",
            b"",
            b"MZ\x90\x00",
        ] {
            assert!(accept(bad).is_err(), "{bad:?}");
        }
        // Too big in pixels or in weight, or cut short.
        assert!(accept(&png_of(MAX_SIDE + 1, 10, &[])).is_err());
        assert!(accept(&png_of(0, 10, &[])).is_err());
        assert!(accept(&jpeg_of(10, 4000, &[])).is_err());
        assert!(accept(&png_of(10, 10, &[chunk(b"tEXt", &vec![b'a'; MAX_BYTES])])).is_err());
        let whole = png_of(10, 10, &[]);
        assert!(accept(&whole[..whole.len() - 5]).is_err());
        let whole = jpeg_of(10, 10, &[]);
        assert!(accept(&whole[..20]).is_err());
        let mut gif = b"GIF89a".to_vec();
        gif.push(1);
        assert!(accept(&gif).is_err());
    }
}
