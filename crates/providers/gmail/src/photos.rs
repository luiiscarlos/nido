//! The photos of the contacts, from the People API of Google.

use nido_domain::error::{Error, Result};
use nido_domain::model::{ContactPhoto, Secret};
use reqwest::Url;
use serde::Deserialize;

use crate::api::{Api, ApiError};

const BASE_URL: &str = "https://people.googleapis.com/v1/people/me";
/// The most that Google gives at once, and as many as are read: 10,000 contacts.
const PAGE: &str = "1000";
const MAX_PAGES: usize = 10;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Connections {
    #[serde(default)]
    connections: Vec<Person>,
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[derive(Default)]
struct Person {
    email_addresses: Vec<Email>,
    photos: Vec<Photo>,
}

#[derive(Deserialize)]
struct Email {
    #[serde(default)]
    value: String,
}

#[derive(Deserialize)]
struct Photo {
    #[serde(default)]
    url: String,
    /// A letter that Google draws, not a photo.
    #[serde(default)]
    default: bool,
}

pub(crate) fn api() -> Result<Api> {
    Api::at(BASE_URL)
}

/// The photo of each address, in lower case and without repeats.
pub(crate) async fn list(api: &Api, token: &Secret) -> Result<Vec<ContactPhoto>> {
    let mut out: Vec<ContactPhoto> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut next = None::<String>;
    for _ in 0..MAX_PAGES {
        let mut query = vec![
            ("personFields", "emailAddresses,photos"),
            ("pageSize", PAGE),
        ];
        if let Some(page) = &next {
            query.push(("pageToken", page));
        }
        let page: Connections =
            api.get(token, &["connections"], &query)
                .await
                .map_err(|e| match e {
                    ApiError::Scope => Error::Unsupported("contacts without permission"),
                    ApiError::Status(403) => Error::Protocol(
                        "Google denied access to the contacts (403); check that the People API is enabled".into(),
                    ),
                    e => e.into(),
                })?;
        for person in page.connections {
            let Some(photo) = person
                .photos
                .into_iter()
                .find(|p| !p.default && google_photo(&p.url).is_some())
            else {
                continue;
            };
            for email in person.email_addresses {
                let email = email.value.trim().to_lowercase();
                if email.contains('@') && email.len() <= 320 && seen.insert(email.clone()) {
                    out.push(ContactPhoto {
                        email,
                        url: photo.url.clone(),
                    });
                }
            }
        }
        next = page.next_page_token;
        if next.is_none() {
            break;
        }
    }
    Ok(out)
}

/// Only what Google itself serves: the address comes in an answer, and nido does not go anywhere
/// it is told to.
pub(crate) fn google_photo(url: &str) -> Option<Url> {
    let url = Url::parse(url).ok()?;
    let ok = url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url
            .host_str()
            .is_some_and(|h| h.ends_with(".googleusercontent.com"));
    ok.then_some(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photos_come_only_from_google() {
        assert!(google_photo("https://lh3.googleusercontent.com/a/x=s100").is_some());
        for url in [
            "http://lh3.googleusercontent.com/a",
            "https://googleusercontent.com.evil.example/a",
            "https://evilgoogleusercontent.com/a",
            "https://lh3.googleusercontent.com:8443/a",
            "https://a@lh3.googleusercontent.com/a",
            "https://127.0.0.1/a",
            "file:///c:/a.png",
            "",
        ] {
            assert!(google_photo(url).is_none(), "{url}");
        }
    }
}
