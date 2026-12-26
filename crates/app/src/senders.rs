//! What kind of sender a domain is, for the icon in place of the initial.
//!
//! The list is our own, written by hand. Domains of personal mail (`gmail.com`, `icloud.com`…) are
//! never here: whoever writes from them is a person.

use nido_domain::model::MessageHeader;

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

/// The kind of who sent it, or nothing if the domain is not one we know or the mail server did not
/// confirm it: an icon gives trust, and anyone can write a false sender.
pub fn kind(h: &MessageHeader) -> Option<&'static str> {
    KINDS
        .iter()
        .find(|(_, domains)| confirmed_from(h, domains))
        .map(|(kind, _)| *kind)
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
