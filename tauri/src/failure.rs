//! Why a command failed, for the window to put into words (`ui/src/errors.ts`).

use nido_domain::error::Error;
use serde::Serialize;

#[derive(Serialize, Debug, PartialEq)]
pub struct Failure {
    /// Key of its text in the window.
    code: &'static str,
    /// What the text says about this case. Never personal data (see `Error`).
    detail: Option<String>,
    cause: Option<Box<Failure>>,
}

impl Failure {
    pub fn with(code: &'static str, detail: impl ToString) -> Self {
        Self {
            detail: Some(detail.to_string()),
            ..code.into()
        }
    }

    pub fn because(self, cause: Error) -> Self {
        Self {
            cause: Some(Box::new(cause.into())),
            ..self
        }
    }

    /// For failures of the system that are not an [`Error`].
    pub fn storage(e: impl ToString) -> Self {
        Self::with("storage", e)
    }
}

impl From<&'static str> for Failure {
    fn from(code: &'static str) -> Self {
        Self {
            code,
            detail: None,
            cause: None,
        }
    }
}

impl From<Error> for Failure {
    fn from(e: Error) -> Self {
        match e {
            Error::InvalidCredentials => "invalidCredentials".into(),
            Error::NoSession => "noSession".into(),
            Error::LoginNotCompleted => "signInNotCompleted".into(),
            Error::Network(detail) => Self::with("network", detail),
            Error::Protocol(detail) => Self::with("protocol", detail),
            Error::CursorExpired => "cursorExpired".into(),
            Error::NotFound => "notFound".into(),
            Error::Storage(detail) => Self::with("storage", detail),
            Error::Unsupported(detail) => Self::with("unsupported", detail),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_gets_the_code_the_detail_and_the_cause() {
        let e = Failure::with("partlyDone", "1/3").because(Error::Network("offline".into()));
        assert_eq!(
            serde_json::to_value(e).unwrap(),
            serde_json::json!({
                "code": "partlyDone",
                "detail": "1/3",
                "cause": { "code": "network", "detail": "offline", "cause": null },
            })
        );
    }

    /// Every literal turned into a `Failure` in this crate has its text in the window.
    #[test]
    fn every_code_has_a_text() {
        let texts = include_str!("../../ui/src/errors.ts");
        let sources = [
            include_str!("actions.rs"),
            include_str!("compose.rs"),
            include_str!("failure.rs"),
            include_str!("main.rs"),
            include_str!("outbox.rs"),
            include_str!("session.rs"),
            include_str!("views.rs"),
        ];
        let marks = [
            "Err(\"",
            "ok_or(\"",
            "ok_or_else(|| \"",
            "=> \"",
            "|_| \"",
            "Failure::from(\"",
            "::with(\"",
        ];
        let mut codes = 0;
        for source in sources {
            let source = source.split("#[cfg(test)]").next().unwrap();
            for mark in marks {
                for rest in source.split(mark).skip(1) {
                    let (code, after) = rest.split_once('"').unwrap();
                    if mark == "=> \"" && !after.starts_with(".into()") {
                        continue;
                    }
                    codes += 1;
                    assert!(texts.contains(&format!("\n  {code}: ")), "{code}");
                }
            }
        }
        assert!(codes > 30, "{codes}");
    }
}
