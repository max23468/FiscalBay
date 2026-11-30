-- Dati economici dell'ordine letti da Fulfillment, nella valuta del totale: spedizione, commissioni
-- eBay, IVA riscossa da eBay, rimborsi conclusi e importo dovuto al venditore prima delle commissioni.
ALTER TABLE orders ADD COLUMN shipping_minor INTEGER CHECK (shipping_minor >= 0);
ALTER TABLE orders ADD COLUMN marketplace_fee_minor INTEGER CHECK (marketplace_fee_minor >= 0);
ALTER TABLE orders ADD COLUMN ebay_tax_minor INTEGER CHECK (ebay_tax_minor >= 0);
ALTER TABLE orders ADD COLUMN refunded_minor INTEGER CHECK (refunded_minor >= 0);
ALTER TABLE orders ADD COLUMN due_seller_minor INTEGER CHECK (due_seller_minor >= 0);
