package com.lemo67.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.util.AtomicFile
import androidx.exifinterface.media.ExifInterface
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException

internal data class UploadImage(val name: String, val mime: String, val source: File)

internal fun captureFile(context: Context, key: String): File {
    require(key.matches(Regex("[a-f0-9]{32}")))
    return File(context.cacheDir, "capture/$key.jpg").also { it.parentFile?.mkdirs() }
}

/** 在授权仍然有效时读取图片。采样解码、矫正方向并去掉定位等元数据。 */
internal fun ShelfRepository.importPicture(owner: String, open: () -> java.io.InputStream): Frame {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open().use { BitmapFactory.decodeStream(it, null, bounds) }
    require(bounds.outWidth > 0 && bounds.outHeight > 0)
    val options = BitmapFactory.Options()
    while (maxOf(bounds.outWidth, bounds.outHeight) / options.inSampleSize.coerceAtLeast(1) > 2600)
        options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
    val exif = open().use { ExifInterface(it) }
    val original = open().use { BitmapFactory.decodeStream(it, null, options) } ?: throw IOException()
    val matrix = Matrix().apply {
        if (exif.isFlipped) postScale(-1f, 1f)
        postRotate(exif.rotationDegrees.toFloat())
    }
    val image = Bitmap.createBitmap(original, 0, 0, original.width, original.height, matrix, true)
    if (image !== original) original.recycle()
    val key = "local_" + nonce()
    try {
        val bytes = ByteArrayOutputStream()
        for (quality in listOf(90, 76, 60, 45)) {
            bytes.reset()
            if (!image.compress(Bitmap.CompressFormat.JPEG, quality, bytes)) throw IOException()
            if (bytes.size() <= 5242880) break
        }
        if (bytes.size() !in 1..5242880) throw IOException()
        val file = AtomicFile(photo(owner, key))
        val output = file.startWrite()
        try {
            bytes.writeTo(output)
            file.finishWrite(output)
            check(file.readFully().contentEquals(bytes.toByteArray()))
        } catch (e: Exception) {
            file.failWrite(output)
            file.delete()
            throw e
        }
        return Frame(key)
    } finally { image.recycle() }
}

internal fun ShelfRepository.importSelection(context: Context, owner: String, uri: Uri): Frame {
    require(uri.scheme == "content" && uri.authority != context.packageName + ".fileprovider")
    return importPicture(owner) { context.contentResolver.openInputStream(uri) ?: throw IOException() }
}
