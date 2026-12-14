package com.between.reader

import java.net.URI

/** Shared validation rules for HTTPS AI endpoints, secrets, and export filenames. */
object NativePolicy {
    const val MAX_EXPORT_BYTES = 96L * 1024 * 1024
    private val EXPORT_NAME = Regex("Between-[A-Za-z0-9-]+\\.(zip|json|csv|txt)")
    private val SAFE_ID = Regex("[A-Za-z0-9-]{1,100}")
    private val BOOK_HASH = Regex("[0-9a-f]{64}")

    fun validEndpoint(url: String): Boolean = runCatching {
        val u = URI(url)
        u.scheme == "https" && !u.host.isNullOrBlank() && u.userInfo == null &&
            u.query == null && u.fragment == null && u.path.endsWith("/chat/completions")
    }.getOrDefault(false)

    fun validSecret(secret: String): Boolean =
        secret.length in 1..4096 && secret.none { it == '\r' || it == '\n' }

    fun validExportParams(size: Long, name: String): Boolean =
        size in 1..MAX_EXPORT_BYTES && EXPORT_NAME.matches(name)

    fun validToken(value: String): Boolean = SAFE_ID.matches(value)
    fun validBookHash(value: String): Boolean = BOOK_HASH.matches(value)
}
