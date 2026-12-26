//! Sending: the message goes to the person's own SMTP server, encrypted, with the same login.

use std::time::Duration;

use lettre::address::Envelope;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor};
use nido_domain::error::{Error, Result};
use nido_domain::model::{OutgoingMessage, Secret};
use nido_mail::mime::without_bcc;

use crate::settings::{ImapSettings, SmtpSecurity};

const TIMEOUT: Duration = Duration::from_secs(60);

pub async fn send(
    settings: &ImapSettings,
    password: &Secret,
    message: &OutgoingMessage,
    raw: &[u8],
) -> Result<()> {
    let bad = || Error::Protocol("invalid address".into());
    let from = message.from.email.parse().map_err(|_| bad())?;
    let to = message
        .to
        .iter()
        .chain(&message.cc)
        .chain(&message.bcc)
        .map(|a| a.email.parse().map_err(|_| bad()))
        .collect::<Result<Vec<_>>>()?;
    let envelope = Envelope::new(Some(from), to).map_err(|_| bad())?;
    let builder = match settings.smtp_security {
        SmtpSecurity::Tls => AsyncSmtpTransport::<Tokio1Executor>::relay(&settings.smtp_host),
        SmtpSecurity::StartTls => {
            AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&settings.smtp_host)
        }
    }
    .map_err(|_| Error::Network("SMTP connection failed".into()))?;
    let transport = builder
        .port(settings.smtp_port)
        .credentials(Credentials::new(
            settings.username.clone(),
            password.expose().to_string(),
        ))
        .timeout(Some(TIMEOUT))
        .build();
    // The recipients are in the envelope; the Bcc lines would tell the others who they are.
    transport
        .send_raw(&envelope, &without_bcc(raw))
        .await
        .map(|_| ())
        .map_err(|e| {
            if e.is_permanent() {
                Error::Protocol("the SMTP server refused the message".into())
            } else {
                Error::Network("SMTP connection failed".into())
            }
        })
}
