//! What WebView2 and Windows do of printing.

use std::sync::Arc;
use std::time::Duration;

use tauri::webview::{PageLoadEvent, PlatformWebview};
use tauri::{AppHandle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::oneshot;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{PrintCompletedHandler, PrintToPdfStreamCompletedHandler};
use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
use windows::Storage::Streams::{DataReader, DataWriter, InMemoryRandomAccessStream};
use windows::Win32::Globalization::{GetLocaleInfoEx, LOCALE_IPAPERSIZE, LOCALE_RETURN_NUMBER};
use windows::Win32::Graphics::Printing::{
    EnumPrintersW, GetDefaultPrinterW, PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL,
    PRINTER_INFO_4W,
};
use windows::Win32::System::Com::IStream;
use windows::core::{HSTRING, Interface, PCWSTR, PWSTR, Result as WinResult};

use super::{Options, SCHEME};
use crate::failure::Failure;

pub const AVAILABLE: bool = true;
/// Of a page of the preview, in pixels: twice what it takes on screen.
const WIDTH: u32 = 1000;
const MARGIN: f64 = 0.6;

/// A printer that hangs must not leave the screen waiting for ever.
const PRINTING: Duration = Duration::from_secs(120);

const FAILED: &str = "printFailed";

/// Loads the message in a hidden window, called `label`. The answer tells when it is there.
pub fn load(app: &AppHandle, label: &str) -> Result<oneshot::Receiver<()>, Failure> {
    let url = Url::parse(&format!("{SCHEME}://localhost/")).map_err(|_| FAILED)?;
    let (done, loaded) = oneshot::channel();
    let done = std::sync::Mutex::new(Some(done));
    WebviewWindowBuilder::new(app, label, WebviewUrl::CustomProtocol(url))
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .disable_javascript()
        .on_page_load(move |_, page| {
            if page.event() == PageLoadEvent::Finished
                && let Some(done) = done.lock().unwrap_or_else(|e| e.into_inner()).take()
            {
                let _ = done.send(());
            }
        })
        .build()
        .map_err(|_| FAILED)?;
    Ok(loaded)
}

/// The printers, and the one that the system uses by default.
pub fn printers() -> (Vec<String>, Option<String>) {
    let mut length = 0;
    // SAFETY: without a buffer it only says the length.
    let _ = unsafe { GetDefaultPrinterW(None, &mut length) };
    let mut name = vec![0u16; length as usize];
    // SAFETY: `name` has the `length` that was just asked for.
    let found = length > 0
        && unsafe { GetDefaultPrinterW(Some(PWSTR(name.as_mut_ptr())), &mut length) }.as_bool();
    let default = found.then(|| String::from_utf16_lossy(name.split(|c| *c == 0).next().unwrap()));
    (all_printers().unwrap_or_default(), default)
}

fn all_printers() -> WinResult<Vec<String>> {
    let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    let (mut needed, mut count) = (0, 0);
    // SAFETY: without a buffer it only says how many bytes it needs.
    let _ = unsafe { EnumPrintersW(flags, None, 4, None, &mut needed, &mut count) };
    // Of the type that goes at its start, to be aligned for it. The names go after.
    let size = size_of::<PRINTER_INFO_4W>();
    let mut buffer = vec![PRINTER_INFO_4W::default(); (needed as usize).div_ceil(size)];
    // SAFETY: the memory of `buffer`, which outlives this and has no padding that is read.
    let bytes = unsafe {
        std::slice::from_raw_parts_mut(buffer.as_mut_ptr().cast::<u8>(), buffer.len() * size)
    };
    // SAFETY: it writes `count` of them at the start of `bytes`, with pointers inside it.
    unsafe { EnumPrintersW(flags, None, 4, Some(bytes), &mut needed, &mut count)? };
    let names = buffer.iter().take(count as usize);
    // SAFETY: a text that ends in 0, inside `buffer`.
    Ok(names
        .filter_map(|p| unsafe { p.pPrinterName.to_string() }.ok())
        .collect())
}

/// Letter where it is the usual paper, A4 elsewhere. In inches.
fn paper() -> (f64, f64) {
    let mut kind = [0u16; 2];
    // SAFETY: a number fills two `u16`.
    unsafe {
        GetLocaleInfoEx(
            PCWSTR::null(),
            LOCALE_IPAPERSIZE | LOCALE_RETURN_NUMBER,
            Some(&mut kind),
        )
    };
    if kind[0] == 1 {
        (8.5, 11.0)
    } else {
        (8.27, 11.69)
    }
}

fn settings(
    webview: &PlatformWebview,
    pages: &str,
    landscape: bool,
) -> WinResult<ICoreWebView2PrintSettings2> {
    let (width, height) = paper();
    // SAFETY: COM calls on the thread of the window, where `with_webview` runs.
    unsafe {
        let settings = webview
            .environment()
            .cast::<ICoreWebView2Environment6>()?
            .CreatePrintSettings()?;
        settings.SetOrientation(if landscape {
            COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE
        } else {
            COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT
        })?;
        settings.SetPageWidth(width)?;
        settings.SetPageHeight(height)?;
        settings.SetMarginTop(MARGIN)?;
        settings.SetMarginBottom(MARGIN)?;
        settings.SetMarginLeft(MARGIN)?;
        settings.SetMarginRight(MARGIN)?;
        settings.SetShouldPrintBackgrounds(true)?;
        settings.SetShouldPrintHeaderAndFooter(false)?;
        let settings = settings.cast::<ICoreWebView2PrintSettings2>()?;
        settings.SetPageRanges(&HSTRING::from(pages))?;
        Ok(settings)
    }
}

fn core(webview: &PlatformWebview) -> WinResult<ICoreWebView2_16> {
    // SAFETY: as in `settings`.
    unsafe { webview.controller().CoreWebView2()?.cast() }
}

/// The window as a PDF. `pages`: as `ranges` leaves them.
pub async fn pdf(window: &WebviewWindow, pages: &str, landscape: bool) -> Result<Vec<u8>, Failure> {
    // Whatever fails drops `done`, and the wait ends.
    let (done, made) = oneshot::channel();
    let pages = pages.to_owned();
    window
        .with_webview(move |webview| {
            let start = || -> WinResult<()> {
                let settings = settings(&webview, &pages, landscape)?;
                let handler =
                    PrintToPdfStreamCompletedHandler::create(Box::new(move |result, stream| {
                        result?;
                        if let Some(stream) = stream {
                            let _ = done.send(read(&stream)?);
                        }
                        Ok(())
                    }));
                // SAFETY: as in `settings`.
                unsafe { core(&webview)?.PrintToPdfStream(&settings, &handler) }
            };
            let _ = start();
        })
        .map_err(|_| FAILED)?;
    let made = tokio::time::timeout(PRINTING, made).await;
    made.ok().and_then(Result::ok).ok_or_else(|| FAILED.into())
}

fn read(stream: &IStream) -> WinResult<Vec<u8>> {
    let mut out = Vec::new();
    let mut chunk = [0u8; 16 << 10];
    loop {
        let mut n = 0;
        // SAFETY: it writes at most the length of `chunk`.
        unsafe { stream.Read(chunk.as_mut_ptr().cast(), chunk.len() as u32, Some(&mut n)) }.ok()?;
        if n == 0 {
            return Ok(out);
        }
        out.extend_from_slice(&chunk[..n as usize]);
    }
}

pub async fn print(window: &WebviewWindow, pages: &str, options: Options) -> Result<(), Failure> {
    let (done, printed) = oneshot::channel();
    let pages = pages.to_owned();
    window
        .with_webview(move |webview| {
            let start = || -> WinResult<()> {
                let settings = settings(&webview, &pages, options.landscape)?;
                let handler = PrintCompletedHandler::create(Box::new(move |result, status| {
                    result?;
                    let _ = done.send(status);
                    Ok(())
                }));
                // SAFETY: as in `settings`.
                unsafe {
                    let printer = HSTRING::from(options.printer.unwrap_or_default());
                    settings.SetPrinterName(&printer)?;
                    settings.SetCopies(options.copies as i32)?;
                    settings.SetColorMode(if options.color {
                        COREWEBVIEW2_PRINT_COLOR_MODE_COLOR
                    } else {
                        COREWEBVIEW2_PRINT_COLOR_MODE_GRAYSCALE
                    })?;
                    // Turned like the pages of a book, whichever way they are.
                    settings.SetDuplex(match (options.both_sides, options.landscape) {
                        (false, _) => COREWEBVIEW2_PRINT_DUPLEX_ONE_SIDED,
                        (true, false) => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_LONG_EDGE,
                        (true, true) => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_SHORT_EDGE,
                    })?;
                    core(&webview)?.Print(&settings, &handler)
                }
            };
            let _ = start();
        })
        .map_err(|_| FAILED)?;
    match tokio::time::timeout(PRINTING, printed).await {
        Ok(Ok(COREWEBVIEW2_PRINT_STATUS_SUCCEEDED)) => Ok(()),
        Ok(Ok(COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE)) => Err("printerUnavailable".into()),
        _ => Err(FAILED.into()),
    }
}

/// How many pages a PDF has.
pub async fn count(pdf: Arc<Vec<u8>>) -> Result<u32, Failure> {
    blocking(move || document(&pdf)?.PageCount()).await
}

/// A page of a PDF, as a PNG.
pub async fn picture(pdf: Arc<Vec<u8>>, page: u32) -> Result<Vec<u8>, Failure> {
    blocking(move || {
        let page = document(&pdf)?.GetPage(page)?;
        let options = PdfPageRenderOptions::new()?;
        options.SetDestinationWidth(WIDTH)?;
        let out = InMemoryRandomAccessStream::new()?;
        page.RenderWithOptionsToStreamAsync(&out, &options)?
            .join()?;
        let size = out.Size()? as u32;
        let reader = DataReader::CreateDataReader(&out.GetInputStreamAt(0)?)?;
        reader.LoadAsync(size)?.join()?;
        let mut png = vec![0; size as usize];
        reader.ReadBytes(&mut png)?;
        Ok(png)
    })
    .await
}

fn document(pdf: &[u8]) -> WinResult<PdfDocument> {
    let stream = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&stream)?;
    writer.WriteBytes(pdf)?;
    writer.StoreAsync()?.join()?;
    // Or it closes the stream when it goes.
    writer.DetachStream()?;
    stream.Seek(0)?;
    PdfDocument::LoadFromStreamAsync(&stream)?.join()
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> WinResult<T> + Send + 'static,
) -> Result<T, Failure> {
    let done = tokio::task::spawn_blocking(work).await;
    done.ok().and_then(Result::ok).ok_or_else(|| FAILED.into())
}
