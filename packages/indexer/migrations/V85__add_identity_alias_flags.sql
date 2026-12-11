ALTER TABLE identity_aliases
    ADD COLUMN "deleted" boolean NOT NULL DEFAULT false,
    ADD COLUMN "tombstoned" boolean NOT NULL DEFAULT false;
