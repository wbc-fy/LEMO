package com.lemo67.app;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.room.*;
import java.util.List;

/** 已确认快照与旧版待办分库隔离。每一次读取都必须提供账号。 */
@Database(entities = {ShelfDatabase.Piece.class, ShelfDatabase.Stamp.class}, version = 1, exportSchema = false)
public abstract class ShelfDatabase extends RoomDatabase {
    @Entity(tableName = "pieces", primaryKeys = {"owner","section","itemId"},
            indices = @Index({"owner","section","position"}))
    public static final class Piece {
        @NonNull public String owner = "";
        @NonNull public String section = "";
        @NonNull public String itemId = "";
        @NonNull public String title = "";
        @NonNull public String detail = "";
        @NonNull public String photos = "[]";
        public int position;
    }

    @Entity(tableName = "stamps")
    public static final class Stamp {
        @PrimaryKey @NonNull public String owner = "";
        public long savedAt;
        public int missing;
    }

    @Dao
    public static abstract class Shelf {
        @Query("SELECT * FROM stamps WHERE owner=:owner") public abstract Stamp stamp(String owner);
        @Query("SELECT * FROM pieces WHERE owner=:owner AND section=:section ORDER BY position LIMIT :limit OFFSET :offset")
        public abstract List<Piece> page(String owner, String section, int limit, int offset);
        @Query("SELECT count(*) FROM pieces WHERE owner=:owner AND section=:section")
        public abstract int count(String owner, String section);
        @Query("SELECT itemId FROM pieces WHERE owner=:owner AND section=:section")
        public abstract List<String> ids(String owner, String section);
        @Query("SELECT * FROM pieces WHERE owner=:owner AND section IN ('owned_models','virtual_collectibles') AND itemId IN (:ids)")
        public abstract List<Piece> members(String owner, List<String> ids);
        @Query("DELETE FROM pieces WHERE owner=:owner") abstract void clear(String owner);
        @Insert abstract void put(List<Piece> rows);
        @Insert(onConflict = OnConflictStrategy.REPLACE) abstract void mark(Stamp stamp);

        @Transaction
        public Slice readPage(String owner, String section, int limit, int offset) {
            return new Slice(page(owner, section, limit, offset), count(owner, section), stamp(owner));
        }

        @Transaction
        public void replace(Stamp stamp, List<Piece> rows) {
            for (Piece row : rows) {
                if (!stamp.owner.equals(row.owner)) throw new IllegalArgumentException();
            }
            clear(stamp.owner);
            put(rows);
            mark(stamp);
        }
    }

    public static final class Slice {
        final List<Piece> rows;
        final int count;
        final Stamp stamp;
        Slice(List<Piece> rows, int count, Stamp stamp) {
            this.rows = rows;
            this.count = count;
            this.stamp = stamp;
        }
    }

    public abstract Shelf shelf();
    private static ShelfDatabase instance;
    static synchronized ShelfDatabase open(Context context) {
        if (instance == null) {
            instance = Room.databaseBuilder(context.getApplicationContext(), ShelfDatabase.class,
                    "native-cabinet.db").build();
        }
        return instance;
    }
}
