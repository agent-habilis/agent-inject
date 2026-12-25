//! The name and version that a tab sends to our own relays, by the rule of the
//! transport crate. The receiver does the same.

use habilis_network::iroh::{RelayConfig, RelayMode, RelayUrl};
use habilis_network_iroh_webrtc_transport::{
    ClientIdentity, set_client_identity, with_client_identity,
};
use js_sys::Reflect;
use wasm_bindgen::JsValue;

/// The relay mode of `relays`, with the identity of this tab on each relay of
/// ours. A browser that asks not to be tracked sends none, also when an earlier
/// call of this tab registered one: the transport crate keeps it.
pub(crate) fn relay_mode_of(relays: impl IntoIterator<Item = RelayUrl>) -> RelayMode {
    let tracked = !do_not_track();
    if tracked && let Ok(identity) = ClientIdentity::new("agent-inject", env!("CARGO_PKG_VERSION"))
    {
        set_client_identity(identity);
    }
    let configs = relays.into_iter().map(|url| {
        let config = RelayConfig::from(url);
        if tracked {
            with_client_identity(config)
        } else {
            config
        }
    });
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

#[cfg(test)]
mod tests {
    use habilis_network::iroh::RelayUrl;
    use js_sys::Reflect;
    use wasm_bindgen::JsValue;
    use wasm_bindgen_test::wasm_bindgen_test as test;

    use super::relay_mode_of;

    #[test]
    fn do_not_track_turned_on_later_stops_the_identity() {
        let ours: RelayUrl = "https://nyc-relay1.agent-habilis.com/".parse().unwrap();
        let token = || {
            let map = relay_mode_of([ours.clone()]).relay_map();
            map.get(&ours).unwrap().auth_token.clone()
        };
        assert!(token().is_some());

        let navigator = Reflect::get(&js_sys::global(), &JsValue::from_str("navigator")).unwrap();
        let key = JsValue::from_str("doNotTrack");
        Reflect::set(&navigator, &key, &JsValue::from_str("1")).unwrap();
        let tracked = token();
        Reflect::delete_property(&navigator.into(), &key).unwrap();
        assert_eq!(tracked, None);
    }
}
