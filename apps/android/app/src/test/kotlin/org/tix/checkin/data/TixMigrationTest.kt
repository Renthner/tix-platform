package org.tix.checkin.data

import android.content.ContentValues
import androidx.room.Room
import androidx.room.testing.MigrationTestHelper
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Real installs hold unsent scans: migrations must keep every row. The schema files in app/schemas are the
 * reference for each released version (1.json = baseline of release 0.1.0).
 *
 * There is no migration yet. When the schema changes: bump the database version, add `Migration(n, n+1)` to
 * ALL_MIGRATIONS, commit the newly exported schema JSON and add a test here that creates version n with
 * [insertSampleRows] (+ tickets), runs `runMigrationsAndValidate(dbName, n+1, true, <migration>)` and checks that
 * every row (above all the unsent scan_journal) survived.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class TixMigrationTest {
    @get:Rule
    val helper = MigrationTestHelper(InstrumentationRegistry.getInstrumentation(), TixDatabase::class.java)

    private val tables = listOf(
        "device_config", "events", "event_keys", "ticket_types", "categories", "entrances", "sections",
        "sync_state", "tickets", "scan_journal", "lan_state",
    )

    /** Inserts one row per table, filling every column from the table's own definition (NOT NULL or not). */
    private fun insertSampleRows(db: SupportSQLiteDatabase) {
        for (table in tables) {
            val values = ContentValues()
            db.query("PRAGMA table_info(`$table`)").use { c ->
                while (c.moveToNext()) {
                    val name = c.getString(c.getColumnIndexOrThrow("name"))
                    val type = c.getString(c.getColumnIndexOrThrow("type")).uppercase()
                    when {
                        name == "id" && table == "device_config" -> values.put(name, 1)
                        type.contains("INT") -> values.put(name, 1)
                        type.contains("REAL") -> values.put(name, 1.5)
                        else -> values.put(name, "v-$table-$name")
                    }
                }
            }
            val id = db.insert(table, 0, values)
            assertTrue("insert into $table failed", id != -1L)
        }
    }

    private fun count(db: SupportSQLiteDatabase, table: String): Int =
        db.query("SELECT COUNT(*) FROM `$table`").use { it.moveToFirst(); it.getInt(0) }

    @Test
    fun baselineSchemaIsExportedAndKeepsRows() {
        // createDatabase fails when app/schemas/.../1.json is missing (the schema export is the migration reference).
        helper.createDatabase(dbName, 1).use { db ->
            insertSampleRows(db)
            for (table in tables) assertEquals("rows in $table", 1, count(db, table))
        }
    }

    @Test
    fun baselineFullTextIndexFollowsTicketChanges() {
        helper.createDatabase(dbName, 1).use { db ->
            insertTicket(db, "t1", "ABCDE12345", "Erika Mustermann", "Stalls", "B", "7")
            insertTicket(db, "t2", "ZZZZZ99999", "J\u00f6rg M\u00fcller", "Balcony", "A", "12")
            assertEquals(listOf("t1"), ftsIds(db, "muster*"))
            assertEquals(listOf("t2"), ftsIds(db, "muller*")) // diacritics folded
            db.execSQL("UPDATE tickets SET attendeeName = 'Anna Neu', searchText = 'anna neu abcde12345 stalls b 7' WHERE id = 't1'")
            assertEquals(emptyList<String>(), ftsIds(db, "muster*"))
            assertEquals(listOf("t1"), ftsIds(db, "neu*"))
            db.execSQL("DELETE FROM tickets WHERE id = 't1'")
            assertEquals(emptyList<String>(), ftsIds(db, "neu*"))
        }
    }

    @Test
    fun lanScanAnswersTableWorksAsTheDaoUsesIt() {
        helper.createDatabase(dbName, 1).use { db ->
            db.execSQL("INSERT INTO lan_scan_answers (answerKey, response, createdAt) VALUES ('a/1', '{}', 1)")
            db.execSQL("INSERT OR REPLACE INTO lan_scan_answers (answerKey, response, createdAt) VALUES ('a/1', '{\"x\":1}', 2)")
            assertEquals(1, count(db, "lan_scan_answers"))
        }
    }

    private fun insertTicket(db: SupportSQLiteDatabase, id: String, code: String, name: String?, section: String, row: String, seat: String) {
        val v = ContentValues()
        v.put("id", id); v.put("ticketCode", code); v.put("status", "VALID"); v.put("eventId", "ev1"); v.put("keyId", "k1")
        v.put("sectionId", "s"); v.put("sectionLabel", section); v.put("rowLabel", row); v.put("seatLabel", seat)
        v.put("categoryId", "c"); v.put("categoryName", "Cat"); v.put("ticketTypeId", "t"); v.put("attendeeName", name)
        v.put("checkInState", "NONE"); v.put("checkInCount", 0); v.put("additionalPaymentOpen", 0); v.put("syncVersion", 1)
        v.put("provisional", 0); v.put("localDirty", 0)
        v.put("searchText", org.tix.checkin.core.scan.LocalSearch.indexText(name, code, section, row, seat, null))
        assertTrue(db.insert("tickets", 0, v) != -1L)
    }

    private fun ftsIds(db: SupportSQLiteDatabase, match: String): List<String> =
        db.query("SELECT t.id FROM tickets t JOIN tickets_fts ON t.rowid = tickets_fts.docid WHERE tickets_fts MATCH ? ORDER BY t.id", arrayOf(match)).use {
            buildList { while (it.moveToNext()) add(it.getString(0)) }
        }

    @Test
    fun currentDatabaseOpensThroughRoomWithAllMigrations() {
        helper.createDatabase(dbName, 1).use { insertSampleRows(it) }

        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val room = Room.databaseBuilder(context, TixDatabase::class.java, dbName)
            .addMigrations(*ALL_MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        try {
            // Opening validates the schema against the entities; a query proves the file is usable.
            val rows = room.openHelper.writableDatabase.query("SELECT COUNT(*) FROM scan_journal").use {
                it.moveToFirst(); it.getInt(0)
            }
            assertEquals(1, rows)
        } finally {
            room.close()
        }
    }

    // Absolute path: Room 2.8's driver wrapper rejects a bare name under Robolectric.
    private val dbName: String =
        ApplicationProvider.getApplicationContext<android.content.Context>().getDatabasePath("tix-migration-test.db").absolutePath
}
