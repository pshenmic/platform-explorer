-- From protocol version 16 on a state transition can travel in split form: the transaction in
-- the block is an envelope (first byte 0xff) with the signed fields and the hash of a witness,
-- and the signatures and proofs are that witness, which Tenderdash keeps beside the block.
-- "data" holds the transaction of the block and "hash" its SHA-256, in either form.
-- For a split form transaction only:
--   witness      the witness as Tenderdash served it (base64), NULL when the node has pruned it
--   joined_data  the state transition put back together, in the serialization "data" has for
--                every other transaction (base64). Without a witness its signatures and proofs
--                are empty
ALTER TABLE state_transitions
    ADD COLUMN "witness" text NULL,
    ADD COLUMN "joined_data" text NULL;
