//! What kind of mail a message is, for the icon in place of the initial: by the domain of who sent
//! it and by what it says. All of it is worked out here, nothing is asked outside.
//!
//! The list of domains is our own, written by hand. Domains of personal mail (`gmail.com`, `icloud.com`…) are
//! never here: whoever writes from them is a person.

use nido_domain::error::Result;
use nido_domain::model::MessageHeader;
use nido_domain::ports::MessageStore;

const KINDS: [(&str, &[&str]); 6] = [
    (
        "shopping",
        &[
            "abercrombie.com",
            "adidas.com",
            "adidas.es",
            "alcampo.es",
            "aliexpress.com",
            "amazon.co.uk",
            "amazon.com",
            "amazon.de",
            "amazon.es",
            "amazon.fr",
            "amazon.it",
            "asos.com",
            "bershka.com",
            "burgerking.es",
            "carrefour.es",
            "correos.com",
            "correos.es",
            "correosexpress.com",
            "decathlon.com",
            "decathlon.es",
            "deliveroo.com",
            "dhl.com",
            "dhl.es",
            "dominospizza.es",
            "doordash.com",
            "dpd.com",
            "ebay.com",
            "ebay.es",
            "elcorteingles.es",
            "etsy.com",
            "fedex.com",
            "fnac.es",
            "glovoapp.com",
            "gls-spain.es",
            "hm.com",
            "ikea.com",
            "ikea.es",
            "inpost.es",
            "just-eat.es",
            "leroymerlin.es",
            "lidl.es",
            "mango.com",
            "mcdonalds.com",
            "mcdonalds.es",
            "mediamarkt.es",
            "mercadona.es",
            "miravia.es",
            "mrw.es",
            "nacex.es",
            "nike.com",
            "opentable.com",
            "pccomponentes.com",
            "primor.eu",
            "pullandbear.com",
            "sephora.es",
            "seur.com",
            "shein.com",
            "shopify.com",
            "starbucks.com",
            "stradivarius.com",
            "target.com",
            "telepizza.com",
            "temu.com",
            "thefork.com",
            "thefork.es",
            "toogoodtogo.com",
            "ubereats.com",
            "uniqlo.com",
            "ups.com",
            "usps.com",
            "vinted.com",
            "vinted.es",
            "wallapop.com",
            "walmart.com",
            "zalando.es",
            "zara.com",
        ],
    ),
    (
        "money",
        &[
            "abanca.com",
            "adyen.com",
            "americanexpress.com",
            "bancosantander.es",
            "bankinter.com",
            "barclays.co.uk",
            "bbva.com",
            "bbva.es",
            "bizum.es",
            "caixabank.com",
            "caixabank.es",
            "cajamar.es",
            "chase.com",
            "citi.com",
            "cofidis.es",
            "evobanco.com",
            "hsbc.com",
            "ibercaja.es",
            "ing.es",
            "klarna.com",
            "kutxabank.es",
            "mastercard.com",
            "monzo.com",
            "myinvestor.es",
            "n26.com",
            "openbank.es",
            "paypal.com",
            "paypal.es",
            "revolut.com",
            "sabadell.com",
            "santander.com",
            "sequra.com",
            "stripe.com",
            "sumup.com",
            "traderepublic.com",
            "unicajabanco.es",
            "visa.com",
            "wellsfargo.com",
            "wise.com",
        ],
    ),
    (
        "travel",
        &[
            "airbnb.com",
            "airbnb.es",
            "aireuropa.com",
            "alsa.es",
            "avis.com",
            "avlo.com",
            "blablacar.es",
            "bolt.eu",
            "booking.com",
            "britishairways.com",
            "cabify.com",
            "delta.com",
            "dgt.es",
            "easyjet.com",
            "edreams.com",
            "edreams.es",
            "emtmadrid.es",
            "expedia.com",
            "flixbus.es",
            "hertz.com",
            "hilton.com",
            "hostelworld.com",
            "iberia.com",
            "iberia.es",
            "iryo.eu",
            "kayak.com",
            "logitravel.com",
            "lufthansa.com",
            "lyft.com",
            "marriott.com",
            "melia.com",
            "metromadrid.es",
            "nh-hotels.com",
            "ouigo.com",
            "renfe.com",
            "renfe.es",
            "rumbo.es",
            "ryanair.com",
            "skyscanner.net",
            "trainline.com",
            "trainline.eu",
            "tripadvisor.com",
            "tripadvisor.es",
            "uber.com",
            "united.com",
            "volotea.com",
            "vueling.com",
            "wizzair.com",
        ],
    ),
    (
        "leisure",
        &[
            "bandcamp.com",
            "blizzard.com",
            "deezer.com",
            "disneyplus.com",
            "ea.com",
            "epicgames.com",
            "filmin.es",
            "gog.com",
            "hbomax.com",
            "hulu.com",
            "instant-gaming.com",
            "max.com",
            "movistarplus.es",
            "netflix.com",
            "nintendo.com",
            "nintendo.net",
            "playstation.com",
            "primevideo.com",
            "riotgames.com",
            "roblox.com",
            "rockstargames.com",
            "soundcloud.com",
            "spotify.com",
            "steampowered.com",
            "tidal.com",
            "twitch.tv",
            "ubisoft.com",
            "vimeo.com",
            "xbox.com",
            "youtube.com",
        ],
    ),
    (
        "social",
        &[
            "bsky.app",
            "discord.com",
            "facebook.com",
            "facebookmail.com",
            "instagram.com",
            "linkedin.com",
            "meetup.com",
            "pinterest.com",
            "quora.com",
            "reddit.com",
            "redditmail.com",
            "snapchat.com",
            "strava.com",
            "telegram.org",
            "threads.net",
            "tiktok.com",
            "tumblr.com",
            "twitter.com",
            "whatsapp.com",
            "x.com",
        ],
    ),
    (
        "services",
        &[
            "abc.es",
            "adobe.com",
            "agenciatributaria.es",
            "agenciatributaria.gob.es",
            "anthropic.com",
            "apple.com",
            "atlassian.com",
            "atlassian.net",
            "bbc.co.uk",
            "bbc.com",
            "bitbucket.org",
            "box.com",
            "busuu.com",
            "canva.com",
            "cloudflare.com",
            "coursera.org",
            "digimobil.es",
            "digitalocean.com",
            "docker.com",
            "docusign.net",
            "domestika.org",
            "dropbox.com",
            "dropboxmail.com",
            "duolingo.com",
            "economist.com",
            "edx.org",
            "elconfidencial.com",
            "eldiario.es",
            "elmundo.es",
            "elpais.com",
            "endesa.es",
            "endesaclientes.com",
            "europa.eu",
            "evernote.com",
            "figma.com",
            "ft.com",
            "github.com",
            "gitlab.com",
            "gob.es",
            "google.com",
            "gov.uk",
            "heroku.com",
            "holaluz.com",
            "iberdrola.es",
            "jetbrains.com",
            "khanacademy.org",
            "lavanguardia.com",
            "lowi.es",
            "madrid.es",
            "marca.com",
            "masmovil.es",
            "medium.com",
            "microsoft.com",
            "movistar.es",
            "naturgy.com",
            "netlify.com",
            "notion.so",
            "npmjs.com",
            "nytimes.com",
            "o2online.es",
            "octopusenergy.es",
            "openai.com",
            "orange.es",
            "pepephone.com",
            "platzi.com",
            "repsol.com",
            "seg-social.es",
            "sentry.io",
            "simyo.es",
            "slack.com",
            "stackoverflow.email",
            "substack.com",
            "supabase.com",
            "telefonica.com",
            "theguardian.com",
            "totalenergies.es",
            "trello.com",
            "udacity.com",
            "udemy.com",
            "udemymail.com",
            "usa.gov",
            "vercel.com",
            "vodafone.es",
            "washingtonpost.com",
            "wetransfer.com",
            "wsj.com",
            "yoigo.com",
            "zoom.us",
        ],
    ),
];

