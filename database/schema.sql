-- VoiceDuo - optional MySQL schema (conversation history)
-- Run:  mysql -u root -p < database/schema.sql
-- utf8mb4 is required so Tamil text is stored correctly.

CREATE DATABASE IF NOT EXISTS voiceduo
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE voiceduo;

CREATE TABLE IF NOT EXISTS conversation_sessions (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  room_code       VARCHAR(10)  NOT NULL,
  topic           VARCHAR(160) NOT NULL,
  language        ENUM('en', 'ta', 'mixed') NOT NULL DEFAULT 'en',
  speaker_a_name  VARCHAR(24)  NOT NULL,
  speaker_b_name  VARCHAR(24)  NOT NULL,
  started_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at        TIMESTAMP    NULL DEFAULT NULL,
  INDEX idx_room_code (room_code),
  INDEX idx_started_at (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversation_messages (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id    INT UNSIGNED NOT NULL,
  message_uuid  CHAR(36)     NOT NULL,
  speaker       ENUM('A', 'B', 'AUDIENCE') NOT NULL,
  kind          ENUM('talk', 'answer')     NOT NULL DEFAULT 'talk',
  text          TEXT         NOT NULL,
  heard_by      ENUM('A', 'B') NULL DEFAULT NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_message_uuid (message_uuid),
  INDEX idx_session (session_id, created_at),
  CONSTRAINT fk_messages_session
    FOREIGN KEY (session_id) REFERENCES conversation_sessions(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Optional: a dedicated user instead of root
-- CREATE USER IF NOT EXISTS 'voiceduo'@'localhost' IDENTIFIED BY 'change_me';
-- GRANT SELECT, INSERT, UPDATE ON voiceduo.* TO 'voiceduo'@'localhost';
-- FLUSH PRIVILEGES;

-- Handy query: full transcript of the latest session
-- SELECT m.created_at, m.speaker, m.kind, m.text
-- FROM conversation_messages m
-- WHERE m.session_id = (SELECT MAX(id) FROM conversation_sessions)
-- ORDER BY m.id;
