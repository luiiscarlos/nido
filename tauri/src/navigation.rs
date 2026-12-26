//! Keeps the window on nido's own page: one from outside could call every command.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime, Url};

use crate::print;

pub fn guard<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("navigation")
        .on_navigation(|webview, url| {
            if print::number(webview.label()).is_some() {
                return print::own_page(url);
            }
            let dev = webview.config().build.dev_url.as_ref();
            own_page(url, dev.filter(|_| tauri::is_dev()))
        })
        .build()
}

/// `dev`: where the page is served from in development.
fn own_page(url: &Url, dev: Option<&Url>) -> bool {
    match (url.scheme(), url.host_str()) {
        // The frame of the reader: some systems ask about frames too.
        ("about", _) => matches!(url.path(), "blank" | "srcdoc"),
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost")) => {
            url.port().is_none()
        }
        _ => dev.is_some_and(|dev| dev.origin() == url.origin()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_page_of_the_app_is_shown() {
        let dev = Url::parse("http://localhost:1420").unwrap();
        let own = |url: &str, dev| own_page(&Url::parse(url).unwrap(), dev);
        for url in [
            "http://tauri.localhost/",
            "tauri://localhost/index.html",
            "about:srcdoc",
        ] {
            assert!(own(url, None), "{url}");
        }
        assert!(own("http://localhost:1420/x", Some(&dev)));
        for url in [
            "https://a.example/",
            "http://tauri.localhost.a.example/",
            "http://tauri.localhost@a.example/",
            "http://tauri.localhost:8080/",
            "http://localhost:1420/",
            "file:///c:/x.html",
            "data:text/html,x",
            "javascript:x",
        ] {
            assert!(!own(url, None), "{url}");
        }
        assert!(!own("http://localhost:8080/", Some(&dev)));
        assert!(!own("data:text/html,x", Some(&dev)));
    }
}
