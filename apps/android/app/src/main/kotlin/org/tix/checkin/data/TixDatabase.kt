package org.tix.checkin.data

import androidx.room.Database
import androidx.room.RoomDatabase
import androidx.room.migration.Migration

@Database(
    entities = [
        DeviceConfigEntity::class, EventEntity::class, KeyEntity::class, TicketTypeEntity::class,
        CategoryEntity::class, EntranceEntity::class, SectionEntity::class, SyncStateEntity::class,
        TicketEntity::class, JournalEntity::class, LanStateEntity::class, TicketFtsEntity::class, LanScanAnswerEntity::class,
    ],
    version = 1,
    exportSchema = true,
)
abstract class TixDatabase : RoomDatabase() {
    abstract fun dao(): TixDao
}

/**
 * Every migration, in one place: the app and the migration test both use this list. Version 1 is the baseline of
 * release 0.1.0 (exported as app/schemas/.../1.json).
 *
 * Any later change of the schema MUST bump `version`, add a `Migration(n, n+1)` here, commit the newly exported
 * schema JSON and extend TixMigrationTest with a test for that step. Unsent scans live in this database: never add
 * a destructive fallback.
 */
val ALL_MIGRATIONS: Array<Migration> = arrayOf()
