-- Daily token and cost totals per agent and model, written after every run (helpers included).
-- savedUsd prices local-model tokens at the baseline in packages/catalog/harness/usage.json.
CREATE TABLE IF NOT EXISTS usage_daily (
	userId TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
	day TEXT NOT NULL,
	agent TEXT NOT NULL,
	model TEXT NOT NULL,
	local INTEGER NOT NULL DEFAULT 0,
	calls INTEGER NOT NULL DEFAULT 0,
	input INTEGER NOT NULL DEFAULT 0,
	output INTEGER NOT NULL DEFAULT 0,
	cachedInput INTEGER NOT NULL DEFAULT 0,
	reasoning INTEGER NOT NULL DEFAULT 0,
	costUsd REAL NOT NULL DEFAULT 0,
	savedUsd REAL NOT NULL DEFAULT 0,
	PRIMARY KEY (userId, day, agent, model)
);
CREATE INDEX IF NOT EXISTS usage_daily_user_day ON usage_daily (userId, day);
