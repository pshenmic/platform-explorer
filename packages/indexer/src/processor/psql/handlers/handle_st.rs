use crate::decoder::decoder::is_split_form;
use crate::entities::platform_address_transition::PlatformAddressTransition;
use crate::entities::shielded_transition::ShieldedTransition;
use crate::enums::batch_type::BatchType;
use crate::models::{TransactionResult, TransactionStatus};
use crate::processor::psql::PSQLProcessor;
use base64::engine::general_purpose;
use base64::Engine;
use dashcore_rpc::dashcore::consensus::Decodable;
use dashcore_rpc::RpcApi;
use deadpool_postgres::Transaction;
use dpp::balances::credits::CREDITS_PER_DUFF;
use dpp::dashcore::transaction::special_transaction::asset_lock::AssetLockPayload;
use dpp::identity::state_transition::AssetLockProved;
use dpp::prelude::{AssetLockProof, Identifier};
use dpp::serialization::PlatformSerializable;
use dpp::state_transition::batch_transition::batched_transition::document_transition::DocumentTransition;
use dpp::state_transition::batch_transition::batched_transition::token_transition::TokenTransition;
use dpp::state_transition::batch_transition::batched_transition::{BatchedTransition, ShareTransition};
use dpp::state_transition::batch_transition::BatchTransition;
use dpp::state_transition::contract_fee_claim_transition::accessors::ContractFeeClaimTransitionAccessorsV0;
use dpp::state_transition::contract_user_moderation_transition::accessors::ContractUserModerationTransitionAccessorsV0;
use dpp::state_transition::private_document_create_from_shielded_pool_transition::accessors::PrivateDocumentCreateFromShieldedPoolTransitionAccessorsV0;
use dpp::state_transition::token_purchase_from_shielded_pool_transition::accessors::TokenPurchaseFromShieldedPoolTransitionAccessorsV0;
use dpp::state_transition::token_shielded_transfer_with_shielded_fee_transition::accessors::TokenShieldedTransferWithShieldedFeeTransitionAccessorsV0;
use dpp::state_transition::token_unshield_with_shielded_fee_transition::accessors::TokenUnshieldWithShieldedFeeTransitionAccessorsV0;
use dpp::state_transition::{StateTransition, StateTransitionOwned};
use sha256::digest;

