CREATE TABLE IF NOT EXISTS arkya_ability_sessions (token_hash text PRIMARY KEY, player_id uuid NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS arkya_ability_unlocks (player_id uuid NOT NULL, spot_id text NOT NULL, ability_id text NOT NULL, PRIMARY KEY(player_id,spot_id));
