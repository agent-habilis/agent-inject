//! The name and version that a tab sends to our own relays, by the rule of the
//! transport crate. The receiver does the same.

use habilis_network::iroh::{RelayConfig, RelayMode, RelayUrl};
use habilis_network_iroh_webrtc_transport::{
    ClientIdentity, set_client_identity, with_client_identity,
};
use js_sys::Reflect;
use wasm_bindgen::JsValue;

/// The relay mode of `relays`, with the identity of this tab on each relay of
/// ours. A browser that asks not to be tracked sends none.
pub(crate) fn relay_mode_of(relays: impl IntoIterator<Item = RelayUrl>) -> RelayMode {
    if !do_not_track()
        && let Ok(identity) = ClientIdentity::new("agent-inject", env!("CARGO_PKG_VERSION"))
    {
        set_client_identity(identity);
    }
    let configs = relays
        .into_iter()
        .map(|url| with_client_identity(RelayConfig::from(url)));
    RelayMode::Custom(configs.collect())
}

/// Whether the browser asks not to be tracked: the `DO_NOT_TRACK` of a page.
fn do_not_track() -> bool {
    let Ok(navigator) = Reflect::get(&js_sys::global(), &JsValue::from_str("navigator")) else {
        return false;
    };
    let setting = Reflect::get(&navigator, &JsValue::from_str("doNotTrack"));
    setting.is_ok_and(|value| value.as_string().as_deref() == Some("1"))
}
