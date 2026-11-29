# Datenbankschema

[English](DATABASE.md) | **Deutsch**

PostgreSQL 18 · Drizzle ORM · Schema `public` plus das kleine Schema `retained` · maßgebliche Quelle:
[`packages/db/src/schema`](../../packages/db/src/schema)

Die Migrationen liegen in [`packages/db/migrations`](../../packages/db/migrations) (sie werden beim Start der
Reihe nach angewendet; die nächste Schemaänderung bekommt die nächste freie Nummer):

| Migration                                       | Inhalt                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0000_extensions`                               | `pg_trgm` (unscharfe Suche über Namen / Gegenkonten der Bank)                                                                                                                                                                              |
| `0001_init`                                     | Alle Enums, Tabellen, Constraints und Indizes (von drizzle-kit erzeugt)                                                                                                                                                                    |
| `0002_triggers`                                 | Trigger zum Hochzählen von `tickets.sync_version`, GoBD-Unveränderlichkeits-Trigger für Rechnungen                                                                                                                                         |
| `0003_soft_remove_sections_rows`                | `removed_at` an Blöcken und Reihen (Veranstaltungspläne bleiben nach Verkaufsstart bearbeitbar); eindeutige Namen/Bezeichnungen nur unter nicht entfernten Zeilen                                                                          |
| `0004_symbols_section_flags_category_discounts` | SVG-Symbolbibliothek, Sitzsymbole, Anzeige-Flags für Blöcke (`show_name_on_map`, `show_label_on_ticket`), Tarifrabatte pro Kategorie                                                                                                       |
| `0005_venue_maps_url`                           | Optionaler Google-Maps-Link pro Spielstätte (`venues.maps_url`), vom Shop genutzt                                                                                                                                                          |
| `0006_companion_seats`                          | Zuordnung Begleitplatz → Rollstuhlplatz (`seats.companion_of_seat_id`), Überschreibung pro Veranstaltung `events.companion_requires_wheelchair`                                                                                            |
| `0007_event_description_position`               | Layout der Veranstaltungsseite: Beschreibung über oder unter dem Sitzplan (`events.description_position`)                                                                                                                                  |
| `0008_event_page_layout`                        | Designer der Veranstaltungsseite: Blockreihenfolge `events.page_layout` (Drag & Drop) und `events.info_boxes`; übernimmt 0007                                                                                                              |
| `0009_drop_description_position`                | Entfernt `events.description_position` (ersetzt durch `page_layout`)                                                                                                                                                                       |
| `0010_page_layout_rows`                         | Layout der Veranstaltungsseite als Reihen nebeneinanderstehender Blöcke (`[[{ref, span}]]`); ältere flache Layouts werden beim Lesen umgewandelt                                                                                           |
| `0011_event_customer_accounts`                  | Pro Veranstaltung: Anmeldung / Registrierung in der Kasse ausblenden (`events.customer_accounts_enabled`)                                                                                                                                  |
| `0012_event_bank_transfer_auto_cancel`          | Pro Veranstaltung: automatische Vorkasse-Stornierung erben / eigene Tage / aus (`events.bank_transfer_auto_cancel`)                                                                                                                        |
| `0013_event_shop_sort_order`                    | Manuelle Reihenfolge der Veranstaltungen im Shop (`events.shop_sort_order`)                                                                                                                                                                |
| `0014_refund_workflow`                          | Erstattungsablauf für bezahlte Bestellungen (Erstattungsarten, Versuche, IBAN/Name des Zahlers, Gebührenerstattung), `invoice_supersessions`, `orders.paid_cycle`                                                                          |
| `0015_box_office_orders`                        | Abendkassen- und Freikarten-Bestellungen ohne Käufer (`orders.customer_id` / `email` außerhalb von ONLINE nullable); Gebühren ohne Kanal = ONLINE                                                                                          |
| `0016_admin_security`                           | Admin-Einladungen und Passwort-Resets (`admin_tokens`), TOTP-Wiederherstellungscodes (`admin_recovery_codes`), Schutz gegen TOTP-Wiederverwendung                                                                                          |
| `0017_seatmap_category_templates`               | Preiskategorie-Vorlagen von Saalplänen (`seat_map_categories`)                                                                                                                                                                             |
| `0018_gdpr_order_anonymization`                 | Anonymisierung und Aufbewahrung von Bestellungen (`orders.anonymized_at`, `personal_data_retained_until`)                                                                                                                                  |
| `0019_retained_erasures`                        | Schema `retained` mit dem DSGVO-Löschregister `retained.erasures` (nicht Teil von Backups)                                                                                                                                                 |
| `0020_admin_dashboard_preferences`              | Dashboard-Einstellungen pro Admin, Index auf `orders.paid_at`                                                                                                                                                                              |
| `0021_order_adjustments`                        | Tarif-Upgrades mit Nachzahlung (`order_adjustments`, `payments.adjustment_id`)                                                                                                                                                             |
| `0022_admin_email_verified`                     | Bestätigte Admin-E-Mail, Shop-Sitzung mit einem Admin verknüpft (ein Login für Shop und Admin)                                                                                                                                             |
| `0023_additional_payment_cancelled`             | E-Mail-Vorlagenschlüssel für stornierte Nachzahlungen                                                                                                                                                                                      |
| `0024_additional_payment_received`              | E-Mail-Vorlagenschlüssel für eingegangene Nachzahlungen                                                                                                                                                                                    |
| `0025_content_translations`                     | `translations` als JSONB an Veranstaltungen, Spielstätten, Planelementen, Kategorien, Tarifen, Gebühren und Warteraum-Texten                                                                                                               |
| `0026_seat_map_category_translations`           | `translations` an `seat_map_categories`                                                                                                                                                                                                    |
| `0027_refund_batches`                           | Erstattungen einer Stornierung teilen sich einen Stapel (`refunds.batch_id`), Erstattung von Überzahlungen, durch Guthaben beglichene Nachzahlungen                                                                                        |
| `0028_scanner_api`                              | Geräte-API der Scanner: `tickets.sync_xid` + Touch-Trigger, `device_pairing_code_events`, `event_scanner_secrets`, `scanner_apk_releases`, `scanner_sync_state`                                                                            |
| `0029_scanner_device_archive`                   | Archivierte (gelöschte) Scanner-Geräte (`scanner_devices.deleted_at`)                                                                                                                                                                      |
| `0030_refund_reconcile_state`                   | Dauerhafte Markierung für den Abgleich der PayPal-Erstattungen nach einer Wiederherstellung (`refund_reconcile_state`)                                                                                                                     |
| `0031_ticket_sync_seq_qualified`                | Schema-qualifizierte Sequenz im Ticket-Sync-Trigger (Wiederherstellungen mit leerem `search_path`)                                                                                                                                         |
| `0032_orders_cart_session_idx`                  | Index auf die Warenkorb-Sitzung von Bestellungen; eine Bankzuordnung pro Zahlung                                                                                                                                                           |
| `0033_media_variants`                           | AVIF-/WebP-Varianten von Uploads (`media_asset_variants`), normalisierte Originale                                                                                                                                                         |
| `0034_public_map_generation`                    | `events.public_map_generation`, von Triggern auf Preise / Tarife hochgezählt (Cache-Schlüssel des Sitzplans)                                                                                                                               |
| `0035_test_orders`                              | Testkäufe von Super-Admins (`orders.is_test`, `test_hidden_at`, `events.had_test_orders`)                                                                                                                                                  |
| `0036_seo_noindex`                              | Ausschluss von Suchmaschinen pro Veranstaltung (`events.seo_noindex`)                                                                                                                                                                      |
| `0037_price_category_best_available`            | Bestplatzbuchung pro Preiskategorie (`price_categories.best_available_enabled`)                                                                                                                                                            |
| `0038_customers_search_trgm`                    | Trigramm-Indizes für die Kundensuche                                                                                                                                                                                                       |
| `0039_features_round5`                          | Admin-Warnungen (`admin_alerts`), Rabattcodes (`discount_codes`, `order_discounts`), Ticket-Selbstverwaltung (`ticket_changes`, `tickets.holder_email`), Warteliste (`waitlist_entries`, `retained.waitlist_removals`), Zahlungsart `FREE` |
| `0040_admin_passkeys`                           | WebAuthn-Passkeys der Admins (`admin_passkeys`)                                                                                                                                                                                            |
| `0041_waitlist_trigger_any_category`            | Warteliste pro Kategorie oder für die ganze Veranstaltung (`events.waitlist_trigger`)                                                                                                                                                      |
| `0042_access_redemption_unique_token_version`   | Eine Zugangscode-Einlösung pro Sitzung (Unique-Index), `orders.token_version` (widerrufbare Gast-Links)                                                                                                                                    |
| `0043_event_cancellation_communication`         | Assistent für Veranstaltungsabsagen und Mailings (`event_cancellation_runs`, `event_mailings`, `event_mailing_recipients`), Spalten für Verschiebungen, neue E-Mail-Vorlagenschlüssel                                                      |
| `0044_email_status_skipped`                     | E-Mail-Status `SKIPPED`                                                                                                                                                                                                                    |
| `0045_wallet_google_images`                     | Eigene Google-Wallet-Bilder in `wallet_pass_designs`                                                                                                                                                                                       |
| `0046_customer_email_change_mails`              | E-Mail-Vorlagenschlüssel für die Änderung der Kunden-E-Mail                                                                                                                                                                                |
| `0047_event_seating_mode`                       | `events.seating_mode` SEATED / ADMISSION; Spielstätte nur bei ADMISSION-Veranstaltungen optional                                                                                                                                           |

## Konventionen

- **Primärschlüssel:** `uuid DEFAULT uuidv7()` (zeitlich sortiert, in PostgreSQL 18 eingebaut).
- **Geld:** ganzzahlige Cent (`integer`), nie Gleitkomma. Preise sind **brutto** (B2C); die Aufteilung in Netto und
  Steuer wird pro Zeile gespeichert.
- **Prozentwerte:** Basispunkte (`1900` = 19,00 %).
- **Zeitstempel:** `timestamptz`; jede veränderliche Tabelle hat `created_at` / `updated_at`.
- **Enums:** PostgreSQL-Enum-Typen, erzeugt aus den Tupeln in
  [`packages/shared/src/enums.ts`](../../packages/shared/src/enums.ts) (einzige Quelle für DB, Zod und UI).
- **JSONB:** typisiert über `$type<…>()` mit Zod-Schemas in `packages/shared/src/schemas` (Sitzplan-Geometrie,
  Ticket-Layouts, Konfiguration der Bank-Adapter, Einstellungen).
- **Geheimnisse im Ruhezustand:** AES-256-GCM-Umschläge (`v1.<keyId>.<iv>.<tag>.<ciphertext>`), an einen
  Kontext-String gebunden; der Schlüsselbund in `APP_ENCRYPTION_KEYS` unterstützt Rotation.
- **Tokens:** Admin- und Kundensitzungen, E-Mail-Tokens von Admins und Kunden, Wiederherstellungscodes,
  API-Tokens der Geräte und Kopplungscodes werden nur als SHA-256-Hashes gespeichert.

## Regeln für Migrationen

- Eine veröffentlichte Migration wird nie bearbeitet; Schemaänderungen kommen in die nächste Nummer.
- Constraints auf großen Tabellen (`CHECK`, `FOREIGN KEY`) werden als `NOT VALID` angelegt und danach mit
  `ALTER TABLE ... VALIDATE CONSTRAINT` geprüft; das nimmt nur eine leichte Sperre, statt Schreibzugriffe während
  eines kompletten Scans zu blockieren.
- Große Index-Builds kommen in eine eigene Migrationsdatei (damit sich ein langsamer Build nie in einer fremden
  Änderung versteckt). Hinweis: Der Runner wendet alle ausstehenden Migrationen in EINER Transaktion an, in der
  `CREATE INDEX CONCURRENTLY` nicht erlaubt ist. Eine wirklich große Tabelle braucht daher zuerst einen
  nicht-transaktionalen Migrationsschritt im Runner (`packages/db/src/migrate.ts`); bis dahin den Index-Build in
  einer eigenen Datei halten und seine Dauer testen.
- Eine Migration, die zu lange auf eine Sperre wartet, wird wiederholt und schließlich mit einem Hinweis
  abgebrochen (siehe `packages/db/src/migrate.ts`).

## Fachbereiche

### Identität und Audit

| Tabelle                | Zweck                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin_users`          | Backoffice-Konten, `roles admin_role[]` (SUPER_ADMIN, EVENT_MANAGER, FINANCE, DOOR_STAFF), Argon2id-Hash, Sperrzähler, optional TOTP, Einstellungen für Warnungen und Dashboard |
| `admin_passkeys`       | WebAuthn-Passkeys (öffentlicher Schlüssel, Signaturzähler)                                                                                                                      |
| `admin_recovery_codes` | Einmal-Wiederherstellungscodes für den zweiten Faktor (gehasht)                                                                                                                 |
| `admin_tokens`         | Einmal-Links per E-Mail: Einladung, Passwort-Reset, E-Mail-Bestätigung (gehasht)                                                                                                |
| `admin_alerts`         | Verlauf der Admin-Warn-E-Mails; eine offene Zeile pro Problem                                                                                                                   |
| `admin_sessions`       | Serverseitige Admin-Sitzungen (Token-Hash als PK)                                                                                                                               |
| `audit_logs`           | Nur anhängbares Protokoll administrativer Änderungen (Akteur, Aktion, Objekt, vorher/nachher)                                                                                   |

