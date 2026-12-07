package com.reelnest.library;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Service
public class PostLibraryService {

    private static final RowMapper<PostDto> POST_MAPPER = (resultSet, rowNumber) ->
            new PostDto(
                    resultSet.getObject("id", UUID.class),
                    resultSet.getString("original_url"),
                    resultSet.getTimestamp("saved_at").toInstant(),
                    resultSet.getBoolean("favorite"),
                    resultSet.getString("creator_username"),
                    resultSet.getString("caption"));

    private final JdbcTemplate jdbcTemplate;

    public PostLibraryService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public PostPageResponse findPosts(
            int page,
            int size,
            String query,
            Boolean favorite,
            Boolean hasNote,
            UUID categoryId,
            UUID collectionId,
            YearMonth month,
            ZoneId zone,
            Long randomSeed) {
        return findPosts(
                page,
                size,
                query,
                favorite,
                hasNote,
                categoryId,
                null,
                collectionId,
                null,
                month,
                zone,
                randomSeed);
    }

    public PostPageResponse findPosts(
            int page,
            int size,
            String query,
            Boolean favorite,
            Boolean hasNote,
            UUID categoryId,
            UUID[] categoryIds,
            UUID collectionId,
            UUID[] collectionIds,
            YearMonth month,
            ZoneId zone,
            Long randomSeed) {
        FilterClause filter = buildFilter(
                query, favorite, hasNote, categoryId, categoryIds, collectionId, collectionIds, month, zone);
        long offset = (long) page * size;
        List<Object> pageParameters = new ArrayList<>(filter.parameters());
        String ordering = " ORDER BY p.saved_at DESC, p.id DESC";
        if (randomSeed != null) {
            ordering = " ORDER BY md5(p.id::text || ?), p.id";
            pageParameters.add(String.valueOf(randomSeed));
        }
        pageParameters.add(size);
        pageParameters.add(offset);
        List<PostDto> posts = jdbcTemplate.query(
                "SELECT p.id, p.original_url, p.saved_at, f.post_id IS NOT NULL AS favorite, "
                        + "CASE WHEN jsonb_typeof(p.source_metadata) = 'object' "
                        + "THEN p.source_metadata ->> 'creatorUsername' END AS creator_username, "
                        + "CASE WHEN jsonb_typeof(p.source_metadata) = 'object' "
                        + "THEN p.source_metadata ->> 'caption' END AS caption "
                        + "FROM posts p LEFT JOIN post_favorites f ON f.post_id = p.id "
                        + filter.whereClause()
                        + ordering + " LIMIT ? OFFSET ?",
                POST_MAPPER,
                pageParameters.toArray());
        long totalElements = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM posts p" + filter.whereClause(),
                Long.class,
                filter.parameters().toArray());
        long totalPages = totalElements == 0 ? 0 : 1 + (totalElements - 1) / size;

