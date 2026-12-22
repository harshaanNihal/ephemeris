---
name: Ephemeris
description: The Indian broker-app standard, played straight. White panels on a cool grey ground, one blue for action, green up and red down, and the run drawn as a metro route.
colors:
  ground: "#f5f6f8"
  panel: "#ffffff"
  raise: "#f2f3f5"
  line: "#e7e9ec"
  line-2: "#d5d9de"
  ink: "#23262a"
  ink-2: "#4a4f56"
  mute: "#6b7178"
  accent: "#2563c9"
  accent-hover: "#1d52a8"
  accent-soft: "#eaf1fd"
  on-accent: "#ffffff"
  up: "#17834a"
  up-strong: "#136d3d"
  up-soft: "#e7f5ec"
  down: "#d23b31"
  down-strong: "#b5302a"
  down-soft: "#fdecea"
  caution: "#a66300"
  caution-strong: "#8a5300"
  caution-soft: "#fdf3e2"
  hold-soft: "#eef0f2"
  line-a: "#2a78d6"
  line-b: "#eb6834"
  line-c: "#1baf7a"
  line-d: "#6250d6"
  line-e: "#23262a"
  line-pending: "#d5d9de"
  ground-dark: "#141518"
  panel-dark: "#1d1f23"
  raise-dark: "#25282d"
  line-dark: "#2c3036"
  line-2-dark: "#3a3f46"
  ink-dark: "#e8e9eb"
  ink-2-dark: "#c3c6ca"
  mute-dark: "#9aa0a6"
  accent-dark: "#6d9bf0"
  accent-hover-dark: "#8db1f4"
  accent-soft-dark: "#23304a"
  on-accent-dark: "#0f1524"
  up-dark: "#40b870"
  up-soft-dark: "#1d3326"
  down-dark: "#f06a5f"
  down-soft-dark: "#3a2220"
  caution-dark: "#e0a43a"
  caution-soft-dark: "#3a2f1c"
  hold-soft-dark: "#2a2d32"
  line-a-dark: "#3987e5"
  line-b-dark: "#d95926"
  line-c-dark: "#199e70"
  line-d-dark: "#9085e9"
typography:
  display:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "clamp(2rem, 3.6vw, 2.9rem)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.02em"
  headline:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "clamp(1.6rem, 3vw, 2.1rem)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.02em"
  wordmark:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "19px"
    fontWeight: 700
    letterSpacing: "-0.01em"
  title:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: '"tnum", "cv11"'
  prose:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "14.5px"
    fontWeight: 400
    lineHeight: 1.65
  control:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "13.5px"
    fontWeight: 500
    lineHeight: 1.2
  tag:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1.4
  label:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.5
  caption:
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif'
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.55
rounded:
  tag: "3px"
  panel: "4px"
  full: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "24px"
  bar: "56px"
  sidebar: "380px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.control}"
    rounded: "{rounded.panel}"
    padding: "9px 18px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-secondary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.panel}"
    padding: "8px 14px"
  button-secondary-hover:
    backgroundColor: "{colors.raise}"
  input:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.panel}"
    padding: "8px 10px"
  tab:
    textColor: "{colors.mute}"
    padding: "0 14px"
    height: "{spacing.bar}"
  tab-active:
    textColor: "{colors.accent}"
  panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "16px 20px"
  watchlist-row:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    padding: "10px 20px"
  watchlist-row-hover:
    backgroundColor: "{colors.raise}"
  run-item-current:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
  rating-tag-bull:
    backgroundColor: "{colors.up-soft}"
    textColor: "{colors.up-strong}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "2px 8px"
  rating-tag-bear:
    backgroundColor: "{colors.down-soft}"
    textColor: "{colors.down-strong}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "2px 8px"
  rating-tag-hold:
    backgroundColor: "{colors.hold-soft}"
    textColor: "{colors.ink-2}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "2px 8px"
  rating-tag-unrated:
    textColor: "{colors.mute}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "2px 8px"
  rating-word-bull:
    textColor: "{colors.up}"
    typography: "{typography.display}"
  rating-word-bear:
    textColor: "{colors.down}"
    typography: "{typography.display}"
  rating-word-hold:
    textColor: "{colors.ink}"
    typography: "{typography.display}"
  notice:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.panel}"
    padding: "10px 14px"
  caution-note:
    backgroundColor: "{colors.caution-soft}"
    textColor: "{colors.caution-strong}"
    rounded: "{rounded.panel}"
    padding: "8px 12px"
  tooltip:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "8px 10px"
  route-stop:
    backgroundColor: "{colors.panel}"
    size: "14px"
  route-terminus:
    backgroundColor: "{colors.panel}"
    size: "26px"
