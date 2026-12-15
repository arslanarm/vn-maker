# Screens, Extras, Jukebox and achievements

The optional root `screens.json` (`screens_version: 1`) holds the player's
screen content; `theme.json` controls how those screens look. Unknown keys are
rejected and assets/achievement references are validated at export.

## Splash, Help and Credits

```jsonc
{
  "screens_version": 1,
  "splash": [
    { "id": "studio", "text": "A work of fiction", "click_to_continue": true }
  ],
  "help": [
    { "id": "keys", "title": "Keyboard", "rows": [
      { "keys": "Space / Enter", "action": "Advance" }
    ] }
  ],
  "credits": [
    { "id": "main", "title": "Credits", "sections": [
      { "heading": "Story", "body": "By …" }
    ] }
  ]
}
```

Splash entries show in order before the title (`duration_ms` auto-advances;
`0`/omitted waits for click/Enter). Help and Credits tabs/sections come from
this file; empty help/credits hide their title-menu actions.

## Extras tabs

Extras has three fixed collections: `jukebox`, `achievements`, `credits`.
`extras_order` sets their order; unknown or duplicate ids are validation
errors. Empty collections are hidden, and non-empty collections omitted from
`extras_order` are appended in the default order
(`jukebox`, `achievements`, `credits`). If all collections are empty the Extras
action is hidden.

## Jukebox tracks and unlocks

```jsonc
"jukebox": { "tracks": [
  { "id": "theme", "title": "Crystal Cave",
    "asset": "assets/audio/theme.ogg", "loop": true,
    "requires_achievement": null },
  { "id": "bonus", "title": "Completion Sound",
    "asset": "assets/audio/chime.mp3", "loop": false,
    "requires_achievement": "rooftop_talk" }
] }
```

- `asset` must be an audio file present in the project (`ogg`/`wav` on native;
  export converts `mp3` to `ogg`).
- `loop` sets the loop toggle's initial state when the track starts.
- `requires_achievement` is `null` or an achievement id from `achievements`.
  A locked track shows the theme's `extras.achievements.locked_text` (default
  `"???"`) and cannot be played. Unlocks are global and checked live, so a
  track becomes playable as soon as its achievement unlocks.
- Playback uses the music bus, so master volume, music volume and mute-all
  apply. The jukebox volume slider edits the same persistent music-volume
  setting as Settings (there is no separate jukebox volume).
- Entering the Jukebox suspends the current title/in-game music; leaving the
  Jukebox or Extras stops the jukebox and restores the previous music asset and
  loop setting. The progress bar is display-only (seeking is not supported).
- Transport controls and track rows use the release-activated button rule and
  arrow/Enter keyboard focus; reduce motion has no animated transport effects.

## Achievements

```jsonc
"achievements": [
  { "id": "rooftop_talk", "title": "At the rooftop",
    "description": "Talk to Anna on the rooftop.", "hidden": false,
    "condition": { "all": [
      { "variable": "met_anna", "op": "eq", "value": true }
    ] } }
]
```

Conditions reuse story variables and are evaluated after state changes.
Unlocked ids persist globally (persistent v2) and are never undone by load or
rollback. Hidden achievements show `extras.achievements.locked_text` until
unlocked; the Extras gallery shows unlocked, locked and hidden cards.
