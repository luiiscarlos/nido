//! The dictionaries nido can use: two travel inside it, and the rest are downloaded one by one when
//! the person chooses them. All have a permissive license (see `.docs/plan/05-corrector.md`).

use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use nido_domain::error::{Error, Result};
use reqwest::{Client, redirect};
use sha2::{Digest, Sha256};

use crate::Dictionary;

/// A fixed version: what is there cannot change, and each file is checked against its hash anyway.
const BASE_URL: &str = "https://raw.githubusercontent.com/wooorm/dictionaries/8cfea406b505e4d7df52d5a19bce525df98c54ab/dictionaries";
/// Without receiving anything, and for a whole file.
const TIMEOUT: Duration = Duration::from_secs(30);
const WHOLE_TIMEOUT: Duration = Duration::from_secs(600);

/// Inside nido.
const BUNDLED: [(&str, &str, &str); 2] = [
    (
        "es",
        include_str!("../dictionaries/es.aff"),
        include_str!("../dictionaries/es.dic"),
    ),
    (
        "en",
        include_str!("../dictionaries/en.aff"),
        include_str!("../dictionaries/en.dic"),
    ),
];

/// Size in bytes and SHA-256.
type Seal = (usize, &'static str);

struct Source {
    code: &'static str,
    /// Where it is under the base URL.
    folder: &'static str,
    rules: Seal,
    words: Seal,
}

const SOURCES: &[Source] = &[
    Source {
        code: "en-GB",
        folder: "en-GB",
        rules: (
            3_086,
            "8ae1f19d4840d957728ad90555d5a8dff6cc5c046279c95ff0c00fc0a0136c7b",
        ),
        words: (
            552_106,
            "869fe17ba4ee4b5401c60a666ee2d6a3dcc237f460b7294435df1cc6a799aa57",
        ),
    },
    Source {
        code: "fr",
        folder: "fr",
        rules: (
            199_870,
            "05a735d34c912e4e381ff08ee7c747923ccf5cf9dca81d8467982fa1ca51c2b7",
        ),
        words: (
            1_229_133,
            "984e933237bc1224a48f42828233be9b03228260ef67aa8e2bdddcd03a26230d",
        ),
    },
    Source {
        code: "pt-BR",
        folder: "pt",
        rules: (
            979_789,
            "a9f3621b94eb4d6838474bf9982027758e77dcb248815f49409b1a4a477dbd27",
        ),
        words: (
            4_477_692,
            "32e2edd83541d58613bcc83ef731a79aadf85ed57e977a16c6b5f711a7a36cee",
        ),
    },
    Source {
        code: "pt-PT",
        folder: "pt-PT",
        rules: (
            95_089,
            "975a209fcc892cb382fa5f34a28c391a39668661ce373ae071287809c5fcae24",
        ),
        words: (
            1_475_328,
            "fcac21564163586df74ba88cde362bb75560548b35bcaa780558c8f97f43de04",
        ),
    },
    Source {
        code: "nl",
        folder: "nl",
        rules: (
            46_732,
            "b430d9cf5f4170d9e5072397927e1402b34aa877d1f4c8fbc00dab6370d87312",
        ),
        words: (
            2_489_166,
            "be192fdc36efd39dde0fb9a5a113143e0a906782e81ed68a74a710edced378d0",
        ),
    },
    Source {
        code: "pl",
        folder: "pl",
        rules: (
            268_824,
            "de7b54a8fa37562d58b481cf3d87a63e3dcc2d74021f6403eb0e4f5df9ecc225",
        ),
        words: (
            4_683_579,
            "74b6155391025419967c26913541b55b36d58e80b1028037d4a0b8ddcb18d0b7",
        ),
    },
    Source {
        code: "ro",
        folder: "ro",
        rules: (
            55_040,
            "3ee127a667bdec829faee546ae32033e8f10f7c63117f9b572ef03ad9df2b76b",
        ),
        words: (
            2_202_394,
            "c26a9356f598a0ae89e7be650f6bdd9ba70acce66b41d7ab14c0c68639b6ed33",
        ),
    },
    Source {
        code: "el",
        folder: "el",
        rules: (
            20_058,
            "5d2e3580af6d3523ac4470335a4b05968e59dddc58e1a7f2b260c81342e80063",
        ),
        words: (
            19_421_967,
            "f08daefb302600beb1b345e4fd77f4ecf6617aa080a72efe6ae7eec0ad5b2ac7",
        ),
    },
    Source {
        code: "ru",
        folder: "ru",
        rules: (
            71_236,
            "38ce7d4af78e211e9bafe4bf7e3d6a2c420591136cb738ec6648f8fdf6524cd7",
        ),
        words: (
            3_473_191,
            "f6047416a0204adbecf3a451b874ec8a97ee37e2cbc714466ef04d8dbcc0d6fc",
        ),
    },
];

#[derive(Debug, PartialEq)]
pub struct Entry {
    /// BCP 47.
    pub code: &'static str,
    /// What its download weighs. `None`: it travels inside nido.
    pub size: Option<usize>,
    pub ready: bool,
}

pub struct Library {
    /// Where the downloaded ones are kept.
    dir: PathBuf,
    http: Client,
    base: String,
    sources: &'static [Source],
}

impl Library {
    pub fn new(dir: PathBuf) -> Result<Self> {
        let http = Client::builder()
            .https_only(true)
            .redirect(redirect::Policy::none())
            .connect_timeout(TIMEOUT)
            .read_timeout(TIMEOUT)
            .timeout(WHOLE_TIMEOUT)
            .build()
            .map_err(|_| Error::Network("cannot set up the HTTPS client".into()))?;
        Ok(Self {
            dir,
            http,
            base: BASE_URL.into(),
            sources: SOURCES,
        })
    }

    pub fn entries(&self) -> Vec<Entry> {
        let bundled = BUNDLED.iter().map(|&(code, ..)| Entry {
            code,
            size: None,
            ready: true,
        });
        let rest = self.sources.iter().map(|s| Entry {
            code: s.code,
            size: Some(s.rules.0 + s.words.0),
            ready: s.files().iter().all(|(name, seal)| {
                fs::metadata(self.dir.join(name)).is_ok_and(|m| m.len() == seal.0 as u64)
            }),
        });
        bundled.chain(rest).collect()
    }

    /// `Error::NotFound` if it has to be downloaded, also when its files are damaged.
    pub fn load(&self, code: &str) -> Result<Dictionary> {
        if let Some((_, rules, words)) = BUNDLED.iter().find(|b| b.0 == code) {
            return Dictionary::new(rules, words);
        }
        let source = self.source(code)?;
        let read = |(name, seal): &(String, Seal)| {
            let data = fs::read(self.dir.join(name)).ok()?;
            sealed(&data, seal).then(|| String::from_utf8(data).ok())?
        };
        let [rules, words] = &source.files();
        match (read(rules), read(words)) {
            (Some(rules), Some(words)) => Dictionary::new(&rules, &words),
            _ => {
                // Whatever is left is not good: it has to show as not downloaded.
                self.remove(code)?;
                Err(Error::NotFound)
            }
        }
    }

    pub async fn download(&self, code: &str) -> Result<()> {
        let source = self.source(code)?;
        let mut files = vec![];
        for ((name, seal), kind) in source.files().into_iter().zip(["aff", "dic"]) {
            let url = format!("{}/{}/index.{kind}", self.base, source.folder);
            files.push((name, self.fetch(&url, &seal).await?));
        }
        let failed = |_| Error::Storage("cannot save the dictionary".into());
        fs::create_dir_all(&self.dir).map_err(failed)?;
        for (name, data) in files {
            fs::write(self.dir.join(name), data).map_err(failed)?;
        }
        Ok(())
    }

    /// Only a downloaded one: those inside nido stay.
    pub fn remove(&self, code: &str) -> Result<()> {
        for (name, _) in self.source(code)?.files() {
            match fs::remove_file(self.dir.join(name)) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                    return Err(Error::Storage("cannot delete the dictionary".into()));
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// Codes come from the window: only those of the list go further, to a path or an address.
    fn source(&self, code: &str) -> Result<&'static Source> {
        let found = self.sources.iter().find(|s| s.code == code);
        found.ok_or(Error::NotFound)
    }

    async fn fetch(&self, url: &str, seal: &Seal) -> Result<Vec<u8>> {
        let network = |_| Error::Network("cannot download the dictionary".into());
        let mut response = self.http.get(url).send().await.map_err(network)?;
        if !response.status().is_success() {
            let status = response.status().as_u16();
            return Err(Error::Network(format!("dictionary server: {status}")));
        }
        let mut data = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(network)? {
            data.extend_from_slice(&chunk);
            if data.len() > seal.0 {
                break;
            }
        }
        if !sealed(&data, seal) {
            return Err(Error::Protocol("not the expected dictionary".into()));
        }
        Ok(data)
    }
}

impl Source {
    fn files(&self) -> [(String, Seal); 2] {
        [
            (format!("{}.aff", self.code), self.rules),
            (format!("{}.dic", self.code), self.words),
        ]
    }
}

fn sealed(data: &[u8], seal: &Seal) -> bool {
    let hash = || {
        Sha256::digest(data)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    };
    data.len() == seal.0 && hash() == seal.1
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::ports::SpellChecker;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    const RULES: &str = "SET UTF-8\n";
    const WORDS: &str = "1\nzorro\n";
    const TEST: &[Source] = &[Source {
        code: "xx",
        folder: "xx",
        rules: (
            10,
            "7f6d7c55043d4b09d0a4380720847457b7954048bf1dac70512593006bae8c37",
        ),
        words: (
            8,
            "1979fe9aae8007a4841fd4cedd4f004236887286cc295488e6f5a21157206bd1",
        ),
    }];

    /// A library whose server answers with these rules, and with `WORDS` for the rest.
    async fn library(name: &str, status: u16, rules: &'static str) -> Library {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut head = [0; 4096];
                let n = stream.read(&mut head).await.unwrap();
                let head = String::from_utf8_lossy(&head[..n]).into_owned();
                let body = if head.starts_with("GET /xx/index.aff ") {
                    rules
                } else {
                    WORDS
                };
                let answer = format!(
                    "HTTP/1.1 {status} x\r\nconnection: close\r\ncontent-length: {}\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(answer.as_bytes()).await.unwrap();
            }
        });
        let dir = std::env::temp_dir().join(format!("nido-spell-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        Library {
            dir,
            http: Client::new(),
            base: format!("http://127.0.0.1:{port}"),
            sources: TEST,
        }
    }

    fn ready(library: &Library) -> bool {
        library
            .entries()
            .iter()
            .find(|e| e.code == "xx")
            .unwrap()
            .ready
    }

    #[tokio::test]
    async fn a_dictionary_is_downloaded_loaded_and_removed() {
        let library = library("good", 200, RULES).await;
        assert!(!ready(&library));
        assert!(matches!(library.load("xx"), Err(Error::NotFound)));
        library.download("xx").await.unwrap();
        assert!(ready(&library));
        assert!(library.load("xx").unwrap().knows("zorro"));

        // Damaged with the same size: it has to be downloaded again.
        fs::write(library.dir.join("xx.dic"), "1\nzarro\n").unwrap();
        assert!(matches!(library.load("xx"), Err(Error::NotFound)));
        assert!(!ready(&library));

        library.download("xx").await.unwrap();
        library.remove("xx").unwrap();
        assert!(!ready(&library));
        fs::remove_dir_all(&library.dir).unwrap();
    }

    #[tokio::test]
    async fn nothing_unexpected_is_kept() {
        for (name, status, rules) in [
            ("other", 200, "SET UTF-9\n"),
            ("long", 200, "SET UTF-8\nmore"),
            ("missing", 404, RULES),
        ] {
            let library = library(name, status, rules).await;
            assert!(library.download("xx").await.is_err(), "{name}");
            assert!(!library.dir.exists(), "{name}");
        }
    }

    #[tokio::test]
    async fn only_the_codes_of_the_list_are_known() {
        let library = library("codes", 200, RULES).await;
        for code in ["../xx", "", "es/../xx", "zz"] {
            assert!(matches!(library.load(code), Err(Error::NotFound)), "{code}");
            assert!(library.download(code).await.is_err() && library.remove(code).is_err());
        }
        // Those inside nido are always there.
        assert!(library.remove("es").is_err() && library.load("es").is_ok());
    }

    /// `cargo test -p nido-spell -- --ignored`: downloads them all.
    #[tokio::test]
    #[ignore = "uses the network"]
    async fn every_dictionary_of_the_list_is_there_and_loads() {
        let dir = std::env::temp_dir().join(format!("nido-spell-all-{}", std::process::id()));
        let library = Library::new(dir).unwrap();
        for s in SOURCES {
            library.download(s.code).await.unwrap();
            library.load(s.code).unwrap();
        }
        assert!(library.entries().iter().all(|e| e.ready));
        fs::remove_dir_all(&library.dir).unwrap();
    }
}
