//! Spell checking for the window.

use std::sync::{Arc, Mutex, OnceLock};

use nido_app::spelling;
use nido_spell::{Dictionary, Library};
use serde::Serialize;
use tauri::Manager;

use crate::Core;
use crate::failure::Failure;

/// The dictionary in use, by its code. Only one is in memory: another language takes its place.
#[derive(Default)]
pub struct Speller {
    library: OnceLock<Library>,
    loaded: Mutex<Option<(String, Arc<Dictionary>)>>,
}

impl Speller {
    fn library(&self, app: &tauri::AppHandle) -> Result<&Library, Failure> {
        if let Some(library) = self.library.get() {
            return Ok(library);
        }
        let dir = app.path().app_data_dir().map_err(Failure::storage)?;
        let library = Library::new(dir.join("dictionaries"))?;
        Ok(self.library.get_or_init(|| library))
    }

    fn dictionary(&self, app: &tauri::AppHandle, code: &str) -> Result<Arc<Dictionary>, Failure> {
        let mut slot = self.loaded.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((loaded, dictionary)) = &*slot
            && loaded == code
        {
            return Ok(dictionary.clone());
        }
        let dictionary = Arc::new(self.library(app)?.load(code)?);
        *slot = Some((code.into(), dictionary.clone()));
        Ok(dictionary)
    }
}

#[derive(Serialize)]
pub struct DictionaryDto {
    code: &'static str,
    /// Of its download, in bytes. `null`: it travels inside nido.
    size: Option<usize>,
    ready: bool,
}

#[tauri::command(async)]
pub fn dictionaries(
    app: tauri::AppHandle,
    speller: tauri::State<Speller>,
) -> Result<Vec<DictionaryDto>, Failure> {
    let entries = speller.library(&app)?.entries();
    let dto = |e: nido_spell::Entry| DictionaryDto {
        code: e.code,
        size: e.size,
        ready: e.ready,
    };
    Ok(entries.into_iter().map(dto).collect())
}

#[tauri::command]
pub async fn download_dictionary(
    app: tauri::AppHandle,
    speller: tauri::State<'_, Speller>,
    code: String,
) -> Result<(), Failure> {
    Ok(speller.library(&app)?.download(&code).await?)
}

#[tauri::command(async)]
pub fn remove_dictionary(
    app: tauri::AppHandle,
    speller: tauri::State<Speller>,
    code: String,
) -> Result<(), Failure> {
    Ok(speller.library(&app)?.remove(&code)?)
}

/// Where each misspelled word starts and ends, as the window counts.
#[tauri::command(async)]
pub fn check_spelling(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    speller: tauri::State<Speller>,
    text: String,
    language: String,
) -> Result<Vec<(usize, usize)>, Failure> {
    let dictionary = speller.dictionary(&app, &language)?;
    let store = core.store(&app)?;
    Ok(spelling::misspelled(&*dictionary, &*store, &text)?)
}

/// What was just typed with its surest mistakes fixed, or nothing to change.
#[tauri::command(async)]
pub fn correct_spelling(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    speller: tauri::State<Speller>,
    typed: String,
    language: String,
) -> Result<Option<String>, Failure> {
    let dictionary = speller.dictionary(&app, &language)?;
    let store = core.store(&app)?;
    Ok(spelling::corrected(&*dictionary, &*store, &typed)?)
}

#[tauri::command(async)]
pub fn suggest_spelling(
    app: tauri::AppHandle,
    speller: tauri::State<Speller>,
    word: String,
    language: String,
) -> Result<Vec<String>, Failure> {
    let dictionary = speller.dictionary(&app, &language)?;
    Ok(spelling::suggestions(&*dictionary, &word))
}

/// Adds it to the person's own dictionary.
#[tauri::command(async)]
pub fn add_word(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    word: String,
) -> Result<(), Failure> {
    Ok(spelling::add_word(&*core.store(&app)?, &word)?)
}