### Konfiguration

| Tabelle                | Zweck                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `system_settings`      | Schlüssel-Wert-Speicher; Schlüssel und Schemas in der Registry `SETTINGS` definiert; geheime Schlüssel verschlüsselt |
| `media_assets`         | Katalog der hochgeladenen Dateien im Speicher                                                                        |
| `media_asset_variants` | AVIF-/WebP-Kopien eines Uploads in mehreren Breiten (abgeleitet, neu erzeugbar)                                      |
| `tax_rates`            | Umsatzsteuersätze inkl. gesetzlichem Rechnungshinweis; ein Standardsatz; frei bearbeitbar (jedes Land)               |
| `number_sequences`     | Lückenlose Zähler für Bestell-, Rechnungs- und Gutschriftnummern                                                     |

### Spielstätten und Sitzpläne

| Tabelle               | Zweck                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `venues`              | Ort inkl. GPS (Relevanz für Apple Wallet) und Zeitzone                                                                                                                                                                                                                   |
| `seat_maps`           | `TEMPLATE` = Saalplan einer Spielstätte; `EVENT` = Kopie pro Veranstaltung, die das Kontingent trägt, **jederzeit bearbeitbar**; `version` für Live-Neuladen. ADMISSION-Veranstaltungen nutzen einen verborgenen EVENT-Plan, dessen STANDING-Blöcke die Kontingente sind |
| `seat_map_categories` | Preiskategorie-Vorlagen (Name, Farbe) eines Saalplans; werden beim Anlegen einer Veranstaltung zu deren `price_categories`                                                                                                                                               |
| `seat_map_entrances`  | Eingänge; Blöcke und Scanner werden ihnen zugeordnet                                                                                                                                                                                                                     |
| `seat_map_sections`   | Blöcke: `SEATED` oder `STANDING` (Stehplatz-Polygon mit `capacity` / `allocated_count`)                                                                                                                                                                                  |
| `seat_map_rows`       | Reihen mit Generator-Geometrie (gerade / Bogen, Positionen der Beschriftung, Sitzausrichtung); `sort_order` ordnet von vorne nach hinten                                                                                                                                 |
| `seat_map_elements`   | Bühne, Tische, Text, Formen, Bilder, Ausgänge, Einrichtungen                                                                                                                                                                                                             |
| `seats`               | Sitzplatz mit Nachbarschafts-`position` (Einzelplatz-Regel, Bestplatzbuchung), Koordinaten, Kategorie, Barrierefreiheits-Flags, Sperrgrund, `removed_at`                                                                                                                 |
| `svg_symbols`         | Symbolbibliothek: Sitzformen und Element-Icons (bereinigtes SVG, `colorize` → folgt der Farbe von Sitz/Element); eingebaute Symbole per `builtin_key` gesät                                                                                                              |

