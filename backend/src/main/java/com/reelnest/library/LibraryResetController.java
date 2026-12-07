package com.reelnest.library;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/library")
public class LibraryResetController {

    private final LibraryResetService resetService;

    public LibraryResetController(LibraryResetService resetService) {
        this.resetService = resetService;
    }

    @DeleteMapping
    public ResponseEntity<Void> clearLibrary() {
        resetService.clearAll();
        return ResponseEntity.noContent().build();
    }
}
