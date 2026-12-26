//! The connection: TLS from the first byte, the system's trust store, and a time limit on all of it.

use std::fmt;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use async_imap::{Client, Session};
use nido_domain::error::{Error, Result};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;
use tokio_rustls::client::TlsStream;
use tokio_rustls::rustls::pki_types::ServerName;
use tokio_rustls::rustls::{ClientConfig, crypto::aws_lc_rs};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);

pub enum Stream {
    Tls(Box<TlsStream<TcpStream>>),
    /// Only so the tests can talk to a server on this computer.
    #[cfg(test)]
    Plain(TcpStream),
}

impl fmt::Debug for Stream {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Stream")
    }
}

impl AsyncRead for Stream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        match self.get_mut() {
            Self::Tls(s) => Pin::new(s).poll_read(cx, buf),
            #[cfg(test)]
            Self::Plain(s) => Pin::new(s).poll_read(cx, buf),
        }
    }
}

impl AsyncWrite for Stream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        match self.get_mut() {
            Self::Tls(s) => Pin::new(s).poll_write(cx, buf),
            #[cfg(test)]
            Self::Plain(s) => Pin::new(s).poll_write(cx, buf),
        }
    }
    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        match self.get_mut() {
            Self::Tls(s) => Pin::new(s).poll_flush(cx),
            #[cfg(test)]
            Self::Plain(s) => Pin::new(s).poll_flush(cx),
        }
    }
    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        match self.get_mut() {
            Self::Tls(s) => Pin::new(s).poll_shutdown(cx),
            #[cfg(test)]
            Self::Plain(s) => Pin::new(s).poll_shutdown(cx),
        }
    }
}

pub type Sess = Session<Stream>;

/// What a connection error says about the person: only a refused password is theirs to fix.
pub fn failure(e: async_imap::error::Error) -> Error {
    use async_imap::error::Error as E;
    match e {
        E::No(_) | E::Bad(_) => Error::Protocol("the IMAP server refused the command".into()),
        E::Io(_) | E::ConnectionLost => Error::Network("IMAP connection failed".into()),
        _ => Error::Protocol("unexpected IMAP response".into()),
    }
}

pub fn offline<E>(_: E) -> Error {
    Error::Network("IMAP connection failed".into())
}

fn tls() -> Result<TlsConnector> {
    use rustls_platform_verifier::BuilderVerifierExt;
    let config = ClientConfig::builder_with_provider(Arc::new(aws_lc_rs::default_provider()))
        .with_safe_default_protocol_versions()
        .map_err(offline)?
        .with_platform_verifier()
        .map_err(offline)?
        .with_no_client_auth();
    Ok(TlsConnector::from(Arc::new(config)))
}

/// Connects and signs in. The password is only handed to the server inside TLS.
pub async fn open(host: &str, port: u16, user: &str, password: &str) -> Result<Sess> {
    let work = async {
        let tcp = TcpStream::connect((host, port)).await.map_err(offline)?;
        let name = ServerName::try_from(host.to_string()).map_err(offline)?;
        let tls = tls()?.connect(name, tcp).await.map_err(offline)?;
        login(Stream::Tls(Box::new(tls)), user, password).await
    };
    tokio::time::timeout(CONNECT_TIMEOUT, work)
        .await
        .map_err(|_| Error::Network("IMAP server did not answer in time".into()))?
}

pub async fn login(stream: Stream, user: &str, password: &str) -> Result<Sess> {
    let mut client = Client::new(stream);
    // The greeting comes first; without it the server is not an IMAP one.
    client
        .read_response()
        .await
        .map_err(offline)?
        .ok_or_else(|| Error::Network("IMAP connection failed".into()))?;
    client
        .login(user, password)
        .await
        .map_err(|(e, _)| match e {
            async_imap::error::Error::No(_) => Error::InvalidCredentials,
            other => failure(other),
        })
}
