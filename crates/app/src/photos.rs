//! The photos of the person's contacts, kept here so that showing them asks nobody.

use std::collections::HashMap;

use nido_domain::error::Result;
use nido_domain::model::AccountId;
use nido_domain::ports::{ContactPhotos, PhotoStore};

use crate::image::accept;

/// Brings the photos that are new or have changed and drops the ones that are no longer there. A
/// photo that cannot be read is left out, not the rest.
pub async fn refresh<P, S>(source: &P, store: &S, account: &AccountId) -> Result<()>
where
    P: ContactPhotos + Sync,
    S: PhotoStore + Sync,
{
    let listed = source.contact_photos().await?;
    let kept: HashMap<_, _> = store
        .photo_sources(account)?
        .into_iter()
        .map(|p| (p.email, p.url))
        .collect();
    for photo in &listed {
        if kept.get(&photo.email) == Some(&photo.url) {
            continue;
        }
        let Ok(data) = source.contact_photo(&photo.url).await else {
            continue;
        };
        if let Ok(image) = accept(&data) {
            store.save_photo(account, photo, &image)?;
        }
    }
    for email in kept.keys() {
        if !listed.iter().any(|p| p.email == *email) {
            store.remove_photo(account, email)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::error::Error;
    use nido_domain::model::{ContactPhoto, SignatureImage};
    use std::sync::Mutex;

    const GIF: &[u8] = b"GIF89a\x01\x00\x01\x00\x00\x00\x00;";

    struct Source {
        listed: Vec<ContactPhoto>,
        asked: Mutex<Vec<String>>,
    }

    impl ContactPhotos for Source {
        async fn contact_photos(&self) -> Result<Vec<ContactPhoto>> {
            Ok(self.listed.clone())
        }
        async fn contact_photo(&self, url: &str) -> Result<Vec<u8>> {
            self.asked.lock().unwrap().push(url.into());
            match url {
                "gone" => Err(Error::NotFound),
                "page" => Ok(b"<html>".to_vec()),
                _ => Ok(GIF.to_vec()),
            }
        }
    }

    #[derive(Default)]
    struct Kept(Mutex<Vec<ContactPhoto>>);

    impl PhotoStore for Kept {
        fn photo_sources(&self, _: &AccountId) -> Result<Vec<ContactPhoto>> {
            Ok(self.0.lock().unwrap().clone())
        }
        fn save_photo(&self, _: &AccountId, p: &ContactPhoto, _: &SignatureImage) -> Result<()> {
            let mut kept = self.0.lock().unwrap();
            kept.retain(|k| k.email != p.email);
            kept.push(p.clone());
            Ok(())
        }
        fn remove_photo(&self, _: &AccountId, email: &str) -> Result<()> {
            self.0.lock().unwrap().retain(|k| k.email != email);
            Ok(())
        }
        fn photo(&self, _: &AccountId, _: &str) -> Result<Option<SignatureImage>> {
            unreachable!()
        }
        fn remove_photos(&self) -> Result<()> {
            unreachable!()
        }
    }

    fn photo(email: &str, url: &str) -> ContactPhoto {
        ContactPhoto {
            email: email.into(),
            url: url.into(),
        }
    }

    #[tokio::test]
    async fn only_what_changed_is_downloaded_and_what_is_not_a_picture_is_left_out() {
        let store = Kept(Mutex::new(vec![
            photo("same@x.com", "1"),
            photo("new@x.com", "old"),
            photo("away@x.com", "3"),
        ]));
        let source = Source {
            listed: vec![
                photo("same@x.com", "1"),
                photo("lost@x.com", "gone"),
                photo("html@x.com", "page"),
                photo("new@x.com", "2"),
            ],
            asked: Mutex::default(),
        };
        refresh(&source, &store, &AccountId("a".into()))
            .await
            .unwrap();
        assert_eq!(*source.asked.lock().unwrap(), ["gone", "page", "2"]);
        assert_eq!(
            *store.0.lock().unwrap(),
            [photo("same@x.com", "1"), photo("new@x.com", "2")]
        );
    }
}
