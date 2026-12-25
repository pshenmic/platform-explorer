use data_contracts::SystemDataContract;
use dpp::data_contract::document_type::definition::DocumentTypeDefinition;
use dpp::data_contract::serialized_version::DataContractInSerializationFormat;
use dpp::data_contract::{DocumentName, TokenConfiguration, TokenContractPosition};
use dpp::identifier::Identifier;
use dpp::platform_value::string_encoding::Encoding::Base58;
use dpp::state_transition::data_contract_create_transition::DataContractCreateTransition;
use dpp::state_transition::data_contract_update_transition::DataContractUpdateTransition;
use dpp::version::PlatformVersion;
use serde_json::Value;
use std::collections::BTreeMap;
use tokio_postgres::Row;

#[derive(Clone)]
pub struct DataContract {
    pub id: Option<u32>,
    pub name: Option<String>,
    pub owner: Identifier,
    pub identifier: Identifier,
    pub schema: Option<Value>,
    pub version: u32,
    pub is_system: bool,
    pub tokens: Option<BTreeMap<TokenContractPosition, TokenConfiguration>>,
    pub format_version: Option<u32>,
    pub description: Option<String>,
    pub keywords: Vec<String>,
}

// Format version 3, which the transitions carry from protocol version 16 on, holds the document
// types as typed definitions where the earlier formats hold JSON schemas. Every definition is
// written back as the document schema it declares, so the stored schema keeps its shape:
// document type name to JSON schema
fn document_definitions_to_schema(
    data_contract_identifier: Identifier,
    document_definitions: &BTreeMap<DocumentName, DocumentTypeDefinition>,
) -> Option<Value> {
    let platform_version = PlatformVersion::latest();

    let mut schema: BTreeMap<DocumentName, dpp::platform_value::Value> = BTreeMap::new();

    for (document_type_name, definition) in document_definitions {
        match definition.to_schema(platform_version) {
            Ok(document_schema) => {
                schema.insert(document_type_name.clone(), document_schema);
            }
            Err(err) => {
                println!(
                    "Could not write the definition of document type {} of data contract {} as a schema: {}",
                    document_type_name,
                    data_contract_identifier.to_string(Base58),
                    err
                );

                return None;
            }
        }
    }

    Some(serde_json::to_value(schema).unwrap())
}

impl From<DataContractCreateTransition> for DataContract {
    fn from(state_transition: DataContractCreateTransition) -> Self {
        let data_contract = match state_transition {
            DataContractCreateTransition::V0(data_contract_create_transition) => {
                data_contract_create_transition.data_contract
            }
            DataContractCreateTransition::V1(data_contract_create_transition) => {
                data_contract_create_transition.data_contract
            }
        };

        match data_contract {
            DataContractInSerializationFormat::V0(data_contract) => {
                let identifier = data_contract.id;
                let version = data_contract.version;
                let owner = data_contract.owner_id;
                let schema = data_contract.document_schemas;
                let schema_decoded = serde_json::to_value(schema).unwrap();

                return DataContract {
                    id: None,
                    name: None,
                    owner,
                    identifier,
                    schema: Some(schema_decoded),
                    version,
                    is_system: false,
                    tokens: None,
                    format_version: Some(0u32),
                    description: None,
                    keywords: vec![],
                };
            }

            DataContractInSerializationFormat::V1(data_contract) => {
                let identifier = data_contract.id;
                let version = data_contract.version;
                let owner = data_contract.owner_id;
                let schema = data_contract.document_schemas;
                let schema_decoded = serde_json::to_value(schema).unwrap();
                let tokens = data_contract.tokens;
                let description = data_contract.description;
                let keywords = data_contract.keywords;

                return DataContract {
                    id: None,
                    name: None,
                    owner,
                    identifier,
                    schema: Some(schema_decoded),
                    version,
                    is_system: false,
                    tokens: Some(tokens),
                    format_version: Some(1u32),
                    description,
                    keywords,
                };
            }

            DataContractInSerializationFormat::V2(data_contract) => {
                let data_contract = data_contract.base;
                let identifier = data_contract.id;
                let version = data_contract.version;
                let owner = data_contract.owner_id;
                let schema = data_contract.document_schemas;
                let schema_decoded = serde_json::to_value(schema).unwrap();
                let tokens = data_contract.tokens;
                let description = data_contract.description;
                let keywords = data_contract.keywords;

                return DataContract {
                    id: None,
                    name: None,
                    owner,
                    identifier,
                    schema: Some(schema_decoded),
                    version,
                    is_system: false,
                    tokens: Some(tokens),
                    format_version: Some(2u32),
                    description,
                    keywords,
                };
            }

            DataContractInSerializationFormat::V3(data_contract) => {
                let identifier = data_contract.id;
                let version = data_contract.version;
                let owner = data_contract.owner_id;
                let schema_decoded = document_definitions_to_schema(
                    identifier,
                    &data_contract.document_definitions,
                );
                let tokens = data_contract.tokens;
                let description = data_contract.description;
                let keywords = data_contract.keywords;

                return DataContract {
                    id: None,
                    name: None,
                    owner,
                    identifier,
                    schema: schema_decoded,
                    version,
                    is_system: false,
                    tokens: Some(tokens),
                    format_version: Some(3u32),
                    description,
                    keywords,
                };
            }
        }
    }
}

