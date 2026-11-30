-- Scope concessi dal venditore, separati da spazi; NULL per i consensi dati prima che si
-- registrassero, con gli scope di allora.
ALTER TABLE ebay_store_credentials
  ADD COLUMN scopes TEXT CHECK (scopes IS NULL OR length(scopes) BETWEEN 1 AND 4096);

ALTER TABLE ebay_signup_grants
  ADD COLUMN scopes TEXT CHECK (scopes IS NULL OR length(scopes) BETWEEN 1 AND 4096);
