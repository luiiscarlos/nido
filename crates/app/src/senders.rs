//! What kind of sender a domain is, for the icon in place of the initial.
//!
//! The list is our own, written by hand. Domains of personal mail (`gmail.com`, `icloud.com`…) are
//! never here: whoever writes from them is a person.

use nido_domain::model::MessageHeader;

const KINDS: [(&str, &[&str]); 17] = [
    (
        "shop",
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
            "carrefour.es",
            "decathlon.com",
            "decathlon.es",
            "ebay.com",
            "ebay.es",
            "elcorteingles.es",
            "etsy.com",
            "fnac.es",
            "hm.com",
            "ikea.com",
            "ikea.es",
            "leroymerlin.es",
            "lidl.es",
            "mango.com",
            "mediamarkt.es",
            "mercadona.es",
            "miravia.es",
            "nike.com",
            "pccomponentes.com",
            "primor.eu",
            "pullandbear.com",
            "sephora.es",
            "shein.com",
            "shopify.com",
            "stradivarius.com",
            "target.com",
            "temu.com",
            "uniqlo.com",
            "vinted.com",
            "vinted.es",
            "wallapop.com",
            "walmart.com",
            "zalando.es",
            "zara.com",
        ],
    ),
    (
        "music",
        &[
            "bandcamp.com",
            "deezer.com",
            "soundcloud.com",
            "spotify.com",
            "tidal.com",
        ],
    ),
    (
        "video",
        &[
            "disneyplus.com",
            "filmin.es",
            "hbomax.com",
            "hulu.com",
            "max.com",
            "movistarplus.es",
            "netflix.com",
            "primevideo.com",
            "twitch.tv",
            "vimeo.com",
            "youtube.com",
        ],
    ),
    (
        "bank",
        &[
            "abanca.com",
            "bancosantander.es",
            "bankinter.com",
            "barclays.co.uk",
            "bbva.com",
            "bbva.es",
            "caixabank.com",
            "caixabank.es",
            "chase.com",
            "citi.com",
            "cajamar.es",
            "evobanco.com",
            "hsbc.com",
            "ibercaja.es",
            "ing.es",
            "kutxabank.es",
            "monzo.com",
            "myinvestor.es",
            "n26.com",
            "openbank.es",
            "revolut.com",
            "sabadell.com",
            "santander.com",
            "traderepublic.com",
            "unicajabanco.es",
            "wellsfargo.com",
            "wise.com",
        ],
    ),
    (
        "payment",
        &[
            "adyen.com",
            "americanexpress.com",
            "bizum.es",
            "cofidis.es",
            "klarna.com",
            "mastercard.com",
            "paypal.com",
            "paypal.es",
            "sequra.com",
            "stripe.com",
            "sumup.com",
            "visa.com",
        ],
    ),
    (
        "travel",
        &[
            "aireuropa.com",
            "airbnb.com",
            "airbnb.es",
            "avis.com",
            "booking.com",
            "britishairways.com",
            "delta.com",
            "easyjet.com",
            "edreams.com",
            "edreams.es",
            "expedia.com",
            "hertz.com",
            "hilton.com",
            "hostelworld.com",
            "iberia.com",
            "iberia.es",
            "kayak.com",
            "logitravel.com",
            "lufthansa.com",
            "marriott.com",
            "melia.com",
            "nh-hotels.com",
            "rumbo.es",
            "ryanair.com",
            "skyscanner.net",
            "tripadvisor.com",
            "tripadvisor.es",
            "united.com",
            "volotea.com",
            "vueling.com",
            "wizzair.com",
        ],
    ),
    (
        "transport",
        &[
            "alsa.es",
            "avlo.com",
            "blablacar.es",
            "bolt.eu",
            "cabify.com",
            "dgt.es",
            "emtmadrid.es",
            "flixbus.es",
            "iryo.eu",
            "lyft.com",
            "metromadrid.es",
            "ouigo.com",
            "renfe.com",
            "renfe.es",
            "trainline.com",
            "trainline.eu",
            "uber.com",
        ],
    ),
    (
        "delivery",
        &[
            "correos.com",
            "correos.es",
            "correosexpress.com",
            "dhl.com",
            "dhl.es",
            "dpd.com",
            "fedex.com",
            "gls-spain.es",
            "inpost.es",
            "mrw.es",
            "nacex.es",
            "seur.com",
            "ups.com",
            "usps.com",
        ],
    ),
    (
        "food",
        &[
            "burgerking.es",
            "deliveroo.com",
            "doordash.com",
            "dominospizza.es",
            "glovoapp.com",
            "just-eat.es",
            "mcdonalds.com",
            "mcdonalds.es",
            "opentable.com",
            "starbucks.com",
            "telepizza.com",
            "thefork.com",
            "thefork.es",
            "toogoodtogo.com",
            "ubereats.com",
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
        "code",
        &[
            "atlassian.com",
            "atlassian.net",
            "bitbucket.org",
            "cloudflare.com",
            "digitalocean.com",
            "docker.com",
            "figma.com",
            "github.com",
            "gitlab.com",
            "heroku.com",
            "jetbrains.com",
            "netlify.com",
            "npmjs.com",
            "sentry.io",
            "stackoverflow.email",
            "supabase.com",
            "vercel.com",
        ],
    ),
    (
        "cloud",
        &[
            "adobe.com",
            "anthropic.com",
            "apple.com",
            "box.com",
            "canva.com",
            "docusign.net",
            "dropbox.com",
            "dropboxmail.com",
            "evernote.com",
            "google.com",
            "microsoft.com",
            "notion.so",
            "openai.com",
            "slack.com",
            "trello.com",
            "wetransfer.com",
            "zoom.us",
        ],
    ),
    (
        "games",
        &[
            "blizzard.com",
            "ea.com",
            "epicgames.com",
            "gog.com",
            "instant-gaming.com",
            "nintendo.com",
            "nintendo.net",
            "playstation.com",
            "riotgames.com",
            "roblox.com",
            "rockstargames.com",
            "steampowered.com",
            "ubisoft.com",
            "xbox.com",
        ],
    ),
    (
        "news",
        &[
            "abc.es",
            "bbc.com",
            "bbc.co.uk",
            "economist.com",
            "eldiario.es",
            "elconfidencial.com",
            "elmundo.es",
            "elpais.com",
            "ft.com",
            "lavanguardia.com",
            "marca.com",
            "medium.com",
            "nytimes.com",
            "substack.com",
            "theguardian.com",
            "washingtonpost.com",
            "wsj.com",
        ],
    ),
    (
        "public",
        &[
            "agenciatributaria.es",
            "agenciatributaria.gob.es",
            "gob.es",
            "gov.uk",
            "europa.eu",
            "madrid.es",
            "seg-social.es",
            "usa.gov",
        ],
    ),
    (
        "utility",
        &[
            "digimobil.es",
            "endesa.es",
            "endesaclientes.com",
            "holaluz.com",
            "iberdrola.es",
            "lowi.es",
            "masmovil.es",
            "movistar.es",
            "naturgy.com",
            "octopusenergy.es",
            "orange.es",
            "o2online.es",
            "pepephone.com",
            "repsol.com",
            "simyo.es",
            "telefonica.com",
            "totalenergies.es",
            "vodafone.es",
            "yoigo.com",
        ],
    ),
    (
        "learning",
        &[
            "busuu.com",
            "coursera.org",
            "domestika.org",
            "duolingo.com",
            "edx.org",
            "khanacademy.org",
            "platzi.com",
            "udacity.com",
            "udemy.com",
            "udemymail.com",
        ],
    ),
];

