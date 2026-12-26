//! Where an account's servers are. None of it is secret (the password is kept apart, in the system
//! store), but all of it is typed by a person, so it is checked before anything connects.

use nido_domain::error::{Error, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SmtpSecurity {
    /// Encrypted from the first byte (port 465).
    Tls,
    /// Starts in the clear and must switch to TLS before the password goes (port 587). If the
    /// server does not offer it, the connection fails: it never carries on unencrypted.
    StartTls,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImapSettings {
    pub imap_host: String,
    pub imap_port: u16,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_security: SmtpSecurity,
    pub username: String,
    /// Put a copy of what is sent in the Sent folder. Servers that keep it themselves would end up
    /// with two.
    pub save_sent: bool,
}

fn valid_host(host: &str) -> bool {
    (1..=253).contains(&host.len())
        && !host.starts_with(['-', '.'])
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.'))
}

impl ImapSettings {
    pub fn check(&self) -> Result<()> {
        let invalid = |what: &'static str| Error::Protocol(format!("invalid {what}"));
        if !valid_host(&self.imap_host) {
            return Err(invalid("IMAP server"));
        }
        if !valid_host(&self.smtp_host) {
            return Err(invalid("SMTP server"));
        }
        if self.imap_port == 0 || self.smtp_port == 0 {
            return Err(invalid("port"));
        }
        if !(1..=255).contains(&self.username.len()) || self.username.chars().any(char::is_control)
        {
            return Err(invalid("user name"));
        }
        Ok(())
    }
}

/// A provider whose servers are well known, to fill the form in. Only ones that accept a password
/// (or an app password): those that ask for OAuth would fail for everyone.
pub struct Preset {
    pub id: &'static str,
    pub name: &'static str,
    pub imap_host: &'static str,
    pub smtp_host: &'static str,
    pub smtp_port: u16,
    pub smtp_security: SmtpSecurity,
    pub save_sent: bool,
}

pub const PRESETS: &[Preset] = &[
    Preset {
        id: "icloud",
        name: "iCloud",
        imap_host: "imap.mail.me.com",
        smtp_host: "smtp.mail.me.com",
        smtp_port: 587,
        smtp_security: SmtpSecurity::StartTls,
        save_sent: true,
    },
    Preset {
        id: "fastmail",
        name: "Fastmail",
        imap_host: "imap.fastmail.com",
        smtp_host: "smtp.fastmail.com",
        smtp_port: 465,
        smtp_security: SmtpSecurity::Tls,
        save_sent: true,
    },
    Preset {
        id: "yahoo",
        name: "Yahoo",
        imap_host: "imap.mail.yahoo.com",
        smtp_host: "smtp.mail.yahoo.com",
        smtp_port: 465,
        smtp_security: SmtpSecurity::Tls,
        save_sent: false,
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    fn settings() -> ImapSettings {
        ImapSettings {
            imap_host: "imap.example.com".into(),
            imap_port: 993,
            smtp_host: "smtp.example.com".into(),
            smtp_port: 465,
            smtp_security: SmtpSecurity::Tls,
            username: "me@example.com".into(),
            save_sent: true,
        }
    }

    #[test]
    fn a_good_configuration_passes() {
        assert!(settings().check().is_ok());
    }

    #[test]
    fn hosts_ports_and_users_are_checked() {
        for bad in [
            ImapSettings {
                imap_host: "".into(),
                ..settings()
            },
            ImapSettings {
                imap_host: "imap.example.com/x".into(),
                ..settings()
            },
            ImapSettings {
                smtp_host: "a b".into(),
                ..settings()
            },
            ImapSettings {
                smtp_host: "-x.com".into(),
                ..settings()
            },
            ImapSettings {
                imap_port: 0,
                ..settings()
            },
            ImapSettings {
                username: "a\r\nb".into(),
                ..settings()
            },
            ImapSettings {
                username: "".into(),
                ..settings()
            },
        ] {
            assert!(bad.check().is_err(), "{bad:?}");
        }
    }

    #[test]
    fn every_preset_is_a_valid_host() {
        for p in PRESETS {
            assert!(
                valid_host(p.imap_host) && valid_host(p.smtp_host),
                "{}",
                p.id
            );
        }
    }
}
