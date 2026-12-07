-- ReelNest is a single-library local application: remove accounts and all
-- previously stored data so a fresh export can be imported.
TRUNCATE TABLE
    watch_session_posts,
    watch_sessions,
    collection_posts,
    collections,
    post_categories,
    categories,
    post_view_history,
    post_notes,
    post_favorites,
    import_jobs,
    posts,
    accounts
    CASCADE;

ALTER TABLE watch_session_posts DROP COLUMN account_id CASCADE;
ALTER TABLE post_view_history DROP COLUMN account_id CASCADE;
ALTER TABLE collection_posts DROP COLUMN account_id CASCADE;
ALTER TABLE post_categories DROP COLUMN account_id CASCADE;
ALTER TABLE post_notes DROP COLUMN account_id CASCADE;
ALTER TABLE post_favorites DROP COLUMN account_id CASCADE;
ALTER TABLE watch_sessions DROP COLUMN account_id CASCADE;
ALTER TABLE collections DROP COLUMN account_id CASCADE;
ALTER TABLE categories DROP COLUMN account_id CASCADE;
ALTER TABLE import_jobs DROP COLUMN account_id CASCADE;
ALTER TABLE posts DROP COLUMN account_id CASCADE;

ALTER TABLE posts
    ADD CONSTRAINT posts_source_identifier_key UNIQUE (source_identifier),
    ADD CONSTRAINT posts_canonical_url_key UNIQUE (canonical_url);

CREATE UNIQUE INDEX categories_name_case_insensitive_uq ON categories (LOWER(name));
CREATE UNIQUE INDEX collections_name_case_insensitive_uq ON collections (LOWER(name));

DROP TABLE accounts;