---

# Design System: Ephemeris

## Overview

**Creative North Star: "The Familiar Broker Desk"**

Ephemeris looks like the broker app an Indian investor already opens every morning, so nothing on it needs learning: a cool grey ground, white panels cut by hairlines, a watchlist down the left, one blue for whatever can be pressed, green up and red down. It is calm and dense at once. Type sits at one small UI size in Inter with tabular figures, and the rating word is the only thing on the page allowed to be large.

The one thing the desk owns is the run drawn as a metro route: each agent a station, the analysts fanning in, the bull and bear debate and the risk debate drawn as tracks that split and rejoin, the Portfolio Manager as the terminus. Stage lines stay grey until their stage is called, then take one of four validated colours. Everything else stays quiet so the route and the agents' reasoning can be read.

The system refuses the neon trading terminal, the grid of identical shadowed cards, and any control that looks like it places an order. The page opens light whatever the operating system prefers; a graphite dark edition is one switch away in the top bar.

**Key Characteristics:**
- Cool grey ground, white panels, 1px hairlines, 4px corners, no panel shadows.
- One blue for actions, selection, links and focus.
- Green up and red down, always with a sign; amber only for pending and caution.
- Inter at one UI size (14px body) with tabular figures; the rating word is the only large type.
- A watchlist sidebar on the left, a sticky 56px top bar with the indices, tabs and NSE clock.
- The run as a metro route in four validated stage colours, drawn across on a wide panel and down on a phone.
- Opens light; a dark edition on graphite, chosen by the viewer and remembered.

## Colors

A quiet neutral field of greys and white, one working blue, and market green and red that only ever describe direction.

