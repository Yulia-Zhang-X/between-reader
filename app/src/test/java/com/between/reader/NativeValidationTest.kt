package com.between.reader

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeValidationTest {
    @Test
    fun endpointRequiresHttpsCompletionWithoutCredentialsOrQuery() {
        assertTrue(NativePolicy.validEndpoint("https://api.deepseek.com/v1/chat/completions"))
        assertTrue(NativePolicy.validEndpoint("https://example.com/custom/chat/completions"))
        assertFalse(NativePolicy.validEndpoint("http://api.deepseek.com/v1/chat/completions"))
        assertFalse(NativePolicy.validEndpoint("https://user:pass@api.deepseek.com/v1/chat/completions"))
        assertFalse(NativePolicy.validEndpoint("https://api.deepseek.com/v1/chat/completions?k=1"))
        assertFalse(NativePolicy.validEndpoint("https://api.deepseek.com/v1/chat/completions#frag"))
        assertFalse(NativePolicy.validEndpoint("https://api.deepseek.com/v1/models"))
        assertFalse(NativePolicy.validEndpoint("not-a-url"))
    }

    @Test
    fun secretRejectsEmptyOversizedAndNewlines() {
        assertTrue(NativePolicy.validSecret("sk-valid-123"))
        assertFalse(NativePolicy.validSecret(""))
        assertFalse(NativePolicy.validSecret("sk-line\nbreak"))
        assertFalse(NativePolicy.validSecret("sk-line\rbreak"))
        assertFalse(NativePolicy.validSecret("a".repeat(4097)))
    }

    @Test
    fun exportParamsValidateBoundsAndSafeFilenames() {
        assertTrue(NativePolicy.validExportParams(1024L, "Between-2026-12-14.zip"))
        assertTrue(NativePolicy.validExportParams(128L, "Between-collections-2026-12-14.json"))
        assertTrue(NativePolicy.validExportParams(128L, "Between-vocab-2026-12-14.csv"))
        assertTrue(NativePolicy.validExportParams(128L, "Between-anki-2026-12-14.txt"))
        assertFalse(NativePolicy.validExportParams(0L, "Between-2026-12-14.zip"))
        assertFalse(NativePolicy.validExportParams(NativePolicy.MAX_EXPORT_BYTES + 1, "Between-2026-12-14.zip"))
        assertFalse(NativePolicy.validExportParams(1024L, "../Between-2026-12-14.zip"))
        assertFalse(NativePolicy.validExportParams(1024L, "evil.exe"))
        assertTrue(NativePolicy.validToken("abc-123"))
        assertFalse(NativePolicy.validToken("../escape"))
        assertTrue(NativePolicy.validBookHash("a".repeat(64)))
        assertFalse(NativePolicy.validBookHash("A".repeat(64)))
    }
}