### Veranstaltungen, Preise und Zugang

| Tabelle                                    | Zweck                                                                                                                                                                                                           |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event_series`                             | Gruppierung von Veranstaltungen                                                                                                                                                                                 |
| `events`                                   | Veranstaltung inkl. Verkaufszeiträumen, Währung, Steuersatz, `seating_mode` (SEATED / ADMISSION; Spielstätte nur bei ADMISSION optional), nullable **Überschreibungen** globaler Einstellungen (`NULL` = erben) |
| `price_categories`                         | Farbe, Grundpreis, Limit pro Bestellung, optionale Überschreibung der Ticketvorlage                                                                                                                             |
| `ticket_types`                             | Tarife (normal / ermäßigt / Rollstuhl / Begleitung): Rabattregel, `requires_proof_at_entry` + Scanner-Warnung, benötigte Platzeigenschaft, Kanäle                                                               |
| `price_category_ticket_types`              | Verfügbarkeitsmatrix Kategorie × Tarif; pro Zelle optional Festpreis oder kategoriespezifischer Rabatt                                                                                                          |
| `fees`                                     | Globale Gebühren und Anpassungen pro Veranstaltung (siehe _Ermittlung der Gebühren_)                                                                                                                            |
| `event_signing_keys`                       | Ed25519-Schlüsselpaare für offline prüfbare QR-Codes (privater Schlüssel verschlüsselt, einer ACTIVE pro Veranstaltung)                                                                                         |
| `queue_configs`                            | Warteraum-Konfiguration; `event_id IS NULL` = globaler Standard                                                                                                                                                 |
| `queue_announcements`                      | Durchsagen des Veranstalters, die in den Warteraum gesendet werden                                                                                                                                              |
| `access_codes` / `access_code_redemptions` | VIP- / Vorverkaufscodes (ein- oder mehrfach nutzbar, Warteschlange überspringen, Vorverkaufszugang, Ticketlimits)                                                                                               |

### Kunden, Bestellungen, Zahlungen, Rechnungen

| Tabelle                      | Zweck                                                                                                                                                                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `customers`                  | Ein Datensatz pro E-Mail-Adresse (ohne Beachtung der Groß-/Kleinschreibung). Gastbestellung ohne Passwort; optionales Konto (`password_hash`, `email_verified_at`)                                                                       |
| `customer_sessions`          | Sitzungen von Kundenkonten (Token-Hash als PK)                                                                                                                                                                                           |
| `customer_tokens`            | Einmal-Tokens: E-Mail-Bestätigung, Passwort-Reset, Anmeldelink                                                                                                                                                                           |
| `orders`                     | Bestellung über **mehrere Veranstaltungen**: Kanal (ONLINE / BOX_OFFICE / ADMIN), Snapshot der Käuferdaten, Summen, Vorkasse-Felder (Verwendungszweck, Fälligkeit, Erinnerungen, automatische Stornierung, reserviert halten), Test-Flag |
| `order_items`                | Eine Zeile pro eingelassener Person (Sitz- oder Stehplatz) **beliebiger Veranstaltungen**; Tarif im Warenkorb gewählt; Zugangscode pro Position; alle Bezeichnungen/Preise als Snapshot                                                  |
| `order_fees`                 | Gebührenzeilen: `event_id` bei PER_TICKET- / PER_EVENT-Gebühren, `NULL` bei PER_ORDER-Gebühren                                                                                                                                           |
| `tickets`                    | Ausgestellte Tickets mit signiertem QR-Inhalt, Inhaber, Objektschlüsseln für Wallet/PDF, denormalisiertem Check-in-Status, `sync_version` / `sync_xid`                                                                                   |
| `ticket_changes`             | Verlauf der Inhaberwechsel (Namensänderung, Weitergabe) pro Bestellposition                                                                                                                                                              |
| `order_adjustments`          | Nachzahlung einer bezahlten Bestellung (Tarif-Upgrade); höchstens eine offene pro Bestellung                                                                                                                                             |
| `payments`                   | PayPal-Captures, Überweisungen, Bar-/Kartenzahlungen an der Abendkasse                                                                                                                                                                   |
| `refund_reconcile_state`     | Singleton-Markierung: PayPal-Erstattungen müssen nach einer Wiederherstellung abgeglichen werden                                                                                                                                         |
| `refunds` / `refund_items`   | Voll- / Teilerstattungen (z. B. eine Veranstaltung einer Bestellung über mehrere Veranstaltungen), mit Gutschriften verknüpft                                                                                                            |
| `invoices` / `invoice_lines` | Unveränderliche Rechnungen und Gutschriften; Leistungsdatum pro Zeile (mehrere Vorstellungen pro Rechnung)                                                                                                                               |
| `invoice_supersessions`      | Rechnungen, die nach einer rückgängig gemachten Bankzuordnung vollständig durch eine Gutschrift aufgehoben wurden (die Rechnung selbst ist unveränderlich)                                                                               |
| `order_history`              | Zeitleiste der Bestellung / Verlauf der Zustandsmaschine                                                                                                                                                                                 |
| `webhook_events`             | Idempotenter Eingang für Webhooks der Zahlungsanbieter                                                                                                                                                                                   |

### Rabatte, Warteliste und Veranstaltungskommunikation

| Tabelle                                       | Zweck                                                                                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `discount_codes`                              | Rabattcodes (FIXED pro Bestellung oder PERCENT), eingeschränkt auf Veranstaltungen / Kategorien; die Nutzung wird aus `order_discounts` aktiver Bestellungen gezählt |
| `order_discounts`                             | Von einer Bestellung genutzter Code (Snapshot, Betrag, Anteil auf Gebühren)                                                                                          |
| `waitlist_entries`                            | Warteliste pro Veranstaltung und Kategorie (Double-Opt-in, eine Benachrichtigung pro Verfügbarkeitswelle)                                                            |
| `event_cancellation_runs`                     | Fortschritts- und Audit-Datensatz des Assistenten für Veranstaltungsabsagen (höchstens einer läuft pro Veranstaltung)                                                |
| `event_mailings` / `event_mailing_recipients` | Sammel-E-Mails an die Käufer einer Veranstaltung (Nachricht, Verschiebung); jede Adresse höchstens einmal pro Mailing                                                |

### Banking und Abgleich

| Tabelle                        | Zweck                                                                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bank_accounts`                | Empfangskonten (IBAN/BIC geprüft), Standardkonto für die Zahlungshinweise                                                                                                     |
| `bank_connections`             | Adapter pro Konto: `FINTS`, `PSD2_FINAPI`, `FILE_IMPORT`, `IMAP` (`PSD2_GOCARDLESS` ist ein Altwert); Konfiguration als JSONB + verschlüsselte Zugangsdaten + Laufzeitzustand |
| `bank_sync_runs`               | Jeder Abruf- / Importlauf (höchstens einer läuft pro Verbindung)                                                                                                              |
| `bank_tan_challenges`          | PSD2-TAN-Abfragen, die im Admin angezeigt werden (die TAN selbst wird nie gespeichert)                                                                                        |
| `bank_statement_imports`       | Hochgeladene / per Mail eingegangene CAMT.052/053/054-, MT940/MT942- und CSV-Dateien (Deduplizierung per SHA-256)                                                             |
| `bank_transactions`            | Gebuchte Umsätze mit quellenübergreifender Deduplizierung per Fingerprint, Zuordnungsstatus, Klärungsgrund, Kandidaten                                                        |
| `bank_transaction_allocations` | Verknüpfungen Geld ↔ Bestellung (Teil- und Sammelzahlungen, rückgängig machbar)                                                                                               |

