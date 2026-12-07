package com.reelnest.collection;

import com.fasterxml.jackson.databind.JsonNode;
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

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class CollectionIntegrationTest {

    @DynamicPropertySource
    static void configureTestEnvironment(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", CollectionIntegrationTest::testDatabaseUrl);
        registry.add("spring.flyway.schemas", () -> "reelnest_collection_test");
        registry.add("spring.flyway.default-schema", () -> "reelnest_collection_test");
    }

    private static String testDatabaseUrl() {
        String databaseUrl = System.getenv().getOrDefault(
                "REELNEST_TEST_DATABASE_URL",
                "jdbc:postgresql://localhost:5432/reelnest_dev");
        String separator = databaseUrl.contains("?") ? "&" : "?";
        return databaseUrl + separator + "currentSchema=reelnest_collection_test";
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
                "TRUNCATE TABLE import_jobs, watch_session_posts, watch_sessions, post_view_history, collection_posts, collections, post_categories, categories, "
                        + "post_notes, post_favorites, posts");
    }

    @Test
    void createsListsRenamesAndDeletesCollections() throws Exception {
        MvcResult createResult = createCollectionRequest("  Synthetic collection  ")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Synthetic collection"))
                .andExpect(jsonPath("$.postCount").value(0))
                .andReturn();
        UUID collectionId = collectionId(createResult);

        mockMvc.perform(get("/api/collections"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].id").value(collectionId.toString()));
        mockMvc.perform(put("/api/collections/{collectionId}", collectionId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Updated collection\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Updated collection"));

        mockMvc.perform(delete("/api/collections/{collectionId}", collectionId))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/collections"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(delete("/api/collections/{collectionId}", collectionId))
                .andExpect(status().isNotFound());
    }

    @Test
    void validatesNamesAndPaginationAndRejectsCaseInsensitiveDuplicates() throws Exception {
        createCollection("Trip ideas");

        createCollectionRequest("  ").andExpect(status().isBadRequest());
        createCollectionRequest("x".repeat(81)).andExpect(status().isBadRequest());
        createCollectionRequest("TRIP IDEAS").andExpect(status().isConflict());
        mockMvc.perform(get("/api/collections/{collectionId}/posts", UUID.randomUUID())
                        .param("page", "-1"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/collections/{collectionId}/posts", UUID.randomUUID())
                        .param("size", "101"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(put("/api/collections/{collectionId}", UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Missing\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void managesMembershipsForMultipleCollectionsAndPaginatesCollectionPosts() throws Exception {
        UUID firstPost = insertPost(1, "2026-01-01T00:00:00Z");
        UUID secondPost = insertPost(2, "2026-01-02T00:00:00Z");
        UUID thirdPost = insertPost(3, "2026-01-03T00:00:00Z");
        UUID firstCollection = createCollection("Synthetic collection one");
        UUID secondCollection = createCollection("Synthetic collection two");

        assignPost(firstCollection, firstPost);
        assignPost(firstCollection, secondPost);
        assignPost(secondCollection, firstPost);
        assignPost(secondCollection, firstPost);

        mockMvc.perform(get("/api/collections"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].postCount").value(2))
                .andExpect(jsonPath("$[1].postCount").value(1));
        mockMvc.perform(get("/api/posts/{postId}/collections", firstPost))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(2)));

        mockMvc.perform(get("/api/collections/{collectionId}/posts", firstCollection)
                        .param("page", "0")
                        .param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.items", hasSize(1)))
                .andExpect(jsonPath("$.items[0].id").value(secondPost.toString()));
        mockMvc.perform(get("/api/collections/{collectionId}/posts", firstCollection)
                        .param("page", "1")
                        .param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(firstPost.toString()));

        mockMvc.perform(delete(
                                "/api/posts/{postId}/collections/{collectionId}", firstPost, firstCollection))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].id").value(secondCollection.toString()));
        mockMvc.perform(delete("/api/collections/{collectionId}", secondCollection))
                .andExpect(status().isNoContent());
        assertEquals(
                0,
                jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM collection_posts WHERE collection_id = ?",
                        Integer.class,
                        secondCollection));
    }

    @Test
    void reportsMissingResources() throws Exception {
        UUID postId = insertPost(1, "2026-01-01T00:00:00Z");
        UUID collectionId = createCollection("Synthetic");
        mockMvc.perform(get("/api/collections/{collectionId}/posts", UUID.randomUUID()))
                .andExpect(status().isNotFound());
        mockMvc.perform(put(
                                "/api/posts/{postId}/collections/{collectionId}", UUID.randomUUID(), collectionId))
                .andExpect(status().isNotFound());
        mockMvc.perform(put(
                                "/api/posts/{postId}/collections/{collectionId}", postId, UUID.randomUUID()))
                .andExpect(status().isNotFound());
    }

    private org.springframework.test.web.servlet.ResultActions createCollectionRequest(
            String name) throws Exception {
        return mockMvc.perform(post("/api/collections")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", name))));
    }

    private UUID createCollection(String name) throws Exception {
        return collectionId(createCollectionRequest(name)
                .andExpect(status().isCreated())
                .andReturn());
    }

    private UUID collectionId(MvcResult result) throws Exception {
        JsonNode response = objectMapper.readTree(result.getResponse().getContentAsString());
        return UUID.fromString(response.get("id").asText());
    }

    private void assignPost(UUID collectionId, UUID postId) throws Exception {
        mockMvc.perform(put(
                        "/api/posts/{postId}/collections/{collectionId}", postId, collectionId))
                .andExpect(status().isOk());
    }

    private UUID insertPost(int number, String savedAt) {
        UUID id = UUID.randomUUID();
        String identifier = "synthetic-collection-post-" + number;
        String url = "https://www.instagram.com/p/" + identifier + "/";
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
}
