-- Threads now live in each agent's Durable Object. Dev data only, so no copy (decided 2026-12-09).
DROP TABLE IF EXISTS messages;
ALTER TABLE agents ADD COLUMN lastMessage TEXT;
ALTER TABLE agents ADD COLUMN lastAt TEXT;
