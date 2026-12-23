//! Saving an attachment to a folder the person chose.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

use nido_domain::error::{Error, Result};
use nido_domain::model::Attachment;

/// Tries this many names (`name.ext`, `name (1).ext`...) before giving up.
const MAX_TRIES: usize = 100;

fn failed() -> Error {
    Error::Storage("cannot save the attachment".into())
}

/// Extension for an attachment that came without a name, from its media type (the common ones).
fn extension_for(content_type: &str) -> Option<&'static str> {
    let essence = content_type.split(';').next()?.trim().to_ascii_lowercase();
    Some(match essence.as_str() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "application/pdf" => "pdf",
        "text/plain" => "txt",
        "text/calendar" => "ics",
        "message/rfc822" => "eml",
        _ => return None,
    })
}

/// Names Windows reserves for devices, with or without an extension.
const RESERVED: [&str; 22] = [
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// A name that is safe on every system: no characters Windows forbids (`:` would also open an NTFS
/// stream), no trailing dots or spaces, and no device names.
fn safe_name(name: &str) -> String {
    let mut name: String = name
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    name.truncate(name.trim_end_matches(['.', ' ']).len());
    let stem = name.split('.').next().unwrap_or("").to_ascii_lowercase();
    if name.is_empty() || RESERVED.contains(&stem.as_str()) {
        name.insert(0, '_');
    }
    name
}

/// Marks the file as coming from the internet, so Windows warns before opening what is risky.
#[cfg(windows)]
fn mark_from_internet(path: &Path) {
    let mut stream = path.as_os_str().to_owned();
    stream.push(":Zone.Identifier");
    // Best effort: only NTFS has streams.
    let _ = std::fs::write(stream, "[ZoneTransfer]\r\nZoneId=3\r\n");
}

#[cfg(not(windows))]
fn mark_from_internet(_: &Path) {}

/// Writes the attachment inside `dir` and returns the path. It never overwrites a file: if the name
/// is taken it adds ` (1)`, ` (2)`... The name comes from the sender, so only its last component is
/// used (nothing can leave `dir`), and an empty one becomes `adjunto`.
pub fn save_attachment(dir: &Path, attachment: &Attachment) -> Result<PathBuf> {
    if !dir.is_dir() {
        return Err(failed());
    }
    let name = attachment
        .filename
        .as_deref()
        .and_then(|n| Path::new(n.trim()).file_name())
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty() && *n != "." && *n != "..")
        .unwrap_or("attachment");
    let mut name = safe_name(name);
    if let (None, Some(ext)) = (
        &attachment.filename,
        extension_for(&attachment.content_type),
    ) {
        name = format!("{name}.{ext}");
    }
    let name = name.as_str();
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("attachment");
    let ext = path.extension().and_then(|s| s.to_str());
    for n in 0..MAX_TRIES {
        let candidate = match (n, ext) {
            (0, _) => name.to_owned(),
            (_, Some(ext)) => format!("{stem} ({n}).{ext}"),
            (_, None) => format!("{stem} ({n})"),
        };
        let target = dir.join(candidate);
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
        {
            Ok(mut file) => {
                file.write_all(&attachment.data).map_err(|_| failed())?;
                drop(file);
                mark_from_internet(&target);
                return Ok(target);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err(failed()),
        }
    }
    Err(failed())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn attachment(name: Option<&str>, data: &[u8]) -> Attachment {
        Attachment {
            filename: name.map(Into::into),
            content_type: "text/plain".into(),
            data: data.to_vec(),
        }
    }

    fn folder(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nido-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn it_never_overwrites_and_numbers_repeated_names() {
        let dir = folder("repeat");
        let a = save_attachment(&dir, &attachment(Some("informe.pdf"), b"1")).unwrap();
        let b = save_attachment(&dir, &attachment(Some("informe.pdf"), b"2")).unwrap();
        let c = save_attachment(&dir, &attachment(Some("notas"), b"3")).unwrap();
        let d = save_attachment(&dir, &attachment(Some("notas"), b"4")).unwrap();
        let names: Vec<_> = [&a, &b, &c, &d]
            .iter()
            .map(|p| p.file_name().unwrap().to_str().unwrap().to_owned())
            .collect();
        assert_eq!(
            names,
            ["informe.pdf", "informe (1).pdf", "notas", "notas (1)"]
        );
        assert_eq!(std::fs::read(&a).unwrap(), b"1");
        assert_eq!(std::fs::read(&b).unwrap(), b"2");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_hostile_name_cannot_leave_the_folder() {
        let dir = folder("hostile");
        for name in [
            Some("../../escape.txt"),
            Some("..\\..\\escape.txt"),
            Some("/etc/passwd"),
            Some(".."),
            Some(""),
            Some("   "),
            None,
        ] {
            let path = save_attachment(&dir, &attachment(name, b"x")).unwrap();
            assert_eq!(path.parent().unwrap(), dir, "{name:?}");
        }
        assert!(!dir.parent().unwrap().join("escape.txt").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn windows_device_names_and_streams_are_defused() {
        assert_eq!(
            safe_name("informe.pdf:Zone.Identifier"),
            "informe.pdf_Zone.Identifier"
        );
        assert_eq!(safe_name("CON"), "_CON");
        assert_eq!(safe_name("nul.txt"), "_nul.txt");
        assert_eq!(safe_name("Aux.tar.gz"), "_Aux.tar.gz");
        assert_eq!(safe_name("com1"), "_com1");
        assert_eq!(safe_name("console.txt"), "console.txt");
        assert_eq!(safe_name("a b. . "), "a b");
        assert_eq!(safe_name("..."), "_");
        assert_eq!(safe_name("a<b>|c?.txt"), "a_b__c_.txt");
        let dir = folder("device");
        let path = save_attachment(&dir, &attachment(Some("CON.txt"), b"x")).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"x");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_saved_file_is_marked_as_coming_from_the_internet() {
        let dir = folder("motw");
        let path = save_attachment(&dir, &attachment(Some("a.exe"), b"x")).unwrap();
        let mut stream = path.as_os_str().to_owned();
        stream.push(":Zone.Identifier");
        assert!(
            std::fs::read_to_string(stream)
                .unwrap()
                .contains("ZoneId=3")
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_nameless_attachment_gets_an_extension_from_its_type() {
        let dir = folder("nameless");
        let mut a = attachment(None, b"x");
        a.content_type = "image/PNG; name=x".into();
        let path = save_attachment(&dir, &a).unwrap();
        assert_eq!(path.file_name().unwrap(), "attachment.png");
        a.content_type = "application/x-raro".into();
        let path = save_attachment(&dir, &a).unwrap();
        assert_eq!(path.file_name().unwrap(), "attachment");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_destination_must_be_an_existing_folder() {
        let dir = folder("missing");
        assert!(save_attachment(&dir.join("no-existe"), &attachment(Some("a"), b"x")).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
