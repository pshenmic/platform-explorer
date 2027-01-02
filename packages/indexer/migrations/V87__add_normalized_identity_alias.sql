ALTER TABLE identity_aliases ADD COLUMN normalized_alias varchar(128) NOT NULL;

CREATE INDEX identity_aliases_normalized_alias_idx
    ON identity_aliases (normalized_alias varchar_pattern_ops)
    WHERE NOT deleted AND NOT tombstoned;
