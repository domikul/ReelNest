package com.reelnest.library;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LibraryResetService {

    private final JdbcTemplate jdbcTemplate;

    public LibraryResetService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional
    public void clearAll() {
        jdbcTemplate.execute(
                "TRUNCATE TABLE watch_session_posts, watch_sessions, collection_posts, collections, "
                        + "post_categories, categories, post_view_history, post_notes, post_favorites, "
                        + "import_jobs, posts");
    }
}
