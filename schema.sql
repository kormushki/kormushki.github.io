-- ============================================================
-- Feeder Map — схема D1 (SQLite)
-- Лицензия: MIT
-- ============================================================

PRAGMA foreign_keys = ON;

-- ------------------------------------------------------------
-- Пользователи
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    email                 TEXT    NOT NULL UNIQUE,
    totp_secret_encrypted TEXT,                      -- AES-GCM, ключ в Workers Secrets
    totp_confirmed_at     TEXT,                      -- NULL = TOTP ещё не подтверждён
    status                TEXT    NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'active', 'banned')),
    created_at            TEXT    NOT NULL DEFAULT (datetime('now')),
    last_login_at         TEXT
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

-- ------------------------------------------------------------
-- Кормушки
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feeders (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    created_by    INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    lat           REAL    NOT NULL,
    lng           REAL    NOT NULL,
    description   TEXT    NOT NULL DEFAULT '',
    photo_url     TEXT,                              -- главное фото (R2 key или URL)
    status        TEXT    NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'closed')),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    last_fed_at   TEXT,                              -- обновляется при каждой заправке
    closed_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_feeders_status ON feeders(status);
CREATE INDEX IF NOT EXISTS idx_feeders_created_by ON feeders(created_by);
CREATE INDEX IF NOT EXISTS idx_feeders_geo ON feeders(lat, lng); -- для bbox-запросов карты
CREATE INDEX IF NOT EXISTS idx_feeders_last_fed ON feeders(last_fed_at);

-- ------------------------------------------------------------
-- Заправки (кормления)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feedings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    feeder_id   INTEGER NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Критичный индекс: проверка 6-часового кулдауна
-- SELECT created_at FROM feedings WHERE feeder_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1;
CREATE INDEX IF NOT EXISTS idx_feedings_cooldown
    ON feedings(feeder_id, user_id, created_at DESC);

-- Для статистики «топ кормильцев за неделю»
CREATE INDEX IF NOT EXISTS idx_feedings_user_date
    ON feedings(user_id, created_at);

-- ------------------------------------------------------------
-- Комментарии
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS comments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    feeder_id   INTEGER NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
    text        TEXT    NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_comments_feeder
    ON comments(feeder_id, created_at DESC);

-- ------------------------------------------------------------
-- Голосования за закрытие кормушки
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS closure_votes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    feeder_id     INTEGER NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    initiated_by  INTEGER NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
    status        TEXT    NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open', 'passed', 'rejected')),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    closed_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_closure_votes_feeder
    ON closure_votes(feeder_id, status);

-- Список допущенных голосующих фиксируется в момент старта голосования
CREATE TABLE IF NOT EXISTS closure_vote_eligible (
    vote_id  INTEGER NOT NULL REFERENCES closure_votes(id) ON DELETE CASCADE,
    user_id  INTEGER NOT NULL REFERENCES users(id)          ON DELETE CASCADE,
    PRIMARY KEY (vote_id, user_id)
);

CREATE TABLE IF NOT EXISTS closure_vote_ballots (
    vote_id     INTEGER NOT NULL REFERENCES closure_votes(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users(id)          ON DELETE CASCADE,
    choice      TEXT    NOT NULL CHECK (choice IN ('close', 'keep')),
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (vote_id, user_id)
);

-- ------------------------------------------------------------
-- Голосования за главное фото кормушки
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS photo_votes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    feeder_id     INTEGER NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    photo_url     TEXT    NOT NULL,
    initiated_by  INTEGER NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
    status        TEXT    NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open', 'passed', 'rejected')),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    closed_at     TEXT
);

CREATE TABLE IF NOT EXISTS photo_vote_ballots (
    vote_id     INTEGER NOT NULL REFERENCES photo_votes(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users(id)        ON DELETE CASCADE,
    choice      TEXT    NOT NULL CHECK (choice IN ('yes', 'no')),
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (vote_id, user_id)
);

-- ------------------------------------------------------------
-- Достижения и история наград
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS achievements (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type        TEXT    NOT NULL,          -- 'top_weekly_feeder', 'first_feeder', ...
    metadata    TEXT    NOT NULL DEFAULT '{}', -- JSON: {week: '2026-W50', place: 1, ...}
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_achievements_user
    ON achievements(user_id, created_at DESC);