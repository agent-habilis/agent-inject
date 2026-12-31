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

/// The page URL on `origin`. The ticket is the permission to send, so it goes
/// after the `#`: a browser sends that part to no server. `ticket=` tells it
/// from the bare code of a session that starts on the page. A path the
/// receiver switched off goes in `?transport=`, so the page does not try a
/// path that cannot work.
fn page_url(origin: &str, ticket: &str, paths: Paths) -> String {
    let page = format!("{}/app/inject", origin.trim_end_matches('/'));
    match paths.query() {
        Some(transport) => format!("{page}?transport={transport}#ticket={ticket}"),
        None => format!("{page}#ticket={ticket}"),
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
            "https://a.example/app/inject#ticket=T"
        );
    }

    #[test]
    fn a_switched_off_path_goes_in_the_query() {
        assert_eq!(
            page_url("https://a.example", "T", Paths::RelayOnly),
            "https://a.example/app/inject?transport=relay#ticket=T"
        );
        assert_eq!(
            page_url("https://a.example", "T", Paths::WebRtcOnly),
            "https://a.example/app/inject?transport=webrtc#ticket=T"
        );
    }
}
