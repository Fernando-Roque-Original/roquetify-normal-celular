package com.roquetify.desktop;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * ContentProvider puro (zero AndroidX) para entregar o APK baixado em
 * {@code cacheDir/updates/Roquetify-Update.apk} ao instalador nativo do Android.
 */
public final class AtualizacaoApkProvider extends ContentProvider {

    static final String NOME_APK = "Roquetify-Update.apk";

    static File arquivoApkAtualizacao(Context ctx) {
        File emCache = new File(new File(ctx.getCacheDir(), "updates"), NOME_APK);
        File emFiles = new File(new File(ctx.getFilesDir(), "updates"), NOME_APK);
        if (emFiles.isFile() && (!emCache.isFile() || emFiles.lastModified() >= emCache.lastModified())) {
            return emFiles;
        }
        return emCache;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        Context ctx = getContext();
        if (ctx == null) throw new FileNotFoundException("Sem contexto.");
        if (mode != null && !mode.equals("r")) {
            throw new SecurityException("Somente leitura permitida.");
        }
        File apk = arquivoApkAtualizacao(ctx);
        if (!apk.isFile()) {
            throw new FileNotFoundException("APK de atualizacao nao encontrado.");
        }
        return ParcelFileDescriptor.open(apk, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        Context ctx = getContext();
        if (ctx == null) return null;
        File apk = arquivoApkAtualizacao(ctx);
        String[] cols = (projection != null && projection.length > 0)
                ? projection
                : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor cursor = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) {
                row[i] = NOME_APK;
            } else if (OpenableColumns.SIZE.equals(cols[i])) {
                row[i] = apk.isFile() ? apk.length() : 0L;
            }
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("Somente leitura.");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Somente leitura.");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Somente leitura.");
    }
}
