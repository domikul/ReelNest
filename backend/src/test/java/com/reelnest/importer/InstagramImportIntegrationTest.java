package com.reelnest.importer;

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
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class InstagramImportIntegrationTest {

    @DynamicPropertySource
    static void configureDataSource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", InstagramImportIntegrationTest::testDatabaseUrl);
        registry.add("spring.flyway.schemas", () -> "reelnest_import_test");
        registry.add("spring.flyway.default-schema", () -> "reelnest_import_test");
        registry.add("reelnest.cors.allowed-origins", () -> "https://frontend.example.test");
    }

    private static String testDatabaseUrl() {
        String databaseUrl = System.getenv().getOrDefault(
                "REELNEST_TEST_DATABASE_URL",
                "jdbc:postgresql://localhost:5432/reelnest_dev");
        String separator = databaseUrl.contains("?") ? "&" : "?";
        return databaseUrl + separator + "currentSchema=reelnest_import_test";
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    private static final java.util.List<String> DATA_TABLES = java.util.List.of(
            "posts",
            "import_jobs",
            "post_favorites",
            "post_notes",
            "categories",
            "post_categories",
            "collections",
            "collection_posts",
            "post_view_history",
            "watch_sessions",
            "watch_session_posts");

    @BeforeEach
    void clearDatabase() {
        jdbcTemplate.execute(
                "TRUNCATE TABLE import_jobs, watch_session_posts, watch_sessions, post_view_history, post_categories, categories, collection_posts, collections, "
                        + "post_notes, post_favorites, posts");
    }

    @Test
    void importsValidRecordsAndReportsDuplicatesAndInvalidRecords() throws Exception {
        String postUrl = "https://www.instagram.com/p/synthetic-1/";
        MvcResult result = upload(savedPostsHtml(
                        htmlPost(postUrl, "Oct 24, 2026 10:30 AM", "Synthetic caption", "synthetic_creator"),
                        htmlPost(postUrl, "Oct 24, 2026 10:30 AM", "Synthetic caption", "synthetic_creator"),
                        htmlPost(
                                "https://www.instagram.com/p/synthetic-2/",
                                "invalid date",
                                "Another caption",
                                "synthetic_creator"))
                        .getBytes(StandardCharsets.UTF_8))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("COMPLETED_WITH_ERRORS"))
                .andExpect(jsonPath("$.addedCount").value(1))
                .andExpect(jsonPath("$.updatedCount").value(0))
                .andExpect(jsonPath("$.skippedCount").value(1))
                .andExpect(jsonPath("$.errorCount").value(1))
                .andExpect(jsonPath("$.errors[0].recordIndex").value(3))
                .andExpect(jsonPath("$.errors[0].code").value("invalid_timestamp"))
                .andReturn();

        String importId = objectMapper.readTree(result.getResponse().getContentAsString())
                .get("importId")
                .asText();
        mockMvc.perform(get("/api/imports/{importId}", importId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.addedCount").value(1))
                .andExpect(jsonPath("$.skippedCount").value(1))
                .andExpect(jsonPath("$.errorCount").value(1));

        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM posts", Integer.class));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM import_jobs", Integer.class));
    }

    @Test
    void reportsTheLatestFinishedImportAndNothingWhenThereIsNone() throws Exception {
        mockMvc.perform(get("/api/imports/latest"))
                .andExpect(status().isNoContent());

        upload(savedPostsHtml(
                        htmlPost("https://www.instagram.com/p/latest-1/", "Oct 24, 2026 10:30 AM", "One", "user_one"))
                .getBytes(StandardCharsets.UTF_8))
                .andExpect(status().isCreated());
        MvcResult second = upload(savedPostsHtml(
                        htmlPost("https://www.instagram.com/p/latest-1/", "Oct 24, 2026 10:30 AM", "One", "user_one"),
                        htmlPost("https://www.instagram.com/p/latest-2/", "Oct 25, 2026 10:30 AM", "Two", "user_two"),
                        htmlPost("https://www.instagram.com/p/latest-3/", "Oct 26, 2026 10:30 AM", "Three", "user_three"))
                .getBytes(StandardCharsets.UTF_8))
                .andExpect(status().isCreated())
                .andReturn();
        String secondId = objectMapper.readTree(second.getResponse().getContentAsString())
                .get("importId")
                .asText();
        jdbcTemplate.update(
                "INSERT INTO import_jobs (id, status, added_count, updated_count, skipped_count, error_count, "
                        + "errors, created_at) VALUES (?, 'IN_PROGRESS', 0, 0, 0, 0, '[]'::jsonb, "
                        + "CURRENT_TIMESTAMP + INTERVAL '1 hour')",
                UUID.randomUUID());

        mockMvc.perform(get("/api/imports/latest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.importId").value(secondId))
                .andExpect(jsonPath("$.addedCount").value(2))
                .andExpect(jsonPath("$.createdAt").exists());

        mockMvc.perform(MockMvcRequestBuilders.delete("/api/library"))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/imports/latest"))
                .andExpect(status().isNoContent());
    }

    @Test
    void importsCaptionsAndCreatorDetailsForLibrarySearchAndPostDetails() throws Exception {
        String postUrl = "https://www.instagram.com/p/caption-search-post/";
        upload(savedPostsHtml(htmlPost(
                        postUrl,
                        "Oct 24, 2026 10:30 AM",
                        "Synthetic searchable caption",
                        "synthetic_creator"))
                        .getBytes(StandardCharsets.UTF_8))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.addedCount").value(1));

        UUID postId = jdbcTemplate.queryForObject(
                "SELECT id FROM posts WHERE source_identifier = ?",
                UUID.class,
                sourceIdentifier(postUrl));
        mockMvc.perform(get("/api/posts/{postId}", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.caption").value("Synthetic searchable caption"))
                .andExpect(jsonPath("$.creatorUsername").value("synthetic_creator"));
        mockMvc.perform(get("/api/posts").param("q", "searchable"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(postId.toString()))
                .andExpect(jsonPath("$.items[0].caption").value("Synthetic searchable caption"));
    }

    @Test
    void reimportIsIdempotentAndSourceUpdatesPreservePersonalColumns() throws Exception {
        String postUrl = "https://www.instagram.com/p/synthetic-1/";
        byte[] initial = savedPostsHtml(htmlPost(
                postUrl,
                "Oct 24, 2026 10:30 AM",
                "initial-metadata",
                "synthetic_creator")).getBytes(StandardCharsets.UTF_8);
        upload(initial)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.addedCount").value(1));

        UUID postId = jdbcTemplate.queryForObject(
                "SELECT id FROM posts WHERE source_identifier = ?",
                UUID.class,
                sourceIdentifier(postUrl));
        setFavorite(postId, true);
        setNote(postId, "synthetic preserved note");
        recordView(postId);
        Timestamp preservedViewTime = Timestamp.from(Instant.parse("2026-02-01T00:00:00Z"));
        jdbcTemplate.update(
                "UPDATE post_view_history SET last_viewed_at = ? WHERE post_id = ?",
                preservedViewTime,
                postId);
        UUID categoryId = createCategory("Synthetic category");
        assignCategory(postId, categoryId);
        UUID collectionId = createCollection("Synthetic collection");
        addPostToCollection(postId, collectionId);

        upload(initial)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.addedCount").value(0))
                .andExpect(jsonPath("$.updatedCount").value(0))
                .andExpect(jsonPath("$.skippedCount").value(1));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_favorites", Integer.class));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM post_view_history", Integer.class));

        byte[] changedMetadata = savedPostsHtml(htmlPost(
                postUrl,
                "Oct 24, 2026 10:30 AM",
                "updated-metadata",
                "synthetic_creator")).getBytes(StandardCharsets.UTF_8);
        upload(changedMetadata)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.addedCount").value(0))
                .andExpect(jsonPath("$.updatedCount").value(1))
                .andExpect(jsonPath("$.skippedCount").value(0));

        assertEquals(
                "synthetic preserved note",
                jdbcTemplate.queryForObject(
                        "SELECT note FROM post_notes WHERE post_id = ?",
                        String.class,
                        postId));
        assertEquals(
                1,
                jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM post_categories WHERE post_id = ? AND category_id = ?",
                        Integer.class,
                        postId,
                        categoryId));
        assertEquals(
                1,
                jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM collection_posts WHERE post_id = ? AND collection_id = ?",
                        Integer.class,
                        postId,
                        collectionId));
        assertEquals(
                "updated-metadata",
                jdbcTemplate.queryForObject(
                        "SELECT source_metadata ->> 'caption' FROM posts WHERE id = ?",
                        String.class,
                        postId));
        assertEquals(
                preservedViewTime,
                jdbcTemplate.queryForObject(
                        "SELECT last_viewed_at FROM post_view_history WHERE post_id = ?",
                        Timestamp.class,
                        postId));
        mockMvc.perform(get("/api/posts/{postId}", postId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(true));
        assertEquals(3, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM import_jobs", Integer.class));
    }

    @Test
    void rejectsLegacyJsonExportsWithClearValidationError() throws Exception {
        upload("{not-json}".getBytes(StandardCharsets.UTF_8))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.detail").value(
                        "Unsupported export structure. This endpoint accepts the observed saved_posts.html format."));
    }

    @Test
    void rejectsUnrecognizedHtmlStructure() throws Exception {
        upload("<html><body>Unrelated export</body></html>".getBytes(StandardCharsets.UTF_8))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.detail").value(
                        "Unsupported export structure. This endpoint accepts the observed saved_posts.html format."));
    }

    @Test
    void rejectsInvalidTimeZone() throws Exception {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "saved_posts.html",
                MediaType.TEXT_HTML_VALUE,
                savedPostsHtml(htmlPost(
                        "https://www.instagram.com/p/synthetic-time-zone/",
                        "Oct 24, 2026 10:30 AM",
                        "Synthetic caption",
                        "synthetic_creator")).getBytes(StandardCharsets.UTF_8));

        mockMvc.perform(MockMvcRequestBuilders.multipart("/api/imports")
                        .file(file)
                        .param("timeZone", "Invalid/Zone"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("Time zone is invalid."));
    }

    @Test
    void corsPreflightAllowsOnlyTheConfiguredOrigin() throws Exception {
        mockMvc.perform(options("/api/imports")
                        .header("Origin", "https://frontend.example.test")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "content-type"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://frontend.example.test"));

        mockMvc.perform(options("/api/posts/synthetic-post-id/favorite")
                        .header("Origin", "https://frontend.example.test")
                        .header("Access-Control-Request-Method", "PUT")
                        .header("Access-Control-Request-Headers", "content-type"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://frontend.example.test"));

        mockMvc.perform(options("/api/posts/synthetic-post-id/notes")
                        .header("Origin", "https://frontend.example.test")
                        .header("Access-Control-Request-Method", "DELETE"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://frontend.example.test"));

        mockMvc.perform(options("/api/posts/synthetic-post-id/view")
                        .header("Origin", "https://frontend.example.test")
                        .header("Access-Control-Request-Method", "PUT"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://frontend.example.test"));

        mockMvc.perform(options("/api/library")
                        .header("Origin", "https://frontend.example.test")
                        .header("Access-Control-Request-Method", "DELETE"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://frontend.example.test"));

        mockMvc.perform(options("/api/imports")
                        .header("Origin", "https://untrusted.example.test")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(status().isForbidden());
    }

    @Test
    void clearingTheLibraryRemovesAllDataAndAllowsReimport() throws Exception {
        String postUrl = "https://www.instagram.com/p/synthetic-reset/";
        byte[] html = savedPostsHtml(
                htmlPost(postUrl, "Oct 24, 2026 10:30 AM", "Synthetic caption", "synthetic_creator"),
                htmlPost(
                        "https://www.instagram.com/p/synthetic-reset-2/",
                        "Oct 25, 2026 10:30 AM",
                        "Another synthetic caption",
                        "synthetic_creator")).getBytes(StandardCharsets.UTF_8);
        upload(html)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.addedCount").value(2));

        UUID postId = jdbcTemplate.queryForObject(
                "SELECT id FROM posts WHERE source_identifier = ?",
                UUID.class,
                sourceIdentifier(postUrl));
        setFavorite(postId, true);
        setNote(postId, "synthetic note");
        recordView(postId);
        UUID categoryId = createCategory("Synthetic category");
        assignCategory(postId, categoryId);
        UUID collectionId = createCollection("Synthetic collection");
        addPostToCollection(postId, collectionId);
        UUID watchSessionId = UUID.randomUUID();
        jdbcTemplate.update("INSERT INTO watch_sessions (id, name) VALUES (?, ?)", watchSessionId, "Synthetic session");
        jdbcTemplate.update(
                "INSERT INTO watch_session_posts (session_id, post_id, sort_order) VALUES (?, ?, ?)",
                watchSessionId,
                postId,
                0);
        for (String table : DATA_TABLES) {
            assertTrue(countRows(table) > 0, table + " should contain data before the reset");
        }

        mockMvc.perform(MockMvcRequestBuilders.delete("/api/library"))
                .andExpect(status().isNoContent());

        for (String table : DATA_TABLES) {
            assertEquals(0, countRows(table), table + " should be empty after the reset");
        }
        mockMvc.perform(get("/api/posts"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.totalElements").value(0));

        upload(html)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.addedCount").value(2))
                .andExpect(jsonPath("$.skippedCount").value(0));
        assertEquals(2, countRows("posts"));
        mockMvc.perform(get("/api/posts"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2));
    }

    private int countRows(String table) {
        return jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class);
    }

    private void setFavorite(UUID postId, boolean favorite) throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.put("/api/posts/{postId}/favorite", postId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"favorite\":" + favorite + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(favorite));
    }

    private void setNote(UUID postId, String note) throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.put("/api/posts/{postId}/notes", postId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("note", note))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note").value(note));
    }

    private UUID createCategory(String name) throws Exception {
        MvcResult result = mockMvc.perform(MockMvcRequestBuilders.post("/api/categories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("name", name))))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(result.getResponse().getContentAsString())
                .get("id")
                .asText());
    }

    private void assignCategory(UUID postId, UUID categoryId) throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.put(
                                "/api/posts/{postId}/categories/{categoryId}", postId, categoryId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(categoryId.toString()));
    }

    private UUID createCollection(String name) throws Exception {
        MvcResult result = mockMvc.perform(MockMvcRequestBuilders.post("/api/collections")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("name", name))))
                .andExpect(status().isCreated())
                .andReturn();
        return UUID.fromString(objectMapper.readTree(result.getResponse().getContentAsString())
                .get("id")
                .asText());
    }

    private void addPostToCollection(UUID postId, UUID collectionId) throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.put(
                                "/api/posts/{postId}/collections/{collectionId}", postId, collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(collectionId.toString()));
    }

    private void recordView(UUID postId) throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.put("/api/posts/{postId}/view", postId))
                .andExpect(status().isNoContent());
    }

    private ResultActions upload(byte[] content) throws Exception {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "saved_posts.html",
                MediaType.TEXT_HTML_VALUE,
                content);
        return mockMvc.perform(MockMvcRequestBuilders.multipart("/api/imports")
                .file(file)
                .param("timeZone", "UTC"));
    }

    private String savedPostsHtml(String... records) {
        return "<html><body><main class=\"_a706\">"
                + String.join("", records)
                + "</main></body></html>";
    }

    private String htmlPost(String url, String savedDate, String caption, String username) {
        return """
                <div class="_a6-g">
                  <div class="_3-94 _a6-o">%s</div>
                  <table><tbody>
                    <tr><td colspan="2" class="_a6_q">Adres URL <a href="%s">%s</a></td></tr>
                    <tr><td class="_a6_q">Napisy</td><td class="_2piu _a6_r">%s</td></tr>
                    <tr><td class="_a6_q">Nazwa u\u017cytkownika</td><td class="_2piu _a6_r">%s</td></tr>
                  </tbody></table>
                </div>
                """.formatted(savedDate, url, url, caption, username);
    }

    private String sourceIdentifier(String url) {
        return "instagram-html:" + url.replaceAll("/+$", "");
    }
}
