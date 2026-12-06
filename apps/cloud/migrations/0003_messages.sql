CREATE TABLE IF NOT EXISTS messages (
	id TEXT PRIMARY KEY NOT NULL,
	userId TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
	agent TEXT NOT NULL,
	role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
	content TEXT NOT NULL,
	createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_thread ON messages (userId, agent, createdAt);
