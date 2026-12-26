//! `.eml` files that the system hands to Nido, as an argument. The window only sees what is in the
//! message: it never names a path, so it cannot ask for another file.

use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use nido_app::text::printable;
use nido_domain::model::{
    AccountId, Attachment, AttachmentInfo, Flags, MessageHeader, MessageKey, StoredMessage,
};
use nido_mail::mime::parse_message;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::failure::Failure;
use crate::views::{MessageDto, message_dto};

/// The largest file read, like the largest message taken from a server.
const MAX_FILE: u64 = 64 * 1024 * 1024;

/// The file that came in and the window has not taken yet.
#[derive(Default)]
pub struct Waiting(Mutex<Option<PathBuf>>);

/// The last message handed to the window, for its pictures and its attachments, and its number.
/// Only in memory.
#[derive(Default)]
pub struct Opened(Mutex<(u32, Option<FileMessage>)>);

impl Opened {
    /// What `then` makes of message `n`. The window may still show the one before, while something
    /// is being written: that one is no longer here.
    fn with<T>(
        &self,
        n: u32,
        then: impl FnOnce(&FileMessage) -> Result<T, Failure>,
    ) -> Result<T, Failure> {
        match &*lock(&self.0) {
            (last, Some(file)) if *last == n => then(file),
            _ => Err("badFile".into()),
        }
    }

    fn put(&self, file: FileMessage) -> u32 {
        let mut opened = lock(&self.0);
        let n = opened.0.wrapping_add(1);
        *opened = (n, Some(file));
        n
    }
}

struct FileMessage {
    message: StoredMessage,
    attachments: Vec<Attachment>,
}

#[derive(Serialize)]
pub struct FileDto {
    /// What the window asks for it by.
    n: u32,
    name: String,
    message: MessageDto,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The first `.eml` file among the arguments (the first is the program itself).
fn in_args(args: &[String]) -> Option<PathBuf> {
    args.iter().skip(1).map(PathBuf::from).find(|path| {
        path.is_absolute()
            && path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("eml"))
    })
}

/// Keeps the file that came with the arguments, if any, and tells the window if it is there.
pub fn arrived(app: &AppHandle, args: &[String]) {
    if let Some(path) = in_args(args) {
        *lock(&app.state::<Waiting>().0) = Some(path);
        let _ = app.emit("file-arrived", ());
    }
}

fn read(path: &Path) -> Option<FileMessage> {
    // A pipe or a device could keep it waiting.
    if !path.is_file() {
        return None;
    }
    let mut raw = Vec::new();
    let file = File::open(path).ok()?;
    file.take(MAX_FILE + 1).read_to_end(&mut raw).ok()?;
    if raw.len() as u64 > MAX_FILE {
        return None;
    }
    let parsed = parse_message(&raw)?;
    let h = parsed.headers;
    // Any text can be read as a message, only without headers.
    if h.from.is_none() && h.subject.is_none() && h.to.is_empty() {
        return None;
    }
    let header = MessageHeader {
        verified: false,
        key: MessageKey {
            account: AccountId(String::new()),
            id: "file".into(),
        },
        mailboxes: vec![],
        message_id: h.message_id,
        references: h.references,
        subject: h.subject,
        from: h.from,
        reply_to: Some(h.reply_to),
        to: h.to,
        cc: h.cc,
        date: parsed.date,
        flags: Flags {
            seen: true,
            ..Flags::default()
        },
        thread_id: None,
        snippet: None,
        size: None,
    };
    let infos = parsed.attachments.iter().map(|a| AttachmentInfo {
        filename: a.filename.clone(),
        content_type: a.content_type.clone(),
        size: a.data.len(),
    });
    Some(FileMessage {
        message: StoredMessage {
            header,
            body: parsed.body,
            attachments: infos.collect(),
        },
        attachments: parsed.attachments,
    })
}

