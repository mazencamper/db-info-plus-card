# DB Info Plus Card

Dashboard cards for the [DB Info Plus](https://github.com/mazencamper/db_info_plus) integration, in the look of bahn.de. A fork of [DB Info Card](https://github.com/EiS94/db-info-card) by EiS94 (MIT); the original `entity_prefix` mode for DB Info routes still works.

> 🇩🇪 Deutsch: [siehe unten](#deutsch)

![Search, results with bell and alert settings](https://raw.githubusercontent.com/mazencamper/db-info-plus-card/main/images/screenshot_search_settings.png)

![Saved trips with live status and alerts per trip](https://raw.githubusercontent.com/mazencamper/db-info-plus-card/main/images/screenshot_saved_trips.png)

All cards are in the card picker (*Add card › search "DB Info Plus"*) and have a visual editor.

| Card | Type | What it shows |
|---|---|---|
| DB Info Plus – Fahrt suchen | `custom:db-info-plus-search-card` | Start, destination (with places and ⌖ current location), departure / arrival, time, *Now*, *Search* |
| DB Info Plus – Verbindungen | `custom:db-info-plus-results-card` | Search results with a 🔔 per connection. The bell opens a dialog: card, group, lead time, alerts |
| DB Info Plus – Gemerkte Fahrten | `custom:db-info-plus-saved-card` | Pinned trips with live status, day, time to leave, 🔔 (edit) and 🗑 (delete), grouped |
| DB Info Plus – Erinnerungen | `custom:db-info-plus-settings-card` | Master switch *Data fetching* + automatic updates per route, push, voice (script or TTS), language, times, *send test alert* |
| DB Info Plus – Route | `custom:db-info-plus-card` | A DB Info Plus route (`entity_prefix`) with a 🔔 per connection to pin it, or results / pinned trips |

Every card shows the time of the last data update at the top right (*Stand 21:14*); `show_updated: false` hides it. Pinned trips show where the first vehicle is shortly before you leave (*🚌 Bus 919: Marktstr. · noch 2 Halte*).

## Which trips a "Gemerkte Fahrten" card shows

In the editor, **Verbindung** offers every card name (category) and every single pinned trip – choose one or more. In YAML:

```yaml
type: custom:db-info-plus-saved-card
title: Way to work
category: Hinweg            # all trips of this card (or a list)
entities:                   # and / or single trips
  - sensor.fahrt_3
group: Mo & Mi              # optional: only this group
trips: 1,4                  # optional: by trip number
show_groups: true
```

Without any of them the card shows all pinned trips.

## Options (results / pinned cards)

| Option | Default | |
|---|---|---|
| `title` | – | Card title |
| `skin` | `db` | `db` or `db-compact` |
| `max_connections` | 10 / 50 | Number of rows |
| `delay_threshold` | 2 | Red from … minutes delay |
| `show_start`, `show_problems`, `hide_city` | | As in DB Info Card |
| `default_category`, `default_group` | | Pre-filled in the bell dialog (results and route cards) |
| `show_updated` | `true` | Time of the last update at the top right |

## Installation

HACS › ⋮ › *Custom repositories* › `https://github.com/mazencamper/db-info-plus-card`, category **Dashboard** › install. Or copy `db-info-plus-card.js` to `config/www/` and add `/local/db-info-plus-card.js` as a JavaScript module resource.

## Deutsch

Karten für die Integration DB Info Plus im Stil von bahn.de: Suche, Ergebnisse mit 🔔, Routen mit 🔔, gemerkte Fahrten (pro Karte wählbar, nach Gruppen, mit Position des Busses vor dem Einsteigen) und Einstellungen der Erinnerungen. Oben rechts steht in jeder Karte die Zeit der letzten Aktualisierung. Alle Karten sind in der Kartenauswahl unter „DB Info Plus“ und haben einen grafischen Editor.