/// Mail of people, not of companies. Exact.
const PERSONAL: [&str; 18] = [
    "aol.com",
    "fastmail.com",
    "gmail.com",
    "googlemail.com",
    "icloud.com",
    "mac.com",
    "mail.com",
    "me.com",
    "msn.com",
    "pm.me",
    "proton.me",
    "protonmail.com",
    "telefonica.net",
    "terra.es",
    "tuta.com",
    "wanadoo.es",
    "ya.com",
    "zoho.com",
];
/// The same, with an ending for each country: `hotmail.es`, `yahoo.co.uk`…
const PERSONAL_BRANDS: [&str; 5] = ["gmx", "hotmail", "live", "outlook", "yahoo"];

/// Words of the name before the `@` that say it is not a person who writes.
const AUTOMATIC: &[&str] = &[
    "account",
    "accounts",
    "admin",
    "alert",
    "alertas",
    "alerts",
    "atencion",
    "atencioncliente",
    "aviso",
    "avisos",
    "clientes",
    "comunicacion",
    "comunicaciones",
    "contact",
    "contacto",
    "donotreply",
    "email",
    "equipo",
    "hello",
    "help",
    "hola",
    "info",
    "informacion",
    "mail",
    "mailer",
    "marketing",
    "news",
    "newsletter",
    "newsletters",
    "noreply",
    "noresponder",
    "notificacion",
    "notificaciones",
    "notification",
    "notifications",
    "notify",
    "reply",
    "service",
    "soporte",
    "support",
    "team",
    "updates",
];

