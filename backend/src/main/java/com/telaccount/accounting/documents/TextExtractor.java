package com.telaccount.accounting.documents;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The words inside an uploaded file, for searching. PDFs with real text, Word, Excel, PowerPoint, CSV and text files are read.
 * Scanned pictures are not (that needs OCR). A file that cannot be read is still kept; it is just not searchable by its contents.
 */
final class TextExtractor {
    private static final int LIMIT = 200_000;

    private TextExtractor() {
    }

    static String text(String fileName, byte[] content) {
        String name = fileName.toLowerCase();
        try {
            String out = null;
            if (name.endsWith(".pdf")) {
                try (PDDocument pdf = Loader.loadPDF(content)) {
                    PDFTextStripper stripper = new PDFTextStripper();
                    stripper.setEndPage(100);
                    out = stripper.getText(pdf);
                }
            } else if (name.endsWith(".txt") || name.endsWith(".csv")) {
                out = new String(content, StandardCharsets.UTF_8);
            } else if (name.endsWith(".docx") || name.endsWith(".xlsx") || name.endsWith(".pptx")) {
                out = office(content);
            }
            if (out == null) {
                return null;
            }
            out = out.replaceAll("\\s+", " ").trim();
            return out.length() > LIMIT ? out.substring(0, LIMIT) : out;
        } catch (Exception e) {
            return null;
        }
    }

    private static String office(byte[] content) throws java.io.IOException {
        StringBuilder out = new StringBuilder();
        long read = 0;
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(content))) {
            for (ZipEntry e; (e = zip.getNextEntry()) != null && out.length() < LIMIT; ) {
                String n = e.getName();
                if (n.equals("word/document.xml") || n.equals("xl/sharedStrings.xml") || n.startsWith("ppt/slides/slide") && n.endsWith(".xml")) {
                    byte[] part = zip.readNBytes(5_000_000);
                    read += part.length;
                    out.append(' ').append(new String(part, StandardCharsets.UTF_8).replaceAll("</(w:p|si|a:p)>", " ").replaceAll("<[^>]+>", ""));
                    if (read > 20_000_000) {
                        break;
                    }
                }
            }
        }
        return out.toString().replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'");
    }
}
