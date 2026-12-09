# Operation ECLIPSE design review

The founder’s creative override established the attached BrainLoop lettering as the identity. The final direction uses geometric lettering, white editorial surfaces, and an obsidian scope. The supplied OpenBaze colorways and the current OpenBaze source informed the use of neutral ramps, inverse assets, readable instrument marks and short interaction transitions. The BrainLoop wordmark is original vector lettering reconstructed from the BrainLoop reference. [Decision and tokens](DESIGN_SYSTEM.md)

## Before and after

All current screenshots are from the local Next.js production build connected to the real FastAPI application. The before images are fresh captures of the MONARCH implementation at checkpoint `0012420`. Desktop captures use a 1440 × 900 viewport. Mobile captures use a 390 × 844 viewport and include the scrollable page. Tests ran on a disposable snapshot with registered synthetic and CHB-MIT evidence. Journal entries and new annotations in the current screenshots are synthetic test interactions.

- **Overview.** Five equal cards and three competing action colors previously dominated the opening. The typographic wordmark now leads into a diagram of the recorded feedback workflow. The event register, inventory and activity provide measured context below it. [Before](docs/screenshots/before/overview-desktop.png) · [Desktop](docs/screenshots/overview-desktop.png) · [Mobile](docs/screenshots/overview-mobile.png)
- **Monitoring.** Rainbow traces and labels painted inside waveform lanes made the old scope hard to scan. The new instrument separates channel identifiers, recorded sample time, voltage scale, score threshold and candidate intervals. The viewport shows the stored EEG preview immediately, then switches to the filtered waveform and classifier scores as replay progresses. [Before](docs/screenshots/before/monitoring-desktop.png) · [Desktop](docs/screenshots/monitoring-desktop.png) · [Mobile](docs/screenshots/monitoring-mobile.png) · [WebSocket replay](docs/screenshots/monitoring-replay-desktop.png)
- **Event Review.** Equal-weight panels formerly reduced a selected interval to two miniature pictures. A time-coded evidence heading and full-width scope now lead the detail. The score plot preserves the stored window order. The filter, model metadata and attribution disclose on demand. Patient and clinician actions have separate labels and history. [Before](docs/screenshots/before/events-desktop.png) · [Desktop](docs/screenshots/events-desktop.png) · [Mobile](docs/screenshots/events-mobile.png)
- **Adaptive Intelligence.** The old training form preceded the scientific question. The report now starts with the primary CHB-MIT result and traces the comparator back to the parent version. The 8 → 13 false alarms per hour result controls the refusal to promote. The passing synthetic gate sits in its own evaluation section. [Before](docs/screenshots/before/adaptive-desktop.png) · [Desktop](docs/screenshots/adaptive-desktop.png) · [Mobile](docs/screenshots/adaptive-mobile.png)
- **BrainChat.** The prior transcript used full-width colored bubbles and a long introductory banner. Responses now follow a reading column with source disclosures. The current context and known questions stay nearby, and mobile shows questions alongside the composer. [Before](docs/screenshots/before/chat-desktop.png) · [Desktop](docs/screenshots/chat-desktop.png) · [Mobile](docs/screenshots/chat-mobile.png)
- **Patient journal.** Three always-open forms gave way to a chronological register and an entry dialog. The entry type controls its fields. Dates, labels and saved values come from the log API. [Before](docs/screenshots/before/logs-desktop.png) · [Desktop](docs/screenshots/logs-desktop.png) · [Mobile](docs/screenshots/logs-mobile.png)

The previous release’s saved screenshots remain in the [MONARCH archive](docs/screenshots/archive/monarch).

## Rendered review and corrections

### Pass 1

At 1440 px, the opening figure pushed the event register below the first viewport. The direction arrows pointed backward and the feedback label reached the edge of its node. On phones, long recording and model identifiers truncated in half-width controls. The candidate tint dominated quiet traces and the empty score track lacked a state label. Event filters displaced the first waveform vertically, while BrainChat’s suggested questions followed the entire transcript. The blank journal needed an immediate, context-specific entry affordance.

The revision shortened the hero, corrected the SVG direction and node geometry, increased select widths on phones and replaced the heavy tint with a muted interval fill and amber edge. It added a score waiting state, reduced lane height without discarding channels, moved filters into a disclosure, surfaced prompts at the composer and added direct empty-journal entry actions.

### Pass 2

Reinspection confirmed that desktop Overview showed the event register in the first viewport and that the mobile selects displayed complete identifiers. The smaller diagram still crowded mobile arrow labels. The Monitoring header repeated provenance already available to the workspace, and Event Review’s score trace lacked a local y-axis. The Adaptive shortcut linked to the synthetic report without exposing its actual verdict.

The final revision centered shorter diagram labels, made the mobile diagram annotations readable, put recording provenance alongside the sampling metadata, and added a numeric score scale and consistent event timecodes. The synthetic shortcut now reflects the live gate result. Expanded mobile hit areas and dialog focus restoration improved keyboard and touch interaction without changing the scientific contracts.

## Acceptance status

Engineering and rendered review results are recorded in [TEST_REPORT.md](TEST_REPORT.md). Founder aesthetic acceptance is pending.