Abgleich (`packages/core/src/banking`): Jeder Adapter liefert dieselbe normalisierte Umsatzform, sodass der
`fingerprint` (Buchungsdatum, Betrag mit Vorzeichen, Währung, IBAN des Gegenkontos, die ersten 80 Buchstaben/Ziffern
des Verwendungszwecks + Vorkommensindex) dieselbe Buchung erkennt – egal ob sie über FinTS, finAPI, einen
camt-/MT940-/MT942-/CSV-Upload oder einen IMAP-Anhang kam.
**Vorläufige und zurückgehaltene Zeilen** (`packages/core/src/banking/holds.ts`, keine Schemaänderung): Manche
Zeilen werden mit Status `IGNORED` und gesetztem `raw_data.hold` gespeichert und nehmen dadurch nie an
Zuordnung, manueller Zuweisung oder automatischer Erfüllung teil (Matcher, manuelle Zuweisung und „Zuordnung
erneut ausführen" lehnen sie alle ab). `INTERIM` = MT942-Eintrag (eine vorgemerkte Gutschrift wird vielleicht nie
gebucht; sie hat einen eigenen Fingerprint-Namensraum, damit sie die endgültige Buchung nicht verdecken kann).
Kommt eine endgültige MT940-/camt-Buchung mit gleichem Betrag samt Vorzeichen und Währung, passender IBAN des
Gegenkontos, Buchungsdatum innerhalb von 7 Tagen und ähnlichem Verwendungszweck (oder, nach einer Umbuchung mit
geändertem Text, als einziger Kandidat mit dieser IBAN und diesem Betrag), erhält die vorläufige Zeile
`raw_data.supersededBy` = die endgültige Zeile. Garantie: Vorläufige Zeilen zählen nie als Geld. Grenze: Eine
vorläufige Zeile ohne endgültiges Gegenstück bleibt sichtbar, aber unbezahlt, und eine endgültige Buchung mit
abweichendem Betrag oder abweichender IBAN wird nicht verknüpft (sie ist einfach eine neue Buchung).
`POSSIBLE_DUPLICATE` / `NO_BOOKING_DATE` (nur camt.054) sind Einträge, die ein Admin freigeben muss („kein
Duplikat" = Zuordnung erneut ausführen): Ersterer sieht genauso aus wie ein Eintrag einer früheren camt.054-Datei
und hat keine Referenz, die sie unterscheidet, Letzterem fehlen ein Buchungsdatum und jede AcctSvcrRef /
EndToEndId. Innerhalb der camt-Familie ist ein Eintrag mit gleicher AcctSvcrRef (oder EndToEndId + Datum) +
Betrag + IBAN + Detailindex wie bei einem früheren Import ein Duplikat; bei unterschiedlichen Referenzen zählen
zwei gleich aussehende Zahlungen beide. Grenzen: Eine echte zweite Zahlung, die in einer camt.054-Datei
eintrifft, nachdem dieselbe Buchung aus camt.053 / MT940 / FinTS importiert wurde, ist nicht unterscheidbar und
wird als dieselbe Buchung behandelt (quellenübergreifende Deduplizierung per Fingerprint). `AGGREGATE` = ein
camt.052/053-Sammeleintrag (mehrere `TxDtls` ohne Aufteilung nach Betrag, oder `NbOfTxs` > 1), dessen
camt.054-Einzelzeilen vom selben Tag genau seinen Betrag ergeben: Die Sammelzeile wird zurückgehalten, die
Einzelzeilen zählen; eine teilweise oder anders gruppierte Abdeckung wird nicht erkannt und kann doppelt zählen,
prüfe Sammelbuchungen also, wenn du beides importierst. Dieselbe camt.054-Nachricht, erneut mit anderen Bytes
gesendet, wird übersprungen, wenn Benachrichtigungs-ID, Anzahl der Einträge und Zeitraum einem früheren Import
entsprechen.

Gutschriften werden über den Verwendungszweck (Luhn-Prüfziffer) und den Betrag zugeordnet (Einstellung
`bankTransfer.autoMatchToleranceCents`); alles andere wird zum Klärfall mit `review_reason` und bewerteten
`match_candidates`. Besonderheiten der Adapter:

- `FINTS` – `config` enthält Server-URL, Bankleitzahl, Login, TAN-Verfahren/-Medium und die
  **FinTS-Produktregistrierungsnummer** (`productId`, pro Verbindung im Admin-Bereich eingetragen, nie im Code);
  die PIN liegt in `credentials_encrypted`; `state` hält die Parameterdaten der Bank (BPD/UPD, System-ID) und die
  angebotenen TAN-Verfahren. TAN-Abfragen warten im Worker (im selben FinTS-Dialog), bis der Admin antwortet; die
  TAN läuft nur über einen kurzlebigen, verschlüsselten Redis-Schlüssel.
- `PSD2_FINAPI` – Client-ID in `config`, Client-Secret + erzeugtes finAPI-Benutzerpasswort in
  `credentials_encrypted`; `state` hält die IDs von finAPI-Benutzer, Bankverbindung und Konten sowie das offene
  Web-Formular; `consent_expires_at` spiegelt die PSD2-Einwilligung.
- `FILE_IMPORT` / `IMAP` – CSV-Profil (Trennzeichen, Kodierung, Datums-/Dezimalformat, optionale
  Spaltenzuordnung); die Originale werden im Bucket documents unter `bank-statements/` abgelegt. `IMAP` verlangt
  zusätzlich `senderAllowlist` (Adressen oder `@domain`; eine Verbindung mit leerer Liste importiert nicht und
  zeigt einen Fehler). Übersprungene Mails (fremder Absender, Betreff passt nicht, zu groß) erhalten das Keyword
  `$TixSkipped` (entferne es, damit eine Mail erneut gelesen wird). Umsätze werden nur dann automatisch
  zugeordnet, wenn der oberste `Authentication-Results`-Header `dkim=pass` oder `spf=pass` passend zur
  freigegebenen Absenderdomain zeigt; sonst tragen sie `raw_data.untrustedSource` und landen immer in den
  Klärfällen. camt-Dateien mit DOCTYPE-/ENTITY-Deklaration oder über 20 MB werden abgelehnt.

### Vorlagen und Kommunikation

| Tabelle               | Zweck                                                                             |
| --------------------- | --------------------------------------------------------------------------------- |
| `ticket_templates`    | Layouts der PDF-Tickets (Layout als JSONB, Seitengröße in mm, Hintergrund-Asset)  |
| `wallet_pass_designs` | Farben und Bilder für Apple/Google Wallet (globaler Standard + pro Veranstaltung) |
| `email_templates`     | Vorlagen pro Schlüssel / Veranstaltung / Sprache mit `{{placeholders}}`           |
| `email_messages`      | Outbox + Versandprotokoll                                                         |

### Check-in

| Tabelle                      | Zweck                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `scanner_devices`            | Gekoppelte Android-Geräte (Token-Hash; gesperrte Geräte können über `deleted_at` archiviert werden)          |
| `scanner_device_events`      | Zuordnung Gerät ↔ Veranstaltung inkl. Eingang                                                                |
| `device_pairing_codes`       | Einmal-QR-Codes zum Koppeln                                                                                  |
| `device_pairing_code_events` | Veranstaltungen (Eingang, Recht zum Auschecken), die ein Kopplungscode gewährt                               |
| `event_scanner_secrets`      | LAN-Geheimnis der Scanner pro Veranstaltung (verschlüsselt; beim Sperren / Entfernen der Zuordnung gelöscht) |
| `scanner_sync_state`         | Singleton mit der Sync-Epoche; eine Wiederherstellung wechselt sie, damit die Geräte neu synchronisieren     |
| `scanner_apk_releases`       | Hochgeladene signierte APKs der Check-in-App                                                                 |
| `check_in_logs`              | Unveränderliches Scan-Journal; `(device_id, client_scan_id)` macht Offline-Uploads idempotent                |

### Schema `retained`

Nicht Teil eines Backups und von einer Wiederherstellung unberührt (siehe
[BACKUP.de.md](../operations/BACKUP.de.md#dsgvo)).

| Tabelle                      | Zweck                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| `retained.erasures`          | DSGVO-Löschregister (nur Kunden-IDs und Zeitstempel), wird nach einer Wiederherstellung erneut angewendet |
| `retained.waitlist_removals` | IDs auf Wunsch entfernter Wartelisten-Einträge, werden nach einer Wiederherstellung erneut angewendet     |

## Von PostgreSQL erzwungene Integritätsgarantien

Sie gelten auch dann, wenn Anwendungscode oder die Redis-Schicht sich falsch verhalten. Die meisten davon sind abgedeckt durch
[`packages/db/test/schema.integration.test.ts`](../../packages/db/test/schema.integration.test.ts) und die
Integrationstests in `packages/core/test`.

| Garantie                                                  | Mechanismus                                                                                                                                                                                               |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ein Platz kann nie doppelt verkauft werden                | Partieller Unique-Index `order_items_active_seat_uq` auf `seat_id` bei Status ∈ {PENDING, CONFIRMED} (Test: 8 gleichzeitige Buchungen → genau 1 erfolgreich)                                              |
| Stornierte / erstattete Positionen geben den Platz frei   | Derselbe Index ignoriert CANCELLED- / REFUNDED-Zeilen                                                                                                                                                     |
| Stehplatzbereiche werden nie überbucht                    | `UPDATE … SET allocated_count = allocated_count + n WHERE allocated_count + n <= capacity` + CHECK-Constraint                                                                                             |
| Verkaufte Plätze werden nie aus einem Plan gelöscht       | `ON DELETE RESTRICT` (SQLSTATE 23001); der Editor entfernt weich über `removed_at` und gibt Bezeichnung/Position für einen Ersatzplatz frei                                                               |
| Zugangscodes werden nie über das Limit eingelöst          | CHECK `redemption_count <= max_redemptions` (+ bedingtes UPDATE)                                                                                                                                          |
| Rechnungsnummern sind lückenlos                           | UPSERT mit Zeilensperre auf `number_sequences` innerhalb der fachlichen Transaktion; ein Rollback gibt die Nummer frei                                                                                    |
| Veranstaltungen nutzen nur EVENT-Sitzpläne                | Zusammengesetzter FK `(seat_map_id, seat_map_kind='EVENT')` → `seat_maps(id, kind)`                                                                                                                       |
| Bestellsummen sind konsistent                             | CHECKs: `total = subtotal − discount + fees`, `gross = net + tax`, erstattet ≤ bezahlt                                                                                                                    |
| Gebühren-Geltungsbereiche sind konsistent                 | PER_ORDER-Gebühren nur global und mit ausdrücklichem Steuersatz; eine Überschreibung pro globaler Gebühr und Veranstaltung; PER_ORDER-Zeilen tragen keine Veranstaltung                                   |
| Ein Kunde pro E-Mail-Adresse                              | Unique-Index auf `lower(email)`; ein Konto erfordert `account_created_at`                                                                                                                                 |
| Rechnungen sind unveränderlich (GoBD)                     | Trigger lehnt UPDATE/DELETE ab; nur der PDF-Schlüssel darf einmal gesetzt werden                                                                                                                          |
| Scanner-Deltas verpassen keine Änderung                   | Trigger vergibt bei jeder relevanten Ticketänderung eine neue `sync_version` (Sequenz) und `sync_xid` (Transaktions-ID); Änderungen an Bestellpositionen, Nachzahlungen und Plätzen berühren ihre Tickets |
| Ein gültiges Ticket pro Bestellposition                   | Partieller Unique-Index auf `tickets(order_item_id) WHERE status = 'VALID'`                                                                                                                               |
| Bankumsätze werden einmal importiert                      | Unique `(bank_account_id, fingerprint)`; Auszugsdateien eindeutig per SHA-256                                                                                                                             |
| Eine Zahlung wird einmal zugeordnet                       | Unique-Index auf `bank_transaction_allocations(payment_id)`                                                                                                                                               |
| Eine offene Nachzahlung pro Bestellung                    | Partieller Unique-Index `order_adjustments_one_open_uq`                                                                                                                                                   |
| Ein Zugangscode wird einmal pro Sitzung eingelöst         | Unique-Index `access_code_redemptions_code_session_uq`                                                                                                                                                    |
| Veranstaltungen mit Sitzplan haben immer eine Spielstätte | CHECK `events_seated_has_venue`                                                                                                                                                                           |

Schutzgeländer auf Verbindungsebene (pro Pool gesetzt): `statement_timeout` 15 s, `lock_timeout` 5 s,
`idle_in_transaction_session_timeout` 30 s. `withTransaction()` wiederholt Serialisierungsfehler und Deadlocks mit
zufällig gestreutem Backoff.

## Warenkorb über mehrere Veranstaltungen und Tarife

1. Kundinnen und Kunden wählen Sitz- / Stehplätze in beliebig vielen Veranstaltungen. Plätze werden in Redis pro
   Veranstaltung gesperrt; der Warenkorb (`cart:<session>`) listet alle Veranstaltungen und hält den Tarif pro
   Platz.
2. Tarife werden **nicht** im Sitzplan gewählt: Jeder Platz startet mit dem Standard-Tickettyp der Veranstaltung
   und wird im Warenkorb einzeln auf einen ermäßigten Tarif umgestellt.
3. Ermäßigungen werden nie online geprüft. `ticket_types.requires_proof_at_entry` lässt den Scanner am Einlass
   eine GELBE Warnung mit `scanner_warning` anzeigen.
4. Der Bestellabschluss legt in einer ACID-Transaktion eine Bestellung mit `order_items` für alle
   Veranstaltungen an. Alle Positionen müssen dieselbe Währung haben. Limits (pro Bestellung, pro Kunde, pro
   Zugangscode) werden pro Veranstaltung ausgewertet.

## Kundenkonten

Gäste kaufen ohne Konto; die Bestellung wird mit der `customers`-Zeile ihrer E-Mail-Adresse verknüpft. Eine
spätere Registrierung setzt ein Passwort auf genau dieser Zeile – weil dadurch alle früheren Bestellungen der
Adresse sichtbar würden, werden Bestellungen erst angezeigt, nachdem die E-Mail-Adresse bestätigt wurde
(`email_verified_at`). Anmeldelinks, Passwort-Resets und Bestätigung nutzen `customer_tokens`.

## Lebenszyklus einer Bestellung

| Status               | Bedeutung / Übergang                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `PENDING`            | Online-Zahlung läuft (PayPal). Läuft nach `paypal.approvalTimeoutSeconds` ab (Plätze werden freigegeben)                          |
| `AWAITING_PAYMENT`   | Vorkasse: Verwendungszweck + Fälligkeit gesetzt; Erinnerung bei `next_reminder_at`, automatische Stornierung bei `auto_cancel_at` |
| `PAID`               | Vollständig bezahlt (`amount_paid >= total_gross`); Positionen `CONFIRMED`, Rechnung + Bestätigung eingereiht                     |
| `CANCELLED`          | Unbezahlte Bestellung storniert (Admin, Kunde, Mahnwesen) – Positionen `CANCELLED`, Plätze / Stehplatzkapazität freigegeben       |
| `EXPIRED`            | Abgebrochene Online-Zahlung                                                                                                       |
| `REFUNDED`           | Nach der Zahlung vollständig erstattet (auch Stornierung einer bezahlten Bestellung)                                              |
| `PARTIALLY_REFUNDED` | Einzelne Positionen / ein Teilbetrag erstattet, die übrigen Tickets bleiben gültig                                                |

- **Verwendungszweck** `PREFIX-YYYY-NNNNNN-C`: zufällige sechsstellige Zahl pro Jahr, `C` = Luhn-Prüfziffer über
  Jahr + Zahl (erkennt Tippfehler und Zahlendreher). Eindeutig pro Bestellung.
- **Vorkasse-Termine** (Überschreibung der Veranstaltung ?? Einstellung `bankTransfer`; bei Bestellungen über
  mehrere Veranstaltungen gilt der strengste Wert): Fälligkeit = Tagesende nach `paymentTermDays` (Werktage ohne
  bundesweite und – falls eingestellt – regionale Feiertage von `holidayRegion`); Erinnerung am Morgen nach
  `reminderAfterDays`; automatische Stornierung am Ende des Tages `cancelAfterDays` (leer = aus; pro
  Veranstaltung erben / eigene Tage / aus) – nie später als der Beginn der ersten Veranstaltung. `keep_reserved`
  oder eine Teilzahlung stoppt die automatische Stornierung (stattdessen wird sie im Admin angezeigt).
- **Beim Bestellabschluss geprüfte Limits** (in der Bestelltransaktion, mit Zeilensperren auf Kunde und
  Zugangscode): `max_tickets_per_customer` pro Veranstaltung über alle aktiven Bestellungen der E-Mail-Adresse,
  `access_codes.max_tickets_total` über alle Bestellungen. Ein Begleitplatz, der ohne seinen Rollstuhlplatz
  gekauft wird, setzt voraus, dass dieser Platz an dieselbe E-Mail-Adresse VERKAUFT ist.
- **Zahlungsarten**: `PAYPAL`, `BANK_TRANSFER`, `CASH`, `CARD`, `COMPLIMENTARY` und `FREE` (Online-Bestellung über
  0,00, z. B. nach einem 100-%-Rabattcode; es wurde nichts bezahlt).
- **Zahlungen**: `payments.provider_order_id` hält die PayPal-Order eines Versuchs (`CREATED` → `APPROVED`
  (Capture ausstehend) → `CAPTURED` / `FAILED` / `CANCELLED`); Captures sind über `provider_capture_id` idempotent,
  Bankzahlungen über `bank_transaction_id`.

## Ermittlung der Gebühren

Gebühren sind globale Standardwerte, die pro Veranstaltung angepasst werden können:

| Zeile                                              | Bedeutung                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `event_id IS NULL`, Geltung PER_TICKET / PER_EVENT | Globaler Standard, gilt für jede Veranstaltung                                                    |
| `event_id IS NULL`, Geltung PER_ORDER              | Einmal pro Bestellung berechnet, egal wie viele Veranstaltungen sie enthält                       |
| `event_id` + `overrides_fee_id`                    | Veranstaltungsspezifische Anpassung einer globalen Gebühr (anderer Wert, oder inaktiv = erlassen) |
| `event_id`, keine Überschreibung                   | Zusätzliche Gebühr nur für diese Veranstaltung                                                    |

Wirksame Gebühren einer Veranstaltung = aktive globale Gebühren, die die Veranstaltung nicht überschreibt + die
aktiven Überschreibungen und Zusatzgebühren der Veranstaltung. PER_EVENT-Gebühren werden einmal pro Bestellung
und Veranstaltung berechnet. PER_ORDER-Gebühren lassen sich nicht pro Veranstaltung überschreiben.
`payment_methods` beschränkt eine Gebühr auf Zahlungsarten (z. B. ein PayPal-Aufschlag) – die Kasse zeigt
deshalb die Summe pro Zahlungsart. PERCENT-Gebühren werden auf den Ticketpreis (PER_TICKET), die Zwischensumme
der Veranstaltung (PER_EVENT) oder die Ticketsumme der Bestellung (PER_ORDER) berechnet; `tax_rate_id` NULL = der
Umsatzsteuersatz der Veranstaltung.

## Wirksamer Platzstatus

Nicht als Spalte gespeichert, sondern in dieser Reihenfolge abgeleitet:

1. `seats.removed_at IS NOT NULL` → nicht Teil des Plans (wird nicht gezeichnet)
2. `seats.block_reason IS NOT NULL` → **BLOCKED** (gesperrt)
3. aktive `order_items`-Zeile mit `CONFIRMED` → **SOLD** (verkauft)
4. aktive `order_items`-Zeile mit `PENDING` → **RESERVED** (Vorkasse / Zahlung läuft)
5. Redis-Schlüssel `seatLock(eventId, seatId)` existiert → **LOCKED** (in einem Warenkorb)
6. sonst → **AVAILABLE** (frei)

## Ermittlung der Konfiguration

Globale Einstellungen liegen in `system_settings` (geprüft über die Registry `SETTINGS`). Veranstaltungen haben
nullable Überschreibungsspalten (`max_tickets_per_order`, `cart_lock_ttl_seconds`,
`bank_transfer_cancel_after_days`, …). Wirksamer Wert = Überschreibung der Veranstaltung ?? globale Einstellung.
Bei einer Vorkasse-Bestellung über mehrere Veranstaltungen gilt der strengste Wert aller enthaltenen
Veranstaltungen (früheste Fälligkeit; Vorkasse nicht verfügbar, wenn eine Veranstaltung zu nah ist).
Warteraum-Konfiguration: Zeile der Veranstaltung in `queue_configs` ?? globale Zeile.
`events.customer_accounts_enabled` kann Anmeldung / Registrierung in der Kasse einer Veranstaltung nur
ausblenden (`false`); `NULL` folgt `customerAccounts.enabled`. Wo Konten ausgeblendet sind, ist die
Gastbestellung immer erlaubt.
