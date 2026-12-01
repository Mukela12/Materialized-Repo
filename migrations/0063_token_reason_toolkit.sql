-- migrate:no-transaction
-- A fourth thing a wallet token can buy (client, 1 Dec 2026): Creator Toolkit
-- access. `ALTER TYPE ... ADD VALUE` runs outside a transaction (see 0007);
-- IF NOT EXISTS keeps a re-run harmless.
ALTER TYPE token_ledger_reason ADD VALUE IF NOT EXISTS 'spend_toolkit_access';
