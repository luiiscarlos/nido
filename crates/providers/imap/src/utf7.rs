//! Folder names travel in IMAP's modified UTF-7 (RFC 3501 §5.1.3). Only decoding is needed: the
//! name the server gave is what goes back to it, and this one is for showing.

/// The folder name as text. A name that does not decode is shown as it came.
pub fn decode(name: &str) -> String {
    decoded(name).unwrap_or_else(|| name.to_string())
}

fn decoded(name: &str) -> Option<String> {
    let mut out = String::new();
    let mut rest = name;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        let tail = &rest[start + 1..];
        let end = tail.find('-')?;
        let run = &tail[..end];
        if run.is_empty() {
            out.push('&');
        } else {
            out.push_str(&utf16(run)?);
        }
        rest = &tail[end + 1..];
    }
    out.push_str(rest);
    Some(out)
}

fn utf16(run: &str) -> Option<String> {
    let mut bits = 0u32;
    let mut count = 0;
    let mut bytes = Vec::new();
    for c in run.chars() {
        let v = match c {
            'A'..='Z' => c as u32 - 'A' as u32,
            'a'..='z' => c as u32 - 'a' as u32 + 26,
            '0'..='9' => c as u32 - '0' as u32 + 52,
            '+' => 62,
            ',' => 63,
            _ => return None,
        };
        bits = (bits << 6) | v;
        count += 6;
        if count >= 8 {
            count -= 8;
            bytes.push(u8::try_from((bits >> count) & 0xff).ok()?);
        }
    }
    if bytes.len() % 2 != 0 {
        return None;
    }
    let units: Vec<u16> = bytes
        .chunks(2)
        .map(|p| u16::from_be_bytes([p[0], p[1]]))
        .collect();
    String::from_utf16(&units).ok()
}

#[cfg(test)]
mod tests {
    use super::decode;

    #[test]
    fn it_decodes_non_ascii_names() {
        assert_eq!(decode("Enviados"), "Enviados");
        assert_eq!(decode("&AOk-l&AOk-ments"), "éléments");
        assert_eq!(decode("Papelera &- cosas"), "Papelera & cosas");
        assert_eq!(decode("&ZeVnLIqe-"), "日本語");
    }

    #[test]
    fn a_damaged_name_is_kept_as_it_came() {
        assert_eq!(decode("&AO"), "&AO");
        assert_eq!(decode("&!!-"), "&!!-");
    }
}
