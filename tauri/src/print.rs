//! Prints a message from a screen of our own: what it will look like, the printer and its options.
//!
//! The message is loaded in a hidden window that runs no scripts and can call no command. The
//! system prints that window, and makes from it the PDF that is previewed and saved.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use nido_domain::model::Attachment;
use serde::{Deserialize, Serialize};
use tauri::http::{Request, Response, StatusCode, header};
use tauri::{AppHandle, Manager, Runtime, State, UriSchemeContext, Url, WebviewWindow};

use tokio::sync::oneshot;

use crate::failure::Failure;

pub const SCHEME: &str = "nido-print";
const LABEL: &str = "print-";
const MAX_COPIES: u32 = 99;
/// Remote pictures that take longer are not waited for.
const LOADING: Duration = Duration::from_secs(15);

/// The messages being printed, by number: more than one while a screen closes and another opens.
#[derive(Default)]
pub struct Printing {
    jobs: Mutex<HashMap<u32, Job>>,
    next: AtomicU32,
    /// A window does one thing at a time.
    one: tokio::sync::Mutex<()>,
}

#[derive(Default)]
struct Job {
    html: String,
    /// Until its window has it.
    loading: Option<oneshot::Receiver<()>>,
    /// Of the preview.
    pdf: Arc<Vec<u8>>,
}

impl Printing {
    fn jobs(&self) -> MutexGuard<'_, HashMap<u32, Job>> {
        self.jobs.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[derive(Serialize)]
pub struct Opened {
    n: u32,
    printers: Vec<String>,
    /// The one that the system uses if nobody chooses.
    default: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    /// `None`: to a PDF in Downloads.
    printer: Option<String>,
    copies: u32,
    /// As the person writes them, like `1-3, 5`. Empty: all.
    pages: String,
    landscape: bool,
    color: bool,
    both_sides: bool,
}

/// What a hidden window shows: its message, whatever address it asks for.
pub fn document<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    _: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let printing = ctx.app_handle().state::<Printing>();
    let html = number(ctx.webview_label())
        .and_then(|n| printing.jobs().get(&n).map(|j| j.html.clone().into_bytes()));
    let mut response = Response::new(html.unwrap_or_default());
    if response.body().is_empty() {
        *response.status_mut() = StatusCode::NOT_FOUND;
    }
    let headers = response.headers_mut();
    let mut set = |name, value| headers.insert(name, header::HeaderValue::from_static(value));
    set(header::CONTENT_TYPE, "text/html; charset=utf-8");
    set(
        header::CONTENT_SECURITY_POLICY,
        "default-src 'none'; style-src 'unsafe-inline'; img-src https:; base-uri 'none'; form-action 'none'",
    );
    set(header::REFERRER_POLICY, "no-referrer");
    response
}

/// Whether a window is one of these, which `navigation` keeps on their own page.
pub fn number(label: &str) -> Option<u32> {
    label.strip_prefix(LABEL)?.parse().ok()
}

pub fn own_page(url: &Url) -> bool {
    match url.scheme() {
        SCHEME => url.host_str() == Some("localhost"),
        "http" => url.host_str() == Some("nido-print.localhost") && url.port().is_none(),
        _ => false,
    }
}

fn window(app: &AppHandle, n: u32) -> Result<WebviewWindow, Failure> {
    app.get_webview_window(&format!("{LABEL}{n}"))
        .ok_or_else(|| "printFailed".into())
}

/// Opens a message to print it. `None`: this system has only its own dialog.
#[tauri::command]
pub async fn print_open(
    app: AppHandle,
    printing: State<'_, Printing>,
    html: String,
) -> Result<Option<Opened>, Failure> {
    if !system::AVAILABLE {
        return Ok(None);
    }
    let n = printing.next.fetch_add(1, Ordering::Relaxed);
    let job = Job {
        html,
        ..Job::default()
    };
    printing.jobs().insert(n, job);
    match system::load(&app, &format!("{LABEL}{n}")) {
        Ok(loading) => {
            let open = match printing.jobs().get_mut(&n) {
                Some(job) => job.loading.replace(loading).is_none(),
                None => false,
            };
            // `close_all` went by before there was a window to close.
            if !open {
                close(&app, n);
                return Err("printFailed".into());
            }
        }
        Err(e) => {
            close(&app, n);
            return Err(e);
        }
    }
    let (printers, default) = system::printers();
    Ok(Some(Opened {
        n,
        printers,
        default,
    }))
}