        return new PostPageResponse(
                List.copyOf(posts),
                page,
                size,
                totalElements,
                totalPages,
                (page + 1L) * size < totalElements,
                page > 0);
    }

    public List<MonthCountDto> findMonths(ZoneId zone) {
        return jdbcTemplate.query(
                "SELECT to_char(p.saved_at AT TIME ZONE ?, 'YYYY-MM') AS month, COUNT(*) AS post_count "
                        + "FROM posts p GROUP BY 1 ORDER BY 1 DESC",
                (resultSet, rowNumber) -> new MonthCountDto(
                        resultSet.getString("month"),
                        resultSet.getLong("post_count")),
                zone.getId());
    }

    private FilterClause buildFilter(
            String query,
            Boolean favorite,
            Boolean hasNote,
            UUID categoryId,
            UUID[] categoryIds,
            UUID collectionId,
            UUID[] collectionIds,
            YearMonth month,
            ZoneId zone) {
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> parameters = new ArrayList<>();
        if (query != null) {
            where.append(" AND (to_tsvector('simple', COALESCE(p.original_url, '') || ' ' "
                    + "|| p.source_metadata::text) @@ websearch_to_tsquery('simple', ?) "
                    + "OR EXISTS (SELECT 1 FROM post_notes n WHERE n.post_id = p.id "
                    + "AND to_tsvector('simple', n.note) @@ websearch_to_tsquery('simple', ?)) "
                    + "OR EXISTS (SELECT 1 FROM post_categories pc "
                    + "JOIN categories c ON c.id = pc.category_id "
                    + "WHERE pc.post_id = p.id "
                    + "AND to_tsvector('simple', c.name) @@ websearch_to_tsquery('simple', ?)))");
            parameters.add(query);
            parameters.add(query);
            parameters.add(query);
        }
        if (favorite != null) {
            where.append(favorite
                    ? " AND EXISTS (SELECT 1 FROM post_favorites f WHERE f.post_id = p.id)"
                    : " AND NOT EXISTS (SELECT 1 FROM post_favorites f WHERE f.post_id = p.id)");
        }
        if (hasNote != null) {
            where.append(hasNote
                    ? " AND EXISTS (SELECT 1 FROM post_notes n WHERE n.post_id = p.id)"
                    : " AND NOT EXISTS (SELECT 1 FROM post_notes n WHERE n.post_id = p.id)");
        }
        List<UUID> selectedCategoryIds = unionIds(categoryId, categoryIds);
        if (!selectedCategoryIds.isEmpty()) {
            where.append(" AND EXISTS (SELECT 1 FROM post_categories pc "
                    + "WHERE pc.post_id = p.id AND pc.category_id IN ("
                    + placeholders(selectedCategoryIds.size()) + "))");
            parameters.addAll(selectedCategoryIds);
        }
        List<UUID> selectedCollectionIds = unionIds(collectionId, collectionIds);
        if (!selectedCollectionIds.isEmpty()) {
            where.append(" AND EXISTS (SELECT 1 FROM collection_posts cp "
                    + "WHERE cp.post_id = p.id AND cp.collection_id IN ("
                    + placeholders(selectedCollectionIds.size()) + "))");
            parameters.addAll(selectedCollectionIds);
        }
        if (month != null) {
            where.append(" AND p.saved_at >= ? AND p.saved_at < ?");
            parameters.add(Timestamp.from(month.atDay(1).atStartOfDay(zone).toInstant()));
            parameters.add(Timestamp.from(month.plusMonths(1).atDay(1).atStartOfDay(zone).toInstant()));
        }
        return new FilterClause(where.toString(), List.copyOf(parameters));
    }

    private static List<UUID> unionIds(UUID singularId, UUID[] ids) {
        Set<UUID> union = new LinkedHashSet<>();
        if (singularId != null) {
            union.add(singularId);
        }
        if (ids != null) {
            for (UUID id : ids) {
                if (id != null) {
                    union.add(id);
                }
            }
        }
        return List.copyOf(union);
    }

    private static String placeholders(int count) {
        return java.util.Collections.nCopies(count, "?")
                .stream()
                .collect(java.util.stream.Collectors.joining(", "));
    }

    public Optional<PostDto> findPost(UUID id) {
        List<PostDto> posts = jdbcTemplate.query(
                "SELECT p.id, p.original_url, p.saved_at, f.post_id IS NOT NULL AS favorite, "
                        + "CASE WHEN jsonb_typeof(p.source_metadata) = 'object' "
                        + "THEN p.source_metadata ->> 'creatorUsername' END AS creator_username, "
                        + "CASE WHEN jsonb_typeof(p.source_metadata) = 'object' "
                        + "THEN p.source_metadata ->> 'caption' END AS caption "
                        + "FROM posts p LEFT JOIN post_favorites f ON f.post_id = p.id WHERE p.id = ?",
                POST_MAPPER,
                id);
        return posts.stream().findFirst();
    }

    @Transactional
    public boolean deletePost(UUID id) {
        boolean deleted = jdbcTemplate.update("DELETE FROM posts WHERE id = ?", id) > 0;
        if (deleted) {
            jdbcTemplate.update(
                    "DELETE FROM watch_sessions s WHERE NOT EXISTS "
                            + "(SELECT 1 FROM watch_session_posts sp WHERE sp.session_id = s.id)");
        }
        return deleted;
    }

    public boolean recordView(UUID id) {
        return jdbcTemplate.update(
                "INSERT INTO post_view_history (post_id) "
                        + "SELECT id FROM posts WHERE id = ? "
                        + "ON CONFLICT (post_id) DO UPDATE "
                        + "SET last_viewed_at = GREATEST("
                        + "post_view_history.last_viewed_at, EXCLUDED.last_viewed_at)",
                id) > 0;
    }

    public List<RecentlyWatchedPostDto> findRecentlyWatched(int size) {
        return List.copyOf(jdbcTemplate.query(
                "SELECT p.id, p.original_url, p.saved_at, "
                        + "f.post_id IS NOT NULL AS favorite, "
                        + "CASE WHEN jsonb_typeof(p.source_metadata) = 'object' "
                        + "THEN p.source_metadata ->> 'creatorUsername' END AS creator_username, "
                        + "CASE WHEN jsonb_typeof(p.source_metadata) = 'object' "
                        + "THEN p.source_metadata ->> 'caption' END AS caption, v.last_viewed_at "
                        + "FROM post_view_history v "
                        + "JOIN posts p ON p.id = v.post_id "
                        + "LEFT JOIN post_favorites f ON f.post_id = p.id "
                        + "ORDER BY v.last_viewed_at DESC, p.id DESC LIMIT ?",
                (resultSet, rowNumber) -> new RecentlyWatchedPostDto(
                        resultSet.getObject("id", UUID.class),
                        resultSet.getString("original_url"),
                        resultSet.getTimestamp("saved_at").toInstant(),
                        resultSet.getBoolean("favorite"),
                        resultSet.getString("creator_username"),
                        resultSet.getString("caption"),
                        resultSet.getTimestamp("last_viewed_at").toInstant()),
                size));
    }

    public Optional<PostDto> setFavorite(UUID id, boolean favorite) {
        if (favorite) {
            jdbcTemplate.update(
                    "INSERT INTO post_favorites (post_id) "
                            + "SELECT id FROM posts WHERE id = ? "
                            + "ON CONFLICT (post_id) DO NOTHING",
                    id);
        } else {
            jdbcTemplate.update(
                    "DELETE FROM post_favorites WHERE post_id = ?",
                    id);
        }
        return findPost(id);
    }

    public Optional<PostNoteDto> findNote(UUID id) {
        List<PostNoteDto> notes = jdbcTemplate.query(
                "SELECT p.id AS post_id, n.note, n.updated_at "
                        + "FROM posts p LEFT JOIN post_notes n ON n.post_id = p.id WHERE p.id = ?",
                (resultSet, rowNumber) -> {
                    var updatedAt = resultSet.getTimestamp("updated_at");
                    return new PostNoteDto(
                            resultSet.getObject("post_id", UUID.class),
                            resultSet.getString("note"),
                            updatedAt == null ? null : updatedAt.toInstant());
                },
                id);
        return notes.stream().findFirst();
    }

    public Optional<PostNoteDto> saveNote(UUID id, String note) {
        jdbcTemplate.update(
                "INSERT INTO post_notes (post_id, note) "
                        + "SELECT id, ? FROM posts WHERE id = ? "
                        + "ON CONFLICT (post_id) DO UPDATE "
                        + "SET note = EXCLUDED.note, updated_at = CURRENT_TIMESTAMP",
                note,
                id);
        return findNote(id);
    }

    public Optional<PostNoteDto> deleteNote(UUID id) {
        jdbcTemplate.update("DELETE FROM post_notes WHERE post_id = ?", id);
        return findNote(id).map(note -> new PostNoteDto(note.postId(), null, null));
    }

    private record FilterClause(String whereClause, List<Object> parameters) {
    }
}
