ALTER TABLE sync_state ADD COLUMN recent_slice TEXT;
ALTER TABLE sync_state ADD COLUMN history_slice TEXT;
ALTER TABLE sync_state ADD COLUMN commitment_next TEXT;
ALTER TABLE sync_state ADD COLUMN commitment_until TEXT;

ALTER TABLE order_items ADD COLUMN pending_listing_id TEXT;
CREATE INDEX order_items_pending_listing_idx ON order_items(pending_listing_id, order_id)
  WHERE pending_listing_id IS NOT NULL;