impl From<DataContractUpdateTransition> for DataContract {
    fn from(state_transition: DataContractUpdateTransition) -> Self {
        match state_transition {
            DataContractUpdateTransition::V0(data_contract_update_transition) => {
                let data_contract = data_contract_update_transition.data_contract;

                match data_contract {
                    DataContractInSerializationFormat::V0(data_contract) => {
                        let identifier = data_contract.id;
                        let version = data_contract.version;
                        let owner = data_contract.owner_id;
                        let schema = data_contract.document_schemas;
                        let schema_decoded = serde_json::to_value(schema).unwrap();

                        return DataContract {
                            id: None,
                            name: None,
                            owner,
                            identifier,
                            schema: Some(schema_decoded),
                            version,
                            is_system: false,
                            tokens: None,
                            format_version: Some(0u32),
                            description: None,
                            keywords: vec![],
                        };
                    }

                    DataContractInSerializationFormat::V1(data_contract) => {
                        let identifier = data_contract.id;
                        let version = data_contract.version;
                        let owner = data_contract.owner_id;
                        let schema = data_contract.document_schemas;
                        let schema_decoded = serde_json::to_value(schema).unwrap();
                        let tokens = data_contract.tokens;
                        let description = data_contract.description;
                        let keywords = data_contract.keywords;

                        return DataContract {
                            id: None,
                            name: None,
                            owner,
                            identifier,
                            schema: Some(schema_decoded),
                            version,
                            is_system: false,
                            tokens: Some(tokens),
                            format_version: Some(1u32),
                            description,
                            keywords,
                        };
                    }

                    DataContractInSerializationFormat::V2(data_contract) => {
                        let data_contract = data_contract.base;
                        let identifier = data_contract.id;
                        let version = data_contract.version;
                        let owner = data_contract.owner_id;
                        let schema = data_contract.document_schemas;
                        let schema_decoded = serde_json::to_value(schema).unwrap();
                        let tokens = data_contract.tokens;
                        let description = data_contract.description;
                        let keywords = data_contract.keywords;

                        return DataContract {
                            id: None,
                            name: None,
                            owner,
                            identifier,
                            schema: Some(schema_decoded),
                            version,
                            is_system: false,
                            tokens: Some(tokens),
                            format_version: Some(2u32),
                            description,
                            keywords,
                        };
                    }

                    DataContractInSerializationFormat::V3(data_contract) => {
                        let identifier = data_contract.id;
                        let version = data_contract.version;
                        let owner = data_contract.owner_id;
                        let schema_decoded = document_definitions_to_schema(
                            identifier,
                            &data_contract.document_definitions,
                        );
                        let tokens = data_contract.tokens;
                        let description = data_contract.description;
                        let keywords = data_contract.keywords;

                        return DataContract {
                            id: None,
                            name: None,
                            owner,
                            identifier,
                            schema: schema_decoded,
                            version,
                            is_system: false,
                            tokens: Some(tokens),
                            format_version: Some(3u32),
                            description,
                            keywords,
                        };
                    }
                }
            }
        }
    }
}