/// The kind of who sent it, or nothing if the domain is not one we know or the mail server did not
/// confirm it: an icon gives trust, and anyone can write a false sender.
pub fn kind(h: &MessageHeader) -> Option<&'static str> {
    if !h.verified {
        return None;
    }
    let (_, domain) = h.from.as_ref()?.email.rsplit_once('@')?;
    let domain = domain.to_ascii_lowercase();
    let known = |d: &str| {
        domain
            .strip_suffix(d)
            .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
    };
    KINDS
        .iter()
        .find(|(_, domains)| domains.iter().any(|d| known(d)))
        .map(|(kind, _)| *kind)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::header;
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
            kind(&h)
        };
        assert_eq!(of("a@bbva.es", true), Some("bank"));
        assert_eq!(of("a@avisos.BBVA.es", true), Some("bank"));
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
    fn no_domain_is_there_twice_nor_is_one_of_personal_mail() {
        let mut seen = HashSet::new();
        for domain in KINDS.iter().flat_map(|(_, d)| d.iter()) {
            assert!(seen.insert(domain), "{domain}");
            assert_eq!(*domain, domain.to_ascii_lowercase());
        }
        for personal in [
            "gmail.com",
            "icloud.com",
            "outlook.com",
            "hotmail.com",
            "yahoo.com",
        ] {
            assert!(!seen.contains(&personal));
        }
    }
}
