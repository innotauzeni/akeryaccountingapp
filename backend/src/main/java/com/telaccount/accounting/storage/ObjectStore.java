package com.telaccount.accounting.storage;

import java.io.IOException;
import java.io.InputStream;

/** Where the bytes of a file live. The folder path is the key; a store knows nothing about companies or branches. */
interface ObjectStore {
    void put(String key, byte[] content, String contentType) throws IOException;

    InputStream get(String key) throws IOException;

    void delete(String key) throws IOException;
}