impl From<SystemDataContract> for DataContract {
    fn from(data_contract: SystemDataContract) -> Self {
        let platform_version = dpp::version::PLATFORM_VERSIONS.last().unwrap();
        let name = match data_contract {
            SystemDataContract::Withdrawals => "Withdrawals",
            SystemDataContract::MasternodeRewards => "MasternodeRewards",
            SystemDataContract::FeatureFlags => "FeatureFlags",
            SystemDataContract::DPNS => "DPNS",
            SystemDataContract::Dashpay => "Dashpay",
            SystemDataContract::WalletUtils => "WalletUtils",
            SystemDataContract::TokenHistory => "TokenHistory",
            SystemDataContract::KeywordSearch => "KeywordSearch",
            SystemDataContract::DocumentHistory => "DocumentHistory",
            SystemDataContract::AppConnect => "AppConnect",
            SystemDataContract::ModerationCharters => "ModerationCharters",
            SystemDataContract::DecisionProposals => "DecisionProposals",
            SystemDataContract::TokenMarket => "TokenMarket",
            SystemDataContract::KeyExchange => "KeyExchange",
        };
        let identifier = data_contract.id();
        let source = data_contract.source(platform_version).ok();
        let owner = source
            .as_ref()
            .map(|s| Identifier::from(s.owner_id_bytes))
            .unwrap_or(identifier);
        let schema_decoded = source.map(|s| serde_json::to_value(s.document_schemas).unwrap());

        DataContract {
            id: None,
            name: Some(String::from(name)),
            owner,
            identifier,
            schema: schema_decoded,
            version: 0,
            is_system: true,
            tokens: None,
            format_version: None,
            description: None,
            keywords: vec![],
        }
    }
}

impl From<Row> for DataContract {
    fn from(row: Row) -> Self {
        let id: i32 = row.get(0);
        let name: Option<String> = row.get(1);
        let owner: String = row.get(2);
        let identifier: String = row.get(3);
        let version: i32 = row.get(4);
        let is_system: bool = row.get(5);

        return DataContract {
            id: Some(id as u32),
            name,
            owner: Identifier::from_string(owner.trim(), Base58).unwrap(),
            identifier: Identifier::from_string(identifier.trim(), Base58).unwrap(),
            schema: None,
            version: version as u32,
            is_system,
            tokens: None,
            format_version: None,
            description: None,
            keywords: vec![],
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decoder::decoder::StateTransitionDecoder;
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    use dpp::state_transition::StateTransition;

    // The data contract transitions of a Platform 5.2.0-dev.1 devnet (protocol version 16)
    // carry format version 3. The stored schema is a JSON schema per document type
    #[tokio::test]
    async fn protocol_16_data_contracts_keep_a_schema_per_document_type() {
        let samples: serde_json::Value = serde_json::from_str(include_str!(
            "../../tests/fixtures/platform-5.2.0-dev.1-samples.json"
        ))
        .unwrap();

        let platform_version = PlatformVersion::get(16).unwrap();
        let decoder = StateTransitionDecoder::new();

        let mut data_contracts_count = 0;
        let mut document_types_count = 0;

        for sample in samples.as_array().unwrap() {
            let transaction = STANDARD.decode(sample["txBase64"].as_str().unwrap()).unwrap();
            let witness = sample["witnessBase64"]
                .as_str()
                .map(|witness| STANDARD.decode(witness).unwrap());

            let state_transition = decoder
                .decode_transaction(transaction, witness, platform_version)
                .await
                .unwrap();

            let data_contract = match state_transition {
                StateTransition::DataContractCreate(st) => DataContract::from(st),
                StateTransition::DataContractUpdate(st) => DataContract::from(st),
                _ => continue,
            };

            assert_eq!(data_contract.format_version, Some(3u32));

            let schema = data_contract.schema.expect("schema should exist");

            for (document_type_name, document_schema) in schema.as_object().unwrap() {
                assert_eq!(
                    document_schema.get("type").and_then(|value| value.as_str()),
                    Some("object"),
                    "{document_type_name}"
                );

                document_types_count += 1;
            }

            data_contracts_count += 1;
        }

        assert!(data_contracts_count > 0);
        assert!(document_types_count > 0);
    }
}