/// What each kind of mail talks about, in the languages of nido, as `words` leaves it. Whole words:
/// the ones that also mean something else go with another.
const TOPICS: [(&str, &[&str]); 7] = [
    (
        SECURITY,
        &[
            "codigo de verificacion",
            "codigo de seguridad",
            "codigo de acceso",
            "codigo de confirmacion",
            "codigo de un solo uso",
            "codigo de inicio de sesion",
            "tu codigo es",
            "su codigo es",
            "verifica tu",
            "verifique su",
            "verificar tu",
            "verificacion en dos pasos",
            "confirma tu correo",
            "confirma tu cuenta",
            "confirma tu direccion",
            "confirma tu email",
            "inicio de sesion",
            "inicios de sesion",
            "nuevo acceso",
            "nuevo dispositivo",
            "restablecer tu contrasena",
            "restablecer la contrasena",
            "restablece tu contrasena",
            "cambio de contrasena",
            "contrasena",
            "alerta de seguridad",
            "aviso de seguridad",
            "actividad sospechosa",
            "verification code",
            "security code",
            "login code",
            "access code",
            "confirmation code",
            "one time code",
            "one time password",
            "passcode",
            "your code is",
            "verify your",
            "confirm your email",
            "confirm your account",
            "two factor",
            "two step verification",
            "sign in",
            "new login",
            "new sign in",
            "new device",
            "reset your password",
            "password",
            "security alert",
            "suspicious activity",
        ],
    ),
    (
        "money",
        &[
            "banco",
            "bancaria",
            "bancario",
            "cuenta corriente",
            "transferencia",
            "transferencias",
            "bizum",
            "iban",
            "tarjeta de credito",
            "tarjeta de debito",
            "recibo",
            "recibos",
            "factura",
            "facturas",
            "nomina",
            "hipoteca",
            "prestamo",
            "inversion",
            "inversiones",
            "invertir",
            "etf",
            "etfs",
            "fondo indexado",
            "fondos indexados",
            "fondos de inversion",
            "acciones",
            "bolsa",
            "dividendo",
            "dividendos",
            "cartera",
            "broker",
            "criptomonedas",
            "bitcoin",
            "domiciliacion",
            "extracto",
            "seguro",
            "poliza",
            "bank",
            "bank account",
            "bank transfer",
            "wire transfer",
            "credit card",
            "debit card",
            "invoice",
            "invoices",
            "receipt",
            "statement",
            "payment",
            "payments",
            "pago",
            "pagos",
            "mortgage",
            "loan",
            "investment",
            "investments",
            "investing",
            "index fund",
            "index funds",
            "stocks",
            "dividend",
            "dividends",
            "portfolio",
            "crypto",
            "interest rate",
            "insurance",
            "payroll",
        ],
    ),
    (
        "travel",
        &[
            "vuelo",
            "vuelos",
            "hotel",
            "hoteles",
            "reserva de hotel",
            "tarjeta de embarque",
            "equipaje",
            "aeropuerto",
            "billete",
            "billetes",
            "tren",
            "trenes",
            "viaje",
            "viajes",
            "viajar",
            "alojamiento",
            "itinerario",
            "check in",
            "alquiler de coche",
            "tu trayecto",
            "flight",
            "flights",
            "hotels",
            "boarding pass",
            "baggage",
            "luggage",
            "airport",
            "train",
            "trip",
            "trips",
            "travel",
            "itinerary",
            "car rental",
            "your ride",
        ],
    ),
    (
        "shopping",
        &[
            "pedido",
            "pedidos",
            "envio",
            "envios",
            "paquete",
            "repartidor",
            "entrega",
            "devolucion",
            "devoluciones",
            "compra",
            "compras",
            "comprar",
            "carrito",
            "descuento",
            "descuentos",
            "rebajas",
            "oferta",
            "ofertas",
            "cupon",
            "codigo promocional",
            "codigo de descuento",
            "tienda",
            "seguimiento del pedido",
            "order",
            "orders",
            "shipped",
            "shipping",
            "delivery",
            "delivered",
            "parcel",
            "tracking number",
            "refund",
            "purchase",
            "cart",
            "discount",
            "sale",
            "coupon",
            "promo code",
            "shop",
            "store",
        ],
    ),
    (
        "leisure",
        &[
            "entradas",
            "concierto",
            "conciertos",
            "festival",
            "pelicula",
            "peliculas",
            "serie",
            "series",
            "estreno",
            "cine",
            "teatro",
            "videojuego",
            "videojuegos",
            "juego",
            "juegos",
            "musica",
            "podcast",
            "podcasts",
            "episodio",
            "playlist",
            "gimnasio",
            "entreno",
            "partido",
            "museo",
            "restaurante",
            "concert",
            "concerts",
            "movie",
            "movies",
            "film",
            "films",
            "episode",
            "game",
            "games",
            "gaming",
            "music",
            "theatre",
            "theater",
            "museum",
            "workout",
            "gym",
            "restaurant",
        ],
    ),
    (
        "social",
        &[
            "te ha enviado un mensaje",
            "nuevo mensaje",
            "nuevo seguidor",
            "nuevos seguidores",
            "seguidores",
            "te ha mencionado",
            "ha comentado",
            "ha publicado",
            "solicitud de amistad",
            "invitacion a conectar",
            "tu perfil",
            "le gusta tu",
            "sent you a message",
            "new message",
            "new follower",
            "new followers",
            "followers",
            "mentioned you",
            "commented on",
            "friend request",
            "invitation to connect",
            "your profile",
            "your post",
            "liked your",
        ],
    ),
    (
        "services",
        &[
            "suscripcion",
            "tu plan",
            "tu cuenta",
            "su cuenta",
            "renovacion",
            "contrato",
            "tarifa",
            "consumo",
            "incidencia",
            "ticket de soporte",
            "cita previa",
            "cita medica",
            "matricula",
            "curso",
            "cursos",
            "universidad",
            "webinar",
            "formacion",
            "terminos y condiciones",
            "politica de privacidad",
            "actualizacion",
            "boletin",
            "subscription",
            "your plan",
            "your account",
            "renewal",
            "contract",
            "support ticket",
            "appointment",
            "course",
            "courses",
            "university",
            "terms of service",
            "privacy policy",
            "newsletter",
            "release",
        ],
    ),
];