/// Works out what it will look like and returns how many pages it has.
#[tauri::command]
pub async fn print_preview(
    app: AppHandle,
    printing: State<'_, Printing>,
    n: u32,
    landscape: bool,
) -> Result<u32, Failure> {
    let _one = printing.one.lock().await;
    let loading = printing.jobs().get_mut(&n).and_then(|j| j.loading.take());
    if let Some(loading) = loading {
        let _ = tokio::time::timeout(LOADING, loading).await;
    }
    let pdf = system::pdf(&window(&app, n)?, "", landscape).await?;
    let pdf = Arc::new(pdf);
    if let Some(job) = printing.jobs().get_mut(&n) {
        job.pdf = pdf.clone();
    }
    system::count(pdf).await
}

/// A page of the preview, from 0, as a `data:` address.
#[tauri::command]
pub async fn print_page(
    printing: State<'_, Printing>,
    n: u32,
    page: u32,
) -> Result<String, Failure> {
    use base64::Engine;
    let pdf = printing.jobs().get(&n).map(|j| j.pdf.clone());
    let png = system::picture(pdf.ok_or("printFailed")?, page).await?;
    let text = base64::engine::general_purpose::STANDARD.encode(png);
    Ok(format!("data:image/png;base64,{text}"))
}

/// Prints it, or saves it as a PDF and returns the name of the file.
#[tauri::command]
pub async fn print_send(
    app: AppHandle,
    printing: State<'_, Printing>,
    n: u32,
    title: String,
    options: Options,
) -> Result<Option<String>, Failure> {
    let _one = printing.one.lock().await;
    let preview = printing.jobs().get(&n).map(|j| j.pdf.clone());
    let count = system::count(preview.ok_or("printFailed")?).await?;
    let pages = ranges(&options.pages, count).ok_or("badPages")?;
    let window = window(&app, n)?;
    if options.printer.is_some() {
        let copies = options.copies.clamp(1, MAX_COPIES);
        let options = Options { copies, ..options };
        system::print(&window, &pages, options).await?;
        return Ok(None);
    }
    let dir = app.path().download_dir().map_err(|_| "noDownloads")?;
    let file = Attachment {
        filename: Some(file_name(&title)),
        content_type: "application/pdf".into(),
        data: system::pdf(&window, &pages, options.landscape).await?,
    };
    let path = nido_app::attachments::save_attachment(&dir, &file)?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    Ok(Some(nido_app::text::printable(&name)))
}

#[tauri::command]
pub async fn print_close(app: AppHandle, n: u32) -> Result<(), Failure> {
    close(&app, n);
    Ok(())
}

fn close(app: &AppHandle, n: u32) {
    app.state::<Printing>().jobs().remove(&n);
    if let Ok(window) = window(app, n) {
        let _ = window.destroy();
    }
}

/// The main window is gone: these would keep nido running with nothing in sight.
pub fn close_all(app: &AppHandle) {
    let open: Vec<_> = app.state::<Printing>().jobs().keys().copied().collect();
    for n in open {
        close(app, n);
    }
}

/// The subject comes from the message: what is a folder in a path is not one here.
fn file_name(title: &str) -> String {
    let title: String = title.chars().take(100).collect();
    format!("{}.pdf", title.replace(['/', '\\'], "-").trim())
}

/// `1-3, 5` as the system wants it, if those pages are among the `count` there are.
fn ranges(text: &str, count: u32) -> Option<String> {
    if text.trim().is_empty() {
        return Some(String::new());
    }
    let part = |part: &str| {
        let (from, to) = part.split_once('-').unwrap_or((part, part));
        let (from, to): (u32, u32) = (from.trim().parse().ok()?, to.trim().parse().ok()?);
        (1 <= from && from <= to && to <= count).then(|| format!("{from}-{to}"))
    };
    let parts: Option<Vec<_>> = text.split(',').map(part).collect();
    Some(parts?.join(","))
}

#[cfg(not(windows))]
mod system {
    use super::*;

    pub const AVAILABLE: bool = false;

    pub fn load(_: &AppHandle, _: &str) -> Result<oneshot::Receiver<()>, Failure> {
        Err("printFailed".into())
    }
    pub fn printers() -> (Vec<String>, Option<String>) {
        (vec![], None)
    }
    pub async fn pdf(_: &WebviewWindow, _: &str, _: bool) -> Result<Vec<u8>, Failure> {
        Err("printFailed".into())
    }
    pub async fn count(_: Arc<Vec<u8>>) -> Result<u32, Failure> {
        Err("printFailed".into())
    }
    pub async fn picture(_: Arc<Vec<u8>>, _: u32) -> Result<Vec<u8>, Failure> {
        Err("printFailed".into())
    }
    pub async fn print(_: &WebviewWindow, _: &str, o: Options) -> Result<(), Failure> {
        let _ = (o.printer, o.copies, o.color, o.both_sides);
        Err("printFailed".into())
    }
}

