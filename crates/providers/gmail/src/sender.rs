//! Whether Gmail confirmed who sent a message.

/// `results`: the first `Authentication-Results` header, which is the one that Gmail adds on top;
/// the ones below come with the message and may be made up. `true` only if it says that DMARC
/// passes for the domain of `from`.
pub(crate) fn verified(results: &str, from: &str) -> bool {
    // Inside quotes the sender can write anything, even another result. No honest one needs them.
    if results.contains(['"', '\\']) {
        return false;
    }
    let Some((_, domain)) = from.rsplit_once('@') else {
        return false;
    };
    // Nor a comment cut in two by a `;`: Gmail repeats in one the address that the sender gave.
    let whole = |p: &str| p.matches('(').count() == p.matches(')').count();
    if !results.split(';').all(whole) {
        return false;
    }
    let mut parts = results.split(';').map(str::trim);
    if parts.next() != Some("mx.google.com") {
        return false;
    }
    let mut dmarc = parts.filter(|p| {
        p.get(..6)
            .is_some_and(|start| start.eq_ignore_ascii_case("dmarc="))
    });
    // Two would mean that one of them is not Gmail's.
    let (Some(result), None) = (dmarc.next(), dmarc.next()) else {
        return false;
    };
    let mut words = result.split_whitespace();
    let passes = words
        .next()
        .is_some_and(|w| w.eq_ignore_ascii_case("dmarc=pass"));
    let domains: Vec<_> = words
        .filter_map(|w| w.strip_prefix("header.from="))
        .collect();
    passes && matches!(domains[..], [one] if one.eq_ignore_ascii_case(domain))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_what_gmail_confirms_for_that_very_domain() {
        let real = "mx.google.com; dkim=pass header.i=@bank.example header.s=k; spf=pass (google.com: domain of a@bank.example designates 1.2.3.4 as permitted sender) smtp.mailfrom=a@bank.example; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=bank.example";
        assert!(verified(real, "a@bank.example"));
        assert!(verified(real, "a@BANK.example"));
        assert!(!verified(real, "a@mail.bank.example"));
        assert!(!verified(real, "a@other.example"));
        assert!(!verified(real, "nobody"));
        for false_one in [
            "",
            "mx.google.com; spf=pass smtp.mailfrom=a@bank.example",
            "mx.google.com; dmarc=fail (p=NONE) header.from=bank.example",
            "mx.google.com; dmarc=pass",
            "mx.evil.example; dmarc=pass header.from=bank.example",
            "mx.google.com.evil.example; dmarc=pass header.from=bank.example",
            "mx.google.com; spf=pass smtp.mailfrom=\"x; dmarc=pass header.from=bank.example\"@evil.example",
            "mx.google.com; dmarc=pass header.from=bank.example; dmarc=fail header.from=evil.example",
            "mx.google.com; spf=pass (google.com: domain of x; dmarc=pass header.from=bank.example ; y@evil.example designates 1.2.3.4) smtp.mailfrom=y@evil.example",
            "mx.google.com; dmarc=pass header.from=evil.example header.from=bank.example",
        ] {
            assert!(!verified(false_one, "a@bank.example"), "{false_one}");
        }
    }
}