const SECURITY: &str = "security";

/// How much of a message is read for it, in characters. What it is about comes first; the end is
/// small print, the same for every kind.
const READ: usize = 3000;
/// A word in the subject is enough by itself; in the text it takes two different ones.
const IN_SUBJECT: usize = 2;

/// The kind of a message, for the icon of who sent it: a code or a sign-in, the domain if it is a
/// known one, or what it talks about. Nothing if a person writes, or if the mail server did not
/// confirm the sender.
///
/// shortcut: confirmed only means that it comes from the domain it says. Mail about money from any
/// domain has the icon of money, also when it is a lie.
pub fn kind(store: &impl MessageStore, h: &MessageHeader) -> Result<Option<&'static str>> {
    let from = h.from.as_ref().filter(|_| h.verified);
    let Some((name, domain)) = from.and_then(|a| a.email.rsplit_once('@')) else {
        return Ok(None);
    };
    let domain = domain.to_ascii_lowercase();
    let brand = domain.split('.').next().unwrap_or("");
    if PERSONAL.contains(&&*domain) || PERSONAL_BRANDS.contains(&brand) {
        return Ok(None);
    }
    let subject = words(h.subject.as_deref().unwrap_or(""));
    if hits(&subject, TOPICS[0].1) > 0 {
        return Ok(Some(SECURITY));
    }
    if let Some((kind, _)) = KINDS.iter().find(|(_, domains)| confirmed_from(h, domains)) {
        return Ok(Some(kind));
    }
    let text = match store.body_start(&h.key, READ)? {
        Some(text) => words(&text),
        None => words(h.snippet.as_deref().unwrap_or("")),
    };
    // The first of the ones that tie.
    let (points, topic) = TOPICS.iter().rev().fold((0, None), |best, (kind, list)| {
        let points = hits(&subject, list) * IN_SUBJECT + hits(&text, list);
        if points >= best.0 {
            (points, Some(*kind))
        } else {
            best
        }
    });
    if points >= 2 {
        return Ok(topic);
    }
    Ok((hits(&words(name), AUTOMATIC) > 0).then_some("services"))
}

