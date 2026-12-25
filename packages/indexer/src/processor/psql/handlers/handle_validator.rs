use crate::entities::identity::Identity;
use crate::entities::validator::Validator;
use crate::processor::psql::{PSQLProcessor, ProcessorError};
use dashcore_rpc::dashcore::{ProTxHash, Txid};
use dashcore_rpc::json::ProTxInfo;
use dashcore_rpc::RpcApi;
use deadpool_postgres::Transaction;
use std::str::FromStr;

/// A ProTxHash for a Core RPC call, from the hex Core and Platform print.
///
/// dashcore-rpc sends a `ProTxHash` argument through serde, and the type serialises in its own
/// byte order, which is the printed one. `ProTxHash::from_hex` reads the wrapped hash's order
/// instead and would send the hash byte-reversed, so `protx info` answers "not found".
pub(crate) fn core_pro_tx_hash(hex: &str) -> Option<ProTxHash> {
    ProTxHash::from_str(hex).ok()
}

impl PSQLProcessor {
    // Core drops masternodes that have left the list, so their state is resolved from the
    // block the ProRegTx was mined in when the current list no longer has them
    pub(crate) fn get_pro_tx_info(&self, pro_tx_hash: &String) -> Option<ProTxInfo> {
        let hash = core_pro_tx_hash(pro_tx_hash)?;

        if let Ok(pro_tx_info) = self.dashcore_rpc.get_protx_info(&hash, None) {
            return Some(pro_tx_info);
        }

        let raw_tx = self
            .dashcore_rpc
            .get_raw_transaction_info(&Txid::from_hex(pro_tx_hash).ok()?, None)
            .ok()?;

        self.dashcore_rpc
            .get_protx_info(&hash, Some(&raw_tx.blockhash?))
            .ok()
    }

    pub async fn handle_validator(
        &self,
        validator: Validator,
        sql_transaction: &Transaction<'_>,
    ) -> Result<i32, ProcessorError> {
        let existing = self
            .dao
            .get_validator_by_pro_tx_hash(validator.pro_tx_hash.clone(), sql_transaction)
            .await?;

        match existing {
            None => {
                let id = self
                    .dao
                    .create_validator(validator.clone(), sql_transaction)
                    .await?;

                let pro_tx_hash = validator.pro_tx_hash.clone();

                self.dao
                    .create_identity(Identity::from(validator), None, sql_transaction)
                    .await?;

                // the voting and operator identities need the masternode keys, without them
                // only the owner identity is indexed rather than failing the whole block
                match self.get_pro_tx_info(&pro_tx_hash) {
                    Some(pro_tx_info) => {
                        for identity in
                            Identity::masternode_key_identities(&pro_tx_hash, &pro_tx_info.state)
                        {
                            self.dao
                                .create_identity(identity, None, sql_transaction)
                                .await?;
                        }
                    }
                    None => {
                        println!(
                            "Could not resolve ProTx info for {}, its voting and operator identities are not indexed",
                            &pro_tx_hash
                        );
                    }
                }

                Ok(id)
            }
            Some(existing) => Ok(existing.id.expect("Validator id must be set")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // What dashcore-rpc puts on the wire for `protx info` is the serde form of the hash, and
    // for `getrawtransaction` that of the Txid: both have to be the hex Core prints.
    #[test]
    fn a_pro_tx_hash_goes_to_core_in_the_order_core_prints_it() {
        let printed = "0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20";

        let hash = core_pro_tx_hash(printed).unwrap();
        assert_eq!(serde_json::to_value(hash).unwrap(), serde_json::json!(printed));

        let txid = Txid::from_hex(printed).unwrap();
        assert_eq!(serde_json::to_value(txid).unwrap(), serde_json::json!(printed));

        // the construction both handlers used before: byte-reversed on the wire
        let reversed = ProTxHash::from_hex(printed).unwrap();
        assert_eq!(
            serde_json::to_value(reversed).unwrap(),
            serde_json::json!("201f1e1d1c1b1a191817161514131211100f0e0d0c0b0a090807060504030201")
        );

        assert!(core_pro_tx_hash("not a hash").is_none());
    }
}
