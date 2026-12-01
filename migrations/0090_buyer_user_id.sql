-- Identificativo immutabile dell'acquirente eBay letto dalla Order API o dagli impegni d'acquisto:
-- abbina cancellazioni eBay e acquirenti ricorrenti al posto del token eIAS di Trading.
ALTER TABLE orders
  ADD COLUMN buyer_user_id TEXT CHECK (buyer_user_id IS NULL OR length(buyer_user_id) BETWEEN 1 AND 256);

CREATE INDEX orders_buyer_user_idx ON orders(buyer_user_id, creation_time)
  WHERE buyer_user_id IS NOT NULL;