### Primary
- **Action Blue** (#2563c9): the Start run button, links, the current tab's text and underline, the wordmark, the selected run, the live timer, caret, checkbox tint and every focus ring. In charts it draws the subject series: the Kronos median, band and sampled paths, and the paper book's equity line. 5.67:1 on white.
- **Pressed Blue** (#1d52a8): the primary button's hover.
- **Selection Wash** (#eaf1fd): the selected run and table row, text selection, the input focus halo, and the read-only notice's ground.
- **On Blue** (#ffffff): text on Action Blue.

### Secondary
- **Market Green** (#17834a): an up move, a positive return, the bullish rating word, up candles, and the open-market dot. 4.79:1 on white.
- **Deep Market Green** (#136d3d) on **Green Wash** (#e7f5ec): the Buy and Overweight tag.
- **Market Red** (#d23b31): a down move, a negative return, the bearish rating word, down candles, a failed station, and error text. 4.76:1 on white.
- **Deep Market Red** (#b5302a) on **Red Wash** (#fdecea): the Underweight and Sell tag.

### Tertiary
- **Pending Amber** (#a66300): pending scores, "settles after" status, not-point-in-time and short-history flags, and tool warnings in the live log. 4.77:1 on white.
- **Deep Amber** (#8a5300) on **Amber Wash** (#fdf3e2): Kronos caution notes.

### Neutral
- **Cool Office Grey** (#f5f6f8): the page ground behind every panel.
- **Panel White** (#ffffff): panels, the top bar, the sidebar, inputs, buttons, the tooltip, station fills.
- **Hover Grey** (#f2f3f5): hovered rows and buttons, inline code, the tool log, reflections.
- **Hairline** (#e7e9ec): panel borders, row dividers, table rules, chart grid lines.
- **Strong Hairline** (#d5d9de): control borders, the unrated tag's ring, dot and station strokes at rest, the closed-market dot.
- **Graphite Ink** (#23262a): body text, figures, headings.
- **Secondary Ink** (#4a4f56): supporting copy, index figures, station labels, the hold tag's text.
- **Muted Slate** (#6b7178): labels, column heads, meta, hints, axes, the benchmark series. 4.93:1 on white.
- **Hold Grey** (#eef0f2): the Hold tag's ground.

### Route Lines
The route diagram's four stage colours were validated as one categorical set with the dataviz palette validator in both modes. Light, on white: **Analyst Blue** (#2a78d6) for the five analyst lines (and the lit dots of the analyst strip), **Debate Orange** (#eb6834) for the bull and bear tracks, **Manager Aqua** (#1baf7a) for the Research Manager and Trader stretch, **Risk Violet** (#6250d6) for the three risk tracks. All normal-vision and colour-vision-deficiency checks pass; Manager Aqua falls below 3:1 on white and is relieved by direct labels on every station. Dark, on #1d1f23: #3987e5, #d95926, #199e70, #9085e9, all checks pass. The Portfolio Manager stretch is drawn in **Terminus Ink** (#23262a, the same as Graphite Ink) and an uncalled stage in **Uncalled Grey** (#d5d9de, the same as Strong Hairline).

### Dark Edition
Set by `data-theme="dark"` on the root, never by the operating system. The ground drops to graphite (#141518), panels to #1d1f23, hover to #25282d, hairlines to #2c3036 and #3a3f46; ink lifts to #e8e9eb, #c3c6ca and #9aa0a6. Action Blue lifts to #6d9bf0 with #0f1524 text on it. Market tones become #40b870 and #f06a5f, amber #e0a43a, each on its own dark wash; in dark the strong text tones equal the base tones. Every dark text tone measures above 5:1 on its ground.

### Named Rules
**The One Blue Rule.** Action Blue is the only colour that can be pressed: the Start run button, links, the current tab, the selected row and every focus ring. In charts it marks the subject series against Muted Slate for the benchmark. No other control takes a fill colour.

**The Signed Move Rule.** Green means up and red means down, and neither travels without its sign: every move prints + or a true minus (−), and a zero prints unsigned in ink. Colour never carries direction alone.

**The Amber Waits Rule.** Pending Amber marks only what is not settled or not certain: pending scores, not-point-in-time and short-history flags, tool warnings and Kronos cautions. It never marks a rating or a move.

**The Strong Text Rule.** A tinted tag sets its text in the strong tone on the soft ground (#136d3d on #e7f5ec, #b5302a on #fdecea, #8a5300 on #fdf3e2), never the base tone, so small text keeps its contrast.

## Typography

**Display Font:** Inter (with system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif)
**Body Font:** Inter, the same variable family (optical size 14 to 32, weight 400 to 700, from Google Fonts)
**Label/Mono Font:** ui-monospace (with SF Mono, Menlo, Consolas, monospace), for tool calls and code only

**Character:** One sans at one working size, set the way a broker app sets it: tabular figures and Inter's open-digit variant (`cv11`) on everything, weight doing the work size would do elsewhere.

### Hierarchy
- **Display** (600, clamp(2rem, 3.6vw, 2.9rem), 1.05, -0.02em): the rating word on the Desk's latest call, coloured by its side, with no tag behind it.
- **Headline** (600, clamp(1.6rem, 3vw, 2.1rem), 1.05, -0.02em): the rating word at the head of a run's report.
- **Wordmark** (700, 19px, -0.01em): "Ephemeris" in Action Blue in the top bar. Nothing else uses this size.
- **Title** (600, 15px, 1.5): panel heads, report part heads, section bands; the figures in a summary row use the same size and weight. Page bands step up to 16px and the report's subtitle and the desk's call in the Kronos verdict to 17px; the Kronos signal beside it stays at 14px, a signal and not the call.
- **Body** (400, 14px, 1.5): everything by default, with tabular figures.
- **Prose** (400, 14.5px, 1.65, max 72ch): the agents' reports and debates; the Portfolio Manager's decision at 15px. Headings inside prose stay at 14.5px and 600 in Secondary Ink, three levels under the part head, so the part head is the only Graphite Ink head in a part.
- **Control** (500, 13.5px, 1.2): buttons; the primary button at 600. Listings set at 13.5px too.
- **Tag** (500, 12.5px, 1.4): rating tags.
- **Label** (500, 12px): column heads. **Caption** (400, 12px): field labels, summary terms, hints, captions, the indices, fine print (1.6 line height, max 80ch). Chart axes go down to 11px.
- **Mono** (400, 12px, 1.55): tool output; inline code at 0.88em on Hover Grey.

### Named Rules
**The One Loud Word Rule.** The rating word is the only large type (up to 2.9rem). Everything else sits between 11px and 19px, and hierarchy comes from weight and ink, not size.

**The Tabular Figures Rule.** Figures are tabular everywhere, set once on the body, and numeric columns align right, so prices and percentages line up down a table.

## Layout

A sticky 56px top bar spans the page in two cells: the indices (Nifty 50, Sensex) sit in a 380px cell over the sidebar, and the wordmark, the five tabs (Desk, Runs, Paper book, Calls, Settings; the read-only page has no Settings), the NSE clock and the theme switch fill the rest. Below it the shell is a two-column grid: the 380px white sidebar (watchlist, new run, paper book, a closing note) sticks under the bar and scrolls on its own; the view takes the rest at up to 1480px, padded 20px 24px 40px. The footer is indented by the sidebar's width.

The Desk is a two-column grid at 1fr and 1.12fr with 16px gaps: the latest call beside the Kronos forecast, then the route diagram and the calls table each spanning both columns. The Desk keeps the newest 6 batches of Predicted against observed and the newest 20 rows of the calls table, each with a link to the rest. The Runs view puts a sticky run list (14rem to 18rem) beside the report. The report opens on its rating with one quiet line of number, exchange and date (the analysts, models and debate rounds sit in a closed "How it ran" disclosure), then its plan, Why, the Kronos chart and its verdict (the signal alone at 14px with whether it clashes with the call, since the rating already heads the report; elsewhere the desk's call comes first and Kronos's signal sits beside it at a smaller size; and a line in Caution Amber when another Kronos model points elsewhere; the model's settings sit in a closed disclosure); the route and the parts follow, and the Kronos part adds the models' comparison and settings. A debate part with more than one turn labels each "Round N".

Spacing runs on a dense 2px-stepped rhythm: 4px inside strips and logs, 8px and 12px between small parts, 16px between panels and inside panel tops, 20px across panel sides and sidebar rows, 24px at the page edge. Rows take 10px vertical padding, table cells 9px 14px 9px 0, sidebar heads 14px 20px 8px.

Responsive steps:
- **1180px:** the Desk and Runs drop to one column; the run list becomes a static box capped at 18rem that scrolls inside the page. That nested scroll is a known compromise of this build, not a pattern for new surfaces.
- **900px:** the top bar stops sticking and stacks into wordmark and clock, then tabs (scrolling sideways) beside an icon-only theme switch, then the indices. The sidebar dissolves into the page flow: watchlist first, then the view, then the run form, the paper book and the note. The page gutter drops to 16px.
- **600px (container):** the route diagram swaps its across drawing for its down drawing, measured on the panel, not the window.
- **560px:** panels pad 14px, the Kronos comparison stacks, and the chart tooltip hides in favour of the numbers table.

### Named Rules
**The Watchlist Left Rule.** The watchlist, run form and paper book live in a 380px column left of the view on wide screens. Below 900px the column dissolves into the page flow, watchlist first; it never becomes a drawer or a hidden menu.

## Elevation & Depth

Flat. Depth comes from the grey ground showing between white panels and from 1px hairlines, never from shadows on panels. The single lifted element is the chart tooltip (`0 6px 16px` in a 10% navy-grey shadow, 40% black in dark). Other box-shadows in the build are rings and rules, not depth: the input focus halo (3px Selection Wash), the open-market dot's 3px Green Wash halo, the current tab's 2px inset underline, and the unrated tag's 1px inset ring.

### Shadow Vocabulary
- **Tooltip lift** (`box-shadow: 0 6px 16px rgb(16 24 40 / 0.1)`): the hover readout on the Kronos and equity charts only.

### Named Rules
**The Hairline Rule.** Panels are separated by the grey ground and 1px hairlines, never by shadows. The chart tooltip is the only thing that floats.

## Shapes

Gently squared: 4px corners on panels, buttons, inputs, notices, caution notes, tool output and the tooltip; 3px on rating tags and inline code; 2px on the focus outline. Dots are true circles: the 7px analyst-strip dots and market dot, and the route's stations. The route draws in 6px strokes with round caps and joins and bends at 45 degrees only. The select chevron is drawn from two CSS gradients and the disclosure chevron from a rotated 6px border corner; the theme switch carries a 15px inline SVG moon or sun. There are no images, no illustrations and no icon font.

### Named Rules
**The Four Pixel Rule.** Panels, buttons, inputs, notices and the tooltip take 4px corners; tags and inline code take 3px. Nothing is pill-shaped; only dots and stations are round.

## Components

### Buttons
- **Shape:** gently squared (4px).
- **Primary:** Action Blue fill, white text, 600 at 13.5px, 9px 18px. Used once: Start run in the sidebar's run form, with its time and credit cost written beside it.
- **Hover / Focus:** hover deepens to Pressed Blue; focus is a 2px Action Blue outline offset 2px; disabled drops to 55% opacity with a not-allowed cursor ("Run in progress").
- **Secondary:** white with a Strong Hairline border, Graphite Ink text, 500 at 13.5px, 8px 14px; hover fills Hover Grey. The theme switch is this button with its icon and a Light or Dark label; below 900px it becomes a bare icon cell in the tab row with the label visually hidden.
- **Text links:** links and link-buttons ("Read the report", a ticker in a table) carry no chrome, only Action Blue text that underlines on hover at a 3px offset; the current item goes 600.

### Rating tags
- **Style:** a soft ground with strong text, 3px corners, 2px 8px, 500 at 12.5px: Green Wash with Deep Market Green for Buy and Overweight, Red Wash with Deep Market Red for Underweight and Sell, Hold Grey with Secondary Ink for Hold. An unreadable rating shows as "Unrated": no ground, Muted Slate text, a 1px Strong Hairline ring.
- **At size:** the Desk's latest call and a report's head drop the tag and set the word alone in the display or headline style, green, red or ink.
- **Analyst strip:** five 7px dots in a fixed order, lit Analyst Blue for the analysts that ran, Strong Hairline for the rest.

### Panels
- **Corner Style:** 4px.
- **Background:** Panel White on Cool Office Grey.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** 1px Hairline.
- **Internal Padding:** 16px 20px (14px below 560px); the report takes 20px 24px. A panel head sets its 15px title left and Muted Slate meta or a link right on a shared baseline, 12px above the content. Report parts divide with a Hairline rule and 16px, and each part head carries a 13px Action Blue "Route" link right that scrolls back to the route.
- **Figures row:** an auto-fitting grid of terms (12px Muted Slate) over values (15px, 600), coloured only when the value is a move.

### Inputs / Fields
- **Style:** white, 1px Strong Hairline, 4px corners, 8px 10px, 14px text; labels sit above in 12px Muted Slate. Selects carry a drawn chevron; checkboxes are native at 15px, tinted Action Blue.
- **Focus:** the border turns Action Blue with a 3px Selection Wash halo instead of an outline. Hover darkens the border to Muted Slate.
- **Error / Disabled:** errors print below the form in Market Red with an alert role; a disabled checkbox (Kronos off) carries a hint saying how to start it.
- **Disclosure:** "Models" and "Tool calls" open under a 6px chevron that turns in 160ms.

### Navigation
- **Top bar:** white, 56px, sticky, Hairline below. Tabs are 500 Muted Slate, Graphite Ink on hover, Action Blue with a 2px inset underline when current. The NSE clock sits right in 13px Muted Slate behind a 7px dot: Market Green with a Green Wash halo while NSE is open, Strong Hairline when closed. Below 900px the bar stacks and the tabs scroll sideways.

### Watchlist
- **Rows:** 10px 20px on Hairline dividers, a two-line grid: the symbol (500) with its exchange in 11px Muted Slate and the price right (500) on top; the company name (12px, Muted Slate, cut with an ellipsis) and the signed move (12px) below. Price and move take the direction's tone. A stock with a saved run is a whole-row button that fills Hover Grey on hover and opens its latest run. The head says when the prices are from. A quote older than the list's newest names its last trading day in the move cell, in Muted Slate, and keeps the company name.
- **Lists:** one list at a time, after a broker app's watchlists. A row of text tabs under the head (13px 500 Muted Slate, Action Blue with a 2px inset underline when pressed, each with its count in 11px) picks All or a section; it scrolls sideways when the sections outrun it. The viewer's last tab is remembered in local storage. A link under the list opens Settings.
- **Add box:** on a section's tab, a search input under the tabs finds NSE and BSE stocks by symbol or company name after two letters (250ms debounce) and lists up to eight in a white popover (Strong Hairline, 4px, the one shadow on the page) with the symbol (500), its exchange (11px) and the company (12px Muted Slate); arrow keys move, Enter adds, Escape closes. It is an ARIA combobox.
- **Remove:** on a section's tab each row carries a 26px × button that appears on hover or focus and always on touch; its hover is Market Red.

### Settings
- **Organizer:** a panel titled Watchlist with two columns (sections at 0.8fr, stocks at 1.6fr; one column below 900px). Each section is a row: its name and count as a button (Selection Wash and Action Blue when open), then up and down buttons (28px squares), Rename and Delete as text links. Rename swaps the name for an input with Save and Cancel; Delete asks in place ("Delete Banks and its 4 stocks?") with Delete and Keep. A New section field closes the column. Above them, a Hover Grey box sets the section's own quick and deep models: two inputs whose placeholders show `.env`'s models greyed, a list of current Claude models to pick from, Save models, and a hint saying which roles each tier plays. The open section's stocks are a table: stock with exchange and company, last price, up and down, a Move to select of the other sections, and Remove. Every change saves at once; a status line under the panel says what was saved, and problems print in Market Red.
- **Run setup:** a read-only panel of terms over values (provider, models, model split, debate rounds, Kronos, NSE filings, scoring, paper capital), from `.env`.

### Listings
- **Stages:** a run's report carries, under a disclosure, a table of where the run went from its journal: each stage's model calls, data calls, replayed calls, tokens in and out, and minutes, slowest first.
- **Paper orders:** filled and waiting orders first, newest first, each saying "bought on paper", "sold on paper" or which side waits, with shares unsigned; positions give P&L in rupees with the percentage beside it, and the book's heading gives the date of the first fill, where the equity chart starts; skipped ones sit in a disclosure with their reason and the session and open they were checked against.
- **Tables:** 13.5px rows on Hairline rules, 12px 500 Muted Slate column heads, cells 9px 14px 9px 0, no rule under the last row. Rows fill Hover Grey on hover and Selection Wash when selected; numeric columns align right; moves take their tone, pending cells take amber. Wide tables scroll sideways inside their panel. A reflection opens as a full-width Hover Grey row.

### Charts
- **Equity and Kronos:** Hairline grid, 11px Muted Slate axes, direct labels (12px, 500) at the line ends instead of a legend-only key. The subject series is a 2px Action Blue line, the benchmark 2px Muted Slate. The Kronos fan sets Market Green and Market Red candles, a dashed split at the forecast's start, the 10th to 90th percentile band in Action Blue at 12%, twenty sampled paths in 1px Action Blue at 30% that draw in over 1000ms staggered 25ms apart, and a 2.5px Action Blue median with dots. Each chart keeps its numbers in a table under a disclosure.

- **Predicted against observed:** the name's own chart, full width on the Desk and above the calls table on the Calls view. It answers one question: is each call going the way it said? A native radio group styled as a segmented control picks 1 week, 1 month or 1 quarter, beside one sentence saying how many have settled, how many of those still trading are going their way, and when the first settles. Under it a 12px split bar counts every call by where it stands, on a diverging scale: came true (Market Green), going its way (Market Green mixed 55% into the panel), no direction (Strong Hairline grey), going against it (Market Red at 55%), did not come true (Market Red), no session yet (Hover Grey); segments are 2px apart, and a legend gives each its count. Each half passes the dataviz ordinal checks, and the pale pair clears the grey midpoint for colour-blind readers. Calls then come in batches, one per date and newest first, each a native disclosure whose summary has the date, the count, an 8px split bar, how many sessions have traded and the close it settles after, and the counts in words. The newest batch that has traded opens. Its table has a row per call, sorted by lead on the index: the stock (opens its report), its rating chip with the view beside it in 12px Muted text when the call states one (the row is checked on the view, else on the rating's lean), a bar from a Muted Slate index rule to the stock's lead or lag on one scale for the whole chart (labelled at both ends; the scale covers nine calls in ten, and bars past the scale run to the edge and end in a cap), the lead and the stock's own move in ink (a move up is not a call right), and where it stands in words, coloured by outcome (came true and going its way in Market Green, did not and going against it in Market Red, no direction in Muted Slate), with the stated chance and the dates in the cell's title. Rows the record leaves out set their text in Muted Slate and fade their bar to half: dated inside the models' training data, or with an analyst that wrote from no data. On a phone each row stacks: stock, chip and lead; the full-width bar; where it stands and the stock's move. While a window trades the figures are the track so far (`trackOf` in src/calls.js), the same arithmetic settle keeps once it has traded. Replaced on 12 November 2026 a date-axis scatter whose waiting calls piled up on one strip, unreadable once fifty were waiting; before that, a round "sky of calls" rejected on 6 November 2026 for hiding detail.
- **Track record:** two small charts side by side (each up to 420px, stacking when the column is narrower than about 700px), each titled above in 13px 600 Secondary Ink and captioned below in 13px Muted Slate up to 52ch. *Stated chance against what happened* plots each fifth of stated chances (x) against how often the stock then beat its index (y), as Action Blue dots sized 4 to 9px by their count with "N calls" as a direct label, beside a 1px dashed Muted Slate line labelled "as stated". *Edge by horizon* sets one Action Blue dot per horizon (1 week, 1 month, 1 quarter) at the mean edge with a 2px Action Blue whisker for its 90% range, over a solid Muted Slate zero rule, its value label centred above the whisker and haloed in the panel colour; each horizon names its independent count under the axis, or "not settled". Both have hover tips, hit areas wider than the marks, and a "Show the numbers" table. Above them one line in 15px 600 Ink answers whether the record yet beats a coin toss, then a figures row gives the independent calls against the number needed to tell the hit rate from a coin toss, direction right, edge a call, edge after charges (with what the charges cost a call) and the Brier score, each value on one line with its range or reference in 12.5px Muted Slate under it; then one line gives the settled and waiting counts, and a closed "How this is counted" disclosure holds the rule-based baselines (long every stock, short every one, follow its lead, before charges like the edge they match) and a paragraph (up to 72ch) on how many independent calls took a direction, how many it takes to tell the hit rate from a coin toss, and how many calls are left out. The dataviz validator, which scores any two colours as a categorical pair, flags Muted Slate as greyish and, in dark, too close to the blue; here the grey is never a second series but the reference rule, drawn as a different mark (dashed or a rule, against dots), so the pair stands as the equity chart's does.

### Notices
- **Read-only notice:** Selection Wash, Secondary Ink, 4px, 10px 14px, 13px. **Caution note:** Amber Wash with Deep Amber text, 8px 12px. **Empty states** are Muted Slate text up to 62ch that say how to create what is missing; **problems** are Market Red text.

### Route Diagram
The run drawn as a metro route, the desk's signature. One data shape feeds two drawings: across (940 by 250) for a wide panel and down (340 by 730, centred, up to 340px wide) for a phone, swapped by a container query below 600px.
- **Topology:** the five analyst lines fan into one junction; the route splits into the bull and bear tracks and rejoins at the Research Manager, runs on to the Trader, splits into three risk tracks (aggressive, neutral, conservative) and ends at the Portfolio Manager terminus.
- **Lines:** 6px strokes in Uncalled Grey until called; Analyst Blue for analysts, Debate Orange for the debate, Manager Aqua for the manager and trader, Risk Violet for risk, Terminus Ink for the last stretch.
- **Stations:** white 14px circles with a 3px Strong Hairline stroke that takes the line's colour once called; the terminus is a 26px ring with a 4px stroke and a 10px core, with the rating word above it. The junction is a 10px white circle. Labels are direct, 500 at 15px (13px in the down drawing), Secondary Ink, Muted Slate while pending.
- **States:** a running stage flows dashed (12 9) over 900ms and its station's stroke pulses over 1.4s, its label going 700 Graphite Ink; done is solid; an analyst left out of the run is a thin 2px dotted line; a failed stage turns Market Red. Line colour fades in over 400ms. Reduced motion stops the flow, the pulse and the Kronos draw-in.
- **Interaction:** on a saved run every station is a button that opens its part of the report; hover turns its label Action Blue and underlined; focus strokes it 5px Action Blue, draws a 2px Action Blue ring outside the station and turns its label Action Blue and underlined.

### Named Rules
**The No Order Button Rule.** No control may look like it places an order. There are no Buy or Sell buttons and no green or red filled buttons; a rating is a word or a tag, never a control. The one filled button is blue and says Start run.

**The True Route Rule.** The route is drawn from the firm, not decorated: analysts fan in, bull and bear split and rejoin at the Research Manager, the Trader follows, three risk tracks split and rejoin, the Portfolio Manager ends it. Both drawings come from one data shape, and bends are 45 degrees only.

**The Called Station Rule.** A stage line stays Uncalled Grey until its stage runs; it flows dashed in its colour while running, turns solid when done, red if the run fails, and thin and dotted for an analyst left out.

## Do's and Don'ts

### Do:
- **Do** set white panels (#ffffff) on the cool grey ground (#f5f6f8), divided by 1px hairlines (#e7e9ec), with 4px corners.
- **Do** keep Action Blue (#2563c9) for what can be pressed, selected or focused, and for the subject series in a chart.
- **Do** print every move with its sign and its tone: Market Green (#17834a) up, Market Red (#d23b31) down, a true minus (−) for negatives.
- **Do** set tag text in the strong tone on its soft ground (#136d3d on #e7f5ec, #b5302a on #fdecea, #8a5300 on #fdf3e2).
- **Do** keep figures tabular and right-align numeric columns.
- **Do** label every route station directly; Manager Aqua (#1baf7a) is below 3:1 on white and leans on its labels.
- **Do** keep the route's two drawings fed by one data shape and swapped by a container query below 600px.
- **Do** open light whatever the operating system says; the top-bar switch sets `data-theme` and remembers the viewer's choice in localStorage.
- **Do** stop the route's flow and pulse and the Kronos draw-in under reduced motion.

### Don't:
- **Don't** make any control look like it places an order: no Buy or Sell buttons, no green or red filled buttons, no order ticket.
- **Don't** use Zerodha's name, logo or exact colours anywhere; the system borrows the broker-app approach, not a brand.
- **Don't** use amber (#a66300) for anything but pending, not-point-in-time and caution.
- **Don't** put shadows on panels; the chart tooltip is the only lifted element.
- **Don't** tile identical shadowed cards; panels are unequal, hairline-bordered, and the route and calls table run full width.
- **Don't** set anything but the rating word above 19px.
- **Don't** colour a route stage before it is called, or draw the route in a shape the firm does not have.
- **Don't** turn the dark edition into a neon terminal: graphite ground (#141518), no glow, the same quiet tones lifted for contrast.
