use dpp::state_transition::split_form::{
    DecodedStateTransition, RawStateTransition, SplitStateTransition, ENVELOPE_MARKER,
};
use dpp::state_transition::state_transition_factory::StateTransitionFactory;
use dpp::state_transition::StateTransition;
use dpp::version::PlatformVersion;
use dpp::ProtocolError;

// A transaction in split form (protocol version 16) is an envelope with the signed fields of
// the state transition and the hash of a witness that travels beside the block
pub fn is_split_form(transaction: &[u8]) -> bool {
    transaction.first() == Some(&ENVELOPE_MARKER)
}

pub struct StateTransitionDecoder {
    st_factory: StateTransitionFactory,
}

impl StateTransitionDecoder {
    pub async fn decode(&self, data: Vec<u8>) -> Result<StateTransition, ProtocolError> {
        let array = data.as_slice();

        let result = self.st_factory.create_from_buffer(array);

        return result;
    }

    // Decodes a transaction of a block in either form. A split form transaction is put back
    // together with its witness, which is checked against the hash the transaction commits to.
    // Without the witness (the node has pruned it) the state transition still decodes, with
    // empty signatures and proofs, as everything else is in the signed part
    pub async fn decode_transaction(
        &self,
        transaction: Vec<u8>,
        witness: Option<Vec<u8>>,
        platform_version: &PlatformVersion,
    ) -> Result<StateTransition, ProtocolError> {
        if !is_split_form(&transaction) {
            return self.decode(transaction).await;
        }

        let raw_state_transition = RawStateTransition {
            transaction,
            witness,
        };

        match raw_state_transition.decode(None, platform_version)? {
            DecodedStateTransition::Legacy(state_transition) => Ok(state_transition),
            DecodedStateTransition::Split(SplitStateTransition::V0(split)) => Ok(split.transition),
        }
    }

    pub fn new() -> StateTransitionDecoder {
        let st_factory = StateTransitionFactory {};

        return StateTransitionDecoder { st_factory };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    use dpp::serialization::PlatformSerializable;
    use std::collections::BTreeSet;

    // Transactions of a Platform 5.2.0-dev.1 devnet (protocol version 16), one per state
    // transition type and outcome, nine of them in split form with the witness Tenderdash
    // served for each. The chain had no masternode vote
    #[tokio::test]
    async fn protocol_16_samples_decode_in_both_forms() {
        let samples: serde_json::Value = serde_json::from_str(include_str!(
            "../../tests/fixtures/platform-5.2.0-dev.1-samples.json"
        ))
        .unwrap();

        let platform_version = PlatformVersion::get(16).unwrap();
        let decoder = StateTransitionDecoder::new();

        let mut failures: Vec<String> = vec![];
        let mut types = BTreeSet::new();
        let mut split_form_count = 0;

        for sample in samples.as_array().unwrap() {
            let at = format!("block {} tx {}", sample["height"], sample["index"]);

            let transaction = STANDARD.decode(sample["txBase64"].as_str().unwrap()).unwrap();

            assert_eq!(
                sha256::digest(transaction.as_slice()).to_uppercase(),
                sample["txSha256"]
            );
            assert_eq!(
                u64::from(transaction[0]),
                sample["firstByte"].as_u64().unwrap()
            );

            let witness = sample["witnessBase64"]
                .as_str()
                .map(|witness| STANDARD.decode(witness).unwrap());

            let state_transition = match decoder
                .decode_transaction(transaction.clone(), witness.clone(), platform_version)
                .await
            {
                Ok(state_transition) => state_transition,
                Err(err) => {
                    failures.push(format!("{at}: {err:?}"));
                    continue;
                }
            };

            let st_type = state_transition.state_transition_type() as u32;

            types.insert(st_type);

            if !is_split_form(&transaction) {
                if witness.is_some() {
                    failures.push(format!(
                        "{at}: a transaction that is not in split form has a witness"
                    ));
                }

                // the bytes of the block are the bytes the state transition serializes to
                match PlatformSerializable::serialize_to_bytes(&state_transition) {
                    Ok(bytes) if bytes == transaction => {}
                    Ok(_) => failures.push(format!(
                        "{at}: type {st_type} serializes to other bytes than the block holds"
                    )),
                    Err(err) => {
                        failures.push(format!("{at}: type {st_type} does not serialize: {err}"))
                    }
                }

                continue;
            }

            split_form_count += 1;

            if witness.is_none() {
                failures.push(format!(
                    "{at}: the sample has no witness for a split form transaction"
                ));
            }

            // a node that has pruned the witness: the same state transition by type and owner
            match decoder
                .decode_transaction(transaction.clone(), None, platform_version)
                .await
            {
                Ok(pruned) => {
                    if pruned.state_transition_type() as u32 != st_type
                        || pruned.owner_id() != state_transition.owner_id()
                    {
                        failures.push(format!(
                            "{at}: without its witness the transaction decodes to another state transition"
                        ));
                    }
                }
                Err(err) => failures.push(format!("{at}: without its witness: {err:?}")),
            }

            // put back together it serializes as every other transaction does, which is what
            // the indexer stores as joined_data, and that serialization decodes to itself
            match PlatformSerializable::serialize_to_bytes(&state_transition) {
                Ok(joined) => {
                    if sample["joinedBase64"]
                        .as_str()
                        .is_some_and(|expected| expected != STANDARD.encode(&joined))
                    {
                        failures.push(format!(
                            "{at}: the joined serialization is not the joinedBase64 of the sample"
                        ));
                    }

                    if is_split_form(&joined) {
                        failures.push(format!(
                            "{at}: the joined serialization is in split form"
                        ));
                    }

                    let decoded_again = decoder
                        .decode(joined.clone())
                        .await
                        .map(|again| PlatformSerializable::serialize_to_bytes(&again));

                    match decoded_again {
                        Ok(Ok(again)) if again == joined => {}
                        _ => failures.push(format!(
                            "{at}: type {st_type} joined serialization does not decode to itself"
                        )),
                    }
                }
                Err(err) => failures.push(format!(
                    "{at}: type {st_type} has no joined serialization: {err}"
                )),
            }
        }

        assert!(failures.is_empty(), "{failures:#?}");
        assert_eq!(split_form_count, 9);
        // every state transition type but the masternode vote (8)
        assert_eq!(types.len(), 29, "{types:?}");
        assert!(!types.contains(&8));
    }

    #[tokio::test]
    async fn data_contract_create_of_5_2_0_dev_5_decodes() {
        let transaction = STANDARD
            .decode(include_str!(
                "../../tests/fixtures/platform-5.2.0-dev.5-contract-create.b64"
            ))
            .unwrap();

        let state_transition = StateTransitionDecoder::new()
            .decode(transaction.clone())
            .await
            .unwrap();

        assert!(matches!(
            state_transition,
            StateTransition::DataContractCreate(_)
        ));
        assert_eq!(
            PlatformSerializable::serialize_to_bytes(&state_transition).unwrap(),
            transaction
        );
    }
}
