package com.lemo67.app;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.room.*;
import androidx.room.migration.Migration;
import androidx.sqlite.db.SupportSQLiteDatabase;
import java.util.List;

/** 已确认快照与旧版待办分库隔离。每一次读取都必须提供账号。 */
@Database(entities = {ShelfDatabase.Piece.class, ShelfDatabase.Stamp.class, ShelfDatabase.Change.class},
        version = 2, exportSchema = false)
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

    // 每件藏品各留一份草稿、一份已提交的待办和上次成功同步的版本标记。
    @Entity(tableName = "mutations", primaryKeys = {"owner", "itemId", "kind"})
    public static final class Change {
        @NonNull public String owner = "";
        @NonNull public String itemId = "";
        @NonNull public String kind = "";
        @NonNull public String version = "";
        @NonNull public String payload = "";
        @NonNull public String receipt = "";
        @NonNull public String state = "";
        @NonNull public String title = "";
        @NonNull public String detail = "";
        @NonNull public String photos = "[]";
        public long saved;
    }

    static final Migration FROM_ONE = new Migration(1, 2) {
        @Override public void migrate(@NonNull SupportSQLiteDatabase db) {
            db.execSQL("CREATE TABLE mutations (owner TEXT NOT NULL,itemId TEXT NOT NULL,kind TEXT NOT NULL," +
                    "version TEXT NOT NULL,payload TEXT NOT NULL,receipt TEXT NOT NULL,state TEXT NOT NULL," +
                    "title TEXT NOT NULL,detail TEXT NOT NULL,photos TEXT NOT NULL,saved INTEGER NOT NULL," +
                    "PRIMARY KEY(owner,itemId,kind))");
        }
    };

    private static final String VISIBLE =
        "SELECT owner,section,itemId,title,detail,photos,position FROM pieces p " +
        "WHERE owner=:owner AND section=:section AND (section!='owned_models' OR NOT EXISTS " +
        "(SELECT 1 FROM mutations m WHERE m.owner=p.owner AND m.itemId=p.itemId AND kind='job')) " +
        "UNION ALL SELECT owner,'owned_models',itemId,title,detail,photos,-saved FROM mutations " +
        "WHERE owner=:owner AND kind='job' AND :section='owned_models'";

    @Dao
    public static abstract class Shelf {
        @Query("SELECT * FROM stamps WHERE owner=:owner") public abstract Stamp stamp(String owner);
        @Query(VISIBLE + " ORDER BY position,itemId LIMIT :limit OFFSET :offset")
        public abstract List<Piece> page(String owner, String section, int limit, int offset);
        @Query("SELECT count(*) FROM (" + VISIBLE + ")")
        public abstract int count(String owner, String section);
        @Query("SELECT itemId FROM pieces WHERE owner=:owner AND section=:section")
        public abstract List<String> ids(String owner, String section);
        @Query("SELECT * FROM pieces WHERE owner=:owner AND section IN ('owned_models','virtual_collectibles') AND itemId IN (:ids)")
        public abstract List<Piece> members(String owner, List<String> ids);
        @Query("DELETE FROM pieces WHERE owner=:owner") abstract void clear(String owner);
        @Insert abstract void put(List<Piece> rows);
        @Insert(onConflict = OnConflictStrategy.REPLACE) abstract void mark(Stamp stamp);

        @Query("SELECT * FROM mutations WHERE owner=:owner AND kind=:kind ORDER BY saved DESC")
        abstract List<Change> changes(String owner, String kind);
        @Query("SELECT * FROM mutations WHERE owner=:owner AND itemId=:id AND kind=:kind")
        abstract Change change(String owner, String id, String kind);
        @Query("SELECT * FROM pieces WHERE owner=:owner AND itemId=:id AND section='owned_models'")
        abstract Piece remote(String owner, String id);
        @Query("SELECT * FROM pieces WHERE owner=:owner AND section='owned_models' AND photos LIKE '%local_%'")
        abstract List<Piece> imported(String owner);
        @Insert(onConflict = OnConflictStrategy.REPLACE) abstract void write(Change change);
        @Insert(onConflict = OnConflictStrategy.REPLACE) abstract void putPiece(Piece row);
        @Query("DELETE FROM mutations WHERE owner=:owner AND itemId=:id AND kind=:kind AND version=:version")
        abstract int remove(String owner, String id, String kind, String version);
        @Query("UPDATE mutations SET state=:state,receipt=:receipt WHERE owner=:owner AND itemId=:id AND kind='job' AND version=:version")
        abstract int progress(String owner, String id, String version, String state, String receipt);

        @Transaction
        public boolean saveCollectionDraft(Change next, String previous) {
            Change old = change(next.owner, next.itemId, "draft");
            if (old == null || !"collection".equals(old.state) || !old.version.equals(previous)
                || !"draft".equals(next.kind) || !"collection".equals(next.state)) return false;
            write(next);
            return true;
        }

        @Transaction
        public void takeLegacy(List<Change> marks, List<Change> drafts) {
            for (Change mark : marks) {
                if (!mark.kind.equals("legacy") || change(mark.owner, mark.itemId, "legacy") != null)
                    throw new IllegalStateException("旧库状态改变");
                write(mark);
            }
            for (Change draft : drafts) {
                if (!draft.kind.equals("draft") || change(draft.owner, draft.itemId, "draft") != null ||
                    change(draft.owner, draft.itemId, "job") != null)
                    throw new IllegalStateException("本机已有修改");
                write(draft);
            }
        }

        @Transaction
        public boolean submit(Change job, String draftVersion, String parentVersion) {
            Change old = change(job.owner, job.itemId, "job");
            if (old == null ? !parentVersion.isEmpty() :
                    !old.state.equals("queued") || !old.version.equals(parentVersion)) return false;
            if (remove(job.owner, job.itemId, "draft", draftVersion) != 1) return false;
            write(job);
            return true;
        }

        @Transaction
        public boolean finish(Change job, Piece row, Change ack) {
            if (!job.owner.equals(row.owner) || !job.itemId.equals(row.itemId)) throw new IllegalArgumentException();
            if (remove(job.owner, job.itemId, "job", job.version) != 1) return false;
            putPiece(row);
            write(ack);
            return true;
        }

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
                    "native-cabinet.db").addMigrations(FROM_ONE).build();
        }
        return instance;
    }
}