/// How many of `list` are in `text`, which comes from `words`.
fn hits(text: &str, list: &[&str]) -> usize {
    list.iter()
        .filter(|w| {
            text.match_indices(**w)
                .any(|(at, w)| text[..at].ends_with(' ') && text[at + w.len()..].starts_with(' '))
        })
        .count()
}

/// The words of `text` in lower case and without accents, each between two spaces.
fn words(text: &str) -> String {
    let mut out = String::from(" ");
    for c in text.chars().flat_map(char::to_lowercase) {
        let c = match c {
            'á' | 'à' => 'a',
            'é' | 'è' => 'e',
            'í' | 'ï' => 'i',
            'ó' | 'ò' => 'o',
            'ú' | 'ü' => 'u',
            'ñ' => 'n',
            // The accent on its own, after its letter.
            '\u{300}'..='\u{36f}' => continue,
            c => c,
        };
        if c.is_alphanumeric() {
            out.push(c);
        } else if !out.ends_with(' ') {
            out.push(' ');
        }
    }
    if !out.ends_with(' ') {
        out.push(' ');
    }
    out
}

/// Whether a message comes from one of `domains`, or from a subdomain, and the mail server
/// confirmed it.
pub(crate) fn confirmed_from(h: &MessageHeader, domains: &[&str]) -> bool {
    let from = h.from.as_ref().filter(|_| h.verified);
    let Some((_, domain)) = from.and_then(|a| a.email.rsplit_once('@')) else {
        return false;
    };
    let domain = domain.to_ascii_lowercase();
    domains.iter().any(|d| {
        domain
            .strip_suffix(d)
            .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{Local, header, text};
    use nido_domain::model::Address;
    use std::collections::HashSet;

    #[test]
    fn only_a_confirmed_sender_of_a_known_domain_has_a_kind() {
        let of = |email: &str, verified: bool| {
            let mut h = header("m1");
            h.from = Some(Address {
                name: None,
                email: email.into(),
            });
            h.verified = verified;
            kind(&Local::default(), &h).unwrap()
        };
        assert_eq!(of("a@bbva.es", true), Some("money"));
        assert_eq!(of("a@avisos.BBVA.es", true), Some("money"));
        assert_eq!(of("a@bbva.es", false), None);
        for other in [
            "a@notbbva.es",
            "a@bbva.es.evil.example",
            "a@gmail.com",
            "bbva.es",
        ] {
            assert_eq!(of(other, true), None, "{other}");
        }
    }

    #[test]
    fn the_rest_is_told_by_what_it_says() {
        let of = |email: &str, subject: &str, body: &str| {
            let store = Local::default();
            let mut h = header("m1");
            h.from = Some(Address {
                name: None,
                email: email.into(),
            });
            h.verified = true;
            h.subject = Some(subject.into());
            let kept = (text(body), vec![]);
            store.bodies.lock().unwrap().insert("m1".into(), kept);
            kind(&store, &h).unwrap()
        };
        let any = "ana@empresa.example";
        for (subject, body, expected) in [
            ("Novedades", "Tu ETF y tus Inversiones", Some("money")),
            ("Su factura", "", Some("money")),
            ("Tu CÓDIGO de verificación", "123456", Some("security")),
            (
                "Hola",
                "Your verification code. Reset your password",
                Some("security"),
            ),
            ("Tu pedido ha salido", "Llega el lunes", Some("shopping")),
            // One word in the text is not enough, nor is a piece of another word.
            ("Hola", "Quedamos en el banco del parque", None),
            ("Hola", "bancos etfx", None),
            ("", "", None),
        ] {
            assert_eq!(of(any, subject, body), expected, "{subject}");
        }
        // A code from a known domain is a code; the rest of its mail is what the domain is.
        assert_eq!(of("a@bbva.es", "Código de seguridad", ""), Some("security"));
        assert_eq!(of("a@bbva.es", "Tu viaje en tren", ""), Some("money"));
        // Not a person, and nothing else known.
        assert_eq!(of("no-reply@empresa.example", "Hola", ""), Some("services"));
        assert_eq!(of("info.es@empresa.example", "Hola", ""), Some("services"));
        for person in ["ana@gmail.com", "info@hotmail.es", "ana@yahoo.co.uk"] {
            assert_eq!(of(person, "Tu factura del banco", "ETF"), None, "{person}");
        }
    }

    #[test]
    fn the_topics_are_written_as_the_words_are_compared() {
        let topics = TOPICS.iter().flat_map(|(_, list)| list.iter());
        for w in topics.chain(AUTOMATIC) {
            assert_eq!(words(w), format!(" {w} "));
        }
    }

    #[test]
    fn no_domain_is_there_twice_nor_is_one_of_personal_mail() {
        let mut seen = HashSet::new();
        for domain in KINDS.iter().flat_map(|(_, d)| d.iter()) {
            assert!(seen.insert(domain), "{domain}");
            assert_eq!(*domain, domain.to_ascii_lowercase());
        }
        for brand in PERSONAL_BRANDS {
            assert!(!seen.contains(&&*format!("{brand}.com")));
        }
        for personal in PERSONAL {
            assert!(!seen.contains(&personal));
        }
    }
}
