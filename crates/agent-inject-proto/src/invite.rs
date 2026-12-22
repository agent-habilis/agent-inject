//! The invite: a session that starts in the browser.
//!
//! A [ticket](crate::ticket) names a receiver that runs already. An invite
//! comes first: the page makes one, the user hands it to an agent, and the
//! receiver the agent opens takes its identity from it. The page derives the
//! same identity, so it knows whom to dial with no server between them.

use anyhow::{Context, Result, bail};
use habilis_network_protocol::iroh_base::{EndpointAddr, RelayUrl, SecretKey};
use sha2::{Digest, Sha256};

use crate::framing::SECRET_LEN;
use crate::lookup::{LookupOpts, RelayChoice};
use crate::ticket::InjectTicket;
use crate::token::{self, TokenType};

/// Bytes of the seed, the whole payload of an invite.
pub const SEED_LEN: usize = 32;

/// What the seed is hashed with, one label per value derived. Wire format.
const KEY_LABEL: &[u8] = b"agent-inject invite v1 receiver key";
const SECRET_LABEL: &[u8] = b"agent-inject invite v1 upload secret";

/// A decoded invite. Whoever holds one can be the receiver of its session, or
/// send into it, so it is as private as the files.
#[derive(Clone, PartialEq, Eq)]
pub struct InjectInvite {
    seed: [u8; SEED_LEN],
}

impl std::fmt::Debug for InjectInvite {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("InjectInvite")
            .finish_non_exhaustive()
    }
}

impl InjectInvite {
    /// An invite from `seed`, which must be random.
    #[must_use]
    pub fn from_seed(seed: [u8; SEED_LEN]) -> Self {
        Self { seed }
    }

    /// Encode as a token (`type = inject invite`).
    #[must_use]
    pub fn encode(&self) -> String {
        token::encode(TokenType::InjectInvite, &self.seed)
    }

    /// Decode an invite. Trailing bytes are ignored, as in a ticket.
    ///
    /// # Errors
    /// Not a valid token, the wrong token type, or a short payload.
    pub fn decode(invite: &str) -> Result<Self> {
        let (token_type, payload) = token::decode(invite.trim())?;
        if token_type != TokenType::InjectInvite {
            bail!("not an inject code (got a {token_type:?} token)");
        }
        let seed = payload.first_chunk().context("inject code too short")?;
        Ok(Self { seed: *seed })
    }

    /// The receiver's key.
    #[must_use]
    pub fn key(&self) -> SecretKey {
        SecretKey::from_bytes(&self.derive(KEY_LABEL))
    }

    /// The secret every upload carries.
    #[must_use]
    pub fn secret(&self) -> [u8; SECRET_LEN] {
        self.derive(SECRET_LABEL)
    }

    /// The ticket of the receiver, for the page to dial. Which of the default
    /// relays the receiver homes on is not known yet, so it names all of
    /// `relays`.
    #[must_use]
    pub fn ticket(&self, relays: impl IntoIterator<Item = RelayUrl>) -> InjectTicket {
        let addr = relays
            .into_iter()
            .fold(EndpointAddr::new(self.key().public()), |addr, relay| {
                addr.with_relay_url(relay)
            });
        InjectTicket {
            addr,
            secret: self.secret(),
            lookups: LookupOpts {
                mdns: false,
                dht: false,
                relay: RelayChoice::Pinned,
            },
        }
    }

    fn derive(&self, label: &[u8]) -> [u8; 32] {
        Sha256::new()
            .chain_update(label)
            .chain_update(self.seed)
            .finalize()
            .into()
    }
}

#[cfg(test)]
mod tests {
    use super::InjectInvite;
    use crate::token::{self, TokenType};

    #[test]
    fn round_trips() {
        let invite = InjectInvite::from_seed([9; 32]);
        let code = format!(" {}\n", invite.encode());
        assert_eq!(InjectInvite::decode(&code).unwrap(), invite);
    }

    #[test]
    fn both_ends_derive_one_identity() {
        let invite = InjectInvite::from_seed([9; 32]);
        let relays = ["https://a.example/", "https://b.example/"];
        let ticket = invite.ticket(relays.map(|url| url.parse().unwrap()));
        assert_eq!(ticket.addr.id, invite.key().public());
        assert_eq!(ticket.addr.relay_urls().count(), 2);
        assert_eq!(ticket.secret, invite.secret());
        assert_ne!(invite.key().to_bytes(), invite.secret());
    }

    /// Golden: a page and a binary of different ages must derive the same.
    #[test]
    fn derivation_is_pinned() {
        let invite = InjectInvite::from_seed([9; 32]);
        assert_eq!(
            (
                invite.key().to_bytes()[..4].to_vec(),
                invite.secret()[..4].to_vec()
            ),
            (vec![146, 75, 50, 244], vec![23, 135, 82, 5])
        );
    }

    #[test]
    fn rejects_a_ticket_and_a_short_seed() {
        let ticket = token::encode(TokenType::Inject, &[9; 32]);
        assert!(InjectInvite::decode(&ticket).is_err());
        let short = token::encode(TokenType::InjectInvite, &[9; 31]);
        assert!(InjectInvite::decode(&short).is_err());
    }
}
