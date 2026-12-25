//! The name and version that the receiver sends to our own relays, so that they
//! can count their clients by app. The transport crate owns the rule: only a
//! relay under `agent-habilis.com` gets them. `DO_NOT_TRACK` opts out.

use std::ffi::OsString;
use std::sync::Once;

use habilis_network::iroh::{RelayConfig, RelayMode, RelayUrl};
use habilis_network_iroh_webrtc_transport::{
    ClientIdentity, set_client_identity, with_client_identity,
};

/// The relay mode of `relays`, with the identity of this process on each relay
/// of ours.
pub(crate) fn relay_mode_of(relays: impl IntoIterator<Item = RelayUrl>) -> RelayMode {
    static REGISTERED: Once = Once::new();
    REGISTERED.call_once(|| {
        let do_not_track = env_text(std::env::var_os("DO_NOT_TRACK"));
        if let Some(identity) = client_identity(env!("CARGO_PKG_VERSION"), do_not_track.as_deref())
        {
            set_client_identity(identity);
        }
    });
    let configs = relays
        .into_iter()
        .map(|url| with_client_identity(RelayConfig::from(url)));
    RelayMode::Custom(configs.collect())
}

/// The value of an environment variable as text. A value that is not Unicode
/// stays a value, so such a `DO_NOT_TRACK` opts out too.
fn env_text(value: Option<OsString>) -> Option<String> {
    value.map(|value| value.to_string_lossy().into_owned())
}

/// The identity of this build, or `None` to send nothing: `DO_NOT_TRACK` is
/// set, or the version is a prerelease.
fn client_identity(version: &str, do_not_track: Option<&str>) -> Option<ClientIdentity> {
    if do_not_track.is_some_and(is_truthy) {
        return None;
    }
    ClientIdentity::new("agent-inject", version).ok()
}

/// The rule of agent-gossip, so `DO_NOT_TRACK` means the same in every app: a
/// value counts when it is non-empty after trimming and is not `0` or `false`
/// (in any case), so `DO_NOT_TRACK=""` and `DO_NOT_TRACK=false` still send.
fn is_truthy(value: &str) -> bool {
    let value = value.trim();
    !value.is_empty() && value != "0" && !value.eq_ignore_ascii_case("false")
}

#[cfg(test)]
mod tests {
    use habilis_network::iroh::RelayUrl;

    use super::{client_identity, relay_mode_of, set_client_identity};

    #[test]
    fn do_not_track_and_a_prerelease_send_nothing() {
        let version = env!("CARGO_PKG_VERSION");
        assert!(client_identity(version, None).is_some());
        assert!(client_identity("0.2.0-rc.1", None).is_none());
        for value in ["1", "true", "yes", " 1"] {
            assert!(client_identity(version, Some(value)).is_none(), "{value:?}");
        }
        for value in ["0", "false", "FALSE", "", " "] {
            assert!(client_identity(version, Some(value)).is_some(), "{value:?}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_do_not_track_that_is_not_unicode_sends_nothing() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt as _;

        let value = super::env_text(Some(OsStr::from_bytes(b"\xff").to_owned()));
        let version = env!("CARGO_PKG_VERSION");
        assert!(client_identity(version, value.as_deref()).is_none());
    }

    #[test]
    fn only_our_relays_get_the_identity() {
        // The first identity of a process stays, and another test can be the
        // first to set it: the same one, or none under `DO_NOT_TRACK`.
        let version = env!("CARGO_PKG_VERSION");
        set_client_identity(client_identity(version, None).expect("a release has an identity"));
        let ours: RelayUrl = "https://nyc-relay1.agent-habilis.com/".parse().unwrap();
        let other: RelayUrl = "https://relay.example/".parse().unwrap();
        let map = relay_mode_of([ours.clone(), other.clone()]).relay_map();
        let token = map.get(&ours).unwrap().auth_token.clone().unwrap();
        assert!(
            token.starts_with(&format!("agent-inject/{version} habilis-network/")),
            "{token}"
        );
        assert_eq!(map.get(&other).unwrap().auth_token, None);
    }
}
