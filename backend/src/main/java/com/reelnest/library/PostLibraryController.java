package com.reelnest.library;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.DateTimeException;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/posts")
public class PostLibraryController {

    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;
    private static final int DEFAULT_RECENTLY_WATCHED_SIZE = 8;
    private static final int MAX_RECENTLY_WATCHED_SIZE = 20;
    private static final int MAX_NOTE_LENGTH = 5000;
    private static final int MAX_SEARCH_LENGTH = 200;

    private final PostLibraryService postLibraryService;

    public PostLibraryController(PostLibraryService postLibraryService) {
        this.postLibraryService = postLibraryService;
    }

    @GetMapping
    public PostPageResponse listPosts(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(name = "q", required = false) String query,
            @RequestParam(required = false) Boolean favorite,
            @RequestParam(required = false) Boolean hasNote,
            @RequestParam(required = false) UUID categoryId,
            @RequestParam(required = false) UUID[] categoryIds,
            @RequestParam(required = false) UUID collectionId,
            @RequestParam(required = false) UUID[] collectionIds,
            @RequestParam(required = false) String month,
            @RequestParam(required = false) String timeZone,
            @RequestParam(required = false) String order,
            @RequestParam(required = false) Long seed) {
        if (page < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Page must be zero or greater.");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Page size must be between 1 and " + MAX_PAGE_SIZE + ".");
        }
        return postLibraryService.findPosts(
                page,
                size,
                validateSearchQuery(query),
                favorite,
                hasNote,
                categoryId,
                categoryIds,
                collectionId,
                collectionIds,
                parseMonth(month),
                resolveTimeZone(timeZone),
                resolveRandomSeed(order, seed));
    }

    @GetMapping("/months")
    public List<MonthCountDto> listMonths(@RequestParam(required = false) String timeZone) {
        return postLibraryService.findMonths(resolveTimeZone(timeZone));
    }

    @GetMapping("/recently-watched")
    public List<RecentlyWatchedPostDto> listRecentlyWatched(
            @RequestParam(defaultValue = "" + DEFAULT_RECENTLY_WATCHED_SIZE) int size) {
        if (size < 1 || size > MAX_RECENTLY_WATCHED_SIZE) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Recently watched size must be between 1 and " + MAX_RECENTLY_WATCHED_SIZE + ".");
        }
        return postLibraryService.findRecentlyWatched(size);
    }

    @GetMapping("/{postId}")
    public ResponseEntity<PostDto> getPost(@PathVariable UUID postId) {
        return postLibraryService.findPost(postId)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{postId}")
    public ResponseEntity<Void> deletePost(@PathVariable UUID postId) {
        if (!postLibraryService.deletePost(postId)) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{postId}/view")
    public ResponseEntity<Void> recordView(@PathVariable UUID postId) {
        if (!postLibraryService.recordView(postId)) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{postId}/favorite")
    public ResponseEntity<PostDto> setFavorite(
            @PathVariable UUID postId,
            @RequestBody FavoriteRequest request) {
        if (request == null || request.favorite() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Favorite must be true or false.");
        }
        return postLibraryService.setFavorite(postId, request.favorite())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/{postId}/notes")
    public ResponseEntity<PostNoteDto> getNote(@PathVariable UUID postId) {
        return postLibraryService.findNote(postId)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @PutMapping("/{postId}/notes")
    public ResponseEntity<PostNoteDto> saveNote(
            @PathVariable UUID postId,
            @RequestBody NoteRequest request) {
        if (request == null || request.note() == null || request.note().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Note must contain non-whitespace text.");
        }
        if (request.note().length() > MAX_NOTE_LENGTH) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Note must be no longer than " + MAX_NOTE_LENGTH + " characters.");
        }
        return postLibraryService.saveNote(postId, request.note())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{postId}/notes")
    public ResponseEntity<Void> deleteNote(@PathVariable UUID postId) {
        return postLibraryService.deleteNote(postId)
                .map(ignored -> ResponseEntity.noContent().<Void>build())
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    public record FavoriteRequest(Boolean favorite) {
    }

    public record NoteRequest(String note) {
    }

    private YearMonth parseMonth(String month) {
        if (month == null || month.isBlank()) {
            return null;
        }
        try {
            if (!month.matches("\\d{4}-\\d{2}")) {
                throw new DateTimeException("Invalid month format.");
            }
            return YearMonth.parse(month);
        } catch (DateTimeException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Month must use the YYYY-MM format.");
        }
    }

    private ZoneId resolveTimeZone(String timeZone) {
        if (timeZone == null || timeZone.isBlank()) {
            return ZoneId.systemDefault();
        }
        try {
            return ZoneId.of(timeZone);
        } catch (DateTimeException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Time zone is invalid.");
        }
    }

    private Long resolveRandomSeed(String order, Long seed) {
        if (order == null || order.isBlank() || order.equals("newest")) {
            return null;
        }
        if (!order.equals("random")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Order must be newest or random.");
        }
        if (seed == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Random order requires a seed.");
        }
        return seed;
    }

    private String validateSearchQuery(String query) {
        if (query == null || query.isBlank()) {
            return null;
        }
        String normalized = query.strip();
        if (normalized.length() > MAX_SEARCH_LENGTH
                || normalized.chars().anyMatch(character -> Character.isISOControl(character))
                || normalized.codePoints().noneMatch(codePoint -> Character.isLetterOrDigit(codePoint))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Search query must contain letters or numbers and be no longer than "
                            + MAX_SEARCH_LENGTH + " characters.");
        }
        return normalized;
    }
}
