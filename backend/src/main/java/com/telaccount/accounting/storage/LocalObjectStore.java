package com.telaccount.accounting.storage;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/** Folders on the server's own disk. Fine for one server; several servers need a shared disk or a bucket. */
final class LocalObjectStore implements ObjectStore {
    private final Path root;

    LocalObjectStore(Path root) {
        this.root = root.toAbsolutePath().normalize();
    }

    private Path resolve(String key) throws IOException {
        Path p = root.resolve(key).normalize();
        if (!p.startsWith(root)) {
            throw new IOException("Bad file path");
        }
        return p;
    }

    @Override
    public void put(String key, byte[] content, String contentType) throws IOException {
        Path p = resolve(key);
        Files.createDirectories(p.getParent());
        Path temp = p.resolveSibling(p.getFileName() + ".part");
        Files.write(temp, content);
        Files.move(temp, p, StandardCopyOption.REPLACE_EXISTING);
    }

    @Override
    public InputStream get(String key) throws IOException {
        return Files.newInputStream(resolve(key));
    }

    @Override
    public void delete(String key) throws IOException {
        Files.deleteIfExists(resolve(key));
    }
}
