-- Latest-row lookups for a document (newer.id > documents.id).
CREATE INDEX documents_identifier_id_idx
    ON documents(identifier, id DESC);

-- Marketplace candidates: update-price rows that carry a price (type 5).
CREATE INDEX documents_marketplace_candidates_idx
    ON documents(data_contract_id, document_type_name, transition_type, price)
    WHERE transition_type = 5 AND price IS NOT NULL;
