package com.lemo67.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import androidx.exifinterface.media.ExifInterface
import java.io.IOException

/** 相册授权仅在导入时使用。原生两端共用采样和方向修正。 */
internal fun decodePhoto(open: () -> java.io.InputStream): Bitmap {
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
    return image
}