#[cfg(windows)]
#[path = "print_windows.rs"]
mod system;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_pages_that_exist_are_printed() {
        assert_eq!(ranges(" ", 3).as_deref(), Some(""));
        assert_eq!(ranges("1-3, 5", 5).as_deref(), Some("1-3,5-5"));
        for bad in ["0", "6", "3-1", "1-6", "1,", "a", "1-2-3", "-1"] {
            assert_eq!(ranges(bad, 5), None, "{bad}");
        }
    }

    #[test]
    fn the_subject_is_the_name_of_the_file_and_never_a_folder() {
        assert_eq!(file_name("Factura 3/4"), "Factura 3-4.pdf");
        assert_eq!(file_name("..\\..\\x"), "..-..-x.pdf");
    }

    #[test]
    fn a_hidden_window_stays_on_its_own_page() {
        let own = |url: &str| own_page(&Url::parse(url).unwrap());
        assert!(own("nido-print://localhost/") && own("http://nido-print.localhost/"));
        for url in [
            "https://a.example/",
            "http://nido-print.localhost.a.example/",
            "http://tauri.localhost/",
            "about:blank",
        ] {
            assert!(!own(url), "{url}");
        }
        assert_eq!(number("print-3"), Some(3));
        assert_eq!(number("main"), None);
    }

    /// With a real WebView2, by hand: `cargo test -p nido-desktop hidden_window -- --ignored`.
    /// It leaves what it makes in the folder of `NIDO_PRINT_TEST` and prints nothing.
    #[cfg(windows)]
    #[test]
    #[ignore = "opens a window"]
    fn a_message_goes_through_the_hidden_window() {
        let dir = std::path::PathBuf::from(std::env::var_os("NIDO_PRINT_TEST").unwrap());
        let mut context = tauri::generate_context!();
        // Apart from the nido of whoever runs this.
        context.config_mut().identifier = "app.nido.test".into();
        context.config_mut().app.windows.clear();
        let app = tauri::Builder::default()
            .any_thread()
            .plugin(crate::navigation::guard())
            .manage(Printing::default())
            .register_uri_scheme_protocol(SCHEME, document)
            .build(context)
            .unwrap();
        let handle = app.handle().clone();
        let work = tauri::async_runtime::spawn(async move {
            let html = format!(
                "<!doctype html><title>x</title><style>body{{background:#fff}}</style><h1 id=h>Hola</h1>{}<script>document.body.innerHTML='SCRIPT'</script>",
                "<p>Una línea con <b style='background:#2f6b3a;color:#fff'>color</b>.</p>"
                    .repeat(80)
            );
            let state = || handle.state::<Printing>();
            let opened = print_open(handle.clone(), state(), html).await?.unwrap();
            println!(
                "{} printers, default: {}",
                opened.printers.len(),
                opened.default.is_some()
            );
            let n = opened.n;
            let tall = print_preview(handle.clone(), state(), n, false).await?;
            let pdf = state().jobs()[&n].pdf.clone();
            std::fs::write(dir.join("all.pdf"), &**pdf).unwrap();
            for page in 0..tall {
                let png = system::picture(pdf.clone(), page).await?;
                std::fs::write(dir.join(format!("{page}.png")), png).unwrap();
            }
            assert!(
                print_page(state(), n, 0)
                    .await?
                    .starts_with("data:image/png;base64,iVBOR")
            );
            assert!(print_page(state(), n, tall).await.is_err());
            let one = system::pdf(&window(&handle, n)?, "2-2", false).await?;
            assert_eq!(system::count(Arc::new(one)).await?, 1);
            let wide = print_preview(handle.clone(), state(), n, true).await?;
            let pdf = state().jobs()[&n].pdf.clone();
            let wide_page = system::picture(pdf, 0).await?;
            std::fs::write(dir.join("wide.png"), wide_page).unwrap();
            print_close(handle.clone(), n).await?;
            assert!(state().jobs().is_empty());
            Ok::<_, Failure>((tall, wide))
        });
        let handle = app.handle().clone();
        let result = std::thread::spawn(move || {
            let result = tauri::async_runtime::block_on(async {
                tokio::time::timeout(std::time::Duration::from_secs(60), work).await
            });
            handle.exit(0);
            result
        });
        // Between one window and the next there may be none.
        app.run_return(|_, event| {
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                api.prevent_exit();
            }
        });
        let (tall, wide) = result.join().unwrap().unwrap().unwrap().unwrap();
        println!("{tall} pages, {wide} in landscape");
        assert!(tall >= 2 && wide > tall);
    }
}
