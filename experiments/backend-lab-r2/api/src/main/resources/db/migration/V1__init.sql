CREATE TABLE lab_users (
  id BIGINT NOT NULL PRIMARY KEY,
  handle VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  UNIQUE KEY uk_lab_users_handle (handle)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE lab_posts (
  id BIGINT NOT NULL PRIMARY KEY,
  legacy_id CHAR(15) NOT NULL,
  author_id BIGINT NOT NULL,
  author_name VARCHAR(80) NOT NULL,
  board VARCHAR(20) NOT NULL,
  category VARCHAR(16) NOT NULL,
  title VARCHAR(120) NOT NULL,
  excerpt VARCHAR(200) NOT NULL,
  status VARCHAR(16) NOT NULL,
  is_ad TINYINT(1) NOT NULL DEFAULT 0,
  pinned TINYINT(1) NOT NULL DEFAULT 0,
  essence TINYINT(1) NOT NULL DEFAULT 0,
  likes INT NOT NULL DEFAULT 0,
  replies_count INT NOT NULL DEFAULT 0,
  views INT NOT NULL DEFAULT 0,
  time DATETIME(3) NOT NULL,
  last_reply_time DATETIME(3) NOT NULL,
  created DATETIME(3) NOT NULL,
  UNIQUE KEY uk_lab_posts_legacy (legacy_id),
  KEY idx_feed_lastreply_cat (status,is_ad,category,pinned,last_reply_time,id),
  KEY idx_feed_lastreply_all (status,is_ad,pinned,last_reply_time,id),
  KEY idx_feed_newest_cat (status,is_ad,category,pinned,time,id),
  KEY idx_feed_newest_all (status,is_ad,pinned,time,id),
  KEY idx_feed_hot_cat (status,is_ad,category,pinned,replies_count,likes,id),
  KEY idx_feed_hot_all (status,is_ad,pinned,replies_count,likes,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE lab_likes (
  user_id BIGINT NOT NULL,
  post_id BIGINT NOT NULL,
  created DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, post_id),
  KEY idx_lab_likes_post (post_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
