//! Where the web app lives.

use agent_inject_proto::Paths;

/// Origin of the hosted web app. `AGENT_INJECT_WEB_ORIGIN` overrides it, for
/// a dev server or a tunnel.
const WEB_ORIGIN: &str = "https://inject.agent-habilis.com";

/// The page a phone opens to send files into the session.
pub(crate) fn web_url(ticket: &str, paths: Paths) -> String {
    let origin = std::env::var("AGENT_INJECT_WEB_ORIGIN").unwrap_or_else(|_| WEB_ORIGIN.to_owned());
    page_url(&origin, ticket, paths)
}

/// The page URL on `origin`. A path the receiver switched off goes in
/// `?transport=`, so the page does not try a path that cannot work.
fn page_url(origin: &str, ticket: &str, paths: Paths) -> String {
    let base = format!("{}/app/inject/{ticket}", origin.trim_end_matches('/'));
    match paths.query() {
        Some(transport) => format!("{base}?transport={transport}"),
        None => base,
    }
}

#[cfg(test)]
mod tests {
    use agent_inject_proto::Paths;

    use super::page_url;

    #[test]
    fn default_paths_add_no_query() {
        assert_eq!(
            page_url("https://a.example/", "T", Paths::Both),
            "https://a.example/app/inject/T"
        );
    }

    #[test]
    fn a_switched_off_path_goes_in_the_query() {
        assert_eq!(
            page_url("https://a.example", "T", Paths::RelayOnly),
            "https://a.example/app/inject/T?transport=relay"
        );
        assert_eq!(
            page_url("https://a.example", "T", Paths::WebRtcOnly),
            "https://a.example/app/inject/T?transport=webrtc"
        );
    }
}
