-- Reputazione del venditore dalle API moderne: valutazioni degli ultimi dodici mesi dalla Feedback
-- API e livello del programma standard di eBay. Il punteggio feedback di Trading non si aggiorna più.
ALTER TABLE ebay_stores ADD COLUMN feedback_count INTEGER CHECK (feedback_count >= 0);
ALTER TABLE ebay_stores ADD COLUMN seller_level TEXT
  CHECK (seller_level IN ('top_rated', 'above_standard', 'below_standard'));