/// The message of the file waiting for the window, once.
#[tauri::command(async)]
pub fn take_file(
    waiting: State<'_, Waiting>,
    opened: State<'_, Opened>,
) -> Result<Option<FileDto>, Failure> {
    let Some(path) = lock(&waiting.0).take() else {
        return Ok(None);
    };
    let file = read(&path).ok_or("badFile")?;
    let message = message_dto(&file.message.header, Some(&file.message), false);
    Ok(Some(FileDto {
        n: opened.put(file),
        name: printable(&path.file_name().unwrap_or_default().to_string_lossy()),
        message,
    }))
}

/// Message `n` again, with its remote pictures.
#[tauri::command(async)]
pub fn file_pictures(opened: State<'_, Opened>, n: u32) -> Result<MessageDto, Failure> {
    opened.with(n, |file| {
        Ok(message_dto(&file.message.header, Some(&file.message), true))
    })
}

/// Saves an attachment of message `n` in Downloads and returns the name of the file.
#[tauri::command(async)]
pub fn save_from_file(
    app: AppHandle,
    opened: State<'_, Opened>,
    n: u32,
    index: usize,
) -> Result<String, Failure> {
    let dir = app.path().download_dir().map_err(|_| "noDownloads")?;
    let path = opened.with(n, |file| {
        let attachment = file.attachments.get(index).ok_or("badFile")?;
        Ok(nido_app::attachments::save_attachment(&dir, attachment)?)
    })?;
    Ok(printable(
        &path.file_name().unwrap_or_default().to_string_lossy(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_a_whole_path_to_an_eml() {
        let dir = std::env::temp_dir();
        let path = |name: &str| dir.join(name).to_string_lossy().into_owned();
        let args = |rest: &[&str]| -> Vec<String> {
            std::iter::once("nido")
                .chain(rest.iter().copied())
                .map(Into::into)
                .collect()
        };
        let mail = path("a b.EML");
        assert_eq!(in_args(&args(&[&mail])), Some(PathBuf::from(&mail)));
        for other in ["a.eml", "--x=a.eml", "mailto:a@b.eml", &path("a.html")] {
            assert_eq!(in_args(&args(&[other])), None, "{other}");
        }
        assert_eq!(in_args(&[mail]), None); // the program itself
    }

    #[test]
    fn reads_a_message_and_nothing_else() {
        let dir = std::env::temp_dir().join(format!("nido-eml-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = |name: &str, text: &str| {
            let path = dir.join(name);
            std::fs::write(&path, text).unwrap();
            read(&path)
        };
        let raw = "From: Ana <ana@example.com>\r\nSubject: Hola\r\nDate: Thu, 1 Jan 1970 00:01:00 +0000\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\nContent-Type: text/html\r\n\r\n<p>uno</p><script>dos</script><img src=\"https://e.example/p.png\">\r\n--x\r\nContent-Type: text/plain; name=n.txt\r\nContent-Disposition: attachment; filename=n.txt\r\n\r\ntres\r\n--x--\r\n";
        let good = file("a.eml", raw).unwrap();
        let dto = message_dto(&good.message.header, Some(&good.message), false);
        assert_eq!(dto.subject, "Hola");
        assert_eq!(dto.date, Some(60));
        assert_eq!(dto.attachments[0].name, "n.txt");
        assert_eq!(good.attachments[0].data, b"tres");
        let opened = Opened::default();
        let first = opened.put(good);
        assert!(opened.with(first, |_| Ok(())).is_ok());
        let second = opened.put(file("a.eml", raw).unwrap());
        assert!(opened.with(first, |_| Ok(())).is_err());
        assert!(opened.with(second, |_| Ok(())).is_ok());
        let html = dto.html.unwrap();
        assert!(html.contains("uno") && !html.contains("dos") && !html.contains("e.example"));
        assert!(dto.blocked_images);
        assert!(file("b.eml", "").is_none());
        assert!(file("c.eml", "clave=valor\nno es un correo\n").is_none());
        assert!(read(&dir).is_none());
        assert!(read(&dir.join("no.eml")).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
