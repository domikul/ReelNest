package com.reelnest.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class PostLibraryIntegrationTest {

    @DynamicPropertySource
    static void configureTestEnvironment(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", PostLibraryIntegrationTest::testDatabaseUrl);
        registry.add("spring.flyway.schemas", () -> "reelnest_library_test");
        registry.add("spring.flyway.default-schema", () -> "reelnest_library_test");
    }

    private static String testDatabaseUrl() {
        String databaseUrl = System.getenv().getOrDefault(
                "REELNEST_TEST_DATABASE_URL",
                "jdbc:postgresql://localhost:5432/reelnest_dev");
        String separator = databaseUrl.contains("?") ? "&" : "?";
        return databaseUrl + separator + "currentSchema=reelnest_library_test";
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void clearDatabase() {
        jdbcTemplate.execute(
                "TRUNCATE TABLE import_jobs, watch_session_posts, watch_sessions, post_view_history, post_categories, categories, collection_posts, collections, "
                        + "post_notes, post_favorites, posts");
    }

    @Test
    void listsPostsInStableSavedDateOrderWithServerPagination() throws Exception {
        UUID oldestId = insertPost(1, "2026-01-01T00:00:00Z");
        UUID middleId = insertPost(2, "2026-01-02T00:00:00Z");
        insertPost(3, "2026-01-03T00:00:00Z");

        mockMvc.perform(get("/api/posts")
                        .param("page", "0")
                        .param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(2))
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.hasNext").value(true))
                .andExpect(jsonPath("$.hasPrevious").value(false))
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].savedAt").value("2026-01-03T00:00:00Z"))
                .andExpect(jsonPath("$.items[1].id").value(middleId.toString()))
                .andExpect(jsonPath("$.items[0].sourceMetadata").doesNotExist());

        mockMvc.perform(get("/api/posts")
                        .param("page", "1")
                        .param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(oldestId.toString()))
                .andExpect(jsonPath("$.hasNext").value(false))
                .andExpect(jsonPath("$.hasPrevious").value(true));
    }

    @Test
    void returnsEmptyLibraryAndOutOfRangePageStates() throws Exception {
        mockMvc.perform(get("/api/posts"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.totalElements").value(0))
                .andExpect(jsonPath("$.totalPages").value(0));

        insertPost(1, "2026-01-01T00:00:00Z");
        mockMvc.perform(get("/api/posts")
                        .param("page", "9"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.hasPrevious").value(true));
    }

    @Test
    void filtersPostsByPersonalNotePresence() throws Exception {
        UUID notedPostId = insertPost(1, "2026-01-01T00:00:00Z");
        UUID unnotedPostId = insertPost(2, "2026-01-02T00:00:00Z");
        setNote(notedPostId, "A personal note").andExpect(status().isOk());

        mockMvc.perform(get("/api/posts").param("hasNote", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(notedPostId.toString()));

        mockMvc.perform(get("/api/posts").param("hasNote", "false"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(unnotedPostId.toString()));
    }

    @Test
    void recordsViewsPersistentlyAndListsRecentlyWatchedInDescendingOrder() throws Exception {
        UUID oldestView = insertPost(1, "2026-01-01T00:00:00Z");
        UUID middleView = insertPost(2, "2026-01-02T00:00:00Z");
        UUID newestView = insertPost(3, "2026-01-03T00:00:00Z");

        recordView(oldestView).andExpect(status().isNoContent());
        recordView(middleView).andExpect(status().isNoContent());
        recordView(newestView).andExpect(status().isNoContent());
        Timestamp recordedAt = jdbcTemplate.queryForObject(
                "SELECT last_viewed_at FROM post_view_history WHERE post_id = ?",
                Timestamp.class,
                oldestView);
        recordView(oldestView).andExpect(status().isNoContent());
        assertEquals(3, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_view_history", Integer.class));
        assertEquals(1, jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM post_view_history WHERE post_id = ?",
                Integer.class,
                oldestView));
        Timestamp updatedAt = jdbcTemplate.queryForObject(
                "SELECT last_viewed_at FROM post_view_history WHERE post_id = ?",
                Timestamp.class,
                oldestView);
        assertFalse(updatedAt.before(recordedAt));

        jdbcTemplate.update(
                "UPDATE post_view_history SET last_viewed_at = ? WHERE post_id = ?",
                Timestamp.from(Instant.parse("2026-04-01T00:00:00Z")),
                oldestView);
        jdbcTemplate.update(
                "UPDATE post_view_history SET last_viewed_at = ? WHERE post_id = ?",
                Timestamp.from(Instant.parse("2026-04-02T00:00:00Z")),
                middleView);
        jdbcTemplate.update(
                "UPDATE post_view_history SET last_viewed_at = ? WHERE post_id = ?",
                Timestamp.from(Instant.parse("2026-04-03T00:00:00Z")),
                newestView);

        mockMvc.perform(get("/api/posts/recently-watched")
                        .param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(newestView.toString()))
                .andExpect(jsonPath("$[0].lastViewedAt").value("2026-04-03T00:00:00Z"))
                .andExpect(jsonPath("$[1].id").value(middleView.toString()));
    }

    @Test
    void validatesRecentlyWatchedLimitsAndViewRecordingPostIds() throws Exception {
        UUID missingPostId = UUID.randomUUID();

        recordView(missingPostId).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/posts/recently-watched")
                        .param("size", "0"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts/recently-watched")
                        .param("size", "21"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void searchesSourceMetadataNotesAndCategoriesAndCombinesFiltersWithPagination() throws Exception {
        UUID sourceMatch = insertPost(1, "2026-01-01T00:00:00Z");
        UUID noteMatch = insertPost(2, "2026-01-02T00:00:00Z");
        UUID categorizedMatch = insertPost(3, "2026-01-03T00:00:00Z");
        jdbcTemplate.update(
                "UPDATE posts SET source_metadata = ?::jsonb WHERE id = ?",
                "[{\"label\":\"saved_post\",\"value\":\"waterfall\"}]",
                sourceMatch);
        jdbcTemplate.update(
                "INSERT INTO post_notes (post_id, note) VALUES (?, ?)",
                noteMatch,
                "wildflower");
        UUID categoryId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO categories (id, name) VALUES (?, ?)",
                categoryId,
                "cliffside");
        jdbcTemplate.update(
                "INSERT INTO post_categories (post_id, category_id) VALUES (?, ?)",
                categorizedMatch,
                categoryId);
        UUID collectionId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO collections (id, name) VALUES (?, ?)",
                collectionId,
                "outdoors");
        jdbcTemplate.update(
                "INSERT INTO collection_posts (collection_id, post_id) VALUES (?, ?)",
                collectionId,
                categorizedMatch);
        jdbcTemplate.update(
                "INSERT INTO post_favorites (post_id) VALUES (?)",
                categorizedMatch);

        mockMvc.perform(get("/api/posts").param("q", "waterfall"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(sourceMatch.toString()))
                .andExpect(jsonPath("$.totalElements").value(1));
        mockMvc.perform(get("/api/posts").param("q", "wildflower"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(noteMatch.toString()));
        mockMvc.perform(get("/api/posts").param("q", "cliffside"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(categorizedMatch.toString()));
        mockMvc.perform(get("/api/posts")
                        .param("favorite", "false")
                        .param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.items[0].id").value(noteMatch.toString()));
        mockMvc.perform(get("/api/posts")
                        .param("categoryId", categoryId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].id").value(categorizedMatch.toString()));
        mockMvc.perform(get("/api/posts")
                        .param("collectionId", collectionId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].id").value(categorizedMatch.toString()));
        mockMvc.perform(get("/api/posts")
                        .param("q", "cliffside")
                        .param("favorite", "true")
                        .param("categoryId", categoryId.toString())
                        .param("collectionId", collectionId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].id").value(categorizedMatch.toString()));
        mockMvc.perform(get("/api/posts").param("q", "unmatchedtoken"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0))
                .andExpect(jsonPath("$.totalElements").value(0))
                .andExpect(jsonPath("$.totalPages").value(0));
    }

    @Test
    void filtersByMultipleCategoryAndCollectionIdsUsingOrWithinEachGroup() throws Exception {
        UUID categoryA = UUID.randomUUID();
        UUID categoryB = UUID.randomUUID();
        UUID categoryOther = UUID.randomUUID();
        UUID collectionC = UUID.randomUUID();
        UUID collectionD = UUID.randomUUID();
        UUID collectionOther = UUID.randomUUID();

        jdbcTemplate.update("INSERT INTO categories (id, name) VALUES (?, 'A'), (?, 'B'), (?, 'Other')",
                categoryA, categoryB, categoryOther);
        jdbcTemplate.update("INSERT INTO collections (id, name) VALUES (?, 'C'), (?, 'D'), (?, 'Other')",
                collectionC, collectionD, collectionOther);

        UUID bothAC = insertPost(101, "2026-04-01T00:00:00Z");
        UUID bothBD = insertPost(102, "2026-04-02T00:00:00Z");
        UUID categoryOnly = insertPost(103, "2026-04-03T00:00:00Z");
        UUID collectionOnly = insertPost(104, "2026-04-04T00:00:00Z");

        jdbcTemplate.update("INSERT INTO post_categories (post_id, category_id) VALUES (?, ?)", bothAC, categoryA);
        jdbcTemplate.update("INSERT INTO post_categories (post_id, category_id) VALUES (?, ?)", bothBD, categoryB);
        jdbcTemplate.update("INSERT INTO post_categories (post_id, category_id) VALUES (?, ?)", categoryOnly, categoryA);
        jdbcTemplate.update("INSERT INTO post_categories (post_id, category_id) VALUES (?, ?)", collectionOnly, categoryOther);

        jdbcTemplate.update("INSERT INTO collection_posts (collection_id, post_id) VALUES (?, ?)", collectionC, bothAC);
        jdbcTemplate.update("INSERT INTO collection_posts (collection_id, post_id) VALUES (?, ?)", collectionD, bothBD);
        jdbcTemplate.update("INSERT INTO collection_posts (collection_id, post_id) VALUES (?, ?)", collectionOther, categoryOnly);
        jdbcTemplate.update("INSERT INTO collection_posts (collection_id, post_id) VALUES (?, ?)", collectionC, collectionOnly);

        mockMvc.perform(get("/api/posts")
                        .param("categoryIds", categoryA.toString(), categoryB.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3));

        mockMvc.perform(get("/api/posts")
                        .param("collectionIds", collectionC.toString(), collectionD.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3));

        mockMvc.perform(get("/api/posts")
                        .param("categoryIds", categoryA.toString(), categoryB.toString())
                        .param("collectionIds", collectionC.toString(), collectionD.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].id").value(bothBD.toString()))
                .andExpect(jsonPath("$.items[1].id").value(bothAC.toString()));

        mockMvc.perform(get("/api/posts")
                        .param("categoryId", categoryA.toString())
                        .param("categoryIds", categoryB.toString())
                        .param("collectionId", collectionC.toString())
                        .param("collectionIds", collectionD.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2));
    }

    @Test
    void validatesSearchAndFilterParameters() throws Exception {
        mockMvc.perform(get("/api/posts").param("q", "!!!"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("q", "a".repeat(201)))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("favorite", "sometimes"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("hasNote", "invalid"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("categoryId", "invalid-uuid"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void returnsPostDetailsAndNotFoundForUnknownPosts() throws Exception {
        UUID postId = insertPost(1, "2026-02-12T10:15:30Z");

        mockMvc.perform(get("/api/posts/{postId}", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(postId.toString()))
                .andExpect(jsonPath("$.originalUrl")
                        .value("https://www.instagram.com/p/synthetic-post-1/"))
                .andExpect(jsonPath("$.savedAt").value("2026-02-12T10:15:30Z"))
                .andExpect(jsonPath("$.caption").value(nullValue()))
                .andExpect(jsonPath("$.creatorUsername").value(nullValue()));

        mockMvc.perform(get("/api/posts/{postId}", UUID.randomUUID()))
                .andExpect(status().isNotFound());
    }

    @Test
    void setsAndRemovesFavoritesIdempotentlyAndReturnsPersistentState() throws Exception {
        UUID postId = insertPost(1, "2026-02-12T10:15:30Z");

        setFavorite(postId, true)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(true));
        setFavorite(postId, true)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(true));
        mockMvc.perform(get("/api/posts/{postId}", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(true));
        mockMvc.perform(get("/api/posts"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].favorite").value(true));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_favorites", Integer.class));

        setFavorite(postId, false)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(false));
        setFavorite(postId, false)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(false));
        mockMvc.perform(get("/api/posts/{postId}", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(false));
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_favorites", Integer.class));
    }

    @Test
    void createsUpdatesAndRemovesPersonalNotesPersistently() throws Exception {
        UUID postId = insertPost(1, "2026-02-12T10:15:30Z");

        mockMvc.perform(get("/api/posts/{postId}/notes", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.postId").value(postId.toString()))
                .andExpect(jsonPath("$.note").value(nullValue()))
                .andExpect(jsonPath("$.updatedAt").value(nullValue()));

        setNote(postId, "synthetic note version one")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note").value("synthetic note version one"));
        setNote(postId, "synthetic note version two")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note").value("synthetic note version two"))
                .andExpect(jsonPath("$.updatedAt").isNotEmpty());

        mockMvc.perform(get("/api/posts/{postId}/notes", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note").value("synthetic note version two"));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_notes", Integer.class));

        mockMvc.perform(delete("/api/posts/{postId}/notes", postId))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/posts/{postId}/notes", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note").value(nullValue()));
        mockMvc.perform(delete("/api/posts/{postId}/notes", postId))
                .andExpect(status().isNoContent());
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_notes", Integer.class));
    }

    @Test
    void validatesNoteInputAndPostExistence() throws Exception {
        UUID postId = insertPost(1, "2026-02-12T10:15:30Z");
        UUID missingPostId = UUID.randomUUID();

        setNote(postId, "   ").andExpect(status().isBadRequest());
        setNote(postId, "x".repeat(5001)).andExpect(status().isBadRequest());
        setNote(postId, null).andExpect(status().isBadRequest());

        mockMvc.perform(get("/api/posts/{postId}/notes", missingPostId))
                .andExpect(status().isNotFound());
        setNote(missingPostId, "synthetic note").andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/posts/{postId}/notes", missingPostId))
                .andExpect(status().isNotFound());
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_notes", Integer.class));
    }

    @Test
    void filtersBySavedMonthUsingTheRequestedTimeZone() throws Exception {
        insertPost(1, "2026-01-31T23:30:00Z");
        insertPost(2, "2026-02-01T00:30:00Z");
        insertPost(3, "2026-02-15T12:00:00Z");
        insertPost(4, "2026-03-01T00:00:00Z");

        mockMvc.perform(get("/api/posts")
                        .param("month", "2026-02")
                        .param("timeZone", "UTC"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.items[0].savedAt").value("2026-02-15T12:00:00Z"))
                .andExpect(jsonPath("$.items[1].savedAt").value("2026-02-01T00:30:00Z"));

        mockMvc.perform(get("/api/posts")
                        .param("month", "2026-02")
                        .param("timeZone", "Europe/Warsaw"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.items[2].savedAt").value("2026-01-31T23:30:00Z"));

        mockMvc.perform(get("/api/posts")
                        .param("month", "2025-12")
                        .param("timeZone", "UTC"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test
    void listsMonthsWithPostCountsNewestFirst() throws Exception {
        mockMvc.perform(get("/api/posts/months").param("timeZone", "UTC"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        insertPost(1, "2026-01-31T23:30:00Z");
        insertPost(2, "2026-02-01T00:30:00Z");
        insertPost(3, "2026-02-15T12:00:00Z");
        insertPost(4, "2026-03-01T00:00:00Z");

        mockMvc.perform(get("/api/posts/months").param("timeZone", "UTC"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].month").value("2026-03"))
                .andExpect(jsonPath("$[0].count").value(1))
                .andExpect(jsonPath("$[1].month").value("2026-02"))
                .andExpect(jsonPath("$[1].count").value(2))
                .andExpect(jsonPath("$[2].month").value("2026-01"))
                .andExpect(jsonPath("$[2].count").value(1));

        mockMvc.perform(get("/api/posts/months").param("timeZone", "Europe/Warsaw"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[1].month").value("2026-02"))
                .andExpect(jsonPath("$[1].count").value(3));
    }

    @Test
    void returnsAStableRandomOrderForASeedAcrossPages() throws Exception {
        for (int number = 1; number <= 12; number++) {
            insertPost(number, "2026-01-%02dT00:00:00Z".formatted(number));
        }

        List<String> firstSeedOrder = randomOrder("101");
        assertEquals(12, firstSeedOrder.size());
        assertEquals(12, Set.copyOf(firstSeedOrder).size());
        assertEquals(firstSeedOrder, randomOrder("101"));
        assertNotEquals(firstSeedOrder, randomOrder("202"));
        assertNotEquals(
                jdbcTemplate.queryForList(
                        "SELECT id::text FROM posts ORDER BY saved_at DESC, id DESC", String.class),
                firstSeedOrder);

        mockMvc.perform(get("/api/posts")
                        .param("order", "random")
                        .param("seed", "101")
                        .param("month", "2026-01")
                        .param("timeZone", "UTC")
                        .param("size", "5"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(12))
                .andExpect(jsonPath("$.items.length()").value(5));
    }

    @Test
    void validatesMonthTimeZoneAndOrderParameters() throws Exception {
        mockMvc.perform(get("/api/posts").param("month", "2026-13"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("month", "February 2026"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("timeZone", "Not/AZone"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts/months").param("timeZone", "Not/AZone"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("order", "oldest"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("order", "random"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("order", "random").param("seed", "abc"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void deletesAPostWithItsPersonalDataAndRemovesEmptiedWatchSessions() throws Exception {
        UUID postId = insertPost(1, "2026-01-01T00:00:00Z");
        UUID otherPostId = insertPost(2, "2026-01-02T00:00:00Z");
        setFavorite(postId, true).andExpect(status().isOk());
        recordView(postId).andExpect(status().isNoContent());
        setNote(postId, "Synthetic note").andExpect(status().isOk());
        UUID categoryId = UUID.randomUUID();
        UUID collectionId = UUID.randomUUID();
        UUID sharedSessionId = UUID.randomUUID();
        UUID soloSessionId = UUID.randomUUID();
        jdbcTemplate.update("INSERT INTO categories (id, name) VALUES (?, 'Synthetic category')", categoryId);
        jdbcTemplate.update("INSERT INTO post_categories (post_id, category_id) VALUES (?, ?)", postId, categoryId);
        jdbcTemplate.update("INSERT INTO collections (id, name) VALUES (?, 'Synthetic collection')", collectionId);
        jdbcTemplate.update(
                "INSERT INTO collection_posts (collection_id, post_id) VALUES (?, ?)", collectionId, postId);
        jdbcTemplate.update("INSERT INTO watch_sessions (id, name) VALUES (?, 'Shared')", sharedSessionId);
        jdbcTemplate.update("INSERT INTO watch_sessions (id, name) VALUES (?, 'Solo')", soloSessionId);
        jdbcTemplate.update(
                "INSERT INTO watch_session_posts (session_id, post_id, sort_order) VALUES (?, ?, 0), (?, ?, 1)",
                sharedSessionId, postId, sharedSessionId, otherPostId);
        jdbcTemplate.update(
                "INSERT INTO watch_session_posts (session_id, post_id, sort_order) VALUES (?, ?, 0)",
                soloSessionId, postId);

        mockMvc.perform(delete("/api/posts/{postId}", postId))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/posts/{postId}", postId)).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/posts"))
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].id").value(otherPostId.toString()));
        for (String table : List.of(
                "post_favorites", "post_notes", "post_view_history", "post_categories", "collection_posts")) {
            assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class), table);
        }
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM categories", Integer.class));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM collections", Integer.class));
        assertEquals(1, jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM watch_session_posts WHERE session_id = ?", Integer.class, sharedSessionId));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM watch_sessions", Integer.class));

        mockMvc.perform(delete("/api/posts/{postId}", postId))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/posts/{postId}", UUID.randomUUID()))
                .andExpect(status().isNotFound());
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM posts", Integer.class));
    }

    @Test
    void rejectsInvalidPagination() throws Exception {
        mockMvc.perform(get("/api/posts").param("page", "-1"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/posts").param("size", "101"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void favoriteEndpointReturnsNotFoundAndValidatesRequestBody() throws Exception {
        UUID missingPostId = UUID.randomUUID();
        mockMvc.perform(put("/api/posts/{postId}/favorite", missingPostId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"favorite\":true}"))
                .andExpect(status().isNotFound());

        UUID postId = insertPost(1, "2026-01-01T00:00:00Z");
        mockMvc.perform(put("/api/posts/{postId}/favorite", postId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest());
    }

    private List<String> randomOrder(String seed) throws Exception {
        List<String> ids = new ArrayList<>();
        for (int page = 0; page < 3; page++) {
            MvcResult result = mockMvc.perform(get("/api/posts")
                            .param("order", "random")
                            .param("seed", seed)
                            .param("page", String.valueOf(page))
                            .param("size", "5"))
                    .andExpect(status().isOk())
                    .andReturn();
            objectMapper.readTree(result.getResponse().getContentAsString())
                    .get("items")
                    .forEach(item -> ids.add(item.get("id").asText()));
        }
        return ids;
    }

    private UUID insertPost(int number, String savedAt) {
        UUID id = UUID.randomUUID();
        String identifier = "synthetic-library-post-" + number;
        String url = "https://www.instagram.com/p/synthetic-post-" + number + "/";
        jdbcTemplate.update(
                "INSERT INTO posts (id, source_identifier, original_url, canonical_url, saved_at, source_metadata) "
                        + "VALUES (?, ?, ?, ?, ?, '[]'::jsonb)",
                id,
                identifier,
                url,
                url.substring(0, url.length() - 1),
                Timestamp.from(Instant.parse(savedAt)));
        return id;
    }

    private ResultActions setFavorite(UUID postId, boolean favorite) throws Exception {
        return mockMvc.perform(put("/api/posts/{postId}/favorite", postId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"favorite\":" + favorite + "}"));
    }

    private ResultActions recordView(UUID postId) throws Exception {
        return mockMvc.perform(put("/api/posts/{postId}/view", postId));
    }

    private ResultActions setNote(UUID postId, String note) throws Exception {
        String serializedNote = note == null ? "null" : objectMapper.writeValueAsString(note);
        return mockMvc.perform(put("/api/posts/{postId}/notes", postId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":" + serializedNote + "}"));
    }
}
