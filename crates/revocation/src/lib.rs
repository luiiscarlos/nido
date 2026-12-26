//! Which certificates the authority behind the logos has revoked. The list is one file, the same for
//! everyone: asking for it says nothing about the person's mail.

use std::time::Duration;

use nido_domain::error::{Error, Result};
use nido_domain::ports::Revocations;
use reqwest::{Client, redirect};
use webpki::{BorrowedCertRevocationList, CertRevocationList};

/// The authority only gives it without TLS.
// shortcut: its signature is not checked, so whoever controls the network could hide a revocation
// and leave a logo in sight; check it if these certificates ever decide more than a picture.
const URL: &str = "http://crl3.digicert.com/DigiCertVerifiedMarkRSA4096SHA2562021CA1.crl";
const ISSUER: &[u8] = b"DigiCert Verified Mark RSA4096 SHA256 2021 CA1";
const TIMEOUT: Duration = Duration::from_secs(10);
/// It takes 15 KB today.
const MAX_SIZE: usize = 2 << 20;

pub struct Authority {
    url: String,
}

impl Default for Authority {
    fn default() -> Self {
        Self { url: URL.into() }
    }
}

impl Revocations for Authority {
    async fn revoked(&self, serials: &[&str]) -> Result<Vec<String>> {
        let failed = |e: reqwest::Error| Error::Network(e.without_url().to_string());
        let client = Client::builder()
            .timeout(TIMEOUT)
            .redirect(redirect::Policy::none())
            .build()
            .map_err(failed)?;
        let mut answer = client.get(&self.url).send().await.map_err(failed)?;
        if answer.status() != 200 {
            return Err(Error::Network(format!("HTTP {}", answer.status())));
        }
        let mut list = Vec::new();
        while let Some(chunk) = answer.chunk().await.map_err(failed)? {
            list.extend_from_slice(&chunk);
            if list.len() > MAX_SIZE {
                return Err(Error::Network("the revocation list is too big".into()));
            }
        }
        among(&list, serials)
    }
}

/// The ones of `serials`, in hexadecimal, that are in a list.
fn among(list: &[u8], serials: &[&str]) -> Result<Vec<String>> {
    let bad = || Error::Network("the revocation list cannot be read".into());
    let list = BorrowedCertRevocationList::from_der(list).map_err(|_| bad())?;
    let list = CertRevocationList::from(list);
    if !list.issuer().windows(ISSUER.len()).any(|w| w == ISSUER) {
        return Err(bad());
    }
    let mut found = vec![];
    for serial in serials {
        let number = u128::from_str_radix(serial, 16).map_err(|_| bad())?;
        // As the list writes them: the first bit is of the sign, so it is always 0.
        let bits = (u128::BITS - number.leading_zeros()) as usize;
        let start = 15usize.checked_sub(bits / 8).ok_or_else(bad)?;
        if list
            .find_serial(&number.to_be_bytes()[start..])
            .map_err(|_| bad())?
            .is_some()
        {
            found.push((*serial).to_owned());
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// The real one, of 2026-12-25.
    const LIST: &[u8] = include_bytes!("../testdata/list.crl");
    const REVOKED: [&str; 2] = [
        "d66ddb68cd29569b7922b81b25b8443",
        "e70dc7cbae6448f7006e8134297c0ea",
    ];
    const GOOD: &str = "a7123b3b2674992f29aa7a1647ac462";

    async fn served(status: &str, body: &[u8]) -> Result<Vec<String>> {
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", server.local_addr().unwrap());
        let mut answer = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\n\r\n",
            body.len()
        )
        .into_bytes();
        answer.extend_from_slice(body);
        let answering = async {
            let (mut socket, _) = server.accept().await.unwrap();
            let _ = socket.read(&mut [0; 2048]).await;
            let _ = socket.write_all(&answer).await;
        };
        let authority = Authority { url };
        let asked = [REVOKED[0], GOOD, REVOKED[1]];
        tokio::join!(authority.revoked(&asked), answering).0
    }

    #[tokio::test]
    async fn finds_the_revoked_ones() {
        assert_eq!(served("200 OK", LIST).await.unwrap(), REVOKED);
    }

    /// With the network, by hand: `cargo test -p nido-revocation -- --ignored`.
    #[tokio::test]
    #[ignore = "asks the real authority"]
    async fn the_authority_answers() {
        assert!(
            Authority::default()
                .revoked(&[GOOD])
                .await
                .unwrap()
                .is_empty()
        );
    }

    #[tokio::test]
    async fn what_is_not_the_list_is_an_error_and_not_an_empty_list() {
        assert!(served("404 Not Found", LIST).await.is_err());
        assert!(served("200 OK", b"<html>").await.is_err());
        assert!(served("200 OK", &LIST[..9000]).await.is_err());
        assert!(served("200 OK", &vec![0; MAX_SIZE + 1]).await.is_err());
    }
}
