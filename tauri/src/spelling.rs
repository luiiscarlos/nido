//! Spell checking for the window.

use std::sync::{Arc, Mutex};

use nido_app::spelling;
use nido_domain::model::Language;
use nido_spell::Dictionary;

use crate::failure::Failure;
use crate::{Core, language_of};

/// The dictionary in use. Only one is in memory: another language takes its place.
#[derive(Default)]
pub struct Speller(Mutex<Option<(Language, Arc<Dictionary>)>>);

impl Speller {
    fn dictionary(&self, language: Language) -> Result<Arc<Dictionary>, Failure> {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((loaded, dictionary)) = &*slot
            && *loaded == language
        {
            return Ok(dictionary.clone());
        }
        let dictionary = Arc::new(Dictionary::load(language)?);
        *slot = Some((language, dictionary.clone()));
        Ok(dictionary)
    }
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
    let dictionary = speller.dictionary(language_of(&language))?;
    Ok(spelling::misspelled(
        &*dictionary,
        &*core.store(&app)?,
        &text,
    )?)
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
    let dictionary = speller.dictionary(language_of(&language))?;
    Ok(spelling::corrected(
        &*dictionary,
        &*core.store(&app)?,
        &typed,
    )?)
}

#[tauri::command(async)]
pub fn suggest_spelling(
    speller: tauri::State<Speller>,
    word: String,
    language: String,
) -> Result<Vec<String>, Failure> {
    let dictionary = speller.dictionary(language_of(&language))?;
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
