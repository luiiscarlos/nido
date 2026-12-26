//! `mailto:` links that come from the system: Windows starts Nido with the link as an argument (or,
//! if Nido is open, hands it to the window that is). The window reads it with `take_mailto` and
//! decides what to fill in; nothing here is trusted beyond "it looks like a `mailto:` link".

use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, Emitter, State};

/// Longer than any real link; anything else is not worth passing on.
const MAX_LINK: usize = 8 * 1024;

/// The link that came in and the window has not taken yet.
#[derive(Default)]
pub struct Waiting(Mutex<Option<String>>);

impl Waiting {
    fn put(&self, link: String) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(link);
    }
}

/// The first `mailto:` link among the arguments (the first is the program itself).
pub fn in_args(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .find(|a| {
            a.len() <= MAX_LINK
                && a.get(..7)
                    .is_some_and(|p| p.eq_ignore_ascii_case("mailto:"))
        })
        .cloned()
}

/// Keeps a link that arrived before the window was ready.
pub fn keep(waiting: &Waiting, args: &[String]) {
    if let Some(link) = in_args(args) {
        waiting.put(link);
    }
}

/// A link that arrived while Nido was open: kept, and the window is told to come and get it.
pub fn arrived(app: &AppHandle, waiting: &Waiting, args: &[String]) {
    if let Some(link) = in_args(args) {
        waiting.put(link);
        let _ = app.emit("mailto-arrived", ());
    }
}

/// The link waiting for the window, once.
#[tauri::command]
pub fn take_mailto(waiting: State<'_, Waiting>) -> Option<String> {
    waiting
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|a| (*a).to_owned()).collect()
    }

    #[test]
    fn takes_only_a_mailto_link_and_not_the_program() {
        assert_eq!(
            in_args(&args(&["nido.exe", "mailto:a@example.com?subject=Hi"])).as_deref(),
            Some("mailto:a@example.com?subject=Hi")
        );
        assert_eq!(
            in_args(&args(&["nido.exe", "MAILTO:a@example.com"])).as_deref(),
            Some("MAILTO:a@example.com")
        );
        assert_eq!(in_args(&args(&["mailto:a@example.com"])), None); // the program itself, not an argument
        assert_eq!(
            in_args(&args(&[
                "nido.exe",
                "--flag",
                "https://example.com",
                "file:///c:/x",
                "mailtoo:x"
            ])),
            None
        );
        assert_eq!(in_args(&args(&["nido.exe", "é"])), None); // not a char boundary at 7
    }

    #[test]
    fn leaves_out_what_is_too_long() {
        let long = format!("mailto:{}", "a".repeat(MAX_LINK));
        assert_eq!(
            in_args(&args(&["nido.exe", &long, "mailto:b@example.com"])).as_deref(),
            Some("mailto:b@example.com")
        );
    }

    #[test]
    fn is_taken_once() {
        let waiting = Waiting::default();
        keep(&waiting, &args(&["nido.exe", "mailto:a@example.com"]));
        assert_eq!(
            waiting.0.lock().unwrap().take().as_deref(),
            Some("mailto:a@example.com")
        );
        assert!(waiting.0.lock().unwrap().take().is_none());
    }
}