impl PSQLProcessor {
    pub async fn handle_st(
        &self,
        block_hash: String,
        block_height: i32,
        index: u32,
        state_transition: StateTransition,
        tx_result: TransactionResult,
        sql_transaction: &Transaction<'_>,
    ) -> () {
        let owner = state_transition.owner_id();

        let st_type = state_transition.state_transition_type() as u32;

        let batch_type: Option<BatchType> = match state_transition.clone() {
            StateTransition::Batch(batch_transition) => match batch_transition {
                BatchTransition::V0(v0) => match v0.transitions.first().unwrap() {
                    DocumentTransition::Create(_) => Some(BatchType::DocumentCreateTransition),
                    DocumentTransition::Replace(_) => Some(BatchType::DocumentReplaceTransition),
                    DocumentTransition::Delete(_) => Some(BatchType::DocumentDeleteTransition),
                    DocumentTransition::Transfer(_) => Some(BatchType::DocumentTransferTransition),
                    DocumentTransition::UpdatePrice(_) => {
                        Some(BatchType::DocumentUpdatePriceTransition)
                    }
                    DocumentTransition::Purchase(_) => Some(BatchType::DocumentPurchaseTransition),
                    DocumentTransition::IndexOnlyDelete(_) => {
                        Some(BatchType::DocumentIndexOnlyDeleteTransition)
                    }
                    DocumentTransition::Erase(_) => Some(BatchType::DocumentEraseTransition),
                },
                BatchTransition::V1(v1) => match v1.transitions.first().unwrap() {
                    BatchedTransition::Document(document_transition) => match document_transition {
                        DocumentTransition::Create(_) => Some(BatchType::DocumentCreateTransition),
                        DocumentTransition::Replace(_) => {
                            Some(BatchType::DocumentReplaceTransition)
                        }
                        DocumentTransition::Delete(_) => Some(BatchType::DocumentDeleteTransition),
                        DocumentTransition::Transfer(_) => {
                            Some(BatchType::DocumentTransferTransition)
                        }
                        DocumentTransition::UpdatePrice(_) => {
                            Some(BatchType::DocumentUpdatePriceTransition)
                        }
                        DocumentTransition::Purchase(_) => {
                            Some(BatchType::DocumentPurchaseTransition)
                        }
                        DocumentTransition::IndexOnlyDelete(_) => {
                            Some(BatchType::DocumentIndexOnlyDeleteTransition)
                        }
                        DocumentTransition::Erase(_) => Some(BatchType::DocumentEraseTransition),
                    },
                    BatchedTransition::Share(share_transition) => match share_transition {
                        ShareTransition::Transfer(_) => Some(BatchType::ShareTransferTransition),
                        ShareTransition::SetPrice(_) => Some(BatchType::ShareSetPriceTransition),
                        ShareTransition::Purchase(_) => Some(BatchType::SharePurchaseTransition),
                    },
                    BatchedTransition::Token(token_transition) => match token_transition {
                        TokenTransition::Burn(_) => Some(BatchType::TokenBurnTransition),
                        TokenTransition::Mint(_) => Some(BatchType::TokenMintTransition),
                        TokenTransition::Transfer(_) => Some(BatchType::TokenTransferTransition),
                        TokenTransition::Freeze(_) => Some(BatchType::TokenFreezeTransition),
                        TokenTransition::Unfreeze(_) => Some(BatchType::TokenUnfreezeTransition),
                        TokenTransition::DestroyFrozenFunds(_) => {
                            Some(BatchType::TokenDestroyFrozenFundsTransition)
                        }
                        TokenTransition::Claim(_) => Some(BatchType::TokenClaimTransition),
                        TokenTransition::EmergencyAction(_) => {
                            Some(BatchType::TokenEmergencyActionTransition)
                        }
                        TokenTransition::ConfigUpdate(_) => {
                            Some(BatchType::TokenConfigUpdateTransition)
                        }
                        TokenTransition::DirectPurchase(_) => {
                            Some(BatchType::TokenDirectPurchaseTransition)
                        }
                        TokenTransition::SetPriceForDirectPurchase(_) => {
                            Some(BatchType::TokenSetPriceForDirectPurchaseTransition)
                        }
                        TokenTransition::Shield(_) => Some(BatchType::TokenShieldTransition),
                        TokenTransition::MintToPool(_) => {
                            Some(BatchType::TokenMintToPoolTransition)
                        }
                        TokenTransition::BurnFromPool(_) => {
                            Some(BatchType::TokenBurnFromPoolTransition)
                        }
                        TokenTransition::ClaimToPool(_) => {
                            Some(BatchType::TokenClaimToPoolTransition)
                        }
                        TokenTransition::DirectPurchaseToPool(_) => {
                            Some(BatchType::TokenDirectPurchaseToPoolTransition)
                        }
                        TokenTransition::Unshield(_) => Some(BatchType::TokenUnshieldTransition),
                        TokenTransition::ShieldedTransfer(_) => {
                            Some(BatchType::TokenShieldedTransferTransition)
                        }
                    },
                },
            },
            _ => None,
        };

        // The transaction as the block holds it, which Tenderdash and the clients know by the
        // hash of these bytes. For a transaction that is not in split form these are the
        // bytes the state transition serializes to
        let bytes = general_purpose::STANDARD
            .decode(tx_result.data.clone())
            .unwrap();

        // A split form transaction (protocol version 16) is also kept put back together with
        // its witness, in the serialization every other transaction has
        let joined = if is_split_form(&bytes) {
            match PlatformSerializable::serialize_to_bytes(&state_transition) {
                Ok(joined) => Some(joined),
                Err(err) => {
                    println!(
                        "Could not serialize the split form transaction at index {} of block with hash {}: {}",
                        index, block_hash, err
                    );

                    None
                }
            }
        } else {
            None
        };

        let st_hash = digest(bytes.clone()).to_uppercase();

        let tx_result_status = tx_result.status.clone();

        let gas_used = tx_result.gas_used;

        self.dao
            .create_state_transition(
                block_hash.clone(),
                block_height,
                owner,
                st_type,
                index,
                bytes,
                tx_result.witness,
                joined,
                gas_used,
                tx_result.status,
                tx_result.error,
                batch_type,
                sql_transaction,
            )
            .await;

        match tx_result_status {
            TransactionStatus::FAIL => {
                return;
            }
            TransactionStatus::SUCCESS => {}
        }

        match state_transition {
            StateTransition::DataContractCreate(st) => {
                self.handle_data_contract_create(st.clone(), st_hash.clone(), sql_transaction)
                    .await;

                println!("Processed DataContractCreate at block hash {}", block_hash);
            }
            StateTransition::DataContractUpdate(st) => {
                self.handle_data_contract_update(st.clone(), st_hash.clone(), sql_transaction)
                    .await;

                println!("Processed DataContractUpdate at block hash {}", block_hash);
            }
            StateTransition::Batch(st) => {
                match st.clone() {
                    BatchTransition::V0(st) => {
                        self.handle_batch_v0(st.clone(), st_hash.clone(), sql_transaction)
                            .await;
                    }
                    BatchTransition::V1(st) => {
                        self.handle_batch_v1(
                            st.transitions.clone(),
                            st.owner_id().clone(),
                            st_hash.clone(),
                            sql_transaction,
                        )
                        .await
                    }
                }

                println!("Processed Batch at block hash {}", block_hash);
            }
            StateTransition::IdentityCreate(_st) => {
                self.handle_identity_create(_st, st_hash, sql_transaction)
                    .await;

                println!("Processed IdentityCreate at block hash {}", block_hash);
            }
            StateTransition::IdentityTopUp(_st) => {
                self.handle_identity_top_up(_st, st_hash, sql_transaction)
                    .await;

                println!("Processed IdentityTopUp at block hash {}", block_hash);
            }
            StateTransition::IdentityCreditWithdrawal(_st) => {
                self.handle_identity_credit_withdrawal(_st, st_hash, sql_transaction)
                    .await;

                println!(
                    "Processed IdentityCreditWithdrawal at block hash {}",
                    block_hash
                );
            }
            StateTransition::IdentityUpdate(_st) => {
                self.handle_identity_update(_st, st_hash, sql_transaction)
                    .await;

                println!("Processed IdentityUpdate at block hash {}", block_hash);
            }
            StateTransition::IdentityCreditTransfer(_st) => {
                self.handle_identity_credit_transfer(_st, st_hash, sql_transaction)
                    .await;

                println!(
                    "Processed IdentityCreditTransfer at block hash {}",
                    block_hash
                );
            }
            StateTransition::MasternodeVote(_st) => {
                self.handle_masternode_vote(_st, st_hash, sql_transaction)
                    .await
                    .unwrap();

                println!("Processed Masternode vote at block hash {}", block_hash);
            }
            StateTransition::IdentityCreditTransferToAddresses(st) => {
                self.handle_identity_credit_transfer_to_address(
                    st.clone(),
                    st_hash.clone(),
                    sql_transaction,
                )
                .await;

                println!(
                    "Processed IdentityCreditTransfer at block hash {}",
                    block_hash
                );

                let address_transitions =
                    PlatformAddressTransition::from_identity_credit_transfer_to_address_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::IdentityCreateFromAddresses(st) => {
                self.handle_identity_create_from_address(
                    st.clone(),
                    st_hash.clone(),
                    sql_transaction,
                )
                .await;

                println!("Processed IdentityCreate at block hash {}", block_hash);

                let address_transitions =
                    PlatformAddressTransition::from_identity_create_from_address_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::IdentityTopUpFromAddresses(st) => {
                self.handle_identity_top_up_from_address(
                    st.clone(),
                    st_hash.clone(),
                    sql_transaction,
                )
                .await;

                println!("Processed IdentityTopUp at block hash {}", block_hash);

                let address_transitions =
                    PlatformAddressTransition::from_identity_top_up_from_address_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::AddressFundsTransfer(st) => {
                let address_transitions = PlatformAddressTransition::from_address_funds_transfer(
                    st.clone(),
                    st_hash.clone(),
                );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::AddressFundingFromAssetLock(st) => {
                let asset_lock_credits =
                    self.get_asset_lock_credits(AssetLockProved::asset_lock_proof(&st));

                let address_transitions =
                    PlatformAddressTransition::from_address_funding_from_asset_lock(
                        st.clone(),
                        st_hash.clone(),
                        asset_lock_credits,
                    );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::AddressCreditWithdrawal(st) => {
                let address_transitions = PlatformAddressTransition::from_address_credit_withdrawal(
                    st.clone(),
                    st_hash.clone(),
                );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::Shield(st) => {
                let shielded_transition =
                    ShieldedTransition::from_shield_transition(st.clone(), st_hash.clone());
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!("Processed Shield at block hash {}", block_hash);

                let address_transitions =
                    PlatformAddressTransition::from_shield_transition(st.clone(), st_hash.clone());
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::ShieldedTransfer(st) => {
                let shielded_transition = ShieldedTransition::from_shielded_transfer_transition(
                    st.clone(),
                    st_hash.clone(),
                );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!("Processed ShieldedTransfer at block hash {}", block_hash);
            }
            StateTransition::Unshield(st) => {
                let shielded_transition =
                    ShieldedTransition::from_unshield_transition(st.clone(), st_hash.clone());
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!("Processed Unshield at block hash {}", block_hash);

                let address_transitions = PlatformAddressTransition::from_unshield_transition(
                    st.clone(),
                    st_hash.clone(),
                    gas_used,
                );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::ShieldFromAssetLock(st) => {
                let shielded_transition =
                    ShieldedTransition::from_shield_from_asset_lock_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!("Processed ShieldFromAssetLock at block hash {}", block_hash);

                let asset_lock_credits =
                    self.get_asset_lock_credits(AssetLockProved::asset_lock_proof(&st));

                let address_transitions = PlatformAddressTransition::from_shield_from_asset_lock(
                    st.clone(),
                    st_hash.clone(),
                    asset_lock_credits,
                    gas_used,
                );
                self.handle_platform_address_transitions(
                    address_transitions.clone(),
                    sql_transaction,
                )
                .await
                .unwrap();

                println!(
                    "Processed {} Address transitions at block hash {}",
                    address_transitions.len(),
                    block_hash
                );
            }
            StateTransition::ShieldedWithdrawal(st) => {
                let shielded_transition = ShieldedTransition::from_shielded_withdrawal_transition(
                    st.clone(),
                    st_hash.clone(),
                );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!("Processed ShieldedWithdrawal at block hash {}", block_hash);
            }
            StateTransition::IdentityCreateFromShieldedPool(st) => {
                self.handle_identity_create_from_shielded_pool(
                    st.clone(),
                    st_hash.clone(),
                    sql_transaction,
                )
                .await;

                println!(
                    "Processed IdentityCreateFromShieldedPool at block hash {}",
                    block_hash
                );

                let shielded_transition =
                    ShieldedTransition::from_identity_create_from_shielded_pool_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();
            }
            StateTransition::ShieldFromIdentity(st) => {
                self.handle_shield_from_identity(st.clone(), st_hash.clone(), sql_transaction)
                    .await;

                let shielded_transition = ShieldedTransition::from_shield_from_identity_transition(
                    st.clone(),
                    st_hash.clone(),
                );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!("Processed ShieldFromIdentity at block hash {}", block_hash);
            }
            StateTransition::IdentityTopUpFromShieldedPool(st) => {
                self.handle_identity_top_up_from_shielded_pool(
                    st.clone(),
                    st_hash.clone(),
                    gas_used,
                    sql_transaction,
                )
                .await;

                let shielded_transition =
                    ShieldedTransition::from_identity_top_up_from_shielded_pool_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!(
                    "Processed IdentityTopUpFromShieldedPool at block hash {}",
                    block_hash
                );
            }
            StateTransition::IdentityKeyLimitsUpdate(_) => {
                println!(
                    "Processed IdentityKeyLimitsUpdate at block hash {}",
                    block_hash
                );
            }
            StateTransition::ContractUserModeration(st) => {
                self.handle_data_contract_transition(
                    Some(st_hash.clone()),
                    st.data_contract_id(),
                    sql_transaction,
                )
                .await;

                if let Some(target_identity_id) = st.target_identity_id() {
                    self.dao
                        .set_state_transition_recipient(
                            target_identity_id,
                            st_hash.clone(),
                            sql_transaction,
                        )
                        .await
                        .unwrap();
                }

                println!(
                    "Processed ContractUserModeration at block hash {}",
                    block_hash
                );
            }
            StateTransition::ContractFeeClaim(st) => {
                self.handle_data_contract_transition(
                    Some(st_hash.clone()),
                    st.data_contract_id(),
                    sql_transaction,
                )
                .await;

                println!("Processed ContractFeeClaim at block hash {}", block_hash);
            }
            StateTransition::TokenShieldedTransferWithShieldedFee(st) => {
                self.handle_data_contract_transition(
                    Some(st_hash.clone()),
                    st.data_contract_id(),
                    sql_transaction,
                )
                .await;

                let shielded_transition =
                    ShieldedTransition::from_token_shielded_transfer_with_shielded_fee_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!(
                    "Processed TokenShieldedTransferWithShieldedFee at block hash {}",
                    block_hash
                );
            }
            StateTransition::TokenUnshieldWithShieldedFee(st) => {
                self.handle_data_contract_transition(
                    Some(st_hash.clone()),
                    st.data_contract_id(),
                    sql_transaction,
                )
                .await;

                self.dao
                    .token_holder(st.recipient_id(), st.token_id(), sql_transaction)
                    .await
                    .unwrap();

                self.dao
                    .set_state_transition_recipient(
                        st.recipient_id(),
                        st_hash.clone(),
                        sql_transaction,
                    )
                    .await
                    .unwrap();

                let shielded_transition =
                    ShieldedTransition::from_token_unshield_with_shielded_fee_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!(
                    "Processed TokenUnshieldWithShieldedFee at block hash {}",
                    block_hash
                );
            }
            StateTransition::TokenPurchaseFromShieldedPool(st) => {
                self.handle_data_contract_transition(
                    Some(st_hash.clone()),
                    st.data_contract_id(),
                    sql_transaction,
                )
                .await;

                let shielded_transition =
                    ShieldedTransition::from_token_purchase_from_shielded_pool_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!(
                    "Processed TokenPurchaseFromShieldedPool at block hash {}",
                    block_hash
                );
            }
            StateTransition::PrivateDocumentCreateFromShieldedPool(st) => {
                // From version 1 on the transition can append to document types of several
                // data contracts, so it is linked to each of them once
                let mut data_contract_ids: Vec<Identifier> = Vec::new();

                for target in st.targets() {
                    if !data_contract_ids.contains(&target.data_contract_id) {
                        data_contract_ids.push(target.data_contract_id);
                    }
                }

                for data_contract_id in data_contract_ids {
                    self.handle_data_contract_transition(
                        Some(st_hash.clone()),
                        data_contract_id,
                        sql_transaction,
                    )
                    .await;
                }

                let shielded_transition =
                    ShieldedTransition::from_private_document_create_from_shielded_pool_transition(
                        st.clone(),
                        st_hash.clone(),
                    );
                self.handle_shielded_transition(shielded_transition, sql_transaction)
                    .await
                    .unwrap();

                println!(
                    "Processed PrivateDocumentCreateFromShieldedPool at block hash {}",
                    block_hash
                );
            }
        }
    }

    // Credits that an asset lock proof gives to the state transition carrying it
    pub(super) fn get_asset_lock_credits(&self, asset_lock_proof: &AssetLockProof) -> u64 {
        let duffs = match asset_lock_proof {
            AssetLockProof::Instant(i) => {
                let asset_lock_payload = i
                    .transaction
                    .special_transaction_payload
                    .clone()
                    .unwrap()
                    .to_asset_lock_payload()
                    .expect("Cannot get asset lock payload for instant lock proof");

                asset_lock_payload
                        .credit_outputs
                        .get(i.output_index as usize)
                        .expect("Asset lock proof points at a credit output that does not exist")
                        .value
            }
            AssetLockProof::Chain(c) => {
                let tx = self
                    .dashcore_rpc
                    .get_raw_transaction_info(&c.out_point.txid, None)
                    .unwrap();

                let payload = tx
                    .extra_payload
                    .clone()
                    .expect("Cannot get Asset Lock Payload");

                let asset_lock_payload =
                    AssetLockPayload::consensus_decode(&mut payload.as_slice())
                        .expect("Cannot parse payload");

                asset_lock_payload
                        .credit_outputs
                        .get(c.out_point.vout as usize)
                        .expect("Asset lock proof points at a credit output that does not exist")
                        .value
            }
        };

        duffs * CREDITS_PER_DUFF
    }
}